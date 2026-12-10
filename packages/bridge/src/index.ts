import { BRIDGE_HTTP_PORT, AVAILABLE_MODELS, HealthLevel, KiroState } from '@mxkiro/shared';
import { installFileLogger } from './logger.js';
import { HttpServer } from './http-server.js';
import { resolveToken, writeTokenFile, removeTokenFile } from './auth.js';
import { AcpClient } from './acp-client.js';
import { ConfigManager } from './config-manager.js';
import { SessionMonitor } from './session-monitor.js';
import { ShortcutExecutor } from './shortcut-executor.js';
import { isFileScopedPrompt } from './prompt-catalog.js';
import { TurnTracker, latestBoundary, readNew, type TurnBoundary } from './turn-boundary.js';
import { readdir, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';
import { existsSync } from 'node:fs';

installFileLogger();

console.log('🌉 MX Kiro Bridge starting...');

// Load configuration
const config = new ConfigManager();
await config.load();
console.log(`📋 Config loaded (${config.getPageCount()} pages)`);

// Session monitor
const sessionMonitor = new SessionMonitor();
await sessionMonitor.loadSessions();
console.log(`📂 Found ${sessionMonitor.getSessionCount()} sessions`);

// Shortcut executor
const shortcuts = new ShortcutExecutor();

// Model tracking
let currentModelIndex = 0;

// Session health — active IDE chat counter
let messageCount = 0;
let bridgeState = KiroState.IDLE;
let suppressWorkingUntil = 0;
const CANCEL_WORKING_SUPPRESSION_MS = 5000;

// Real context usage from Kiro IDE session files
let contextUsagePercent = 0;

// Media segment tracking — Kiro sessions die at 100 inline media segments
let mediaCount = 0;
let lastSessionFilePath = '';
const MEDIA_LIMIT = 100;
const MEDIA_CRITICAL_MIN = 70;   // fire ghost
const MEDIA_BLOCK_MIN = 90;      // media actions refused

// File-based state detection: track last session file modification time
let lastSessionMtime = 0;
let lastSessionSize = 0; // Track file size to distinguish real work from metadata updates
let lastMtimeChangeAt = 0; // timestamp when mtime last changed
const FILE_POLL_INTERVAL_MS = 3000; // poll every 3s (always on)
const MIN_SIZE_CHANGE_BYTES = 500; // minimum size change to consider as "real work"

// Health thresholds based on real context window usage percentage
// Kiro auto-summarizes at 80%, so we warn BEFORE that happens
const HEALTH_WORRIED_MIN = 60;   // 60%+ → session getting long
const HEALTH_CRITICAL_MIN = 75;  // 75%+ → new session recommended (summarization imminent)

function getHealthLevel(): string {
  // Two-axis health: return the worse of context vs media severity
  const contextSeverity = contextUsagePercent >= HEALTH_CRITICAL_MIN ? 'critical'
    : contextUsagePercent >= HEALTH_WORRIED_MIN ? 'worried' : 'normal';

  const mediaSeverity = mediaCount >= MEDIA_CRITICAL_MIN ? 'critical'
    : mediaCount >= 50 ? 'worried' : 'normal';

  // Return the worse one
  if (contextSeverity === 'critical' || mediaSeverity === 'critical') return 'critical';
  if (contextSeverity === 'worried' || mediaSeverity === 'worried') return 'worried';
  return 'normal';
}

function isMediaBlocked(): boolean {
  return mediaCount >= MEDIA_BLOCK_MIN;
}

// HTTP control port — 127.0.0.1 only, token + Origin/Host guarded
const bridgeToken = resolveToken();
const httpServer = new HttpServer(BRIDGE_HTTP_PORT, bridgeToken);

// ACP client — connects to Kiro CLI
const acpClient = new AcpClient();

// --- Wire Kiro → Bridge → Plugin ---

// --- Context Usage Reader (Always-On, File-Based State Detection) ---
// Reads real context window usage + media count from Kiro's session logs.
// Also detects working/idle state by monitoring file mtime changes.
//
// Kiro writes one directory per workspace under ~/.kiro/sessions/<workspaceId>/,
// and inside it one folder per chat session (sess_*/) containing:
//   - messages.jsonl : append-only JSONL, one event per line
//   - session.json   : metadata (title, workspacePaths, ...)
//
// In messages.jsonl we care about two event kinds (under `payload`):
//   - { type: 'session_metadata', key: 'contextUsage',
//       value: { usagePercentage: <0-100> } }  ← real context window fill
//   - { type: 'user', images: [ { data: '<base64>' }, ... ] }  ← attachments
const KIRO_SESSIONS_BASE = join(homedir(), '.kiro', 'sessions');

interface SessionFileResult {
  usage: number;
  mtime: number;
  totalSize: number;
  parsedMediaCount: number;
  filePath: string;
}

// Parse a messages.jsonl file: return the LAST context usage percentage and the
// total number of user-attached images across the whole conversation.
function parseSessionJsonl(raw: string): { usage: number; mediaCount: number } {
  let usage = 0;
  let mediaCount = 0;

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event: any;
    try {
      event = JSON.parse(trimmed);
    } catch {
      continue; // skip malformed / partially-written lines
    }
    const payload = event?.payload;
    if (!payload || typeof payload !== 'object') continue;

    if (payload.key === 'contextUsage') {
      const pct = payload.value?.usagePercentage;
      if (typeof pct === 'number') usage = pct; // keep the latest
    }

    if (payload.type === 'user' && Array.isArray(payload.images)) {
      mediaCount += payload.images.length;
    }
  }

  return { usage, mediaCount };
}

