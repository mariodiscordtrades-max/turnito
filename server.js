import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  db, COUNTRIES, CATEGORIES, DEFAULT_COUNTRY, PAYMENT_METHODS, CITIES, VE_MOBILE, paymentOptions,
  hashPassword, verifyPassword, DUMMY_HASH, createBusiness, refreshSearch, newCode, norm,
} from './lib/db.js';
import { toMin, fromMin, isHHMM, isDate, weekday, addDays, daysBetween, nowParts } from './lib/time.js';
import { sendEmail, resetEmail, emailEnabled, isProduction } from './lib/mail.js';
import {
  saveImage, deleteImage, sniffImage, storageEnabled, uploadsDir,
  VIDEO_TYPES, MAX_VIDEO_BYTES, videoDirect, videoUploadToken, storedFileInfo, saveLocalVideo,
} from './lib/storage.js';
import { PLANS, PERIODS, planState, limitsOf, extendUntil } from './lib/plans.js';
import { getRates, RATE_MODES } from './lib/rates.js';
import { freeTimes, whoCanTake, pickStaff, dayClosed, blocksOn, parseServiceIds } from './lib/avail.js';
import { pushEnabled, pushPublicKey, cleanSubscription, notifyBusiness, notifyClient, nativePushEnabled, cleanFcmToken, FCM_PREFIX } from './lib/push.js';
import { negocioPage, COLORES, styleOf, isStyle } from './lib/pages.js';
import { legalPage, LEGAL_PAGES } from './lib/legal.js';
import { waitUntil, dangerouslyDeleteByTag } from '@vercel/functions';
import QRCode from 'qrcode';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const LEAD_MIN = 30; // antelación mínima para reservar
const STEP_MIN = 15; // cada cuántos minutos se ofrece un horario
const MAX_DAYS_AHEAD = 30;
const MAX_ACTIVE_PER_PHONE = 3;
const STATUSES = ['confirmada', 'completada', 'cancelada', 'no_asistio'];
const RESET_MINUTES = 30; // validez del enlace para restablecer la contraseña

// Dirección pública con la que se arman los enlaces de los correos. Nunca se toma de la cabecera Host
// de la petición: un atacante podría hacer que el enlace apuntara a su web y robar el token.
// En producción: veniapp.vercel.app (antes turnito-eta.vercel.app, que ahora reenvía aquí; ver vercel.json).
const APP_URL = (
  process.env.APP_URL ||
  (process.env.VERCEL_ENV === 'production'
    ? 'https://veniapp.vercel.app'
    : process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : `http://localhost:${PORT}`)
).replace(/\/$/, '');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // en Vercel la petición llega a través de su proxy

// Cabeceras de seguridad. En Vercel las páginas estáticas las reciben desde vercel.json;
// aquí cubrimos la API y el servidor local.
export const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com; media-src 'self' blob: https://*.public.blob.vercel-storage.com; " +
    "connect-src 'self' https://vercel.com; " +
    "font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self), payment=()',
};
app.use((req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
});

app.use(express.json({ limit: '50kb' }));

// Android: confirma que los enlaces de esta web pueden abrirse en la app de Vení (com.veni.app).
// La huella es la del certificado con que se firma la app (app-android/signing.keystore).
app.get('/.well-known/assetlinks.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.veni.app',
        sha256_cert_fingerprints: ['0B:63:41:B4:54:78:90:6E:9A:67:93:66:5B:C4:A5:35:78:35:ED:B3:5A:77:C7:86:4F:53:E3:57:3A:C2:7D:E4'],
      },
    },
  ]);
});

// Privacidad, términos y cookies (textos en lib/legal.js). Iguales para todos: el CDN las guarda un día.
app.get(LEGAL_PAGES.map((k) => `/${k}`), (req, res) => {
  res.set('Cache-Control', 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800');
  res.type('html').send(legalPage(req.path.slice(1), APP_URL));
});

// Enlace corto de un negocio (va en el cartel con QR y en las imágenes de reseñas): /n/barberia-x → su página.
app.get('/n/:slug', (req, res) => {
  const slug = String(req.params.slug).toLowerCase();
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return res.redirect(302, '/');
  const ref = /^[a-z]{1,20}$/.test(String(req.query.ref ?? '')) ? `&ref=${req.query.ref}` : '';
  res.set('Cache-Control', 'public, max-age=3600');
  res.redirect(301, `/negocio?s=${encodeURIComponent(slug)}${ref}`);
});

// Página de un negocio con la vista previa para WhatsApp/Instagram (va antes de los archivos estáticos).
app.get('/negocio', async (req, res) => {
  let meta = {};
  let failed = false;
  const slug = String(req.query.s ?? '').slice(0, 100);
  if (slug) {
    try {
      const { query } = await db();
      const b = await one(query, 'SELECT * FROM businesses WHERE slug = $1', [slug]);
      if (b) res.set('Vercel-Cache-Tag', bizTag(b.owner_id));
      if (b) {
        const [services, hours] = await Promise.all([
          query('SELECT name, price FROM services WHERE business_id = $1 AND active = 1 AND deleted = 0 ORDER BY price LIMIT 30', [b.id]),
          query('SELECT weekday, open, close FROM hours WHERE business_id = $1 ORDER BY weekday', [b.id]),
        ]);
        meta = pageMeta(b, services.length ? { p: services[0].price } : null);
        meta.jsonLd = businessJsonLd(b, services, hours, meta);
      }
    } catch (err) {
      console.error('Vista previa del negocio:', err); // la página igual se muestra, con textos generales
      failed = true;
    }
  }
  // Tras un fallo de la base de datos no se guarda en caché la versión con textos generales.
  res.set('Cache-Control', failed ? 'no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  res.type('html').send(negocioPage(meta));
});

// Tipo de negocio para Google (schema.org) según la categoría de Vení.
const SCHEMA_TYPE = { barberia: 'BarberShop', peluqueria: 'HairSalon', unas: 'NailSalon', spa: 'DaySpa', estetica: 'BeautySalon', cejas: 'BeautySalon', maquillaje: 'BeautySalon', depilacion: 'BeautySalon', tatuajes: 'TattooParlor', salud: 'HealthAndBeautyBusiness' };
const SCHEMA_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Ficha del negocio en el formato que lee Google, para que aparezca al buscar «barbería en Maracaibo». */
function businessJsonLd(b, services, hours, meta) {
  const c = COUNTRIES[b.country];
  const data = {
    '@context': 'https://schema.org',
    '@type': SCHEMA_TYPE[b.category] ?? 'LocalBusiness',
    name: b.name,
    url: meta.url,
    image: meta.image,
    description: b.description || meta.description,
    address: { '@type': 'PostalAddress', streetAddress: b.address || undefined, addressLocality: b.city, addressCountry: b.country },
    telephone: b.whatsapp ? `+${b.whatsapp}` : undefined,
    openingHoursSpecification: hours.length
      ? hours.map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: `https://schema.org/${SCHEMA_DAYS[h.weekday]}`, opens: h.open, closes: h.close }))
      : undefined,
    potentialAction: { '@type': 'ReserveAction', target: meta.url },
  };
  if (b.rating_count) {
    data.aggregateRating = { '@type': 'AggregateRating', ratingValue: Math.round((b.rating_sum / b.rating_count) * 10) / 10, reviewCount: b.rating_count, bestRating: 5, worstRating: 1 };
  }
  if (services.length) {
    data.priceRange = `${c.currency} ${services[0].price}–${services[services.length - 1].price}`;
    data.makesOffer = services.map((s) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name }, price: s.price, priceCurrency: c.currency }));
  }
  return data;
}

// Lista de páginas para Google y reglas para los buscadores.
app.get('/sitemap.xml', async (req, res) => {
  const { query } = await db();
  const rows = await query('SELECT slug FROM businesses ORDER BY id');
  const urls = [`${APP_URL}/`, `${APP_URL}/entrar`, ...rows.map((r) => `${APP_URL}/negocio?s=${encodeURIComponent(r.slug)}`)];
  const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  res.set('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${xmlEsc(u)}</loc></url>`).join('\n')}\n</urlset>\n`,
  );
});
app.get('/robots.txt', (req, res) => {
  res.set('Cache-Control', 'public, max-age=0, s-maxage=86400');
  res.type('text/plain').send(
    ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /panel', 'Disallow: /reserva', 'Disallow: /mis-citas', 'Disallow: /restablecer', 'Disallow: /mudanza', 'Disallow: /admin', '', `Sitemap: ${APP_URL}/sitemap.xml`, ''].join('\n'),
  );
});

/** Título, descripción e imagen que ven WhatsApp, Instagram o Facebook al pegar el enlace. */
function pageMeta(b, cheapest) {
  const c = COUNTRIES[b.country];
  const abs = (u) => (u && u.startsWith('/') ? `${APP_URL}${u}` : u);
  const from = cheapest?.p != null
    ? `Servicios desde ${new Intl.NumberFormat(c.locale, { style: 'currency', currency: c.currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: Number.isInteger(cheapest.p) ? 0 : 2 }).format(cheapest.p)}. `
    : '';
  const about = b.description ? `${b.description.replace(/\s+/g, ' ').trim().slice(0, 140)}${b.description.length > 140 ? '…' : ''} ` : '';
  return {
    title: `${b.name} · Agenda tu cita`,
    description: `${CATEGORIES[b.category] ?? ''} en ${b.city}. ${about}${from}Reserva en línea en segundos.`.replace(/^ en /, ''),
    image: abs(b.banner_url) || abs(b.avatar_url) || `${APP_URL}/img/og.png`,
    imageAlt: b.name,
    url: `${APP_URL}/negocio?s=${encodeURIComponent(b.slug)}`,
    style: b.style,
  };
}
// En local servimos /public; en Vercel lo sirve su CDN directamente, salvo la portada "/", que pasa por
// aquí: s-maxage la deja guardada en el CDN (Vercel lo vacía en cada despliegue), así no gasta funciones.
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders(res, file) {
    if (file.endsWith('.html')) res.set('Cache-Control', 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800');
  },
}));
// Fotos subidas en local (en Vercel se sirven desde Vercel Blob). Nombres únicos: caché larga.
app.use('/uploads', express.static(uploadsDir, { maxAge: '365d', immutable: true, fallthrough: false }));

// Protección CSRF básica: las escrituras a la API deben ser JSON
// (un formulario de otro sitio no puede enviar JSON sin permiso CORS).
app.use('/api', (req, res, next) => {
  // Las fotos llegan como imagen; un formulario de otro sitio tampoco puede enviar ese tipo sin permiso CORS.
  const isUpload =
    req.method === 'POST' &&
    (((req.path === '/my/images' || /^\/appointments\/[^/]+\/review\/photo$/.test(req.path)) && req.is(['image/webp', 'image/jpeg', 'image/png'])) ||
      (req.path === '/my/videos/local' && req.is(Object.keys(VIDEO_TYPES))));
  if (req.method !== 'GET' && !req.is('application/json') && !isUpload) {
    return res.status(415).json({ error: 'Formato no soportado' });
  }
  // Segunda barrera: si el navegador dice de qué sitio viene la petición, tiene que ser este.
  const origin = req.headers.origin;
  if (req.method !== 'GET' && origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {}
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (originHost !== host) return res.status(403).json({ error: 'Petición no permitida' });
  }
  next();
});

// Todas las rutas de la API usan la base de datos: la dejamos lista y accesible como req.q / req.tx.
app.use('/api', async (req, res, next) => {
  try {
    const conn = await db();
    req.q = conn.query;
    req.tx = conn.tx;
    kickReminders(conn.query);
    next();
  } catch (err) {
    console.error('No se pudo conectar a la base de datos:', err);
    res.status(503).json({ error: 'El servicio no está disponible ahora mismo. Intenta en un momento.' });
  }
});

// Tasas oficiales del BCV para los negocios con tasa automática (en memoria unos minutos; ver lib/rates.js).
let liveRates = null;
app.use('/api', async (req, res, next) => {
  try {
    liveRates = await getRates(req.q);
  } catch (err) {
    console.error('Tasas:', err.message);
  }
  next();
});

/**
 * La página pública de cada negocio queda en el CDN unos segundos (ver publicCache). Cuando el dueño cambia
 * algo desde el panel (estilo, datos, fotos, servicios…) se borra al momento esa copia, para que vea el cambio
 * al abrir su página en vez de la versión anterior.
 */
const bizTag = (ownerId) => `negocio-${ownerId}`;
// Nunca debe romper la respuesta. Si Vercel no ofrece el borrado, queda anotado en los registros.
const purgeCache = (tag) =>
  Promise.resolve()
    .then(() => {
      if (process.env.VERCEL && !globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.purge) console.error('Caché: Vercel no ofrece el borrado por etiqueta aquí');
      return dangerouslyDeleteByTag(tag);
    })
    .then(() => process.env.VERCEL && console.log(`Caché: copia de ${tag} borrada`))
    .catch((err) => console.error('Caché:', err?.message));
app.use('/api/my', (req, res, next) => {
  if (req.method === 'GET') return next();
  const send = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 400 && req.user) {
      try {
        waitUntil(purgeCache(bizTag(req.user.id)));
      } catch {}
    }
    return send(body);
  };
  next();
});

// Por defecto las respuestas de la API no se guardan en caché (datos de cada usuario o que cambian).
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/**
 * Respuesta pública e igual para todos: el CDN de Vercel la guarda `seconds` segundos y luego, durante
 * `stale` segundos más, la sigue entregando mientras la renueva por detrás. Así cien visitas a la misma
 * página cuestan una sola llamada a la base de datos. Solo se usa en respuestas correctas (los errores
 * salen antes y quedan sin caché). El navegador no guarda nada (max-age=0): siempre pregunta al CDN.
 */
function publicCache(res, seconds, stale) {
  res.set('Cache-Control', `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=${stale}`);
}

// ---------- Utilidades ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

const one = async (q, sql, params) => (await q(sql, params))[0];

/** IP del visitante. En Vercel, x-real-ip la pone su propio proxy (el visitante no puede falsificarla);
 *  fuera de Vercel no nos fiamos de cabeceras y usamos la conexión directa. */
function clientIp(req) {
  const fromVercel = process.env.VERCEL ? req.headers['x-real-ip'] : null;
  return String(fromVercel || req.socket.remoteAddress || 'desconocida');
}

/** Guardamos solo un resumen de la IP o del correo, nunca el dato tal cual. */
const fingerprint = (s) => crypto.createHash('sha256').update(String(s).toLowerCase()).digest('hex').slice(0, 24);

/**
 * Límite de intentos con ventana fija, compartido por todas las instancias (vive en Postgres).
 * Cuenta el intento y responde 429 si se pasa de "max" dentro de la ventana.
 */
async function limit(req, kind, who, max, windowMs, message) {
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const hits = await bump(req.q, kind, who, windowMs);
  if (hits > max) tooMany(windowStart, windowMs, message);
}

/** Suma un intento y devuelve cuántos van en la ventana actual. */
async function bump(q, kind, who, windowMs) {
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const [{ hits }] = await q(
    `INSERT INTO rate_limits (key, window_start, hits) VALUES ($1, $2, 1)
     ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limits.hits + 1
     RETURNING hits`,
    [`${kind}:${fingerprint(who)}`, windowStart],
  );
  return hits;
}

/** Resta el intento que se sumó (p. ej. cuando la contraseña resultó correcta). */
async function unbump(q, kind, who, windowMs) {
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  await q('UPDATE rate_limits SET hits = hits - 1 WHERE key = $1 AND window_start = $2 AND hits > 0', [`${kind}:${fingerprint(who)}`, windowStart]);
}

function tooMany(windowStart, windowMs, message) {
  const wait = Math.max(1, Math.ceil((windowStart + windowMs - Date.now()) / 60000));
  fail(429, message ?? `Demasiados intentos. Espera ${wait} minuto${wait === 1 ? '' : 's'} y vuelve a intentarlo.`);
}

const MIN = 60 * 1000;
// Los límites por IP son generosos: en Venezuela muchos usuarios de datos móviles comparten IP (CGNAT).
// El freno fuerte va por cuenta (contraseñas) y por celular (máx. 3 citas activas por negocio).
const LIMITS = {
  loginIp: [60, 15 * MIN], // intentos de entrar desde una misma IP
  // Solo cuentan los fallos. Por cuenta + IP el límite es estricto (frena a quien prueba contraseñas);
  // por cuenta sola es más alto, así un atacante desde otra IP no deja al dueño sin poder entrar.
  loginFailEmailIp: [8, 15 * MIN],
  loginFailEmail: [40, 15 * MIN],
  register: [10, 60 * MIN],
  booking: [60, 60 * MIN], // citas nuevas desde una misma IP
  lookup: [150, 15 * MIN], // consultas/cancelaciones de citas por código (frena a quien adivina códigos)
  password: [10, 60 * MIN],
  forgotIp: [10, 60 * MIN], // pedir enlaces de recuperación desde una misma IP
  forgotEmail: [3, 60 * MIN], // enlaces a un mismo correo (que nadie llene el buzón de otro)
  resetIp: [20, 15 * MIN],
  uploads: [60, 60 * MIN], // fotos subidas por un mismo negocio
  reviewPhotos: [12, 60 * MIN], // fotos de reseñas desde una misma IP
  views: [120, 60 * MIN], // visitas contadas desde una misma IP
};

