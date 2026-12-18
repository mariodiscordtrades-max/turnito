import {
  $, $$, api, esc, money, bs, priceHtml, fmtTime, since, parseDecimal, duration, longDate, titleDate, todayIn, addDays, WEEKDAYS,
  waLink, toast, busy, params, countUp, avatarHtml, coverHtml, compressImage, uploadImage,
} from './common.js';
import { parseVoice, yesNo, answerName, pickChoice, spokenTime } from './voz.js';
import { paletteOf, storyImage, posterImage, posterPdf, deliver } from './share-art.js';

const app = $('#app');
const state = { user: null, biz: null, config: null, tab: params.get('tab') || 'agenda', date: null, staff: [], staffFilter: null };
const STATUS_LABEL = { confirmada: 'Confirmada', completada: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió' };

async function init() {
  const [me, config] = await Promise.all([api('/api/me'), api('/api/config')]);
  if (!me.user) {
    localStorage.removeItem('turnito:sesion');
    return location.replace('/entrar');
  }
  localStorage.setItem('turnito:sesion', '1');
  state.user = me.user;
  state.biz = me.business;
  state.config = config;
  try {
    if (me.business?.slug) localStorage.setItem('turnito:miNegocio', me.business.slug); // tus propias visitas no cuentan
  } catch {}

  $('#nav').innerHTML = `<a class="link" href="/">Buscar</a><button class="btn btn-ghost btn-sm" id="logout">Salir</button>`;
  $('#nav').prepend(window.veniTema.button());
  $('#logout').onclick = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
      localStorage.removeItem('turnito:sesion');
      location.href = '/';
    } catch (err) {
      toast(`No se pudo cerrar sesión: ${err.message}`, 'err');
    }
  };

  if (!state.biz) return renderSetup();
  const today = todayIn(state.biz.tz);
  // Desde un aviso de nueva cita: /panel?tab=agenda&fecha=2026-12-12
  const fecha = params.get('fecha');
  state.date = /^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '') ? fecha : today;
  await loadStaff();
  renderShell();
  watchNewBookings();
}

/** Servicios del negocio. Si ya hay una petición en camino se reutiliza (al abrir el panel se piden a la vez). */
let servicesReq = null;
function myServices() {
  servicesReq ??= api('/api/my/services').finally(() => (servicesReq = null));
  return servicesReq;
}

/** Equipo activo (vacío = el negocio no usa profesionales). */
async function loadStaff() {
  try {
    state.staff = (await api('/api/my/staff')).staff;
  } catch {
    state.staff = [];
  }
}
const activeStaff = () => state.staff.filter((s) => s.active);
const staffDoes = (s, serviceId) => !s.serviceIds || s.serviceIds.includes(Number(serviceId));

// Al abrir tu propia página desde el panel se pide una versión nueva (?v=…), así ves al momento lo que acabas
// de cambiar aunque el CDN tenga guardada la anterior. Los enlaces para compartir no cambian.
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href*="/negocio?s="]');
  if (!a) return;
  const url = new URL(a.href, location.href);
  url.searchParams.set('v', Date.now().toString(36));
  a.href = url.toString();
});

/**
 * El panel usa el color que el negocio eligió para su página ("rojo-oscuro" → rojo). Claro u oscuro lo
 * decide el botón ☀️/🌙 del panel, no el fondo de la página pública. Vení no lleva atributo.
 */
function panelStyle(style = '') {
  const color = style.replace(/-oscuro$/, '') || 'veni';
  if (color === 'veni') delete document.body.dataset.estilo;
  else document.body.dataset.estilo = color;
}

// ---------- Primer paso: crear el negocio ----------

function renderSetup() {
  app.innerHTML = `
    <div class="form-card" style="margin:0 auto">
      <h1>Hola, ${esc(state.user.name.split(' ')[0])} 👋</h1>
      <p class="muted">Cuéntanos de tu negocio. Podrás cambiar todo después.</p>
      <div class="card">${businessForm({ country: state.config.defaultCountry, capacity: 1, paymentMethods: [] })}</div>
    </div>`;
  bindBusinessForm(true);
}

