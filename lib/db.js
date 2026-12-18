import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowParts, addDays, weekday, toMin } from './time.js';
import { TRIAL_DAYS, DAY } from './plans.js';

export const COUNTRIES = {
  AR: { name: 'Argentina', currency: 'ARS', prefix: '54', tz: 'America/Argentina/Buenos_Aires', locale: 'es-AR' },
  BO: { name: 'Bolivia', currency: 'BOB', prefix: '591', tz: 'America/La_Paz', locale: 'es-BO' },
  CL: { name: 'Chile', currency: 'CLP', prefix: '56', tz: 'America/Santiago', locale: 'es-CL' },
  CO: { name: 'Colombia', currency: 'COP', prefix: '57', tz: 'America/Bogota', locale: 'es-CO' },
  CR: { name: 'Costa Rica', currency: 'CRC', prefix: '506', tz: 'America/Costa_Rica', locale: 'es-CR' },
  DO: { name: 'República Dominicana', currency: 'DOP', prefix: '1', tz: 'America/Santo_Domingo', locale: 'es-DO' },
  EC: { name: 'Ecuador', currency: 'USD', prefix: '593', tz: 'America/Guayaquil', locale: 'es-EC' },
  SV: { name: 'El Salvador', currency: 'USD', prefix: '503', tz: 'America/El_Salvador', locale: 'es-SV' },
  GT: { name: 'Guatemala', currency: 'GTQ', prefix: '502', tz: 'America/Guatemala', locale: 'es-GT' },
  HN: { name: 'Honduras', currency: 'HNL', prefix: '504', tz: 'America/Tegucigalpa', locale: 'es-HN' },
  MX: { name: 'México', currency: 'MXN', prefix: '52', tz: 'America/Mexico_City', locale: 'es-MX' },
  NI: { name: 'Nicaragua', currency: 'NIO', prefix: '505', tz: 'America/Managua', locale: 'es-NI' },
  PA: { name: 'Panamá', currency: 'USD', prefix: '507', tz: 'America/Panama', locale: 'es-PA' },
  PY: { name: 'Paraguay', currency: 'PYG', prefix: '595', tz: 'America/Asuncion', locale: 'es-PY' },
  PE: { name: 'Perú', currency: 'PEN', prefix: '51', tz: 'America/Lima', locale: 'es-PE' },
  UY: { name: 'Uruguay', currency: 'UYU', prefix: '598', tz: 'America/Montevideo', locale: 'es-UY' },
  // Venezuela: precios en dólares (con equivalente en bolívares si el negocio pone su tasa) y reloj de 12 horas.
  VE: { name: 'Venezuela', currency: 'USD', prefix: '58', tz: 'America/Caracas', locale: 'es-VE', clock12: true, bolivares: true },
};

// País principal del lanzamiento: valor por defecto en formularios y búsquedas.
export const DEFAULT_COUNTRY = 'VE';

