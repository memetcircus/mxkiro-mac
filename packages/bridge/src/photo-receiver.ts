import { createServer, IncomingMessage, ServerResponse, Server } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { writeFileSync } from 'node:fs';

/** Photos are small; a 10 MB cap still covers a full-resolution iPhone JPEG. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** 5-10s of 1080p iPhone video is 15-30 MB, so 50 MB leaves headroom. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
/** Close the receiver rather than let an unknown caller keep probing. */
const MAX_INVALID_REQUESTS = 5;

export interface ReceiverOptions {
  port: number;
  /** Single interface address to bind (the active Wi-Fi/LAN IPv4), never 0.0.0.0. */
  host: string;
  timeoutMs: number;
  savePath: string;
  /** One-time token that forms the only accepted upload path: /u/<token>. */
  uploadToken: string;
  maxImageBytes: number;
  maxVideoBytes: number;
}

export interface ReceiverResult {
  success: boolean;
  filePath?: string;
  error?: string;
  /** Sender address of the accepted upload, IPv4-mapped prefix removed. */
  remoteAddress?: string;
  isVideo?: boolean;
  /** Size of the saved media in bytes. */
  size?: number;
}

/**
 * Temporary single-use HTTP server that accepts a photo or video upload from iPhone Shortcut.
 * Opens on a dedicated port, accepts one valid media POST, saves to disk, and closes.
 * Auto-closes after timeout, or after too many invalid requests, if no media arrives.
 */
export class PhotoReceiver {
  private server: Server | null = null;
  private listening = false;
  private timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  isListening(): boolean {
    return this.listening;
  }

  stop(): void {
    this.cleanup();
  }

  /**
   * Start listening for an incoming photo upload.
   * Resolves when a valid photo is received or timeout occurs.
   */
  start(options: ReceiverOptions): Promise<ReceiverResult> {
    if (this.listening) {
      return Promise.resolve({ success: false, error: 'Already listening' });
    }

    this.listening = true;

    return new Promise((resolve) => {
      let resolved = false;
      let invalidRequests = 0;

      const done = (result: ReceiverResult) => {
        if (resolved) return;
        resolved = true;
        this.cleanup();
        resolve(result);
      };

      // Answer the caller, then give up entirely once probing is obvious.
      const refuse = (res: ServerResponse, status: number, body: Record<string, unknown>) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));

        invalidRequests += 1;
        if (invalidRequests >= MAX_INVALID_REQUESTS) {
          console.warn(`📱 Photo receiver closing after ${invalidRequests} invalid requests`);
          done({ success: false, error: 'Too many invalid upload attempts' });
        }
      };

      this.server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
        // Only accept POST on the exact one-time upload path
        if (req.method !== 'POST' || !isUploadPath(req.url, options.uploadToken)) {
          refuse(res, 404, { error: 'Not found' });
          return;
        }

        const contentType = req.headers['content-type'] || '';

        // Validate content type: multipart/form-data, image/*, or video/*
        const isMultipart = contentType.includes('multipart/form-data');
        const isRawImage = contentType.startsWith('image/');
        const isRawVideo = contentType.startsWith('video/');

        if (!isMultipart && !isRawImage && !isRawVideo) {
          refuse(res, 400, { error: 'Expected multipart/form-data, image/*, or video/* content-type' });
          return;
        }

        // Images get the tighter cap; multipart may carry a video, so it gets the video cap.
        const maxSizeBytes = isRawImage ? options.maxImageBytes : options.maxVideoBytes;

        // Read body with size limit
        const chunks: Buffer[] = [];
        let totalSize = 0;

        try {
          for await (const chunk of req) {
            totalSize += (chunk as Buffer).length;
            if (totalSize > maxSizeBytes) {
              refuse(res, 413, { error: 'File too large', maxBytes: maxSizeBytes });
              return;
            }
            chunks.push(chunk as Buffer);
          }
        } catch {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Upload failed' }));
          return;
        }

        const body = Buffer.concat(chunks);

        // Extract media data
        let mediaBuffer: Buffer;
        let isVideo: boolean;

        if (isMultipart) {
          const extracted = extractMediaFromMultipart(body, contentType);
          if (!extracted) {
            refuse(res, 400, { error: 'No media found in multipart body' });
            return;
          }
          mediaBuffer = extracted.buffer;
          isVideo = extracted.isVideo;
        } else {
          mediaBuffer = body;
          isVideo = isRawVideo;
        }

        // Magic bytes must agree with the declared kind on every path
        const valid = isVideo ? isValidVideo(mediaBuffer) : isValidImage(mediaBuffer);
        if (!valid) {
          refuse(res, 415, { error: 'Unsupported media' });
          return;
        }

        if (!isVideo && mediaBuffer.length > options.maxImageBytes) {
          refuse(res, 413, { error: 'File too large', maxBytes: options.maxImageBytes });
          return;
        }

        const ext = isVideo ? detectVideoExtension(mediaBuffer, contentType) : detectImageExtension(mediaBuffer);
        const finalPath = `${options.savePath}${ext}`;

