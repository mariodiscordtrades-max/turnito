// Fotos de los negocios (perfil, portada y galería).
// - En Vercel: Vercel Blob (necesita BLOB_READ_WRITE_TOKEN, que Vercel añade al conectar el almacén).
// - En local: carpeta data/uploads, servida en /uploads.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const uploadsDir = path.join(process.env.DATA_DIR || path.join(root, 'data'), 'uploads');

const useBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
/** ¿Se pueden subir fotos? En Vercel solo con Blob conectado (su disco es temporal). */
export const storageEnabled = useBlob || !process.env.VERCEL;

const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

/**
 * Tipo real de la imagen mirando sus primeros bytes (no nos fiamos de lo que diga el navegador).
 * Solo JPG, PNG y WebP: nada de SVG (puede llevar código) ni otros formatos.
 */
export function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

/** Guarda la imagen y devuelve su URL pública. */
export async function saveImage(folder, buffer, contentType) {
  const name = `${folder}/${crypto.randomBytes(12).toString('base64url')}.${EXT[contentType]}`;
  if (useBlob) {
    const { put } = await import('@vercel/blob');
    const blob = await put(name, buffer, {
      access: 'public',
      contentType,
      addRandomSuffix: false,
      cacheControlMaxAge: 60 * 60 * 24 * 365, // el nombre es único: se puede cachear un año
    });
    return blob.url;
  }
  if (process.env.VERCEL) throw new Error('Almacenamiento de fotos no configurado');
  const file = path.join(uploadsDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  return `/uploads/${name}`;
}

/** Borra una imagen guardada por saveImage. Nunca lanza (un fallo aquí no debe romper la petición). */
export async function deleteImage(url) {
  if (!url) return;
  try {
    if (url.startsWith('https://') && useBlob) {
      const { del } = await import('@vercel/blob');
      await del(url);
    } else if (url.startsWith('/uploads/')) {
      const file = path.resolve(uploadsDir, url.slice('/uploads/'.length));
      if (file.startsWith(uploadsDir + path.sep)) fs.rmSync(file, { force: true });
    }
  } catch (err) {
    console.error('No se pudo borrar la imagen', url, err.message);
  }
}