/** Id numérico válido para Postgres (int4) o 0, que nunca existe. */
const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : 0;
};

/** Bloquea el negocio hasta el final de la transacción y devuelve su fila actual.
 *  Todo lo que cambia reservas, servicios, horario o capacidad pasa por aquí, así nunca
 *  se decide con datos de antes de que otra instancia los cambiara. */
const lockBiz = async (q, id) =>
  (await one(q, 'SELECT * FROM businesses WHERE id = $1 FOR UPDATE', [id])) ?? fail(404, 'No encontramos este negocio');

function text(v, { field, min = 0, max = 200 }) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) fail(400, min > 1 ? `${field}: escribe al menos ${min} caracteres` : `${field} es obligatorio`);
  if (s.length > max) fail(400, `${field}: máximo ${max} caracteres`);
  return s;
}

function int(v, { field, min, max }) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${field} no es válido`);
  return n;
}

/** Convierte un teléfono escrito a mano ("0414-123 4567", "+58 414…") en formato internacional solo con dígitos. */
function normPhone(raw, country) {
  const { prefix } = COUNTRIES[country];
  const s = String(raw ?? '').trim();
  let digits = s.replace(/\D/g, '');
  const international = s.startsWith('+') || s.startsWith('00');
  if (s.startsWith('00')) digits = digits.slice(2);
  if (!international) {
    digits = digits.replace(/^0+/, '');
    if (digits.length <= 10) digits = prefix + digits;
  }
  // En Venezuela, WhatsApp va en un celular: exigimos una operadora real.
  // Un número extranjero escrito con "+" (p. ej. un familiar fuera del país) se acepta.
  if (country === 'VE' && digits.startsWith('58') && !VE_MOBILE.test(digits)) {
    fail(400, 'Escribe un celular venezolano válido, por ejemplo 0414-1234567');
  }
  if (digits.length < 8 || digits.length > 15) fail(400, 'El número de WhatsApp no es válido');
  return digits;
}

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) {
      try {
        return decodeURIComponent(v.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Crea una sesión. Con "passHash", solo si la contraseña del usuario sigue siendo esa:
 * si alguien la cambió entre la comprobación y este momento, no se crea (evita sesiones con la clave vieja).
 */
async function startSession(req, res, userId, passHash, q = req.q) {
  const token = crypto.randomBytes(32).toString('base64url');
  const rows = await q(
    `INSERT INTO sessions (token, user_id, expires_at)
     SELECT $1, id, $3 FROM users WHERE id = $2 AND ($4::text IS NULL OR pass = $4)
     RETURNING token`,
    [hashToken(token), userId, Date.now() + SESSION_MS, passHash ?? null],
  );
  if (!rows.length) fail(401, 'Tu contraseña acaba de cambiar. Vuelve a intentarlo.');
  res.cookie('sid', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_MS,
    path: '/',
  });
}

async function currentUser(req) {
  const token = readCookie(req, 'sid');
  if (!token) return null;
  return (
    (await one(
      req.q,
      `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND s.expires_at > $2`,
      [hashToken(token), Date.now()],
    )) ?? null
  );
}

async function requireUser(req, res, next) {
  req.user = await currentUser(req);
  if (!req.user) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  next();
}

async function requireBusiness(req, res, next) {
  req.user = await currentUser(req);
  if (!req.user) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  req.biz = await one(req.q, 'SELECT * FROM businesses WHERE owner_id = $1', [req.user.id]);
  if (!req.biz) return res.status(404).json({ error: 'Primero crea la página de tu negocio' });
  req.limits = limitsOf(req.biz);
  next();
}

const PRO_ONLY = 'Esto viene con el plan Pro. Puedes cambiarte desde la pestaña Mi plan.';
/** Para lo que trae el plan Pro (o Élite): avisos, seña, estadísticas, fichas de clientes, responder reseñas. */
function needPro(req, res, next) {
  if (!req.limits.pro) return res.status(403).json({ error: PRO_ONLY, upgrade: true });
  next();
}

function publicBusiness(b) {
  const c = COUNTRIES[b.country];
  return {
    slug: b.slug,
    name: b.name,
    category: b.category,
    categoryLabel: CATEGORIES[b.category] ?? b.category,
    country: b.country,
    countryName: c.name,
    currency: c.currency,
    locale: c.locale,
    prefix: c.prefix,
    tz: c.tz,
    city: b.city,
    address: b.address,
    whatsapp: b.whatsapp,
    description: b.description,
    capacity: b.capacity,
    clock12: !!c.clock12,
    bolivares: !!c.bolivares,
    paymentMethods: (b.payment_methods || '')
      .split(',')
      .filter((k) => Object.hasOwn(paymentOptions(b.country), k))
      .map((k) => ({ key: k, label: paymentOptions(b.country)[k] })),
    paymentNotes: b.payment_notes || '',
    ...rateFields(b, c),
    avatarUrl: b.avatar_url || null,
    bannerUrl: b.banner_url || null,
    style: styleOf(b.style),
    rating: b.rating_count ? { avg: Math.round((b.rating_sum / b.rating_count) * 10) / 10, count: b.rating_count } : null,
    deposit: depositPublic(b),
    location: b.lat != null && b.lng != null ? { lat: b.lat, lng: b.lng } : null,
    elite: limitsOf(b).elite,
    accepting: limitsOf(b).bookings,
  };
}

// Reseñas: se puede dejar una por cita, desde su enlace, cuando ya pasó y no se canceló (hasta 60 días después).
const REVIEW_DAYS = 60;
function reviewOpen(a, biz) {
  if (a.status === 'cancelada' || a.status === 'no_asistio') return false;
  const now = nowParts(COUNTRIES[biz.country].tz);
  const ended = a.date < now.date || (a.date === now.date && a.end_min <= now.minutes);
  return ended && a.date >= addDays(now.date, -REVIEW_DAYS);
}
// En público solo el primer nombre y la inicial del apellido: «Luis M.»
const shortName = (name) => {
  const [first = '', second = ''] = String(name).trim().split(/\s+/);
  return second ? `${first} ${second[0].toUpperCase()}.` : first;
};
const reviewPhotos = (r) => {
  try {
    const list = JSON.parse(r.photos || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const publicReview = (r) => ({
  stars: r.stars,
  comment: r.hidden ? '' : r.comment,
  photos: r.hidden ? [] : reviewPhotos(r),
  hidden: !!r.hidden,
  name: shortName(r.client_name),
  service: r.service_name,
  at: r.created_at,
  reply: r.reply || '',
  replyAt: r.reply_at || null,
});

/**
 * Tasa con la que se muestran los bolívares: la del BCV (dólar o euro) si el negocio eligió la automática,
 * o la que escribió el dueño. Si el BCV no responde y nunca se obtuvo, se usa la del dueño.
 */
function rateFields(b, c) {
  const mode = Object.hasOwn(RATE_MODES, b.rate_mode) ? b.rate_mode : 'manual';
  const manual = b.usd_rate > 0 ? b.usd_rate : null;
  if (!c.bolivares) return { usdRate: null, usdRateAt: null, rateMode: mode, rateSource: null, manualRate: null };
  const auto = mode !== 'manual' ? liveRates?.[mode === 'bcv_eur' ? 'eur' : 'usd'] : null;
  return {
    usdRate: auto ? auto.rate : manual,
    usdRateAt: auto ? auto.fetchedAt : manual ? b.usd_rate_at : null,
    rateMode: mode,
    rateSource: auto ? RATE_MODES[mode] : manual ? RATE_MODES.manual : null,
    manualRate: manual,
  };
}

const publicPhoto = (g) => ({ id: g.id, kind: g.kind || 'photo', url: g.url, width: g.width, height: g.height, caption: g.caption, duration: g.duration ?? null });

const publicService = (s) => ({ id: s.id, name: s.name, description: s.description ?? '', duration: s.duration_min, price: s.price, active: !!s.active });

async function getBusinessBySlug(q, slug) {
  return (await one(q, 'SELECT * FROM businesses WHERE slug = $1', [String(slug)])) ?? fail(404, 'No encontramos este negocio');
}

async function getActiveService(q, bizId, serviceId) {
  const id = toId(serviceId);
  if (!id) fail(404, 'Ese servicio no está disponible');
  return (
    (await one(q, 'SELECT * FROM services WHERE id = $1 AND business_id = $2 AND active = 1 AND deleted = 0', [id, bizId])) ??
    fail(404, 'Ese servicio no está disponible')
  );
}

const OWNER_MAX_DAYS = 180; // el negocio puede anotar citas más adelante que los clientes
const OWNER_PAST_MIN = 30; // y una que empezó hace poco (alguien que llegó sin cita)

const activeStaff = (q, bizId) =>
  q('SELECT * FROM staff WHERE business_id = $1 AND active = 1 AND deleted = 0 ORDER BY position, id', [bizId]);
const publicStaff = (s) => ({
  id: s.id,
  name: s.name,
  serviceIds: s.service_ids ? s.service_ids.split(',').map(Number) : null,
  active: !!s.active,
});

/**
 * Carga lo necesario para calcular la disponibilidad entre dos fechas (4 consultas en total, no una por día)
 * y devuelve una función fecha → datos del día para lib/avail.js.
 */
async function loadAvail(q, biz, from, to, { inTx = false } = {}) {
  const queries = [
    () => q('SELECT weekday, open, close FROM hours WHERE business_id = $1', [biz.id]),
    () => q(
      "SELECT id, date, start_min, end_min, staff_id FROM appointments WHERE business_id = $1 AND date BETWEEN $2 AND $3 AND status != 'cancelada'",
      [biz.id, from, to],
    ),
    () => q('SELECT staff_id, date_from, date_to, start_min, end_min FROM blocks WHERE business_id = $1 AND date_from <= $3 AND date_to >= $2', [
      biz.id, from, to,
    ]),
    () => activeStaff(q, biz.id),
  ];
  // Dentro de una transacción hay una sola conexión: las consultas van una tras otra.
  const results = [];
  if (inTx) for (const run of queries) results.push(await run());
  const [hours, appts, blocks, staff] = inTx ? results : await Promise.all(queries.map((run) => run()));
  const hoursByDay = new Map(hours.map((h) => [h.weekday, h]));
  const apptsByDate = new Map();
  for (const a of appts) {
    if (!apptsByDate.has(a.date)) apptsByDate.set(a.date, []);
    apptsByDate.get(a.date).push(a);
  }
  const team = staff.map((s) => ({ id: s.id, name: s.name, services: parseServiceIds(s.service_ids) }));
  return (date) => ({
    capacity: biz.capacity,
    hours: hoursByDay.get(weekday(date)) ?? null,
    appts: apptsByDate.get(date) ?? [],
    blocks: blocksOn(blocks, date),
    staff: team,
  });
}

/** Primer minuto reservable de un día (con la antelación), o null si el día está fuera de rango. */
function earliestFor(biz, date, owner) {
  const now = nowParts(COUNTRIES[biz.country].tz);
  const offset = daysBetween(now.date, date);
  if (offset < 0 || offset > (owner ? OWNER_MAX_DAYS : MAX_DAYS_AHEAD)) return null;
  return (owner ? now.minutes - OWNER_PAST_MIN : now.minutes + LEAD_MIN) - offset * 1440;
}

/**
 * Horarios libres de un día para un servicio (horario, citas, bloqueos y profesionales).
 * owner: reglas del panel del negocio (sin antelación mínima y con más días por delante).
 * staffId: solo las horas de ese profesional (null = cualquiera).
 */
async function freeSlots(q, biz, svc, date, { owner = false, staffId = null } = {}) {
  const earliest = earliestFor(biz, date, owner);
  if (earliest === null) return [];
  const day = (await loadAvail(q, biz, date, date))(date);
  return freeTimes(day, { duration: svc.duration_min, serviceId: svc.id, staffId, earliest, step: STEP_MIN });
}

/**
 * Comprueba (dentro de la transacción, con el negocio bloqueado) que la hora sigue libre y decide
 * quién atiende. Devuelve { staffId, staffName } o lanza 409.
 */
async function reserveSlot(q, biz, svc, date, time, { owner = false, staffId = null } = {}) {
  const earliest = earliestFor(biz, date, owner);
  const day = earliest === null ? null : (await loadAvail(q, biz, date, date, { inTx: true }))(date);
  // Si se eligió a alguien que ya no atiende, se avisa (nunca se confirma con otra persona sin decirlo).
  if (day && staffId && !day.staff.some((s) => s.id === staffId)) fail(400, 'Ese profesional ya no está disponible. Elige otro.');
  const free = day ? freeTimes(day, { duration: svc.duration_min, serviceId: svc.id, staffId, earliest, step: STEP_MIN }) : [];
  if (!free.includes(time)) fail(409, owner ? 'Esa hora ya no está libre. Elige otra.' : 'Ese horario acaba de ocuparse. Elige otro, por favor.');
  const start = toMin(time);
  const who = whoCanTake(day, start, start + svc.duration_min, { serviceId: svc.id, staffId });
  if (who === null) return { staffId: null, staffName: '' };
  const id = staffId ?? pickStaff(day, who);
  return { staffId: id, staffName: day.staff.find((s) => s.id === id).name };
}

/** "16:30" → "4:30 pm" en países con reloj de 12 horas. */
function timeLabel(min, country) {
  const t = fromMin(min);
  if (!COUNTRIES[country].clock12) return t;
  const h = Math.floor(min / 60);
  return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'am' : 'pm'}`;
}

/** "hoy", "mañana" o "sáb 12 dic". */
function dayLabel(date, country) {
  const today = nowParts(COUNTRIES[country].tz).date;
  if (date === today) return 'hoy';
  if (date === addDays(today, 1)) return 'mañana';
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '');
}

function appointmentView(a, biz, review = null) {
  const now = nowParts(COUNTRIES[biz.country].tz);
  const upcoming = a.date > now.date || (a.date === now.date && a.start_min > now.minutes);
  return {
    code: a.code,
    status: a.status,
    date: a.date,
    start: fromMin(a.start_min),
    end: fromMin(a.end_min),
    serviceName: a.service_name,
    staffName: a.staff_name || '',
    price: a.price,
    clientName: a.client_name,
    note: a.note,
    canCancel: a.status === 'confirmada' && upcoming,
    upcoming,
    serviceId: a.service_id,
    staffId: a.staff_id,
    deposit: a.deposit_status
      ? {
          amount: a.deposit_amount,
          status: a.deposit_status,
          ref: a.deposit_ref,
          // Los datos para pagar solo hacen falta mientras no esté confirmada.
          pagoMovil: a.deposit_status !== 'pagado' ? pagoMovilOf(biz) : null,
        }
      : null,
    review: review
      ? { stars: review.stars, comment: review.comment, reply: review.reply || '', photos: reviewPhotos(review), canAddPhotos: reviewPhotos(review).length < MAX_REVIEW_PHOTOS && Date.now() - (review.created_at || 0) < REVIEW_PHOTO_WINDOW }
      : null,
    canReview: !review && reviewOpen(a, biz),
    business: publicBusiness(biz),
  };
}

// ---------- Rutas públicas ----------

// Versiones de la app de Android (versionCode). Por debajo de «min» la app se bloquea hasta actualizar;
// por debajo de «latest» solo se sugiere. Las apps viejas (1.3 o antes) no dicen su versión: cuentan como 4.
const APP_VERSION = {
  min: 5,
  latest: 8,
  name: '1.7',
  url: 'https://github.com/mariodiscordtrades-max/turnito/releases/latest/download/veni-app.apk',
};
app.get('/api/app-version', (req, res) => {
  publicCache(res, 60, 600);
  res.json(APP_VERSION);
});

