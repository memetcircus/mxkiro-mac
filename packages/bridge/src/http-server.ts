import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { KiroState } from '@mxkiro/shared';
import { checkRequest } from './auth.js';
import { getPrompt, getSnippet } from './prompt-catalog.js';

// Request bodies only ever carry a prompt id — anything larger is bogus.
const MAX_BODY_BYTES = 8 * 1024;

type StateChangeHandler = (state: KiroState) => void;
type PromptHandler = (text: string, id: string) => void;
type NavigateHandler = (ticks: number) => void;

export class HttpServer {
  private port: number;
  private currentState: string = 'idle';
  private messageCount: number = 0;
  private contextUsagePercent: number = 0;
  private healthLevel: string = 'normal';
  // Session id of the last workspace that submitted a prompt (from the hook's
  // stdin `session_id`). Lets the health reader target the exact active
  // session instead of guessing by file mtime.
  private activeSessionId: string = '';
  private stateChangeHandler: StateChangeHandler | null = null;
  private promptHandler: PromptHandler | null = null;
  private sessionNavigateHandler: NavigateHandler | null = null;
  private modelSwitchHandler: NavigateHandler | null = null;
  private sessionResetHandler: (() => void) | null = null;
  private newSessionHandler: (() => void) | null = null;
  private cancelHandler: (() => void) | null = null;
  private scrollHandler: ((ticks: number) => void) | null = null;
  private snippetHandler: ((text: string) => void) | null = null;
  private structHandler: (() => void) | null = null;
  private screenshotHandler: (() => void) | null = null;
  private inlineChatHandler: (() => void) | null = null;
  private terminalToChatHandler: (() => void) | null = null;
  private screenRecordHandler: (() => void) | null = null;
  private askKiroHandler: (() => void) | null = null;
  private iPhoneCameraHandler: ((frontmost: boolean) => void) | null = null;
  private iPhoneCameraListeningGetter: (() => boolean) | null = null;
  private mediaCount: number = 0;
  private mediaLimit: number = 100;
  private mediaBlocked: boolean = false;

  private token: string;

  constructor(port: number, token: string) {
    this.port = port;
    this.token = token;
  }

  onStateChange(handler: StateChangeHandler): void {
    this.stateChangeHandler = handler;
  }

  onSessionReset(handler: () => void): void {
    this.sessionResetHandler = handler;
  }

  onNewSession(handler: () => void): void {
    this.newSessionHandler = handler;
  }

  onCancel(handler: () => void): void {
    this.cancelHandler = handler;
  }

  onScroll(handler: (ticks: number) => void): void {
    this.scrollHandler = handler;
  }

  onSnippet(handler: (text: string) => void): void {
    this.snippetHandler = handler;
  }

  onStruct(handler: () => void): void {
    this.structHandler = handler;
  }

  onScreenshot(handler: () => void): void {
    this.screenshotHandler = handler;
  }

  onInlineChat(handler: () => void): void {
    this.inlineChatHandler = handler;
  }

  onTerminalToChat(handler: () => void): void {
    this.terminalToChatHandler = handler;
  }

  onScreenRecord(handler: () => void): void {
    this.screenRecordHandler = handler;
  }

  onAskKiro(handler: () => void): void {
    this.askKiroHandler = handler;
  }

  /** `frontmost` is true when the plugin found System Events already allowed. */
  onIPhoneCamera(handler: (frontmost: boolean) => void): void {
    this.iPhoneCameraHandler = handler;
  }

  setIPhoneCameraListeningGetter(getter: () => boolean): void {
    this.iPhoneCameraListeningGetter = getter;
  }

  setMediaState(count: number, limit: number, blocked: boolean): void {
    this.mediaCount = count;
    this.mediaLimit = limit;
    this.mediaBlocked = blocked;
  }

  setState(state: string): void {
    const prev = this.currentState;
    this.currentState = state;
    if (state === 'working') {
      this.lastWorkingTime = Date.now();
    }
    if (state === 'working' && prev !== 'working') {
      this.workingSince = Date.now();
    }
    if (prev !== state) {
      console.log(`⚡ setState: ${prev} → ${state} (caller: ${new Error().stack?.split('\n')[2]?.trim()})`);
    }
  }

  private lastWorkingTime: number = 0;
  private workingSince: number = 0;
  getState(): string {
    return this.currentState;
  }
  /** When the current working period began (ms). */
  getWorkingSince(): number {
    return this.workingSince;
  }

  // First arg is the real context-window usage percentage (0-100), not a
  // message count. Kept the historical param position but stored correctly.
  setHealth(contextUsagePercent: number, healthLevel: string): void {
    this.contextUsagePercent = contextUsagePercent;
    this.healthLevel = healthLevel;
  }

