import { execFile, spawn } from 'node:child_process';
import { platform, tmpdir } from 'node:os';
import { unlinkSync, existsSync, rmSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, PhotoReceiver } from './photo-receiver.js';
import {
  buildQrPayload,
  buildUploadUrl,
  mintUploadToken,
  presentQrPng,
  removeQrArtifact,
  resolveReceiverAddress,
  scheduleQrCleanup,
  writeQrPng,
} from './qr-setup.js';

/** Bundle id of the Kiro IDE application. */
const KIRO_BUNDLE_ID = 'dev.kiro.desktop';

// Absolute paths, so no shell and no PATH lookup decides what runs.
const OSASCRIPT = '/usr/bin/osascript';
const PBPASTE = '/usr/bin/pbpaste';
const SIPS = '/usr/bin/sips';
const SCREENCAPTURE = '/usr/sbin/screencapture';
/** Where frames of an iPhone video are extracted before the confirmation. */
const IPHONE_FRAMES_DIR = '/tmp/kiro-iphone-frames';
const UPLOAD_PASTE_BUTTON = 'Paste into Kiro';

type OsascriptCallback = (error: Error | null, stdout: string, stderr: string) => void;

/**
 * Run an AppleScript (or JXA) source with osascript. The script is passed as a
 * single argv entry through execFile: no shell is involved, so nothing in the
 * script can break out into a shell command.
 */
export function runOsascript(
  script: string,
  options: { language?: 'JavaScript'; timeout?: number } = {},
  callback: OsascriptCallback = () => {},
): void {
  const args = options.language ? ['-l', options.language, '-e', script] : ['-e', script];
  execFile(OSASCRIPT, args, { timeout: options.timeout ?? 0 }, (error, stdout, stderr) => {
    callback(error, String(stdout), String(stderr));
  });
}

/**
 * Quote text as an AppleScript string literal. Backslash and double quote are
 * escaped, and line breaks and tabs become AppleScript escapes, so the text can
 * never end the literal and run as script.
 */
export function appleScriptString(text: string): string {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

/** Shortcut modifiers and the AppleScript `using` terms they map to. */
const SHORTCUT_MODIFIERS: ReadonlyMap<string, string> = new Map([
  ['cmd', 'command down'],
  ['shift', 'shift down'],
  ['ctrl', 'control down'],
  ['alt', 'option down'],
  ['opt', 'option down'],
]);

/** Named keys sent by key code. */
const SHORTCUT_SPECIAL_KEYS: ReadonlyMap<string, string> = new Map([
  ['f5', 'key code 96'],
  ['f1', 'key code 122'],
  ['f2', 'key code 120'],
  ['`', 'key code 50'],
  ['escape', 'key code 53'],
  ['return', 'key code 36'],
  ['tab', 'key code 48'],
  ['space', 'key code 49'],
]);

/** Single characters a shortcut may send with `keystroke`. */
const SHORTCUT_PLAIN_KEY = /^[a-z0-9,.\/=\-\[\];]$/;

/**
 * Turn a shortcut such as "cmd+shift+p", "f5" or "ctrl+`" into the AppleScript
 * that sends it, or null when any part is not on the allow-list: every modifier
 * must be known and the key must be a named key or one allowed character.
 */
export function buildShortcutScript(shortcut: string): string | null {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts.pop() || '';

  const appleModifiers: string[] = [];
  for (const modifier of parts) {
    const mapped = SHORTCUT_MODIFIERS.get(modifier);
    if (!mapped) return null;
    appleModifiers.push(mapped);
  }

  const special = SHORTCUT_SPECIAL_KEYS.get(key);
  let action: string;
  if (special) {
    action = special;
  } else if (SHORTCUT_PLAIN_KEY.test(key)) {
    action = `keystroke ${appleScriptString(key)}`;
  } else {
    return null;
  }

  const using = appleModifiers.length > 0 ? ` using {${appleModifiers.join(', ')}}` : '';
  return `tell application "System Events" to ${action}${using}`;
}

/** Longest path accepted into a `#[[file:...]]` reference. */
export const MAX_FILE_REFERENCE_PATH_LENGTH = 4096;

/**
 * Build Kiro's own file context reference for an absolute path, or null when the
 * path cannot be trusted. Rejects relative paths, absurd lengths, control
 * characters and any `]]` that would close the reference early.
 */
export function fileContextReference(path: string): string | null {
  if (!path.startsWith('/') || path.length > MAX_FILE_REFERENCE_PATH_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(path) || path.includes(']]')) return null;
  return `#[[file:${path}]]`;
}

/**
 * Executes keyboard shortcuts and sends prompts to Kiro IDE.
 * Uses AppleScript on macOS to send key events to the active application.
 */
export class ShortcutExecutor {
  /**
   * Send a keyboard shortcut to the active application.
   * Format: "cmd+shift+p", "f5", "ctrl+`"
   */
  async execute(shortcut: string): Promise<void> {
    if (platform() === 'darwin') {
      await this.executeMacOS(shortcut);
    } else {
      console.warn(`⚠️ Shortcut execution not yet implemented for ${platform()}`);
    }
  }

  /**
   * Send a prompt to Kiro IDE chat.
   * Activates Kiro, opens chat panel, types the prompt, and sends it.
   */
  async sendToKiroChat(prompt: string): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ sendToKiroChat not implemented for ${platform()}`);
      return;
    }


    // Do NOT press Cmd+L: recent Kiro versions attach the active editor file to
    // the message as context on focusContinueInput (unwanted). Activating Kiro
    // restores focus to the chat input, so we paste + send directly there.
    const script = `
tell application "Kiro" to activate
delay 0.3
tell application "System Events"
  set the clipboard to ${appleScriptString(prompt)}
  keystroke "v" using {command down}
  delay 0.2
  keystroke return
end tell
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) {
          console.error(`❌ sendToKiroChat failed:`, error.message);
          reject(error);
        } else {
          console.log(`🎯 Prompt sent to Kiro IDE chat`);
          resolve();
        }
      });
    });
  }

  /**
   * Absolute path of the file in Kiro's active editor, or null when there is no
   * Kiro window, no document, or an unsaved buffer. Reads the front window's
   * `AXDocument` accessibility attribute; never activates Kiro.
   */
  async activeKiroFilePath(): Promise<string | null> {
    if (platform() !== 'darwin') return null;

    const script = `
function run() {
  var se = Application('System Events');
  var procs = se.processes.whose({ bundleIdentifier: '${KIRO_BUNDLE_ID}' });
  if (procs.length === 0) return '';
  var windows = procs[0].windows;
  if (windows.length === 0) return '';
  try {
    var value = windows[0].attributes.byName('AXDocument').value();
    return value ? String(value) : '';
  } catch (e) { return ''; }
}
    `.trim();

    const url = await new Promise<string>((resolve) => {
      runOsascript(script, { language: 'JavaScript', timeout: 5000 }, (error, stdout) => {
        if (error) {
          console.warn(`⚠️ activeKiroFilePath failed: ${error.message}`);
          resolve('');
        } else {
          resolve(stdout.trim());
        }
      });
    });

    if (!url.startsWith('file://')) return null;
    try {
      return fileURLToPath(url);
    } catch {
      return null;
    }
  }

  /**
   * Send a prompt to Kiro IDE chat with the active editor file attached as
   * context, using Kiro's own `#[[file:<path>]]` reference syntax.
   * With no saved file open nothing is sent — the user gets a notification
   * instead of a prompt that silently lacks the file it talks about.
   */
  async sendToKiroChatWithFile(prompt: string): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ sendToKiroChatWithFile not implemented for ${platform()}`);
      return;
    }

    const path = await this.activeKiroFilePath();
    const reference = path === null ? null : fileContextReference(path);

    if (reference === null) {
      console.warn('📄 No saved file in Kiro active editor — prompt not sent');
      await this.showNotification(
        '📄 No File Open',
        'Open a saved file in Kiro first. Nothing was sent.',
        true,
      );
      return;
    }

    await this.withClipboard(async () => {
      await this.writeClipboard(`${reference} ${prompt}`);

      const script = `