function businessForm(b) {
  const opts = (obj, sel, label = (v) => v) =>
    Object.entries(obj)
      .map(([k, v]) => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(label(v))}</option>`)
      .join('');
  return `
    <form id="biz-form" novalidate>
      <div id="biz-error"></div>
      <div class="field"><label for="b-name">Nombre del negocio</label><input id="b-name" name="name" value="${esc(b.name || '')}" required></div>
      <div class="field-row">
        <div class="field"><label for="b-cat">Categoría</label><select id="b-cat" name="category">${opts(state.config.categories, b.category)}</select></div>
        <div class="field"><label for="b-country">País</label><select id="b-country" name="country">${opts(state.config.countries, b.country, (c) => c.name)}</select></div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="b-city">Ciudad</label>
          <input id="b-city" name="city" value="${esc(b.city || '')}" list="b-cities" autocomplete="off" required>
          <datalist id="b-cities"></datalist>
        </div>
        <div class="field"><label for="b-address">Dirección</label><input id="b-address" name="address" value="${esc(b.address || '')}" placeholder="Av., calle, sector o centro comercial"></div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="b-wa">WhatsApp del negocio</label>
          <div id="wa-field"></div>
        </div>
        <div class="field">
          <label for="b-cap">¿Cuántos clientes atiendes a la vez?</label>
          <input id="b-cap" name="capacity" type="number" min="1" max="20" value="${esc(b.capacity ?? 1)}">
          <div class="hint">${state.staff?.some((s) => s.active) ? 'Ya usas la pestaña Equipo: cada persona atiende a un cliente a la vez, así que este número no se usa.' : 'Por ejemplo, el número de sillas o profesionales. Si quieres que elijan con quién, usa la pestaña Equipo.'}</div>
        </div>
      </div>
      <div class="field"><label for="b-desc">Descripción</label><textarea id="b-desc" name="description" maxlength="600" placeholder="¿Qué te hace especial?">${esc(b.description || '')}</textarea></div>
      ${stylePicker(b.style || '')}
      <div class="field">
        <label>Formas de pago que aceptas</label>
        <div class="check-grid" id="pay-box"></div>
      </div>
      <div class="field">
        <label for="b-paynotes">Indicaciones de pago <span class="muted">(opcional)</span></label>
        <textarea id="b-paynotes" name="paymentNotes" maxlength="300" rows="2" placeholder="Ej.: Pago Móvil: Banesco, 0414-1234567, V-12.345.678. Abono del 50 % para confirmar.">${esc(b.paymentNotes || '')}</textarea>
        <div class="hint">Se muestra en tu página y en la confirmación de cada cita.</div>
      </div>
      <button class="btn" type="submit">${b.slug ? 'Guardar cambios' : 'Crear mi página'}</button>
    </form>`;
}

/**
 * Estilo de la página pública: un color y un fondo claro u oscuro. Se guarda como "rojo" o "rojo-oscuro"
 * ("" = Vení con fondo claro). Las muestras cambian al elegir el fondo.
 */
function stylePicker(sel) {
  const colors = state.config.colors;
  if (!colors) return '';
  const dark = sel.endsWith('-oscuro');
  const current = (dark ? sel.slice(0, -'-oscuro'.length) : sel) || 'veni';
  const sw = (list, cls) => `<span class="estilo-sw ${cls}" aria-hidden="true">${list.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span>`;
  const items = Object.entries(colors)
    .map(
      ([k, c]) => `<label class="estilo">
        <input type="radio" name="style" value="${esc(k)}" ${k === current ? 'checked' : ''}>
        ${sw(c.claro, 'sw-claro')}${sw(c.oscuro, 'sw-oscuro')}
        <span>${esc(c.label)}</span>
      </label>`,
    )
    .join('');
  return `<div class="field">
    <label>Estilo de tu página</label>
    <div class="seg estilo-modo" role="radiogroup" aria-label="Fondo de tu página">
      <label><input type="radio" name="modo" value="claro" ${dark ? '' : 'checked'}> ☀️ Fondo claro</label>
      <label><input type="radio" name="modo" value="oscuro" ${dark ? 'checked' : ''}> 🌙 Fondo oscuro</label>
    </div>
    <div class="estilos ${dark ? 'oscuro' : ''}" role="radiogroup" aria-label="Color de tu página">${items}</div>
    <div class="hint">Los colores con los que tus clientes ven tu página al reservar. Puedes cambiarlo cuando quieras.</div>
  </div>`;
}

/** Número guardado (584141234567) como lo escribiría el dueño: 0414-1234567 en Venezuela. */
function localPhone(full, country) {
  if (!full) return '';
  const p = state.config.countries[country]?.prefix || '';
  if (!full.startsWith(p)) return `+${full}`;
  const local = full.slice(p.length);
  return country === 'VE' ? `0${local.slice(0, 3)}-${local.slice(3)}` : local;
}

/** Partes del formulario que dependen del país: WhatsApp, ciudades sugeridas y formas de pago. */
function renderCountryFields(form, country, values) {
  const c = state.config.countries[country];
  $('#wa-field').innerHTML =
    country === 'VE'
      ? `<input id="b-wa" name="whatsapp" type="tel" placeholder="0414-1234567" value="${esc(values.whatsapp)}" required>`
      : `<div class="phone-input"><span>+${esc(c.prefix)}</span><input id="b-wa" name="whatsapp" type="tel" value="${esc(values.whatsapp)}" required></div>`;
  $('#b-cities').innerHTML = (state.config.cities[country] ?? []).map((n) => `<option value="${esc(n)}">`).join('');
  const options = state.config.paymentMethods[country] ?? state.config.paymentMethods.default;
  $('#pay-box').innerHTML = Object.entries(options)
    .map(([k, label]) => `<label><input type="checkbox" name="pay" value="${esc(k)}" ${values.pay.includes(k) ? 'checked' : ''}> ${esc(label)}</label>`)
    .join('');
}

function bindBusinessForm(isNew) {
  const form = $('#biz-form');
  const b = isNew ? {} : state.biz;
  renderCountryFields(form, form.country.value, {
    whatsapp: localPhone(b.whatsapp, form.country.value),
    pay: (b.paymentMethods ?? []).map((p) => p.key),
  });
  form.country.onchange = () =>
    renderCountryFields(form, form.country.value, {
      whatsapp: form.whatsapp.value,
      pay: $$('input[name=pay]:checked', form).map((i) => i.value),
    });
  // Al cambiar el fondo, las muestras de colores se ven con ese fondo.
  for (const r of $$('input[name=modo]', form)) r.onchange = () => $('.estilos', form)?.classList.toggle('oscuro', form.modo.value === 'oscuro');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      delete data.pay;
      if (data.style != null) data.style = data.modo === 'oscuro' ? `${data.style}-oscuro` : data.style === 'veni' ? '' : data.style;
      delete data.modo;
      const paymentMethods = $$('input[name=pay]:checked', form).map((i) => i.value);
      const { business } = await api('/api/my/business', {
        method: 'POST',
        body: { ...data, capacity: Number(data.capacity), paymentMethods },
      });
      state.biz = business;
      if (isNew) {
        state.date = todayIn(business.tz);
        state.tab = 'servicios';
        renderShell();
        toast('¡Página creada! Ahora agrega tus servicios.');
      } else {
        renderShell();
        toast('Cambios guardados');
      }
    } catch (err) {
      $('#biz-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
      btn.disabled = false;
    }
  };
}

// ---------- Estructura del panel ----------

const TABS = [['agenda', 'Agenda'], ['clientes', 'Clientes'], ['resenas', 'Reseñas'], ['resumen', 'Resumen'], ['servicios', 'Servicios'], ['horario', 'Horario'], ['equipo', 'Equipo'], ['fotos', 'Fotos'], ['perfil', 'Perfil'], ['plan', 'Mi plan']];
// Pestañas que trae el plan Pro: con el Básico muestran qué ganan al cambiarse.
const PRO_TABS = { clientes: 'Fichas de tus clientes con su historial y tus notas', resumen: 'Estadísticas de tus citas, ingresos y de dónde llegan tus visitas' };
const isPro = () => state.biz.plan?.limits.pro !== false;

// Iconos de trazo (heredan el color del texto).
const svg = (paths) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const ICON = {
  agenda: svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  servicios: svg('<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.6 8.6 20 18M8.6 15.4 20 6"/>'),
  horario: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  fotos: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>'),
  perfil: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
  clientes: svg('<path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.6-1.9 1.9-3 3.5-3s2.9 1.1 3.5 3M15 10h3M15 14h3"/>'),
  resumen: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  resenas: svg('<path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>'),
  equipo: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 14.6c2.5.2 4.2 2 5 4.9"/>'),
  bell: svg('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  plan: svg('<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>'),
  video: svg('<rect x="3" y="5" width="13" height="14" rx="3"/><path d="m16 10 5-3v10l-5-3"/>'),
  copy: svg('<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  external: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  rate: svg('<path d="M7 4v16M7 4 4 7M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3"/>'),
};

/** ¿La tasa es de hoy (hora de Venezuela del navegador)? */
const rateIsToday = (ms) => ms && new Date(ms).toDateString() === new Date().toDateString();

const RATE_NAMES = { manual: 'Mi tasa', bcv_usd: 'Dólar BCV', bcv_eur: 'Euro BCV' };

function rateChip(b) {
  const auto = b.rateMode !== 'manual';
  const fallback = auto && b.rateSource === 'tasa del negocio'; // el BCV no respondió: se usa la del dueño
  const stale = b.usdRate && !auto && !rateIsToday(b.usdRateAt);
  const when = !b.usdRate
    ? auto ? 'No pudimos consultar el BCV. Intenta más tarde.' : 'Ponla para mostrar precios en Bs.'
    : auto && !fallback
      ? 'Oficial · se actualiza sola'
      : stale ? `Es del ${esc(since(b.usdRateAt))} · actualízala` : `Actualizada ${esc(since(b.usdRateAt))}`;
  return `<div class="rate-chip ${b.usdRate ? '' : 'empty'} ${stale ? 'stale' : ''}" id="rate-box">
    <span class="rate-ico">${ICON.rate}</span>
    <div class="rate-text">
      <span class="rate-label">Tasa del día · ${esc(RATE_NAMES[b.rateMode] ?? 'Mi tasa')}</span>
      <b>${b.usdRate ? `${esc(bs(b.usdRate))} <small>por ${b.rateMode === 'bcv_eur' ? '€' : '$'}</small>` : 'Sin definir'}</b>
      <span class="rate-when">${when}</span>
    </div>
    <button class="pill-btn" type="button" id="rate-edit">${b.usdRate || auto ? 'Cambiar' : 'Poner tasa'}</button>
  </div>`;
}

/** Ventana para elegir la tasa: dólar BCV, euro BCV o la que escribe el dueño. */
async function openRatePicker() {
  const b = state.biz;
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = `
    <form class="card modal-card rate-picker" novalidate role="dialog" aria-modal="true" aria-labelledby="rate-title">
      <h3 id="rate-title" style="margin:0">¿Qué tasa usas?</h3>
      <p class="muted small" style="margin:4px 0 14px">Tus precios siguen en dólares. La tasa solo calcula cuánto es en bolívares.</p>
      <div class="rate-options">
        <label class="rate-opt"><input type="radio" name="mode" value="bcv_usd" ${b.rateMode === 'bcv_usd' ? 'checked' : ''}>
          <span><b>Dólar BCV</b><small>Tasa oficial del día, se actualiza sola</small></span><em id="r-usd">…</em></label>
        <label class="rate-opt"><input type="radio" name="mode" value="bcv_eur" ${b.rateMode === 'bcv_eur' ? 'checked' : ''}>
          <span><b>Euro BCV</b><small>Para quienes cobran con la tasa del euro</small></span><em id="r-eur">…</em></label>
        <label class="rate-opt"><input type="radio" name="mode" value="manual" ${b.rateMode === 'manual' ? 'checked' : ''}>
          <span><b>Mi propia tasa</b><small>La escribes tú y la cambias cuando quieras</small></span></label>
      </div>
      <div class="field rate-manual" ${b.rateMode === 'manual' ? '' : 'hidden'}>
        <label for="rate">Bs. por cada $</label>
        <input id="rate" name="rate" inputmode="decimal" placeholder="Ej. 98,50" value="${b.manualRate ? esc(String(b.manualRate).replace('.', ',')) : ''}" autocomplete="off">
        <div class="hint">Déjala vacía para mostrar tus precios solo en $.</div>
      </div>
      <p class="hint" id="r-date"></p>
      <div class="actions" style="justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-close>Cancelar</button>
        <button type="submit" class="btn">Guardar</button>
      </div>
    </form>`;
  document.body.append(modal);
  document.body.style.overflow = 'hidden';
  const form = modal.querySelector('form');
  const close = () => {
    modal.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) close();
  });
  form.onchange = () => {
    const manual = form.mode.value === 'manual';
    modal.querySelector('.rate-manual').hidden = !manual;
    if (manual) form.rate.focus();
  };
  api('/api/rates')
    .then((r) => {
      modal.querySelector('#r-usd').textContent = r.usd ? bs(r.usd) : 'no disponible';
      modal.querySelector('#r-eur').textContent = r.eur ? bs(r.eur) : 'no disponible';
      if (r.date) modal.querySelector('#r-date').textContent = `Tasas oficiales del BCV para el ${longDate(r.date)}.`;
    })
    .catch(() => {});

  form.onsubmit = async (e) => {
    e.preventDefault();
    const mode = form.mode.value;
    const body = { mode };
    if (mode === 'manual') {
      const rate = parseDecimal(form.rate.value);
      if (Number.isNaN(rate)) return toast('Escribe la tasa como un número, por ejemplo 98,50', 'err');
      body.rate = rate;
    }
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const { business } = await api('/api/my/rate', { method: 'PUT', body });
      state.biz = business;
      close();
      toast(
        mode === 'manual'
          ? body.rate ? 'Tasa guardada: tus precios ya muestran el equivalente en Bs.' : 'Tasa borrada: tus precios se muestran solo en $.'
          : `Listo: usarás el ${RATE_NAMES[mode].toLowerCase()} y se actualizará solo cada día.`,
      );
      $('#rate-box').outerHTML = rateChip(business);
      bindRate();
      if (state.tab === 'agenda') renderTab(); // los ingresos en Bs. dependen de la tasa
    } catch (err) {
      btn.disabled = false;
      toast(err.message, 'err');
    }
  };
}

function bindRate() {
  $('#rate-edit')?.addEventListener('click', openRatePicker);
}

function renderShell() {
  const b = state.biz;
  panelStyle(b.style);
  const link = `${location.origin}/negocio?s=${encodeURIComponent(b.slug)}`;
  const shortLink = link.replace(/^https?:\/\//, '');
  app.innerHTML = `
    <header class="ph load-in">
      ${coverHtml(b, 'ph-cover', '', { eager: true })}
      <div class="ph-body">
        ${avatarHtml(b, 'ph-avatar', { eager: true })}
        <div class="ph-info">
          <h1>${esc(b.name)}</h1>
          <p class="ph-meta">${esc(b.categoryLabel)} · ${esc(b.city)}</p>
        </div>
        <a class="btn btn-sm ph-view" href="${esc(link)}" target="_blank" rel="noopener">Ver mi página ${ICON.external}</a>
      </div>
      <div class="ph-bar">
        <div class="share-pill">
          <span class="share-label">Tu enlace</span>
          <span class="share-url" title="${esc(link)}">${esc(shortLink)}</span>
          <button class="pill-btn" type="button" id="copy-link">${ICON.copy}<span>Copiar</span></button>
        </div>
        ${b.bolivares ? rateChip(b) : ''}
      </div>
    </header>
    ${planBannerHtml(b.plan)}
    <div id="no-svc"></div>
    <nav class="ptabs" role="tablist">${TABS.map(
      ([k, l]) => `<button class="ptab ${k === state.tab ? 'on' : ''}" data-tab="${k}" role="tab" aria-selected="${k === state.tab}">${ICON[k]}<span>${l}</span>${PRO_TABS[k] && !isPro() ? `<span class="ptab-lock" aria-label="Plan Pro">${ICON.lock}</span>` : ''}</button>`,
    ).join('')}</nav>
    <section id="tab"></section>`;

  bindRate();

  $('#copy-link').onclick = async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(link);
      btn.classList.add('copied');
      btn.innerHTML = `${ICON.check}<span>Copiado</span>`;
      toast('Enlace copiado. Pégalo en tu Instagram o en tu estado de WhatsApp.');
      setTimeout(() => {
        btn.classList.remove('copied');
        btn.innerHTML = `${ICON.copy}<span>Copiar</span>`;
      }, 2200);
    } catch {
      prompt('Copia tu enlace:', link);
    }
  };
  for (const go of $$('[data-go-plan]')) go.onclick = () => openTab('plan');
  for (const t of $$('.ptab')) {
    t.onclick = () => {
      state.tab = t.dataset.tab;
      for (const x of $$('.ptab')) {
        x.classList.toggle('on', x === t);
        x.setAttribute('aria-selected', x === t);
      }
      t.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      history.replaceState(null, '', `?tab=${state.tab}`);
      renderTab();
    };
  }
  checkServices();
  renderTab();
}

async function checkServices() {
  const { services } = await myServices();
  $('#no-svc').innerHTML = services.some((s) => s.active)
    ? ''
    : '<div class="banner"><b>Tu página aún no recibe reservas.</b> Agrega al menos un servicio activo en la pestaña Servicios.</div>';
}

// Cada pestaña recibe un "ticket"; si al terminar de cargar ya no es el vigente
// (el usuario cambió de pestaña o de día), no pinta nada.
let renderTicket = 0;
const stale = (ticket) => ticket !== renderTicket;

/** Cambia de pestaña como si se tocara (p. ej. «Ver planes»). */
function openTab(tab) {
  $(`.ptab[data-tab="${tab}"]`)?.click();
  scrollTo({ top: 0, behavior: 'smooth' });
}

function renderTab() {
  const el = $('#tab');
  const ticket = ++renderTicket;
  el.onsubmit = el.onclick = el.onchange = null; // cada pestaña pone sus propios manejadores
  el.innerHTML = '<div class="spinner"></div>';
  if (PRO_TABS[state.tab] && !isPro()) {
    el.innerHTML = proLockHtml(PRO_TABS[state.tab]);
    el.onclick = (e) => e.target.closest('[data-go-plan]') && openTab('plan');
    return;
  }
  ({ agenda: renderAgenda, clientes: renderClients, resenas: renderReviews, resumen: renderStats, servicios: renderServices, horario: renderHours, equipo: renderTeam, fotos: renderPhotos, perfil: renderProfile, plan: renderPlan })[state.tab]?.(el, ticket)
    ?.catch((err) => {
      if (!stale(ticket)) el.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    });
}

// ---------- Agenda ----------

const WEEK_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const hhmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
/** Lunes de la semana de una fecha. */
const mondayOf = (d) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
/** Minuto actual del día en la zona horaria del negocio. */
function minutesNow(tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]),
  );
  return Number(p.hour) * 60 + Number(p.minute);
}
/** "en 25 min", "en 2 h 10 min". */
function untilText(min) {
  if (min <= 0) return 'ahora';
  if (min < 60) return `en ${min} min`;
  return `en ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

const AG_ICON = {
  citas: ICON.agenda,
  done: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>'),
  money: svg('<path d="M12 3v18M16.5 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7"/>'),
  busy: svg('<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>'),
  clock: ICON.horario,
  share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
};

function dayPill(d, today) {
  const wd = new Date(`${d.date}T12:00:00Z`).getUTCDay();
  const badge = d.blocked ? '<span class="ag-count off">bloq.</span>' : !d.open ? '<span class="ag-count off">cerrado</span>' : d.count ? `<span class="ag-count">${d.count}</span>` : '<span class="ag-count empty">·</span>';
  return `<button type="button" class="ag-day ${d.date === state.date ? 'on' : ''} ${d.date === today ? 'today' : ''} ${d.open && !d.blocked ? '' : 'closed'}" data-date="${d.date}">
    <small>${WEEK_SHORT[wd]}</small><b>${Number(d.date.slice(8))}</b>${badge}</button>`;
}

function statCard(icon, id, label, initial, d, sub = '') {
  return `<div class="stat stat-ico load-in" style="--d:${d}"><span class="stat-icon">${icon}</span><div><b id="${id}">${initial}</b><span>${label}</span>${
    sub ? `<span class="stat-sub">${sub}</span>` : ''
  }</div></div>`;
}

async function renderAgenda(el, ticket) {
  const b = state.biz;
  const today = todayIn(b.tz);
  const [{ appointments: all, blocks: allBlocks = [] }, { days }, { services }] = await Promise.all([
    api(`/api/my/appointments?date=${state.date}`),
    api(`/api/my/appointments/summary?from=${mondayOf(state.date)}&days=7`),
    myServices(),
  ]);
  if (stale(ticket)) return;
  state.activeServices = services.filter((s) => s.active);

  // Con equipo: filtro por profesional (cada uno atiende a una persona a la vez).
  const team = activeStaff();
  if (!team.some((s) => s.id === state.staffFilter)) state.staffFilter = null;
  const filter = state.staffFilter;
  const appointments = filter ? all.filter((a) => a.staffId === filter) : all;
  const blocks = filter ? allBlocks.filter((x) => !x.staffId || x.staffId === filter) : allBlocks;
  const seats = team.length ? (filter ? 1 : team.length) : b.capacity;

  const day = days.find((d) => d.date === state.date) ?? {};
  const live = appointments.filter((a) => a.status !== 'cancelada');
  const counted = live.filter((a) => a.status !== 'no_asistio');
  const done = appointments.filter((a) => a.status === 'completada');
  const expected = counted.reduce((s, a) => s + a.price, 0);
  const isToday = state.date === today;
  const nowMin = isToday ? minutesNow(b.tz) : null;
  // Ocupación: minutos reservados frente a lo que el negocio puede atender ese día.
  const openMin = day.open ? toMinutes(day.close) - toMinutes(day.open) : 0;
  const bookedMin = counted.reduce((s, a) => s + toMinutes(a.end) - toMinutes(a.start), 0);
  const occupancy = openMin ? Math.min(100, Math.round((bookedMin / (openMin * seats)) * 100)) : 0;
  const next = isToday ? appointments.find((a) => a.status === 'confirmada' && toMinutes(a.start) >= nowMin) : null;

  el.innerHTML = `
    <div class="ag-top">
      <div class="ag-week">
        <button type="button" class="pill-btn ag-arrow" data-week="-7" aria-label="Semana anterior">‹</button>
        <div class="ag-days">${days.map((d) => dayPill(d, today)).join('')}</div>
        <button type="button" class="pill-btn ag-arrow" data-week="7" aria-label="Semana siguiente">›</button>
      </div>
      <div class="ag-tools">
        ${isToday ? '' : '<button type="button" class="pill-btn" id="go-today">Hoy</button>'}
        <input type="date" class="ag-date" id="agenda-date" value="${state.date}" aria-label="Ir a una fecha">
        <button type="button" class="btn btn-sm btn-voice" id="voice-appt" title="Dicta la cita con tu voz">${AG_ICON.mic} Dictar cita</button>
        <button type="button" class="btn btn-sm" id="add-appt">${AG_ICON.plus} Agregar cita</button>
      </div>
    </div>

    <h2 class="ag-title">${isToday ? `Hoy <span>· ${esc(longDate(state.date))}</span>` : esc(titleDate(state.date))}</h2>
    ${
      team.length
        ? `<div class="staff-filter" role="group" aria-label="Ver la agenda de">
            <button type="button" class="chip ${filter ? '' : 'on'}" data-staff-filter="">Todos</button>
            ${team.map((s) => `<button type="button" class="chip ${filter === s.id ? 'on' : ''}" data-staff-filter="${s.id}">${esc(s.name)}</button>`).join('')}
          </div>`
        : ''
    }

    <div class="stats stats4">
      ${statCard(AG_ICON.citas, 'st-live', 'citas', '0', 0)}
      ${statCard(AG_ICON.done, 'st-done', 'atendidas', '0', 1)}
      ${statCard(AG_ICON.money, 'st-money', 'ingreso esperado', esc(money(0, b)), 2, b.usdRate && expected ? `≈ ${esc(bs(expected * b.usdRate))}` : '')}
      ${statCard(AG_ICON.busy, 'st-busy', day.open ? 'ocupación del día' : 'cerrado este día', '0 %', 3)}
    </div>

    <div class="ag-grid">
      <div class="ag-main" id="appts">${timelineHtml(appointments, { isToday, nowMin, next, day, b, blocks })}</div>
      <aside class="ag-side">${sideHtml({ isToday, nowMin, next, day, b, team })}</aside>
    </div>`;

  countUp($('#st-live'), live.length);
  countUp($('#st-done'), done.length);
  countUp($('#st-money'), expected, (n) => money(Math.round(n), b));
  countUp($('#st-busy'), occupancy, (n) => `${Math.round(n)} %`);
  $('.ag-day.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  bindPushCard();

  el.onclick = async (e) => {
    const dayBtn = e.target.closest('.ag-day');
    if (dayBtn) return goTo(dayBtn.dataset.date);
    const weekBtn = e.target.closest('[data-week]');
    if (weekBtn) return goTo(addDays(state.date, Number(weekBtn.dataset.week)));
    if (e.target.closest('#go-today')) return goTo(today);
    if (e.target.closest('#voice-appt')) return openVoiceAppointment();
    if (e.target.closest('#add-appt, [data-add]')) return openAddAppointment();
    const tabBtn = e.target.closest('[data-go-tab]');
    if (tabBtn) return $(`.ptab[data-tab="${tabBtn.dataset.goTab}"]`)?.click();
    if (e.target.closest('[data-copy-link]')) return $('#copy-link')?.click();
    if (e.target.closest('[data-poster]')) return openPoster();
    const sf = e.target.closest('[data-staff-filter]');
    if (sf) {
      state.staffFilter = Number(sf.dataset.staffFilter) || null;
      return renderTab();
    }

    const cp = e.target.closest('[data-copy-appt]');
    if (cp) return copyApptLink(cp);

    const dep = e.target.closest('[data-deposit]');
    if (dep) {
      dep.disabled = true;
      try {
        await api(`/api/my/appointments/${dep.dataset.id}/deposit`, { method: 'POST', body: { status: dep.dataset.deposit } });
        toast(dep.dataset.deposit === 'pagado' ? 'Seña confirmada' : 'Seña marcada como pendiente');
        if (!stale(ticket)) renderTab();
      } catch (err) {
        toast(err.message, 'err');
        dep.disabled = false;
      }
      return;
    }

    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    if (btn.dataset.status === 'cancelada' && !confirm('¿Cancelar esta cita? El horario quedará libre.')) return;
    btn.disabled = true;
    try {
      await api(`/api/my/appointments/${btn.dataset.id}`, { method: 'PATCH', body: { status: btn.dataset.status, from: btn.dataset.from } });
      if (!stale(ticket)) renderTab();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      if (err.status === 409 && !stale(ticket)) renderTab(); // muestra el estado actual
    }
  };
  el.onchange = (e) => {
    if (e.target.id === 'agenda-date' && e.target.value) goTo(e.target.value);
  };
}

/** Lista del día con una marca de "Ahora" si es hoy, o un estado vacío que ayude. */
/** Fila gris de un bloqueo dentro de la agenda del día. */
function blockRow(x, b) {
  const when = x.allDay ? 'Todo el día' : `${esc(fmtTime(x.start, b))} – ${esc(fmtTime(x.end, b))}`;
  return `<div class="ag-block">${ICON.lock}<b>${when}</b><span>${esc(x.reason || 'Bloqueado')}${x.staffName ? ` · ${esc(x.staffName)}` : ''}</span>
    <button type="button" class="link-btn" data-go-tab="horario">Ver bloqueos</button></div>`;
}

function timelineHtml(appointments, { isToday, nowMin, next, day, b, blocks = [] }) {
  const fullDay = blocks.some((x) => x.allDay && !x.staffId);
  if (!appointments.length && fullDay) {
    const x = blocks.find((y) => y.allDay && !y.staffId);
    return `<div class="ag-empty reveal zoom"><span class="ag-empty-icon">${ICON.lock}</span><h3>Bloqueaste este día</h3>
      <p>${esc(x.reason || 'Tus clientes no pueden agendar este día.')}</p>
      <div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-go-tab="horario">Ver bloqueos</button></div></div>`;
  }
  if (!appointments.length && !blocks.length) {
    let icon = AG_ICON.citas;
    let title = 'Aún no hay citas para este día';
    let text = 'Cuando un cliente agende desde tu página, aparecerá aquí al instante.';
    let actions = `<button type="button" class="btn btn-sm" data-add>${AG_ICON.plus} Agregar una cita</button>
      <button type="button" class="btn btn-ghost btn-sm" data-copy-link>Copiar mi enlace</button>`;
    if (!day.open) {
      icon = AG_ICON.moon;
      title = 'Este día no abres';
      text = 'Tus clientes no pueden agendar este día. Si quieres abrir, cambia tu horario.';
      actions = '<button type="button" class="btn btn-ghost btn-sm" data-go-tab="horario">Cambiar horario</button>';
    } else if (!state.activeServices.length) {
      title = 'Agrega tus servicios para recibir citas';
      text = 'Tu página necesita al menos un servicio activo para que los clientes puedan agendar.';
      actions = '<button type="button" class="btn btn-sm" data-go-tab="servicios">Agregar servicios</button>';
    }
    return `<div class="ag-empty reveal zoom"><span class="ag-empty-icon">${icon}</span><h3>${title}</h3><p>${text}</p><div class="actions">${actions}</div></div>`;
  }

  const rows = blocks.filter((x) => x.allDay).map((x) => blockRow(x, b));
  let nowShown = !isToday;
  const nowRow = () => `<div class="ag-now"><span>Ahora · ${esc(fmtTime(hhmm(nowMin), b))}</span></div>`;
  const timed = [
    ...appointments.map((a, i) => ({ at: toMinutes(a.start), html: () => apptCard(a, i, next?.id === a.id) })),
    ...blocks.filter((x) => !x.allDay).map((x) => ({ at: toMinutes(x.start), html: () => blockRow(x, b) })),
  ].sort((x, y) => x.at - y.at);
  for (const item of timed) {
    if (!nowShown && item.at > nowMin) {
      rows.push(nowRow());
      nowShown = true;
    }
    rows.push(item.html());
  }
  if (!nowShown && day.open && nowMin < toMinutes(day.close)) rows.push(nowRow());
  return rows.join('');
}

/** Columna lateral: próxima cita, horario del día y atajo para compartir. */
function sideHtml({ isToday, nowMin, next, day, b, team = [] }) {
  const link = `${location.origin}/negocio?s=${encodeURIComponent(b.slug)}`;
  const shareText = `¡Hola! Ya puedes agendar tu cita en ${b.name} desde aquí, sin esperar respuesta: ${link}`;
  const nextCard = isToday
    ? `<div class="side-card next-card ${next ? '' : 'quiet'}">
        <span class="side-label">Próxima cita</span>
        ${
          next
            ? `<div class="next-time">${esc(fmtTime(next.start, b))} <span>${untilText(toMinutes(next.start) - nowMin)}</span></div>
               <div class="next-who">${esc(next.clientName)}</div>
               <div class="muted small">${esc(next.serviceName)} · hasta ${esc(fmtTime(next.end, b))}</div>`
            : '<div class="next-who">No quedan citas por hoy</div><div class="muted small">Buen momento para compartir tu enlace.</div>'
        }
      </div>`
    : '';
  return `
    ${nextCard}
    ${pushCardHtml()}
    <div class="side-card">
      <span class="side-label">${AG_ICON.clock} Horario de este día</span>
      ${
        day.open
          ? `<div class="side-big">${esc(fmtTime(day.open, b))} – ${esc(fmtTime(day.close, b))}</div>
             <div class="muted small">${
               team.length
                 ? `${team.length} ${team.length === 1 ? 'profesional' : 'profesionales'} atendiendo`
                 : `Atiendes hasta ${b.capacity} ${b.capacity === 1 ? 'cliente' : 'clientes'} a la vez`
             }</div>`
          : '<div class="side-big">Cerrado</div>'
      }
      <button type="button" class="link-btn" data-go-tab="horario">Cambiar horario →</button>
    </div>
    <div class="side-card share-card">
      <span class="side-label">${AG_ICON.share} Llena tu agenda</span>
      <p class="small" style="margin:6px 0 12px">Comparte tu enlace en tu estado de WhatsApp o en la biografía de tu Instagram.</p>
      <div class="actions">
        <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${esc(`https://wa.me/?text=${encodeURIComponent(shareText)}`)}">Compartir</a>
        <button type="button" class="btn btn-ghost btn-sm" data-copy-link>Copiar enlace</button>
      </div>
      <button type="button" class="link-btn" data-poster>Cartel con QR para tu local →</button>
    </div>`;
}

/** 584141234567 → "0414-1234567" para Venezuela; "+…" para el resto. */
function prettyPhone(full, b) {
  if (!full) return '';
  return b.country === 'VE' && full.startsWith('58') ? localPhone(full, 'VE') : `+${full}`;
}

function goTo(date) {
  state.date = date;
  renderTab();
}

function apptCard(a, i, isNext = false) {
  const b = state.biz;
  const first = a.clientName.split(' ')[0];
  const ticket = `${location.origin}/reserva?c=${encodeURIComponent(a.code)}`;
  const reminder = `¡Hola, ${first}! 👋 Te recordamos tu cita en ${b.name}: ${a.serviceName}, el ${longDate(a.date)} a las ${fmtTime(a.start, b)}. Si no puedes venir, avísanos por aquí. ¡Te esperamos!\n\nTu cita: ${ticket}`;
  const askReview = `¡Hola, ${first}! Gracias por venir a ${b.name} 🙌 ¿Nos regalas un minuto? Cuéntanos cómo te fue con tus estrellas aquí: ${ticket}`;
  const today = todayIn(b.tz);
  const ended = a.date < today || (a.date === today && a.end <= nowHHMM(b.tz));
  const act = (status, label, cls = 'btn-ghost') =>
    `<button class="btn ${cls} btn-sm" data-id="${a.id}" data-from="${a.status}" data-status="${status}">${label}</button>`;
  const copy = `<button class="btn btn-ghost btn-sm" data-copy-appt="${esc(ticket)}" title="El enlace de la cita para el cliente: la ve, la cancela o deja su reseña, y le queda en «Mis citas»">Copiar enlace</button>`;
  const actions =
    copy +
    (a.status === 'confirmada'
      ? `${a.clientPhone && !ended ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${esc(waLink(a.clientPhone, reminder))}">Recordar</a>` : ''}
         ${act('completada', 'Atendida')}${act('no_asistio', 'No vino')}${act('cancelada', 'Cancelar', 'btn-danger')}`
      : a.status === 'completada'
        ? `${a.clientPhone ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${esc(waLink(a.clientPhone, askReview))}">Pedir reseña</a>` : ''}${act('confirmada', 'Reabrir')}`
        : act('confirmada', 'Reabrir'));
  return `
    <div class="appt is-${a.status} ${isNext ? 'is-next' : ''} reveal" style="--i:${Math.min(i, 6)}">
      <div class="appt-time"><b>${esc(fmtTime(a.start, b))}</b><span>hasta ${esc(fmtTime(a.end, b))}</span></div>
      <div>
        <div class="appt-name">${esc(a.clientName)}<span class="badge badge-${a.status}">${STATUS_LABEL[a.status]}</span>${isNext ? '<span class="badge badge-next">Siguiente</span>' : ''}</div>
        <div class="appt-meta">
          <span>${esc(a.serviceName)}</span>
          <span class="appt-price">${priceHtml(a.price, b)}</span>
          ${a.staffName ? `<span class="appt-staff">con ${esc(a.staffName)}</span>` : ''}
          <span>${a.clientPhone ? esc(prettyPhone(a.clientPhone, b)) : 'sin celular'}</span>
        </div>
        ${a.note ? `<div class="small appt-note">📝 ${esc(a.note)}</div>` : ''}
        ${depositLine(a)}
      </div>
      <div class="appt-actions">${actions}</div>
    </div>`;
}

// ---------- Agregar cita desde el panel ----------

function openAddAppointment(prefill = {}) {
  const b = state.biz;
  const services = state.activeServices ?? [];
  if (!services.length) return toast('Primero agrega un servicio en la pestaña Servicios.', 'err');
  const today = todayIn(b.tz);
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = `
    <form class="card modal-card" novalidate role="dialog" aria-modal="true" aria-labelledby="add-title">
      <h3 id="add-title" style="margin:0">Agregar cita</h3>
      <p class="muted small" style="margin:4px 0 16px">Para clientes que te escriben, te llaman o llegan sin cita.</p>
      <div id="add-error"></div>
      <div class="field-row">
        <div class="field"><label for="m-svc">Servicio</label>
          <select id="m-svc" name="serviceId">${services.map((s) => `<option value="${s.id}">${esc(s.name)} · ${esc(duration(s.duration))} · ${esc(money(s.price, b))}</option>`).join('')}</select></div>
        <div class="field"><label for="m-date">Día</label><input id="m-date" type="date" name="date" value="${state.date < today ? today : state.date}" min="${today}"></div>
      </div>
      ${activeStaff().length ? '<div class="field"><label for="m-staff">Profesional</label><select id="m-staff" name="staffId"></select></div>' : ''}
      <div class="field"><label>Hora</label><div class="slots" id="m-slots"></div></div>
      <div class="field-row">
        <div class="field"><label for="m-name">Nombre del cliente</label><input id="m-name" name="name" autocomplete="off" required>
          <div class="known-list" id="m-known" role="listbox" aria-label="Tus clientes" hidden></div></div>
        <div class="field"><div class="label-row"><label for="m-phone">Celular <span class="muted">(opcional)</span></label>${canPickContact() ? '<button type="button" class="link-btn add-contacts" data-contacts>Elegir de contactos</button>' : ''}</div><input id="m-phone" name="phone" type="tel" placeholder="${b.country === 'VE' ? '0414-1234567' : ''}" autocomplete="off"></div>
      </div>
      <div class="field"><label for="m-note">Nota <span class="muted">(opcional)</span></label><input id="m-note" name="note" maxlength="300"></div>
      <div class="actions" style="justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-close>Cancelar</button>
        <button type="submit" class="btn">Guardar cita</button>
      </div>
    </form>`;
  document.body.append(modal);
  document.body.style.overflow = 'hidden';
  const form = modal.querySelector('form');
  let time = null;

  const close = () => {
    modal.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) close();
    const slot = e.target.closest('.slot');
    if (slot) {
      time = slot.dataset.time;
      for (const s of modal.querySelectorAll('.slot')) s.classList.toggle('on', s === slot);
    }
  });

  // Profesionales que hacen el servicio elegido ("Cualquiera" = el que esté libre).
  const staffBox = form.elements.staffId;
  function fillStaff(keep) {
    if (!staffBox) return;
    const list = activeStaff().filter((s) => staffDoes(s, form.serviceId.value));
    staffBox.innerHTML = `<option value="">Cualquiera que esté libre</option>${list.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}`;
    if (keep && list.some((s) => String(s.id) === String(keep))) staffBox.value = String(keep);
  }

  let req = 0;
  async function loadSlots() {
    const mine = ++req;
    time = null;
    const box = modal.querySelector('#m-slots');
    box.innerHTML = '<div class="skel" style="height:40px"></div>'.repeat(4);
    const staff = staffBox?.value ? `&staff=${staffBox.value}` : '';
    try {
      const { slots } = await api(`/api/my/slots?service=${form.serviceId.value}&date=${form.date.value}${staff}`);
      if (mine !== req) return;
      box.innerHTML = slots.length
        ? slots.map((t) => `<button type="button" class="slot" data-time="${t}">${esc(fmtTime(t, b))}</button>`).join('')
        : '<p class="muted small" style="grid-column:1/-1;margin:0">No quedan horas libres ese día para este servicio.</p>';
    } catch (err) {
      if (mine === req) box.innerHTML = `<p class="muted small" style="grid-column:1/-1;margin:0">${esc(err.message)}</p>`;
    }
  }
  // Datos que vienen de una cita dictada por voz (para corregir lo que no se entendió).
  if (prefill.serviceId) form.serviceId.value = String(prefill.serviceId);
  if (prefill.date && prefill.date >= today) form.date.value = prefill.date;
  form.name.value = prefill.name ?? '';
  form.phone.value = prefill.phone ?? '';

  // Al escribir el nombre, sugiere clientes que ya vinieron (con su celular); o elegir de los contactos.
  let known = [];
  let options = [];
  const knownBox = modal.querySelector('#m-known');
  const suggest = () => {
    options = form.phone.value.trim() ? [] : clientMatches(form.name.value, known);
    knownBox.hidden = !options.length;
    knownBox.innerHTML = `<div class="known-title">Tus clientes</div>${options
      .map((c, i) => `<button type="button" class="known-row" role="option" data-known="${i}">${avatarHtml({ name: c.name }, 'avatar-sm')}<span><b>${esc(c.name)}</b><small>${esc(prettyPhone(c.phone, b))}${c.visits ? ` · ${c.visits} ${c.visits === 1 ? 'visita' : 'visitas'}` : ''}</small></span></button>`)
      .join('')}`;
  };
  api('/api/my/clients').then((r) => { known = r.clients; suggest(); }).catch(() => {});
  form.name.addEventListener('input', suggest);
  form.phone.addEventListener('input', suggest);
  modal.addEventListener('click', (e) => {
    const k = e.target.closest('[data-known]');
    if (k) {
      const c = options[Number(k.dataset.known)];
      if (c) {
        form.name.value = c.name;
        form.phone.value = prettyPhone(c.phone, b);
      }
      return suggest();
    }
    if (e.target.closest('[data-contacts]')) {
      pickContact()
        .then((c) => {
          if (!c?.phone) return;
          form.phone.value = c.phone;
          if (form.name.value.trim().length < 2 && c.name) form.name.value = c.name;
          suggest();
        })
        .catch((err) => toast(err.message || 'No pude abrir tus contactos', 'err'));
    }
  });
  fillStaff(prefill.staffId ?? (state.staffFilter || null));
  form.serviceId.onchange = () => {
    fillStaff(staffBox?.value);
    loadSlots();
  };
  form.date.onchange = loadSlots;
  if (staffBox) staffBox.onchange = loadSlots;
  loadSlots().then(() => modal.querySelector(`.slot[data-time="${prefill.time}"]`)?.click());
  form.name.focus();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const showErr = (m) => (modal.querySelector('#add-error').innerHTML = `<div class="error-msg">${esc(m)}</div>`);
    if (!time) return showErr('Elige una hora.');
    if (form.name.value.trim().length < 2) return showErr('Escribe el nombre del cliente.');
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api('/api/my/appointments', {
        method: 'POST',
        body: {
          serviceId: Number(form.serviceId.value), date: form.date.value, time, name: form.name.value, phone: form.phone.value, note: form.note.value,
          staffId: staffBox?.value ? Number(staffBox.value) : null,
        },
      });
      toast('Cita guardada');
      state.date = form.date.value;
      close();
      renderTab();
    } catch (err) {
      btn.disabled = false;
      showErr(err.message);
      if (err.status === 409) loadSlots();
    }
  };
}

