export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
// Mudanza desde turnito-eta.vercel.app (ver mudanza.js): guarda lo que trajo el enlace y limpia el «#».
(() => {
  const m = location.hash.match(/^#mudanza=(.+)$/);
  if (!m) return;
  let h = '';
  try {
    const { d = {}, h: hash = '' } = JSON.parse(decodeURIComponent(m[1]));
    h = typeof hash === 'string' && hash.startsWith('#') && !hash.startsWith('#mudanza') ? hash : '';
    const str = (v) => typeof v === 'string' && v.length < 4000;
    if (str(d['turnito:citas'])) {
      const came = JSON.parse(d['turnito:citas']);
      const mine = JSON.parse(localStorage.getItem('turnito:citas') || '[]');
      const all = [...mine, ...(Array.isArray(came) ? came : [])].filter((c) => typeof c === 'string' && c.length <= 40);
      localStorage.setItem('turnito:citas', JSON.stringify([...new Set(all)].slice(0, 50)));
    }
    for (const k of ['turnito:cliente', 'turnito:tema', 'turnito:voz-habla']) {
      if (str(d[k]) && localStorage.getItem(k) == null) localStorage.setItem(k, d[k]);
    }
  } catch {}
  history.replaceState(null, '', location.pathname + location.search + h);
})();

export const params = new URLSearchParams(location.search);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body ?? {});
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new Error('Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Algo salió mal. Intenta de nuevo.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export function money(n, biz) {
  return new Intl.NumberFormat(biz.locale, {
    style: 'currency',
    currency: biz.currency,
    currencyDisplay: 'narrowSymbol', // "$12" en vez de "USD 12"
    maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
  }).format(n);
}

/** Bolívares como se escriben en Venezuela: "Bs. 1.234,50". */
export const bs = (n) => `Bs. ${new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** Precio en la moneda del negocio y, si tiene tasa del día, su equivalente en bolívares (HTML). */
export function priceHtml(n, biz, { block = false } = {}) {
  const main = esc(money(n, biz));
  if (!biz.usdRate) return main;
  return `${main}${block ? '<br>' : ' '}<span class="bs">≈ ${esc(bs(n * biz.usdRate))}</span>`;
}

/** Lo mismo en texto plano (para mensajes de WhatsApp, títulos…). */
export const priceText = (n, biz) => (biz.usdRate ? `${money(n, biz)} (≈ ${bs(n * biz.usdRate)})` : money(n, biz));

/** "16:30" → "4:30 pm" en países que hablan con reloj de 12 horas. */
export function fmtTime(hhmm, biz) {
  if (!biz?.clock12) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** Lee "98,50", "1.234,50" o "98.5" como número. */
export function parseDecimal(s) {
  const t = String(s ?? '').trim().replace(/\s/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : NaN;
}

/** "hace 2 h", "hoy", "28/11" — para indicar de cuándo es la tasa. */
export function since(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    const h = d.getHours();
    return `hoy ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  }
  return d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit' });
}

/** Ejemplo de celular según el país, para los placeholders. */
export const phoneExample = (biz) => (biz?.country === 'VE' ? '0414-1234567' : '');

export function duration(min) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const asDate = (d) => new Date(`${d}T12:00:00Z`);
export const longDate = (d) =>
  new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(asDate(d));
