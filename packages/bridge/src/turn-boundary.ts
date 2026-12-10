import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

// Working/idle without Kiro hooks. Kiro IDE (1.6.x) writes turn boundaries into
// ~/.kiro/sessions/<workspace>/sess_*/messages.jsonl:
//   { payload: { type: 'turn_start', turnId } }                         turn begins
//   { payload: { type: 'session_event', category: 'session_pause',
//                context: { turnId, status: 'success'|'aborted'|'failed' } } }  turn ends
// The latest boundary in the newest file tells whether Kiro is answering.

export interface TurnBoundary {
  kind: 'start' | 'pause';
  turnId: string;
  ts: number; // record timestamp, ms since epoch
}

const FIRST_READ_BYTES = 256 * 1024;
const MAX_READ_BYTES = 8 * 1024 * 1024;

/** The last turn boundary in a messages.jsonl text, or null if there is none. */
export function latestBoundary(text: string): TurnBoundary | null {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.includes('"turn_start"') && !line.includes('"session_pause"')) continue;
    let event: any;
    try {
      event = JSON.parse(line);
    } catch {
      continue; // partial first line of the tail, or a half-written last line
    }
    const p = event?.payload;
    const ts = Date.parse(event?.timestamp ?? '');
    if (!p || Number.isNaN(ts)) continue;
    // Older Kiro builds write only executionId; it equals turnId where both exist.
    const startId = p.turnId ?? p.executionId;
    if (p.type === 'turn_start' && typeof startId === 'string') {
      return { kind: 'start', turnId: startId, ts };
    }
    const pauseId = p.context?.turnId ?? p.context?.executionId;
    if (p.type === 'session_event' && p.category === 'session_pause' && typeof pauseId === 'string') {
      return { kind: 'pause', turnId: pauseId, ts };
    }
  }
  return null;
}

/**
 * Reads a session file incrementally (read-only): from `from` to the last complete line,
 * or its last 256 KB on the first read (`from` < 0) or after truncation. Returns the text
 * and the offset for the next read, so a turn_start followed by a large record (an
 * image attachment) in the same poll is still seen, and a half-written line is read
 * again once complete.
 */
export function readNew(filePath: string, from: number): { text: string; next: number } {
  const fd = openSync(filePath, 'r');
  try {
    const size = fstatSync(fd).size;
    let start = from < 0 || from > size ? Math.max(0, size - FIRST_READ_BYTES) : from;
    start = Math.max(start, size - MAX_READ_BYTES);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const lastNewline = buffer.lastIndexOf(0x0a);
    if (lastNewline < 0) return { text: '', next: start };
    return { text: buffer.subarray(0, lastNewline).toString('utf-8'), next: start + lastNewline + 1 };
  } finally {
    closeSync(fd);
  }
}

/**
 * Turns successive polls of the newest session file into working/idle changes.
 * - Only a file modified since the previous poll, and after the Bridge started, counts.
 * - A turn_start sets working once per turn, never for a turn that began before the
 *   Bridge started, before the last Stop or before the last hook idle.
 * - A pause newer than the current working period sets idle, whatever its status,
 *   so a button prompt's ghost stops when Kiro's answer ends.
 */
export class TurnTracker {
  private lastFile = '';
  private lastMtime = 0;
  private stoppedAt = 0;
  private readonly seenStarts = new Set<string>();

  constructor(private readonly startedAt: number) {}

  /** Stop pressed or a hook reported idle: turns that started before now never set working. */
  onStop(now: number): void {
    this.stoppedAt = Math.max(this.stoppedAt, now);
  }

  /** True when the file is worth reading: modified since the last poll and after start. */
  changed(file: string, mtime: number): boolean {
    if (!file || mtime <= this.startedAt) return false;
    return file !== this.lastFile || mtime > this.lastMtime;
  }

  /** Call only after changed() returned true for the same file and mtime. */
  next(
    file: string,
    mtime: number,
    boundary: TurnBoundary | null,
    current: string,
    workingSince: number,
  ): 'working' | 'idle' | null {
    this.lastFile = file;
    this.lastMtime = mtime;
    if (!boundary) return null;
    if (boundary.kind === 'start') {
      const fresh = !this.seenStarts.has(boundary.turnId);
      this.seenStarts.add(boundary.turnId);
      if (!fresh || current === 'working') return null;
      if (boundary.ts <= this.startedAt || boundary.ts <= this.stoppedAt) return null;
      return 'working';
    }
    if (current === 'working' && boundary.ts >= workingSince) return 'idle';
    return null;
  }
}
