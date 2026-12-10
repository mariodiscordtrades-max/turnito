// Avisos al celular del dueño (Web Push): "Nueva cita · 4:30 pm".
//
// Funciona en Android (Chrome) y en iPhone (Safari 16.4+ con Turnito agregado a la pantalla de inicio).
// Las claves VAPID identifican a Turnito ante los servicios de avisos de Google, Apple y Mozilla:
//  - en Vercel: variables VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY;
//  - en local: se crean solas la primera vez y se guardan en data/vapid.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  if (process.env.VERCEL) return null; // en producción sin claves: avisos desactivados
  const file = path.join(__dirname, '..', 'data', 'vapid.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    const keys = webpush.generateVAPIDKeys();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(keys));
    return keys;
  }
}

const keys = loadKeys();
export const pushEnabled = !!keys;
export const pushPublicKey = keys?.publicKey ?? null;
if (keys) {
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://turnito.app';
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || site, keys.publicKey, keys.privateKey);
}

// Solo se envían avisos a los servicios de avisos conocidos (nunca a una dirección cualquiera).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];

/** Valida una suscripción enviada por el navegador. Devuelve { endpoint, p256dh, auth } o null. */
export function cleanSubscription(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint : '';
  const p256dh = sub.keys?.p256dh;
  const auth = sub.keys?.auth;
  if (endpoint.length > 1000 || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (p256dh.length > 200 || auth.length > 100 || !/^[\w-]+=*$/.test(p256dh) || !/^[\w-]+=*$/.test(auth)) return null;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  return { endpoint, p256dh, auth };
}

/**
 * Envía un aviso a todos los dispositivos del dueño de un negocio.
 * Nunca lanza error: un aviso que falla no debe romper la reserva.
 * Devuelve { devices, sent, errors } (errors: código del servicio de avisos de cada fallo).
 */
export async function notifyBusiness(q, businessId, payload) {
  const result = { devices: 0, sent: 0, errors: [] };
  if (!pushEnabled) return result;
  try {
    const subs = await q(
      'SELECT p.id, p.endpoint, p.p256dh, p.auth FROM push_subs p JOIN businesses b ON b.owner_id = p.user_id WHERE b.id = $1',
      [businessId],
    );
    result.devices = subs.length;
    const body = JSON.stringify(payload);
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
            TTL: 6 * 3600,
            urgency: 'high',
            timeout: 5000,
          });
          result.sent++;
        } catch (err) {
          const host = new URL(s.endpoint).hostname;
          result.errors.push(err.statusCode ?? 'red');
          console.error('Aviso no enviado:', host, err.statusCode ?? '', err.body || err.message);
          // 404/410: el dispositivo ya no existe o quitó el permiso → se borra.
          if (err.statusCode === 404 || err.statusCode === 410) await q('DELETE FROM push_subs WHERE id = $1', [s.id]);
        }
      }),
    );
  } catch (err) {
    console.error('Avisos: error inesperado', err);
    result.errors.push('servidor');
  }
  if (result.devices) console.log(`Avisos: ${result.sent}/${result.devices} enviados`, result.errors.join(','));
  return result;
}
