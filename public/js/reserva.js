import { $, api, esc, priceHtml, fmtTime, longDate, titleDate, waLink, toast, renderNav, params, CHECK, confetti, applyStyle, busy, starsText, rememberCode } from './common.js';

renderNav();

const box = $('#ticket');
const code = params.get('c');
const isNew = params.get('nueva') === '1';

const STATUS = {
  confirmada: [CHECK, isNew ? '¡Listo, tu cita quedó agendada!' : 'Tu cita está confirmada', ''],
  completada: [CHECK, 'Cita completada', ''],
  cancelada: ['✕', 'Esta cita fue cancelada', 'cancel'],
  no_asistio: ['!', 'Cita marcada como no asistida', 'cancel'],
};

async function load() {
  if (!code) return notFound();
  try {
    const { appointment } = await api(`/api/appointments/${encodeURIComponent(code)}`);
    rememberCode(appointment.code); // queda en «Mis citas» de este teléfono
    render(appointment);
    if (isNew && appointment.status === 'confirmada') {
      setTimeout(confetti, 250);
      history.replaceState(null, '', `/reserva?c=${encodeURIComponent(code)}`); // sin confeti al recargar
    }
  } catch {
    notFound();
  }
}

function notFound() {
  box.innerHTML = '<div class="empty">No encontramos esta cita. Revisa el enlace.</div>';
}