/** Igual que longDate pero con mayúscula inicial, para títulos. */
export const titleDate = (d) => {
  const s = longDate(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const shortWeekday = (d) =>
  new Intl.DateTimeFormat('es', { weekday: 'short', timeZone: 'UTC' }).format(asDate(d)).replace('.', '');
export const dayNum = (d) => Number(d.slice(8, 10));
export const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** "Hoy" en la zona horaria del negocio. */
export function todayIn(tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(d, n) {
  const x = asDate(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

export const waLink = (phone, msg) => `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;

const SKIP = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'y', '&', 'the']);
export function initials(name) {
  return String(name)
    .split(/\s+/)
    .filter((w) => w && !SKIP.has(w.toLowerCase()))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '·';
}

/** Color estable a partir del nombre, para avatares y portadas. */
export function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
// Colores de la marca para los avatares sin foto (todos con buen contraste para letras blancas).
const AVATAR_COLORS = ['#2a1458', '#c8461a', '#0a7a6e', '#5b2ea6', '#c2365c', '#a85d00', '#1f6f8b']; // todos con contraste 4.5+ con letra blanca
export const avatarStyle = (name) => `background:${AVATAR_COLORS[hue(name) % AVATAR_COLORS.length]}`;

/** Avatar del negocio: su foto de perfil o, si no tiene, sus iniciales sobre un color. */
// eager: para lo que se ve nada más abrir (portada y perfil de la página del negocio) — carga con prioridad.
const imgAttrs = (eager) => (eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" decoding="async"');

export function avatarHtml(b, cls = '', { eager = false } = {}) {
  return b.avatarUrl
    ? `<div class="avatar has-photo ${cls}"><img src="${esc(b.avatarUrl)}" alt="" ${imgAttrs(eager)}></div>`
    : `<div class="avatar ${cls}" style="${avatarStyle(b.name)}">${esc(initials(b.name))}</div>`;
}

/** Portada: la foto del negocio o, si no tiene, un degradado con sus colores. */
export function coverHtml(b, cls = 'biz-cover', inner = '', { eager = false } = {}) {
  return b.bannerUrl
    ? `<div class="${cls} has-photo"><img class="cover-img" src="${esc(b.bannerUrl)}" alt="" ${imgAttrs(eager)}>${inner}</div>`
    : `<div class="${cls}" style="${coverStyle(b.name)}">${inner}</div>`;
}

/**
 * Reduce y comprime una foto en el navegador antes de subirla (rápido aunque los datos sean lentos).
 * square: recorta un cuadrado centrado (foto de perfil). Devuelve { blob, width, height }.
 */
export async function compressImage(file, { maxSide = 1600, square = false, quality = 0.82 } = {}) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('No pudimos leer esa imagen. Prueba con una foto JPG o PNG.');
  }
  let sx = 0;
  let sy = 0;
  let sw = bmp.width;
  let sh = bmp.height;
  if (square) {
    const side = Math.min(sw, sh);
    sx = (sw - side) / 2;
    sy = (sh - side) / 2;
    sw = sh = side;
  }
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, width, height);
  bmp.close?.();
  const toBlob = (type, q) => new Promise((r) => canvas.toBlob(r, type, q));
  let blob = await toBlob('image/webp', quality);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.85); // navegadores sin WebP
  if (!blob) throw new Error('No pudimos procesar esa imagen.');
  return { blob, width, height };
}

/** Sube una foto ya comprimida. kind: avatar | banner | gallery. */
export async function uploadImage(kind, { blob, width, height }) {
  let res;
  try {
    res = await fetch(`/api/my/images?kind=${kind}&w=${width}&h=${height}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': blob.type },
      body: blob,
    });
  } catch {
    throw new Error('Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo subir la foto.');
  return data;
}
// Portadas sin foto: degradados suaves con los tonos de la marca.
const COVER_GRADIENTS = [
  ['#ffd9cc', '#ffc23d'], ['#efe2ff', '#ffb8a3'], ['#c9f2ea', '#fff1cf'],
  ['#ffe0a3', '#ff9c7d'], ['#d9ccf5', '#9be3d6'], ['#ffe8df', '#e4d6ff'],
];
export const coverStyle = (name) => {
  const [a, b] = COVER_GRADIENTS[hue(name) % COVER_GRADIENTS.length];
  return `background:linear-gradient(135deg, ${a}, ${b})`;
};

let toastTimer;
export function toast(msg, kind = '') {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 3200);
}

// ---------- Movimiento ----------

export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const ARROW =
  '<svg class="arrow" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8h10m-4-4 4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const CHECK =
  '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Cualquier elemento con clase "reveal" aparece suavemente al entrar en pantalla.
 *  Con "reducir movimiento" el CSS lo convierte en un simple fundido. */
const revealObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const el = entry.target;
            revealObserver.unobserve(el);
            el.classList.add('is-visible');
            // Al terminar, quitamos la clase para que no interfiera con los efectos hover.
            const done = (e) => {
              if (e.target !== el) return;
              el.removeEventListener('transitionend', done);
              el.classList.remove('reveal', 'is-visible', 'from-left', 'from-right', 'zoom');
              el.style.removeProperty('--i');
            };
            el.addEventListener('transitionend', done);
          }
        },
        { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
      )
    : null;

function scanReveals() {
  for (const el of document.querySelectorAll('.reveal:not([data-rv])')) {
    el.dataset.rv = '';
    if (revealObserver) revealObserver.observe(el);
    else el.classList.remove('reveal');
  }
}
let scanQueued = false;
new MutationObserver(() => {
  if (scanQueued) return;
  scanQueued = true;
  requestAnimationFrame(() => {
    scanQueued = false;
    scanReveals();
  });
}).observe(document.documentElement, { childList: true, subtree: true });
scanReveals();

// Efecto de onda en botones al pulsar.
document.addEventListener('pointerdown', (e) => {
  if (reduceMotion) return;
  const btn = e.target.closest('.btn, .slot, .day, .chip, .svc, .tab');
  if (!btn || btn.disabled) return;
  const r = btn.getBoundingClientRect();
  const size = Math.max(r.width, r.height);
  const wave = document.createElement('span');
  wave.className = 'ripple';
  wave.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
  btn.append(wave);
  wave.addEventListener('animationend', () => wave.remove());
});