// ---------- Dictar una cita con la voz ----------

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const minutesOf = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const isHHMM = (t) => /^\d{2}:\d{2}$/.test(t);

function openVoiceAppointment() {
  if (!isPro()) return toast('Dictar citas con la voz viene con el plan Pro. Míralo en la pestaña Mi plan.', 'err');
  const b = state.biz;
  const services = state.activeServices ?? [];
  if (!services.length) return toast('Primero agrega un servicio en la pestaña Servicios.', 'err');
  const today = todayIn(b.tz);
  const lang = b.country === 'VE' ? 'es-VE' : 'es-MX';
  const example = services[0].name.split(/[+(]/)[0].trim().toLowerCase();

  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = `
    <div class="card modal-card voice-card" role="dialog" aria-modal="true" aria-labelledby="voice-title">
      <button type="button" class="icon-btn voice-x" data-close aria-label="Cerrar">✕</button>
      <button type="button" class="icon-btn voice-talk" data-talk aria-label="Leer en voz alta"></button>
      <h3 id="voice-title" style="margin:0">Dictar cita</h3>
      <div id="voice-body"></div>
      <form id="voice-type" class="voice-type" novalidate>
        <input name="text" placeholder="…o escríbelo aquí" autocomplete="off" aria-label="Escribe la cita">
        <button type="submit" class="pill-btn">Listo</button>
      </form>
    </div>`;
  document.body.append(modal);
  document.body.style.overflow = 'hidden';
  const body = modal.querySelector('#voice-body');

  // Cada acción nueva (repetir, escribir, elegir hora, cerrar) sube "turn": todo lo que llegue
  // de una escucha o consulta anterior se descarta. Solo hay un reconocimiento de voz vivo.
  let turn = 0;
  let closed = false;
  let rec = null;
  let draft = null; // lo entendido en el intento vigente
  let saving = false;
  // Clientes que ya agendaron: para poner su celular solo cuando se dicta su nombre.
  let known = [];
  api('/api/my/clients').then((r) => { known = r.clients; if (draft && !closed && body.querySelector('.vs')) showSummary(); }).catch(() => {});

  function cancelPending() {
    turn++;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (rec) {
      try { rec.abort(); } catch { /* ya estaba detenido */ }
      rec = null;
    }
  }

  /**
   * Escucha una frase. Devuelve el texto final, '' si no oyó nada, o null si otra acción
   * la reemplazó mientras tanto. onStart avisa cuando el micrófono de verdad está abierto.
   */
  async function listen({ onPartial, onStart, choose } = {}) {
    const prev = rec;
    cancelPending();
    const mine = turn;
    // El navegador solo admite un reconocimiento: se espera a que el anterior termine de verdad.
    if (prev) await Promise.race([prev.ended, new Promise((r) => setTimeout(r, 1000))]);
    if (mine !== turn || closed) return null;
    return new Promise((resolve, reject) => {
      const r = new Recognition();
      let markEnded;
      r.ended = new Promise((res) => (markEnded = res));
      rec = r;
      r.lang = lang;
      r.interimResults = true;
      r.maxAlternatives = choose ? 4 : 1; // con «choose» se queda con la versión que mejor se entiende
      let finalText = '';
      let failure = null;
      const alive = () => mine === turn && !closed;
      r.onstart = () => alive() && onStart?.();
      r.onresult = (e) => {
        if (!alive()) return;
        let interim = '';
        for (const res of e.results) {
          if (!res.isFinal) interim += res[0].transcript;
          else finalText = choose ? choose(Array.from({ length: res.length }, (_, i) => res[i].transcript)) : res[0].transcript;
        }
        onPartial?.(finalText || interim);
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        failure = {
          'not-allowed': 'No hay permiso para usar el micrófono. Actívalo en el candado junto a la dirección de la página (y en los permisos de Chrome del teléfono).',
          'service-not-allowed': 'No hay permiso para usar el micrófono. En iPhone, activa Siri y Dictado en Ajustes.',
          'audio-capture': 'No encontramos un micrófono en este equipo.',
          network: 'Para entender la voz hace falta internet. Revisa tu conexión.',
        }[e.error] || 'No pudimos escucharte. Intenta de nuevo o escríbelo.';
      };
      r.onend = () => {
        markEnded();
        if (rec === r) rec = null;
        if (!alive()) return resolve(null);
        if (failure) return reject(new Error(failure));
        resolve(finalText.trim());
      };
      try {
        r.start();
      } catch {
        markEnded();
        if (rec === r) rec = null;
        reject(new Error('No pudimos abrir el micrófono. Intenta de nuevo o escríbelo.'));
      }
    });
  }

  const close = () => {
    closed = true;
    cancelPending();
    modal.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);

  // ----- Pantalla 1: escuchar -----
  function showListening(hint = '') {
    body.innerHTML = `
      <button type="button" class="voice-mic" data-listen aria-label="Hablar">${AG_ICON.mic}</button>
      <p class="voice-live" id="voice-live">${esc(hint || 'Toca el micrófono y di la cita.')}</p>
      <p class="voice-example">Ejemplo: <em>«Carlos quiere ${esc(example)} mañana a las 4 de la tarde»</em></p>`;
  }

  async function listenForAppointment() {
    asking = null;
    draft = null;
    if (!Recognition) {
      cancelPending();
      return showListening('Este navegador no reconoce la voz. Usa Chrome, o escribe la cita abajo.');
    }
    showListening('Abriendo el micrófono…');
    const mic = body.querySelector('.voice-mic');
    const live = body.querySelector('#voice-live');
    try {
      const text = await listen({
        onStart: () => {
          mic.classList.add('on');
          live.textContent = 'Te escucho…';
        },
        onPartial: (t) => (live.textContent = `«${t}»`),
        choose: bestHeard,
      });
      if (text === null) return; // otra acción tomó el control
      if (!text) return showListening('No te oí. Toca el micrófono e inténtalo otra vez.');
      understand(text);
    } catch (err) {
      if (!closed) showListening(err.message);
    }
  }

  // ----- Voz del asistente: lee la cita y pregunta lo que falta en voz alta -----
  const TALK_KEY = 'turnito:voz-habla';
  const canTalk = 'speechSynthesis' in window;
  let talk = canTalk && localStorage.getItem(TALK_KEY) !== '0';
  const talkBtn = modal.querySelector('[data-talk]');
  const paintTalk = () => {
    talkBtn.hidden = !canTalk;
    talkBtn.textContent = talk ? '🔊' : '🔇';
    talkBtn.setAttribute('aria-pressed', String(talk));
    talkBtn.title = talk ? 'Te leo y te pregunto en voz alta (toca para silenciar)' : 'Sin voz (toca para que te lea en voz alta)';
  };
  paintTalk();

  /** Dice un texto en voz alta y espera a que termine (no se escucha mientras habla). */
  function speak(text, mine) {
    if (!talk || closed || mine !== turn) return Promise.resolve();
    return new Promise((resolve) => {
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      const voices = synth.getVoices();
      u.voice = voices.find((v) => v.lang === lang) || voices.find((v) => /^es/i.test(v.lang)) || null;
      u.rate = 1.05;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        setTimeout(resolve, 250); // que el micrófono no recoja el final de la frase
      };
      u.onend = finish;
      u.onerror = finish;
      setTimeout(finish, 2000 + text.length * 90); // algunos navegadores no avisan cuando termina
      synth.speak(u);
    });
  }
  const hush = () => canTalk && window.speechSynthesis.cancel();

  // ----- Pantalla 2: lo que entendimos, y lo que falta -----
  const team = activeStaff();
  const now = () => minutesNow(b.tz);
  const parse = (text) => parseVoice(text, { services, today, staff: team, nowMin: now() });
  /** De lo que creyó oír el reconocimiento, la versión con más datos útiles (un cliente conocido suma). */
  const bestHeard = (alts) => {
    const score = (t) => {
      const p = parse(t);
      return (p.name ? 2 : 0) + (p.serviceId ? 2 : 0) + (p.date ? 1 : 0) + (p.times.length ? 1 : 0) + (p.phone ? 1 : 0) + (clientMatches(p.name, known).length === 1 ? 2 : 0);
    };
    let best = alts[0] ?? '';
    for (const t of alts.slice(1)) if (score(t) > score(best)) best = t; // a igualdad gana la primera (la más segura)
    return best;
  };
  let asking = null; // dato que se está preguntando ('name', 'service', 'date', 'time', 'choice', 'retry', 'confirm', 'next')

  /** Primer intento: todo lo que se dijo de una vez. */
  function understand(text) {
    const p = parse(text);
    // "con Pedro" solo vale si Pedro hace ese servicio.
    const staffId = p.staffId && (!p.serviceId || staffDoes(team.find((s) => s.id === p.staffId), p.serviceId)) ? p.staffId : null;
    draft = {
      heard: [text], name: p.name, serviceId: p.serviceId, date: p.date, phone: p.phone, staffId,
      wanted: p.times, time: null, choices: [], problem: '', checked: false, tries: {},
    };
    converse();
  }

  const missingOf = (d) => (d.name.trim().length < 2 ? 'name' : !d.serviceId ? 'service' : !d.date ? 'date' : !d.wanted.length && !d.time ? 'time' : null);
  const serviceList = () => {
    const names = services.slice(0, 4).map((s) => s.name);
    return services.length > 4 ? `${names.join(', ')}, u otro` : names.length > 1 ? `${names.slice(0, -1).join(', ')} o ${names.at(-1)}` : names[0];
  };
  const QUESTIONS = {
    name: '¿A nombre de quién?',
    service: () => `¿Qué servicio? ${serviceList()}.`,
    date: '¿Para qué día?',
    time: '¿A qué hora?',
  };
  const spokenDay = (date) => (date === today ? 'hoy' : date === addDays(today, 1) ? 'mañana' : `el ${longDate(date)}`);
  const choiceQuestion = (d) => {
    const list = d.choices.map(spokenTime);
    const options = list.length > 1 ? `${list.slice(0, -1).join(', ')} o ${list.at(-1)}` : list[0];
    return d.problem ? `${d.problem} Tengo ${options}. ¿Cuál prefieres?` : `¿A ${options}?`;
  };

  /** Decide el siguiente paso: preguntar lo que falta, comprobar la hora o pedir confirmación. */
  async function converse() {
    cancelPending();
    const mine = turn;
    const d = draft;
    matchClient(d); // con el nombre completo y su celular antes de preguntar o confirmar
    const missing = missingOf(d);
    if (missing) {
      d.tries[missing] = (d.tries[missing] ?? 0) + 1;
      if (d.tries[missing] > 2) return showSummary(); // ya se preguntó dos veces: mejor corregir a mano
      const q = typeof QUESTIONS[missing] === 'function' ? QUESTIONS[missing]() : QUESTIONS[missing];
      const lead = d.lead ?? '';
      d.lead = '';
      return ask(missing, `${lead}${d.tries[missing] > 1 && !lead ? 'No te entendí. ' : ''}${q}`, mine);
    }
    // Dos o más clientes con ese nombre: se pregunta cuál antes de seguir (dos intentos; después se elige tocando).
    const same = matchClient(d);
    if (same.length > 1) {
      d.options = same;
      d.tries.client = (d.tries.client ?? 0) + 1;
      if (d.tries.client <= 2) {
        const names = same.map((c) => c.name).join(', ').replace(/, ([^,]*)$/, ' o $1');
        return ask('client', `${d.tries.client > 1 ? 'No te entendí. ' : ''}Tienes ${same.length} clientes con ese nombre: ${names}. ¿Cuál es? Si es alguien nuevo, di «nuevo».`, mine);
      }
    }
    if (!d.checked) {
      body.innerHTML = '<div class="spinner"></div>';
      await check(d, mine);
      if (mine !== turn || closed) return;
      if (missingOf(d)) return converse(); // p. ej. el día ya pasó
    }
    if (d.time) return confirm(mine);
    const kind = d.choices.length ? 'choice' : 'retry';
    d.tries[kind] = (d.tries[kind] ?? 0) + 1;
    if (d.tries[kind] > 2) return showSummary();
    return ask(kind, kind === 'choice' ? choiceQuestion(d) : `${d.problem} ¿Qué otro día u hora?`, mine);
  }

  /** Comprueba en la agenda si la hora pedida está libre (o cuáles hay cerca). */
  async function check(d, mine) {
    d.checked = true;
    d.time = null;
    d.choices = [];
    d.problem = '';
    if (d.date < today) {
      d.date = null;
      d.lead = 'Ese día ya pasó. ';
      return;
    }
    try {
      const res = await api(`/api/my/slots?service=${d.serviceId}&date=${d.date}${d.staffId ? `&staff=${d.staffId}` : ''}`);
      if (mine !== turn || closed) return;
      const slots = res.slots.filter(isHHMM);
      const free = d.wanted.filter((t) => slots.includes(t));
      // Con "a las 4" se descarta sola la opción de madrugada (04:00); otras dudas se preguntan.
      const night = (t) => minutesOf(t) < 7 * 60;
      const discarded = d.wanted.filter((t) => !free.includes(t));
      if (free.length === 1 && discarded.every(night)) d.time = free[0];
      else if (free.length >= 1) d.choices = free;
      else if (slots.length) {
        const gap = (t, list) => Math.min(...list.map((w) => Math.abs(minutesOf(t) - minutesOf(w))));
        const asked = [...d.wanted].sort((x, y) => gap(x, slots) - gap(y, slots))[0];
        d.choices = [...slots].sort((x, y) => gap(x, d.wanted) - gap(y, d.wanted)).slice(0, 3).sort();
        d.problem = `${spokenTime(asked).replace(/^l/, 'L')} no está libre ${spokenDay(d.date)}.`;
      } else {
        d.problem = `No quedan horas libres ${spokenDay(d.date)} para ese servicio.`;
      }
    } catch (err) {
      d.problem = err.message;
    }
  }

  /** Pregunta en voz alta, escucha la respuesta y la aplica. Sin micrófono, espera la respuesta escrita. */
  async function ask(field, question, mine) {
    asking = field;
    showSummary(question);
    await speak(question, mine);
    if (mine !== turn || closed || !Recognition) return;
    const line = body.querySelector('#voice-q');
    let heard;
    try {
      heard = await listen({
        onStart: () => line?.classList.add('on'),
        onPartial: (t) => line && (line.textContent = `«${t}»`),
      });
    } catch (err) {
      // Sin micrófono se puede seguir respondiendo por escrito.
      if (!closed && line) line.innerHTML = `${esc(question)}<small class="voice-err">${esc(err.message)} Puedes escribir la respuesta abajo.</small>`;
      return;
    }
    if (heard === null) return; // otra acción tomó el control
    if (!heard) return field === 'confirm' || field === 'next' ? waitButtons(field) : converse();
    if (field === 'confirm') return onConfirm(heard);
    if (field === 'next') return onNext(heard);
    answer(field, heard);
  }

  /** Aplica una respuesta: lo que se preguntó y cualquier otro dato que venga ("mañana a las 5"). */
  function answer(field, text) {
    asking = null;
    const d = draft;
    d.heard.push(text);
    if (field === 'client') {
      const pick = whichClient(text, d.options ?? []);
      if (pick === 'new') d.skipMatch = true;
      else if (pick) Object.assign(d, { phone: pick.phone, name: pick.name, from: pick });
      return converse();
    }
    const p = parse(text);
    let moved = false; // cambió el día, el servicio o el profesional: las horas ofrecidas ya no valen
    const changed = (move = true) => {
      d.checked = false;
      d.time = null;
      d.choices = [];
      d.problem = '';
      if (move) moved = true;
    };
    if (field === 'name') d.name = answerName(text) || d.name;
    else if (!d.name && p.name) d.name = p.name;
    if (field === 'change' && /\ba nombre de\b|\bse llama\b/i.test(text) && p.name) {
      d.name = p.name;
      if (d.from) Object.assign(d, { phone: '', from: null, skipMatch: false }); // otro cliente: se busca de nuevo
    }
    if (p.serviceId && p.serviceId !== d.serviceId) {
      d.serviceId = p.serviceId;
      changed();
    }
    if (p.date && p.date !== d.date) {
      d.date = p.date;
      changed();
    }
    if (p.staffId && p.staffId !== d.staffId) {
      d.staffId = p.staffId;
      changed();
    }
    if (p.phone) d.phone = p.phone;
    let times = p.times;
    // "cinco y media" sin "a las" cuando se preguntó la hora.
    if (!times.length && (field === 'time' || field === 'retry')) times = parse(`a las ${text}`).times;
    if (field === 'choice' && !moved) {
      // "la primera", "la de las 5", "en la tarde"…
      const pick = pickChoice(text, d.choices);
      if (pick) {
        d.time = pick;
        d.choices = [];
        d.problem = '';
        return converse();
      }
    }
    if (times.length) {
      d.wanted = times;
      changed(false);
    }
    converse();
  }

  // ----- Confirmar con la voz: las manos pueden seguir ocupadas -----
  async function confirm(mine) {
    const d = draft;
    const svc = services.find((s) => s.id === d.serviceId);
    const who = team.find((s) => s.id === d.staffId)?.name;
    const said = `${d.name}, ${svc.name}${who ? ` con ${who}` : ''}, ${spokenDay(d.date)} a ${spokenTime(d.time)}. ¿La guardo?`;
    return ask('confirm', said, mine);
  }

  function onConfirm(heard) {
    const reply = yesNo(heard);
    if (reply === 'yes') return save();
    if (reply === 'no') {
      hush();
      return close();
    }
    // "no, mejor a las 5", "cámbiala para el viernes": se corrige y se vuelve a confirmar.
    const p = parse(heard);
    if (p.times.length || p.date || p.serviceId || p.staffId) return answer('change', heard);
    const line = body.querySelector('#voice-q');
    draft.tries.confirm = (draft.tries.confirm ?? 0) + 1;
    if (draft.tries.confirm > 2) return waitButtons('confirm');
    if (line) line.innerHTML = `No te entendí («${esc(heard)}»). Di <b>«sí»</b> o <b>«no»</b>.`;
    const mine = turn;
    setTimeout(() => mine === turn && !closed && ask('confirm', 'Di sí o no.', mine), 900);
  }

  function waitButtons(field) {
    const line = body.querySelector('#voice-q');
    if (line) line.textContent = field === 'next' ? 'Toca «Dictar otra» o «Cerrar».' : 'Toca «Guardar cita» para confirmar, o «Corregir».';
  }

  /** Si falta el celular, lo busca entre los clientes por el nombre dictado. */
  function matchClient(d) {
    if (d.phone || d.skipMatch || d.name.trim().length < 2) return [];
    const list = clientMatches(d.name, known);
    if (list.length === 1) {
      Object.assign(d, { phone: list[0].phone, name: list[0].name, from: list[0] });
      return [];
    }
    return list;
  }

  function showSummary(question = '') {
    const d = draft;
    const options = matchClient(d);
    d.options = options;
    const svc = services.find((s) => s.id === d.serviceId);
    const row = (key, label, value, ok) =>
      `<div class="vs-row ${ok ? 'ok' : 'miss'} ${asking === key ? 'asking' : ''}"><span>${label}</span><b>${esc(ok ? value : asking === key ? 'Te pregunto…' : 'Falta')}</b></div>`;
    let timeText = d.time ? fmtTime(d.time, b) : '';
    if (!d.time && d.wanted.length) timeText = `${d.wanted.map((t) => fmtTime(t, b)).join(' o ')}${d.checked ? '' : ' · sin comprobar'}`;
    const complete = d.name.trim().length >= 2 && svc && d.date && d.time;
    body.innerHTML = `
      <p class="voice-heard">«${esc(d.heard.join(' … '))}»</p>
      <div class="vs">
        ${row('name', 'Cliente', d.name, d.name.trim().length >= 2)}
        ${row('service', 'Servicio', svc ? `${svc.name} · ${duration(svc.duration)}` : '', !!svc)}
        ${row('date', 'Día', d.date ? titleDate(d.date) : '', !!d.date)}
        ${row('time', 'Hora', timeText, !!timeText)}
        ${team.length ? row('staff', 'Con', team.find((s) => s.id === d.staffId)?.name ?? 'Quien esté libre', true) : ''}
        ${d.phone ? row('phone', 'Celular', `${prettyPhone(d.phone, b)}${d.from ? ` · ${d.from.visits ? `vino ${d.from.visits} ${d.from.visits === 1 ? 'vez' : 'veces'}` : 'ya es tu cliente'}` : ''}`, true) : ''}
      </div>
      ${
        d.from
          ? '<p class="muted small vs-hint">Lo encontré entre tus clientes. <button type="button" class="link-btn" data-not-client>No es este</button></p>'
          : options.length
            ? `<div class="known-list vs-known"><div class="known-title">¿Cuál de tus clientes es?</div>${options
                .map((c, i) => `<button type="button" class="known-row" data-pick-client="${i}">${avatarHtml({ name: c.name }, 'avatar-sm')}<span><b>${esc(c.name)}</b><small>${esc(prettyPhone(c.phone, b))}${c.visits ? ` · ${c.visits} ${c.visits === 1 ? 'visita' : 'visitas'}` : ''}</small></span></button>`)
                .join('')}</div>`
            : ''
      }
      ${!d.phone && canPickContact() ? `<button type="button" class="pill-btn vs-contacts" data-contacts>${options.length ? 'No está aquí: elegir de mis contactos' : 'Elegir su número de mis contactos'}</button>` : ''}
      ${d.choices.length ? '<div class="slots" id="voice-choices" style="margin-top:12px"></div>' : ''}
      <p class="voice-confirm ${question ? 'voice-ask' : ''}" id="voice-q">${
        question ? esc(question) : complete ? 'Toca «Guardar cita» para confirmar.' : 'Completa lo que falta con «Corregir», o díctala de nuevo.'
      }</p>
      <div class="actions voice-actions">
        <button type="button" class="pill-btn" data-listen>${AG_ICON.mic} Empezar de nuevo</button>
        <button type="button" class="pill-btn" data-fix>Corregir</button>
        <button type="button" class="btn" data-save ${complete ? '' : 'disabled'}>Guardar cita</button>
      </div>`;
    // Las horas se ponen con el DOM (no con HTML armado a mano).
    const box = body.querySelector('#voice-choices');
    for (const t of d.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot';
      btn.dataset.alt = t;
      btn.textContent = fmtTime(t, b);
      box.append(btn);
    }
  }

  async function save() {
    if (saving || !draft?.time) return;
    saving = true;
    cancelPending();
    const d = draft;
    const btn = body.querySelector('[data-save]');
    if (btn) btn.disabled = true;
    try {
      await api('/api/my/appointments', {
        method: 'POST',
        body: { serviceId: d.serviceId, date: d.date, time: d.time, name: d.name, phone: d.phone, note: '', staffId: d.staffId },
      });
      saving = false;
      state.date = d.date;
      renderTab();
      if (closed) return toast(`Cita de ${d.name} guardada`);
      showDone(d);
    } catch (err) {
      saving = false;
      toast(err.message, 'err');
      if (closed || draft !== d) return;
      if (btn) btn.disabled = false;
      // Hora ocupada justo ahora: se vuelve a comprobar y se ofrecen otras.
      if (err.status === 409) {
        d.checked = false;
        return converse();
      }
      if (err.status === 400) fix(); // p. ej. celular mal entendido: se corrige en el formulario
    }
  }

  // ----- Pantalla 3: guardada; ¿otra? -----
  function showDone(d) {
    cancelPending();
    const mine = turn;
    asking = 'next';
    draft = null;
    body.innerHTML = `
      <div class="voice-done"><span class="voice-done-check">${ICON.check}</span>
        <div><b>Cita de ${esc(d.name)} guardada</b><span class="muted small">${esc(titleDate(d.date))} · ${esc(fmtTime(d.time, b))}</span></div></div>
      <p class="voice-confirm voice-ask" id="voice-q">¿Otra cita? Di «sí» o «no».</p>
      <div class="actions voice-actions">
        <button type="button" class="pill-btn" data-close>Cerrar</button>
        <button type="button" class="btn" data-listen>${AG_ICON.mic} Dictar otra</button>
      </div>`;
    (async () => {
      await speak('Listo, guardada. ¿Otra cita?', mine);
      if (mine !== turn || closed || !Recognition) return;
      const line = body.querySelector('#voice-q');
      try {
        const heard = await listen({ onStart: () => line?.classList.add('on') });
        if (heard === null) return;
        if (!heard) return waitButtons('next');
        onNext(heard);
      } catch {
        waitButtons('next');
      }
    })();
  }

  function onNext(heard) {
    const reply = yesNo(heard, { another: true });
    if (reply === 'yes') return listenForAppointment();
    if (reply === 'no') return close();
    // Si de una vez dicta la siguiente cita ("Ana uñas el viernes a las 3"), se toma tal cual.
    const p = parse(heard);
    if (p.serviceId || p.times.length || p.date) return understand(heard);
    waitButtons('next');
  }

  function fix() {
    const d = draft ?? { wanted: [] };
    close();
    const time = d.time ?? (d.wanted?.length === 1 ? d.wanted[0] : undefined);
    openAddAppointment({ serviceId: d.serviceId, date: d.date, time, name: d.name, phone: d.phone, staffId: d.staffId });
  }

  modal.addEventListener('click', (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) return close();
    if (e.target.closest('[data-talk]')) {
      talk = !talk;
      localStorage.setItem(TALK_KEY, talk ? '1' : '0');
      if (!talk) hush();
      return paintTalk();
    }
    if (saving) return; // mientras se guarda no se cambia nada
    if (e.target.closest('[data-listen]')) return listenForAppointment();
    if (e.target.closest('[data-fix]')) return fix();
    if (e.target.closest('[data-save]')) return save();
    const picked = e.target.closest('[data-pick-client]');
    if (picked && draft) {
      const c = draft.options?.[Number(picked.dataset.pickClient)];
      if (c) Object.assign(draft, { phone: c.phone, name: c.name, from: c });
      return showSummary();
    }
    if (e.target.closest('[data-not-client]') && draft) {
      Object.assign(draft, { phone: '', from: null, skipMatch: true });
      return showSummary();
    }
    if (e.target.closest('[data-contacts]') && draft) {
      const d = draft;
      cancelPending();
      pickContact()
        .then((c) => {
          if (!c?.phone || closed || draft !== d) return;
          Object.assign(d, { phone: c.phone, from: null, skipMatch: true });
          if (d.name.trim().length < 2 && c.name) d.name = c.name;
          converse();
        })
        .catch((err) => toast(err.message || 'No pude abrir tus contactos', 'err'));
      return;
    }
    const alt = e.target.closest('[data-alt]');
    if (alt && draft && isHHMM(alt.dataset.alt)) {
      Object.assign(draft, { time: alt.dataset.alt, choices: [], problem: '' });
      converse();
    }
  });
  modal.querySelector('#voice-type').onsubmit = (e) => {
    e.preventDefault();
    if (saving) return;
    const text = e.target.text.value.trim();
    if (!text) return;
    e.target.text.value = '';
    cancelPending();
    // Lo escrito responde a lo que se estaba preguntando.
    if (asking === 'confirm') return onConfirm(text);
    if (asking === 'next') return onNext(text);
    if (asking && draft) return answer(asking, text);
    understand(text);
  };

  // Empieza a escuchar de una vez: el toque en «Dictar cita» ya cuenta como gesto del usuario.
  listenForAppointment();
}

