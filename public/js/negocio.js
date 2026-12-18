import {
  $, api, esc, priceHtml, fmtTime, since, phoneExample, duration, longDate, shortWeekday, dayNum, todayIn, WEEKDAYS,
  avatarHtml, coverHtml, waLink, toast, renderNav, params, ARROW, busy, applyStyle, ratingHtml, starsText, rememberCode,
} from './common.js';
import { openLightbox } from './lightbox.js';

renderNav();

// Esqueleto mientras llegan los datos del negocio.
$('#page').className = 'wrap biz-page';
$('#page').innerHTML = `
  <div class="skel biz-banner" style="border-radius:20px"></div>
  <section>
    <div class="biz-head"><div class="skel" style="width:72px;height:72px;border-radius:18px"></div>
      <div style="flex:1"><div class="skel" style="height:30px;width:60%;margin-bottom:10px"></div><div class="skel" style="height:14px;width:35%"></div></div></div>
    <div class="skel" style="height:14px;width:90%;margin:22px 0 10px"></div>
    <div class="skel" style="height:14px;width:70%;margin-bottom:34px"></div>
    ${'<div class="skel skel-block"></div>'.repeat(4)}
  </section>
  <aside class="card"><div class="skel" style="height:22px;width:55%;margin-bottom:14px"></div><div class="skel" style="height:14px;width:80%"></div></aside>`;

const page = $('#page');
const slug = params.get('s');
const state = { biz: null, services: [], gallery: [], staff: [], reviews: [], service: null, staffId: null, date: null, time: null, req: 0 };
const WORKS_SHOWN = 9; // fotos visibles en el mosaico; el resto se ve en el visor

async function init() {
  if (!slug) return notFound();
  let data;
  try {
    // ?v=… (lo pone el panel al abrir tu propia página): pide una versión recién hecha, sin la copia del CDN.
    const fresh = params.get('v') ? `?v=${encodeURIComponent(params.get('v').slice(0, 20))}` : '';
    data = await api(`/api/businesses/${encodeURIComponent(slug)}${fresh}`);
  } catch {
    return notFound();
  }
  state.biz = data.business;
  // El estilo también viene aquí: así se aplica aunque el HTML de la página sea una copia anterior.
  applyStyle(state.biz.style);
  state.services = data.services;
  state.gallery = data.gallery ?? [];
  state.reviews = data.reviews ?? [];
  state.staff = data.staff ?? [];
  document.title = `${state.biz.name} — Agenda tu cita en Vení`;
  render(data.hours);
  countView(slug);

  const pre = Number(params.get('servicio'));
  if (state.services.some((s) => s.id === pre)) {
    const con = Number(params.get('con'));
    selectService(pre, !!con);
    // «Volver a agendar»: la misma persona que te atendió, si sigue haciendo ese servicio.
    const chip = con && document.querySelector(`#staff-pick [data-staff="${con}"]`);
    if (chip) chip.click();
  }
}

/** Cuenta la visita (una persona = una vez al día) y de dónde llegó. No cuenta al dueño viendo su propia página. */
function countView(slug) {
  let seen = {};
  try {
    if (localStorage.getItem('turnito:miNegocio') === slug) return;
    seen = JSON.parse(localStorage.getItem('turnito:vistas') || '{}');
  } catch {}
  const today = new Date().toISOString().slice(0, 10);
  const first = seen[slug] !== today;
  const tag = (params.get('utm_source') || params.get('ref') || '').toLowerCase();
  let host = '';
  try {
    host = document.referrer ? new URL(document.referrer).hostname : '';
  } catch {}
  const from = `${tag} ${host}`;
  const source = tag === 'qr' ? 'qr'
    : /instagram/.test(from) ? 'instagram'
    : /whatsapp|wa\.me/.test(from) ? 'whatsapp'
    : /google/.test(from) ? 'google'
    : /facebook|fb\.|messenger/.test(from) ? 'facebook'
    : /tiktok/.test(from) ? 'tiktok'
    : host === location.hostname || /vercel\.app$/.test(host) ? 'veni'
    : !host && !tag ? 'directo' : 'otro';
  fetch(`/api/businesses/${encodeURIComponent(slug)}/view`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, first }),
    keepalive: true,
  }).catch(() => {});
  try {
    for (const k of Object.keys(seen)) if (seen[k] !== today) delete seen[k];
    seen[slug] = today;
    localStorage.setItem('turnito:vistas', JSON.stringify(seen));
  } catch {}
}