async function readLatestSessionFile(): Promise<SessionFileResult> {
  try {
    if (!existsSync(KIRO_SESSIONS_BASE)) return { usage: 0, mtime: 0, totalSize: 0, parsedMediaCount: 0, filePath: '' };

    const fsMod = await import('node:fs');
    const workspaceDirs = await readdir(KIRO_SESSIONS_BASE);

    let latestMtime = 0;
    let latestFilePath = '';
    let latestSize = 0;

    // Prefer the exact session the hook reported (the workspace where the user
    // last submitted a prompt). This avoids the "newest mtime" guess picking the
    // wrong workspace when several are active at once.
    const activeSessionId = httpServer.getActiveSessionId();

    for (const wsDir of workspaceDirs) {
      if (wsDir === 'cli' || wsDir.startsWith('.')) continue;
      const wsPath = join(KIRO_SESSIONS_BASE, wsDir);

      // Fast path: if we know the active session id, look for exactly that dir.
      if (activeSessionId) {
        const messagesPath = join(wsPath, activeSessionId, 'messages.jsonl');
        try {
          const stat = fsMod.statSync(messagesPath);
          latestMtime = stat.mtimeMs;
          latestFilePath = messagesPath;
          latestSize = stat.size;
          break;
        } catch {
          // Not in this workspace — keep scanning workspaces
          continue;
        }
      }

      // Fallback: most recently modified messages.jsonl across all sessions.
      let sessionDirs: string[];
      try {
        sessionDirs = await readdir(wsPath);
      } catch {
        continue;
      }

      for (const sessDir of sessionDirs) {
        if (sessDir.startsWith('.')) continue;
        const messagesPath = join(wsPath, sessDir, 'messages.jsonl');
        try {
          const stat = fsMod.statSync(messagesPath);
          if (stat.mtimeMs > latestMtime) {
            latestMtime = stat.mtimeMs;
            latestFilePath = messagesPath;
            latestSize = stat.size;
          }
        } catch {
          // No messages.jsonl in this session dir — skip
        }
      }
    }

    if (!latestFilePath) return { usage: 0, mtime: 0, totalSize: 0, parsedMediaCount: 0, filePath: '' };

    // Only re-read if the file actually changed (avoid redundant parsing).
    if (latestMtime <= lastSessionMtime) {
      return { usage: contextUsagePercent, mtime: latestMtime, totalSize: latestSize, parsedMediaCount: mediaCount, filePath: latestFilePath };
    }

    try {
      const raw = await readFile(latestFilePath, 'utf-8');
      const { usage, mediaCount: parsedMediaCount } = parseSessionJsonl(raw);
      return { usage, mtime: latestMtime, totalSize: latestSize, parsedMediaCount, filePath: latestFilePath };
    } catch {
      return { usage: contextUsagePercent, mtime: latestMtime, totalSize: latestSize, parsedMediaCount: mediaCount, filePath: latestFilePath };
    }
  } catch {
    return { usage: 0, mtime: 0, totalSize: 0, parsedMediaCount: 0, filePath: '' };
  }
}

// Turn detection from Kiro's session files, so the ghost follows Kiro without hooks.
// Hooks (POST /state) still win: they arrive first, and the tracker then agrees.
const turnTracker = new TurnTracker(Date.now());
// Per file: where the next read starts and the latest boundary seen so far.
const turnFiles = new Map<string, { offset: number; boundary: TurnBoundary | null; warned: boolean }>();

