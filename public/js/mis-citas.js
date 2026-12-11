// «Mis citas» del cliente: sin cuenta. Cada cita que agenda (o cuyo enlace abre) queda guardada
// en este teléfono (localStorage, ver myCodes en common.js) y aquí se leen todas juntas.
import { $, api, esc, fmtTime, titleDate, avatarHtml, renderNav, myCodes, forgetCode, toast, rebookUrl } from './common.js';

renderNav();

const box = $('#mis-citas');
const STATUS = { confirmada: 'Confirmada', completada: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió' };

async function load() {
  const codes = myCodes();
  if (!codes.length) return empty();
  try {
    const { appointments } = await api('/api/appointments/lookup', { method: 'POST', body: { codes } });
    // Las que ya no existen (por ejemplo, un negocio que cerró) se quitan de la lista.
    const found = new Set(appointments.map((a) => a.code));
    for (const c of codes) if (!found.has(c)) forgetCode(c);
    if (!appointments.length) return empty();
    render(appointments);
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}

function empty() {
  box.innerHTML = `
    <div class="empty load-in">
      Aún no tienes citas en este teléfono.<br>
      <span class="small">Cuando agendes una, aparecerá aquí. Si la agendaste en otro teléfono, abre el enlace de tu cita.</span>
      <p style="margin-top:16px"><a class="btn" href="/#resultados">Buscar un negocio</a></p>
    </div>`;
}

function render(list) {
  const upcoming = list.filter((a) => a.canCancel).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
  const past = list.filter((a) => !a.canCancel).sort((x, y) => (y.date + y.start).localeCompare(x.date + x.start));
  const section = (title, items, hint = '') =>
    items.length
      ? `<h2 class="mc-title">${title}</h2>${hint}<div class="mc-list">${items.map(card).join('')}</div>`
      : '';
  box.innerHTML =
    section('Próximas', upcoming) +
    (upcoming.length ? '' : '<p class="muted mc-none">No tienes citas próximas. <a href="/#resultados">Agenda una</a>.</p>') +
    section('Pasadas', past);

  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-forget]');
    if (!btn) return;
    forgetCode(btn.dataset.forget);
    btn.closest('.mc-card').remove();
    toast('Quitada de esta lista');
    if (!box.querySelector('.mc-card')) empty();
  });
}

function card(a, i) {
  const b = a.business;
  const badge = a.canReview
    ? '<span class="badge badge-review">⭐ Deja tu reseña</span>'
    : a.status === 'confirmada' && !a.canCancel
      ? '<span class="badge badge-completada">Ya pasó</span>'
      : `<span class="badge badge-${a.status}">${STATUS[a.status] ?? a.status}</span>`;
  return `
    <div class="mc-card reveal" style="--i:${Math.min(i, 5)}">
      <a class="mc-main" href="/reserva?c=${encodeURIComponent(a.code)}">
        ${avatarHtml(b, 'mc-avatar')}
        <div class="mc-body">
          <div class="mc-biz">${esc(b.name)}</div>
          <div class="mc-when">${esc(titleDate(a.date))} · ${esc(fmtTime(a.start, b))}</div>
          <div class="muted small">${esc(a.serviceName)}${a.staffName ? ` · con ${esc(a.staffName)}` : ''}</div>
          <div class="mc-foot">${badge}${a.canCancel && a.deposit && a.deposit.status !== 'pagado' ? `<span class="badge badge-sena">${a.deposit.status === 'reportado' ? 'Seña enviada' : 'Falta la seña'}</span>` : ''}</div>
        </div>
      </a>
      ${a.canCancel ? '' : `<button type="button" class="mc-forget" data-forget="${esc(a.code)}" aria-label="Quitar de esta lista">Quitar</button>`}
      ${a.upcoming && a.status === 'confirmada' ? '' : `<a class="mc-again" href="${esc(rebookUrl(a))}">↻ Volver a agendar</a>`}
    </div>`;
}

load();
