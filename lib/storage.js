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

// ---------- Videos de la galería ----------
// Pesan demasiado para pasar por el servidor (Vercel acepta 4.5 MB por petición): en Vercel el navegador
// los sube directo a Blob con un permiso de un solo archivo; en local van al servidor y a data/uploads.

export const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const videoDirect = useBlob;

/** Permiso para que el navegador suba un solo video, con ese nombre, ese tipo y hasta ese tamaño, durante 15 minutos. */
export async function videoUploadToken(pathname, contentType) {
  const { generateClientTokenFromReadWriteToken } = await import('@vercel/blob/client');
  const token = await generateClientTokenFromReadWriteToken({
    pathname,
    allowedContentTypes: [contentType],
    maximumSizeInBytes: MAX_VIDEO_BYTES,
    validUntil: Date.now() + 15 * 60 * 1000,
    addRandomSuffix: false,
  });
  return { token, storeId: process.env.BLOB_READ_WRITE_TOKEN.split('_')[3] };
}

/** Datos reales de un archivo ya subido (tamaño y tipo), o null si no existe o no es nuestro. */
export async function storedFileInfo(url) {
  try {
    if (url.startsWith('https://') && useBlob) {
      const { head } = await import('@vercel/blob');
      const h = await head(url);
      return { size: h.size, contentType: h.contentType, pathname: h.pathname };
    }
    if (url.startsWith('/uploads/') && !process.env.VERCEL) {
      const rel = url.slice('/uploads/'.length);
      const file = path.resolve(uploadsDir, rel);
      if (!file.startsWith(uploadsDir + path.sep) || !fs.existsSync(file)) return null;
      const ext = path.extname(file).slice(1);
      const contentType = Object.keys(VIDEO_TYPES).find((t) => VIDEO_TYPES[t] === ext) ?? 'application/octet-stream';
      return { size: fs.statSync(file).size, contentType, pathname: rel };
    }
  } catch {
    // no existe o no se pudo leer
  }
  return null;
}

/** Guarda un video subido al servidor local (solo fuera de Vercel). */
export function saveLocalVideo(pathname, buffer) {
  if (process.env.VERCEL) throw new Error('En Vercel los videos se suben directo a Blob');
  const file = path.resolve(uploadsDir, pathname);
  if (!file.startsWith(uploadsDir + path.sep)) throw new Error('Ruta no válida');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  return `/uploads/${pathname}`;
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