tell application "Kiro" to activate
delay 0.3
tell application "System Events"
  keystroke "v" using {command down}
  delay 0.2
  keystroke return
end tell
      `.trim();

      await new Promise<void>((resolve, reject) => {
        runOsascript(script, {}, (error) => {
          if (error) {
            console.error(`❌ sendToKiroChatWithFile failed:`, error.message);
            reject(error);
          } else {
            resolve();
          }
        });
      });
    });

    console.log(`🎯 Prompt sent to Kiro IDE chat with file context: ${path}`);
  }

  /** Write text to the system clipboard with explicit UTF-8. */
  private writeClipboard(text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const pbcopy = spawn('pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
      pbcopy.stdin.write(text, 'utf8');
      pbcopy.stdin.end();
      pbcopy.on('close', () => resolve());
      pbcopy.on('error', reject);
    });
  }

  /**
   * Run an action that uses the clipboard, then put the user's own clipboard
   * text back. Restoring is best effort: it must never fail the action.
   */
  private async withClipboard(action: () => Promise<void>): Promise<void> {
    const saved = await new Promise<string | null>((resolve) => {
      execFile(PBPASTE, [], { encoding: 'buffer' }, (error, stdout) => {
        if (error) resolve(null);
        else resolve((stdout as unknown as Buffer).toString('utf8'));
      });
    });

    try {
      await action();
    } finally {
      if (saved !== null) {
        // Give the paste time to land before the clipboard changes under it.
        await new Promise((r) => setTimeout(r, 300));
        await this.writeClipboard(saved).catch(() => {});
      }
    }
  }

  /**
   * Append text to Kiro chat input WITHOUT sending Enter.
   * Useful for snippet buttons that add suffix text to user's prompt.
   */
  async appendToChat(text: string): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ appendToChat not implemented for ${platform()}`);
      return;
    }

    // Snippet buttons are meant to APPEND to a prompt the user is already
    // typing, so the chat input is already focused. We must NOT press Cmd+L:
    // in recent Kiro versions kiroAgent.focusContinueInput attaches the active
    // editor file to the message as context (unwanted). So we just paste into
    // whatever field currently has focus (the chat input).
    // 1. Activate Kiro (bring to front if backgrounded)
    // 2. Paste snippet text at the current cursor position
    // 3. Do NOT press Enter — user will send manually
    const script = `
tell application "Kiro" to activate
delay 0.2
tell application "System Events"
  set the clipboard to ${appleScriptString(` ${text}`)}
  keystroke "v" using {command down}
end tell
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) {
          console.error(`❌ appendToChat failed:`, error.message);
          reject(error);
        } else {
          console.log(`📝 Snippet appended to Kiro chat`);
          resolve();
        }
      });
    });
  }

  /**
   * Read the current text from Kiro chat input.
   * Activates Kiro, selects all text in input, copies to clipboard, returns it.
   */
  async readChatInput(): Promise<string> {
    if (platform() !== 'darwin') {
      return '';
    }

    // Select all and copy
    const script = `