  setMessageCount(count: number): void {
    this.messageCount = count;
  }

  getActiveSessionId(): string {
    return this.activeSessionId;
  }

  onPrompt(handler: PromptHandler): void {
    this.promptHandler = handler;
  }

  onSessionNavigate(handler: NavigateHandler): void {
    this.sessionNavigateHandler = handler;
  }

  onModelSwitch(handler: NavigateHandler): void {
    this.modelSwitchHandler = handler;
  }


  async start(): Promise<void> {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      // Token + Origin + Host guard before anything else.
      const auth = checkRequest(req, this.token);
      if (!auth.ok) {
        this.sendJson(res, auth.status, { error: auth.error });
        return;
      }

      const url = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);

      // GET /health
      if (url.pathname === '/health') {
        if (req.method !== 'GET') return this.methodNotAllowed(res);
        this.sendJson(res, 200, {
          status: 'ok',
          state: this.currentState,
          messageCount: this.messageCount,
          healthLevel: this.healthLevel,
          contextUsagePercent: this.contextUsagePercent,
          mediaCount: this.mediaCount,
          mediaLimit: this.mediaLimit,
          mediaRemaining: Math.max(0, this.mediaLimit - this.mediaCount),
          mediaBlocked: this.mediaBlocked,
          iphoneCameraListening: this.iPhoneCameraListeningGetter?.() ?? false,
        });
        return;
      }

      // POST /state/:state — called by Kiro hooks
      const stateMatch = url.pathname.match(/^\/state\/(.+)$/);
      if (stateMatch) {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        const stateValue = stateMatch[1] as string;
        const state = this.mapState(stateValue);

        if (state) {
          // Capture the session id the hook passed (?session=sess_...), so the
          // health reader can target the exact session that is working.
          const session = url.searchParams.get('session');
          if (session) this.activeSessionId = session;

          // Log the source for debugging
          const caller = req.headers['user-agent'] || 'unknown';
          console.log(`🔔 /state/${stateValue} called${session ? ` (session: ${session})` : ''} (agent: ${caller})`);
          this.stateChangeHandler?.(state);
          this.sendJson(res, 200, { ok: true, state: this.currentState });
        } else {
          this.sendJson(res, 400, { error: `Unknown state: ${stateValue}` });
        }
        return;
      }