// ---------- Servicios ----------

const DURATIONS = [10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 105, 120, 150, 180, 240];

function durationSelect(value) {
  const list = DURATIONS.includes(value) ? DURATIONS : [...DURATIONS, value].sort((a, b) => a - b);
  return `<select name="duration" aria-label="Duración">${list.map((d) => `<option value="${d}" ${d === value ? 'selected' : ''}>${duration(d)}</option>`).join('')}</select>`;
}

function serviceRow(s) {
  return `
    <form class="svc-row" data-id="${s.id ?? ''}">
      <input name="name" value="${esc(s.name ?? '')}" placeholder="Nombre del servicio" aria-label="Nombre del servicio" required>
      ${durationSelect(s.duration ?? 30)}
      <input name="price" type="number" min="0" step="any" value="${esc(s.price ?? '')}" placeholder="${state.biz.currency === 'USD' ? 'Precio en $' : `Precio (${esc(state.biz.currency)})`}" aria-label="Precio">
      ${s.id ? `<label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Activo</label>` : '<span></span>'}
      <div class="actions">
        <button class="btn btn-sm" type="submit">${s.id ? 'Guardar' : 'Agregar'}</button>
        ${s.id ? '<button class="btn btn-danger btn-sm" type="button" data-del>Eliminar</button>' : ''}
      </div>
      <textarea name="description" class="svc-desc" rows="2" maxlength="300" aria-label="Descripción del servicio"
        placeholder="Descripción (opcional): qué incluye, cuánto dura el resultado, para quién es…">${esc(s.description ?? '')}</textarea>
    </form>`;
}

async function renderServices(el, ticket) {
  const { services } = await myServices();
  if (stale(ticket)) return;
  el.innerHTML = `
    <p class="muted">Lo que tus clientes pueden reservar. La duración define cuánto tiempo se bloquea en tu agenda.</p>
    <div id="svc-rows">${services.map(serviceRow).join('')}</div>
    <h3 style="margin-top:24px">Nuevo servicio</h3>
    ${serviceRow({})}`;

  el.onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const id = form.dataset.id;
    const body = {
      name: form.name.value,
      duration: Number(form.duration.value),
      price: form.price.value === '' ? NaN : Number(form.price.value),
      active: id ? form.active.checked : true,
      description: form.elements.description.value,
    };
    if (Number.isNaN(body.price)) return toast('Escribe el precio', 'err');
    try {
      await api(id ? `/api/my/services/${id}` : '/api/my/services', { method: id ? 'PUT' : 'POST', body });
      toast(id ? 'Servicio guardado' : 'Servicio agregado');
      if (!stale(ticket)) renderTab();
      checkServices();
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  el.onclick = async (e) => {
    if (!e.target.matches('[data-del]')) return;
    const form = e.target.closest('form');
    if (!confirm(`¿Eliminar "${form.name.value}"? Las citas ya reservadas se mantienen.`)) return;
    try {
      await api(`/api/my/services/${form.dataset.id}`, { method: 'DELETE' });
      toast('Servicio eliminado');
      if (!stale(ticket)) renderTab();
      checkServices();
    } catch (err) {
      toast(err.message, 'err');
    }
  };
}

// ---------- Horario ----------

async function renderHours(el, ticket) {
  const { hours } = await api('/api/my/hours');
  if (stale(ticket)) return;
  const byDay = Object.fromEntries(hours.map((h) => [h.weekday, h]));
  const order = [1, 2, 3, 4, 5, 6, 0];
  el.innerHTML = `
    <form id="hours-form" class="card form-card">
      <p class="muted" style="margin-top:0">Tus clientes solo podrán reservar dentro de este horario.</p>
      ${order
        .map((wd) => {
          const h = byDay[wd];
          return `
        <div class="hours-row" data-wd="${wd}">
          <b>${WEEKDAYS[wd]}</b>
          <label class="check"><input type="checkbox" name="open-${wd}" ${h ? 'checked' : ''}> Abierto</label>
          <input type="time" name="from-${wd}" value="${h?.open ?? '09:00'}" aria-label="Abre" ${h ? '' : 'disabled'}>
          <input type="time" name="to-${wd}" value="${h?.close ?? '19:00'}" aria-label="Cierra" ${h ? '' : 'disabled'}>
        </div>`;
        })
        .join('')}
      <div style="margin-top:18px"><button class="btn" type="submit">Guardar horario</button></div>
    </form>
    <div class="card form-card" style="margin-top:20px" id="blocks-card">${blocksCardHtml()}</div>`;
  bindBlocks(ticket);

  const form = $('#hours-form');
  form.onchange = (e) => {
    const m = e.target.name?.match(/^open-(\d)$/);
    if (m) for (const k of ['from', 'to']) form[`${k}-${m[1]}`].disabled = !e.target.checked;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const days = order
      .filter((wd) => form[`open-${wd}`].checked)
      .map((wd) => ({ weekday: wd, open: form[`from-${wd}`].value, close: form[`to-${wd}`].value }));
    try {
      await api('/api/my/hours', { method: 'PUT', body: { days } });
      toast('Horario guardado');
    } catch (err) {
      toast(err.message, 'err');
    }
  };
}

// ---------- Días u horas bloqueados ----------

function blocksCardHtml() {
  const today = todayIn(state.biz.tz);
  const team = activeStaff();
  return `
    <h3 style="margin-top:0">Días libres y bloqueos</h3>
    <p class="muted small" style="margin-top:0">Vacaciones, un feriado, el almuerzo o una diligencia: en ese tiempo nadie podrá reservar.</p>
    <form id="block-form" novalidate>
      <div class="seg" role="radiogroup" aria-label="Qué bloquear">
        <label><input type="radio" name="kind" value="day" checked> Días completos</label>
        <label><input type="radio" name="kind" value="hours"> Unas horas</label>
      </div>
      <div class="field-row">
        <div class="field"><label for="bk-from">Desde</label><input id="bk-from" type="date" name="from" value="${today}" min="${today}" required></div>
        <div class="field"><label for="bk-to">Hasta <span class="muted">(opcional)</span></label><input id="bk-to" type="date" name="to" min="${today}"></div>
      </div>
      <div class="field-row bk-hours" hidden>
        <div class="field"><label for="bk-start">De</label><input id="bk-start" type="time" name="start" value="12:00"></div>
        <div class="field"><label for="bk-end">A</label><input id="bk-end" type="time" name="end" value="13:00"></div>
      </div>
      <p class="hint bk-hours" hidden style="margin-top:-6px">Con varias fechas, esas horas se bloquean cada día (ideal para el almuerzo).</p>
      <div class="field-row">
        ${
          team.length
            ? `<div class="field"><label for="bk-staff">¿Para quién?</label><select id="bk-staff" name="staffId"><option value="">Todo el negocio</option>${team
                .map((x) => `<option value="${x.id}">${esc(x.name)}</option>`)
                .join('')}</select></div>`
            : ''
        }
        <div class="field"><label for="bk-reason">Motivo <span class="muted">(opcional)</span></label><input id="bk-reason" name="reason" maxlength="80" placeholder="Ej.: Vacaciones, almuerzo, feriado"></div>
      </div>
      <button class="btn" type="submit">${ICON.lock} Bloquear</button>
    </form>
    <div id="blocks-list" class="blocks-list"><div class="skel" style="height:52px"></div></div>`;
}

function blockLine(x, b) {
  const days = x.dateFrom === x.dateTo ? titleDate(x.dateFrom) : `${longDate(x.dateFrom)} al ${longDate(x.dateTo)}`;
  const hours = x.allDay ? 'todo el día' : `${fmtTime(x.start, b)} – ${fmtTime(x.end, b)}${x.dateFrom === x.dateTo ? '' : ' cada día'}`;
  return `<div class="block-line">
    <span class="bl-ico">${ICON.lock}</span>
    <div><b>${esc(days)}</b><span class="muted small">${esc(hours)}${x.staffName ? ` · ${esc(x.staffName)}` : ''}${x.reason ? ` · ${esc(x.reason)}` : ''}</span></div>
    <button type="button" class="btn btn-ghost btn-sm" data-unblock="${x.id}">Quitar</button>
  </div>`;
}

async function bindBlocks(ticket) {
  const b = state.biz;
  const form = $('#block-form');
  const list = $('#blocks-list');
  const load = async () => {
    const { blocks } = await api('/api/my/blocks');
    if (stale(ticket)) return;
    list.innerHTML = blocks.length
      ? blocks.map((x) => blockLine(x, b)).join('')
      : '<p class="muted small" style="margin:14px 0 0">No tienes días ni horas bloqueados.</p>';
  };
  form.onchange = (e) => {
    if (e.target.name === 'kind') for (const n of $$('.bk-hours', form)) n.hidden = form.kind.value !== 'hours';
    if (e.target.name === 'from' && form.to.value && form.to.value < form.from.value) form.to.value = '';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const allDay = form.kind.value === 'day';
      const { conflicts } = await api('/api/my/blocks', {
        method: 'POST',
        body: {
          dateFrom: form.from.value, dateTo: form.to.value || form.from.value, allDay,
          start: allDay ? null : form.start.value, end: allDay ? null : form.end.value,
          staffId: form.elements.staffId?.value ? Number(form.elements.staffId.value) : null,
          reason: form.reason.value,
        },
      });
      toast(
        conflicts
          ? `Bloqueado. Ojo: ya tienes ${conflicts} ${conflicts === 1 ? 'cita' : 'citas'} en ese tiempo; no se cancelan solas, avísales.`
          : 'Bloqueado: en ese tiempo nadie podrá reservar.',
        conflicts ? 'err' : undefined,
      );
      form.reason.value = '';
      form.to.value = '';
      await load();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  };
  list.onclick = async (e) => {
    const btn = e.target.closest('[data-unblock]');
    if (!btn) return;
    btn.disabled = true;
    try {
      await api(`/api/my/blocks/${btn.dataset.unblock}`, { method: 'DELETE' });
      toast('Bloqueo quitado');
      await load();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, 'err');
    }
  };
  await load().catch((err) => {
    if (!stale(ticket)) list.innerHTML = `<p class="muted small">${esc(err.message)}</p>`;
  });
}