tell application "Kiro" to activate
delay 0.2
tell application "System Events"
  keystroke "l" using {command down}
  delay 0.2
  keystroke "a" using {command down}
  delay 0.1
  keystroke "c" using {command down}
  delay 0.2
end tell
    `.trim();

    await new Promise<void>((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    // Read clipboard directly from Node with explicit UTF-8
    return new Promise((resolve, reject) => {
      execFile(PBPASTE, [], { encoding: 'buffer' }, (error, stdout) => {
        if (error) reject(error);
        else resolve((stdout as unknown as Buffer).toString('utf8').trim());
      });
    });
  }

  /**
   * Replace the current Kiro chat input text with new text.
   * Does NOT press Enter — user reviews and sends manually.
   */
  async replaceChatInput(text: string): Promise<void> {
    if (platform() !== 'darwin') {
      return;
    }

    // Copy text to clipboard via Node.js spawn (proper UTF-8)
    await new Promise<void>((resolve, reject) => {
      const pbcopy = spawn('pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
      pbcopy.stdin.write(text, 'utf8');
      pbcopy.stdin.end();
      pbcopy.on('close', () => resolve());
      pbcopy.on('error', reject);
    });

    // Select all in chat input and paste
    const script = `
tell application "Kiro" to activate
delay 0.2
tell application "System Events"
  keystroke "l" using {command down}
  delay 0.2
  keystroke "a" using {command down}
  delay 0.1
  keystroke "v" using {command down}
end tell
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) {
          console.error(`❌ replaceChatInput failed:`, error.message);
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  /**
   * Cancel the active Kiro chat request using Kiro's chat cancel shortcut.
   * Kiro must have chat focus for Ctrl+C to resolve to workbench.action.chat.cancel.
   */
  async cancelKiroGeneration(): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ cancelKiroGeneration not implemented for ${platform()}`);
      return;
    }

    const script = `
tell application "Kiro" to activate
delay 0.2
tell application "System Events"
  keystroke "c" using {control down}
end tell
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) {
          console.error(`❌ cancelKiroGeneration failed:`, error.message);
          reject(error);
        } else {
          console.log(`🛑 Cancel shortcut sent to Kiro IDE`);
          resolve();
        }
      });
    });
  }

  /**
   * Navigate between Kiro session tabs.
   * Activates Kiro, focuses chat, then sends Cmd+Alt+Right or Cmd+Alt+Left.
   * Optimized for rapid sequential calls (dial rotation).
   */
  async navigateKiroSession(direction: 'left' | 'right'): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ navigateKiroSession not implemented for ${platform()}`);
      return;
    }

    // key code 123 = Left arrow, 124 = Right arrow
    const keyCode = direction === 'right' ? 124 : 123;

    // Minimal delay — Kiro should already be active from prior interaction
    const script = `
tell application "Kiro" to activate
tell application "System Events"
  key code ${keyCode} using {command down, option down}