      // POST /prompt {"id":"explain"} — send a catalog prompt to Kiro
      if (url.pathname === '/prompt') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        void this.handleCatalogRoute(req, res, url, 'prompt');
        return;
      }

      // POST /snippet {"id":"be-honest"} — paste text WITHOUT sending Enter
      if (url.pathname === '/snippet') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        void this.handleCatalogRoute(req, res, url, 'snippet');
        return;
      }

      // POST /session/navigate?ticks=N — session navigation
      if (url.pathname === '/session/navigate') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        const ticks = parseInt(url.searchParams.get('ticks') || '0');
        console.log(`🔄 Session navigate: ${ticks}`);
        this.sessionNavigateHandler?.(ticks);
        this.sendJson(res, 200, { ok: true, ticks });
        return;
      }

      // POST /model/switch?ticks=N — model switching
      if (url.pathname === '/model/switch') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        const ticks = parseInt(url.searchParams.get('ticks') || '0');
        console.log(`🤖 Model switch: ${ticks}`);
        this.modelSwitchHandler?.(ticks);
        this.sendJson(res, 200, { ok: true, ticks });
        return;
      }

      // POST /scroll?ticks=N — vertical scroll in Kiro IDE
      if (url.pathname === '/scroll') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        const ticks = parseInt(url.searchParams.get('ticks') || '0');
        this.scrollHandler?.(ticks);
        this.sendJson(res, 200, { ok: true, ticks });
        return;
      }

      // POST /session/reset — reset message counter (new session started)
      if (url.pathname === '/session/reset') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.messageCount = 0;
        this.healthLevel = 'normal';
        this.sessionResetHandler?.();
        console.log('🔄 Session reset — counter cleared');
        this.sendJson(res, 200, { ok: true, messageCount: 0, healthLevel: 'normal' });
        return;
      }

      // POST /session/new — reset counter + open new session in IDE
      if (url.pathname === '/session/new') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.messageCount = 0;
        this.healthLevel = 'normal';
        this.sessionResetHandler?.();
        this.newSessionHandler?.();
        console.log('🆕 New session — counter reset + IDE signal');
        this.sendJson(res, 200, { ok: true, messageCount: 0, healthLevel: 'normal' });
        return;
      }

      // POST /cancel — stop Kiro and set state to idle
      if (url.pathname === '/cancel') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.currentState = 'idle';
        this.cancelHandler?.();
        console.log('🛑 Cancel — stopping Kiro');
        this.sendJson(res, 200, { ok: true, state: 'idle' });
        return;
      }

      // POST /screenshot — capture screen area and paste into chat
      if (url.pathname === '/screenshot') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.screenshotHandler?.();
        console.log('📸 Screenshot requested');
        this.sendJson(res, 200, { ok: true });
        return;
      }

      // POST /inline-chat — open inline chat in editor
      if (url.pathname === '/inline-chat') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.inlineChatHandler?.();
        console.log('✏️ Inline chat requested');
        this.sendJson(res, 200, { ok: true });
        return;
      }

      // POST /terminal-to-chat — send terminal output to Kiro chat
      if (url.pathname === '/terminal-to-chat') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.terminalToChatHandler?.();
        console.log('⌨️ Terminal to chat requested');
        this.sendJson(res, 200, { ok: true });
        return;
      }

      // POST /screen-record — record screen and send frames to Kiro
      if (url.pathname === '/screen-record') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.screenRecordHandler?.();
        console.log('🎬 Screen record requested');
        this.sendJson(res, 200, { ok: true });
        return;
      }

      // POST /ask-kiro — copy selected text and send to Kiro chat
      if (url.pathname === '/ask-kiro') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        this.askKiroHandler?.();
        console.log('❓ Ask Kiro requested');
        this.sendJson(res, 200, { ok: true });
        return;
      }

      // POST /iphone-camera — start iPhone photo/video receiver
      if (url.pathname === '/iphone-camera') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        if (this.iPhoneCameraListeningGetter?.()) {
          this.sendJson(res, 200, { ok: false, error: 'already listening' });
          return;
        }
        // Only the exact value 1 counts; it only changes how the confirmation is brought to the front.
        this.iPhoneCameraHandler?.(url.searchParams.get('frontmost') === '1');
        console.log('📱 iPhone camera requested');
        this.sendJson(res, 200, { ok: true, state: 'listening' });
        return;
      }

      // POST /struct — read chat input, restructure it via Kiro
      if (url.pathname === '/struct') {
        if (req.method !== 'POST') return this.methodNotAllowed(res);
        console.log(`📐 Struct prompt requested`);
        this.structHandler?.();
        this.sendJson(res, 200, { ok: true });
        return;
      }

      // 404
      this.sendJson(res, 404, { error: 'Not found' });
    });

    server.listen(this.port, '127.0.0.1');
  }

  // Resolve a prompt/snippet id through the catalog and hand the text to the
  // registered handler. Free text from the caller is never accepted.
  private async handleCatalogRoute(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    kind: 'prompt' | 'snippet',
  ): Promise<void> {
    let body: Record<string, unknown> = {};
    try {
      body = await this.readJsonBody(req);
    } catch (error: any) {
      this.sendJson(res, 400, { error: error.message });
      return;
    }

    const bodyId = typeof body.id === 'string' ? body.id : '';
    const id = bodyId || url.searchParams.get('id') || '';
    const text = kind === 'prompt' ? getPrompt(id) : getSnippet(id);

    if (!text) {
      console.warn(`⚠️ Unknown ${kind} id: "${id}"`);
      this.sendJson(res, 400, { error: 'unknown prompt id' });
      return;
    }

    if (kind === 'prompt') {
      console.log(`💬 Prompt: ${id}`);
      this.promptHandler?.(text, id);
      this.sendJson(res, 200, { ok: true, id });
    } else {
      console.log(`📝 Snippet append: ${id}`);
      this.snippetHandler?.(text);
      this.sendJson(res, 200, { ok: true, id });
    }
  }

  private readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;

      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new Error('body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf-8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          resolve(parsed && typeof parsed === 'object' ? parsed : {});
        } catch {
          reject(new Error('invalid JSON body'));
        }
      });

      req.on('error', () => reject(new Error('request read failed')));
    });
  }

  private methodNotAllowed(res: ServerResponse): void {
    this.sendJson(res, 405, { error: 'method not allowed' });
  }

  private sendJson(res: ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  private mapState(value: string): KiroState | null {
    const mapping: Record<string, KiroState> = {
      'idle': KiroState.IDLE,
      'working': KiroState.WORKING,
      'waiting': KiroState.WAITING,
      'error': KiroState.ERROR,
      'success': KiroState.SUCCESS,
      'tool-running': KiroState.WORKING,
      'task-complete': KiroState.SUCCESS,
    };
    return mapping[value] ?? null;
  }
}