app.get('/api/config', (req, res) => {
  publicCache(res, 3600, 86400);
  res.json({
    countries: COUNTRIES,
    categories: CATEGORIES,
    defaultCountry: DEFAULT_COUNTRY,
    paymentMethods: PAYMENT_METHODS,
    cities: CITIES,
    passwordReset: emailEnabled || !isProduction, // en producción solo si hay servicio de correo
    photos: storageEnabled,
    maxGallery: MAX_GALLERY,
    pushKey: pushEnabled ? pushPublicKey : null,
    nativePush: nativePushEnabled, // la app de Android puede recibir avisos (Firebase)
    colors: Object.fromEntries(Object.entries(COLORES).map(([k, v]) => [k, { label: v.label, claro: v.claro, oscuro: v.oscuro }])),
  });
});

// Tasas oficiales del BCV de hoy (para elegir la tasa automática en el panel).
app.get('/api/rates', (req, res) => {
  if (liveRates) publicCache(res, 300, 3600);
  res.json({
    usd: liveRates?.usd.rate ?? null,
    eur: liveRates?.eur.rate ?? null,
    date: liveRates?.usd.date || null,
    fetchedAt: liveRates?.usd.fetchedAt ?? null,
  });
});

app.get('/api/businesses', async (req, res) => {
  const q = norm(String(req.query.q ?? '').trim().slice(0, 60));
  const city = norm(String(req.query.city ?? '').trim().slice(0, 60));
  const category = String(req.query.category ?? '');
  const like = (s) => `%${s.replace(/[\\%_]/g, '')}%`;
  // «Cerca de mí»: el navegador manda su ubicación redondeada (~1 km), nunca la exacta.
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const near = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && req.query.lat !== '' && req.query.lng !== '';
  const nlat = near ? Math.round(lat * 100) / 100 : 0;
  const nlng = near ? Math.round(lng * 100) / 100 : 0;
  const kx = Math.cos((nlat * Math.PI) / 180); // los grados de longitud se achican lejos del ecuador

  const rows = await req.q(
    `SELECT b.*,
       (SELECT MIN(price) FROM services s WHERE s.business_id = b.id AND s.active = 1 AND s.deleted = 0) AS min_price,
       CASE WHEN $6 AND b.lat IS NOT NULL THEN 111.32 * SQRT(POWER(b.lat - $7, 2) + POWER((b.lng - $8) * $9, 2)) END AS km
     FROM businesses b
     WHERE EXISTS (SELECT 1 FROM services s WHERE s.business_id = b.id AND s.active = 1 AND s.deleted = 0)
       AND ($1 = '' OR b.search_doc LIKE $2)
       AND ($3 = '' OR b.city_norm LIKE $4)
       AND ($5 = '' OR b.category = $5)
     ORDER BY CASE WHEN NOT $6 AND b.plan = 'elite' AND (b.plan_until IS NULL OR b.plan_until > $10) THEN 0 ELSE 1 END,
       CASE WHEN $6 THEN (CASE WHEN b.lat IS NULL THEN 1 ELSE 0 END) END,
       CASE WHEN $6 THEN 111.32 * SQRT(POWER(b.lat - $7, 2) + POWER((b.lng - $8) * $9, 2)) END,
       b.created_at DESC
     LIMIT 60`,
    [q, like(q), city, like(city), category, near, nlat, nlng, kx, Date.now()],
  );

  publicCache(res, 60, 600);
  res.json({
    near,
    businesses: rows.map((b) => ({ ...publicBusiness(b), minPrice: b.min_price, km: b.km != null ? Math.round(Number(b.km) * 10) / 10 : null })),
  });
});

app.get('/api/businesses/:slug', async (req, res) => {
  const b = await getBusinessBySlug(req.q, req.params.slug);
  const [services, hours, gallery, staff, reviews] = await Promise.all([
    req.q('SELECT * FROM services WHERE business_id = $1 AND active = 1 AND deleted = 0 ORDER BY price', [b.id]),
    req.q('SELECT weekday, open, close FROM hours WHERE business_id = $1 ORDER BY weekday', [b.id]),
    req.q('SELECT * FROM gallery WHERE business_id = $1 ORDER BY position, id', [b.id]),
    activeStaff(req.q, b.id),
    req.q('SELECT * FROM reviews WHERE business_id = $1 ORDER BY created_at DESC LIMIT 30', [b.id]),
  ]);
  publicCache(res, 30, 300);
  res.set('Vercel-Cache-Tag', bizTag(b.owner_id));
  res.json({
    business: publicBusiness(b),
    services: services.map(publicService),
    hours,
    gallery: gallery.map(publicPhoto),
    staff: staff.map(({ id, name, service_ids }) => ({ id, name, serviceIds: publicStaff({ service_ids }).serviceIds })),
    reviews: reviews.map(publicReview),
  });
});

app.get('/api/businesses/:slug/days', async (req, res) => {
  const b = await getBusinessBySlug(req.q, req.params.slug);
  const svc = await getActiveService(req.q, b.id, req.query.service);
  const staffId = toId(req.query.staff) || null;
  const now = nowParts(COUNTRIES[b.country].tz);
  const dayOf = await loadAvail(req.q, b, now.date, addDays(now.date, MAX_DAYS_AHEAD));
  const days = [];
  for (let i = 0; i <= MAX_DAYS_AHEAD; i++) {
    const date = addDays(now.date, i);
    const earliest = now.minutes + LEAD_MIN - i * 1440;
    const free = freeTimes(dayOf(date), { duration: svc.duration_min, serviceId: svc.id, staffId, earliest, step: STEP_MIN }).length;
    days.push({ date, free });
  }
  publicCache(res, 20, 60); // al reservar siempre se vuelve a comprobar que la hora siga libre
  res.json({ days });
});

app.get('/api/businesses/:slug/slots', async (req, res) => {
  const b = await getBusinessBySlug(req.q, req.params.slug);
  const svc = await getActiveService(req.q, b.id, req.query.service);
  if (!isDate(req.query.date)) fail(400, 'Fecha no válida');
  const slots = await freeSlots(req.q, b, svc, req.query.date, { staffId: toId(req.query.staff) || null });
  publicCache(res, 10, 30); // corto: al reservar se comprueba de nuevo que la hora siga libre
  res.json({ slots });
});

app.post('/api/businesses/:slug/appointments', async (req, res) => {
  await limit(req, 'booking', clientIp(req), ...LIMITS.booking, 'Has agendado muchas citas seguidas. Espera un rato y vuelve a intentarlo.');
  const found = await getBusinessBySlug(req.q, req.params.slug);
  const { date, time } = req.body;
  if (!isDate(date) || !isHHMM(time)) fail(400, 'Elige un día y una hora');
  const name = text(req.body.name, { field: 'Tu nombre', min: 2, max: 80 });
  const phone = normPhone(req.body.phone, found.country);
  const note = text(req.body.note, { field: 'La nota', max: 300 });

  const booked = await req.tx(async (q) => {
    // Bloquea el negocio y relee negocio y servicio ya bloqueados: dos reservas simultáneas
    // se atienden una detrás de otra y ven la capacidad y los servicios vigentes.
    const b = await lockBiz(q, found.id);
    if (!limitsOf(b).bookings) fail(403, 'Este negocio no está recibiendo reservas por Vení en este momento. Escríbele por WhatsApp.');
    const svc = await getActiveService(q, b.id, req.body.serviceId);

    const now = nowParts(COUNTRIES[b.country].tz);
    const { n: active } = await one(
      q,
      `SELECT COUNT(*)::int AS n FROM appointments
       WHERE business_id = $1 AND client_phone = $2 AND status = 'confirmada'
         AND (date > $3 OR (date = $3 AND start_min >= $4))`,
      [b.id, phone, now.date, now.minutes],
    );
    if (active >= MAX_ACTIVE_PER_PHONE) {
      fail(429, `Ya tienes ${active} citas próximas en este negocio. Cancela alguna para reservar otra.`);
    }
    const who = await reserveSlot(q, b, svc, date, time, { staffId: toId(req.body.staffId) || null });
    const start = toMin(time);
    const newOne = newCode();
    const dep = depositFor(b, svc.price);
    await q(
      `INSERT INTO appointments (code, business_id, service_id, service_name, price, client_name, client_phone, note, date, start_min, end_min, created_at, staff_id, staff_name, source, deposit_amount, deposit_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'web', $15, $16)`,
      [newOne, b.id, svc.id, svc.name, svc.price, name, phone, note, date, start, start + svc.duration_min, Date.now(), who.staffId, who.staffName, dep, dep ? 'pendiente' : ''],
    );
    return { code: newOne, b, svc, start, staffName: who.staffName };
  });

  // Aviso al celular del dueño. No retrasa la respuesta: en Vercel sigue corriendo después (waitUntil).
  const { b, svc, start, staffName } = booked;
  waitUntil(
    notifyBusiness(req.q, b.id, {
      title: `Nueva cita · ${dayLabel(date, b.country)}, ${timeLabel(start, b.country)}`,
      body: `${name} · ${svc.name}${staffName ? ` con ${staffName}` : ''}`,
      url: `/panel?tab=agenda&fecha=${date}`,
      tag: `cita-${booked.code}`,
    }),
  );
  res.status(201).json({ code: booked.code });
});

app.get('/api/appointments/:code', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  const a = (await one(req.q, 'SELECT * FROM appointments WHERE code = $1', [String(req.params.code)])) ?? fail(404, 'No encontramos esta cita');
  const [b, review] = await Promise.all([
    one(req.q, 'SELECT * FROM businesses WHERE id = $1', [a.business_id]),
    one(req.q, 'SELECT stars, comment, reply, photos, created_at FROM reviews WHERE appointment_id = $1', [a.id]),
  ]);
  res.json({ appointment: appointmentView(a, b, review) });
});

// «Mis citas»: el teléfono envía los códigos que guardó y recibe esas citas (las que no existen se omiten).
app.post('/api/appointments/lookup', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  const codes = Array.isArray(req.body.codes) ? [...new Set(req.body.codes.filter((c) => typeof c === 'string' && c.length <= 40))].slice(0, 50) : [];
  if (!codes.length) return res.json({ appointments: [] });
  const rows = await req.q('SELECT * FROM appointments WHERE code = ANY($1::text[])', [codes]);
  const bizIds = [...new Set(rows.map((a) => a.business_id))];
  const [bizRows, reviews] = await Promise.all([
    bizIds.length ? req.q('SELECT * FROM businesses WHERE id = ANY($1::int[])', [bizIds]) : [],
    rows.length ? req.q('SELECT appointment_id, stars, comment, reply FROM reviews WHERE appointment_id = ANY($1::int[])', [rows.map((a) => a.id)]) : [],
  ]);
  const biz = new Map(bizRows.map((b) => [b.id, b]));
  const rev = new Map(reviews.map((r) => [r.appointment_id, r]));
  res.json({ appointments: rows.map((a) => appointmentView(a, biz.get(a.business_id), rev.get(a.id) ?? null)) });
});

app.post('/api/appointments/:code/review', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  const a = (await one(req.q, 'SELECT * FROM appointments WHERE code = $1', [String(req.params.code)])) ?? fail(404, 'No encontramos esta cita');
  const stars = Number(req.body.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, 'Elige de 1 a 5 estrellas');
  const comment = text(req.body.comment, { field: 'El comentario', max: 500 });

  const saved = await req.tx(async (q) => {
    const b = await lockBiz(q, a.business_id);
    if (!reviewOpen(a, b)) fail(409, 'Podrás dejar tu reseña después de tu cita');
    const [row] = await q(
      `INSERT INTO reviews (business_id, appointment_id, stars, comment, client_name, service_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (appointment_id) DO NOTHING RETURNING *`,
      [b.id, a.id, stars, comment, a.client_name, a.service_name, Date.now()],
    );
    if (!row) fail(409, 'Ya dejaste tu reseña de esta cita');
    const [biz] = await q('UPDATE businesses SET rating_sum = rating_sum + $2, rating_count = rating_count + 1 WHERE id = $1 RETURNING *', [b.id, stars]);
    return { row, biz };
  });

  const { row, biz } = saved;
  waitUntil(purgeCache(bizTag(biz.owner_id))); // que la página del negocio muestre la reseña ya
  waitUntil(
    notifyBusiness(req.q, biz.id, {
      title: `Nueva reseña: ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`,
      body: `${shortName(a.client_name)}${comment ? `: ${comment.slice(0, 120)}` : ` · ${a.service_name}`}`,
      url: `/negocio?s=${encodeURIComponent(biz.slug)}#resenas`,
      tag: `resena-${a.code}`,
    }),
  );
  res.status(201).json({ appointment: appointmentView(a, biz, row) });
});

app.post('/api/appointments/:code/cancel', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  const a = (await one(req.q, 'SELECT * FROM appointments WHERE code = $1', [String(req.params.code)])) ?? fail(404, 'No encontramos esta cita');
  const b = await one(req.q, 'SELECT * FROM businesses WHERE id = $1', [a.business_id]);
  // Las condiciones van en el propio UPDATE: si entretanto el negocio la marcó como atendida
  // o ya pasó la hora, no se toca y respondemos 409 en vez de un éxito falso.
  const now = nowParts(COUNTRIES[b.country].tz);
  // Este UPDATE espera al bloqueo de fila que toma el panel (FOR UPDATE), así no se cruzan.
  const [updated] = await req.q(
    `UPDATE appointments SET status = 'cancelada'
     WHERE id = $1 AND status = 'confirmada' AND (date > $2 OR (date = $2 AND start_min > $3))
     RETURNING *`,
    [a.id, now.date, now.minutes],
  );
  if (!updated) fail(409, 'Esta cita ya no se puede cancelar');
  // Aviso al celular del dueño: ese horario quedó libre. Misma etiqueta que el aviso de la reserva, así lo reemplaza.
  waitUntil(
    notifyBusiness(req.q, b.id, {
      title: `Cita cancelada · ${dayLabel(a.date, b.country)}, ${timeLabel(a.start_min, b.country)}`,
      body: `${a.client_name} canceló su ${a.service_name}${a.staff_name ? ` con ${a.staff_name}` : ''}. Ese horario quedó libre.`,
      url: `/panel?tab=agenda&fecha=${a.date}`,
      tag: `cita-${a.code}`,
    }),
  );
  res.json({ appointment: appointmentView(updated, b) });
});

// ---------- Ubicación del local, fotos de reseñas y visitas a la página ----------