        try {
          writeFileSync(finalPath, mediaBuffer);
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Failed to save: ${err.message}` }));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, size: mediaBuffer.length, type: isVideo ? 'video' : 'image' }));

        console.log(`📱 Media received: ${mediaBuffer.length} bytes (${isVideo ? 'video' : 'image'}) from ${req.socket.remoteAddress}`);
        const remoteAddress = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        done({ success: true, filePath: finalPath, remoteAddress, isVideo, size: mediaBuffer.length });
      });

      // Timeout
      this.timeoutHandle = setTimeout(() => {
        console.log('📱 Photo receiver timed out');
        done({ success: false, error: 'Timeout: no photo received within 60s' });
      }, options.timeoutMs);

      // Start listening
      this.server.on('error', (err: Error) => {
        console.error(`📱 Photo receiver server error: ${err.message}`);
        done({ success: false, error: `Server error: ${err.message}` });
      });

      this.server.listen(options.port, options.host, () => {
        console.log(`📱 Photo receiver listening on ${options.host}:${options.port}`);
      });
    });
  }

  private cleanup(): void {
    this.listening = false;

    if (this.timeoutHandle) {
      clearTimeout(this.timeoutHandle);
      this.timeoutHandle = null;
    }

    if (this.server) {
      try {
        this.server.close();
      } catch {
        // Already closed
      }
      this.server = null;
    }
  }
}

/**
 * The request URL must be exactly /u/<uploadToken>; the token is compared in
 * constant time so a wrong token leaks nothing about the right one.
 */
function isUploadPath(url: string | undefined, uploadToken: string): boolean {
  const pathname = (url || '').split('?')[0] || '';
  const expected = `/u/${uploadToken}`;

  const a = Buffer.from(pathname);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Extract media data from a multipart/form-data body.
 * Simple parser that finds the first binary part after the headers.
 */
function extractMediaFromMultipart(body: Buffer, contentType: string): { buffer: Buffer; isVideo: boolean } | null {
  // Extract boundary from content-type
  const boundaryMatch = contentType.match(/boundary=(.+?)(?:;|$)/);
  if (!boundaryMatch) return null;

  const boundary = boundaryMatch[1]!.trim();

  // Find the start of file data (after double CRLF in the first part)
  const bodyStr = body.toString('binary');
  const parts = bodyStr.split(`--${boundary}`);

  for (const part of parts) {
    if (part === '--' || part === '--\r\n' || part.trim() === '') continue;

    // Find end of headers (double CRLF)
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;

    const headers = part.substring(0, headerEnd).toLowerCase();

    // Check if this part contains media
    const isVideo = headers.includes('video/') || headers.includes('.mov') || headers.includes('.mp4');
    const isImage = headers.includes('image/');
    const hasFilename = headers.includes('filename=');

    if (isVideo || isImage || hasFilename) {
      const dataStart = headerEnd + 4; // skip \r\n\r\n
      let data = part.substring(dataStart);

      // Remove trailing \r\n before next boundary
      if (data.endsWith('\r\n')) {
        data = data.substring(0, data.length - 2);
      }

      return { buffer: Buffer.from(data, 'binary'), isVideo };
    }
  }

  return null;
}

/**
 * Detect video file extension from content-type or magic bytes.
 */
function detectVideoExtension(buffer: Buffer, contentType: string): string {
  if (contentType.includes('quicktime') || contentType.includes('mov')) return '.mov';
  if (contentType.includes('mp4')) return '.mp4';
  // Check for MP4/MOV magic bytes (ftyp at offset 4)
  if (hasFtypBox(buffer)) {
    return '.mp4';
  }
  return '.mov'; // default for iPhone video
}

/**
 * Detect image file extension from magic bytes.
 */
function detectImageExtension(buffer: Buffer): string {
  if (buffer[0] === 0xFF && buffer[1] === 0xD8) return '.jpg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50) return '.png';
  // HEIC
  if (hasFtypBox(buffer)) {
    return '.heic';
  }
  return '.jpg'; // default
}

/** ISO base media files carry an 'ftyp' box at offset 4. */
function hasFtypBox(buffer: Buffer): boolean {
  return buffer.length >= 12 &&
    buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70;
}

/**
 * Check magic bytes to verify the buffer contains valid image data.
 * Supports JPEG, PNG, and HEIC/HEIF.
 */
function isValidImage(buffer: Buffer): boolean {
  if (buffer.length < 8) return false;

  // JPEG: starts with FF D8 FF
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return true;
  }

  // PNG: starts with 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
    return true;
  }

  // HEIC/HEIF: has 'ftyp' at offset 4
  if (hasFtypBox(buffer)) {
    return true;
  }

  return false;
}

// Brands iPhone capture and Shortcuts export produce (QuickTime and MP4 family).
const VIDEO_BRANDS = ['qt  ', 'isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'M4V ', 'M4VH', 'M4VP', 'avc1', 'mmp4', 'dash'];

/**
 * Check magic bytes to verify the buffer contains MOV/MP4 video data:
 * an 'ftyp' box at offset 4 followed by a known brand.
 */
function isValidVideo(buffer: Buffer): boolean {
  if (!hasFtypBox(buffer)) return false;

  const brand = buffer.subarray(8, 12).toString('latin1');
  return VIDEO_BRANDS.includes(brand);
}
