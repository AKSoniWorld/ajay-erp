import { api } from './api';

/**
 * Makes a photo ready for the server: turned the right way up, at most 1400 px on the long side, as a JPEG. A photo from a phone's camera is
 * several MB; this one is about 200 KB, uploads quickly and can be printed on a bill. If the browser cannot read the picture it goes as it is.
 */
export async function smallJpeg(file: File, max = 1400): Promise<File> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

/** The body of a photo upload. */
export async function photoForm(file: File): Promise<FormData> {
  const small = await smallJpeg(file);
  if (small.size > 3 * 1024 * 1024) throw new Error('The photo is larger than 3 MB.');
  const fd = new FormData(); fd.append('file', small); return fd;
}

/** Uploads a photo for a bill or a loan and returns its address. */
export const uploadPhoto = async (file: File): Promise<string> => (await api<{ url: string }>('/uploads', { body: await photoForm(file) })).url;