// El dueño guarda dónde queda su local (desde su celular estando allí, o pegando un enlace de Google Maps).
// Código QR del cartel para el local: lleva al enlace corto con ?ref=qr (así las visitas cuentan como «Cartel QR»).
// Se manda como cuadritos (1 = negro) y el navegador lo dibuja; no hace falta ninguna librería en el celular.
app.get('/api/my/qr', requireBusiness, (req, res) => {
  const short = `${APP_URL}/n/${req.biz.slug}`;
  const url = `${short}?ref=qr`;
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  res.set('Cache-Control', 'private, no-store');
  res.json({ url, short: short.replace(/^https?:\/\//, ''), size: modules.size, bits: Array.from(modules.data, (v) => (v ? 1 : 0)).join('') });
});

app.put('/api/my/location', requireBusiness, async (req, res) => {
  let lat = null;
  let lng = null;
  if (req.body.lat != null || req.body.lng != null) {
    lat = Number(req.body.lat);
    lng = Number(req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) fail(400, 'Esa ubicación no es válida');
    lat = Math.round(lat * 1e5) / 1e5; // ~1 m: suficiente para el mapa
    lng = Math.round(lng * 1e5) / 1e5;
  }
  const [b] = await req.q('UPDATE businesses SET lat = $2, lng = $3 WHERE id = $1 RETURNING *', [req.biz.id, lat, lng]);
  res.json({ business: ownerBusiness(b) });
});

const MAX_REVIEW_PHOTOS = 3;
const REVIEW_PHOTO_WINDOW = 7 * 24 * 60 * 60 * 1000; // se pueden agregar fotos hasta 7 días después de opinar

// El cliente agrega una foto a su reseña (con el código de su cita, sin cuenta).
app.post(
  '/api/appointments/:code/review/photo',
  express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: '3mb' }),
  async (req, res) => {
    if (!storageEnabled) fail(503, 'Las fotos todavía no están activadas en este sitio.');
    await limit(req, 'reviewPhotos', clientIp(req), ...LIMITS.reviewPhotos, 'Subiste muchas fotos seguidas. Espera un rato.');
    const a = (await one(req.q, 'SELECT * FROM appointments WHERE code = $1', [String(req.params.code)])) ?? fail(404, 'No encontramos esta cita');
    const type = sniffImage(req.body);
    if (!type) fail(400, 'Ese archivo no es una imagen JPG, PNG o WebP.');
    const width = int(req.query.w, { field: 'El ancho de la foto', min: 1, max: 10000 });
    const height = int(req.query.h, { field: 'El alto de la foto', min: 1, max: 10000 });
    const r0 = (await one(req.q, 'SELECT * FROM reviews WHERE appointment_id = $1', [a.id])) ?? fail(409, 'Primero deja tus estrellas');
    if (Date.now() - r0.created_at > REVIEW_PHOTO_WINDOW) fail(409, 'Ya pasó el plazo para agregar fotos a esta reseña');
    if (reviewPhotos(r0).length >= MAX_REVIEW_PHOTOS) fail(400, `Puedes subir hasta ${MAX_REVIEW_PHOTOS} fotos`);

    const url = await saveImage(`b${a.business_id}/reviews`, req.body, type);
    let biz;
    try {
      biz = await req.tx(async (q) => {
        const [r] = await q('SELECT * FROM reviews WHERE id = $1 FOR UPDATE', [r0.id]);
        const list = reviewPhotos(r);
        if (list.length >= MAX_REVIEW_PHOTOS) fail(400, `Puedes subir hasta ${MAX_REVIEW_PHOTOS} fotos`);
        list.push({ url, w: width, h: height });
        await q('UPDATE reviews SET photos = $2 WHERE id = $1', [r.id, JSON.stringify(list)]);
        return one(q, 'SELECT * FROM businesses WHERE id = $1', [a.business_id]);
      });
    } catch (err) {
      await deleteImage(url);
      throw err;
    }
    waitUntil(purgeCache(bizTag(biz.owner_id)));
    const review = await one(req.q, 'SELECT * FROM reviews WHERE id = $1', [r0.id]);
    res.status(201).json({ appointment: appointmentView(a, biz, review) });
  },
);

// Visita a la página del negocio: la manda el navegador una vez cargada (la página en sí sale de la caché).
const VIEW_SOURCES = ['qr', 'instagram', 'whatsapp', 'google', 'facebook', 'tiktok', 'veni', 'directo', 'otro'];
app.post('/api/businesses/:slug/view', async (req, res) => {
  const b = await getBusinessBySlug(req.q, req.params.slug);
  try {
    await limit(req, 'views', clientIp(req), ...LIMITS.views);
  } catch {
    return res.json({ ok: true }); // pasado el límite no se cuenta, sin molestar a nadie
  }
  const source = VIEW_SOURCES.includes(req.body?.source) ? req.body.source : 'otro';
  const first = req.body?.first === true ? 1 : 0;
  const day = nowParts(COUNTRIES[b.country].tz).date;
  await req.q(
    `INSERT INTO page_views (business_id, day, source, views, visitors) VALUES ($1, $2, $3, 1, $4)
     ON CONFLICT (business_id, day, source) DO UPDATE SET views = page_views.views + 1, visitors = page_views.visitors + EXCLUDED.visitors`,
    [b.id, day, source, first],
  );
  res.json({ ok: true });
});

// ---------- Reseñas en el panel: ver, responder y ocultar comentarios ----------

app.get('/api/my/reviews', requireBusiness, async (req, res) => {
  const rows = await req.q('SELECT * FROM reviews WHERE business_id = $1 ORDER BY created_at DESC LIMIT 500', [req.biz.id]);
  const dist = [0, 0, 0, 0, 0];
  for (const r of rows) dist[r.stars - 1]++;
  res.json({
    summary: { count: req.biz.rating_count, avg: req.biz.rating_count ? Math.round((req.biz.rating_sum / req.biz.rating_count) * 10) / 10 : null, dist },
    reviews: rows.map((r) => ({
      id: r.id,
      stars: r.stars,
      comment: r.comment,
      clientName: r.client_name,
      serviceName: r.service_name,
      at: r.created_at,
      reply: r.reply,
      replyAt: r.reply_at,
      hidden: !!r.hidden,
      hiddenReason: r.hidden_reason,
      photos: reviewPhotos(r),
    })),
  });
});

app.put('/api/my/reviews/:id/reply', requireBusiness, needPro, async (req, res) => {
  const reply = text(req.body.reply, { field: 'La respuesta', max: 500 });
  const [r] = await req.q(
    'UPDATE reviews SET reply = $3, reply_at = $4 WHERE id = $1 AND business_id = $2 RETURNING id',
    [toId(req.params.id), req.biz.id, reply, reply ? Date.now() : null],
  );
  if (!r) fail(404, 'No encontramos esta reseña');
  res.json({ ok: true });
});

// Ocultar un comentario ofensivo o falso: el texto deja de verse, pero las estrellas siguen contando
// en el promedio (así nadie puede «limpiar» su calificación escondiendo las malas).
app.post('/api/my/reviews/:id/hide', requireBusiness, async (req, res) => {
  const hidden = req.body.hidden === true;
  const reason = hidden ? text(req.body.reason, { field: 'El motivo', max: 200 }) : '';
  const [r] = await req.q(
    'UPDATE reviews SET hidden = $3, hidden_reason = $4 WHERE id = $1 AND business_id = $2 RETURNING id',
    [toId(req.params.id), req.biz.id, hidden ? 1 : 0, reason],
  );
  if (!r) fail(404, 'No encontramos esta reseña');
  res.json({ ok: true });
});

// ---------- Seña por Pago Móvil (opcional, cada negocio decide) ----------

// Bancos de Venezuela para Pago Móvil (código: nombre).
const BANKS = {
  '0102': 'Banco de Venezuela', '0104': 'Venezolano de Crédito', '0105': 'Mercantil', '0108': 'Provincial (BBVA)',
  '0114': 'Bancaribe', '0115': 'Exterior', '0128': 'Banco Caroní', '0134': 'Banesco', '0137': 'Sofitasa',
  '0138': 'Banco Plaza', '0146': 'Bangente', '0151': 'BFC Banco Fondo Común', '0156': '100% Banco', '0157': 'DelSur',
  '0163': 'Banco del Tesoro', '0166': 'Banco Agrícola', '0168': 'Bancrecer', '0169': 'Mi Banco', '0171': 'Banco Activo',
  '0172': 'Bancamiga', '0174': 'Banplus', '0175': 'Bicentenario', '0177': 'Banfanb', '0191': 'BNC Nacional de Crédito',
};

function depositOf(b) {
  try {
    const d = JSON.parse(b.deposit || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}
const depositOn = (b) => COUNTRIES[b.country]?.bolivares && depositOf(b).on === true;
function depositPublic(b) {
  if (!depositOn(b)) return null;
  const d = depositOf(b);
  return { type: d.type, amount: d.amount };
}
/** Monto de la seña para un servicio de este precio (0 si el negocio no pide seña). */
function depositFor(b, price) {
  if (!depositOn(b) || !(price > 0)) return 0;
  const d = depositOf(b);
  const amount = d.type === 'pct' ? (price * d.amount) / 100 : d.amount;
  return Math.round(Math.min(amount, price) * 100) / 100;
}
function pagoMovilOf(b) {
  const d = depositOf(b);
  if (!d.bank) return null;
  return { bank: d.bank, bankName: BANKS[d.bank] ?? '', phone: d.phone, doc: d.doc, holder: d.holder || '' };
}
/** El plan del negocio como lo ve su dueño. */
function ownerPlan(b) {
  const st = planState(b);
  const lim = limitsOf(b);
  return {
    key: st.plan.key,
    name: st.plan.name,
    trial: st.trial,
    forever: st.forever,
    until: st.until,
    daysLeft: st.daysLeft,
    grace: st.grace,
    expired: st.expired,
    limits: { pro: lim.pro, elite: lim.elite, staff: lim.staff, photos: lim.photos, videos: lim.videos, bookings: lim.bookings },
  };
}

/** Lo que ve el dueño en su panel: lo público más su configuración de la seña. */
function ownerBusiness(b) {
  const d = depositOf(b);
  return { ...publicBusiness(b), plan: ownerPlan(b), depositConfig: { on: d.on === true, type: d.type || 'fijo', amount: d.amount ?? '', bank: d.bank || '', phone: d.phone || '', doc: d.doc || '', holder: d.holder || '' }, banks: BANKS };
}

app.put('/api/my/deposit', requireBusiness, async (req, res) => {
  if (!COUNTRIES[req.biz.country].bolivares) fail(400, 'La seña por Pago Móvil es para negocios en Venezuela');
  const on = req.body.on === true;
  if (on && !req.limits.pro) fail(403, PRO_ONLY);
  const type = req.body.type === 'pct' ? 'pct' : 'fijo';
  const amount = Number(String(req.body.amount ?? '').replace(',', '.'));
  const d = { on, type, amount: Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0 };
  d.bank = String(req.body.bank ?? '');
  d.phone = String(req.body.phone ?? '').replace(/\D/g, '');
  d.doc = String(req.body.doc ?? '').toUpperCase().replace(/[^VEJGP0-9]/g, '');
  d.holder = text(req.body.holder, { field: 'El titular', max: 80 });
  if (on) {
    if (type === 'pct' && !(d.amount >= 5 && d.amount <= 100)) fail(400, 'El porcentaje de la seña va de 5 a 100');
    if (type === 'fijo' && !(d.amount >= 0.5 && d.amount <= 10000)) fail(400, 'Escribe el monto de la seña, por ejemplo 2');
    if (!Object.hasOwn(BANKS, d.bank)) fail(400, 'Elige el banco de tu Pago Móvil');
    if (d.phone.startsWith('58')) d.phone = `0${d.phone.slice(2)}`;
    if (!/^04\d{9}$/.test(d.phone)) fail(400, 'Escribe el celular de Pago Móvil, por ejemplo 0414-1234567');
    if (!/^[VEJGP]\d{6,9}$/.test(d.doc)) fail(400, 'Escribe la cédula o RIF, por ejemplo V-12345678');
  }
  const row = await one(req.q, 'UPDATE businesses SET deposit = $1 WHERE id = $2 RETURNING *', [JSON.stringify(d), req.biz.id]);
  res.json({ business: ownerBusiness(row) });
});

// El cliente avisa que ya pagó la seña (con la referencia del Pago Móvil).
app.post('/api/appointments/:code/deposit', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  const ref = String(req.body.ref ?? '').replace(/\D/g, '');
  if (ref.length < 4 || ref.length > 20) fail(400, 'Escribe la referencia del pago (los números que te dio el banco)');
  const [a] = await req.q(
    `UPDATE appointments SET deposit_status = 'reportado', deposit_ref = $2
     WHERE code = $1 AND status = 'confirmada' AND deposit_status IN ('pendiente', 'reportado') RETURNING *`,
    [String(req.params.code), ref],
  );
  if (!a) fail(409, 'Esta cita ya no espera una seña');
  const b = await one(req.q, 'SELECT * FROM businesses WHERE id = $1', [a.business_id]);
  waitUntil(
    notifyBusiness(req.q, b.id, {
      title: `Seña reportada · ${a.client_name}`,
      body: `Ref. ${ref} · ${dayLabel(a.date, b.country)}, ${timeLabel(a.start_min, b.country)}. Revisa tu banco y confírmala.`,
      url: `/panel?tab=agenda&fecha=${a.date}`,
      tag: `sena-${a.code}`,
    }),
  );
  res.json({ appointment: appointmentView(a, b) });
});

// El dueño confirma (o deja pendiente) la seña de una cita.
app.post('/api/my/appointments/:id/deposit', requireBusiness, async (req, res) => {
  const status = req.body.status === 'pagado' ? 'pagado' : 'pendiente';
  const [a] = await req.q(
    `UPDATE appointments SET deposit_status = $3 WHERE id = $1 AND business_id = $2 AND deposit_status <> '' RETURNING id`,
    [toId(req.params.id), req.biz.id, status],
  );
  if (!a) fail(404, 'No encontramos esta cita');
  res.json({ ok: true });
});

// ---------- Recordatorios automáticos al cliente (aviso en su teléfono) ----------

function minutesUntil(a, country) {
  const now = nowParts(COUNTRIES[country].tz);
  return daysBetween(now.date, a.date) * 1440 + a.start_min - now.minutes;
}

app.post('/api/appointments/:code/remind', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  let sub;
  if (req.body.fcmToken !== undefined) {
    if (!nativePushEnabled) fail(503, 'Los avisos de la app todavía no están activados');
    const token = cleanFcmToken(req.body.fcmToken) ?? fail(400, 'Token de avisos no válido');
    sub = { endpoint: FCM_PREFIX + token, p256dh: '', auth: '' };
  } else {
    if (!pushEnabled) fail(503, 'Los avisos todavía no están activados en este sitio');
    sub = cleanSubscription(req.body.subscription) ?? fail(400, 'Este navegador no permite avisos');
  }
  const a = (await one(req.q, 'SELECT a.*, b.country FROM appointments a JOIN businesses b ON b.id = a.business_id WHERE a.code = $1', [String(req.params.code)])) ?? fail(404, 'No encontramos esta cita');
  if (a.status !== 'confirmada' || minutesUntil(a, a.country) <= 0) fail(409, 'Esta cita ya pasó o fue cancelada');
  await req.q(
    `INSERT INTO client_push (appointment_id, endpoint, p256dh, auth, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (appointment_id, endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [a.id, sub.endpoint, sub.p256dh, sub.auth, Date.now()],
  );
  // Si falta menos de un día, el aviso «de mañana» ya no tiene sentido: queda solo el de una hora antes.
  if (minutesUntil(a, a.country) <= 1440) await req.q('UPDATE appointments SET reminded = reminded | 1 WHERE id = $1', [a.id]);
  res.json({ ok: true });
});

app.delete('/api/appointments/:code/remind', async (req, res) => {
  await limit(req, 'lookup', clientIp(req), ...LIMITS.lookup);
  await req.q(
    'DELETE FROM client_push WHERE endpoint = $2 AND appointment_id = (SELECT id FROM appointments WHERE code = $1)',
    [String(req.params.code), String(req.body.endpoint ?? '')],
  );
  res.json({ ok: true });
});

/**
 * Envía los recordatorios que tocan: uno el día antes (hasta 24 h antes) y otro ~1 hora antes.
 * Se puede llamar muchas veces: cada aviso se «reclama» en la base de datos antes de enviarlo.
 */
async function runReminders(q) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await q(
    `SELECT a.*, b.country, b.name AS biz_name, b.address AS biz_address FROM appointments a
     JOIN businesses b ON b.id = a.business_id
     WHERE a.status = 'confirmada' AND a.reminded < 3 AND a.date BETWEEN $1 AND $2
       AND EXISTS (SELECT 1 FROM client_push c WHERE c.appointment_id = a.id)`,
    [addDays(today, -1), addDays(today, 2)],
  );
  let sent = 0;
  for (const a of rows) {
    const mins = minutesUntil(a, a.country);
    let bit = 0;
    if (mins <= 0) bit = 3;
    else if (mins <= 75 && !(a.reminded & 2)) bit = 3;
    else if (mins <= 1440 && !(a.reminded & 1)) bit = 1;
    if (!bit) continue;
    const [claimed] = await q('UPDATE appointments SET reminded = reminded | $2 WHERE id = $1 AND (reminded & $2) <> $2 RETURNING id', [a.id, bit]);
    if (!claimed || mins <= 0) continue;
    const now = nowParts(COUNTRIES[a.country].tz);
    const when = a.date === now.date ? 'Hoy' : a.date === addDays(now.date, 1) ? 'Mañana' : dayLabel(a.date, a.country);
    const soon = bit === 3 ? ` (en ${mins <= 60 ? `${Math.max(5, Math.round(mins / 5) * 5)} min` : 'una hora'})` : '';
    const r = await notifyClient(q, a.id, {
      title: `Recordatorio · ${a.biz_name}`,
      body: `${when} a las ${timeLabel(a.start_min, a.country)}${soon} · ${a.service_name}${a.staff_name ? ` con ${a.staff_name}` : ''}`,
      url: `/reserva?c=${encodeURIComponent(a.code)}`,
      tag: `rec-${a.code}`,
    });
    sent += r.sent;
  }

  // «¿Cómo te fue?»: entre 1 y 24 horas después de terminar la cita (bit 4 de «reminded»).
  const done = await q(
    `SELECT a.*, b.country, b.name AS biz_name FROM appointments a
     JOIN businesses b ON b.id = a.business_id
     WHERE a.status IN ('confirmada', 'completada') AND (a.reminded & 4) = 0 AND a.date BETWEEN $1 AND $2
       AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.appointment_id = a.id)
       AND EXISTS (SELECT 1 FROM client_push c WHERE c.appointment_id = a.id)`,
    [addDays(today, -2), addDays(today, 1)],
  );
  for (const a of done) {
    const since = -minutesUntil({ date: a.date, start_min: a.end_min }, a.country); // minutos desde que terminó
    if (since < 60) continue;
    const [claimed] = await q('UPDATE appointments SET reminded = reminded | 4 WHERE id = $1 AND (reminded & 4) = 0 RETURNING id', [a.id]);
    if (!claimed || since > 24 * 60) continue; // muy tarde: se marca y no se envía
    const r = await notifyClient(q, a.id, {
      title: `¿Cómo te fue en ${a.biz_name}?`,
      body: `Deja tus estrellas por tu ${a.service_name}. Te toma 10 segundos.`,
      url: `/reserva?c=${encodeURIComponent(a.code)}#resena`,
      tag: `resena-${a.code}`,
    });
    sent += r.sent;
  }
  return { checked: rows.length + done.length, sent };
}