end tell
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) {
          console.error(`❌ navigateKiroSession failed:`, error.message);
          reject(error);
        } else {
          console.log(`🔄 Session tab: ${direction}`);
          resolve();
        }
      });
    });
  }

  /**
   * Send vertical scroll to Kiro IDE chat panel.
   * Moves cursor to chat area, clicks to acquire focus, scrolls, then restores cursor.
   */
  async scrollKiro(ticks: number): Promise<void> {
    if (platform() !== 'darwin') {
      return;
    }

    const scrollLines = -ticks * 12;

    const script = `
ObjC.import('CoreGraphics');

// Save current mouse position
var currentEvent = $.CGEventCreate(null);
var currentPos = $.CGEventGetLocation(currentEvent);
var savedX = currentPos.x;
var savedY = currentPos.y;

// Get Kiro window bounds via System Events
var kiroApp = Application('System Events').processes.byName('Kiro');
var win = kiroApp.windows[0];
var pos = win.position();
var sz = win.size();
var winX = pos[0];
var winY = pos[1];
var winW = sz[0];
var winH = sz[1];

// Target: chat panel area (right 75%, height 40%)
var targetX = winX + winW * 0.75;
var targetY = winY + winH * 0.4;
var targetPoint = $.CGPointMake(targetX, targetY);

// Move mouse to chat area
var moveEvent = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, targetPoint, 0);
$.CGEventPost($.kCGHIDEventTap, moveEvent);

delay(0.02);

// Click to acquire focus on chat panel
var mouseDown = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, targetPoint, 0);
var mouseUp = $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, targetPoint, 0);
$.CGEventPost($.kCGHIDEventTap, mouseDown);
delay(0.01);
$.CGEventPost($.kCGHIDEventTap, mouseUp);

delay(0.02);

// Scroll
var scrollEvent = $.CGEventCreateScrollWheelEvent(null, 0, 1, ${scrollLines});
$.CGEventPost($.kCGHIDEventTap, scrollEvent);

// Restore mouse position
delay(0.02);
var restorePoint = $.CGPointMake(savedX, savedY);
var restoreEvent = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, restorePoint, 0);
$.CGEventPost($.kCGHIDEventTap, restoreEvent);
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, { language: 'JavaScript' }, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  /**
   * Copy currently selected text from any app and send it to Kiro chat.
   * Like ChatGPT's "Ask ChatGPT" — select text anywhere, press button, Kiro answers.
   */
  async askKiro(): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ askKiro not implemented for ${platform()}`);
      return;
    }

    // 1. Clear clipboard first, then copy — if clipboard stays empty, nothing was selected
    await new Promise<void>((resolve) => {
      const pbcopy = spawn('pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
      pbcopy.stdin.write('', 'utf8');
      pbcopy.stdin.end();
      pbcopy.on('close', () => resolve());
    });

    // 2. Copy selected text from whatever app is active (Cmd+C)
    const script = `
tell application "System Events"
  keystroke "c" using {command down}
end tell
delay 0.3
    `.trim();

    await new Promise<void>((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    // 3. Read clipboard
    const text = await new Promise<string>((resolve, reject) => {
      execFile(PBPASTE, [], { encoding: 'buffer' }, (error, stdout) => {
        if (error) reject(error);
        else resolve((stdout as unknown as Buffer).toString('utf8').trim());
      });
    });

    if (!text) {
      console.warn('❓ Ask Kiro: no text selected');
      return;
    }

    // 4. Send to Kiro chat as-is
    await this.sendToKiroChat(text);
    console.log(`❓ Ask Kiro: sent "${text.substring(0, 50)}..."`);
  }

  /**
   * Record the screen for 5 seconds by taking periodic screenshots.
   * Takes 5 full-screen screenshots at 1-second intervals, resizes them to max 1280px width,
   * and converts to JPEG to stay well under Kiro's 10MB image size limit.
   * Pastes all frames into Kiro chat.
   */
  async screenRecordToChat(): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ screenRecordToChat not implemented for ${platform()}`);
      return;
    }

    const framesDir = '/tmp/kiro-screen-frames';
    // Show a dialog with mode selection
    // Quick: 5 frames, 2s interval (~8s total)
    // Long: 10 frames, 2s interval (~18s total)
    const modeResult = await new Promise<string>((resolve, reject) => {
      runOsascript('display dialog "Screen Recording" & return & return & "Quick: 5 frames (~2s)" & return & "Long: 10 frames (~7s)" buttons {"Cancel", "Long", "Quick"} default button "Quick" with title "Kiro Screen Record" with icon caution', { timeout: 30000 }, (error, stdout) => {
        if (error) {
          reject(new Error('cancelled'));
        } else {
          resolve(stdout.trim());
        }
      });
    });

    const isLong = modeResult.includes('Long');
    const frameCount = isLong ? 10 : 5;
    const intervalMs = isLong ? 800 : 500;
    const maxWidth = 1280;

    const { mkdirSync, rmSync, statSync } = await import('node:fs');

    if (existsSync(framesDir)) {
      rmSync(framesDir, { recursive: true });
    }
    mkdirSync(framesDir, { recursive: true });

    console.log(`🎬 User selected ${isLong ? 'Long' : 'Quick'} mode (${frameCount} frames, ${intervalMs}ms interval)...`);

    // Notify recording start
    runOsascript(`display notification "Recording ${frameCount} frames..." with title "🎬 Started"`);

    // Phase 1: Capture all frames as fast as possible (PNG only)
    const capturedPngs: string[] = [];
    let captureFailure = '';

    for (let i = 1; i <= frameCount; i++) {
      if (i > 1) {
        await new Promise(r => setTimeout(r, intervalMs));
      }

      const framePng = `${framesDir}/frame-${String(i).padStart(2, '0')}.png`;

      // Capture full screen silently. screencapture reports a denied Screen
      // Recording permission by writing no file, so the exit status alone is
      // not enough — the file has to be there and be non-empty.
      const captureError = await new Promise<string>((resolve) => {
        execFile(SCREENCAPTURE, ['-x', framePng], { env: { ...process.env, PATH: '/usr/sbin:/usr/bin:/bin:/usr/local/bin:' + (process.env.PATH || '') } }, (error, _stdout, stderr) => {
          const message = (stderr || '').trim() || error?.message || '';
          if (error) resolve(message || `screencapture exited with an error`);
          else if (!existsSync(framePng) || statSync(framePng).size === 0) resolve(message || 'screencapture wrote no image');
          else resolve('');
        });
      });

      if (captureError) {
        if (!captureFailure) captureFailure = captureError;
        console.error(`❌ Screen record: frame ${i} capture failed — ${captureError}`);
        continue;
      }

      capturedPngs.push(framePng);
    }

    if (capturedPngs.length === 0) {
      // The usual cause is the macOS Screen Recording permission: the Bridge
      // runs as a child of Logi Plugin Service, so the grant has to be on Logi
      // Options+, not on a terminal. Name the real error too — a zero-frame
      // recording must explain itself instead of claiming "0 frames sent".
      const reason = captureFailure || 'screencapture produced no image';
      console.error(`❌ Screen record captured 0 of ${frameCount} frames — ${reason}`);
      void this.showNotification(
        '🎬 Screen Record Failed',
        `No frames captured: ${reason}. Most likely Logi Options+ lacks Screen Recording permission — grant it in System Settings > Privacy & Security > Screen & System Audio Recording, then restart Logi Options+.`,
        true,
      );
      try { rmSync(framesDir, { recursive: true }); } catch {}
      throw new Error(`screen record captured 0 of ${frameCount} frames — ${reason}`);
    }

    console.log(`🎬 Captured ${capturedPngs.length}/${frameCount} frames, resizing...`);

    // Phase 2: Resize and convert to JPEG (no time pressure).
    // If sips fails, keep the original PNG rather than losing the frame —
    // same fallback screenshotToChat uses.
    const frames: string[] = [];

    for (const framePng of capturedPngs) {
      const frameJpg = framePng.replace(/\.png$/, '.jpg');

      await new Promise<void>((resolve) => {
        execFile(SIPS, ['--resampleWidth', String(maxWidth), '--setProperty', 'format', 'jpeg', '--setProperty', 'formatOptions', '70', framePng, '--out', frameJpg], () => resolve());
      });

      if (existsSync(frameJpg) && statSync(frameJpg).size > 0) {
        frames.push(frameJpg);
        // Remove the large PNG
        try { rmSync(framePng); } catch {}
      } else {
        console.warn(`⚠️ Screen record: sips could not convert ${framePng}, sending the PNG instead`);
        frames.push(framePng);
      }
    }

    console.log(`🎬 Captured ${frames.length} frames, sending to Kiro...`);

    // Show completion notification
    void this.showNotification('🎬 Recording Complete', `Sending ${frames.length} frames to Kiro...`, false);

    // Paste frames one by one into Kiro chat
    // Extra activation and delay to ensure Kiro is truly focused
    const pasteScript = `
ObjC.import('AppKit');

var kiro = Application('Kiro');
kiro.activate();
delay(0.5);
kiro.activate();
delay(0.3);
var se = Application('System Events');
// Focus the chat input before pasting. If focus was on an editor or the side
// file-viewer tab, activating Kiro alone leaves focus there and the frames get
// pasted into the wrong place. Cmd+L (kiroAgent.focusChatInput) reliably moves
// focus into the chat input. We are already attaching files here.
se.keystroke('l', {using: 'command down'});
delay(0.5);

var files = [${frames.map(f => JSON.stringify(f)).join(', ')}];
var pasteboard = $.NSPasteboard.generalPasteboard;

for (var i = 0; i < files.length; i++) {
  pasteboard.clearContents;
  var fileURL = $.NSURL.fileURLWithPath(files[i]);
  pasteboard.writeObjects($.NSArray.arrayWithObject(fileURL));
  delay(0.3);
  se.keystroke('v', {using: 'command down'});
  delay(0.5);
}

'done';
    `.trim();

    await new Promise<void>((resolve, reject) => {
      runOsascript(pasteScript, { language: 'JavaScript', timeout: 20000 }, (error) => {
        if (error) {
          console.error('❌ screenRecordToChat paste failed:', error.message);
          reject(error);
        } else {
          resolve();
        }
      });
    });

    // Cleanup after 30 seconds
    setTimeout(() => {
      try { rmSync(framesDir, { recursive: true }); } catch {}
    }, 30000);

    console.log('🎬 Screen recording frames sent to Kiro chat');
  }

  /**
   * Take an interactive screenshot and attach it to the active Kiro chat input.
   * Uses Cmd+Shift+4 → waits for file → compresses to JPEG → pastes into Kiro.
   */
  async screenshotToChat(): Promise<void> {
    if (platform() !== 'darwin') {
      console.warn(`⚠️ screenshotToChat not implemented for ${platform()}`);
      return;
    }

    // Step 1: JXA triggers Cmd+Shift+4, returns new screenshot file path
    const detectScript = `
ObjC.import('Foundation');
ObjC.import('CoreGraphics');

var fm = $.NSFileManager.defaultManager;
var desktopPath = ObjC.unwrap($.NSHomeDirectory()) + '/Desktop';

var pipe = $.NSPipe.pipe;
var task = $.NSTask.alloc.init;
task.launchPath = '/usr/bin/defaults';
task.arguments = $(['read', 'com.apple.screencapture', 'location']);
task.standardOutput = pipe;
try {
  task.launch;
  task.waitUntilExit;
  var data = pipe.fileHandleForReading.readDataToEndOfFile;
  var output = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)).trim();
  if (output && output.length > 0) desktopPath = output;
} catch(e) {}