// ---------- Equipo (varios profesionales) ----------

function staffRow(x, services) {
  const all = !x.serviceIds;
  return `
    <form class="staff-row" data-id="${x.id ?? ''}">
      <div class="staff-head">
        <span class="staff-avatar" aria-hidden="true">${esc((x.name || '+').trim().charAt(0).toUpperCase())}</span>
        <input name="name" value="${esc(x.name ?? '')}" placeholder="Nombre (ej. Pedro)" aria-label="Nombre del profesional" maxlength="60" required>
        ${x.id ? `<label class="check"><input type="checkbox" name="active" ${x.active ? 'checked' : ''}> Atiende</label>` : ''}
      </div>
      <label class="check staff-all"><input type="checkbox" name="all" ${all ? 'checked' : ''}> Hace todos los servicios</label>
      <div class="check-grid staff-svcs" ${all ? 'hidden' : ''}>
        ${services.map((sv) => `<label><input type="checkbox" name="svc" value="${sv.id}" ${!all && x.serviceIds.includes(sv.id) ? 'checked' : ''}> ${esc(sv.name)}</label>`).join('')}
      </div>
      <div class="actions">
        <button class="btn btn-sm" type="submit">${x.id ? 'Guardar' : 'Agregar'}</button>
        ${x.id ? '<button class="btn btn-danger btn-sm" type="button" data-del-staff>Quitar</button>' : ''}
      </div>
    </form>`;
}

async function renderTeam(el, ticket) {
  const [{ staff }, { services }] = await Promise.all([api('/api/my/staff'), myServices()]);
  if (stale(ticket)) return;
  state.staff = staff;
  const b = state.biz;
  el.innerHTML = `
    <div class="card form-card">
      <h3 style="margin-top:0">Tu equipo</h3>
      <p class="muted small" style="margin-top:0">Si trabajan varias personas, agrégalas: tus clientes podrán elegir con quién quieren la cita
        y cada una tendrá su propia agenda. ${
          staff.length ? '' : `Mientras no agregues a nadie, todo sigue como ahora (hasta ${b.capacity} ${b.capacity === 1 ? 'cliente' : 'clientes'} a la vez).`
        }</p>
      ${staff.map((x) => staffRow(x, services)).join('')}
      <h3 style="margin:22px 0 8px">${staff.length ? 'Agregar otra persona' : 'Agregar a la primera persona'}</h3>
      ${staffRow({}, services)}
    </div>`;

  el.onchange = (e) => {
    if (e.target.name === 'all') e.target.closest('form').querySelector('.staff-svcs').hidden = e.target.checked;
  };
  el.onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const id = form.dataset.id;
    const serviceIds = form.all.checked ? [] : $$('input[name=svc]:checked', form).map((i) => Number(i.value));
    if (!form.all.checked && !serviceIds.length) return toast('Marca al menos un servicio, o «Hace todos los servicios».', 'err');
    try {
      await api(id ? `/api/my/staff/${id}` : '/api/my/staff', {
        method: id ? 'PUT' : 'POST',
        body: { name: form.name.value, serviceIds, active: id ? form.active.checked : true },
      });
      toast(id ? 'Guardado' : `${form.name.value.trim()} ya está en tu equipo`);
      if (!stale(ticket)) renderTab();
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  el.onclick = async (e) => {
    if (!e.target.matches('[data-del-staff]')) return;
    const form = e.target.closest('form');
    if (!confirm(`¿Quitar a ${form.name.value} del equipo? Sus citas ya agendadas se mantienen.`)) return;
    try {
      await api(`/api/my/staff/${form.dataset.id}`, { method: 'DELETE' });
      toast('Quitado del equipo');
      if (!stale(ticket)) renderTab();
    } catch (err) {
      toast(err.message, 'err');
    }
  };
}

// ---------- Avisos de nuevas reservas ----------

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Dentro de la app de Android (Capacitor) los avisos son nativos, por Firebase.
const nativePush = () => (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.PushNotifications) || null;
const FCM_KEY = 'turnito:fcm';

function pushCardHtml() {
  if (nativePush() ? !state.config.nativePush : !state.config.pushKey) return '';
  return `<div class="side-card push-card" id="push-card"><span class="side-label">${ICON.bell} Avisos de citas</span><div id="push-body" class="small muted">…</div></div>`;
}

const keyBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

async function bindPushCard() {
  if (nativePush()) return bindNativePushCard();
  const box = $('#push-body');
  if (!box) return;
  const paint = (html) => {
    if (document.contains(box)) box.innerHTML = html;
  };
  if (!pushSupported()) {
    return paint(
      isIOS && !installed()
        ? 'En iPhone: toca <b>Compartir</b> y luego <b>«Agregar a inicio»</b>. Abre Vení desde ese ícono y activa los avisos aquí.'
        : 'Este navegador no permite avisos. En Android usa Chrome.',
    );
  }
  if (Notification.permission === 'denied') {
    return paint('Bloqueaste los avisos para esta página. Actívalos en los ajustes del navegador (Notificaciones) y vuelve aquí.');
  }
  let sub = null;
  try {
    sub = await currentSubscription();
  } catch {}
  let mine = true;
  if (sub && Notification.permission === 'granted') {
    // Se reenvía por si el servidor la perdió. Si este navegador recibe los avisos de otra cuenta, no se cambia solo.
    try {
      mine = (await api('/api/my/push', { method: 'POST', body: { subscription: sub.toJSON(), sync: true } })).mine !== false;
    } catch {}
  }
  if (sub && Notification.permission === 'granted' && mine) {
    paint(`<p style="margin:6px 0 10px;color:var(--ok);font-weight:600">Activados en este dispositivo ✓</p>
      <div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-push="test">Probar</button>
      <button type="button" class="link-btn" data-push="off">Desactivar</button></div>`);
  } else {
    paint(`<p style="margin:6px 0 10px">Recibe un aviso en este celular cada vez que un cliente reserve.</p>
      <button type="button" class="btn btn-sm" data-push="on">${ICON.bell} Activar avisos</button>`);
  }
  $('#push-card').onclick = async (e) => {
    const btn = e.target.closest('[data-push]');
    if (!btn) return;
    btn.disabled = true;
    try {
      if (btn.dataset.push === 'on') await enablePush();
      else if (btn.dataset.push === 'off') {
        const s = await currentSubscription();
        if (s) {
          await api('/api/my/push', { method: 'DELETE', body: { endpoint: s.endpoint } });
          await s.unsubscribe();
        }
        toast('Avisos desactivados en este dispositivo');
      } else {
        const r = await api('/api/my/push/test', { method: 'POST' });
        if (r.sent) toast(`Aviso enviado a ${r.sent} ${r.sent === 1 ? 'dispositivo' : 'dispositivos'}. Debería llegarte en unos segundos.`);
        else if (!r.devices) toast('Este dispositivo no quedó registrado. Toca «Desactivar» y vuelve a activar los avisos.', 'err');
        else toast(`No se pudo enviar (código ${r.errors.join(', ')}). Desactiva y vuelve a activar los avisos.`, 'err');
      }
    } catch (err) {
      toast(err.message, 'err');
    }
    bindPushCard();
  };
}

/** Pide el token de Firebase a la app y lo registra en el servidor. Devuelve el token. */
let nativeReady = null;
function nativeToken() {
  const PN = nativePush();
  nativeReady ??= (async () => {
    // Canal con sonido e importancia alta: el aviso aparece arriba de la pantalla aunque estés en otra app.
    await PN.createChannel({ id: 'citas', name: 'Citas nuevas', description: 'Cuando un cliente reserva', importance: 5, visibility: 1, vibration: true }).catch(() => {});
    PN.addListener('pushNotificationActionPerformed', (e) => {
      const url = e.notification?.data?.url;
      if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) location.href = url;
    });
  })();
  return nativeReady.then(
    () =>
      new Promise((resolve, reject) => {
        let done = false;
        const finish = (fn, v) => {
          if (done) return;
          done = true;
          // Según la versión, addListener devuelve el oyente o una promesa: Promise.resolve cubre ambos.
          Promise.resolve(ok).then((h) => h?.remove?.()).catch(() => {});
          Promise.resolve(bad).then((h) => h?.remove?.()).catch(() => {});
          fn(v);
        };
        const ok = PN.addListener('registration', (t) => finish(resolve, t.value));
        const bad = PN.addListener('registrationError', (e) => finish(reject, new Error(`No se pudo activar: ${e.error || 'error'}`)));
        PN.register().catch((e) => finish(reject, e));
        setTimeout(() => finish(reject, new Error('El celular no respondió. Revisa tu internet e intenta de nuevo.')), 20000);
      }),
  );
}

async function bindNativePushCard() {
  const PN = nativePush();
  const box = $('#push-body');
  if (!box) return;
  const paint = (html) => {
    if (document.contains(box)) box.innerHTML = html;
  };
  const { receive } = await PN.checkPermissions().catch(() => ({ receive: 'prompt' }));
  let mine = false;
  if (receive === 'granted' && localStorage.getItem(FCM_KEY)) {
    // Se reenvía por si el token cambió o el servidor lo perdió.
    try {
      const token = await nativeToken();
      localStorage.setItem(FCM_KEY, token);
      mine = (await api('/api/my/push', { method: 'POST', body: { fcmToken: token, sync: true } })).mine !== false;
    } catch {}
  }
  if (receive === 'denied') {
    paint('Bloqueaste los avisos de Vení. Actívalos en Ajustes → Apps → Vení → Notificaciones y vuelve aquí.');
  } else if (mine) {
    paint(`<p style="margin:6px 0 10px;color:var(--ok);font-weight:600">Activados en esta app ✓</p>
      <div class="actions"><button type="button" class="btn btn-ghost btn-sm" data-push="test">Probar</button>
      <button type="button" class="link-btn" data-push="off">Desactivar</button></div>`);
  } else {
    paint(`<p style="margin:6px 0 10px">Recibe un aviso en este celular cada vez que un cliente reserve, aunque la app esté cerrada.</p>
      <button type="button" class="btn btn-sm" data-push="on">${ICON.bell} Activar avisos</button>`);
  }
  $('#push-card').onclick = async (e) => {
    const btn = e.target.closest('[data-push]');
    if (!btn) return;
    btn.disabled = true;
    btn.classList.add('is-loading');
    try {
      if (btn.dataset.push === 'on') {
        const perm = await PN.requestPermissions();
        if (perm.receive !== 'granted') throw new Error('Sin permiso no podemos avisarte. Puedes activarlo en los ajustes del celular.');
        const token = await nativeToken();
        await api('/api/my/push', { method: 'POST', body: { fcmToken: token } });
        localStorage.setItem(FCM_KEY, token);
        toast('¡Listo! Te avisaremos en este celular cuando alguien reserve.');
      } else if (btn.dataset.push === 'off') {
        const token = localStorage.getItem(FCM_KEY);
        if (token) await api('/api/my/push', { method: 'DELETE', body: { endpoint: `fcm:${token}` } });
        localStorage.removeItem(FCM_KEY);
        await PN.unregister().catch(() => {});
        toast('Avisos desactivados en este celular');
      } else {
        const r = await api('/api/my/push/test', { method: 'POST' });
        if (r.sent) toast(`Aviso enviado a ${r.sent} ${r.sent === 1 ? 'dispositivo' : 'dispositivos'}. Debería llegarte en unos segundos.`);
        else toast(`No se pudo enviar (código ${r.errors.join(', ') || 'sin dispositivos'}). Desactiva y vuelve a activar los avisos.`, 'err');
      }
    } catch (err) {
      toast(err.message, 'err');
    }
    bindNativePushCard();
  };
}

async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Sin permiso no podemos avisarte. Puedes activarlo luego en los ajustes del navegador.');
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const reg = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(state.config.pushKey) };
  let sub;
  try {
    sub = await reg.pushManager.subscribe(options);
  } catch {
    // Una suscripción vieja con otra clave impide crear la nueva: se quita y se reintenta.
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    sub = await reg.pushManager.subscribe(options);
  }
  await api('/api/my/push', { method: 'POST', body: { subscription: sub.toJSON() } });
  toast('¡Listo! Te avisaremos en este dispositivo cuando alguien reserve.');
}

/**
 * Con el panel abierto: revisa si entraron citas desde la web y avisa en pantalla.
 * Cada minuto mientras el dueño lo usa; si lleva 10 minutos sin tocarlo, cada 10 minutos. Así la base
 * de datos (plan gratuito, se duerme tras 5 minutos sin consultas) puede dormir aunque el panel quede
 * abierto todo el día. Al volver a la pestaña o tocar la pantalla revisa enseguida.
 */
async function watchNewBookings() {
  let cursor = null; // id más alto visto
  const seen = new Set();
  let busy = false;
  let lastUse = Date.now();
  let lastCheck = 0;
  const ACTIVE = 60 * 1000;
  const IDLE = 10 * 60 * 1000;
  const check = async () => {
    if (document.visibilityState !== 'visible' || busy) return;
    busy = true;
    lastCheck = Date.now();
    try {
      if (cursor === null) {
        const r = await api('/api/my/appointments/new');
        cursor = r.cursor;
        r.seen.forEach((id) => seen.add(id));
        return;
      }
      const fresh = [];
      let after = Math.max(0, cursor - 100); // margen: ver la nota del servidor
      for (let page = 0; page < 10; page++) {
        const { appointments, more } = await api(`/api/my/appointments/new?after=${after}`);
        for (const a of appointments) {
          cursor = Math.max(cursor, a.id);
          if (!seen.has(a.id)) fresh.push(a);
          seen.add(a.id);
        }
        if (!more || !appointments.length) break;
        after = appointments.at(-1).id;
      }
      if (!fresh.length) return;
      const b = state.biz;
      if (fresh.length > 3) toast(`Entraron ${fresh.length} citas nuevas. Revisa tu agenda.`);
      else {
        for (const a of fresh) {
          toast(`Nueva cita: ${a.clientName} · ${a.serviceName} · ${titleDate(a.date)}, ${fmtTime(a.start, b)}${a.staffName ? ` · con ${a.staffName}` : ''}`);
        }
      }
      if (state.tab === 'agenda' && !document.querySelector('.modal')) renderTab();
    } catch {
      /* sin conexión: se reintenta en el próximo minuto */
    } finally {
      busy = false;
    }
  };
  await check();
  setInterval(() => {
    const every = Date.now() - lastUse < IDLE ? ACTIVE : IDLE;
    if (Date.now() - lastCheck >= every - 1000) check();
  }, ACTIVE);
  // Al volver al panel tras un rato quieto, revisa ya (sin esperar al próximo turno).
  const used = () => {
    const wasIdle = Date.now() - lastUse >= IDLE;
    lastUse = Date.now();
    if (wasIdle && Date.now() - lastCheck >= ACTIVE) check();
  };
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'focus']) addEventListener(ev, used, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    lastUse = Date.now();
    if (Date.now() - lastCheck >= ACTIVE / 2) check();
  });
}

// ---------- Fotos ----------

const PHOTO_SIZES = {
  avatar: { maxSide: 512, square: true },
  banner: { maxSide: 1800 },
  gallery: { maxSide: 1600 },
};

function galleryItem(g, i, all) {
  const media =
    g.kind === 'video'
      ? `<video src="${esc(g.url)}#t=0.1" muted playsinline preload="metadata" aria-label="${esc(g.caption || 'Video')}"></video><span class="gal-badge">${ICON.video}${g.duration ? `0:${String(Math.round(g.duration)).padStart(2, '0')}` : ''}</span>`
      : `<img src="${esc(g.url)}" alt="${esc(g.caption)}" loading="lazy" decoding="async">`;
  return `
    <div class="gal-item ${g.kind === 'video' ? 'is-video' : ''}" data-id="${g.id}" data-kind="${g.kind || 'photo'}">
      ${media}
      <div class="gal-tools">
        <button type="button" class="icon-btn" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Mover antes">‹</button>
        <button type="button" class="icon-btn" data-move="1" ${i === all.length - 1 ? 'disabled' : ''} aria-label="Mover después">›</button>
        <button type="button" class="icon-btn danger" data-del aria-label="${g.kind === 'video' ? 'Borrar video' : 'Borrar foto'}">✕</button>
      </div>
      <input class="gal-caption" data-caption value="${esc(g.caption)}" placeholder="Descripción (opcional)" maxlength="140" aria-label="Descripción de la foto">
    </div>`;
}

async function renderPhotos(el, ticket) {
  const b = state.biz;
  if (!state.config.photos) {
    el.innerHTML = '<div class="empty">Las fotos todavía no están activadas en este sitio.</div>';
    return;
  }
  const { gallery } = await api('/api/my/gallery');
  if (stale(ticket)) return;
  const lim = b.plan?.limits ?? { photos: state.config.maxGallery, videos: 0 };
  const max = lim.photos;
  const photos = gallery.filter((g) => g.kind !== 'video').length;
  const videos = gallery.length - photos;

  el.innerHTML = `
    <div class="card form-card photo-card">
      <h3>Portada y foto de perfil</h3>
      <p class="muted small" style="margin-top:0">Así te verán tus clientes en el buscador y en tu página.</p>
      ${coverHtml(b, 'cover-preview', avatarHtml(b, 'avatar-preview'))}
      <div class="actions" style="margin-top:44px">
        <label class="btn btn-sm">Cambiar portada<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden data-up="banner"></label>
        ${b.bannerUrl ? '<button type="button" class="btn btn-ghost btn-sm" data-rm="banner">Quitar portada</button>' : ''}
        <label class="btn btn-ghost btn-sm">Cambiar foto de perfil<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden data-up="avatar"></label>
        ${b.avatarUrl ? '<button type="button" class="btn btn-ghost btn-sm" data-rm="avatar">Quitar foto de perfil</button>' : ''}
      </div>
      <p class="hint">Portada: una foto horizontal de tu local o tu trabajo. Perfil: tu logo o una foto cuadrada.</p>
    </div>

    <div class="card form-card photo-card" style="margin-top:20px">
      <div class="row-between">
        <div>
          <h3 style="margin:0">Trabajos realizados</h3>
          <p class="muted small" style="margin:4px 0 0">Tus mejores cortes, uñas, peinados… ${photos}/${max} fotos${lim.videos ? ` · ${videos}/${lim.videos} videos` : ''}.</p>
        </div>
        <div class="actions">
          ${photos < max ? `<label class="btn btn-sm">Agregar fotos<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple hidden data-up="gallery"></label>` : ''}
          ${
            lim.videos
              ? videos < lim.videos
                ? `<label class="btn btn-sm btn-ghost">${ICON.video}Agregar video<input type="file" accept="video/mp4,video/quicktime,video/webm" hidden data-video></label>`
                : ''
              : '<button type="button" class="btn btn-sm btn-ghost" data-go-plan>' + ICON.lock + 'Videos con el plan Pro</button>'
          }
        </div>
      </div>
      ${lim.videos ? '<p class="hint" style="margin:8px 0 0">Videos de hasta 60 segundos y 50 MB. Graba en vertical para que se vean mejor en el celular.</p>' : ''}
      <div class="upload-progress" id="video-progress" hidden><span></span></div>
      <div class="gallery-admin">
        ${gallery.length ? gallery.map(galleryItem).join('') : '<div class="empty" style="grid-column:1/-1">Aún no hay fotos. Las páginas con fotos de trabajos reciben muchas más citas.</div>'}
      </div>
    </div>`;

  el.onchange = async (e) => {
    const input = e.target;
    // Descripción de una foto de la galería
    if (input.matches('[data-caption]')) {
      const id = input.closest('.gal-item').dataset.id;
      try {
        await api(`/api/my/gallery/${id}`, { method: 'PATCH', body: { caption: input.value } });
        toast('Descripción guardada');
      } catch (err) {
        toast(err.message, 'err');
      }
      return;
    }
    // Subida de un video
    if (input.matches('[data-video]')) {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const bar = $('#video-progress');
      bar.hidden = false;
      try {
        await uploadVideo(file, (pct) => {
          bar.firstElementChild.style.width = `${pct}%`;
          bar.dataset.label = pct < 100 ? `Subiendo video… ${pct}%` : 'Guardando…';
        });
        toast('Video subido. Ya se ve en tu página.');
        renderTab();
      } catch (err) {
        bar.hidden = true;
        toast(err.message, 'err');
      }
      return;
    }
    // Subida de fotos
    const kind = input.dataset.up;
    if (!kind || !input.files.length) return;
    const files = [...input.files].slice(0, kind === 'gallery' ? max - gallery.length : 1);
    input.value = '';
    let done = 0;
    for (const file of files) {
      toast(files.length > 1 ? `Subiendo ${done + 1} de ${files.length}…` : 'Subiendo foto…');
      try {
        const data = await uploadImage(kind, await compressImage(file, PHOTO_SIZES[kind]));
        state.biz = data.business;
        done++;
      } catch (err) {
        toast(err.message, 'err');
        break;
      }
    }
    if (done) {
      toast(done > 1 ? `${done} fotos subidas` : 'Foto subida');
      renderShell(); // actualiza también el avatar de la cabecera
    }
  };

  el.onclick = async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.matches('[data-go-plan]')) return openTab('plan');
    try {
      if (btn.dataset.rm) {
        if (!confirm(btn.dataset.rm === 'avatar' ? '¿Quitar la foto de perfil?' : '¿Quitar la portada?')) return;
        state.biz = (await api(`/api/my/images/${btn.dataset.rm}`, { method: 'DELETE' })).business;
        renderShell();
        return;
      }
      const item = btn.closest('.gal-item');
      if (!item) return;
      if (btn.matches('[data-del]')) {
        const isVideo = item.dataset.kind === 'video';
        if (!confirm(isVideo ? '¿Borrar este video de la galería?' : '¿Borrar esta foto de la galería?')) return;
        await api(`/api/my/gallery/${item.dataset.id}`, { method: 'DELETE' });
        toast(isVideo ? 'Video borrado' : 'Foto borrada');
        renderTab();
      } else if (btn.dataset.move) {
        const ids = $$('.gal-item', el).map((n) => Number(n.dataset.id));
        const from = ids.indexOf(Number(item.dataset.id));
        const to = from + Number(btn.dataset.move);
        if (to < 0 || to >= ids.length) return;
        [ids[from], ids[to]] = [ids[to], ids[from]];
        await api('/api/my/gallery/order', { method: 'PUT', body: { ids } });
        renderTab();
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  };
}