// Sombra en la cabecera al bajar.
const header = document.querySelector('.top');
if (header) {
  const onScroll = () => header.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

/** Anima un número de 0 hasta "to". */
export function countUp(el, to, format = (n) => String(Math.round(n))) {
  if (!to) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const dur = 700;
  const tick = (now) => {
    const t = Math.min(1, (now - start) / dur);
    el.textContent = format(to * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Lluvia breve de confeti, para celebrar una reserva. */
export function confetti() {
  if (reduceMotion) return;
  const colors = ['#ff5a36', '#ffc23d', '#14b8a6', '#2a1458', '#ff9c7d', '#7c4ddb'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('span');
    p.className = 'confetti';
    const angle = Math.random() * Math.PI * 2;
    const dist = 140 + Math.random() * 220;
    p.style.cssText = `background:${colors[i % colors.length]};--x:${Math.cos(angle) * dist}px;--y:${Math.sin(angle) * dist + 160}px;--rot:${Math.random() * 720 - 360}deg;animation-delay:${Math.random() * 120}ms`;
    document.body.append(p);
    p.addEventListener('animationend', () => p.remove());
  }
}

/** Tarjetas "fantasma" mientras carga. */
export const skeletonCards = (n = 6) =>
  Array.from(
    { length: n },
    () => `<div class="skel-card"><div class="skel skel-cover"></div><div class="skel skel-line h20 w60"></div><div class="skel skel-line w80"></div><div class="skel skel-line w40"></div></div>`,
  ).join('');

/** Pone un botón en estado "cargando" y devuelve la función para restaurarlo. */
export function busy(btn) {
  btn.disabled = true;
  btn.classList.add('is-loading');
  return () => {
    btn.disabled = false;
    btn.classList.remove('is-loading');
  };
}

export async function renderNav() {
  const nav = $('#nav');
  let me = { user: null };
  try {
    me = await api('/api/me');
  } catch {}
  if (nav) {
    nav.innerHTML = me.user
      ? `<a class="link nav-mis-citas" href="/mis-citas">Mis citas</a><a class="btn btn-sm" href="/panel">Mi panel</a>`
      : `<a class="link nav-mis-citas" href="/mis-citas">Mis citas</a><a class="link" href="/entrar">Entrar</a><a class="btn btn-sm" href="/entrar?registro=1">Registra tu negocio ${ARROW}</a>`;
  }
  return me;
}

/**
 * Pone en la página los colores que eligió el negocio. style: "" (Vení claro), "rojo", "rojo-oscuro"…
 * (ver lib/pages.js). Igual que el servidor: Vení con fondo claro no lleva atributos.
 */
export function applyStyle(style = '') {
  const dark = style.endsWith('-oscuro');
  const color = (dark ? style.slice(0, -'-oscuro'.length) : style) || 'veni';
  const body = document.body;
  if (color === 'veni' && !dark) delete body.dataset.estilo;
  else body.dataset.estilo = color;
  if (dark) body.dataset.modo = 'oscuro';
  else delete body.dataset.modo;
}

/** «★ 4.8 (12)» para la lista y la cabecera del negocio. rating: { avg, count } o null. */
export function ratingHtml(rating, { long = false } = {}) {
  if (!rating?.count) return '';
  const avg = rating.avg.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const n = long ? `${rating.count} ${rating.count === 1 ? 'reseña' : 'reseñas'}` : rating.count;
  return `<span class="rating" aria-label="${avg} de 5 estrellas, ${rating.count} ${rating.count === 1 ? 'reseña' : 'reseñas'}"><b>★ ${avg}</b> <span>(${n})</span></span>`;
}

/** Cinco estrellas llenas o vacías (solo para ver). */
export const starsText = (n) => `<span class="stars" aria-label="${n} de 5 estrellas">${'★'.repeat(n)}<span class="stars-off">${'★'.repeat(5 - n)}</span></span>`;

// «Mis citas» sin cuenta: los códigos de las citas agendadas (o abiertas) desde este teléfono.
const MY_KEY = 'turnito:citas';
const MY_MAX = 50;
export function myCodes() {
  try {
    const list = JSON.parse(localStorage.getItem(MY_KEY) || '[]');
    return Array.isArray(list) ? list.filter((c) => typeof c === 'string').slice(0, MY_MAX) : [];
  } catch {
    return [];
  }
}
export function rememberCode(code) {
  if (!code) return;
  try {
    localStorage.setItem(MY_KEY, JSON.stringify([code, ...myCodes().filter((c) => c !== code)].slice(0, MY_MAX)));
  } catch {} // sin almacenamiento (modo privado): la cita igual queda en su enlace
}
export function forgetCode(code) {
  try {
    localStorage.setItem(MY_KEY, JSON.stringify(myCodes().filter((c) => c !== code)));
  } catch {}
}

/** Enlace para volver a agendar lo mismo (negocio, servicio y, si había, la misma persona). */
export function rebookUrl(a) {
  const p = new URLSearchParams({ s: a.business.slug });
  if (a.serviceId) p.set('servicio', a.serviceId);
  if (a.staffId) p.set('con', a.staffId);
  return `/negocio?${p}`;
}

/** Celular venezolano bonito: 04141234567 → 0414-1234567. */
export const vePhone = (p) => String(p || '').replace(/^(\d{4})(\d{7})$/, '$1-$2');

/**
 * Dentro de la app de Android: si la versión es vieja, pide actualizar.
 * Bajo la mínima, pantalla que no se puede cerrar; bajo la última, un aviso que se puede dejar para después.
 */
(function appUpdateGate() {
  if (!window.Capacitor?.isNativePlatform?.()) return;
  const mine = Number(navigator.userAgent.match(/VeniApp\/(\d+)/)?.[1] || 4); // 1.3 o antes no lo dicen
  fetch('/api/app-version')
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (!v || mine >= v.latest) return;
      const must = mine < v.min;
      if (!must) {
        try {
          if (localStorage.getItem('turnito:actualizar') === new Date().toISOString().slice(0, 10)) return;
        } catch {}
      }
      const el = document.createElement('div');
      el.className = `app-update ${must ? 'must' : ''}`;
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'app-update-title');
      el.innerHTML = `
        <div class="app-update-card">
          <div class="app-update-ico" aria-hidden="true">↻</div>
          <h2 id="app-update-title">${must ? 'Actualiza Vení para seguir' : 'Hay una versión nueva de Vení'}</h2>
          <p>${must ? 'Esta versión de la app ya no funciona bien. Descarga la nueva (' : 'Trae mejoras y arreglos. Descarga la versión '}<b>${v.name}</b>${must ? '): se instala encima y no pierdes nada.' : '; se instala encima y no pierdes nada.'}</p>
          <ol class="app-update-steps">
            <li>Toca <b>Descargar</b>.</li>
            <li>Abre el archivo descargado y toca <b>Instalar</b> (si Android pregunta, permite instalar desde tu navegador).</li>
            <li>Vuelve a abrir Vení.</li>
          </ol>
          <a class="btn btn-block" href="${v.url}" target="_blank" rel="noopener">Descargar Vení ${v.name}</a>
          ${must ? '' : '<button type="button" class="btn btn-ghost btn-block" data-later>Más tarde</button>'}
        </div>`;
      document.body.append(el);
      if (must) document.documentElement.style.overflow = 'hidden';
      el.querySelector('[data-later]')?.addEventListener('click', () => {
        try {
          localStorage.setItem('turnito:actualizar', new Date().toISOString().slice(0, 10));
        } catch {}
        el.remove();
      });
    })
    .catch(() => {});
})();

// Aviso de cookies: Vení solo usa la cookie de sesión de los negocios (necesaria), así que es un aviso
// para informar, no un permiso. Se muestra una vez por navegador; en la app no hace falta.
(function cookieNotice() {
  const KEY = 'turnito:cookies';
  try {
    if (window.Capacitor?.isNativePlatform?.() || localStorage.getItem(KEY)) return;
  } catch {
    return;
  }
  const show = () => {
    const bar = document.createElement('div');
    bar.className = 'cookie-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Aviso de cookies');
    bar.innerHTML =
      '<p>Usamos solo las cookies necesarias para que Vení funcione, como mantener abierta la sesión de tu negocio. No usamos cookies de publicidad ni de estadísticas. <a href="/cookies">Política de cookies</a></p>' +
      '<button type="button" class="btn btn-sm">Entendido</button>';
    bar.querySelector('button').addEventListener('click', () => {
      try { localStorage.setItem(KEY, new Date().toISOString().slice(0, 10)); } catch {}
      bar.remove();
    });
    document.body.append(bar);
  };
  if (document.body) show();
  else document.addEventListener('DOMContentLoaded', show);
})();

// Medición de visitas con Vercel Web Analytics: sin cookies y sin datos que identifiquen a nadie.
// Solo en la web publicada (en local o en la app no existe ese script).
(function webAnalytics() {
  if (!/\.vercel\.app$/.test(location.hostname) || window.Capacitor?.isNativePlatform?.()) return;
  if (document.querySelector('script[src="/_vercel/insights/script.js"]')) return;
  window.va = window.va || function (...args) { (window.vaq = window.vaq || []).push(args); };
  const s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  document.head.append(s);
})();