var beforeFiles = ObjC.unwrap(fm.contentsOfDirectoryAtPathError(desktopPath, null)) || [];
var beforeSet = {};
for (var i = 0; i < beforeFiles.length; i++) {
  beforeSet[ObjC.unwrap(beforeFiles[i])] = true;
}

var keyDown = $.CGEventCreateKeyboardEvent(null, 21, true);
var keyUp = $.CGEventCreateKeyboardEvent(null, 21, false);
var flags = $.kCGEventFlagMaskCommand | $.kCGEventFlagMaskShift;
$.CGEventSetFlags(keyDown, flags);
$.CGEventSetFlags(keyUp, flags);
$.CGEventPost($.kCGHIDEventTap, keyDown);
$.CGEventPost($.kCGHIDEventTap, keyUp);

var newFile = null;
for (var attempt = 0; attempt < 300; attempt++) {
  delay(0.1);
  var afterFiles = ObjC.unwrap(fm.contentsOfDirectoryAtPathError(desktopPath, null)) || [];
  for (var j = 0; j < afterFiles.length; j++) {
    var fname = ObjC.unwrap(afterFiles[j]);
    if (fname.charAt(0) === '.') continue;
    if (!beforeSet[fname] && fname.indexOf('Screen') !== -1 && (fname.indexOf('.png') !== -1 || fname.indexOf('.jpg') !== -1)) {
      newFile = desktopPath + '/' + fname;
      break;
    }
  }
  if (newFile) break;
}

