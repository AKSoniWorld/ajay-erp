import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { PHOTO_URL } from '@ajay/shared';
import { env } from '../../config';

const FOLDER = '/api/v1/uploads/';

/** Returns the file extension if the bytes are really a JPEG/PNG/WebP, else null. */
export function detectImage(b: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

/** Saves an uploaded photo under a random name that nobody can guess, and returns its address. */
export async function savePhoto(file?: { buffer: Buffer }): Promise<string> {
  if (!file) throw new BadRequestException('file is required');
  const ext = detectImage(file.buffer);
  if (!ext) throw new BadRequestException('Only JPEG, PNG or WebP images are allowed');
  const name = `${randomBytes(16).toString('hex')}.${ext}`;
  await mkdir(env.UPLOAD_DIR, { recursive: true });
  await writeFile(join(env.UPLOAD_DIR, name), file.buffer);
  return FOLDER + name;
}

export const deletePhoto = (url: string) => unlink(join(env.UPLOAD_DIR, url.split('/').pop()!)).catch(() => undefined);

/** The photo in the form a PDF takes. Nothing when the file is gone or is a WebP, which PDFs do not know. */
export async function photoForPdf(url?: string): Promise<string | undefined> {
  if (!url || !PHOTO_URL.test(url)) return undefined;
  const bytes = await readFile(join(env.UPLOAD_DIR, url.slice(FOLDER.length))).catch(() => null), kind = bytes && detectImage(bytes);
  return kind === 'jpg' || kind === 'png' ? `data:image/${kind === 'jpg' ? 'jpeg' : 'png'};base64,${bytes!.toString('base64')}` : undefined;
}