function pollTurnBoundary(filePath: string, mtime: number): void {
  if (!turnTracker.changed(filePath, mtime)) return;
  const entry = turnFiles.get(filePath) ?? { offset: -1, boundary: null, warned: false };
  try {
    const { text, next } = readNew(filePath, entry.offset);
    entry.offset = next;
    entry.boundary = latestBoundary(text) ?? entry.boundary;
  } catch {
    // File went away between stat and read
  }
  turnFiles.set(filePath, entry);
  const boundary = entry.boundary;
  if (!boundary && entry.offset > 0 && !entry.warned) {
    entry.warned = true;
    console.warn(`⚠ No Kiro turn records found yet in ${filePath} — working/idle only from hooks and the 2-minute fallback`);
  }
  const next = turnTracker.next(filePath, mtime, boundary, httpServer.getState(), httpServer.getWorkingSince());
  if (next === 'working') {
    if (Date.now() < suppressWorkingUntil) return;
    console.log('📂 Kiro turn started (session file) → working');
    bridgeState = KiroState.WORKING;
    httpServer.setState(KiroState.WORKING);
    messageCount++;
    httpServer.setMessageCount(messageCount);
    // The turn's pause may never come (Kiro quit mid-turn, an older Kiro build without
    // pause records, another session's file became newest): same 2-minute fallback.
    armIdleFallback();
  } else if (next === 'idle') {
    console.log('📂 Kiro turn ended (session file) → idle');
    bridgeState = KiroState.IDLE;
    httpServer.setState(KiroState.IDLE);
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }
}

// Always-on poller: health and media from the newest session file, plus turn detection.
let lastPolledUsage = 0;

function startAlwaysOnPoller() {
  setInterval(async () => {
    const { usage, mtime, totalSize, parsedMediaCount, filePath } = await readLatestSessionFile();
    pollTurnBoundary(filePath, mtime);

    // Always update mtime tracking
    if (mtime > lastSessionMtime) {
      lastSessionMtime = mtime;
      lastSessionSize = totalSize;
    }

    // Update media count independently of usage — adding a screenshot bumps the
    // media count even when the context percentage barely moves.
    updateMediaCount(parsedMediaCount);

    // Update health when state is WORKING and usage changed
    // Allow both increases AND decreases (workspace switch, compaction)
    if (bridgeState === KiroState.WORKING && usage > 0 && usage !== contextUsagePercent) {
      contextUsagePercent = usage;
      lastPolledUsage = usage;
      const level = getHealthLevel();
      httpServer.setHealth(Math.round(usage), level);
      console.log(`📊 Context: ${usage.toFixed(1)}% (${level})`);
    }
  }, FILE_POLL_INTERVAL_MS);
}

// Push the parsed media count into shared state + the /health endpoint.
// The cached-mtime short-circuit in readLatestSessionFile returns the current
// mediaCount unchanged, so this is a no-op when nothing changed.
function updateMediaCount(parsed: number): void {
  if (parsed === mediaCount) return;
  mediaCount = parsed;
  const level = getHealthLevel();
  httpServer.setHealth(Math.round(contextUsagePercent), level);
  httpServer.setMediaState(mediaCount, MEDIA_LIMIT, isMediaBlocked());
  console.log(`🖼️  Media segments: ${mediaCount}/${MEDIA_LIMIT} (${level})`);
}