newFile || 'cancelled';
    `.trim();

    const filePath = await new Promise<string>((resolve, reject) => {
      runOsascript(detectScript, { language: 'JavaScript', timeout: 35000 }, (error, stdout) => {
        if (error) {
          reject(error);
        } else {
          resolve(stdout.trim());
        }
      });
    });

    if (filePath === 'cancelled') {
      console.log('📸 Screenshot cancelled by user');
      throw new Error('cancelled');
    }

    // Step 2: Compress with sips (JPEG, max 1920px)
    const compressedPath = filePath.replace('.png', '-kiro.jpg');
    await new Promise<void>((resolve) => {
      execFile(SIPS, ['--resampleWidth', '1920', '--setProperty', 'format', 'jpeg', '--setProperty', 'formatOptions', '80', filePath, '--out', compressedPath], { timeout: 10000 }, () => resolve());
    });

    const finalPath = existsSync(compressedPath) ? compressedPath : filePath;
    console.log(`📸 Screenshot: ${existsSync(compressedPath) ? 'compressed' : 'original'}`);

    // Step 3: Paste into Kiro
    await this.pasteFileIntoKiroChat(finalPath);

    // Step 4: Cleanup
    setTimeout(() => {
      try { if (existsSync(filePath)) unlinkSync(filePath); } catch {}
      try { if (existsSync(compressedPath)) unlinkSync(compressedPath); } catch {}
    }, 5000);
  }

  /**
   * Paste a file into Kiro chat input as an attachment.
   * Copies file URL to NSPasteboard, activates Kiro, focuses chat, pastes.
   */
  async pasteFileIntoKiroChat(filePath: string): Promise<void> {
    if (platform() !== 'darwin') return;

    const script = `
