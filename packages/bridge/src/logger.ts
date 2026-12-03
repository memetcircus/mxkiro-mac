import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Same directory auth.ts and config-manager.ts use for ~/.kiro-mx.
const LOG_DIR = join(homedir(), '.kiro-mx');
export const LOG_FILE_PATH = join(LOG_DIR, 'bridge.log');
const PREVIOUS_LOG_FILE_PATH = `${LOG_FILE_PATH}.1`;

// One rotation at 1 MB, one kept generation: enough to cover a hardware test
// session without growing unbounded on a machine nobody prunes.
const MAX_BYTES = 1024 * 1024;

function rotateIfNeeded(): void {
  try {
    if (statSync(LOG_FILE_PATH).size < MAX_BYTES) return;
    renameSync(LOG_FILE_PATH, PREVIOUS_LOG_FILE_PATH);
  } catch {
    // Missing file (nothing to rotate) or an unwritable directory — either way
    // logging must never take the Bridge down.
  }
}

function format(level: string, args: unknown[]): string {
  const text = args
    .map((arg) => {
      if (typeof arg === 'string') return arg;
      if (arg instanceof Error) return arg.stack ?? arg.message;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(' ');
  return `${new Date().toISOString()} | ${level} | ${text}\n`;
}

/**
 * Mirror console output into a rotating ~/.kiro-mx/bridge.log.
 *
 * The Bridge normally runs as a child of Logi Plugin Service, which discards
 * its stdout, so without this file a user-reported Bridge failure leaves no
 * trace to diagnose. Console output is preserved for standalone launches.
 */
export function installFileLogger(): void {
  try {
    mkdirSync(LOG_DIR, { recursive: true });
  } catch {
    return;
  }

  const write = (level: string, args: unknown[]): void => {
    try {
      rotateIfNeeded();
      appendFileSync(LOG_FILE_PATH, format(level, args), { mode: 0o600 });
    } catch {
      // Never let a logging failure break the action that was being logged.
    }
  };

  for (const [method, level] of [
    ['log', 'INFO'],
    ['warn', 'WARN'],
    ['error', 'ERROR'],
  ] as const) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]): void => {
      original(...args);
      write(level, args);
    };
  }

  console.log(`📝 Bridge log: ${LOG_FILE_PATH}`);
}