function render(a) {
  const b = a.business;
  applyStyle(b.style); // los colores que eligió el negocio
  const [icon, title, cls] = STATUS[a.status] ?? STATUS.confirmada;
  const msg = `Hola ${b.name}, soy ${a.clientName}. Tengo una cita el ${longDate(a.date)} a las ${fmtTime(a.start, b)} (${a.serviceName}).`;
  const link = `${location.origin}/reserva?c=${encodeURIComponent(a.code)}`;

  box.innerHTML = `
    <div class="card load-in">
      <div class="ticket-status">
        <div class="ticket-icon ${cls}">${icon}</div>
        <div><h1 style="font-size:1.5rem;margin:0">${esc(title)}</h1>
        ${a.status === 'confirmada' ? '<div class="muted small">Guarda este enlace para ver o cancelar tu cita.</div>' : ''}</div>
      </div>
      <dl>
        <dt>Negocio</dt><dd><a href="/negocio?s=${encodeURIComponent(b.slug)}">${esc(b.name)}</a></dd>
        <dt>Servicio</dt><dd>${esc(a.serviceName)}</dd>
        ${a.staffName ? `<dt>Te atiende</dt><dd>${esc(a.staffName)}</dd>` : ''}
        <dt>Día</dt><dd>${esc(titleDate(a.date))}</dd>
        <dt>Hora</dt><dd>${esc(fmtTime(a.start, b))} – ${esc(fmtTime(a.end, b))}</dd>
        <dt>Precio</dt><dd>${priceHtml(a.price, b)} <span class="muted small">(pagas en el negocio)</span></dd>
        ${
          b.paymentMethods.length || b.paymentNotes
            ? `<dt>Cómo pagar</dt><dd>${b.paymentMethods.map((p) => esc(p.label)).join(', ')}${
                b.paymentNotes ? `<div class="pay-notes" style="margin-top:6px;font-weight:400">${esc(b.paymentNotes)}</div>` : ''
              }</dd>`
            : ''
        }
        ${b.address ? `<dt>Dirección</dt><dd>${esc(b.address)}, ${esc(b.city)}</dd>` : ''}
        <dt>A nombre de</dt><dd>${esc(a.clientName)}</dd>
      </dl>
      <div class="actions">
        ${a.status === 'confirmada' ? '<button class="btn btn-ghost btn-sm" id="ics">Añadir a mi calendario</button>' : ''}
        ${b.whatsapp ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${esc(waLink(b.whatsapp, msg))}">Escribir al negocio</a>` : ''}
        <button class="btn btn-ghost btn-sm" id="copy">Copiar enlace</button>
        ${a.canCancel ? '<button class="btn btn-danger btn-sm" id="cancel">Cancelar cita</button>' : ''}
      </div>
    </div>
    ${reviewCard(a)}
    ${a.status === 'cancelada' ? `<p style="text-align:center;margin-top:18px"><a class="btn" href="/negocio?s=${encodeURIComponent(b.slug)}">Agendar otra hora</a></p>` : ''}`;

  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Enlace copiado');
    } catch {
      prompt('Copia este enlace:', link);
    }
  };
  $('#ics')?.addEventListener('click', () => downloadIcs(a, link));
  bindReview(a);
  $('#cancel')?.addEventListener('click', async () => {
    if (!confirm('¿Seguro que quieres cancelar esta cita?')) return;
    try {
      const { appointment } = await api(`/api/appointments/${encodeURIComponent(a.code)}/cancel`, { method: 'POST' });
      render(appointment);
      toast('Cita cancelada');
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

function downloadIcs(a, link) {
  const b = a.business;
  const stamp = (d, t) => `${d.replaceAll('-', '')}T${t.replace(':', '')}00`;
  const clean = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Veni//ES',
    'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@veni`, // no exponer el código de la cita
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=${b.tz}:${stamp(a.date, a.start)}`,
    `DTEND;TZID=${b.tz}:${stamp(a.date, a.end)}`,
    `SUMMARY:${clean(`${a.serviceName} en ${b.name}`)}`,
    `LOCATION:${clean([b.address, b.city].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${clean(`Ver o cancelar: ${link}`)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Recordatorio de tu cita',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const el = Object.assign(document.createElement('a'), { href: url, download: 'cita-veni.ics' });
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

load();

const STAR_HINT = ['', 'Muy mal', 'Mal', 'Regular', 'Bien', '¡Excelente!'];

function reviewCard(a) {
  if (a.review) {
    return `
    <div class="card review-card load-in" style="--d:1">
      <h2>Tu reseña</h2>
      <div class="review-mine">${starsText(a.review.stars)}</div>
      ${a.review.comment ? `<p>${esc(a.review.comment)}</p>` : ''}
      <p class="muted small">¡Gracias! Ya se ve en la página de ${esc(a.business.name)}.</p>
    </div>`;
  }
  if (!a.canReview) return '';
  return `
    <form class="card review-card load-in" style="--d:1" id="review-form">
      <h2>¿Cómo te fue?</h2>
      <p class="muted small">Tu opinión ayuda a otros clientes y a ${esc(a.business.name)}. Se publica con tu primer nombre y la inicial de tu apellido.</p>
      <div class="star-pick" role="radiogroup" aria-label="Estrellas">
        ${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="stars" value="${n}"><span aria-hidden="true">★</span><span class="sr">${n} ${n === 1 ? 'estrella' : 'estrellas'}</span></label>`).join('')}
      </div>
      <div class="star-hint muted small" id="star-hint">Toca las estrellas</div>
      <div class="field">
        <label for="r-comment">Comentario <span class="muted">(opcional)</span></label>
        <textarea id="r-comment" name="comment" rows="3" maxlength="500" placeholder="¿Qué te gustó? ¿Qué mejorarías?"></textarea>
      </div>
      <div id="review-error"></div>
      <button class="btn btn-block" type="submit">Publicar reseña</button>
    </form>`;
}

function bindReview(a) {
  const form = $('#review-form');
  if (!form) return;
  const pick = form.querySelector('.star-pick');
  const paint = (n) => {
    for (const l of pick.querySelectorAll('label')) l.classList.toggle('on', Number(l.querySelector('input').value) <= n);
    $('#star-hint').textContent = n ? STAR_HINT[n] : 'Toca las estrellas';
  };
  pick.addEventListener('change', () => paint(Number(form.stars.value)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const stars = Number(form.stars.value);
    const err = $('#review-error');
    if (!stars) {
      err.innerHTML = '<div class="error-msg">Elige de 1 a 5 estrellas.</div>';
      return;
    }
    const restore = busy(form.querySelector('button[type=submit]'));
    try {
      const { appointment } = await api(`/api/appointments/${encodeURIComponent(a.code)}/review`, {
        method: 'POST',
        body: { stars, comment: form.comment.value },
      });
      render(appointment);
      toast('¡Gracias por tu reseña!');
    } catch (ex) {
      restore();
      err.innerHTML = `<div class="error-msg">${esc(ex.message)}</div>`;
    }
  });
}