ObjC.import('AppKit');
var fileURL = $.NSURL.fileURLWithPath(${JSON.stringify(filePath)});
var pasteboard = $.NSPasteboard.generalPasteboard;
pasteboard.clearContents;
pasteboard.writeObjects($.NSArray.arrayWithObject(fileURL));
var kiro = Application('Kiro');
kiro.activate();
delay(0.3);
var se = Application('System Events');
// Explicitly focus the chat input before pasting. When the last focus was an
// editor or the side file-viewer tab, activating Kiro alone leaves focus there
// and the file gets pasted/dropped into the wrong place (e.g. the project).
// Cmd+L is bound to kiroAgent.focusChatInput, so it moves focus into the chat
// input reliably. We are already attaching a file here, so the editor-context
// side effect is irrelevant for this paste path.
se.keystroke('l', {using: 'command down'});
delay(0.2);
se.keystroke('v', {using: 'command down'});
'done';
    `.trim();

    return new Promise((resolve, reject) => {
      runOsascript(script, { language: 'JavaScript', timeout: 10000 }, (error) => {
        if (error) {
          console.error(`❌ pasteFileIntoKiroChat failed:`, error.message);
          reject(error);
        } else {
          console.log(`📎 File pasted into Kiro chat`);
          resolve();
        }
      });
    });
  }

  /**
   * iPhone Record → Kiro Chat flow.
   * Opens HTTP receiver, waits for photo/video from iPhone Shortcut.
   * Photo: paste directly. Video: ffmpeg frame extraction → paste all frames.
   */
  private photoReceiver = new PhotoReceiver();

  /** True while the Mac confirmation for a received upload is open (or being prepared). */
  private confirming = false;

  isIPhoneCameraListening(): boolean {
    return this.photoReceiver.isListening() || this.confirming;
  }

  async iPhoneCameraToChat(frontmost = false): Promise<void> {
    if (platform() !== 'darwin') return;

    if (this.isIPhoneCameraListening()) {
      console.log('📱 Already waiting for iPhone media, ignoring');
      return;
    }

    const port = 9849;
    const savePath = '/tmp/kiro-iphone-media';

    // One-time token per press: the receiver answers on /u/<token> and nowhere else.
    const uploadToken = mintUploadToken();

    let host: string;
    try {
      host = await resolveReceiverAddress();
    } catch (error: any) {
      await this.showNotification('📱 iPhone Camera', error?.message || 'No network address available', true);
      return;
    }

    const uploadUrl = buildUploadUrl(host, port, uploadToken);
    const window = `Port ${port} is open on ${host} for 60 seconds and accepts exactly one upload.`;

    // Disclosure: the user sees what is opened, for how long, and how often it fires.
    let qrPath: string | null = null;
    try {
      qrPath = await writeQrPng(buildQrPayload(uploadUrl));
      await presentQrPng(qrPath);
      scheduleQrCleanup(qrPath);
      await this.showNotification('📱 iPhone Camera', `Scan the QR code that just opened (${uploadUrl}). ${window}`, false);
    } catch (error: any) {
      // Headless fallback: no QR, so hand the user the full URL and the token.
      if (qrPath) {
        await removeQrArtifact(qrPath).catch(() => {});
      }
      console.error(`📱 QR code unavailable: ${error?.message || error}`);
      await this.showNotification('📱 iPhone Camera', `QR code unavailable. Upload to ${uploadUrl} (token ${uploadToken}). ${window}`, false);
    }

    const result = await this.photoReceiver.start({
      port,
      host,
      timeoutMs: 60_000,
      savePath,
      uploadToken,
      maxImageBytes: MAX_IMAGE_BYTES,
      maxVideoBytes: MAX_VIDEO_BYTES,
    });

    if (!result.success) {
      await this.showNotification('📱 iPhone Camera', result.error || 'Timed out', true);
      return;
    }

    const filePath = result.filePath!;
    const isVideo = result.isVideo ?? (filePath.endsWith('.mp4') || filePath.endsWith('.mov'));
    const remoteAddress = result.remoteAddress || 'an unknown address';

    // Nothing reaches Kiro until the user approves on the Mac; reject is the default.
    this.confirming = true;
    try {
      let frames: string[] = [];
      let previewSource = filePath;
      if (isVideo) {
        await this.showNotification('📱 iPhone Camera', 'Video received! Extracting frames...', false);
        try {
          frames = await this.extractVideoFrames(filePath);
        } catch (error) {
          this.discardIPhoneMedia(filePath);
          throw error;
        }
        if (frames.length === 0) {
          this.discardIPhoneMedia(filePath);
          return;
        }
        previewSource = frames[0]!;
      } else {
        await this.showNotification('📱 iPhone Camera', 'Photo received!', false);
      }
      const iconPath = await this.buildPreviewIcon(previewSource);
      let approved: boolean;
      try {
        approved = await this.confirmUpload({ remoteAddress, isVideo, size: result.size ?? 0, iconPath, frontmost });
      } finally {
        if (iconPath) await rm(dirname(iconPath), { recursive: true, force: true }).catch(() => {});
      }
      if (!approved) {
        this.discardIPhoneMedia(filePath);
        console.log(`📱 Upload from ${remoteAddress} discarded`);
        await this.showNotification('📱 iPhone Camera', `Discarded the upload from ${remoteAddress}.`, false);
        return;
      }
      if (isVideo) {
        await this.pasteVideoFrames(frames, filePath);
      } else {
        await this.pasteFileIntoKiroChat(filePath);
        setTimeout(() => { try { if (existsSync(filePath)) unlinkSync(filePath); } catch {} }, 5000);
      }
    } finally {
      this.confirming = false;
    }
  }

  /** Delete a received upload and any frames extracted from it, right away. */
  private discardIPhoneMedia(filePath: string): void {
    try { if (existsSync(filePath)) unlinkSync(filePath); } catch {}
    try { rmSync(IPHONE_FRAMES_DIR, { recursive: true, force: true }); } catch {}
  }

  /**
   * Temporary 256x256 .icns of the image for the confirmation dialog
   * (`display dialog … with icon` takes an .icns file). Null when sips fails.
   */
  private async buildPreviewIcon(src: string): Promise<string | null> {
    let dir: string | null = null;
    try {
      dir = await mkdtemp(join(tmpdir(), 'kirocan-preview-'));
      const tmpPng = join(dir, 'preview.png');
      const icnsPath = join(dir, 'preview.icns');
      const sips = (args: string[]) => new Promise<void>((resolve, reject) => {
        execFile(SIPS, args, { timeout: 15000 }, (error) => {
          if (error) reject(error); else resolve();
        });
      });
      await sips(['-Z', '256', '--padToHeightWidth', '256', '256', src, '--out', tmpPng]);
      await sips(['-s', 'format', 'icns', tmpPng, '--out', icnsPath]);
      return icnsPath;
    } catch (error: any) {
      console.warn(`📱 Preview not available: ${error?.message || error}`);
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
      return null;
    }
  }

  /**
   * Ask on the Mac whether the received upload may be pasted into Kiro. True only
   * for "Paste into Kiro"; Discard, Escape, the 60 s give-up and any error are false.
   */
  private confirmUpload(info: { remoteAddress: string; isVideo: boolean; size: number; iconPath: string | null; frontmost: boolean }): Promise<boolean> {
    const lines = [
      `Upload from ${info.remoteAddress}`,
      `${info.isVideo ? 'Video' : 'Photo'}, ${(info.size / (1024 * 1024)).toFixed(1)} MB`,
      'Paste only if your iPhone said "Sent to Kiro".',
    ];
    if (!info.iconPath) lines.push('Preview not available.');
    const icon = info.iconPath ? `with icon (POSIX file ${appleScriptString(info.iconPath)})` : 'with icon caution';
    const dialog = `display dialog ${appleScriptString(lines.join('\n'))} with title "Kirocan iPhone Upload" ` +
      `buttons {"Discard", "${UPLOAD_PASTE_BUTTON}"} default button "Discard" cancel button "Discard" ${icon} giving up after 60`;
    // With System Events already allowed (checked by the plugin without a prompt),
    // it brings the dialog to the front; if it cannot be used, fall back to the plain dialog.
    const body = info.frontmost
      ? [
          'try',
          'with timeout of 90 seconds',
          'tell application "System Events"',
          'activate',
          `set r to ${dialog}`,
          'end tell',
          'end timeout',
          'on error errText number errNum',
          'if errNum is -128 then error number -128',
          'if errNum is -1712 then return "GAVE_UP"',
          'if errNum is not in {-1743, -1744, -600, -10004} then error errText number errNum',
          'activate',
          `set r to ${dialog}`,
          'end try',
        ]
      : ['activate', `set r to ${dialog}`];
    const script = [...body, 'if gave up of r then return "GAVE_UP"', 'return button returned of r'].join('\n');
    return new Promise((resolve) => {
      runOsascript(script, { timeout: 100000 }, (error, stdout) => {
        resolve(!error && stdout.trim() === UPLOAD_PASTE_BUTTON);
      });
    });
  }

  /**
   * Extract video frames with ffmpeg (1fps, max 8).
   * Frames keep the orientation the camera recorded; ffmpeg already honours the
   * video's rotation metadata, so we never transpose it ourselves.
   */
  private async extractVideoFrames(videoPath: string): Promise<string[]> {
    const { mkdirSync, readdirSync, rmSync } = await import('node:fs');
    const framesDir = IPHONE_FRAMES_DIR;

    if (existsSync(framesDir)) { rmSync(framesDir, { recursive: true }); }
    mkdirSync(framesDir, { recursive: true });

    // Probe dimensions for logging only — orientation is left as recorded
    const dims = await new Promise<string>((resolve) => {
      execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', videoPath], { timeout: 10000 }, (_err, out) => resolve(out?.trim() || ''));
    });

    if (dims) {
      const [w, h] = dims.split(',').map(Number);
      if (w && h) { console.log(`📱 Video ${w}x${h}`); }
    }

    const vf = 'fps=1,scale=1280:-2';

    await new Promise<void>((resolve, reject) => {
      execFile('ffmpeg', ['-i', videoPath, '-vf', vf, '-q:v', '4', `${framesDir}/frame-%02d.jpg`, '-y'], { timeout: 30000 }, (error) => {
        if (error) { reject(error); } else { resolve(); }
      });
    });

    let frames = readdirSync(framesDir).filter(f => f.endsWith('.jpg')).sort().map(f => `${framesDir}/${f}`);

    if (frames.length === 0) {
      await this.showNotification('📱 iPhone Camera', 'No frames extracted', true);
      return [];
    }

    // Cap at 8 frames — evenly distributed (always include first and last)
    if (frames.length > 8) {
      const selected: string[] = [frames[0]!];
      const step = (frames.length - 1) / 7;
      for (let i = 1; i < 7; i++) {
        selected.push(frames[Math.round(i * step)]!);
      }
      selected.push(frames[frames.length - 1]!);
      frames = selected;
      console.log(`📱 Capped to 8 frames (from ${readdirSync(framesDir).filter(f => f.endsWith('.jpg')).length})`);
    }

    return frames;
  }

  /** Paste extracted frames into Kiro chat, then remove them and the video. */
  private async pasteVideoFrames(frames: string[], videoPath: string): Promise<void> {
    const framesDir = IPHONE_FRAMES_DIR;

    console.log(`📱 Sending ${frames.length} frames to Kiro`);

    const pasteScript = `
