// Avisos al celular del dueño (Web Push): "Nueva cita · 4:30 pm".
//
// Funciona en Android (Chrome) y en iPhone (Safari 16.4+ con Vení agregado a la pantalla de inicio).
// Las claves VAPID identifican a Vení ante los servicios de avisos de Google, Apple y Mozilla:
//  - en Vercel: variables VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY;
//  - en local: se crean solas la primera vez y se guardan en data/vapid.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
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

// ---------- App de Android (Firebase Cloud Messaging) ----------
// La app nativa registra un "token" de Firebase; se guarda en push_subs con endpoint "fcm:<token>".
// Para enviar hace falta la cuenta de servicio del proyecto de Firebase (JSON) en la variable
// FIREBASE_SERVICE_ACCOUNT (en local también puede estar en data/firebase.json).

function loadFirebase() {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw && !process.env.VERCEL) {
    try {
      raw = fs.readFileSync(path.join(__dirname, '..', 'data', 'firebase.json'), 'utf8');
    } catch {}
  }
  if (!raw) return null;
  const sa = parseServiceAccount(raw.trim());
  if (!sa) console.error('FIREBASE_SERVICE_ACCOUNT no se pudo leer (pega el archivo JSON completo)');
  return sa;
}

/**
 * Lee la cuenta de servicio aunque al pegarla en Vercel se haya alterado (saltos de línea reales dentro
 * de la clave, comillas extra o el archivo en base64). Solo hacen falta tres campos.
 */
export function parseServiceAccount(raw) {
  const ok = (sa) => (sa?.project_id && sa.client_email && sa.private_key?.includes('PRIVATE KEY') ? sa : null);
  const tries = [raw, raw.replace(/^['"]|['"]$/g, '')];
  if (/^[A-Za-z0-9+/=\s]+$/.test(raw)) tries.push(Buffer.from(raw, 'base64').toString('utf8'));
  for (const t of tries) {
    try {
      const sa = ok(JSON.parse(t));
      if (sa) return { ...sa, private_key: sa.private_key.replace(/\\n/g, '\n') };
    } catch {}
  }
  // Último recurso: sacar los tres campos a mano.
  const field = (name) => raw.match(new RegExp(`"${name}"\\s*:\\s*"([^"]+)"`))?.[1];
  const key = raw.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/)?.[0];
  if (!key) return null;
  const pem = key.replace(/\\n/g, '\n').replace(/\r/g, '');
  return ok({ project_id: field('project_id'), client_email: field('client_email'), private_key: `${pem}\n` });
}
const firebase = loadFirebase();
export const nativePushEnabled = !!firebase;
export const FCM_PREFIX = 'fcm:';

/** Token de Firebase enviado por la app. Devuelve el token limpio o null. */
export function cleanFcmToken(token) {
  return typeof token === 'string' && token.length >= 20 && token.length <= 4096 && /^[\w:.-]+$/.test(token) ? token : null;
}

let accessToken = null; // { value, expires }
async function googleToken() {
  if (accessToken && accessToken.expires > Date.now() + 60_000) return accessToken.value;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: firebase.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(firebase.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(5000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw Object.assign(new Error(`token de Google: ${data.error || res.status}`), { statusCode: 'auth' });
  accessToken = { value: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return accessToken.value;
}

/** Envía un aviso a la app de Android. Lanza un error con statusCode 404 si el token ya no sirve. */
async function sendFcm(token, payload) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${firebase.project_id}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await googleToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: payload.title || 'Vení', body: payload.body || 'Tienes una nueva cita.' },
        data: { url: payload.url || '/panel' },
        android: {
          priority: 'HIGH',
          ttl: '21600s',
          notification: { channel_id: 'citas', sound: 'default', default_vibrate_timings: true, tag: payload.tag || undefined, notification_priority: 'PRIORITY_HIGH' },
        },
      },
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (res.ok) return;
  const err = await res.json().catch(() => ({}));
  const code = err.error?.details?.find((d) => d.errorCode)?.errorCode || err.error?.status;
  // Token borrado (app desinstalada) o inválido: igual que un 410 de Web Push.
  const gone = code === 'UNREGISTERED' || (code === 'INVALID_ARGUMENT' && /token/i.test(err.error?.message || ''));
  throw Object.assign(new Error(err.error?.message || `FCM ${res.status}`), { statusCode: gone ? 410 : res.status, body: code });
}

/**
 * Envía un aviso a una lista de dispositivos ({ id, endpoint, p256dh, auth }) guardados en `table`.
 * Nunca lanza error. Devuelve { devices, sent, errors }. Los dispositivos que ya no existen se borran.
 */
async function sendToDevices(q, subs, payload, table) {
  const result = { devices: subs.length, sent: 0, errors: [] };
  const body = JSON.stringify(payload);
  await Promise.all(
    subs.map(async (s) => {
      const native = s.endpoint.startsWith(FCM_PREFIX);
      try {
        if (native) {
          if (!nativePushEnabled) return;
          await sendFcm(s.endpoint.slice(FCM_PREFIX.length), payload);
        } else {
          if (!pushEnabled) return;
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
            TTL: 6 * 3600,
            urgency: 'high',
            timeout: 5000,
          });
        }
        result.sent++;
      } catch (err) {
        const host = native ? 'app-android' : new URL(s.endpoint).hostname;
        result.errors.push(err.statusCode ?? 'red');
        console.error('Aviso no enviado:', host, err.statusCode ?? '', err.body || err.message);
        // 404/410: el dispositivo ya no existe o quitó el permiso → se borra.
        if (err.statusCode === 404 || err.statusCode === 410) await q(`DELETE FROM ${table} WHERE id = $1`, [s.id]);
      }
    }),
  );
  return result;
}

/**
 * Envía un aviso a todos los dispositivos del dueño de un negocio.
 * Nunca lanza error: un aviso que falla no debe romper la reserva.
 * Devuelve { devices, sent, errors } (errors: código del servicio de avisos de cada fallo).
 */
export async function notifyBusiness(q, businessId, payload) {
  let result = { devices: 0, sent: 0, errors: [] };
  if (!pushEnabled && !nativePushEnabled) return result;
  try {
    const subs = await q(
      'SELECT p.id, p.endpoint, p.p256dh, p.auth FROM push_subs p JOIN businesses b ON b.owner_id = p.user_id WHERE b.id = $1',
      [businessId],
    );
    result = await sendToDevices(q, subs, payload, 'push_subs');
  } catch (err) {
    console.error('Avisos: error inesperado', err);
    result.errors.push('servidor');
  }
  if (result.devices) console.log(`Avisos: ${result.sent}/${result.devices} enviados`, result.errors.join(','));
  return result;
}

/** Aviso a los teléfonos del cliente que pidieron recordatorio de una cita. Nunca lanza error. */
export async function notifyClient(q, appointmentId, payload) {
  if (!pushEnabled && !nativePushEnabled) return { devices: 0, sent: 0, errors: [] };
  try {
    const subs = await q('SELECT id, endpoint, p256dh, auth FROM client_push WHERE appointment_id = $1', [appointmentId]);
    return await sendToDevices(q, subs, payload, 'client_push');
  } catch (err) {
    console.error('Recordatorio: error inesperado', err);
    return { devices: 0, sent: 0, errors: ['servidor'] };
  }
}
