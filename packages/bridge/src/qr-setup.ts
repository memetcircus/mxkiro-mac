import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import QRCode from 'qrcode';

/** QR rendering options (same values PhantomDeck ships). */
export const QR_OPTIONS = Object.freeze({
  errorCorrectionLevel: 'H' as const,
  width: 1024,
  margin: 4,
});

/** `open` returns as soon as Preview launches, so the PNG must outlive the call. */
export const QR_CLEANUP_DELAY_MS = 30_000;
export const QR_PNG_NAME = 'kiro-iphone-upload.png';
export const QR_ARTIFACT_PREFIX = 'kirocan-qr-';

/** Payload form encoded into the QR: iOS Shortcut deep link or the bare URL. */
export const QR_PAYLOAD_MODE: 'shortcut' | 'url' = 'shortcut';

/** Name of the published iOS Shortcut that uploads the capture. */
export const UPLOAD_SHORTCUT_NAME = 'Kiro Record';

/**
 * 16 base32 characters = 80 bits. Still typeable from the notification when the
 * QR cannot be shown; the Mac confirmation, not the token, is the main guard.
 */
export const UPLOAD_TOKEN_LENGTH = 16;

// Base32 without look-alike characters, so a typed fallback token is unambiguous.
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const ROUTE = '/sbin/route';
const OPEN = '/usr/bin/open';

export class NetworkIdentityUnavailable extends Error {
  constructor() {
    super('No active network interface with an IPv4 address');
    this.name = 'NetworkIdentityUnavailable';
  }
}

export class QrPresentationError extends Error {
  constructor() {
    super('Could not open the iPhone upload QR code in Preview');
    this.name = 'QrPresentationError';
  }
}

/** One-time upload token, minted per button press. */
export function mintUploadToken(): string {
  const bytes = randomBytes(UPLOAD_TOKEN_LENGTH);
  let token = '';
  for (const byte of bytes) {
    token += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length];
  }
  return token;
}

// Default-route interfaces an iPhone on the same Wi-Fi/LAN cannot reach directly.
const NON_LAN_INTERFACE = /^(utun|bridge|awdl|llw|lo)/;
/**
 * IPv4 address the receiver binds to and the QR carries: the address of the
 * interface on the default route, or, when that is a tunnel/virtual interface
 * or has no IPv4, the first `en*` interface (by name) with a non-internal IPv4.
 */
export async function resolveReceiverAddress(): Promise<string> {
  const interfaces = networkInterfaces();
  const ipv4Of = (name: string): string | null => {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
    return null;
  };
  const defaultInterface = await readDefaultRouteInterface();
  if (defaultInterface && !NON_LAN_INTERFACE.test(defaultInterface)) {
    const address = ipv4Of(defaultInterface);
    if (address) return address;
  }
  for (const name of Object.keys(interfaces).filter((n) => /^en\d+$/.test(n)).sort()) {
    const address = ipv4Of(name);
    if (address) return address;
  }
  throw new NetworkIdentityUnavailable();
}

export function buildUploadUrl(host: string, port: number, token: string): string {
  return `http://${host}:${port}/u/${token}`;
}

export function buildQrPayload(url: string): string {
  if (QR_PAYLOAD_MODE === 'url') return url;
  return `shortcuts://run-shortcut?name=${encodeURIComponent(UPLOAD_SHORTCUT_NAME)}&input=text:${url}`;
}

/**
 * Render the payload into a 0600 PNG inside a fresh 0700 temp directory.
 * Returns the PNG path; the caller presents it and then schedules cleanup.
 */
export async function writeQrPng(payload: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), QR_ARTIFACT_PREFIX));
  await chmod(dir, 0o700);

  try {
    const png = await QRCode.toBuffer(payload, { type: 'png', ...QR_OPTIONS });
    const path = join(dir, QR_PNG_NAME);
    await writeFile(path, png, { flag: 'wx', mode: 0o600 });
    await chmod(path, 0o600);

    const info = await stat(path);
    if (!info.isFile() || info.size === 0) {
      throw new Error('QR artifact is empty');
    }
    return path;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

/** Show the QR code to the user in Preview. */
export async function presentQrPng(path: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile(OPEN, ['-a', 'Preview', path], { timeout: 10_000 }, (error) => {
      if (error) {
        reject(new QrPresentationError());
      } else {
        resolve();
      }
    });
  });
}

/** Remove the artifact directory once Preview has had time to read the PNG. */
export function scheduleQrCleanup(path: string): void {
  setTimeout(() => {
    void removeQrArtifact(path);
  }, QR_CLEANUP_DELAY_MS);
}

export async function removeQrArtifact(path: string): Promise<void> {
  await rm(dirname(path), { recursive: true, force: true });
}

async function readDefaultRouteInterface(): Promise<string | null> {
  const stdout = await new Promise<string>((resolve) => {
    execFile(ROUTE, ['-n', 'get', 'default'], { timeout: 5_000 }, (error, out) => {
      resolve(error ? '' : out);
    });
  });

  const match = /^\s*interface:\s*(\S+)\s*$/m.exec(stdout);
  return match ? match[1]! : null;
}