let remindersAt = 0;
function kickReminders(q) {
  if (Date.now() - remindersAt < 5 * MIN) return;
  remindersAt = Date.now();
  waitUntil(runReminders(q).catch((err) => console.error('Recordatorios:', err)));
}

// Para un reloj externo (cada 15 minutos) y el cron diario de Vercel. Es seguro llamarlo de más.
app.all('/api/cron/recordatorios', async (req, res) => {
  remindersAt = Date.now();
  const r = await runReminders(req.q);
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

// ---------- Cuentas ----------

app.post('/api/auth/register', async (req, res) => {
  const name = text(req.body.name, { field: 'Tu nombre', min: 2, max: 80 });
  const email = text(req.body.email, { field: 'El correo', min: 5, max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'El correo no es válido');
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  checkPasswordStrength(password, email);
  if (req.body.terms !== true) fail(400, 'Para crear tu cuenta, acepta los términos y la política de privacidad');
  await limit(req, 'register', clientIp(req), ...LIMITS.register);

  const rows = await req.q(
    'INSERT INTO users (name, email, pass, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id',
    [name, email, await hashPassword(password), Date.now()],
  );
  if (!rows.length) fail(409, 'Ya existe una cuenta con ese correo');
  await startSession(req, res, rows[0].id);
  res.status(201).json({ ok: true });
});

app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body.email ?? '').trim().toLowerCase().slice(0, 120);
  const password = String(req.body.password ?? '').slice(0, 200);
  const ip = clientIp(req);
  await limit(req, 'login-ip', ip, ...LIMITS.loginIp);

  const [maxPair, winPair] = LIMITS.loginFailEmailIp;
  const [maxEmail, winEmail] = LIMITS.loginFailEmail;
  const lockedMsg = 'Demasiados intentos fallidos con esta cuenta. Espera 15 minutos y vuelve a intentarlo.';
  // El intento se cuenta ANTES de revisar la contraseña: así 50 intentos a la vez no pasan todos el límite.
  // Si la contraseña es correcta se descuenta, de modo que solo cuentan los fallos.
  const pairHits = await bump(req.q, 'login-fail', `${email}|${ip}`, winPair);
  const emailHits = await bump(req.q, 'login-fail-all', email, winEmail);
  if (pairHits > maxPair || emailHits > maxEmail) fail(429, lockedMsg);

  const u = await one(req.q, 'SELECT id, pass FROM users WHERE email = $1', [email]);
  // Siempre calculamos un hash (aunque el correo no exista) para tardar lo mismo en ambos casos.
  const ok = await verifyPassword(password, u?.pass ?? DUMMY_HASH);
  if (!u || !ok) fail(401, 'Correo o contraseña incorrectos');
  await unbump(req.q, 'login-fail', `${email}|${ip}`, winPair);
  await unbump(req.q, 'login-fail-all', email, winEmail);
  await startSession(req, res, u.id, u.pass);
  res.json({ ok: true });
});

/** Reglas mínimas: 8 caracteres y que no sea una contraseña obvia. */
function checkPasswordStrength(password, email) {
  if (password.length < 8 || password.length > 200) fail(400, 'La contraseña debe tener al menos 8 caracteres');
  const lower = password.toLowerCase();
  const obvious = ['12345678', '123456789', '1234567890', 'password', 'contraseña', 'contrasena', 'qwertyui', '11111111', '00000000', 'turnito', 'veni1234'];
  if (obvious.some((o) => lower.includes(o)) || lower === email.split('@')[0] || /^(.)\1+$/.test(password)) {
    fail(400, 'Esa contraseña es muy fácil de adivinar. Usa otra, por ejemplo una frase corta.');
  }
}

// ---------- Recuperar la contraseña ----------

const RESET_INVALID = 'Este enlace no es válido o ya caducó. Pide uno nuevo desde "¿Olvidaste tu contraseña?".';

// Paso 1: pedir el enlace. La respuesta es la misma exista o no la cuenta (no revela quién está registrado).
app.post('/api/auth/forgot', async (req, res) => {
  const email = String(req.body.email ?? '').trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Escribe un correo válido');
  if (isProduction && !emailEnabled) {
    fail(503, 'La recuperación por correo todavía no está activa. Escríbenos por WhatsApp y te ayudamos a entrar.');
  }
  await limit(req, 'forgot-ip', clientIp(req), ...LIMITS.forgotIp);
  await limit(req, 'forgot-email', email, ...LIMITS.forgotEmail, 'Ya te enviamos varios enlaces. Revisa tu correo (también la carpeta de spam) o espera una hora.');

  const u = await one(req.q, 'SELECT id, name, email FROM users WHERE email = $1', [email]);
  let devLink;
  if (u) {
    const token = crypto.randomBytes(32).toString('base64url');
    await req.tx(async (q) => {
      // Un enlace nuevo anula los anteriores que no se usaron.
      await q('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [u.id]);
      await q('INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)', [
        hashToken(token), u.id, Date.now() + RESET_MINUTES * MIN, Date.now(),
      ]);
    });
    const link = `${APP_URL}/restablecer#t=${token}`; // en el "#": no viaja al servidor ni queda en logs
    const sending = sendEmail({ to: u.email, ...resetEmail({ name: u.name, link, minutes: RESET_MINUTES }) });
    if (process.env.VERCEL) {
      // Respondemos ya y el correo termina de enviarse en segundo plano:
      // así la respuesta no tarda más cuando la cuenta existe.
      waitUntil(sending);
    } else {
      await sending;
    }
    // Solo en desarrollo y sin servicio de correo: devolvemos el enlace para poder probar.
    if (!isProduction && !emailEnabled) devLink = link;
  }
  res.json({ ok: true, ...(devLink ? { devLink } : {}) });
});

/** Busca un enlace de recuperación vigente (dentro de una transacción, bloqueándolo). */
const findReset = (q, token) =>
  one(
    q,
    `SELECT pr.user_id, u.email FROM password_resets pr JOIN users u ON u.id = pr.user_id
     WHERE pr.token_hash = $1 AND pr.used_at IS NULL AND pr.expires_at > $2
     FOR UPDATE OF pr`,
    [hashToken(token), Date.now()],
  );

const readToken = (body) => {
  const t = typeof body.token === 'string' ? body.token : '';
  return /^[A-Za-z0-9_-]{20,100}$/.test(t) ? t : fail(400, RESET_INVALID);
};

// Comprobar el enlace antes de mostrar el formulario (POST: el token no va en la URL).
app.post('/api/auth/reset/check', async (req, res) => {
  await limit(req, 'reset-ip', clientIp(req), ...LIMITS.resetIp);
  const r = await findReset(req.q, readToken(req.body));
  res.json({ valid: Boolean(r) });
});

// Paso 2: elegir la contraseña nueva. Cierra todas las sesiones y deja al usuario dentro.
app.post('/api/auth/reset', async (req, res) => {
  await limit(req, 'reset-ip', clientIp(req), ...LIMITS.resetIp);
  const token = readToken(req.body);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  await req.tx(async (q) => {
    const r = (await findReset(q, token)) ?? fail(400, RESET_INVALID);
    checkPasswordStrength(password, r.email);
    const newHash = await hashPassword(password);
    await q('SELECT id FROM users WHERE id = $1 FOR UPDATE', [r.user_id]);
    await q('UPDATE users SET pass = $1 WHERE id = $2', [newHash, r.user_id]);
    await q('UPDATE password_resets SET used_at = $1 WHERE token_hash = $2', [Date.now(), hashToken(token)]);
    await q('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [r.user_id]);
    await q('DELETE FROM sessions WHERE user_id = $1', [r.user_id]);
    await startSession(req, res, r.user_id, newHash, q);
  });
  res.json({ ok: true });
});

// Cambiar la contraseña desde el panel. Cierra las demás sesiones (otros dispositivos).
app.put('/api/auth/password', requireUser, async (req, res) => {
  await limit(req, 'password', req.user.id, ...LIMITS.password);
  const current = String(req.body.current ?? '');
  const next = typeof req.body.next === 'string' ? req.body.next : '';
  checkPasswordStrength(next, req.user.email);
  const newHash = await hashPassword(next);
  await req.tx(async (q) => {
    // Bloquea al usuario: dos cambios simultáneos se hacen uno detrás de otro y el segundo
    // ya tiene que conocer la contraseña nueva.
    const u = await one(q, 'SELECT pass FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
    if (!(await verifyPassword(current, u.pass))) fail(400, 'La contraseña actual no es correcta');
    await q('UPDATE users SET pass = $1 WHERE id = $2', [newHash, req.user.id]);
    // Cierra TODAS las sesiones (también copias robadas de esta) y abre una nueva para este dispositivo.
    await q('DELETE FROM sessions WHERE user_id = $1', [req.user.id]);
    await startSession(req, res, req.user.id, newHash, q);
  });
  res.json({ ok: true });
});

app.post('/api/auth/logout', async (req, res) => {
  const token = readCookie(req, 'sid');
  if (token) await req.q('DELETE FROM sessions WHERE token = $1', [hashToken(token)]);
  res.clearCookie('sid', { path: '/' });
  res.json({ ok: true });
});

app.get('/api/me', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.json({ user: null, business: null });
  const b = await one(req.q, 'SELECT * FROM businesses WHERE owner_id = $1', [user.id]);
  res.json({ user, business: b ? ownerBusiness(b) : null });
});

// ---------- Panel del negocio ----------

function businessInput(body) {
  const country = String(body.country ?? '');
  if (!Object.hasOwn(COUNTRIES, country)) fail(400, 'Elige un país');
  const category = String(body.category ?? '');
  if (!Object.hasOwn(CATEGORIES, category)) fail(400, 'Elige una categoría');
  const options = paymentOptions(country);
  const methods = Array.isArray(body.paymentMethods) ? body.paymentMethods : [];
  if (methods.some((k) => typeof k !== 'string' || !Object.hasOwn(options, k))) fail(400, 'Forma de pago no válida');
  return {
    name: text(body.name, { field: 'El nombre del negocio', min: 2, max: 80 }),
    category,
    country,
    city: text(body.city, { field: 'La ciudad', min: 2, max: 60 }),
    address: text(body.address, { field: 'La dirección', max: 160 }),
    whatsapp: normPhone(body.whatsapp, country),
    description: text(body.description, { field: 'La descripción', max: 600 }),
    capacity: int(body.capacity, { field: 'La capacidad', min: 1, max: 20 }),
    // En el orden de la lista oficial y sin repetidos.
    paymentMethods: Object.keys(options).filter((k) => methods.includes(k)),
    paymentNotes: text(body.paymentNotes, { field: 'Las indicaciones de pago', max: 300 }),
    style: body.style == null ? null : isStyle(body.style) ? styleOf(String(body.style)) : fail(400, 'Estilo no válido'),
  };
}

app.post('/api/my/business', requireUser, async (req, res) => {
  const d = businessInput(req.body);
  const created = await req.tx(async (q) => {
    // Bloquea al usuario para que dos envíos seguidos no creen dos negocios.
    await q('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
    const existing = await one(q, 'SELECT id FROM businesses WHERE owner_id = $1', [req.user.id]);
    if (existing) {
      await lockBiz(q, existing.id); // la capacidad no cambia en mitad de una reserva
      // El slug no cambia al renombrar: los enlaces ya compartidos siguen funcionando.
      await q(
        `UPDATE businesses SET name = $1, category = $2, country = $3, city = $4, address = $5, whatsapp = $6, description = $7,
                               capacity = $8, payment_methods = $9, payment_notes = $10, style = COALESCE($11, style)
         WHERE id = $12`,
        [d.name, d.category, d.country, d.city, d.address, d.whatsapp, d.description, d.capacity, d.paymentMethods.join(','), d.paymentNotes, d.style, existing.id],
      );
      await refreshSearch(q, existing.id);
      return false;
    }
    await createBusiness(q, req.user.id, d);
    return true;
  });
  const b = await one(req.q, 'SELECT * FROM businesses WHERE owner_id = $1', [req.user.id]);
  res.status(created ? 201 : 200).json({ business: ownerBusiness(b) });
});

// ---------- Fotos ----------

const MAX_GALLERY = 30;
const IMAGE_KINDS = ['avatar', 'banner', 'gallery'];

/** ¿Cabe otra foto (o video) en la galería con el plan del negocio? */
async function checkGalleryRoom(q, biz, kind) {
  const lim = limitsOf(biz);
  const max = kind === 'video' ? lim.videos : lim.photos;
  const { n } = await one(q, 'SELECT COUNT(*)::int AS n FROM gallery WHERE business_id = $1 AND kind = $2', [biz.id, kind]);
  if (n < max) return;
  if (kind === 'video') {
    fail(403, max === 0 ? 'Los videos vienen con el plan Pro. Puedes cambiarte desde la pestaña Mi plan.' : `Tu plan permite hasta ${max} videos. Borra alguno para subir otro.`);
  }
  fail(lim.photos < PLANS.elite.photos ? 403 : 400, `Tu plan permite hasta ${max} fotos en la galería. Borra alguna para subir otra${lim.elite ? '' : ' o pásate a un plan mayor'}.`);
}

// Sube una foto: ?kind=avatar|banner|gallery&w=ancho&h=alto, con la imagen como cuerpo de la petición.
// El navegador ya la manda comprimida (WebP); aquí comprobamos que de verdad es una imagen.
app.post(
  '/api/my/images',
  requireBusiness,
  express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: '3mb' }),
  async (req, res) => {
    if (!storageEnabled) fail(503, 'Las fotos todavía no están activadas en este sitio.');
    const kind = String(req.query.kind ?? '');
    if (!IMAGE_KINDS.includes(kind)) fail(400, 'Tipo de foto no válido');
    const type = sniffImage(req.body);
    if (!type) fail(400, 'Ese archivo no es una imagen JPG, PNG o WebP.');
    const width = int(req.query.w, { field: 'El ancho de la foto', min: 1, max: 10000 });
    const height = int(req.query.h, { field: 'El alto de la foto', min: 1, max: 10000 });
    await limit(req, 'upload', req.biz.id, ...LIMITS.uploads, 'Has subido muchas fotos seguidas. Espera un rato y sigue.');
    if (kind === 'gallery') await checkGalleryRoom(req.q, req.biz, 'photo');

    const url = await saveImage(`b${req.biz.id}/${kind}`, req.body, type);
    let old = null;
    let photo = null;
    try {
      await req.tx(async (q) => {
        const biz = await lockBiz(q, req.biz.id);
        if (kind === 'gallery') {
          // Se vuelve a contar con el negocio bloqueado: dos subidas a la vez no pasan del máximo.
          await checkGalleryRoom(q, biz, 'photo');
          const { last } = await one(q, 'SELECT COALESCE(MAX(position), 0) AS last FROM gallery WHERE business_id = $1', [biz.id]);
          photo = await one(
            q,
            'INSERT INTO gallery (business_id, url, width, height, position, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [biz.id, url, width, height, last + 1, Date.now()],
          );
        } else {
          const column = kind === 'avatar' ? 'avatar_url' : 'banner_url';
          old = biz[column];
          await q(`UPDATE businesses SET ${column} = $1 WHERE id = $2`, [url, biz.id]);
        }
      });
    } catch (err) {
      await deleteImage(url); // no dejamos archivos huérfanos si la base de datos falló
      throw err;
    }
    await deleteImage(old);
    const b = await one(req.q, 'SELECT * FROM businesses WHERE id = $1', [req.biz.id]);
    res.status(201).json({ business: ownerBusiness(b), photo: photo && publicPhoto(photo) });
  },
);

app.delete('/api/my/images/:kind', requireBusiness, async (req, res) => {
  const column = { avatar: 'avatar_url', banner: 'banner_url' }[req.params.kind] ?? fail(400, 'Tipo de foto no válido');
  const old = await req.tx(async (q) => {
    const biz = await lockBiz(q, req.biz.id);
    await q(`UPDATE businesses SET ${column} = NULL WHERE id = $1`, [biz.id]);
    return biz[column];
  });
  await deleteImage(old);
  const b = await one(req.q, 'SELECT * FROM businesses WHERE id = $1', [req.biz.id]);
  res.json({ business: ownerBusiness(b) });
});

app.get('/api/my/gallery', requireBusiness, async (req, res) => {
  const rows = await req.q('SELECT * FROM gallery WHERE business_id = $1 ORDER BY position, id', [req.biz.id]);
  res.json({ gallery: rows.map(publicPhoto) });
});

app.patch('/api/my/gallery/:id', requireBusiness, async (req, res) => {
  const caption = text(req.body.caption, { field: 'La descripción', max: 140 });
  const row = await one(req.q, 'UPDATE gallery SET caption = $1 WHERE id = $2 AND business_id = $3 RETURNING *', [
    caption, toId(req.params.id), req.biz.id,
  ]);
  if (!row) fail(404, 'Foto no encontrada');
  res.json({ photo: publicPhoto(row) });
});

// Nuevo orden de la galería: la lista completa de ids en el orden deseado.
app.put('/api/my/gallery/order', requireBusiness, async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(toId) : fail(400, 'Orden no válido');
  await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const current = (await q('SELECT id FROM gallery WHERE business_id = $1', [req.biz.id])).map((r) => r.id);
    const same = ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
    if (!same) fail(409, 'La galería cambió mientras tanto. Recarga e inténtalo de nuevo.');
    for (const [i, id] of ids.entries()) await q('UPDATE gallery SET position = $1 WHERE id = $2', [i + 1, id]);
  });
  res.json({ ok: true });
});