function notFound() {
  page.className = 'wrap';
  page.innerHTML = `<div class="empty" style="margin:48px 0">No encontramos este negocio.<br><a href="/">Volver a buscar</a></div>`;
}

function render(hours) {
  const b = state.biz;
  const byDay = Object.fromEntries(hours.map((h) => [h.weekday, h]));
  const todayWd = new Date(`${todayIn(b.tz)}T12:00:00Z`).getUTCDay();
  const order = [1, 2, 3, 4, 5, 6, 0];
  const hoursRows = order
    .map((wd) => {
      const h = byDay[wd];
      return `<tr class="${wd === todayWd ? 'today' : ''}"><td>${WEEKDAYS[wd]}</td><td>${h ? `${fmtTime(h.open, b)} – ${fmtTime(h.close, b)}` : 'Cerrado'}</td></tr>`;
    })
    .join('');
  const mapUrl = b.location
    ? `https://www.google.com/maps/search/?api=1&query=${b.location.lat},${b.location.lng}`
    : b.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.address}, ${b.city}, ${b.countryName}`)}` : null;

  const g = state.gallery;
  const nVideos = g.filter((p) => p.kind === 'video').length;
  const nPhotos = g.length - nVideos;
  const countText = [nPhotos && `${nPhotos} foto${nPhotos === 1 ? '' : 's'}`, nVideos && `${nVideos} video${nVideos === 1 ? '' : 's'}`].filter(Boolean).join(' y ');
  const works = g.length
    ? `<div class="works load-in" style="--d:2">
        <div class="row-between"><h2 style="margin:0">Trabajos realizados</h2><span class="muted small">${countText}</span></div>
        <div class="works-grid">
          ${g
            .slice(0, WORKS_SHOWN)
            .map(
              (p, i) => `<button type="button" class="work reveal zoom ${p.kind === 'video' ? 'is-video' : ''}" style="--i:${i}" data-i="${i}" aria-label="${p.kind === 'video' ? 'Ver video' : 'Ver foto'} ${i + 1}${p.caption ? `: ${esc(p.caption)}` : ''}">
                ${
                  p.kind === 'video'
                    ? `<video src="${esc(p.url)}#t=0.1" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true"></video><span class="work-play" aria-hidden="true"></span>`
                    : `<img src="${esc(p.url)}" alt="${esc(p.caption)}" loading="${i < 3 ? 'eager' : 'lazy'}" decoding="async">`
                }
                ${i === WORKS_SHOWN - 1 && g.length > WORKS_SHOWN ? `<span class="work-more">+${g.length - WORKS_SHOWN}</span>` : ''}
              </button>`,
            )
            .join('')}
        </div>
      </div>`
    : '';

  page.className = 'wrap biz-page';
  page.innerHTML = `
    ${coverHtml(b, 'biz-banner load-in', '', { eager: true })}
    <section>
      <div class="biz-head load-in">
        ${avatarHtml(b, 'avatar-lg', { eager: true })}
        <div>
          <h1>${esc(b.name)}${b.elite ? ' <span class="elite-badge" title="Negocio Élite en Vení">Élite</span>' : ''}</h1>
          ${b.rating ? `<a class="rating-link" href="#resenas">${ratingHtml(b.rating, { long: true })}</a>` : ''}
          <span class="pill">${esc(b.categoryLabel)}</span>
          <span class="muted small">&nbsp;${esc(b.city)}, ${esc(b.countryName)}</span>
        </div>
      </div>
      ${b.description ? `<p class="load-in" style="--d:1">${esc(b.description)}</p>` : ''}
      ${works}

      <h2 class="load-in" style="margin-top:28px;--d:2">Servicios</h2>
      <p class="muted small load-in" style="--d:2">Elige un servicio para ver los horarios disponibles.${
        b.usdRate
          ? b.rateMode !== 'manual' && b.rateSource !== 'tasa del negocio'
            ? Date.now() - b.usdRateAt < 36 * 3600 * 1000
              ? ` Precios en dólares; el equivalente en bolívares usa el ${esc(b.rateSource)} oficial de hoy.`
              : ` Precios en dólares; el equivalente en bolívares usa el último ${esc(b.rateSource)} oficial que conseguimos (${esc(since(b.usdRateAt))}).`
            : ` Precios en dólares; el equivalente en bolívares usa la tasa del negocio (${esc(since(b.usdRateAt))}).`
          : ''
      }</p>
      <div class="svc-list" id="svc-list">
        ${
          state.services.length
            ? state.services
                .map(
                  (s, i) => `
          <button type="button" class="svc reveal" style="--i:${i}" data-id="${s.id}">
            <div><div class="svc-name">${esc(s.name)}</div><div class="muted small">${duration(s.duration)}</div>${s.description ? `<span class="svc-desc-text">${esc(s.description)}</span>` : ""}</div>
            <div class="svc-right"><div class="svc-price">${priceHtml(s.price, b, { block: true })}</div><div class="small" style="color:var(--brand)">Agendar</div></div>
          </button>`,
                )
                .join('')
            : '<div class="empty">Este negocio aún no publicó sus servicios.</div>'
        }
      </div>

      <div class="info-grid">
        <div class="card reveal">
          <h3>Horario</h3>
          <table class="hours-table">${hoursRows}</table>
        </div>
        <div class="card reveal" style="--i:1">
          <h3>Ubicación y contacto</h3>
          ${b.address ? `<p>${esc(b.address)}<br><span class="muted">${esc(b.city)}</span></p>` : ''}
          <div class="actions">
            ${mapUrl ? `<a class="btn btn-ghost btn-sm" href="${esc(mapUrl)}" target="_blank" rel="noopener">Ver en el mapa</a>` : ''}
            ${b.whatsapp ? `<a class="btn btn-wa btn-sm" href="${esc(waLink(b.whatsapp, `Hola ${b.name}, te escribo desde Vení.`))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
          </div>
        </div>
        ${
          b.paymentMethods.length || b.paymentNotes
            ? `<div class="card reveal" style="--i:2;grid-column:1/-1">
          <h3>Formas de pago</h3>
          ${paymentBlock(b)}
        </div>`
            : ''
        }
      </div>
      ${reviewsBlock(b)}
    </section>

    <aside class="card booking load-in" style="--d:2" id="booking">
      <h2>Agenda tu cita</h2>
      ${
        b.accepting === false
          ? `<p class="muted small">Este negocio no está recibiendo reservas por Vení en este momento.${b.whatsapp ? ' Escríbele por WhatsApp para agendar.' : ''}</p>
             ${b.whatsapp ? `<a class="btn btn-wa" href="${esc(waLink(b.whatsapp, `Hola ${b.name}, quiero agendar una cita.`))}" target="_blank" rel="noopener">Escribir por WhatsApp</a>` : ''}`
          : `<p class="muted small" id="booking-hint">Elige un servicio de la lista para empezar.</p>
      <div id="booking-body"></div>`
      }
    </aside>`;

  $('.works-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.work');
    if (btn) openLightbox(state.gallery, Number(btn.dataset.i));
  });
  $('#resenas')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.review-photo');
    if (!btn) return;
    const r = state.reviews[Number(btn.dataset.review)];
    openLightbox(r.photos.map((p) => ({ url: p.url, caption: `Foto de ${r.name}` })), Number(btn.dataset.j));
  });

  $('#svc-list').addEventListener('click', (e) => {
    const btn = e.target.closest('.svc');
    if (!btn) return;
    if (b.accepting === false) return toast('Este negocio no está recibiendo reservas por Vení ahora. Escríbele por WhatsApp.', 'err');
    selectService(Number(btn.dataset.id), true);
  });
}

function paymentBlock(b) {
  return `${b.paymentMethods.length ? `<div class="pay-chips">${b.paymentMethods.map((p) => `<span class="pay-chip">${esc(p.label)}</span>`).join('')}</div>` : ''}
    ${b.paymentNotes ? `<p class="pay-notes">${esc(b.paymentNotes)}</p>` : ''}`;
}

/** Profesionales que hacen el servicio elegido. */
const staffFor = (svc) => state.staff.filter((p) => !p.serviceIds || p.serviceIds.includes(svc.id));
/** Número de paso: con equipo hay un paso más ("¿Con quién?"). */
const stepNo = (n) => (state.service && staffFor(state.service).length ? n + 1 : n);

async function selectService(id, scroll) {
  state.service = state.services.find((s) => s.id === id);
  state.staffId = null;
  state.date = null;
  state.time = null;
  for (const el of document.querySelectorAll('.svc')) el.classList.toggle('on', Number(el.dataset.id) === id);
  $('#booking-hint').innerHTML = `<b>${esc(state.service.name)}</b> · ${duration(state.service.duration)} · ${priceHtml(state.service.price, state.biz)}`;

  const team = staffFor(state.service);
  const body = $('#booking-body');
  body.innerHTML = `
    ${
      team.length
        ? `<div class="booking-step"><div class="step-label">1. ¿Con quién?</div>
            <div class="staff-pick" id="staff-pick">
              <button type="button" class="chip on" data-staff="">Cualquiera</button>
              ${team.map((p) => `<button type="button" class="chip" data-staff="${p.id}">${esc(p.name)}</button>`).join('')}
            </div></div>`
        : ''
    }
    <div id="days-wrap"></div>
    <div id="slots-wrap"></div>
    <div id="form-wrap"></div>`;
  if (scroll && window.innerWidth < 860) $('#booking').scrollIntoView({ behavior: 'smooth' });
  const pick = $('#staff-pick');
  if (pick) {
    pick.onclick = (e) => {
      const btn = e.target.closest('[data-staff]');
      if (!btn) return;
      state.staffId = Number(btn.dataset.staff) || null;
      for (const c of pick.querySelectorAll('.chip')) c.classList.toggle('on', c === btn);
      loadDays();
    };
  }
  loadDays();
}

async function loadDays() {
  state.date = null;
  state.time = null;
  $('#slots-wrap').innerHTML = '';
  $('#form-wrap').innerHTML = '';
  $('#days-wrap').innerHTML = `
    <div class="booking-step"><div class="step-label">${stepNo(1)}. Elige el día</div>
    <div class="days" id="days">${'<div class="skel" style="flex:0 0 58px;height:58px;border-radius:12px"></div>'.repeat(5)}</div></div>`;
  const id = state.service.id;
  const req = ++state.req;
  try {
    const staff = state.staffId ? `&staff=${state.staffId}` : '';
    const { days } = await api(`/api/businesses/${encodeURIComponent(slug)}/days?service=${id}${staff}`);
    if (req !== state.req) return; // el usuario eligió otro servicio o profesional mientras cargaba
    $('#days').innerHTML = days
      .map(
        (d) => `<button type="button" class="day" data-date="${d.date}" ${d.free ? '' : 'disabled'} title="${esc(longDate(d.date))}">
          <small>${esc(shortWeekday(d.date))}</small><b>${dayNum(d.date)}</b></button>`,
      )
      .join('');
    $('#days').onclick = (e) => {
      const btn = e.target.closest('.day');
      if (btn && !btn.disabled) selectDate(btn.dataset.date);
    };
    const first = days.find((d) => d.free);
    if (first) selectDate(first.date);
    else $('#slots-wrap').innerHTML = `<p class="muted">No hay horarios libres en las próximas semanas${state.staffId ? ' con esta persona. Prueba con «Cualquiera»' : '. Escribe al negocio por WhatsApp'}.</p>`;
  } catch (err) {
    if (req === state.req) $('#days').innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
}

async function selectDate(date) {
  state.date = date;
  state.time = null;
  for (const el of document.querySelectorAll('.day')) el.classList.toggle('on', el.dataset.date === date);
  $('#form-wrap').innerHTML = '';
  const wrap = $('#slots-wrap');
  wrap.innerHTML = `<div class="booking-step"><div class="step-label">${stepNo(2)}. Elige la hora · <span style="text-transform:none;letter-spacing:0">${esc(longDate(date))}</span></div><div class="slots">${'<div class="skel" style="height:40px"></div>'.repeat(8)}</div></div>`;
  const slotsHolder = () => wrap.querySelector('.booking-step').lastElementChild;
  const req = ++state.req;
  try {
    const staff = state.staffId ? `&staff=${state.staffId}` : '';
    const { slots } = await api(`/api/businesses/${encodeURIComponent(slug)}/slots?service=${state.service.id}&date=${date}${staff}`);
    if (req !== state.req) return; // el usuario cambió de día o de servicio mientras cargaba
    slotsHolder().outerHTML = slots.length
      ? `<div class="slots" id="slots">${slots
          .map((t, i) => `<button type="button" class="slot booking-step" style="animation-delay:${Math.min(i, 16) * 25}ms" data-time="${t}">${fmtTime(t, state.biz)}</button>`)
          .join('')}</div>`
      : '<p class="muted">Este día se llenó. Prueba con otro.</p>';
    const el = $('#slots');
    if (el) {
      el.onclick = (e) => {
        const btn = e.target.closest('.slot');
        if (btn) selectTime(btn.dataset.time);
      };
    }
  } catch (err) {
    if (req === state.req) slotsHolder().outerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
}

function selectTime(time) {
  state.time = time;
  for (const el of document.querySelectorAll('.slot')) el.classList.toggle('on', el.dataset.time === time);
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('turnito:cliente') || '{}');
  } catch {}
  const wrap = $('#form-wrap');
  wrap.innerHTML = `
    <div class="booking-step"><div class="step-label">${stepNo(3)}. Tus datos</div>
    <form id="book-form" novalidate>
      <div id="book-error"></div>
      <div class="field">
        <label for="f-name">Nombre</label>
        <input id="f-name" name="name" autocomplete="name" required value="${esc(saved.name || '')}">
      </div>
      <div class="field">
        <label for="f-phone">Celular (WhatsApp)</label>
        ${
          phoneExample(state.biz)
            ? `<input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="${phoneExample(state.biz)}" value="${esc(saved.phone || '')}">`
            : `<div class="phone-input"><span>+${esc(state.biz.prefix)}</span><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" required value="${esc(saved.phone || '')}"></div>`
        }
        <div class="hint">El negocio lo usará solo para confirmar o recordarte la cita.</div>
      </div>
      <div class="field">
        <label for="f-note">Nota para el negocio <span class="muted">(opcional)</span></label>
        <textarea id="f-note" name="note" maxlength="300" rows="2" placeholder="Ej.: degradado bajito, por favor"></textarea>
      </div>
      <label class="small" style="display:flex;gap:8px;align-items:center;font-weight:500;margin:-4px 0 12px">
        <input type="checkbox" name="remember" style="width:auto" ${saved.name ? 'checked' : ''}> Recordar mi nombre y celular en este dispositivo
      </label>
      <div class="summary"><b>${esc(state.service.name)}</b>${esc(longDate(state.date))} a las ${esc(fmtTime(time, state.biz))} · ${priceHtml(state.service.price, state.biz)}${
        state.staffId ? `<br>Con ${esc(state.staff.find((p) => p.id === state.staffId)?.name ?? '')}` : ''
      }</div>
      ${
        state.biz.paymentMethods.length
          ? `<p class="hint" style="margin:-6px 0 14px">Pagas en el negocio con: ${state.biz.paymentMethods.map((p) => esc(p.label)).join(', ')}.</p>`
          : ''
      }
      ${depositNote()}
      <button class="btn btn-block btn-lg" type="submit">Confirmar cita ${ARROW}</button>
      <p class="legal-note">Al confirmar aceptas los <a href="/terminos" target="_blank">términos</a> y la <a href="/privacidad" target="_blank">política de privacidad</a>. El negocio recibirá tu nombre y tu número.</p>
      ${state.biz.paymentMethods.length ? '' : '<p class="hint" style="text-align:center;margin-top:10px">Pagas directamente en el negocio.</p>'}
    </form></div>`;
  $('#book-form').addEventListener('submit', submit);
  wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function submit(e) {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type=submit]');
  const name = form.name.value.trim();
  const phone = form.phone.value.trim();
  const errBox = $('#book-error');
  if (name.length < 2) return showErr('Escribe tu nombre.');
  if (phone.replace(/\D/g, '').length < 7) return showErr('Escribe tu número de celular.');

  const restore = busy(btn);
  try {
    const { code } = await api(`/api/businesses/${encodeURIComponent(slug)}/appointments`, {
      method: 'POST',
      body: { serviceId: state.service.id, date: state.date, time: state.time, name, phone, note: form.note.value, staffId: state.staffId },
    });
    // Solo si la persona lo pidió (en un equipo compartido no queremos dejar sus datos a la vista).
    try {
      if (form.remember.checked) localStorage.setItem('turnito:cliente', JSON.stringify({ name, phone }));
      else localStorage.removeItem('turnito:cliente');
    } catch {} // recordar los datos es opcional; la cita ya está creada
    rememberCode(code); // para «Mis citas»
    location.href = `/reserva?c=${encodeURIComponent(code)}&nueva=1`;
  } catch (err) {
    restore();
    if (err.status === 409) {
      toast(err.message, 'err');
      selectDate(state.date);
    } else showErr(err.message);
  }

  function showErr(msg) {
    errBox.innerHTML = `<div class="error-msg">${esc(msg)}</div>`;
  }
}

init();

/** Reseñas de clientes (solo de quienes tuvieron una cita aquí). */
function reviewsBlock(b) {
  if (!state.reviews.length) return '';
  const when = (t) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  return `
    <section class="reviews" id="resenas">
      <div class="reviews-head reveal">
        <h2>Reseñas</h2>
        ${ratingHtml(b.rating, { long: true })}
      </div>
      <p class="muted small reveal">Solo pueden opinar clientes que tuvieron una cita aquí.</p>
      <div class="review-list">
        ${state.reviews
          .map(
            (r, i) => `
        <article class="review reveal" style="--i:${Math.min(i, 5)}">
          <div class="review-top">${starsText(r.stars)}<span class="muted small">${esc(when(r.at))}</span></div>
          ${r.comment ? `<p>${esc(r.comment)}</p>` : ''}
          ${r.photos?.length ? `<div class="review-photos">${r.photos.map((p, j) => `<button type="button" class="review-photo" data-review="${i}" data-j="${j}" aria-label="Ver foto ${j + 1} de ${esc(r.name)}"><img src="${esc(p.url)}" alt="" loading="lazy" width="${p.w}" height="${p.h}"></button>`).join('')}</div>` : ''}
          <div class="small review-who"><b>${esc(r.name)}</b>${r.service ? ` · ${esc(r.service)}` : ''}</div>
          ${r.reply ? `<div class="review-reply"><b>Respuesta de ${esc(b.name)}</b><p>${esc(r.reply)}</p></div>` : ''}
        </article>`,
          )
          .join('')}
      </div>
    </section>`;
}

/** Si el negocio pide seña: cuánto y cómo, antes de confirmar. */
function depositNote() {
  const d = state.biz.deposit;
  const price = state.service?.price;
  if (!d || !(price > 0)) return '';
  const amount = Math.round(Math.min(d.type === 'pct' ? (price * d.amount) / 100 : d.amount, price) * 100) / 100;
  return `<div class="deposit-note">💳 Para apartar tu hora, este negocio pide una <b>seña de ${priceHtml(amount, state.biz)}</b> por Pago Móvil. Al confirmar te mostramos sus datos; el resto lo pagas en el negocio.</div>`;
}
