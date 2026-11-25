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

/** Short enough to be typed by hand when the QR cannot be shown. */
export const UPLOAD_TOKEN_LENGTH = 6;

// Base32 without look-alike characters, so a typed fallback token is unambiguous.
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const SCUTIL = '/usr/sbin/scutil';
const OPEN = '/usr/bin/open';

export class NetworkIdentityUnavailable extends Error {
  constructor() {
    super('No LocalHostName and no LAN IPv4 address available for the upload URL');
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

/**
 * Host the iPhone should reach us on: the Bonjour `.local` name when macOS has
 * one, otherwise a LAN IPv4 address.
 */
export async function resolveReceiverHost(): Promise<string> {
  const localHostName = await readLocalHostName();
  if (localHostName) return `${localHostName}.local`;

  const [address] = listLanIpv4Addresses();
  if (address) return address;

  throw new NetworkIdentityUnavailable();
}

/** Non-internal IPv4 addresses, ordered numerically by octet. */
export function listLanIpv4Addresses(): string[] {
  const addresses: string[] = [];
  const interfaces = networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses.sort(compareIpv4);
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

async function readLocalHostName(): Promise<string | null> {
  const stdout = await new Promise<string>((resolve) => {
    execFile(SCUTIL, ['--get', 'LocalHostName'], { timeout: 5_000 }, (error, out) => {
      resolve(error ? '' : out);
    });
  });

  const name = stdout.trim().replace(/\.$/, '');
  if (!/^[A-Za-z0-9-]{1,63}$/.test(name)) return null;
  return name.toLowerCase();
}

function compareIpv4(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
