import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BRIDGE_HTTP_PORT } from '@mxkiro/shared';

// Same directory config-manager.ts uses for ~/.kiro-mx/config.json.
const TOKEN_DIR = join(homedir(), '.kiro-mx');
export const TOKEN_FILE_PATH = join(TOKEN_DIR, 'bridge-token');

const TOKEN_HEADER = 'x-kirocan-token';

// Only loopback names may address the control port. Anything else means the
// request was routed to us from another host (or via DNS rebinding).
const ALLOWED_HOSTS = [
  `127.0.0.1:${BRIDGE_HTTP_PORT}`,
  `localhost:${BRIDGE_HTTP_PORT}`,
  `[::1]:${BRIDGE_HTTP_PORT}`,
];

export type AuthResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/**
 * Per-launch token. The C# plugin passes KIROCAN_TOKEN when it spawns the
 * Bridge; a standalone launch generates its own.
 */
export function resolveToken(): string {
  const fromEnv = process.env.KIROCAN_TOKEN;
  if (fromEnv && fromEnv.length > 0) return fromEnv;
  return randomBytes(32).toString('hex');
}

/** Publish the token for local callers (Kiro hooks) at mode 0600. */
export function writeTokenFile(token: string): void {
  mkdirSync(TOKEN_DIR, { recursive: true });
  rmSync(TOKEN_FILE_PATH, { force: true });
  writeFileSync(TOKEN_FILE_PATH, token, { mode: 0o600, flag: 'wx' });
}

/** Drop the token file so a stale token can never authenticate. */
export function removeTokenFile(): void {
  try {
    rmSync(TOKEN_FILE_PATH, { force: true });
  } catch {
    // Nothing we can do at shutdown
  }
}

/**
 * Gate every control-port request: no browser origins, loopback Host only,
 * and a constant-time token comparison.
 */
export function checkRequest(req: IncomingMessage, token: string): AuthResult {
  if (req.headers.origin) {
    return { ok: false, status: 403, error: 'origin not allowed' };
  }

  const host = (req.headers.host || '').toLowerCase();
  if (!ALLOWED_HOSTS.includes(host)) {
    return { ok: false, status: 403, error: 'host not allowed' };
  }

  const header = req.headers[TOKEN_HEADER];
  const provided = Array.isArray(header) ? header[0] : header;
  if (!provided) {
    return { ok: false, status: 401, error: 'missing token' };
  }

  const a = Buffer.from(provided);
  const b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: 'invalid token' };
  }

  return { ok: true };
}