httpServer.onStateChange((state) => {
  // A promptSubmit hook can arrive just after a physical cancel request.
  // Ignore only that stale working event so cancellation remains authoritative.
  if (state === KiroState.WORKING && Date.now() < suppressWorkingUntil) {
    console.log('🛑 Ignored stale working hook after cancel');
    httpServer.setState(KiroState.IDLE);
    return;
  }

  console.log('🔔 Kiro hook →', state);
  const previousState = bridgeState;
  bridgeState = state;
  httpServer.setState(state);

  // Hook-based working: instant response (faster than file-based 3s poll)
  if (state === KiroState.WORKING && previousState !== KiroState.WORKING) {
    messageCount++;
    httpServer.setMessageCount(messageCount);
    lastMtimeChangeAt = Date.now();
    // Immediately read context usage for correct health level
    void readLatestSessionFile().then(({ usage, mtime, totalSize, parsedMediaCount }) => {
      updateMediaCount(parsedMediaCount);
      if (usage > 0) {
        contextUsagePercent = usage;
        lastPolledUsage = usage;
        lastSessionMtime = mtime;
        lastSessionSize = totalSize;
        httpServer.setHealth(Math.round(usage), getHealthLevel());
        console.log(`📊 Context: ${usage.toFixed(1)}% (${getHealthLevel()})`);
      }
    });
  }

  // Hook-based idle: instant response
  if (state === KiroState.IDLE && idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  // Hooks win per turn: a turn_start of the turn the hook just ended, read from the
  // session file one poll later, must not restart the ghost.
  if (state === KiroState.IDLE) {
    turnTracker.onStop(Date.now());
  }

});

// Auto-idle timer — fallback if neither a hook nor the session file ends the turn
let idleTimer: ReturnType<typeof setTimeout> | null = null;

/** (Re)arms the 2-minute fallback for the working period that is current now. */
function armIdleFallback(): void {
  if (idleTimer) clearTimeout(idleTimer);
  const armedFor = httpServer.getWorkingSince();
  idleTimer = setTimeout(() => {
    idleTimer = null;
    // Only for the working period it was armed for, never a newer one.
    if (httpServer.getState() !== KiroState.WORKING || httpServer.getWorkingSince() !== armedFor) return;
    bridgeState = KiroState.IDLE;
    httpServer.setState('idle');
    console.log('⏱️ Auto-idle fallback (2min)');
  }, 120000);
}

httpServer.onPrompt((text, id) => {
  console.log('💬 Sending prompt to Kiro IDE:', text);
  httpServer.setState('working');
  // File-scoped prompts carry the active editor file as a context reference;
  // the rest (workspace scope, git diff, bare nudge) go as plain text.
  if (isFileScopedPrompt(id)) {
    void shortcuts.sendToKiroChatWithFile(text);
  } else {
    void shortcuts.sendToKiroChat(text);
  }

  // Long fallback (2 min) in case neither a hook nor the session file ends the turn
  armIdleFallback();
});

httpServer.onSessionReset(() => {
  messageCount = 0;
  mediaCount = 0;
  contextUsagePercent = 0;
  lastPolledUsage = 0;
  bridgeState = KiroState.IDLE;
  suppressWorkingUntil = 0;
  lastSessionMtime = 0;
  lastSessionSize = 0;
  lastMtimeChangeAt = 0;
  httpServer.setHealth(0, 'normal');
  httpServer.setMessageCount(0);
  httpServer.setMediaState(0, MEDIA_LIMIT, false);
  console.log('📊 Session reset — context usage cleared');
});

httpServer.onNewSession(() => {
  messageCount = 0;
  mediaCount = 0;
  contextUsagePercent = 0;
  lastPolledUsage = 0;
  bridgeState = KiroState.IDLE;
  suppressWorkingUntil = 0;
  lastSessionMtime = 0;
  lastSessionSize = 0;
  lastMtimeChangeAt = 0;
  httpServer.setHealth(0, 'normal');
  httpServer.setMessageCount(0);
  httpServer.setMediaState(0, MEDIA_LIMIT, false);
  // Open new session in Kiro IDE: Cmd+L to focus chat, then Cmd+T for new session
  void (async () => {
    try {
      await shortcuts.execute('cmd+l');
      await new Promise(r => setTimeout(r, 200));
      await shortcuts.execute('cmd+t');
    } catch (error: any) {
      console.error('❌ Failed to open new Kiro IDE session:', error.message);
    }
  })();
  console.log('🆕 New session opened in Kiro IDE');
});

httpServer.onSnippet((text) => {
  shortcuts.appendToChat(text);
});

httpServer.onStruct(() => {
  void (async () => {
    try {
      // 1. Read current chat input text
      const userText = await shortcuts.readChatInput();
      if (!userText) {
        console.warn('📐 Struct: no text in chat input');
        return;
      }

      console.log(`📐 Structuring prompt: "${userText.substring(0, 50)}..."`);

      // 2. Build the restructure prompt and send to Kiro IDE chat
      const fullPrompt = `Rewrite the following as a clear, well-structured English prompt for an AI coding assistant. Only return the rewritten text, nothing else. No code blocks, no explanation.\n\n"${userText}"`;
      await shortcuts.replaceChatInput(fullPrompt);

      // 3. Press Enter to send
      await new Promise<void>((resolve) => {
        exec(`osascript -e 'tell application "System Events" to keystroke return'`, () => resolve());
      });

      console.log(`📐 Struct prompt sent to Kiro IDE`);
    } catch (error: any) {
      console.error('❌ Struct failed:', error.message);
    }
  })();
});

httpServer.onCancel(() => {
  suppressWorkingUntil = Date.now() + CANCEL_WORKING_SUPPRESSION_MS;
  turnTracker.onStop(Date.now());
  bridgeState = KiroState.IDLE;
  httpServer.setState(KiroState.IDLE);

  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }

  void shortcuts.cancelKiroGeneration().catch((error: Error) => {
    console.error('❌ Failed to cancel Kiro IDE generation:', error.message);
  });
});