// ---------- Perfil ----------

async function renderProfile(el) {
  el.innerHTML = `
    <div class="card form-card">${businessForm(state.biz)}</div>
    ${locationSettingsHtml()}
    ${depositSettingsHtml()}
    <div class="card form-card" style="margin-top:20px">
      <h3>Cambiar contraseña</h3>
      <p class="muted small" style="margin-top:0">Al cambiarla se cierra la sesión en tus otros dispositivos.</p>
      <form id="pass-form" novalidate>
        <div id="pass-error"></div>
        <div class="field-row">
          <div class="field"><label for="p-cur">Contraseña actual</label><input id="p-cur" name="current" type="password" autocomplete="current-password" required></div>
          <div class="field"><label for="p-new">Contraseña nueva</label><input id="p-new" name="next" type="password" autocomplete="new-password" minlength="8" required>
            <div class="hint">Mínimo 8 caracteres. Una frase corta es fácil de recordar y difícil de adivinar.</div></div>
        </div>
        <button class="btn btn-ghost" type="submit">Cambiar contraseña</button>
      </form>
    </div>
    <div class="card form-card" style="margin-top:20px">
      <h3>Correo de tu cuenta</h3>
      <p class="muted small" style="margin-top:0">Ahora entras con <b id="my-email">${esc(state.user.email)}</b>.</p>
      <form id="email-form" novalidate>
        <div id="email-error"></div>
        <div class="field-row">
          <div class="field"><label for="e-new">Correo nuevo</label><input id="e-new" name="email" type="email" autocomplete="email" required maxlength="120"></div>
          <div class="field"><label for="e-pass">Tu contraseña</label><input id="e-pass" name="password" type="password" autocomplete="current-password" required></div>
        </div>
        <button class="btn btn-ghost" type="submit">Cambiar correo</button>
      </form>
    </div>`;
  bindBusinessForm(false);
  bindLocationSettings();
  bindDepositSettings();
  $('#email-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const form = e.target;
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const { email } = await api('/api/auth/email', { method: 'PUT', body: { email: form.email.value, password: form.password.value } });
      state.user.email = email;
      $('#my-email').textContent = email;
      form.reset();
      $('#email-error').innerHTML = '';
      toast('Correo cambiado. Desde ahora entras con el nuevo.');
    } catch (err) {
      $('#email-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
  $('#pass-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    e.stopPropagation(); // que no lo reciba el manejador general de la pestaña
    const form = e.target;
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      await api('/api/auth/password', { method: 'PUT', body: { current: form.current.value, next: form.next.value } });
      form.reset();
      $('#pass-error').innerHTML = '';
      toast('Contraseña cambiada. Se cerró la sesión en tus otros dispositivos.');
    } catch (err) {
      $('#pass-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
}

init().catch((err) => {
  app.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
});

// Hora actual en la zona del negocio ("15:30"), para saber si una cita ya terminó.
function nowHHMM(tz) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
}

// Enlace de la cita para el cliente (se lo pasas por donde quieras).
async function copyApptLink(btn) {
  const link = btn.dataset.copyAppt;
  try {
    await navigator.clipboard.writeText(link);
    btn.textContent = 'Copiado ✓';
    toast('Enlace copiado. Envíaselo al cliente: ahí ve su cita y le queda en «Mis citas».');
    setTimeout(() => (btn.textContent = 'Copiar enlace'), 1800);
  } catch {
    prompt('Copia este enlace:', link);
  }
}

// ---------- Clientes ----------

const daysBetweenISO = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const agoText = (n) => (n <= 0 ? 'hoy' : n === 1 ? 'ayer' : n < 30 ? `hace ${n} días` : n < 60 ? 'hace 1 mes' : n < 365 ? `hace ${Math.floor(n / 30)} meses` : 'hace más de un año');
const AWAY_DAYS = 30; // «hace tiempo que no viene»
const CLIENT_SORTS = [
  ['recientes', 'Recientes'],
  ['frecuentes', 'Más visitas'],
  ['gastan', 'Más gastan'],
  ['ausentes', `No vienen hace +${AWAY_DAYS} días`],
  ['faltan', 'Faltan a citas'],
];

async function renderClients(el, ticket) {
  const b = state.biz;
  const { clients, today } = await api('/api/my/clients');
  if (stale(ticket)) return;
  const sort = state.clientSort ?? 'recientes';
  const query = state.clientQuery ?? '';
  const away = (c) => c.lastVisit && !c.nextDate && daysBetweenISO(c.lastVisit, today) > AWAY_DAYS;

  const draw = () => {
    const q = norm(state.clientQuery ?? '');
    const digits = (state.clientQuery ?? '').replace(/\D/g, '');
    let list = clients.filter((c) => !q || norm(c.name).includes(q) || (digits.length >= 3 && c.phone.includes(digits)));
    const s = state.clientSort ?? 'recientes';
    if (s === 'frecuentes') list = list.filter((c) => c.visits).sort((x, y) => y.visits - x.visits || y.spent - x.spent);
    else if (s === 'gastan') list = list.filter((c) => c.spent).sort((x, y) => y.spent - x.spent);
    else if (s === 'ausentes') list = list.filter(away).sort((x, y) => x.lastVisit.localeCompare(y.lastVisit));
    else if (s === 'faltan') list = list.filter((c) => c.noShows).sort((x, y) => y.noShows - x.noShows);
    $('#client-list').innerHTML = list.length
      ? list.slice(0, 300).map((c, i) => clientRow(c, i, today, away(c))).join('')
      : `<div class="empty">${clients.length ? 'Nadie coincide con esta búsqueda.' : 'Aún no tienes clientes. Cuando alguien agende, aparecerá aquí.'}</div>`;
    $('#client-count').textContent = `${list.length} ${list.length === 1 ? 'cliente' : 'clientes'}`;
  };

  const awayCount = clients.filter(away).length;
  el.innerHTML = `
    <div class="panel-head load-in">
      <div><h2 style="margin:0">Clientes</h2><p class="muted small" style="margin:4px 0 0">Todos los que agendaron contigo, con sus visitas y lo que han gastado.</p></div>
    </div>
    <div class="stats stats4 load-in" style="--d:1">
      <div class="stat"><b>${clients.length}</b><span>clientes</span></div>
      <div class="stat"><b>${clients.filter((c) => c.visits > 1).length}</b><span>volvieron más de una vez</span></div>
      <div class="stat"><b>${awayCount}</b><span>no vienen hace +${AWAY_DAYS} días</span></div>
      <div class="stat"><b>${clients.filter((c) => c.noShows).length}</b><span>faltaron alguna vez</span></div>
    </div>
    <div class="client-tools load-in" style="--d:2">
      <input type="search" id="client-q" placeholder="Buscar por nombre o celular" value="${esc(query)}" autocomplete="off">
      <div class="chips" role="tablist">${CLIENT_SORTS.map(([k, l]) => `<button type="button" class="chip ${k === sort ? 'on' : ''}" data-client-sort="${k}">${esc(l)}</button>`).join('')}</div>
      <div class="muted small" id="client-count"></div>
    </div>
    ${awayCount ? `<p class="small client-tip load-in" style="--d:2">💡 Tienes ${awayCount} ${awayCount === 1 ? 'cliente que no viene' : 'clientes que no vienen'} hace más de un mes. Toca <b>Invitar</b> para escribirles por WhatsApp con el enlace para agendar.</p>` : ''}
    <div id="client-list" class="client-list"></div>`;
  draw();

  $('#client-q').addEventListener('input', (e) => {
    state.clientQuery = e.target.value;
    draw();
  });
  el.onclick = (e) => {
    const open = e.target.closest('[data-client-key]');
    if (open) return openClientProfile(open.dataset.clientKey);
    const chip = e.target.closest('[data-client-sort]');
    if (!chip) return;
    state.clientSort = chip.dataset.clientSort;
    for (const c of el.querySelectorAll('[data-client-sort]')) c.classList.toggle('on', c === chip);
    draw();
  };

  function clientRow(c, i, todayISO, isAway) {
    const first = c.name.split(' ')[0];
    const page = `${location.origin}/negocio?s=${encodeURIComponent(b.slug)}`;
    const invite = `¡Hola, ${first}! 👋 Hace tiempo que no te vemos por ${b.name}. ¿Te agendamos? Elige tu hora aquí: ${page}`;
    const hello = `¡Hola, ${first}! Te escribimos de ${b.name}.`;
    const facts = [
      c.visits ? `${c.visits} ${c.visits === 1 ? 'visita' : 'visitas'}` : 'Aún no ha venido',
      c.spent ? money(c.spent, b) : '',
      c.lastVisit ? `última ${agoText(daysBetweenISO(c.lastVisit, todayISO))}` : '',
    ].filter(Boolean);
    const badges = [
      c.nextDate ? `<span class="badge badge-confirmada">Próxima: ${esc(shortDay(c.nextDate))}</span>` : '',
      isAway ? '<span class="badge badge-away">No viene hace tiempo</span>' : '',
      c.noShows ? `<span class="badge badge-no_asistio">Faltó ${c.noShows} ${c.noShows === 1 ? 'vez' : 'veces'}</span>` : '',
      c.visits >= 5 ? '<span class="badge badge-vip">⭐ Frecuente</span>' : '',
    ].join('');
    return `
      <div class="client">
        <button type="button" class="client-main client-open" data-client-key="${esc(c.key)}" aria-label="Ver el perfil de ${esc(c.name)}">
          ${avatarHtml({ name: c.name }, 'avatar-sm client-avatar')}
          <span class="client-text">
            <span class="client-name">${esc(c.name)}</span>
            <span class="muted small">${facts.map(esc).join(' · ')}${c.lastService ? ` · ${esc(c.lastService)}` : ''}</span>
            ${badges ? `<span class="client-badges">${badges}</span>` : ''}
          </span>
        </button>
        <div class="client-actions">
          ${c.phone ? `<span class="muted small client-phone">${esc(prettyPhone(c.phone, b))}</span>
          <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${esc(waLink(c.phone, isAway ? invite : hello))}">${isAway ? 'Invitar' : 'WhatsApp'}</a>` : '<span class="muted small">sin celular</span>'}
        </div>
      </div>`;
  }
}

// Busca clientes por un nombre dictado: «Luis» encuentra a «Luis Pérez»; el nombre completo gana.
/** "el de Pérez", "Luis Prueba", "el segundo", "es nuevo": a cuál de los clientes parecidos se refiere. */
function whichClient(text, options) {
  const said = norm(text).split(/\s+/).map(sounds);
  if (said.some((w) => /^(ningun[oa]?|nueb[oa]|otr[oa])$/.test(w))) return 'new';
  const order = ['primer', 'segund', 'tercer', 'cuart'].findIndex((o) => said.some((w) => w.startsWith(o)));
  if (order >= 0 && options[order]) return options[order];
  if (said.some((w) => w.startsWith('ultim'))) return options.at(-1) ?? null;
  // Solo cuentan las palabras que distinguen a uno de los otros ("Pérez" sí, "Luis" no).
  const words = options.map((c) => norm(c.name).split(/\s+/).map(sounds));
  const hits = options.filter((c, i) => words[i].some((w) => w.length >= 3 && said.includes(w) && words.filter((o) => o.includes(w)).length === 1));
  return hits.length === 1 ? hits[0] : null;
}

// Cómo suena un nombre: el reconocimiento escribe "Jhonny", "Johnny" o "Yony" para la misma persona.
const sounds = (w) =>
  norm(w).replace(/h/g, '').replace(/ll|y/g, 'i').replace(/v/g, 'b').replace(/z|c(?=[ei])/g, 's').replace(/qu|c|k/g, 'k').replace(/(.)\1+/g, '$1').replace(/^j(?=[aeiou])/, 'i');

function clientMatches(name, clients) {
  const words = norm(name).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const withPhone = clients.filter((c) => c.phone);
  const exact = withPhone.filter((c) => norm(c.name) === words.join(' '));
  if (exact.length) return exact.slice(0, 4);
  const byWords = (same) => withPhone.filter((c) => {
    const theirs = norm(c.name).split(/\s+/);
    return words.every((w) => theirs.some((t) => same(w, t)));
  });
  const prefix = byWords((w, t) => t.startsWith(w));
  if (prefix.length) return prefix.slice(0, 4);
  // Si no, por cómo suena (solo palabras de 3 letras o más, para no confundir iniciales).
  return byWords((w, t) => w.length >= 3 && sounds(t).startsWith(sounds(w))).slice(0, 4);
}

// Contactos del celular: en la app, con su permiso; en Chrome de Android, con el selector del sistema.
const nativeContacts = () => (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.Contacts) || null;
const canPickContact = () => Boolean(nativeContacts() || navigator.contacts?.select);
let phoneBook = null; // se lee una vez por sesión: la agenda de un celular no cambia a cada rato

/** La agenda del celular dentro de Vení, con buscador. Devuelve el contacto elegido o null. */
function contactList(all) {
  return new Promise((resolve) => {
    const modal = document.createElement('div');
    modal.className = 'modal contact-modal';
    modal.innerHTML = `
      <div class="card modal-card" role="dialog" aria-modal="true" aria-labelledby="ct-title">
        <div class="cp-head" style="margin-bottom:4px"><h3 id="ct-title" style="flex:1;margin:0">Mis contactos <span class="muted small">${all.length}</span></h3><button type="button" class="cp-close" data-close aria-label="Cerrar">✕</button></div>
        <input class="ct-search" type="search" placeholder="Buscar por nombre o número" aria-label="Buscar contacto" autocomplete="off">
        <div class="ct-list" role="list"></div>
      </div>`;
    document.body.append(modal);
    const list = modal.querySelector('.ct-list');
    const search = modal.querySelector('.ct-search');
    let shown = [];
    const draw = () => {
      const words = norm(search.value).split(/\s+/).filter(Boolean);
      const digits = search.value.replace(/\D/g, '');
      shown = all.filter((c) => (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)) || (words.length && words.every((w) => norm(c.name).includes(w))) || !search.value.trim()).slice(0, 80);
      list.innerHTML = shown.length
        ? shown.map((c, i) => `<button type="button" class="ct-row known-row" role="listitem" data-ct="${i}">${avatarHtml({ name: c.name }, 'avatar-sm')}<span><b>${esc(c.name)}</b><small>${esc(c.phone)}</small></span></button>`).join('')
        : `<p class="muted ct-empty">${all.length ? 'Ningún contacto con ese nombre' : 'Tu agenda no tiene contactos con número'}</p>`;
    };
    const done = (c) => {
      modal.remove();
      resolve(c);
    };
    search.addEventListener('input', draw);
    modal.addEventListener('click', (e) => {
      const row = e.target.closest('[data-ct]');
      if (row) return done(shown[Number(row.dataset.ct)]);
      if (e.target === modal || e.target.closest('[data-close]')) done(null);
    });
    draw();
    search.focus();
  });
}

async function pickContact() {
  const native = nativeContacts();
  if (native) {
    phoneBook ??= native
      .getContacts({ projection: { name: true, phones: true } })
      .then(({ contacts }) =>
        contacts
          .flatMap((c) => (c.phones ?? []).slice(0, 1).map((p) => ({ name: c.name?.display || p.number, phone: p.number })))
          .filter((c) => c.phone)
          .sort((a, b) => a.name.localeCompare(b.name, 'es')),
      )
      .catch((err) => {
        phoneBook = null;
        throw new Error(/permission/i.test(err?.message ?? '') ? 'Vení necesita permiso para ver tus contactos. Actívalo en Ajustes › Apps › Vení › Permisos.' : 'No pude leer tus contactos.');
      });
    return contactList(await phoneBook);
  }
  const [c] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
  return c ? { name: c.name?.[0] ?? '', phone: c.tel?.[0] ?? '' } : null;
}

// Perfil de un cliente: cuándo vino, qué se hizo, cuánto gastó, con quién, y una nota para recordarlo.
const monthYear = (d) => new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
const dayWithYear = (d) =>
  new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

/** Resumen del historial: visitas, gasto, cada cuántos días viene y su servicio favorito. */
function clientSummary(appts) {
  const visits = appts.filter((a) => a.isVisit);
  const dates = [...new Set(visits.map((a) => a.date))].sort();
  const gaps = dates.slice(1).map((d, i) => daysBetweenISO(dates[i], d));
  const count = {};
  for (const a of visits) count[a.service] = (count[a.service] ?? 0) + 1;
  const fav = Object.entries(count).sort((x, y) => y[1] - x[1])[0];
  return {
    visits: visits.length,
    spent: visits.reduce((n, a) => n + a.price, 0),
    first: dates[0] ?? null,
    last: dates.at(-1) ?? null,
    everyDays: gaps.length ? Math.round(gaps.reduce((n, g) => n + g, 0) / gaps.length) : null,
    favorite: fav && fav[1] > 1 ? fav[0] : null,
    noShows: appts.filter((a) => a.status === 'no_asistio').length,
    next: appts.filter((a) => a.status === 'confirmada' && !a.isVisit).map((a) => a.date).sort()[0] ?? null,
  };
}

async function openClientProfile(key) {
  const b = state.biz;
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = '<div class="card modal-card client-profile" role="dialog" aria-modal="true" aria-label="Perfil del cliente"><div class="spinner"></div></div>';
  document.body.append(modal);
  document.body.style.overflow = 'hidden';
  const card = modal.firstElementChild;
  const close = () => {
    modal.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) close();
  });

  let p;
  try {
    p = await api(`/api/my/clients/profile?key=${encodeURIComponent(key)}`);
  } catch (err) {
    card.innerHTML = `<p>${esc(err.message)}</p><div class="actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-close>Cerrar</button></div>`;
    return;
  }
  const sum = clientSummary(p.appointments);
  const first = p.name.split(' ')[0];
  const fact = (v, l) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  const hello = `¡Hola, ${first}! Te escribimos de ${b.name}.`;
  const nextAppt = p.appointments.filter((a) => a.status === 'confirmada' && !a.isVisit).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start))[0];
  const SHOWN = 5;
  const visitRow = (a) => `
        <li class="cp-visit is-${a.isVisit ? 'completada' : a.status}">
          <div class="cp-when"><b>${esc(dayWithYear(a.date))}</b><span class="muted small">${esc(fmtTime(hhmm(a.start), b))}</span></div>
          <div class="cp-what">
            <div>${esc(a.service)} · ${esc(money(a.price, b))}${a.staffName ? ` <span class="muted">· con ${esc(a.staffName)}</span>` : ''}</div>
            ${a.note ? `<div class="muted small">«${esc(a.note)}»</div>` : ''}
          </div>
          <span class="badge badge-${a.isVisit ? 'completada' : a.status}">${a.isVisit ? 'Vino' : esc(STATUS_LABEL[a.status] ?? a.status)}</span>
        </li>`;
  const facts = [
    sum.favorite ? `Casi siempre se hace <b>${esc(sum.favorite)}</b>` : '',
    nextAppt ? `Próxima cita: <b>${esc(longDate(nextAppt.date))}, ${esc(fmtTime(hhmm(nextAppt.start), b))}</b>` : '',
    sum.noShows ? `Faltó <b>${sum.noShows} ${sum.noShows === 1 ? 'vez' : 'veces'}</b> sin avisar` : '',
  ].filter(Boolean);
  card.innerHTML = `
    <div class="cp-head">
      ${avatarHtml({ name: p.name }, 'avatar-sm cp-avatar')}
      <div class="cp-id">
        <h3>${esc(p.name)}</h3>
        <div class="muted small">${p.phone ? esc(prettyPhone(p.phone, b)) : 'sin celular'}${sum.first ? ` · cliente desde ${esc(monthYear(sum.first))}` : ''}</div>
      </div>
      <button type="button" class="cp-close" data-close aria-label="Cerrar">✕</button>
    </div>
    <div class="cp-actions">
      <button type="button" class="btn btn-sm" data-cp-book>Agendar cita</button>
      ${p.phone ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${esc(waLink(p.phone, hello))}">WhatsApp</a>
      <a class="btn btn-ghost btn-sm" href="tel:+${esc(p.phone)}">Llamar</a>` : ''}
    </div>
    <div class="stats stats4 cp-stats">
      ${fact(String(sum.visits), sum.visits === 1 ? 'visita' : 'visitas')}
      ${fact(money(sum.spent, b), 'gastado en total')}
      ${fact(sum.last ? agoText(daysBetweenISO(sum.last, p.today)) : '—', 'última visita')}
      ${fact(sum.everyDays ? `${sum.everyDays} días` : '—', 'suele volver cada')}
    </div>
    ${facts.length ? `<ul class="cp-facts">${facts.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}
    <form class="cp-note" novalidate>
      <label for="cp-note">Notas sobre ${esc(first)} <span class="muted">(solo las ves tú)</span></label>
      <textarea id="cp-note" name="note" maxlength="1000" rows="2" placeholder="Ej.: degradado bajo, máquina 1 a los lados, le gusta conversar de béisbol">${esc(p.note)}</textarea>
      <div class="cp-note-bar">
        <span class="muted small" id="cp-saved">${p.noteAt ? `Guardada ${esc(since(p.noteAt))}` : ''}</span>
        <button type="submit" class="btn btn-sm" disabled>Guardar nota</button>
      </div>
    </form>
    <h4 class="cp-title">Historial <span class="muted">(${p.appointments.length})</span></h4>
    <ol class="cp-history">${p.appointments.slice(0, SHOWN).map(visitRow).join('')}</ol>
    ${p.appointments.length > SHOWN ? `<button type="button" class="link-btn cp-more" data-cp-more>Ver las ${p.appointments.length} citas</button>` : ''}`;

  card.querySelector('[data-cp-more]')?.addEventListener('click', (e) => {
    card.querySelector('.cp-history').innerHTML = p.appointments.map(visitRow).join('');
    e.currentTarget.remove();
  });
  card.querySelector('[data-cp-book]').addEventListener('click', async () => {
    if (!state.activeServices) state.activeServices = (await myServices()).services.filter((s) => s.active);
    const fav = state.activeServices.find((s) => s.name === (sum.favorite ?? p.appointments.find((a) => a.isVisit)?.service));
    close();
    openAddAppointment({ name: p.name, phone: p.phone ? prettyPhone(p.phone, b) : '', serviceId: fav?.id });
  });
  const form = card.querySelector('.cp-note');
  const save = form.querySelector('[type=submit]');
  let savedNote = p.note;
  const grow = () => {
    form.note.style.height = 'auto';
    form.note.style.height = `${Math.min(form.note.scrollHeight + 2, 240)}px`;
  };
  form.note.addEventListener('input', () => {
    save.disabled = form.note.value === savedNote;
    grow();
  });
  requestAnimationFrame(grow);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const done = busy(form.querySelector('[type=submit]'));
    try {
      await api('/api/my/clients/note', { method: 'PUT', body: { key: p.key, note: form.note.value } });
      savedNote = form.note.value;
      card.querySelector('#cp-saved').textContent = 'Guardada ahora';
      toast('Nota guardada');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      done();
      save.disabled = form.note.value === savedNote;
    }
  });
}