app.delete('/api/my/gallery/:id', requireBusiness, async (req, res) => {
  const row = await one(req.q, 'DELETE FROM gallery WHERE id = $1 AND business_id = $2 RETURNING url', [toId(req.params.id), req.biz.id]);
  if (!row) fail(404, 'Foto no encontrada');
  await deleteImage(row.url); // también borra videos: deleteImage borra cualquier archivo guardado
  res.json({ ok: true });
});

// Tasa para mostrar el equivalente en Bs.: la que escribe el dueño (manual) o la oficial del BCV (dólar o euro),
// que se actualiza sola. Con la manual vacía no se muestran Bs.
app.put('/api/my/rate', requireBusiness, async (req, res) => {
  if (!COUNTRIES[req.biz.country].bolivares) fail(400, 'La tasa solo aplica a negocios en Venezuela');
  const mode = req.body.mode === undefined ? 'manual' : String(req.body.mode); // panel viejo: solo envía la tasa
  if (!Object.hasOwn(RATE_MODES, mode)) fail(400, 'Elige una tasa válida');
  if (mode !== 'manual' && !liveRates) fail(503, 'No pudimos consultar la tasa del BCV ahora mismo. Intenta en unos minutos o escribe tu tasa.');
  let row;
  if (mode === 'manual' && req.body.rate !== undefined) {
    const raw = req.body.rate;
    const rate = raw === null || raw === '' ? null : Number(raw);
    if (rate !== null && (!Number.isFinite(rate) || rate <= 0 || rate > 1e9)) fail(400, 'Escribe la tasa como un número, por ejemplo 98,50');
    row = await one(
      req.q,
      "UPDATE businesses SET rate_mode = 'manual', usd_rate = $1, usd_rate_at = $2 WHERE id = $3 RETURNING *",
      [rate === null ? null : Math.round(rate * 10000) / 10000, rate === null ? null : Date.now(), req.biz.id],
    );
  } else {
    row = await one(req.q, 'UPDATE businesses SET rate_mode = $1 WHERE id = $2 RETURNING *', [mode, req.biz.id]);
  }
  res.json({ business: ownerBusiness(row) });
});

app.get('/api/my/services', requireBusiness, async (req, res) => {
  const rows = await req.q('SELECT * FROM services WHERE business_id = $1 AND deleted = 0 ORDER BY id', [req.biz.id]);
  res.json({ services: rows.map(publicService) });
});

function serviceInput(body) {
  const duration = int(body.duration, { field: 'La duración', min: 5, max: 480 });
  const price = body.price;
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > 1e9) fail(400, 'El precio no es válido');
  return {
    name: text(body.name, { field: 'El nombre del servicio', min: 2, max: 80 }),
    duration,
    price: Math.round(price * 100) / 100,
    active: body.active === false ? 0 : 1,
    // Sin el campo (panel viejo en caché) se conserva la descripción que ya tenía.
    description: body.description === undefined ? null : text(body.description, { field: 'La descripción del servicio', max: 300 }),
  };
}

// Los cambios de servicios bloquean el negocio y recalculan la búsqueda en la misma transacción.
app.post('/api/my/services', requireBusiness, async (req, res) => {
  const s = serviceInput(req.body);
  const row = await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const r = await one(
      q,
      'INSERT INTO services (business_id, name, duration_min, price, active, description) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [req.biz.id, s.name, s.duration, s.price, s.active, s.description ?? ''],
    );
    await refreshSearch(q, req.biz.id);
    return r;
  });
  res.status(201).json({ service: publicService(row) });
});

app.put('/api/my/services/:id', requireBusiness, async (req, res) => {
  const s = serviceInput(req.body);
  const row = await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const r = await one(
      q,
      `UPDATE services SET name = $1, duration_min = $2, price = $3, active = $4, description = COALESCE($7, description)
       WHERE id = $5 AND business_id = $6 AND deleted = 0 RETURNING *`,
      [s.name, s.duration, s.price, s.active, toId(req.params.id), req.biz.id, s.description],
    );
    if (!r) fail(404, 'Servicio no encontrado');
    await refreshSearch(q, req.biz.id);
    return r;
  });
  res.json({ service: publicService(row) });
});

app.delete('/api/my/services/:id', requireBusiness, async (req, res) => {
  await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    // Borrado lógico: las citas pasadas siguen mostrando el servicio.
    const rows = await q('UPDATE services SET deleted = 1, active = 0 WHERE id = $1 AND business_id = $2 AND deleted = 0 RETURNING id', [
      toId(req.params.id), req.biz.id,
    ]);
    if (!rows.length) fail(404, 'Servicio no encontrado');
    await refreshSearch(q, req.biz.id);
  });
  res.json({ ok: true });
});

app.get('/api/my/hours', requireBusiness, async (req, res) => {
  res.json({ hours: await req.q('SELECT weekday, open, close FROM hours WHERE business_id = $1 ORDER BY weekday', [req.biz.id]) });
});

app.put('/api/my/hours', requireBusiness, async (req, res) => {
  const days = Array.isArray(req.body.days) ? req.body.days : fail(400, 'Horario no válido');
  const seen = new Set();
  const clean = days.map((d) => {
    if (!d || typeof d !== 'object') fail(400, 'Horario no válido');
    const wd = int(d.weekday, { field: 'El día', min: 0, max: 6 });
    if (seen.has(wd)) fail(400, 'Hay un día repetido');
    seen.add(wd);
    if (!isHHMM(d.open) || !isHHMM(d.close) || toMin(d.open) >= toMin(d.close)) {
      fail(400, 'Revisa las horas: la apertura debe ser antes del cierre');
    }
    return [wd, d.open, d.close];
  });
  await req.tx(async (q) => {
    await lockBiz(q, req.biz.id); // dos guardados a la vez se aplican uno tras otro
    await q('DELETE FROM hours WHERE business_id = $1', [req.biz.id]);
    for (const [wd, open, close] of clean) {
      await q('INSERT INTO hours (business_id, weekday, open, close) VALUES ($1, $2, $3, $4)', [req.biz.id, wd, open, close]);
    }
  });
  res.json({ ok: true });
});

// Resumen de varios días para la tira semanal de la agenda: citas, ingreso y si el negocio abre.
// ---------- Clientes y resumen del mes ----------

// Una cita «cuenta como visita» si se atendió, o si sigue confirmada pero ya pasó (el dueño no la marcó).
const VISIT_SQL = `(status = 'completada' OR (status = 'confirmada' AND (date < $2 OR (date = $2 AND end_min <= $3))))`;

// Clave de cliente, el celular, o «n:» + el nombre en minúsculas si no hay celular.
const CLIENT_KEY_SQL = "CASE WHEN client_phone <> '' THEN client_phone ELSE 'n:' || LOWER(TRIM(client_name)) END";
const clientKey = (v) => {
  const k = String(v ?? '').trim();
  if (!k || k.length > 200) fail(400, 'Cliente no válido');
  return k;
};

// Clientes del negocio, agrupados por celular (o por nombre si la cita no tiene celular).
app.get('/api/my/clients', requireBusiness, async (req, res) => {
  const now = nowParts(COUNTRIES[req.biz.country].tz);
  const rows = await req.q(
    `SELECT
       ${CLIENT_KEY_SQL} AS k,
       (ARRAY_AGG(client_name ORDER BY date DESC, start_min DESC))[1] AS name,
       MAX(client_phone) AS phone,
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE ${VISIT_SQL})::int AS visits,
       COALESCE(SUM(price) FILTER (WHERE ${VISIT_SQL}), 0) AS spent,
       COUNT(*) FILTER (WHERE status = 'no_asistio')::int AS no_shows,
       COUNT(*) FILTER (WHERE status = 'cancelada')::int AS cancels,
       MAX(date) FILTER (WHERE ${VISIT_SQL}) AS last_visit,
       MIN(date) FILTER (WHERE status = 'confirmada' AND NOT ${VISIT_SQL}) AS next_date,
       MIN(date) AS first_date,
       (ARRAY_AGG(service_name ORDER BY date DESC, start_min DESC) FILTER (WHERE ${VISIT_SQL}))[1] AS last_service
     FROM appointments WHERE business_id = $1
     GROUP BY 1
     ORDER BY MAX(date) DESC
     LIMIT 2000`,
    [req.biz.id, now.date, now.minutes],
  );
  res.json({
    today: now.date,
    clients: rows.map((r) => ({
      key: r.k,
      name: r.name,
      phone: r.phone || '',
      total: r.total,
      visits: r.visits,
      spent: Number(r.spent),
      noShows: r.no_shows,
      cancels: r.cancels,
      lastVisit: r.last_visit,
      nextDate: r.next_date,
      firstDate: r.first_date,
      lastService: r.last_service || '',
    })),
  });
});

// Perfil de un cliente: todas sus citas (lo que se hizo, cuándo, cuánto y con quién) y la nota del negocio.
app.get('/api/my/clients/profile', requireBusiness, needPro, async (req, res) => {
  const key = clientKey(req.query.key);
  const now = nowParts(COUNTRIES[req.biz.country].tz);
  const [rows, note] = await Promise.all([
    req.q(
      `SELECT id, code, date, start_min, end_min, service_name, price, staff_name, status, note, client_name, client_phone,
              ${VISIT_SQL} AS is_visit
       FROM appointments WHERE business_id = $1 AND ${CLIENT_KEY_SQL} = $4
       ORDER BY date DESC, start_min DESC LIMIT 500`,
      [req.biz.id, now.date, now.minutes, key],
    ),
    one(req.q, 'SELECT note, updated_at FROM client_notes WHERE business_id = $1 AND client_key = $2', [req.biz.id, key]),
  ]);
  if (!rows.length && !note) fail(404, 'No encontramos a este cliente');
  res.json({
    today: now.date,
    key,
    name: rows[0]?.client_name || '',
    phone: rows.find((r) => r.client_phone)?.client_phone || '',
    note: note?.note || '',
    noteAt: note?.updated_at || null,
    appointments: rows.map((r) => ({
      id: r.id,
      code: r.code,
      date: r.date,
      start: r.start_min,
      end: r.end_min,
      service: r.service_name,
      price: Number(r.price),
      staffName: r.staff_name || '',
      status: r.status,
      note: r.note || '',
      isVisit: Boolean(r.is_visit),
    })),
  });
});

app.put('/api/my/clients/note', requireBusiness, needPro, async (req, res) => {
  const key = clientKey(req.body.key);
  const note = text(req.body.note, { field: 'La nota', max: 1000 });
  const known = await one(
    req.q,
    `SELECT 1 FROM appointments WHERE business_id = $1 AND ${CLIENT_KEY_SQL} = $2 LIMIT 1`,
    [req.biz.id, key],
  );
  if (!known) fail(404, 'No encontramos a este cliente');
  await req.q(
    `INSERT INTO client_notes (business_id, client_key, note, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (business_id, client_key) DO UPDATE SET note = EXCLUDED.note, updated_at = EXCLUDED.updated_at`,
    [req.biz.id, key, note, Date.now()],
  );
  res.json({ ok: true });
});

// Resumen de un mes (YYYY-MM): ingresos, citas, servicios, días, equipo y clientes; con el mes anterior para comparar.
app.get('/api/my/stats', requireBusiness, needPro, async (req, res) => {
  const now = nowParts(COUNTRIES[req.biz.country].tz);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month)) ? String(req.query.month) : now.date.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const range = (mm) => {
    const [yy, mo] = mm.split('-').map(Number);
    const last = new Date(Date.UTC(yy, mo, 0)).getUTCDate();
    return [`${mm}-01`, `${mm}-${String(last).padStart(2, '0')}`];
  };
  const [from, to] = range(month);
  const [pFrom, pTo] = range(prev);
  const base = [req.biz.id, now.date, now.minutes];

  const totals = (f, t) =>
    one(
      req.q,
      `SELECT
         COUNT(*) FILTER (WHERE ${VISIT_SQL})::int AS visits,
         COALESCE(SUM(price) FILTER (WHERE ${VISIT_SQL}), 0) AS revenue,
         COUNT(*) FILTER (WHERE status = 'cancelada')::int AS cancels,
         COUNT(*) FILTER (WHERE status = 'no_asistio')::int AS no_shows,
         COUNT(*) FILTER (WHERE status = 'confirmada' AND NOT ${VISIT_SQL})::int AS upcoming,
         COALESCE(SUM(price) FILTER (WHERE status = 'confirmada' AND NOT ${VISIT_SQL}), 0) AS upcoming_revenue,
         COUNT(*) FILTER (WHERE source = 'web' AND status <> 'cancelada')::int AS online,
         COUNT(*) FILTER (WHERE status <> 'cancelada')::int AS booked,
         COUNT(DISTINCT CASE WHEN client_phone <> '' THEN client_phone ELSE 'n:' || LOWER(TRIM(client_name)) END)
           FILTER (WHERE ${VISIT_SQL})::int AS clients
       FROM appointments WHERE business_id = $1 AND date BETWEEN $4 AND $5`,
      [...base, f, t],
    );
  const group = (col) =>
    req.q(
      `SELECT ${col} AS k, COUNT(*)::int AS n, COALESCE(SUM(price), 0) AS revenue
       FROM appointments WHERE business_id = $1 AND date BETWEEN $4 AND $5 AND ${VISIT_SQL}
       GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 8`,
      [...base, from, to],
    );

  const viewsOf = (f, t) =>
    req.q(
      `SELECT source, SUM(views)::int AS views, SUM(visitors)::int AS visitors FROM page_views
       WHERE business_id = $1 AND day BETWEEN $2 AND $3 GROUP BY source ORDER BY 3 DESC`,
      [req.biz.id, f, t],
    );
  const [views, prevViews] = await Promise.all([viewsOf(from, to), viewsOf(pFrom, pTo)]);
  const sumOf = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
  // Reservas en línea hechas en el mes, solo desde que se cuentan las visitas (si no, el % saldría inflado).
  const tz = COUNTRIES[req.biz.country].tz;
  const dayStart = (d) => {
    const utc = Date.parse(`${d}T00:00:00Z`);
    const local = new Date(new Date(utc).toLocaleString('en-US', { timeZone: tz })).getTime();
    const asUtc = new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
    return utc - (local - asUtc); // medianoche en la hora del negocio
  };
  const firstView = await one(req.q, 'SELECT MIN(day) AS d FROM page_views WHERE business_id = $1', [req.biz.id]);
  const since = firstView?.d && firstView.d > from ? firstView.d : from;
  const booked = firstView?.d
    ? await one(
        req.q,
        `SELECT COUNT(*)::int AS n FROM appointments WHERE business_id = $1 AND source = 'web' AND created_at >= $2 AND created_at < $3`,
        [req.biz.id, dayStart(since), dayStart(to) + 24 * 60 * 60 * 1000],
      )
    : { n: 0 };

  const [cur, before, services, staff, days, newClients, reviews] = await Promise.all([
    totals(from, to),
    totals(pFrom, pTo),
    group('service_name'),
    group("NULLIF(staff_name, '')"),
    req.q(
      `SELECT date, COUNT(*)::int AS n FROM appointments
       WHERE business_id = $1 AND date BETWEEN $4 AND $5 AND ${VISIT_SQL} GROUP BY date`,
      [...base, from, to],
    ),
    // Clientes cuya primera visita fue en este mes.
    one(
      req.q,
      `SELECT COUNT(*)::int AS n FROM (
         SELECT MIN(date) AS first FROM appointments
         WHERE business_id = $1 AND ${VISIT_SQL}
         GROUP BY CASE WHEN client_phone <> '' THEN client_phone ELSE 'n:' || LOWER(TRIM(client_name)) END
       ) t WHERE first BETWEEN $4 AND $5`,
      [...base, from, to],
    ),
    one(
      req.q,
      `SELECT COUNT(*)::int AS n, AVG(r.stars)::float AS avg FROM reviews r JOIN appointments a ON a.id = r.appointment_id
       WHERE r.business_id = $1 AND a.date BETWEEN $2 AND $3`,
      [req.biz.id, from, to],
    ),
  ]);

  // Citas atendidas por día de la semana (0 = domingo).
  const byWeekday = Array(7).fill(0);
  for (const d of days) byWeekday[weekday(d.date)] += d.n;
  const num = (t) => ({ ...t, revenue: Number(t.revenue), upcoming_revenue: Number(t.upcoming_revenue) });
  const c = num(cur);
  const b = num(before);
  res.json({
    month,
    prevMonth: prev,
    isCurrent: month === now.date.slice(0, 7),
    totals: {
      visits: c.visits,
      revenue: c.revenue,
      avgTicket: c.visits ? Math.round((c.revenue / c.visits) * 100) / 100 : 0,
      cancels: c.cancels,
      noShows: c.no_shows,
      upcoming: c.upcoming,
      upcomingRevenue: c.upcoming_revenue,
      online: c.online,
      booked: c.booked,
      clients: c.clients,
      newClients: newClients.n,
      reviews: reviews.n,
      rating: reviews.avg ? Math.round(reviews.avg * 10) / 10 : null,
    },
    previous: { visits: b.visits, revenue: b.revenue, visitors: sumOf(prevViews, 'visitors') },
    page: {
      views: sumOf(views, 'views'),
      visitors: sumOf(views, 'visitors'),
      bookings: booked.n,
      sources: views.filter((r) => r.visitors || r.views).map((r) => ({ source: r.source, visitors: r.visitors, views: r.views })),
    },
    services: services.map((r) => ({ name: r.k, count: r.n, revenue: Number(r.revenue) })),
    staff: staff.filter((r) => r.k).map((r) => ({ name: r.k, count: r.n, revenue: Number(r.revenue) })),
    byWeekday,
  });
});

