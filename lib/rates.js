// Tasas oficiales del BCV (bolívares por dólar y por euro), para los negocios que eligen la tasa automática.
//
// Fuente principal: ve.dolarapi.com (gratis, publica la tasa oficial del BCV).
// Respaldo: la propia página del BCV. Se guardan en la base de datos y se renuevan cada 30 minutos
// como mucho, así una visita no espera a internet salvo la primera de cada media hora.

import { waitUntil } from '@vercel/functions';

const REFRESH_MS = 30 * 60 * 1000;
const MEMORY_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 4000;

export const RATE_MODES = {
  manual: 'tasa del negocio',
  bcv_usd: 'dólar BCV',
  bcv_eur: 'euro BCV',
};

const valid = (n) => Number.isFinite(n) && n > 0 && n < 1e9;

async function fromDolarApi() {
  const get = async (path) => {
    const res = await fetch(`https://ve.dolarapi.com/v1/${path}/oficial`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`dolarapi ${res.status}`);
    const d = await res.json();
    const rate = Number(d.promedio);
    if (!valid(rate)) throw new Error('dolarapi: tasa no válida');
    return { rate, date: String(d.fechaActualizacion ?? '').slice(0, 10) };
  };
  const [usd, eur] = await Promise.all([get('dolares'), get('euros')]);
  return { usd, eur };
}

async function fromBcv() {
  const res = await fetch('https://www.bcv.org.ve/', { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`bcv ${res.status}`);
  const html = await res.text();
  // <div id="dolar"> … <strong> 938,40370000 </strong>
  const pick = (id) => {
    const m = html.match(new RegExp(`id="${id}"[\\s\\S]{0,800}?<strong[^>]*>\\s*([\\d.,]+)\\s*</strong>`));
    const rate = m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : NaN;
    if (!valid(rate)) throw new Error(`bcv: no se encontró ${id}`);
    return rate;
  };
  const date = (html.match(/property="dc:date"[^>]*content="(\d{4}-\d{2}-\d{2})/) || [])[1] ?? '';
  return { usd: { rate: pick('dolar'), date }, eur: { rate: pick('euro'), date } };
}

/** Descarga las tasas del día (primero DolarApi, si falla la web del BCV). */
export async function fetchRates() {
  try {
    return await fromDolarApi();
  } catch (err) {
    console.warn('Tasas: DolarApi no respondió, se usa la web del BCV:', err.message);
    return await fromBcv();
  }
}

let memory = null; // { at, data }
let inflight = null;

/**
 * Tasas vigentes: { usd: { rate, date, fetchedAt }, eur: {…} } o null si nunca se pudieron obtener.
 * Si la descarga falla, se siguen usando las últimas guardadas.
 */
export async function getRates(q) {
  if (process.env.TURNITO_FAKE_RATES) {
    // Para las pruebas automáticas: "usd,eur", p. ej. "100,110".
    const [usd, eur] = process.env.TURNITO_FAKE_RATES.split(',').map(Number);
    const now = Date.now();
    return { usd: { rate: usd, date: '', fetchedAt: now }, eur: { rate: eur, date: '', fetchedAt: now } };
  }
  if (memory && Date.now() - memory.at < MEMORY_MS) return memory.data;
  const rows = await q('SELECT code, rate, valid_date, fetched_at FROM fx_rates');
  const saved = Object.fromEntries(rows.map((r) => [r.code, { rate: r.rate, date: r.valid_date, fetchedAt: r.fetched_at }]));
  const data = saved.usd && saved.eur ? saved : null;
  const fresh = data && Date.now() - Math.min(data.usd.fetchedAt, data.eur.fetchedAt) < REFRESH_MS;
  memory = { at: Date.now(), data };
  if (fresh) return data;
  if (data) {
    // Hay una tasa guardada: se responde ya con ella y se actualiza aparte, sin hacer esperar al cliente.
    waitUntil(refresh(q).catch(() => {}));
    return data;
  }
  return refresh(q); // primera vez: no hay otra que esperar
}

/** Busca la tasa del día y la guarda. Si falla, se queda la última guardada. */
function refresh(q) {
  inflight ??= (async () => {
    try {
      const got = await fetchRates();
      const now = Date.now();
      for (const code of ['usd', 'eur']) {
        await q(
          `INSERT INTO fx_rates (code, rate, valid_date, fetched_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (code) DO UPDATE SET rate = EXCLUDED.rate, valid_date = EXCLUDED.valid_date, fetched_at = EXCLUDED.fetched_at`,
          [code, got[code].rate, got[code].date, now],
        );
      }
      const data = { usd: { ...got.usd, fetchedAt: now }, eur: { ...got.eur, fetchedAt: now } };
      memory = { at: now, data };
      return data;
    } catch (err) {
      console.error('Tasas: no se pudieron actualizar; se usan las últimas guardadas.', err.message);
      return memory?.data ?? null;
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}