const norm = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const shortDay = (d) => new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

// ---------- Resumen del mes ----------

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return `${MONTHS[mo - 1][0].toUpperCase()}${MONTHS[mo - 1].slice(1)} ${y}`;
};
const shiftMonth = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const SOURCE_LABEL = { qr: 'Cartel QR', instagram: 'Instagram', whatsapp: 'WhatsApp', google: 'Google', facebook: 'Facebook', tiktok: 'TikTok', veni: 'Desde Vení', directo: 'Enlace directo', otro: 'Otros' };

async function renderStats(el, ticket) {
  const b = state.biz;
  const s = await api(`/api/my/stats${state.statsMonth ? `?month=${state.statsMonth}` : ''}`);
  if (stale(ticket)) return;
  state.statsMonth = s.month;
  const t = s.totals;
  const thisMonth = todayIn(b.tz).slice(0, 7);

  const change = (now, before) => {
    if (!before) return now ? '<span class="delta up">nuevo</span>' : '';
    const pct = Math.round(((now - before) / before) * 100);
    if (!pct) return '<span class="delta">igual que el mes anterior</span>';
    return `<span class="delta ${pct > 0 ? 'up' : 'down'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs. ${esc(MONTHS[Number(s.prevMonth.slice(5)) - 1])}</span>`;
  };
  const bars = (rows, { value, label, sub }) => {
    const max = Math.max(...rows.map(value), 1);
    return rows
      .map(
        (r) => `
      <div class="bar-row">
        <div class="bar-label"><span>${label(r)}</span><b>${sub(r)}</b></div>
        <div class="bar"><span style="width:${Math.max(4, (value(r) / max) * 100)}%"></span></div>
      </div>`,
      )
      .join('');
  };
  const WD = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const order = [1, 2, 3, 4, 5, 6, 0].map((i) => ({ i, n: s.byWeekday[i] }));
  const best = order.reduce((x, y) => (y.n > x.n ? y : x), order[0]);
  const showRate = t.visits + t.noShows ? Math.round((t.noShows / (t.visits + t.noShows)) * 100) : 0;

  el.innerHTML = `
    <div class="panel-head load-in">
      <div><h2 style="margin:0">Resumen del mes</h2><p class="muted small" style="margin:4px 0 0">Cuenta las citas atendidas (y las confirmadas que ya pasaron).</p></div>
      <div class="month-nav">
        <button type="button" class="btn btn-ghost btn-sm" data-month="${shiftMonth(s.month, -1)}" aria-label="Mes anterior">‹</button>
        <b>${esc(monthLabel(s.month))}</b>
        <button type="button" class="btn btn-ghost btn-sm" data-month="${shiftMonth(s.month, 1)}" aria-label="Mes siguiente" ${s.month >= thisMonth ? 'disabled' : ''}>›</button>
      </div>
    </div>

    <div class="stats stats4 load-in" style="--d:1">
      <div class="stat"><span>Ingresos</span><b>${priceHtml(t.revenue, b, { block: true })}</b>${change(t.revenue, s.previous.revenue)}</div>
      <div class="stat"><span>Citas atendidas</span><b>${t.visits}</b>${change(t.visits, s.previous.visits)}</div>
      <div class="stat"><span>Ticket promedio</span><b>${money(t.avgTicket, b)}</b><span class="stat-sub">por cita</span></div>
      <div class="stat"><span>Clientes</span><b>${t.clients}</b><span class="stat-sub">${t.newClients} ${t.newClients === 1 ? 'nuevo' : 'nuevos'}</span></div>
    </div>

    ${
      s.isCurrent && t.upcoming
        ? `<p class="stats-note load-in" style="--d:2">📅 Quedan <b>${t.upcoming}</b> ${t.upcoming === 1 ? 'cita confirmada' : 'citas confirmadas'} este mes por <b>${priceHtml(t.upcomingRevenue, b)}</b> más.</p>`
        : ''
    }

    <div class="stats-grid">
      <div class="card reveal">
        <h3>Servicios más pedidos</h3>
        ${s.services.length ? bars(s.services, { value: (r) => r.count, label: (r) => esc(r.name), sub: (r) => `${r.count} · ${esc(money(r.revenue, b))}` }) : '<p class="muted small">Sin citas atendidas este mes.</p>'}
      </div>
      <div class="card reveal" style="--i:1">
        <h3>Días con más trabajo</h3>
        ${
          t.visits
            ? bars(order, { value: (r) => r.n, label: (r) => WD[r.i], sub: (r) => String(r.n) }) +
              `<p class="muted small" style="margin:10px 0 0">El día más lleno: <b>${WD[best.i]}</b>.</p>`
            : '<p class="muted small">Sin citas atendidas este mes.</p>'
        }
      </div>
      ${
        s.staff.length
          ? `<div class="card reveal" style="--i:2">
        <h3>Equipo</h3>
        ${bars(s.staff, { value: (r) => r.revenue, label: (r) => esc(r.name), sub: (r) => `${r.count} citas · ${esc(money(r.revenue, b))}` })}
      </div>`
          : ''
      }
      <div class="card reveal" style="--i:3">
        <h3>Visitas a tu página</h3>
        ${
          s.page.visitors || s.page.views
            ? `<div class="visits-top"><div><b>${s.page.visitors}</b><span>${s.page.visitors === 1 ? 'persona' : 'personas'} la vieron</span>${change(s.page.visitors, s.previous.visitors)}</div>
               <div><b>${s.page.visitors ? Math.min(100, Math.round((s.page.bookings / s.page.visitors) * 100)) : 0}%</b><span>agendaron (${s.page.bookings} ${s.page.bookings === 1 ? 'reserva' : 'reservas'})</span></div></div>
               ${bars(s.page.sources, { value: (r) => r.visitors || r.views, label: (r) => esc(SOURCE_LABEL[r.source] ?? r.source), sub: (r) => String(r.visitors) })}
               <p class="muted small" style="margin:10px 0 0">${s.page.views} ${s.page.views === 1 ? 'visita' : 'visitas'} en total. Tus propias visitas no cuentan.</p>`
            : '<p class="muted small">Todavía nadie abrió tu página este mes. Comparte tu enlace en tu Instagram y tus estados de WhatsApp.</p>'
        }
      </div>
      <div class="card reveal" style="--i:4">
        <h3>Reservas y asistencia</h3>
        <ul class="stats-list">
          <li><span>Agendadas en línea</span><b>${t.online} de ${t.booked}</b></li>
          <li><span>Canceladas</span><b>${t.cancels}</b></li>
          <li><span>No vinieron</span><b>${t.noShows}${showRate ? ` <span class="muted small">(${showRate}%)</span>` : ''}</b></li>
          <li><span>Reseñas</span><b>${t.reviews ? `${t.reviews} · ★ ${t.rating.toLocaleString('es')}` : '0'}</b></li>
        </ul>
      </div>
    </div>`;

  el.onclick = (e) => {
    const btn = e.target.closest('[data-month]');
    if (!btn || btn.disabled) return;
    state.statsMonth = btn.dataset.month;
    renderTab();
  };
}

// ---------- Seña por Pago Móvil (opcional) ----------

function depositLine(a) {
  const d = a.deposit;
  if (!d || a.status === 'cancelada') return '';
  const b = state.biz;
  const amount = esc(money(d.amount, b));
  if (d.status === 'pagado') {
    return `<div class="appt-sena"><span class="badge badge-completada">✓ Seña ${amount}</span>
      <button type="button" class="link-btn" data-deposit="pendiente" data-id="${a.id}">Deshacer</button></div>`;
  }
  return `<div class="appt-sena"><span class="badge badge-sena">${d.status === 'reportado' ? `Seña reportada · ref. ${esc(d.ref)}` : `Seña pendiente · ${amount}`}</span>
    <button type="button" class="btn btn-sm ${d.status === 'reportado' ? '' : 'btn-ghost'}" data-deposit="pagado" data-id="${a.id}">Confirmar seña</button></div>`;
}

function depositSettingsHtml() {
  const b = state.biz;
  if (!b.bolivares || !b.depositConfig) return '';
  const d = b.depositConfig;
  const banks = Object.entries(b.banks || {});
  return `
    <div class="card form-card dep-settings" style="margin-top:20px">
      <h3>Seña por Pago Móvil <span class="muted small" style="font-weight:500">(opcional)</span></h3>
      <p class="muted small" style="margin-top:0">Pide un adelanto para apartar la hora: así faltan menos. El cliente ve tus datos de Pago Móvil al agendar, te envía la referencia y tú la confirmas en la agenda.</p>
      <form id="dep-form" novalidate>
        <div id="dep-error"></div>
        <label class="small" style="display:flex;gap:8px;align-items:center;font-weight:600">
          <input type="checkbox" name="on" style="width:auto" ${d.on ? 'checked' : ''}> Pedir seña al agendar en línea
        </label>
        <div class="dep-fields" ${d.on ? '' : 'hidden'}>
          <div class="field"><label for="dep-type">Tipo de seña</label>
            <select id="dep-type" name="type">
              <option value="fijo" ${d.type === 'fijo' ? 'selected' : ''}>Monto fijo (en $)</option>
              <option value="pct" ${d.type === 'pct' ? 'selected' : ''}>Porcentaje del servicio</option>
            </select></div>
          <div class="field"><label for="dep-amount" id="dep-amount-label">${d.type === 'pct' ? 'Porcentaje (%)' : 'Monto ($)'}</label>
            <input id="dep-amount" name="amount" inputmode="decimal" value="${esc(String(d.amount ?? ''))}" placeholder="${d.type === 'pct' ? '30' : '2'}"></div>
          <div class="field"><label for="dep-bank">Banco</label>
            <select id="dep-bank" name="bank"><option value="">Elige tu banco</option>${banks
              .map(([k, v]) => `<option value="${k}" ${d.bank === k ? 'selected' : ''}>${k} · ${esc(v)}</option>`)
              .join('')}</select></div>
          <div class="field"><label for="dep-phone">Celular de Pago Móvil</label>
            <input id="dep-phone" name="phone" type="tel" inputmode="tel" value="${esc(d.phone)}" placeholder="0414-1234567"></div>
          <div class="field"><label for="dep-doc">Cédula o RIF</label>
            <input id="dep-doc" name="doc" value="${esc(d.doc)}" placeholder="V-12345678" autocapitalize="characters"></div>
          <div class="field"><label for="dep-holder">Titular <span class="muted">(opcional)</span></label>
            <input id="dep-holder" name="holder" maxlength="80" value="${esc(d.holder)}"></div>
        </div>
        <p class="hint" style="margin:0 0 12px">Las citas que agregas tú desde el panel no piden seña.</p>
        <button class="btn" type="submit">Guardar seña</button>
      </form>
    </div>`;
}