app.get('/api/my/appointments/summary', requireBusiness, async (req, res) => {
  const from = isDate(req.query.from) ? req.query.from : nowParts(COUNTRIES[req.biz.country].tz).date;
  const days = int(req.query.days ?? 7, { field: 'Los días', min: 1, max: 42 });
  const to = addDays(from, days - 1);
  const [rows, hours, fullBlocks] = await Promise.all([
    req.q(
      `SELECT date, COUNT(*)::int AS n, COALESCE(SUM(price), 0) AS revenue
       FROM appointments WHERE business_id = $1 AND date BETWEEN $2 AND $3 AND status NOT IN ('cancelada', 'no_asistio')
       GROUP BY date`,
      [req.biz.id, from, to],
    ),
    req.q('SELECT weekday, open, close FROM hours WHERE business_id = $1', [req.biz.id]),
    req.q(
      'SELECT date_from, date_to FROM blocks WHERE business_id = $1 AND staff_id IS NULL AND start_min IS NULL AND date_from <= $3 AND date_to >= $2',
      [req.biz.id, from, to],
    ),
  ]);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const byWd = new Map(hours.map((h) => [h.weekday, h]));
  res.json({
    days: Array.from({ length: days }, (_, i) => {
      const date = addDays(from, i);
      const h = byWd.get(weekday(date));
      const blocked = fullBlocks.some((x) => x.date_from <= date && x.date_to >= date);
      return { date, count: byDate.get(date)?.n ?? 0, revenue: byDate.get(date)?.revenue ?? 0, open: h?.open ?? null, close: h?.close ?? null, blocked };
    }),
  });
});

// Horas libres para anotar una cita desde el panel.
app.get('/api/my/slots', requireBusiness, async (req, res) => {
  const svc = await getActiveService(req.q, req.biz.id, req.query.service);
  if (!isDate(req.query.date)) fail(400, 'Fecha no válida');
  res.json({ slots: await freeSlots(req.q, req.biz, svc, req.query.date, { owner: true, staffId: toId(req.query.staff) || null }) });
});

// Cita anotada por el negocio (cliente que llamó, escribió o llegó sin cita). El celular es opcional.
app.post('/api/my/appointments', requireBusiness, async (req, res) => {
  const { date, time } = req.body;
  if (!isDate(date) || !isHHMM(time)) fail(400, 'Elige el día y la hora');
  const name = text(req.body.name, { field: 'El nombre del cliente', min: 2, max: 80 });
  const rawPhone = String(req.body.phone ?? '').trim();
  const phone = rawPhone ? normPhone(rawPhone, req.biz.country) : '';
  const note = text(req.body.note, { field: 'La nota', max: 300 });

  const appt = await req.tx(async (q) => {
    const b = await lockBiz(q, req.biz.id);
    const svc = await getActiveService(q, b.id, req.body.serviceId);
    const who = await reserveSlot(q, b, svc, date, time, { owner: true, staffId: toId(req.body.staffId) || null });
    const start = toMin(time);
    return one(
      q,
      `INSERT INTO appointments (code, business_id, service_id, service_name, price, client_name, client_phone, note, date, start_min, end_min, created_at, staff_id, staff_name, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'panel') RETURNING id, code`,
      [newCode(), b.id, svc.id, svc.name, svc.price, name, phone, note, date, start, start + svc.duration_min, Date.now(), who.staffId, who.staffName],
    );
  });
  res.status(201).json({ id: appt.id, code: appt.code });
});

app.get('/api/my/appointments', requireBusiness, async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : nowParts(COUNTRIES[req.biz.country].tz).date;
  const [rows, blocks] = await Promise.all([
    req.q('SELECT * FROM appointments WHERE business_id = $1 AND date = $2 ORDER BY start_min, id', [req.biz.id, date]),
    req.q(
      `SELECT b.*, s.name AS staff_name FROM blocks b LEFT JOIN staff s ON s.id = b.staff_id
       WHERE b.business_id = $1 AND b.date_from <= $2 AND b.date_to >= $2 ORDER BY b.start_min NULLS FIRST, b.id`,
      [req.biz.id, date],
    ),
  ]);
  res.json({
    date,
    blocks: blocks.map(blockView),
    appointments: rows.map((a) => ({
      id: a.id,
      code: a.code,
      status: a.status,
      date: a.date,
      start: fromMin(a.start_min),
      end: fromMin(a.end_min),
      serviceName: a.service_name,
      price: a.price,
      clientName: a.client_name,
      clientPhone: a.client_phone,
      note: a.note,
      staffId: a.staff_id,
      staffName: a.staff_name,
      source: a.source,
      deposit: a.deposit_status ? { amount: a.deposit_amount, status: a.deposit_status, ref: a.deposit_ref } : null,
    })),
  });
});

app.patch('/api/my/appointments/:id', requireBusiness, async (req, res) => {
  const status = String(req.body.status ?? '');
  if (!STATUSES.includes(status)) fail(400, 'Estado no válido');
  await req.tx(async (q) => {
    const biz = await lockBiz(q, req.biz.id);
    const a =
      (await one(q, 'SELECT * FROM appointments WHERE id = $1 AND business_id = $2 FOR UPDATE', [toId(req.params.id), biz.id])) ??
      fail(404, 'Cita no encontrada');
    // El panel indica el estado que estaba viendo: si cambió (p. ej. el cliente canceló), no lo pisamos.
    if (req.body.from !== undefined && req.body.from !== a.status) {
      fail(409, `Esta cita cambió mientras tanto (ahora está "${a.status.replace('_', ' ')}"). Revisa la agenda.`);
    }
    // Sacar una cita de "cancelada" (a cualquier otro estado) vuelve a ocupar su hueco:
    // no puede pasarse de la capacidad si entretanto lo tomó otra persona.
    if (a.status === 'cancelada' && status !== 'cancelada') {
      const day = (await loadAvail(q, biz, a.date, a.date, { inTx: true }))(a.date);
      const own = day.staff.some((s) => s.id === a.staff_id) ? a.staff_id : null;
      const who = whoCanTake(day, a.start_min, a.end_min, { serviceId: own ? null : a.service_id, staffId: own, excludeId: a.id });
      if (who !== null && !who.length) fail(409, 'Ese horario ya está ocupado o bloqueado');
    }
    await q('UPDATE appointments SET status = $1 WHERE id = $2', [status, a.id]);
  });
  res.json({ ok: true });
});

// ---------- Profesionales ----------

const MAX_STAFF = 20;

async function staffInput(q, bizId, body) {
  const name = text(body.name, { field: 'El nombre', min: 2, max: 60 });
  let ids = '';
  if (Array.isArray(body.serviceIds) && body.serviceIds.length) {
    const mine = new Set((await q('SELECT id FROM services WHERE business_id = $1 AND deleted = 0', [bizId])).map((r) => r.id));
    const chosen = [...new Set(body.serviceIds.map(toId))].filter((id) => mine.has(id)).sort((a, b) => a - b);
    if (!chosen.length) fail(400, 'Elige al menos un servicio');
    ids = chosen.join(',');
  }
  return { name, ids, active: body.active === false ? 0 : 1 };
}

app.get('/api/my/staff', requireBusiness, async (req, res) => {
  const rows = await req.q('SELECT * FROM staff WHERE business_id = $1 AND deleted = 0 ORDER BY position, id', [req.biz.id]);
  res.json({ staff: rows.map(publicStaff) });
});

app.post('/api/my/staff', requireBusiness, async (req, res) => {
  const row = await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const s = await staffInput(q, req.biz.id, req.body);
    const { n } = await one(q, 'SELECT COUNT(*)::int AS n FROM staff WHERE business_id = $1 AND deleted = 0', [req.biz.id]);
    const max = Math.min(MAX_STAFF, req.limits.staff);
    if (n >= max) {
      fail(req.limits.staff < MAX_STAFF ? 403 : 400, max === 1
        ? 'El plan Básico es para un solo profesional. Con el plan Pro puedes tener hasta 5.'
        : `Tu plan permite hasta ${max} profesionales.${req.limits.elite ? '' : ' Con el plan Élite no hay límite.'}`);
    }
    return one(
      q,
      'INSERT INTO staff (business_id, name, service_ids, active, position) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [req.biz.id, s.name, s.ids, s.active, Date.now()],
    );
  });
  res.status(201).json({ staff: publicStaff(row) });
});

app.put('/api/my/staff/:id', requireBusiness, async (req, res) => {
  const row = await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const s = await staffInput(q, req.biz.id, req.body);
    return (
      (await one(
        q,
        'UPDATE staff SET name = $1, service_ids = $2, active = $3 WHERE id = $4 AND business_id = $5 AND deleted = 0 RETURNING *',
        [s.name, s.ids, s.active, toId(req.params.id), req.biz.id],
      )) ?? fail(404, 'Profesional no encontrado')
    );
  });
  res.json({ staff: publicStaff(row) });
});

// Borrado lógico: sus citas se conservan (y siguen ocupando un lugar en la agenda).
app.delete('/api/my/staff/:id', requireBusiness, async (req, res) => {
  await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const rows = await q('UPDATE staff SET deleted = 1, active = 0 WHERE id = $1 AND business_id = $2 AND deleted = 0 RETURNING id', [
      toId(req.params.id), req.biz.id,
    ]);
    if (!rows.length) fail(404, 'Profesional no encontrado');
  });
  res.json({ ok: true });
});

// ---------- Días u horas bloqueados (vacaciones, feriados, almuerzo, una diligencia…) ----------

const MAX_BLOCKS = 200;
const blockView = (b) => ({
  id: b.id,
  dateFrom: b.date_from,
  dateTo: b.date_to,
  allDay: b.start_min == null,
  start: b.start_min == null ? null : fromMin(b.start_min),
  end: b.end_min == null ? null : fromMin(b.end_min),
  staffId: b.staff_id,
  staffName: b.staff_name ?? '',
  reason: b.reason,
});

app.get('/api/my/blocks', requireBusiness, async (req, res) => {
  const today = nowParts(COUNTRIES[req.biz.country].tz).date;
  const rows = await req.q(
    `SELECT b.*, s.name AS staff_name FROM blocks b LEFT JOIN staff s ON s.id = b.staff_id
     WHERE b.business_id = $1 AND b.date_to >= $2 ORDER BY b.date_from, b.start_min NULLS FIRST, b.id`,
    [req.biz.id, today],
  );
  res.json({ blocks: rows.map(blockView) });
});