// Formas de pago que cada negocio puede marcar. Vení no cobra: solo informa al cliente.
export const PAYMENT_METHODS = {
  VE: {
    pago_movil: 'Pago Móvil',
    zelle: 'Zelle',
    efectivo_usd: 'Efectivo ($)',
    efectivo_bs: 'Efectivo (Bs.)',
    punto: 'Punto de venta',
    transferencia: 'Transferencia (Bs.)',
    binance: 'Binance (USDT)',
  },
  default: { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' },
};
export const paymentOptions = (country) => PAYMENT_METHODS[country] ?? PAYMENT_METHODS.default;

// Sugerencias para el campo de ciudad (se puede escribir otra).
export const CITIES = {
  VE: [
    'Maracaibo', 'Caracas', 'Valencia', 'Barquisimeto', 'Maracay', 'Ciudad Guayana', 'Puerto Ordaz', 'Barcelona',
    'Puerto La Cruz', 'Lechería', 'Maturín', 'Mérida', 'San Cristóbal', 'Cabimas', 'Ciudad Ojeda', 'Punto Fijo',
    'Coro', 'Los Teques', 'Guarenas', 'Guatire', 'Cumaná', 'Barinas', 'Ciudad Bolívar', 'Porlamar', 'Valera',
    'Acarigua', 'San Felipe', 'El Tigre', 'San Juan de los Morros', 'Puerto Cabello', 'Santa Bárbara del Zulia',
  ],
};

// Celulares venezolanos: 58 + operadora (Movilnet 416/426, Movistar 414/424, Digitel 412/422) + 7 dígitos.
export const VE_MOBILE = /^58(412|414|416|422|424|426)\d{7}$/;

export const CATEGORIES = {
  barberia: 'Barbería',
  peluqueria: 'Peluquería',
  unas: 'Uñas',
  cejas: 'Cejas y pestañas',
  spa: 'Spa y masajes',
  estetica: 'Estética facial',
  maquillaje: 'Maquillaje',
  depilacion: 'Depilación',
  tatuajes: 'Tatuajes',
  salud: 'Salud y bienestar',
};

// Normaliza texto para búsquedas: sin tildes y en minúsculas ("Medellín" = "medellin").
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

// ---------- Conexión ----------
// Con DATABASE_URL (Neon en Vercel) usa Postgres por red.
// Sin ella usa PGlite: Postgres embebido que guarda los datos en una carpeta local.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

async function connect() {
  if (connectionString) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      // "verify-full" es lo que pg ya hace con "require"; así evitamos su aviso en los logs.
      connectionString: connectionString.replace(/sslmode=require\b/, 'sslmode=verify-full'),
      max: 3, // pocas por instancia: en Vercel puede haber muchas instancias a la vez
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on('error', (err) => console.error('Error en la conexión a Postgres:', err.message));
    if (process.env.VERCEL) {
      // Cierra las conexiones ociosas antes de que Vercel suspenda la instancia.
      const { attachDatabasePool } = await import('@vercel/functions');
      attachDatabasePool(pool);
    }
    return {
      close: () => pool.end(),
      query: async (sql, params) => (await pool.query(sql, params)).rows,
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const out = await fn(async (sql, params) => (await client.query(sql, params)).rows);
          await client.query('COMMIT');
          return out;
        } catch (e) {
          await client.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      },
    };
  }

  // En Vercel cada instancia tendría su propia base temporal: reservas que "desaparecen". Mejor fallar claro.
  if (process.env.VERCEL) throw new Error('Falta DATABASE_URL: conecta la base de datos Neon al proyecto en Vercel.');

  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.DATA_DIR || path.join(root, 'data', 'pglite');
  fs.mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create(dir);
  return {
    close: () => lite.close(),
    query: async (sql, params) => (await lite.query(sql, params)).rows,
    tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows)),
  };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    pass TEXT NOT NULL,
    created_at DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS businesses (
    id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    country TEXT NOT NULL,
    city TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    whatsapp TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    capacity INTEGER NOT NULL DEFAULT 1,
    city_norm TEXT NOT NULL DEFAULT '',
    search_doc TEXT NOT NULL DEFAULT '',
    created_at DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    duration_min INTEGER NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS hours (
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL,
    open TEXT NOT NULL,
    close TEXT NOT NULL,
    PRIMARY KEY (business_id, weekday)
  )`,
  `CREATE TABLE IF NOT EXISTS appointments (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    service_id INTEGER NOT NULL REFERENCES services(id),
    service_name TEXT NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    client_name TEXT NOT NULL,
    client_phone TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    start_min INTEGER NOT NULL,
    end_min INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmada',
    created_at DOUBLE PRECISION NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_appt_biz_date ON appointments (business_id, date)',
  'CREATE INDEX IF NOT EXISTS idx_services_biz ON services (business_id)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)',
  'CREATE TABLE IF NOT EXISTS turnito_meta (id INTEGER PRIMARY KEY, schema_version INTEGER NOT NULL)',
  // v2: formas de pago y tasa del dólar de cada negocio
  "ALTER TABLE businesses ADD COLUMN IF NOT EXISTS payment_methods TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE businesses ADD COLUMN IF NOT EXISTS payment_notes TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS usd_rate DOUBLE PRECISION',
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS usd_rate_at DOUBLE PRECISION',
  // v3: límite de intentos compartido por todas las instancias (clave → contador por ventana de tiempo)
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT NOT NULL,
    window_start DOUBLE PRECISION NOT NULL,
    hits INTEGER NOT NULL,
    PRIMARY KEY (key, window_start)
  )`,
  // v4: enlaces para restablecer la contraseña (guardamos solo el hash del token)
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at DOUBLE PRECISION NOT NULL,
    used_at DOUBLE PRECISION,
    created_at DOUBLE PRECISION NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id)',
  // v5: fotos — perfil, portada y galería de trabajos
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS avatar_url TEXT',
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS banner_url TEXT',
  `CREATE TABLE IF NOT EXISTS gallery (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    position DOUBLE PRECISION NOT NULL,
    created_at DOUBLE PRECISION NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_gallery_biz ON gallery (business_id, position)',
  // v6: descripción de cada servicio (columna nueva; no toca los datos que ya existen)
  "ALTER TABLE services ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''",
  // v7: tasa automática del BCV, profesionales, bloqueos de agenda y avisos al celular (todo nuevo; no toca lo existente)
  "ALTER TABLE businesses ADD COLUMN IF NOT EXISTS rate_mode TEXT NOT NULL DEFAULT 'manual'",
  `CREATE TABLE IF NOT EXISTS fx_rates (
    code TEXT PRIMARY KEY,
    rate DOUBLE PRECISION NOT NULL,
    valid_date TEXT NOT NULL DEFAULT '',
    fetched_at DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS staff (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    service_ids TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    deleted INTEGER NOT NULL DEFAULT 0,
    position DOUBLE PRECISION NOT NULL DEFAULT 0
  )`,
  'CREATE INDEX IF NOT EXISTS idx_staff_biz ON staff (business_id)',
  'ALTER TABLE appointments ADD COLUMN IF NOT EXISTS staff_id INTEGER',
  "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS staff_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'web'",
  `CREATE TABLE IF NOT EXISTS blocks (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    staff_id INTEGER,
    date_from TEXT NOT NULL,
    date_to TEXT NOT NULL,
    start_min INTEGER,
    end_min INTEGER,
    reason TEXT NOT NULL DEFAULT '',
    created_at DOUBLE PRECISION NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_blocks_biz ON blocks (business_id, date_to)',
  `CREATE TABLE IF NOT EXISTS push_subs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at DOUBLE PRECISION NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs (user_id)',
  // v8: estilo (colores) de la página de cada negocio; vacío = el de Vení
  "ALTER TABLE businesses ADD COLUMN IF NOT EXISTS style TEXT NOT NULL DEFAULT ''",
  // v9: cada estilo es color + fondo claro u oscuro. Los nombres viejos ya no se usan, así que repetirlo no cambia nada.
  "UPDATE businesses SET style = CASE style WHEN 'negro' THEN 'neutro-oscuro' WHEN 'blanco' THEN 'neutro' WHEN 'dorado' THEN 'oro-oscuro' END WHERE style IN ('negro', 'blanco', 'dorado')",
  // v10: reseñas (una por cita) y el total de estrellas de cada negocio, para mostrarlo rápido en la lista
  `CREATE TABLE IF NOT EXISTS reviews (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
    stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    client_name TEXT NOT NULL,
    service_name TEXT NOT NULL DEFAULT '',
    created_at DOUBLE PRECISION NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_reviews_biz ON reviews (business_id, created_at DESC)',
  // v11: seña por Pago Móvil (opcional por negocio) y recordatorios automáticos al cliente
  "ALTER TABLE businesses ADD COLUMN IF NOT EXISTS deposit TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE appointments ADD COLUMN IF NOT EXISTS deposit_amount DOUBLE PRECISION NOT NULL DEFAULT 0',
  "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS deposit_status TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS deposit_ref TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminded INTEGER NOT NULL DEFAULT 0',
  `CREATE TABLE IF NOT EXISTS client_push (
    id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at DOUBLE PRECISION NOT NULL,
    UNIQUE (appointment_id, endpoint)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_appt_remind ON appointments (date) WHERE status = 'confirmada' AND reminded < 3",
  // v12: respuesta del dueño a cada reseña y comentarios ocultados por el negocio (las estrellas siguen contando)
  "ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply_at DOUBLE PRECISION',
  'ALTER TABLE reviews ADD COLUMN IF NOT EXISTS hidden INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE reviews ADD COLUMN IF NOT EXISTS hidden_reason TEXT NOT NULL DEFAULT ''",
  // v13: ubicación del local (para «cerca de mí»), fotos en las reseñas y visitas a la página del negocio
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION',
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION',
  "ALTER TABLE reviews ADD COLUMN IF NOT EXISTS photos TEXT NOT NULL DEFAULT '[]'",
  `CREATE TABLE IF NOT EXISTS page_views (
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    source TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    visitors INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (business_id, day, source)
  )`,
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS rating_sum INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS rating_count INTEGER NOT NULL DEFAULT 0',
  // v14: notas del negocio sobre cada cliente (la clave es la misma de /api/my/clients: celular, o «n:» + nombre)
  `CREATE TABLE IF NOT EXISTS client_notes (
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    client_key TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    updated_at DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (business_id, client_key)
  )`,
  // v15: planes (Básico, Pro, Élite), pagos que reporta el negocio, ajustes del sitio y videos en la galería
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan TEXT',
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_until DOUBLE PRECISION',
  'ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_trial INTEGER NOT NULL DEFAULT 0',
  // Los negocios que ya existían al lanzar los planes: Pro para siempre (la demo, Élite). Solo toca los que aún no tienen plan.
  "UPDATE businesses SET plan = 'elite' WHERE plan IS NULL AND owner_id IN (SELECT id FROM users WHERE email IN ('demo@turnito.app', 'demo@veni.app'))",
  "UPDATE businesses SET plan = 'pro' WHERE plan IS NULL",
  `CREATE TABLE IF NOT EXISTS plan_payments (
    id SERIAL PRIMARY KEY,
    business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    period TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    method TEXT NOT NULL,
    ref TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendiente',
    created_at DOUBLE PRECISION NOT NULL,
    reviewed_at DOUBLE PRECISION
  )`,
  'CREATE INDEX IF NOT EXISTS idx_plan_payments_biz ON plan_payments (business_id, created_at)',
  'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  "ALTER TABLE gallery ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'photo'",
  'ALTER TABLE gallery ADD COLUMN IF NOT EXISTS duration DOUBLE PRECISION',
];
// Súbelo al cambiar SCHEMA (y añade ahí los ALTER TABLE necesarios).
const SCHEMA_VERSION = 15;

async function schemaVersion(conn) {
  try {
    const [row] = await conn.query('SELECT schema_version FROM turnito_meta WHERE id = 1');
    return row?.schema_version ?? 0;
  } catch {
    return 0; // la tabla aún no existe
  }
}

let ready;
/** Devuelve la conexión lista, con tablas creadas (y datos demo si toca). Se ejecuta una vez por instancia. */
export function db() {
  ready ??= (async () => {
    const conn = await connect();
    try {
      // Solo se toca el esquema si su versión es antigua: los arranques normales no bloquean nada.
      if ((await schemaVersion(conn)) < SCHEMA_VERSION) {
        await conn.tx(async (q) => {
          await q('SELECT pg_advisory_xact_lock(424242)'); // una instancia a la vez
          for (const stmt of SCHEMA) await q(stmt);
          await q(
            'INSERT INTO turnito_meta (id, schema_version) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET schema_version = EXCLUDED.schema_version',
            [SCHEMA_VERSION],
          );
        });
      }
      if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO === '1') {
        const [{ n }] = await conn.query('SELECT COUNT(*)::int AS n FROM users');
        if (n === 0) {
          await conn.tx(async (q) => {
            await q('SELECT pg_advisory_xact_lock(424243)');
            await seedIfEmpty(q); // vuelve a comprobar dentro del candado
          });
        }
      }
      // Limpieza de filas vencidas: no hace falta en cada arranque (en Vercel hay muchos); con uno de cada
      // cuatro basta, y va en paralelo para no retrasar la primera respuesta.
      if (Math.random() < 0.25 || !process.env.VERCEL) {
        const day = 24 * 60 * 60 * 1000;
        await Promise.all([
          conn.query('DELETE FROM sessions WHERE expires_at < $1', [Date.now()]),
          conn.query('DELETE FROM rate_limits WHERE window_start < $1', [Date.now() - day]),
          conn.query('DELETE FROM password_resets WHERE expires_at < $1', [Date.now() - day]),
        ]);
      }
      return conn;
    } catch (e) {
      await conn.close().catch(() => {});
      throw e;
    }
  })().catch((e) => {
    ready = undefined; // permite reintentar en la siguiente petición
    throw e;
  });
  return ready;
}

// ---------- Utilidades ----------

// scrypt asíncrono: el cálculo (lento a propósito) no bloquea al resto de peticiones.
const scrypt = (pw, salt) =>
  new Promise((resolve, reject) => crypto.scrypt(pw, salt, 64, (err, key) => (err ? reject(err) : resolve(key))));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pw, salt);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(pw, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const a = await scrypt(pw, Buffer.from(saltHex, 'hex'));
  const b = Buffer.from(hashHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Hash de una contraseña que nadie tiene: se compara contra él cuando el correo no existe,
// así una respuesta no tarda menos y no delata qué correos están registrados.
export const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

// 128 bits: el enlace de una cita da acceso a ella, así que no puede ser adivinable.
export const newCode = () => crypto.randomBytes(16).toString('base64url');

const slugBase = (name) =>
  norm(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'negocio';

/** Recalcula el texto de búsqueda del negocio (nombre, descripción y servicios activos, sin tildes). */
export async function refreshSearch(q, bizId) {
  const [b] = await q('SELECT name, description, city FROM businesses WHERE id = $1', [bizId]);
  if (!b) return;
  const services = await q("SELECT name, description FROM services WHERE business_id = $1 AND active = 1 AND deleted = 0", [bizId]);
  const doc = norm([b.name, b.description, ...services.flatMap((s) => [s.name, s.description])].join(' '));
  await q('UPDATE businesses SET search_doc = $1, city_norm = $2 WHERE id = $3', [doc, norm(b.city), bizId]);
}

/** Crea un negocio con horario por defecto (lunes a sábado, 9:00–19:00). Usar dentro de una transacción. */
export async function createBusiness(q, ownerId, d) {
  // Prueba "nombre", "nombre-2", "nombre-3"… El ON CONFLICT resuelve también el caso de dos altas
  // simultáneas con el mismo nombre (una espera a la otra y pasa al siguiente sufijo).
  const base = slugBase(d.name);
  let id;
  for (let i = 1; !id; i++) {
    const rows = await q(
      `INSERT INTO businesses (owner_id, slug, name, category, country, city, address, whatsapp, description, capacity,
                               payment_methods, payment_notes, style, created_at, plan, plan_until, plan_trial)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'pro', $15, 1)
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [
        ownerId, i === 1 ? base : `${base}-${i}`, d.name, d.category, d.country, d.city, d.address, d.whatsapp, d.description,
        d.capacity,
        // Siempre en el orden de la lista oficial y solo con formas de pago válidas para el país.
        Object.keys(paymentOptions(d.country)).filter((k) => (d.paymentMethods ?? []).includes(k)).join(','),
        d.paymentNotes ?? '',
        d.style ?? '',
        Date.now(),
        Date.now() + TRIAL_DAYS * DAY, // prueba de Pro, sin datos de pago
      ],
    );
    id = rows[0]?.id;
  }
  for (let wd = 1; wd <= 6; wd++) {
    await q('INSERT INTO hours (business_id, weekday, open, close) VALUES ($1, $2, $3, $4)', [id, wd, '09:00', '19:00']);
  }
  await refreshSearch(q, id);
  return id;
}

// ---------- Datos de demostración ----------
// Cuenta del negocio demo: demo@veni.app. La contraseña sale de DEMO_PASSWORD o se inventa al azar
// (solo se muestra en la consola de tu computadora, nunca en producción).
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || crypto.randomBytes(9).toString('base64url');

// Negocios ficticios (nombres, direcciones, teléfonos y datos de pago inventados) con precios en dólares.
// La tasa del negocio demo es un valor de ejemplo, no la tasa real del día.
const DEMO = [
  {
    owner: { name: 'José Demo', email: 'demo@veni.app', pass: DEMO_PASSWORD },
    biz: {
      name: 'Barbería El Catire', category: 'barberia', country: 'VE', city: 'Maracaibo',
      address: 'Av. 5 de Julio con calle 72, Tierra Negra', whatsapp: '584141234567', capacity: 3,
      description: 'Cortes clásicos y degradados, barba con toalla caliente y el aire acondicionado bien frío.',
      paymentMethods: ['pago_movil', 'efectivo_usd', 'zelle', 'binance'],
      paymentNotes: 'Pago Móvil: Banco de ejemplo · 0414-1234567 · V-00.000.000 (datos de demostración).',
      usdRate: 100,
    },
    services: [['Corte clásico', 30, 6], ['Corte + barba', 45, 9], ['Arreglo de barba', 20, 4], ['Corte niño', 30, 5]],
  },
  {
    biz: {
      name: 'Nails Studio Valentina', category: 'unas', country: 'VE', city: 'Caracas',
      address: 'Av. Francisco de Miranda, Los Palos Grandes', whatsapp: '584241234567', capacity: 2,
      description: 'Manicure y pedicure semipermanente, acrílicas y diseños a mano alzada.',
      paymentMethods: ['pago_movil', 'zelle', 'punto', 'efectivo_usd'],
      paymentNotes: 'Para citas de uñas acrílicas pedimos un abono del 50 % por Pago Móvil.',
    },
    services: [['Manicure semipermanente', 60, 12], ['Pedicure spa', 60, 15], ['Uñas acrílicas', 90, 25]],
  },
  {
    biz: {
      name: 'Spa Brisas del Lago', category: 'spa', country: 'VE', city: 'Maracaibo',
      address: 'Av. El Milagro, sector Valle Frío', whatsapp: '584121234567', capacity: 2,
      description: 'Masajes, faciales y rituales de relajación con vista al Lago.',
      paymentMethods: ['pago_movil', 'zelle', 'punto', 'transferencia'],
    },
    services: [['Masaje relajante', 60, 25], ['Limpieza facial profunda', 50, 20], ['Masaje con piedras calientes', 75, 35]],
  },
  {
    biz: {
      name: 'Cejas & Pestañas by Andreína', category: 'cejas', country: 'VE', city: 'Valencia',
      address: 'Av. Bolívar Norte, El Viñedo', whatsapp: '584161234567', capacity: 1,
      description: 'Diseño de cejas personalizado, laminado y lifting de pestañas con resultados naturales.',
      paymentMethods: ['pago_movil', 'efectivo_usd', 'binance'],
    },
    services: [['Diseño de cejas', 30, 8], ['Lifting de pestañas', 60, 20], ['Laminado de cejas', 45, 15]],
  },
  {
    biz: {
      name: 'Peluquería Doña Carmen', category: 'peluqueria', country: 'VE', city: 'Barquisimeto',
      address: 'Av. Lara, Urb. del Este', whatsapp: '584261234567', capacity: 2,
      description: 'Cortes, tintes y keratina para toda la familia. Atención con cita, sin colas.',
      paymentMethods: ['pago_movil', 'efectivo_usd', 'efectivo_bs', 'punto'],
    },
    services: [['Corte y secado', 45, 8], ['Tinte completo', 120, 25], ['Keratina', 150, 40]],
  },
];

async function seedIfEmpty(q) {
  const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM users');
  if (n > 0) return;

  for (const [i, item] of DEMO.entries()) {
    const owner = item.owner ?? {
      name: item.biz.name,
      email: `negocio${i}@demo.veni.app`,
      pass: crypto.randomBytes(18).toString('base64url'),
    };
    const [{ id: userId }] = await q('INSERT INTO users (name, email, pass, created_at) VALUES ($1, $2, $3, $4) RETURNING id', [
      owner.name, owner.email, await hashPassword(owner.pass), Date.now(),
    ]);
    const bizId = await createBusiness(q, userId, item.biz);
    const svcIds = [];
    for (const [name, dur, price] of item.services) {
      const [{ id }] = await q('INSERT INTO services (business_id, name, duration_min, price) VALUES ($1, $2, $3, $4) RETURNING id', [
        bizId, name, dur, price,
      ]);
      svcIds.push(id);
    }
    await refreshSearch(q, bizId);
    if (item.biz.usdRate) {
      await q('UPDATE businesses SET usd_rate = $1, usd_rate_at = $2 WHERE id = $3', [item.biz.usdRate, Date.now(), bizId]);
    }

    // Citas de ejemplo para el negocio demo en los próximos días hábiles.
    if (item.owner) {
      const today = nowParts(COUNTRIES[item.biz.country].tz).date;
      const openDays = [];
      for (let d = 1; openDays.length < 2; d++) {
        const date = addDays(today, d);
        if (weekday(date) !== 0) openDays.push(date);
      }
      const samples = [
        [openDays[0], '10:00', 0, 'Luis Fernández', '584145550101'],
        [openDays[0], '10:30', 1, 'Daniel Urdaneta', '584245550102'],
        [openDays[0], '15:00', 2, 'Gabriel Montiel', '584125550103'],
        [openDays[1], '11:00', 0, 'Andrés Villalobos', '584165550104'],
      ];
      for (const [date, time, si, name, phone] of samples) {
        const [sName, dur, price] = item.services[si];
        const start = toMin(time);
        await q(
          `INSERT INTO appointments (code, business_id, service_id, service_name, price, client_name, client_phone, date, start_min, end_min, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [newCode(), bizId, svcIds[si], sName, price, name, phone, date, start, start + dur, Date.now()],
        );
      }
    }
  }
  if (!process.env.VERCEL) console.log(`Datos de demostración creados. Entra con demo@veni.app / ${DEMO_PASSWORD}`);
}