ObjC.import('AppKit');
var kiro = Application('Kiro');
kiro.activate();
delay(0.5);
var se = Application('System Events');
// Focus the chat input before pasting. If focus was on an editor or the side
// file-viewer tab, activating Kiro alone leaves focus there and the frames get
// pasted into the wrong place. Cmd+L (kiroAgent.focusChatInput) reliably moves
// focus into the chat input. We are already attaching files here.
se.keystroke('l', {using: 'command down'});
delay(0.5);
var files = [${frames.map(f => JSON.stringify(f)).join(', ')}];
var pasteboard = $.NSPasteboard.generalPasteboard;
for (var i = 0; i < files.length; i++) {
  pasteboard.clearContents;
  var fileURL = $.NSURL.fileURLWithPath(files[i]);
  pasteboard.writeObjects($.NSArray.arrayWithObject(fileURL));
  delay(0.3);
  se.keystroke('v', {using: 'command down'});
  delay(0.5);
}
'done';
    `.trim();

    await new Promise<void>((resolve, reject) => {
      runOsascript(pasteScript, { language: 'JavaScript', timeout: 30000 }, (error) => {
        if (error) { reject(error); } else { resolve(); }
      });
    });

    setTimeout(() => {
      try { rmSync(framesDir, { recursive: true }); } catch {}
      try { if (existsSync(videoPath)) unlinkSync(videoPath); } catch {}
    }, 30000);

    console.log(`📱 ${frames.length} iPhone video frames sent to Kiro`);
  }

  private async showNotification(title: string, message: string, sound: boolean): Promise<void> {
    const soundClause = sound ? ' sound name "Submarine"' : '';
    runOsascript(`display notification ${appleScriptString(message)} with title ${appleScriptString(title)}${soundClause}`);
  }

  private async executeMacOS(shortcut: string): Promise<void> {
    // Only allow-listed modifiers and keys ever reach AppleScript.
    const script = buildShortcutScript(shortcut);
    if (script === null) {
      console.error(`❌ Shortcut rejected (not on the allow-list): ${JSON.stringify(shortcut)}`);
      throw new Error('shortcut not allowed');
    }

    return new Promise((resolve, reject) => {
      runOsascript(script, {}, (error) => {
        if (error) {
          console.error(`❌ Shortcut failed: ${shortcut}`, error.message);
          reject(error);
        } else {
          console.log(`⌨️ Shortcut sent: ${shortcut}`);
          resolve();
        }
      });
    });
  }
}