app.post('/api/my/blocks', requireBusiness, async (req, res) => {
  const from = req.body.dateFrom;
  const to = req.body.dateTo || from;
  if (!isDate(from) || !isDate(to) || to < from) fail(400, 'Revisa las fechas: la primera debe ser antes de la última');
  if (daysBetween(from, to) > 366) fail(400, 'Un bloqueo puede durar como máximo un año');
  const today = nowParts(COUNTRIES[req.biz.country].tz).date;
  if (to < today) fail(400, 'Esas fechas ya pasaron');
  let start = null;
  let end = null;
  if (!req.body.allDay) {
    if (!isHHMM(req.body.start) || !isHHMM(req.body.end) || toMin(req.body.start) >= toMin(req.body.end)) {
      fail(400, 'Revisa las horas: el inicio debe ser antes del final');
    }
    start = toMin(req.body.start);
    end = toMin(req.body.end);
  }
  const reason = text(req.body.reason, { field: 'El motivo', max: 80 });
  const staffId = toId(req.body.staffId) || null;

  const result = await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    if (staffId && !(await one(q, 'SELECT id FROM staff WHERE id = $1 AND business_id = $2 AND deleted = 0', [staffId, req.biz.id]))) {
      fail(400, 'Ese profesional no existe');
    }
    const { n } = await one(q, 'SELECT COUNT(*)::int AS n FROM blocks WHERE business_id = $1 AND date_to >= $2', [req.biz.id, today]);
    if (n >= MAX_BLOCKS) fail(400, 'Tienes demasiados bloqueos. Borra alguno que ya no necesites.');
    const row = await one(
      q,
      `INSERT INTO blocks (business_id, staff_id, date_from, date_to, start_min, end_min, reason, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [req.biz.id, staffId, from, to, start, end, reason, Date.now()],
    );
    // Citas ya agendadas que caen dentro: no se cancelan solas, pero el dueño debe saberlo.
    const appts = await q(
      "SELECT start_min, end_min, staff_id FROM appointments WHERE business_id = $1 AND date BETWEEN $2 AND $3 AND status = 'confirmada'",
      [req.biz.id, from < today ? today : from, to],
    );
    const s0 = start ?? 0;
    const e0 = end ?? 1440;
    const conflicts = appts.filter((a) => a.start_min < e0 && a.end_min > s0 && (!staffId || a.staff_id === staffId)).length;
    return { row, conflicts };
  });
  res.status(201).json({ block: blockView(result.row), conflicts: result.conflicts });
});

app.delete('/api/my/blocks/:id', requireBusiness, async (req, res) => {
  const rows = await req.q('DELETE FROM blocks WHERE id = $1 AND business_id = $2 RETURNING id', [toId(req.params.id), req.biz.id]);
  if (!rows.length) fail(404, 'Bloqueo no encontrado');
  res.json({ ok: true });
});

// ---------- Avisos de nuevas reservas ----------

const MAX_DEVICES = 10;

app.post('/api/my/push', requireBusiness, needPro, async (req, res) => {
  let sub;
  if (req.body.fcmToken !== undefined) {
    // App de Android: token de Firebase en vez de suscripción web.
    if (!nativePushEnabled) fail(503, 'Los avisos de la app todavía no están activados');
    const token = cleanFcmToken(req.body.fcmToken) ?? fail(400, 'Token de avisos no válido');
    sub = { endpoint: FCM_PREFIX + token, p256dh: '', auth: '' };
  } else {
    if (!pushEnabled) fail(503, 'Los avisos todavía no están activados en este sitio');
    sub = cleanSubscription(req.body.subscription) ?? fail(400, 'Este navegador no permite avisos');
  }
  // sync: el panel la reenvía sola al abrirse. Así no se pasa en silencio a otra cuenta abierta en el
  // mismo navegador; para cambiarla de cuenta hay que tocar «Activar avisos» (sin sync).
  const sync = req.body.sync === true;
  const mine = await req.tx(async (q) => {
    const rows = await q(
      `INSERT INTO push_subs (user_id, endpoint, p256dh, auth, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, created_at = EXCLUDED.created_at
       ${sync ? 'WHERE push_subs.user_id = EXCLUDED.user_id' : ''} RETURNING id`,
      [req.user.id, sub.endpoint, sub.p256dh, sub.auth, Date.now()],
    );
    if (!rows.length) return false;
    // Solo los últimos dispositivos (un celular cambiado o un navegador borrado dejan suscripciones viejas).
    await q(
      `DELETE FROM push_subs WHERE user_id = $1 AND id NOT IN (
         SELECT id FROM push_subs WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${MAX_DEVICES})`,
      [req.user.id],
    );
    return true;
  });
  res.json({ ok: true, mine });
});

app.delete('/api/my/push', requireBusiness, async (req, res) => {
  await req.q('DELETE FROM push_subs WHERE user_id = $1 AND endpoint = $2', [req.user.id, String(req.body.endpoint ?? '')]);
  res.json({ ok: true });
});

app.post('/api/my/push/test', requireBusiness, async (req, res) => {
  await limit(req, 'push-test', String(req.user.id), 5, 10 * MIN, 'Ya enviamos varios avisos de prueba. Espera unos minutos.');
  const result = await notifyBusiness(req.q, req.biz.id, {
    title: 'Avisos activados ✅',
    body: 'Así te avisaremos cuando un cliente reserve una cita.',
    url: '/panel?tab=agenda',
    tag: `prueba-${Date.now()}`,
  });
  res.json(result);
});

// Para el panel abierto: citas nuevas desde la web (se consulta cada minuto).
// Se pagina por id con un margen hacia atrás (OVERLAP): una cita que se guardó un instante antes pero
// terminó de grabarse después de la consulta no se pierde. El panel descarta las que ya vio.
const OVERLAP = 100;
const NEW_PAGE = 50;
app.get('/api/my/appointments/new', requireBusiness, async (req, res) => {
  const after = Number(req.query.after);
  if (!Number.isInteger(after) || after < 0) {
    // Primera consulta: dónde va la cuenta y qué citas recientes ya existían (para no avisarlas).
    const [{ max }] = await req.q('SELECT COALESCE(MAX(id), 0) AS max FROM appointments');
    const seen = await req.q('SELECT id FROM appointments WHERE business_id = $1 AND id > $2', [req.biz.id, Math.max(0, Number(max) - OVERLAP)]);
    return res.json({ cursor: Number(max), seen: seen.map((r) => r.id), appointments: [] });
  }
  const rows = await req.q(
    `SELECT id, date, start_min, client_name, service_name, staff_name FROM appointments
     WHERE business_id = $1 AND source = 'web' AND id > $2 AND created_at > $3 ORDER BY id LIMIT ${NEW_PAGE}`,
    [req.biz.id, after, Date.now() - 24 * 3600 * 1000],
  );
  res.json({
    more: rows.length === NEW_PAGE,
    appointments: rows.map((a) => ({
      id: a.id, date: a.date, start: fromMin(a.start_min), clientName: a.client_name, serviceName: a.service_name, staffName: a.staff_name,
    })),
  });
});

// ---------- Videos de la galería ----------

const MAX_VIDEO_SECONDS = 60;

// 1) El panel pide permiso para subir: comprobamos el plan y damos un nombre de archivo único.
app.post('/api/my/videos/start', requireBusiness, async (req, res) => {
  if (!storageEnabled) fail(503, 'Las fotos y videos todavía no están activados en este sitio.');
  const type = String(req.body.type ?? '');
  if (!Object.hasOwn(VIDEO_TYPES, type)) fail(400, 'Ese archivo no es un video MP4, MOV o WebM.');
  const size = Number(req.body.size);
  if (!(size > 0)) fail(400, 'El video está vacío');
  if (size > MAX_VIDEO_BYTES) fail(400, `El video pesa ${Math.round(size / 1048576)} MB y el máximo es ${MAX_VIDEO_BYTES / 1048576} MB. Grábalo más corto o en menor calidad.`);
  const duration = Number(req.body.duration);
  if (Number.isFinite(duration) && duration > MAX_VIDEO_SECONDS + 1) fail(400, `El video dura más de ${MAX_VIDEO_SECONDS} segundos. Recórtalo y vuelve a subirlo.`);
  await checkGalleryRoom(req.q, req.biz, 'video');
  await limit(req, 'upload', req.biz.id, ...LIMITS.uploads, 'Has subido muchos archivos seguidos. Espera un rato y sigue.');
  const pathname = `b${req.biz.id}/video/${crypto.randomBytes(12).toString('base64url')}.${VIDEO_TYPES[type]}`;
  if (!videoDirect) return res.json({ mode: 'local', pathname });
  res.json({ mode: 'blob', pathname, ...(await videoUploadToken(pathname, type)) });
});

// 1b) Solo en el servidor local: el video llega aquí (en Vercel va directo a Blob).
app.post(
  '/api/my/videos/local',
  requireBusiness,
  express.raw({ type: Object.keys(VIDEO_TYPES), limit: MAX_VIDEO_BYTES }),
  async (req, res) => {
    if (videoDirect || process.env.VERCEL) fail(400, 'Los videos se suben directo al almacenamiento');
    const pathname = String(req.query.pathname ?? '');
    if (!new RegExp(`^b${req.biz.id}/video/[\\w-]{16}\\.(mp4|mov|webm)$`).test(pathname)) fail(400, 'Nombre de archivo no válido');
    res.status(201).json({ url: saveLocalVideo(pathname, req.body) });
  },
);

// 2) Ya subido: comprobamos que el archivo existe, es nuestro y es un video, y lo agregamos a la galería.
app.post('/api/my/videos', requireBusiness, async (req, res) => {
  const url = String(req.body.url ?? '');
  const info = await storedFileInfo(url);
  const own = new RegExp(`^b${req.biz.id}/video/[\\w-]{16}\\.(mp4|mov|webm)$`);
  if (!info || !own.test(info.pathname.replace(/^\//, '')) || !Object.hasOwn(VIDEO_TYPES, info.contentType) || info.size > MAX_VIDEO_BYTES) {
    fail(400, 'No encontramos el video subido. Inténtalo de nuevo.');
  }
  const width = int(req.body.w, { field: 'El ancho del video', min: 1, max: 10000 });
  const height = int(req.body.h, { field: 'El alto del video', min: 1, max: 10000 });
  const duration = Math.min(MAX_VIDEO_SECONDS + 1, Math.max(0, Number(req.body.duration) || 0));
  let video;
  try {
    video = await req.tx(async (q) => {
      const biz = await lockBiz(q, req.biz.id);
      if (await one(q, 'SELECT 1 FROM gallery WHERE business_id = $1 AND url = $2', [biz.id, url])) fail(409, 'Ese video ya está en tu galería');
      await checkGalleryRoom(q, biz, 'video');
      const { last } = await one(q, 'SELECT COALESCE(MAX(position), 0) AS last FROM gallery WHERE business_id = $1', [biz.id]);
      return one(
        q,
        `INSERT INTO gallery (business_id, url, width, height, position, created_at, kind, duration)
         VALUES ($1, $2, $3, $4, $5, $6, 'video', $7) RETURNING *`,
        [biz.id, url, width, height, last + 1, Date.now(), duration],
      );
    });
  } catch (err) {
    if (err?.status !== 409) await deleteImage(url); // no dejamos archivos huérfanos
    throw err;
  }
  res.status(201).json({ photo: publicPhoto(video) });
});

// ---------- Plan del negocio ----------

const PAY_METHODS = { pago_movil: 'Pago Móvil', zelle: 'Zelle', binance: 'Binance', otro: 'Otro' };

async function siteSettings(q) {
  const rows = await q("SELECT key, value FROM app_settings WHERE key IN ('pay_info', 'pay_whatsapp')");
  const get = (k) => rows.find((r) => r.key === k)?.value ?? '';
  return { payInfo: get('pay_info'), payWhatsapp: get('pay_whatsapp') };
}
const publicPlans = () => Object.values(PLANS).map(({ key, name, month, year, staff, photos, videos }) => ({ key, name, month, year, staff, photos, videos }));
const publicPayment = (p) => ({ id: p.id, plan: p.plan, planName: PLANS[p.plan]?.name ?? p.plan, period: p.period, amount: p.amount, method: p.method, methodLabel: PAY_METHODS[p.method] ?? p.method, ref: p.ref, status: p.status, createdAt: p.created_at });

app.get('/api/my/plan', requireBusiness, async (req, res) => {
  const payments = await req.q('SELECT * FROM plan_payments WHERE business_id = $1 ORDER BY created_at DESC LIMIT 10', [req.biz.id]);
  res.json({ plan: ownerPlan(req.biz), plans: publicPlans(), methods: PAY_METHODS, ...(await siteSettings(req.q)), payments: payments.map(publicPayment) });
});

// El negocio avisa que pagó; Vení lo revisa a mano y activa el plan.
app.post('/api/my/plan/payment', requireBusiness, async (req, res) => {
  const plan = PLANS[String(req.body.plan ?? '')] ?? fail(400, 'Elige un plan');
  const period = Object.hasOwn(PERIODS, req.body.period) ? req.body.period : fail(400, 'Elige si pagas por mes o por año');
  const method = Object.hasOwn(PAY_METHODS, req.body.method) ? req.body.method : fail(400, 'Elige cómo pagaste');
  const ref = text(req.body.ref, { field: 'La referencia del pago', min: 4, max: 60 });
  await limit(req, 'plan-payment', req.biz.id, 10, 24 * 60 * MIN, 'Ya enviaste varios pagos hoy. Espera a que los revisemos.');
  const row = await req.tx(async (q) => {
    await lockBiz(q, req.biz.id);
    const { n } = await one(q, "SELECT COUNT(*)::int AS n FROM plan_payments WHERE business_id = $1 AND status = 'pendiente'", [req.biz.id]);
    if (n >= 3) fail(409, 'Ya tienes pagos esperando revisión. Te avisamos apenas los confirmemos.');
    return one(
      q,
      'INSERT INTO plan_payments (business_id, plan, period, amount, method, ref, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
      [req.biz.id, plan.key, period, period === 'año' ? plan.year : plan.month, method, ref, Date.now()],
    );
  });
  res.status(201).json({ payment: publicPayment(row) });
});

// Élite: todas las citas en un archivo que abre Excel.
app.get('/api/my/export.csv', requireBusiness, async (req, res) => {
  if (!req.limits.elite) fail(403, 'Exportar a Excel viene con el plan Élite.');
  const rows = await req.q(
    `SELECT date, start_min, client_name, client_phone, service_name, staff_name, price, status, source
     FROM appointments WHERE business_id = $1 ORDER BY date DESC, start_min DESC LIMIT 20000`,
    [req.biz.id],
  );
  // Comillas siempre y sin fórmulas: un nombre que empiece por «=» no se ejecuta al abrirlo en Excel.
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const lines = [['Fecha', 'Hora', 'Cliente', 'Celular', 'Servicio', 'Profesional', 'Precio', 'Estado', 'Origen']].concat(
    rows.map((a) => [a.date, fromMin(a.start_min), a.client_name, a.client_phone, a.service_name, a.staff_name, a.price, a.status, a.source]),
  );
  res.set('Content-Disposition', `attachment; filename="citas-${req.biz.slug}.csv"`);
  res.type('text/csv; charset=utf-8').send('﻿' + lines.map((l) => l.map(cell).join(';')).join('\r\n'));
});

// ---------- Cambiar el correo de la cuenta ----------

app.put('/api/auth/email', requireUser, async (req, res) => {
  await limit(req, 'password', req.user.id, ...LIMITS.password);
  const email = text(req.body.email, { field: 'El correo nuevo', min: 5, max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'El correo no es válido');
  const current = String(req.body.password ?? '').slice(0, 200);
  await req.tx(async (q) => {
    const u = await one(q, 'SELECT pass, email FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
    if (!(await verifyPassword(current, u.pass))) fail(400, 'La contraseña no es correcta');
    if (email === u.email) fail(400, 'Ese ya es tu correo');
    if (await one(q, 'SELECT 1 FROM users WHERE email = $1', [email])) fail(409, 'Ya existe una cuenta con ese correo');
    await q('UPDATE users SET email = $1 WHERE id = $2', [email, req.user.id]);
  });
  res.json({ ok: true, email });
});

// ---------- Administración de Vení (solo los correos de ADMIN_EMAILS) ----------

const ADMIN_EMAILS = String(process.env.ADMIN_EMAILS ?? '').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean);
async function requireAdmin(req, res, next) {
  req.user = await currentUser(req);
  if (!req.user || !ADMIN_EMAILS.includes(req.user.email.toLowerCase())) return res.status(404).json({ error: 'No encontrado' });
  next();
}

app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  const [businesses, payments] = await Promise.all([
    req.q(`SELECT b.*, u.email AS owner_email FROM businesses b JOIN users u ON u.id = b.owner_id ORDER BY b.created_at DESC LIMIT 500`),
    req.q(`SELECT p.*, b.name AS business_name, b.slug FROM plan_payments p JOIN businesses b ON b.id = p.business_id ORDER BY (p.status = 'pendiente') DESC, p.created_at DESC LIMIT 100`),
  ]);
  res.json({
    ...(await siteSettings(req.q)),
    plans: publicPlans(),
    businesses: businesses.map((b) => ({ id: b.id, name: b.name, slug: b.slug, city: b.city, ownerEmail: b.owner_email, whatsapp: b.whatsapp, createdAt: b.created_at, plan: ownerPlan(b) })),
    payments: payments.map((p) => ({ ...publicPayment(p), businessId: p.business_id, businessName: p.business_name, slug: p.slug })),
  });
});

// Aprobar un pago suma un mes o un año al plan que se pagó; rechazarlo no cambia nada.
app.post('/api/admin/payments/:id', requireAdmin, async (req, res) => {
  const status = ['aprobado', 'rechazado'].includes(req.body.status) ? req.body.status : fail(400, 'Estado no válido');
  await req.tx(async (q) => {
    const p = (await one(q, 'SELECT * FROM plan_payments WHERE id = $1 FOR UPDATE', [toId(req.params.id)])) ?? fail(404, 'Pago no encontrado');
    if (p.status !== 'pendiente') fail(409, 'Ese pago ya fue revisado');
    await q('UPDATE plan_payments SET status = $1, reviewed_at = $2 WHERE id = $3', [status, Date.now(), p.id]);
    if (status === 'aprobado') {
      const b = await lockBiz(q, p.business_id);
      await q('UPDATE businesses SET plan = $1, plan_until = $2, plan_trial = 0 WHERE id = $3', [p.plan, extendUntil(b, p.period), b.id]);
    }
  });
  res.json({ ok: true });
});

// Cambiar el plan a mano: { plan, forever } o { plan, days } (días desde hoy).
app.put('/api/admin/businesses/:id/plan', requireAdmin, async (req, res) => {
  const plan = PLANS[String(req.body.plan ?? '')] ?? fail(400, 'Plan no válido');
  const until = req.body.forever === true ? null : Date.now() + int(req.body.days, { field: 'Los días', min: 1, max: 3660 }) * 864e5;
  const b = await one(req.q, 'UPDATE businesses SET plan = $1, plan_until = $2, plan_trial = 0 WHERE id = $3 RETURNING *', [plan.key, until, toId(req.params.id)]);
  if (!b) fail(404, 'Negocio no encontrado');
  res.json({ plan: ownerPlan(b) });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const payInfo = text(req.body.payInfo, { field: 'Los datos de pago', max: 1000 });
  const payWhatsapp = String(req.body.payWhatsapp ?? '').replace(/\D/g, '').slice(0, 15);
  await req.tx(async (q) => {
    for (const [key, value] of [['pay_info', payInfo], ['pay_whatsapp', payWhatsapp]]) {
      await q('INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value]);
    }
  });
  res.json({ ok: true });
});

// ---------- Errores ----------

app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Datos no válidos' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo es demasiado grande.' });
  if (err?.status === 404 && req.path.startsWith('/uploads/')) return res.status(404).end();
  console.error(err);
  res.status(500).json({ error: 'Algo salió mal en el servidor' });
});

// En Vercel la app se exporta y la plataforma la ejecuta; en local arrancamos el servidor.
export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Vení listo en http://localhost:${PORT}`);
    db().catch((e) => console.error('Error preparando la base de datos:', e));
  });
}