httpServer.onScreenshot(() => {
  void shortcuts.screenshotToChat().catch((error: Error) => {
    console.error('❌ Screenshot failed:', error.message);
  });
});

httpServer.onInlineChat(() => {
  void shortcuts.execute('cmd+i').catch((error: Error) => {
    console.error('❌ Inline chat failed:', error.message);
  });
});

httpServer.onTerminalToChat(() => {
  void shortcuts.execute('cmd+shift+r').catch((error: Error) => {
    console.error('❌ Terminal to chat failed:', error.message);
  });
});

httpServer.onScreenRecord(() => {
  void shortcuts.screenRecordToChat().catch((error: Error) => {
    console.error('❌ Screen record failed:', error.message);
  });
});

httpServer.onAskKiro(() => {
  void shortcuts.askKiro().catch((error: Error) => {
    console.error('❌ Ask Kiro failed:', error.message);
  });
});

httpServer.onIPhoneCamera(() => {
  void shortcuts.iPhoneCameraToChat().catch((error: Error) => {
    console.error('❌ iPhone camera failed:', error.message);
  });
});

httpServer.setIPhoneCameraListeningGetter(() => shortcuts.isIPhoneCameraListening());

// Session navigation — direct, no threshold
httpServer.onSessionNavigate((ticks) => {
  const direction = ticks > 0 ? 'right' : 'left';
  void shortcuts.navigateKiroSession(direction).catch((error: any) => {
    console.error('❌ Session navigation failed:', error.message);
  });
  console.log(`🔄 Session navigate: ${direction}`);
});

httpServer.onModelSwitch((ticks) => {
  currentModelIndex += ticks > 0 ? 1 : -1;
  if (currentModelIndex < 0) currentModelIndex = AVAILABLE_MODELS.length - 1;
  if (currentModelIndex >= AVAILABLE_MODELS.length) currentModelIndex = 0;
  const model = AVAILABLE_MODELS[currentModelIndex]!;
  acpClient.setModel(model.id);
  console.log(`🤖 Model → ${model.name}`);
});

acpClient.onNotification((notification) => {
  console.log('📡 ACP →', notification.type);
});

// --- Start everything ---

await httpServer.start();

// Publish the per-launch token (mode 0600) for local callers such as the
// Kiro state hooks, and remove it on every shutdown path.
writeTokenFile(bridgeToken);
process.on('exit', () => removeTokenFile());
process.on('SIGINT', () => {
  removeTokenFile();
  process.exit(0);
});
process.on('SIGTERM', () => {
  removeTokenFile();
  process.exit(0);
});

await acpClient.connect();

import { exec } from 'node:child_process';

// Start always-on session file poller (detects working/idle from any workspace)
startAlwaysOnPoller();

console.log('');
console.log(`✅ MX Kiro Bridge ready!`);
console.log(`   Control port: http://127.0.0.1:${BRIDGE_HTTP_PORT} (localhost only, token required)`);
console.log(`   ACP: ${acpClient.isConnected() ? '🟢 connected' : '🟡 offline mode'}`);
console.log(`   Sessions: ${sessionMonitor.getSessionCount()} found`);
console.log(`   📂 Kiro turn detection from session files: ON (poll every ${FILE_POLL_INTERVAL_MS / 1000}s; hooks take priority)`);
console.log('');
if (acpClient.isConnected()) {
  console.log('   🎮 Ready — button presses will reach Kiro!');
} else {
  console.log('   ⚠️  Kiro CLI not available — prompts will be queued');
  console.log('   Install: curl -fsSL https://cli.kiro.dev/install | bash');
}

// Read initial context usage on startup
const { usage: initialUsage, mtime: initialMtime, totalSize: initialSize, parsedMediaCount: initialMedia } = await readLatestSessionFile();
updateMediaCount(initialMedia);
if (initialUsage > 0) {
  contextUsagePercent = initialUsage;
  lastPolledUsage = initialUsage; // Set baseline so we don't false-trigger on startup
  lastSessionMtime = initialMtime;
  lastSessionSize = initialSize;
  httpServer.setHealth(Math.round(initialUsage), getHealthLevel());
  console.log(`   📊 Context usage: ${initialUsage.toFixed(1)}% (health: ${getHealthLevel()})`);
}