function bindDepositSettings() {
  const form = $('#dep-form');
  if (!form) return;
  form.on.onchange = () => {
    form.querySelector('.dep-fields').hidden = !form.on.checked;
  };
  form.type.onchange = () => {
    const pct = form.type.value === 'pct';
    $('#dep-amount-label').textContent = pct ? 'Porcentaje (%)' : 'Monto ($)';
    form.amount.placeholder = pct ? '30' : '2';
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    e.stopPropagation(); // que no lo reciba el manejador general de la pestaña
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const { business } = await api('/api/my/deposit', {
        method: 'PUT',
        body: {
          on: form.on.checked,
          type: form.type.value,
          amount: form.amount.value,
          bank: form.bank.value,
          phone: form.phone.value,
          doc: form.doc.value,
          holder: form.holder.value,
        },
      });
      state.biz = business;
      $('#dep-error').innerHTML = '';
      toast(form.on.checked ? 'Listo: tus clientes verán la seña al agendar.' : 'Seña desactivada');
    } catch (err) {
      $('#dep-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- Reseñas: ver todas, responder y ocultar comentarios ----------

const REVIEW_FILTERS = [['todas', 'Todas'], ['sin', 'Sin responder'], ['bajas', '1 a 3 estrellas'], ['ocultas', 'Ocultas']];

async function renderReviews(el, ticket) {
  const { summary, reviews } = await api('/api/my/reviews');
  if (stale(ticket)) return;
  const filter = state.reviewFilter ?? 'todas';
  const when = (t) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  const stars = (n) => `<span class="stars" aria-label="${n} de 5 estrellas">${'★'.repeat(n)}<span class="stars-off">${'★'.repeat(5 - n)}</span></span>`;
  const max = Math.max(1, ...summary.dist);
  const pending = reviews.filter((r) => r.comment && !r.reply && !r.hidden).length;
  const link = `${location.origin}/negocio?s=${encodeURIComponent(state.biz.slug)}#resenas`;

  const row = (r) => `
    <article class="rv-item ${r.hidden ? 'is-hidden' : ''}" data-review="${r.id}">
      <div class="rv-top">${stars(r.stars)}<span class="muted small">${esc(when(r.at))}</span></div>
      <div class="small"><b>${esc(r.clientName)}</b>${r.serviceName ? ` · ${esc(r.serviceName)}` : ''}</div>
      ${r.comment ? `<p class="rv-text">${esc(r.comment)}</p>` : '<p class="muted small rv-text">Solo dejó estrellas.</p>'}
      ${r.photos.length ? `<div class="review-photos">${r.photos.map((p) => `<a href="${esc(p.url)}" target="_blank" rel="noopener"><img class="review-photo" src="${esc(p.url)}" alt="Foto del cliente" loading="lazy"></a>`).join('')}</div>` : ''}
      ${r.hidden ? `<p class="rv-flag small">Comentario oculto${r.hiddenReason ? `: ${esc(r.hiddenReason)}` : ''}. Las estrellas siguen contando en tu promedio.</p>` : ''}
      ${r.reply ? `<div class="rv-reply"><b>Tu respuesta</b><p>${esc(r.reply)}</p></div>` : ''}
      <form class="rv-form" hidden>
        <textarea name="reply" maxlength="500" rows="3" placeholder="Gracias por venir, ¡te esperamos pronto!">${esc(r.reply)}</textarea>
        <div class="actions"><button class="btn btn-sm" type="submit">Publicar respuesta</button><button class="btn btn-ghost btn-sm" type="button" data-rv="cancel">Cancelar</button></div>
      </form>
      <div class="actions rv-actions">
        ${r.comment && !r.hidden ? `<button class="btn btn-ghost btn-sm" type="button" data-rv="reply">${r.reply ? 'Editar respuesta' : 'Responder'}</button>` : ''}
        ${r.reply ? '<button class="btn btn-ghost btn-sm" type="button" data-rv="unreply">Borrar respuesta</button>' : ''}
        ${r.comment ? `<button class="btn btn-ghost btn-sm" type="button" data-rv="${r.hidden ? 'show' : 'hide'}">${r.hidden ? 'Volver a mostrar' : 'Ocultar comentario'}</button>` : ''}
        ${r.stars >= 4 && !r.hidden ? '<button class="btn btn-sm rv-story" type="button" data-rv="story">Subir a mi historia</button>' : ''}
      </div>
    </article>`;

  const draw = () => {
    const f = state.reviewFilter ?? 'todas';
    const list = reviews.filter((r) => (f === 'sin' ? r.comment && !r.reply && !r.hidden : f === 'bajas' ? r.stars <= 3 : f === 'ocultas' ? r.hidden : true));
    $('#rv-list').innerHTML = list.length
      ? list.map(row).join('')
      : `<div class="empty">${reviews.length ? 'No hay reseñas con este filtro.' : 'Aún no tienes reseñas. Después de cada cita, toca «Pedir reseña» en la agenda o deja que Vení se la pida al cliente.'}</div>`;
  };

  el.innerHTML = `
    <div class="panel-head load-in">
      <div><h2 style="margin:0">Reseñas</h2><p class="muted small" style="margin:4px 0 0">Lo que dicen tus clientes. Solo opinan quienes tuvieron una cita contigo.</p></div>
      <button class="btn btn-ghost btn-sm" type="button" id="rv-share">Copiar enlace a mis reseñas</button>
    </div>
    <div class="rv-summary card load-in" style="--d:1">
      <div class="rv-avg"><b>${summary.avg != null ? String(summary.avg).replace('.', ',') : '–'}</b>${summary.avg != null ? stars(Math.round(summary.avg)) : ''}<span class="muted small">${summary.count} ${summary.count === 1 ? 'reseña' : 'reseñas'}</span></div>
      <div class="rv-bars">${[5, 4, 3, 2, 1].map((n) => `<div class="rv-bar"><span>${n} ★</span><i><em style="width:${(summary.dist[n - 1] / max) * 100}%"></em></i><span>${summary.dist[n - 1]}</span></div>`).join('')}</div>
    </div>
    ${pending ? `<p class="small client-tip load-in" style="--d:2">💬 Tienes ${pending} ${pending === 1 ? 'comentario sin responder' : 'comentarios sin responder'}. Responder muestra que te importan tus clientes.</p>` : ''}
    <div class="chips load-in" style="--d:2" role="tablist">${REVIEW_FILTERS.map(([k, l]) => `<button type="button" class="chip ${k === filter ? 'on' : ''}" data-rv-filter="${k}">${esc(l)}</button>`).join('')}</div>
    <div id="rv-list" class="rv-list"></div>`;
  draw();

  const save = async (id, path, body, msg) => {
    try {
      await api(`/api/my/reviews/${id}/${path}`, { method: path === 'reply' ? 'PUT' : 'POST', body });
      toast(msg, 'ok');
      if (!stale(ticket)) renderTab();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  el.onclick = async (e) => {
    const f = e.target.closest('[data-rv-filter]');
    if (f) {
      state.reviewFilter = f.dataset.rvFilter;
      $$('[data-rv-filter]').forEach((b) => b.classList.toggle('on', b === f));
      return draw();
    }
    if (e.target.closest('#rv-share')) {
      try {
        await navigator.clipboard.writeText(link);
        toast('Enlace copiado. Compártelo en tus estados.', 'ok');
      } catch {
        prompt('Copia este enlace:', link);
      }
      return;
    }
    const btn = e.target.closest('[data-rv]');
    if (!btn) return;
    const item = btn.closest('[data-review]');
    const id = item.dataset.review;
    const form = item.querySelector('.rv-form');
    const act = btn.dataset.rv;
    if (act === 'story') {
      const r = reviews.find((x) => String(x.id) === id);
      if (r) shareReviewStory(r, btn);
      return;
    }
    if (act === 'reply') {
      form.hidden = false;
      item.querySelector('.rv-actions').hidden = true;
      form.querySelector('textarea').focus();
    } else if (act === 'cancel') {
      form.hidden = true;
      item.querySelector('.rv-actions').hidden = false;
    } else if (act === 'unreply') {
      if (confirm('¿Borrar tu respuesta?')) save(id, 'reply', { reply: '' }, 'Respuesta borrada');
    } else if (act === 'hide') {
      const reason = prompt('¿Por qué lo ocultas? (opcional, solo lo ves tú)\nEj.: ofensivo, no es cliente, spam', '');
      if (reason !== null) save(id, 'hide', { hidden: true, reason }, 'Comentario oculto. Las estrellas siguen contando.');
    } else if (act === 'show') {
      save(id, 'hide', { hidden: false }, 'Comentario visible otra vez');
    }
  };
  el.onsubmit = (e) => {
    const form = e.target.closest('.rv-form');
    if (!form) return;
    e.preventDefault();
    const reply = form.reply.value.trim();
    if (!reply) return toast('Escribe tu respuesta', 'error');
    save(form.closest('[data-review]').dataset.review, 'reply', { reply }, 'Respuesta publicada');
  };
}

// ---------- Compartir: reseñas en historias y cartel con QR ----------

const shortLinkOf = (slug) => `${location.host}/n/${slug}`;

function deliveredToast(result, what) {
  if (result === 'update') toast('Actualiza la app de Vení a la versión 1.5 para compartir desde aquí, o hazlo desde la web.', 'error');
  else if (result === 'downloaded') toast(`${what} descargado. Pásalo a tu celular para subirlo.`, 'ok');
}

/** Arma la imagen de la reseña (1080 × 1920) y abre «compartir» para subirla a la historia. */
async function shareReviewStory(review, btn) {
  const b = state.biz;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Preparando…';
  try {
    const blob = await storyImage({
      review,
      biz: b,
      pal: paletteOf(b.style, state.config.colors),
      link: shortLinkOf(b.slug),
    });
    const res = await deliver(blob, `resena-${b.slug}.png`, { title: `Reseña de ${b.name}`, text: `Agenda tu cita: ${location.origin}/n/${b.slug}?ref=instagram` });
    deliveredToast(res, 'Archivo');
  } catch (err) {
    console.error(err);
    toast('No se pudo armar la imagen. Inténtalo otra vez.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

/** Cartel tamaño carta con el código QR de la página, en los colores del negocio o en blanco y negro. */
async function openPoster() {
  const b = state.biz;
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = `
    <div class="card modal-card poster-card" role="dialog" aria-modal="true" aria-labelledby="poster-title">
      <h3 id="poster-title" style="margin:0">Cartel con QR para tu local</h3>
      <p class="muted small" style="margin:4px 0 14px">Pégalo en el espejo, la caja o la puerta. Tus clientes lo escanean con la cámara y agendan su próxima cita.</p>
      <div class="seg poster-mode" role="radiogroup" aria-label="Colores del cartel">
        <label><input type="radio" name="poster-mode" value="color" checked><span>Con mis colores</span></label>
        <label><input type="radio" name="poster-mode" value="bn"><span>Blanco y negro</span></label>
      </div>
      <div class="poster-preview"><img alt="Vista previa del cartel" hidden><span class="muted small">Preparando el cartel…</span></div>
      <div class="actions" style="justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-close>Cerrar</button>
        <button type="button" class="btn btn-ghost" data-poster-get="png" disabled>Imagen</button>
        <button type="button" class="btn" data-poster-get="pdf" disabled>PDF para imprimir</button>
      </div>
    </div>`;
  document.body.append(modal);
  document.body.style.overflow = 'hidden';
  const img = modal.querySelector('.poster-preview img');
  const wait = modal.querySelector('.poster-preview span');
  let preview = '';
  const close = () => {
    modal.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
    if (preview) URL.revokeObjectURL(preview);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);

  let qr;
  try {
    qr = await api('/api/my/qr');
  } catch (err) {
    wait.textContent = err.message;
    return;
  }
  const opts = () => ({
    biz: b,
    pal: paletteOf(b.style, state.config.colors),
    qr,
    link: qr.short,
    mode: modal.querySelector('[name="poster-mode"]:checked').value,
  });
  const draw = async () => {
    wait.hidden = false;
    const blob = await posterImage(opts());
    if (preview) URL.revokeObjectURL(preview);
    preview = URL.createObjectURL(blob);
    img.src = preview;
    img.hidden = false;
    wait.hidden = true;
    modal.querySelectorAll('[data-poster-get]').forEach((x) => (x.disabled = false));
  };
  draw();

  modal.addEventListener('change', (e) => e.target.name === 'poster-mode' && draw());
  modal.addEventListener('click', async (e) => {
    if (e.target === modal || e.target.closest('[data-close]')) return close();
    const get = e.target.closest('[data-poster-get]');
    if (!get) return;
    const kind = get.dataset.posterGet;
    const label = get.textContent;
    get.disabled = true;
    get.textContent = 'Preparando…';
    try {
      const o = opts();
      const blob = kind === 'pdf' ? await posterPdf(o) : await posterImage(o);
      const res = await deliver(blob, `cartel-${b.slug}${o.mode === 'bn' ? '-bn' : ''}.${kind}`, { title: `Cartel de ${b.name}` });
      deliveredToast(res, kind === 'pdf' ? 'PDF' : 'Archivo');
    } catch (err) {
      console.error(err);
      toast('No se pudo armar el cartel. Inténtalo otra vez.', 'error');
    } finally {
      get.disabled = false;
      get.textContent = label;
    }
  });
}

// ---------- Ubicación del local (para «Cerca de mí» y el botón del mapa) ----------

/** Saca las coordenadas de un enlace de Google Maps o de un texto «10.65, -71.63». */
function coordsFrom(text) {
  const s = decodeURIComponent(String(text || ''));
  const m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function locationSettingsHtml() {
  const loc = state.biz.location;
  return `
    <div class="card reveal loc-card" id="loc-card">
      <h3>Ubicación en el mapa</h3>
      <p class="muted small">Con tu ubicación, apareces en «Cerca de mí» y el botón «Ver en el mapa» lleva justo a tu local.</p>
      <p class="small loc-state">${loc ? `✅ Marcada · <a href="https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}" target="_blank" rel="noopener">ver en Google Maps</a>` : '⚠️ Todavía no la marcaste.'}</p>
      <div class="actions">
        <button type="button" class="btn btn-sm" data-loc="here">📍 Estoy en mi local: usar mi ubicación</button>
        ${loc ? '<button type="button" class="btn btn-ghost btn-sm" data-loc="clear">Quitar</button>' : ''}
      </div>
      <details class="loc-paste">
        <summary class="small">O pega el enlace de Google Maps de tu local</summary>
        <div class="loc-row"><input type="text" id="loc-link" placeholder="https://www.google.com/maps/place/…/@10.65,-71.63" autocomplete="off"><button type="button" class="btn btn-ghost btn-sm" data-loc="link">Guardar</button></div>
        <p class="muted small">En Google Maps busca tu local, toca «Compartir» → «Copiar enlace». Si el enlace es corto (maps.app.goo.gl), ábrelo primero en el navegador y copia la dirección larga.</p>
      </details>
    </div>`;
}

function bindLocationSettings() {
  const card = $('#loc-card');
  if (!card) return;
  const save = async (body, msg) => {
    try {
      const { business } = await api('/api/my/location', { method: 'PUT', body });
      state.biz = business;
      card.outerHTML = locationSettingsHtml();
      bindLocationSettings();
      toast(msg, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  card.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-loc]');
    if (!btn) return;
    const act = btn.dataset.loc;
    if (act === 'clear') return save({ lat: null, lng: null }, 'Ubicación quitada');
    if (act === 'link') {
      const c = coordsFrom($('#loc-link').value);
      if (!c) return toast('No encontramos la ubicación en ese enlace. Prueba con el enlace largo de Google Maps.', 'error');
      return save(c, 'Ubicación guardada');
    }
    if (!navigator.geolocation) return toast('Tu navegador no deja ver la ubicación.', 'error');
    btn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.disabled = false;
        if (pos.coords.accuracy > 300 && !confirm(`La ubicación tiene un margen de unos ${Math.round(pos.coords.accuracy)} m. ¿Guardarla igual?`)) return;
        save({ lat: pos.coords.latitude, lng: pos.coords.longitude }, 'Ubicación guardada');
      },
      (err) => {
        btn.disabled = false;
        toast(err.code === 1 ? 'Permite la ubicación en tu navegador para usar esta opción, o pega el enlace de Google Maps.' : 'No pudimos saber dónde estás. Intenta de nuevo.', 'error');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

// ---------- Mi plan ----------

// Lo que trae cada plan, en el orden en que se muestra (lo mismo que dice la portada).
const PLAN_FEATURES = {
  basico: ['Tu página de citas con tu enlace', 'Reservas y agenda sin límite', 'Servicios, horario y hasta 6 fotos', '1 profesional', 'Recordatorio por WhatsApp con un toque', 'Cartel con código QR'],
  pro: ['Todo lo del Básico', 'Avisos al celular de cada cita', 'Dictar citas con la voz', 'Seña por Pago Móvil', 'Fichas de clientes con notas', 'Estadísticas de tus citas y visitas', 'Responder reseñas', 'Hasta 5 profesionales', '30 fotos y 5 videos'],
  elite: ['Todo lo del Pro', 'Profesionales sin límite', 'Insignia dorada «Negocio Élite»', 'Primero en la búsqueda de tu ciudad', 'Te armamos tu página', 'Reporte del mes por WhatsApp', 'Tus citas en Excel', 'Atención por WhatsApp en menos de 1 hora', '60 fotos y 15 videos'],
};
const fullDate = (ms) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ms));
const GRACE_MS = 3 * 864e5;

function planStatusText(p) {
  if (p.forever) return `Tu plan ${p.name} no vence. Eres de los primeros negocios en Vení: gracias por confiar desde el principio.`;
  if (p.expired) return 'Tu plan venció y tu página no está recibiendo reservas. Elige un plan para reactivarla; no se borró nada.';
  if (p.grace) return `Tu plan venció. Tu página sigue recibiendo reservas hasta el ${fullDate(p.until + GRACE_MS)}.`;
  if (p.trial) return `Te quedan ${p.daysLeft} ${p.daysLeft === 1 ? 'día' : 'días'} de prueba con todo lo del plan Pro, hasta el ${fullDate(p.until)}.`;
  return `Activo hasta el ${fullDate(p.until)} (${p.daysLeft} ${p.daysLeft === 1 ? 'día' : 'días'}).`;
}

function planBannerHtml(p) {
  if (!p || p.forever) return '';
  const btn = '<button type="button" class="btn btn-sm" data-go-plan>Ver planes</button>';
  if (p.expired) return `<div class="banner banner-warn plan-banner"><div><b>Tu página no está recibiendo reservas.</b> Tu plan venció; elige uno para que tus clientes vuelvan a agendar.</div>${btn}</div>`;
  if (p.grace) return `<div class="banner banner-warn plan-banner"><div><b>Tu plan venció.</b> Paga antes del ${fullDate(p.until + GRACE_MS)} para seguir recibiendo reservas.</div>${btn}</div>`;
  if (p.trial && p.daysLeft <= 10) return `<div class="banner plan-banner"><div><b>Te ${p.daysLeft === 1 ? 'queda 1 día' : `quedan ${p.daysLeft} días`} de prueba del plan Pro.</b> Elige tu plan para seguir sin cortes.</div>${btn}</div>`;
  if (!p.trial && p.daysLeft <= 5) return `<div class="banner plan-banner"><div><b>Tu plan ${esc(p.name)} vence en ${p.daysLeft} ${p.daysLeft === 1 ? 'día' : 'días'}.</b></div>${btn}</div>`;
  return '';
}

function proLockHtml(what) {
  return `
    <div class="card pro-lock">
      <span class="pro-lock-ico">${ICON.lock}</span>
      <h3>Esto viene con el plan Pro</h3>
      <p class="muted">${esc(what)}. Tu plan es ${esc(state.biz.plan?.name ?? 'Básico')}.</p>
      <button type="button" class="btn" data-go-plan>Ver planes</button>
    </div>`;
}

async function renderPlan(el, ticket) {
  const [data, rates] = await Promise.all([api('/api/my/plan'), api('/api/rates').catch(() => ({}))]);
  if (stale(ticket)) return;
  const p = data.plan;
  state.biz.plan = p;
  let period = 'mes';
  let picked = null;
  const price = (x) => (period === 'año' ? x.year : x.month);
  const bsOf = (usd) => (rates.usd && state.biz.bolivares ? ` · Bs. ${new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(usd * rates.usd)} a la tasa BCV de hoy` : '');
  const STATUS = { pendiente: 'Esperando revisión', aprobado: 'Confirmado', rechazado: 'No lo encontramos' };

  const card = (x) => {
    const current = x.key === p.key && !p.trial && !p.expired;
    return `
      <div class="plan-card ${x.key === 'pro' ? 'featured' : ''} ${current ? 'current' : ''}">
        ${x.key === 'pro' ? '<span class="plan-tag">El más elegido</span>' : ''}
        <h3>${esc(x.name)}</h3>
        <p class="plan-price"><b>$${price(x)}</b><span>/${period}</span></p>
        <ul class="plan-feats">${PLAN_FEATURES[x.key].map((f) => `<li>${ICON.check}${esc(f)}</li>`).join('')}</ul>
        <button type="button" class="btn ${x.key === 'pro' ? '' : 'btn-ghost'}" data-pick="${x.key}">${current ? (p.forever ? 'Tu plan' : `Renovar ${esc(x.name)}`) : `Elegir ${esc(x.name)}`}</button>
      </div>`;
  };

  const draw = () => {
    el.innerHTML = `
      <div class="card form-card plan-now">
        <span class="eyebrow">Tu plan</span>
        <h3>${esc(p.name)}${p.trial ? ' · prueba' : ''}${p.forever ? ' · sin vencimiento' : ''}</h3>
        <p class="muted" style="margin:6px 0 0">${planStatusText(p)}</p>
        ${p.limits.elite ? `<a class="btn btn-sm btn-ghost" style="margin-top:14px" href="/api/my/export.csv" download>Descargar mis citas para Excel</a>` : ''}
      </div>
      <div class="period-switch" role="group" aria-label="Forma de pago">
        <button type="button" data-period="mes" aria-pressed="${period === 'mes'}">Mensual</button>
        <button type="button" data-period="año" aria-pressed="${period === 'año'}">Anual <small>2 meses gratis</small></button>
      </div>
      <div class="plan-grid">${data.plans.map(card).join('')}</div>
      <div id="pay-box"></div>
      ${
        data.payments.length
          ? `<div class="card form-card" style="margin-top:20px"><h3>Tus pagos</h3><ul class="pay-list">${data.payments
              .map((x) => `<li><span>${esc(x.planName)} · ${x.period === 'año' ? '1 año' : '1 mes'} · $${x.amount} por ${esc(x.methodLabel)}<small>Ref. ${esc(x.ref)} · ${fullDate(x.createdAt)}</small></span><span class="pay-status ${x.status}">${STATUS[x.status] ?? esc(x.status)}</span></li>`)
              .join('')}</ul></div>`
          : ''
      }`;
  };

  const payBox = (key) => {
    const x = data.plans.find((pl) => pl.key === key);
    const amount = price(x);
    const wa = data.payWhatsapp
      ? `https://wa.me/${data.payWhatsapp}?text=${encodeURIComponent(`Hola, quiero pagar el plan ${x.name} (${period === 'año' ? 'anual' : 'mensual'}) de Vení para ${state.biz.name}.`)}`
      : '';
    $('#pay-box').innerHTML = `
      <div class="card form-card pay-card">
        <h3>Pagar el plan ${esc(x.name)} · $${amount} por ${period === 'año' ? '1 año' : '1 mes'}</h3>
        <p class="muted small" style="margin-top:0">$${amount}${bsOf(amount)}.</p>
        <ol class="pay-steps">
          <li><b>Paga</b> ${data.payInfo ? `con estos datos:<pre class="pay-info">${esc(data.payInfo)}</pre>` : 'por Pago Móvil, Zelle o Binance. Escríbenos y te pasamos los datos.'}
            ${wa ? `<a class="btn btn-sm btn-ghost" href="${esc(wa)}" target="_blank" rel="noopener">Escribir por WhatsApp</a>` : ''}</li>
          <li><b>Avísanos aquí</b> con la referencia. Revisamos el pago y activamos tu plan, normalmente el mismo día.</li>
        </ol>
        <form id="pay-form" novalidate>
          <div id="pay-error"></div>
          <div class="field-row">
            <div class="field"><label for="pay-method">Cómo pagaste</label>
              <select id="pay-method" name="method">${Object.entries(data.methods).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
            <div class="field"><label for="pay-ref">Número de referencia</label><input id="pay-ref" name="ref" required minlength="4" maxlength="60" autocomplete="off" inputmode="text"></div>
          </div>
          <button class="btn" type="submit">Ya pagué</button>
        </form>
      </div>`;
    $('#pay-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#pay-form').onsubmit = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const form = e.target;
      const btn = form.querySelector('button');
      btn.disabled = true;
      try {
        await api('/api/my/plan/payment', { method: 'POST', body: { plan: key, period, method: form.method.value, ref: form.ref.value } });
        toast('Listo. Revisamos tu pago y te activamos el plan.');
        renderTab();
      } catch (err) {
        $('#pay-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
        btn.disabled = false;
      }
    };
  };

  draw();
  el.onclick = (e) => {
    const per = e.target.closest('[data-period]');
    if (per) {
      period = per.dataset.period;
      draw();
      if (picked) payBox(picked);
      return;
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      if (p.forever && pick.dataset.pick === p.key) return toast('Tu plan no vence: no tienes que pagar nada.');
      picked = pick.dataset.pick;
      payBox(picked);
    }
  };
}

// ---------- Videos de la galería ----------

const VIDEO_EXT = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };

/** Medidas y duración del video, leídas en el teléfono antes de subirlo. */
function videoMeta(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = (m) => {
      URL.revokeObjectURL(url);
      resolve(m);
    };
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => done({ w: v.videoWidth || 720, h: v.videoHeight || 1280, duration: v.duration });
    v.onerror = () => done({ w: 720, h: 1280, duration: NaN }); // algunos formatos no se leen aquí pero sí se reproducen
    v.src = url;
  });
}

/** Envía el archivo con barra de progreso (fetch no informa del avance de la subida). */
function sendWithProgress(method, url, body, headers, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      reject(new Error(data.error?.message || data.error || 'No se pudo subir el video. Inténtalo de nuevo.'));
    };
    xhr.onerror = () => reject(new Error('Sin conexión. Revisa tu internet e intenta de nuevo.'));
    xhr.send(body);
  });
}

async function uploadVideo(file, onProgress) {
  const type = file.type || VIDEO_EXT[file.name.split('.').pop().toLowerCase()] || '';
  if (!Object.values(VIDEO_EXT).includes(type)) throw new Error('Ese archivo no es un video MP4, MOV o WebM.');
  const meta = await videoMeta(file);
  if (meta.duration > 61) throw new Error('El video dura más de 60 segundos. Recórtalo y vuelve a subirlo.');
  const start = await api('/api/my/videos/start', { method: 'POST', body: { type, size: file.size, duration: Number.isFinite(meta.duration) ? meta.duration : null } });
  onProgress(0);
  const { url } =
    start.mode === 'blob'
      ? // Directo al almacenamiento de Vercel, con el permiso de un solo archivo que dio el servidor.
        await sendWithProgress('PUT', `https://vercel.com/api/blob/?pathname=${encodeURIComponent(start.pathname)}`, file, {
          authorization: `Bearer ${start.token}`,
          'x-api-version': '13',
          'x-api-blob-request-id': `${start.storeId}:${Date.now()}:${Math.random().toString(16).slice(2)}`,
          'x-api-blob-request-attempt': '0',
          'x-vercel-blob-store-id': start.storeId,
          'x-vercel-blob-access': 'public',
          'x-content-type': type,
          'x-add-random-suffix': '0',
          'x-cache-control-max-age': '31536000',
        }, onProgress)
      : await sendWithProgress('POST', `/api/my/videos/local?pathname=${encodeURIComponent(start.pathname)}`, file, { 'Content-Type': type }, onProgress);
  onProgress(100);
  return api('/api/my/videos', { method: 'POST', body: { url, w: Math.round(meta.w), h: Math.round(meta.h), duration: Number.isFinite(meta.duration) ? meta.duration : null } });
}
