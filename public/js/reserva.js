import { compressImage } from './common.js';
import { $, api, esc, priceHtml, fmtTime, longDate, titleDate, waLink, toast, renderNav, params, CHECK, confetti, applyStyle, busy, starsText, rememberCode, rebookUrl, vePhone, money, bs } from './common.js';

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
    ${depositCard(a)}
    ${remindCard(a)}
    ${reviewCard(a)}
    ${
      a.status === 'confirmada' && a.upcoming
        ? ''
        : `<p style="text-align:center;margin-top:18px"><a class="btn" href="${esc(rebookUrl(a))}">↻ Volver a agendar</a></p>`
    }`;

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
  bindDeposit(a);
  bindRemind(a);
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
    <div class="card review-card load-in" style="--d:1" id="resena">
      <h2>Tu reseña</h2>
      <div class="review-mine">${starsText(a.review.stars)}</div>
      ${a.review.comment ? `<p>${esc(a.review.comment)}</p>` : ''}
      ${a.review.photos?.length ? `<div class="review-photos">${a.review.photos.map((p) => `<img class="review-photo" src="${esc(p.url)}" alt="Tu foto" loading="lazy" width="${p.w}" height="${p.h}">`).join('')}</div>` : ''}
      ${a.review.canAddPhotos ? `<label class="btn btn-ghost btn-sm photo-add">📷 ${a.review.photos?.length ? 'Agregar otra foto' : 'Agregar fotos de tu resultado'}<input type="file" accept="image/*" multiple hidden id="review-photo-input"></label>` : ''}
      ${a.review.reply ? `<div class="review-reply"><b>Respuesta de ${esc(a.business.name)}</b><p>${esc(a.review.reply)}</p></div>` : ''}
      <p class="muted small">¡Gracias! Ya se ve en la página de ${esc(a.business.name)}.</p>
    </div>`;
  }
  if (!a.canReview) return '';
  return `
    <form class="card review-card load-in" style="--d:1" id="review-form">
      <span id="resena"></span>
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
      <div class="field">
        <label class="photo-pick">📷 Fotos de tu resultado <span class="muted">(opcional, hasta 3)</span>
          <input type="file" name="photos" accept="image/*" multiple>
        </label>
        <div class="photo-preview" id="photo-preview"></div>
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
  form.photos.addEventListener('change', () => {
    const files = [...form.photos.files].slice(0, 3);
    $('#photo-preview').innerHTML = files.map((f) => `<img src="${URL.createObjectURL(f)}" alt="">`).join('');
    if (form.photos.files.length > 3) toast('Solo se suben las primeras 3 fotos.');
  });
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
      const files = [...form.photos.files].slice(0, 3);
      const after = files.length ? await uploadReviewPhotos(a.code, files) : null;
      render(after ?? appointment);
      toast('¡Gracias por tu reseña!');
    } catch (ex) {
      restore();
      err.innerHTML = `<div class="error-msg">${esc(ex.message)}</div>`;
    }
  });
}

// ---------- Seña por Pago Móvil ----------

function depositCard(a) {
  const d = a.deposit;
  if (!d || a.status !== 'confirmada') return '';
  const b = a.business;
  if (d.status === 'pagado') {
    return `<div class="card deposit-card is-paid load-in" style="--d:1"><b>✓ Seña confirmada</b><p class="muted small" style="margin:4px 0 0">El negocio recibió tu seña de ${priceHtml(d.amount, b)}. El resto lo pagas allá.</p></div>`;
  }
  const pm = d.pagoMovil;
  const bsAmount = b.usdRate ? bs(d.amount * b.usdRate) : '';
  const row = (label, value, copy = value) =>
    `<div class="pm-row"><span>${label}</span><b>${esc(value)}</b><button type="button" class="link-btn" data-copy="${esc(copy)}">Copiar</button></div>`;
  return `
    <div class="card deposit-card load-in" style="--d:1">
      <h3 style="margin:0 0 4px">${d.status === 'reportado' ? 'Seña enviada · esperando confirmación' : 'Paga la seña para apartar tu hora'}</h3>
      <p class="muted small" style="margin:0 0 12px">${
        d.status === 'reportado'
          ? `Avisamos al negocio de tu pago (ref. ${esc(d.ref)}). Te confirmarán al revisarlo.`
          : `Seña de <b>${priceHtml(d.amount, b)}</b> por Pago Móvil. El resto lo pagas en el negocio.`
      }</p>
      ${
        pm
          ? `<div class="pm-box">
          ${row('Banco', `${pm.bank} · ${pm.bankName}`, pm.bank)}
          ${row('Celular', vePhone(pm.phone), pm.phone)}
          ${row('Cédula / RIF', pm.doc.replace(/^([A-Z])/, '$1-'), pm.doc)}
          ${pm.holder ? `<div class="pm-row"><span>Titular</span><b>${esc(pm.holder)}</b></div>` : ''}
          ${row('Monto', bsAmount || money(d.amount, b), bsAmount ? bsAmount.replace(/[^\d,]/g, '') : String(d.amount))}
        </div>`
          : ''
      }
      <form id="deposit-form" class="deposit-form" novalidate>
        <label for="dep-ref">${d.status === 'reportado' ? '¿Te equivocaste? Corrige la referencia' : 'Cuando pagues, escribe la referencia'}</label>
        <div class="deposit-row">
          <input id="dep-ref" name="ref" inputmode="numeric" autocomplete="off" placeholder="Ej.: 123456" value="${esc(d.ref || '')}">
          <button class="btn btn-sm" type="submit">${d.status === 'reportado' ? 'Corregir' : 'Ya pagué'}</button>
        </div>
        <div id="dep-error"></div>
      </form>
    </div>`;
}

function bindDeposit(a) {
  for (const btn of document.querySelectorAll('.deposit-card [data-copy]')) {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        toast('Copiado');
      } catch {
        prompt('Copia esto:', btn.dataset.copy);
      }
    };
  }
  const form = $('#deposit-form');
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const restore = busy(form.querySelector('button'));
    try {
      const { appointment } = await api(`/api/appointments/${encodeURIComponent(a.code)}/deposit`, { method: 'POST', body: { ref: form.ref.value } });
      render(appointment);
      toast('¡Listo! Avisamos al negocio de tu pago.');
    } catch (err) {
      restore();
      $('#dep-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
    }
  };
}

// ---------- Recordatorio automático en este teléfono ----------

const REMIND_KEY = 'turnito:avisos'; // códigos de citas con recordatorio activado en este teléfono
const reminded = () => {
  try {
    return JSON.parse(localStorage.getItem(REMIND_KEY) || '[]');
  } catch {
    return [];
  }
};
const setReminded = (code, on) => {
  const list = reminded().filter((c) => c !== code);
  if (on) list.unshift(code);
  localStorage.setItem(REMIND_KEY, JSON.stringify(list.slice(0, 50)));
};
const nativePush = () => (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.PushNotifications) || null;
let pushKey;

function remindCard(a) {
  if (a.status !== 'confirmada' || !a.canCancel) return '';
  const web = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!nativePush() && !web) return '';
  const on = reminded().includes(a.code);
  return `
    <div class="card remind-card load-in" style="--d:2" id="remind-card">
      <div><b>🔔 ${on ? 'Te avisaremos antes de tu cita' : '¿Te avisamos antes de tu cita?'}</b>
      <p class="muted small" style="margin:2px 0 0">${on ? 'Un día antes y una hora antes, en este teléfono.' : 'Te llega un aviso un día antes y una hora antes, en este teléfono.'}</p></div>
      <button type="button" class="btn ${on ? 'btn-ghost' : ''} btn-sm" id="remind-btn">${on ? 'Quitar aviso' : 'Avísame'}</button>
    </div>`;
}

function bindRemind(a) {
  const btn = $('#remind-btn');
  if (!btn) return;
  btn.onclick = async () => {
    const on = reminded().includes(a.code);
    const restore = busy(btn);
    try {
      if (on) await remindOff(a);
      else await remindOn(a);
      setReminded(a.code, !on);
      toast(on ? 'Aviso quitado' : '¡Listo! Te avisaremos un día antes y una hora antes.');
      render(a);
    } catch (err) {
      restore();
      toast(err.message, 'err');
    }
  };
}

async function subscription() {
  if (pushKey === undefined) pushKey = (await api('/api/config')).pushKey;
  if (!pushKey) throw new Error('Los avisos no están disponibles por ahora.');
  const key = Uint8Array.from(atob((pushKey + '='.repeat((4 - (pushKey.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const reg = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await reg.pushManager.subscribe(options);
  } catch {
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    return reg.pushManager.subscribe(options);
  }
}

function nativeToken(PN) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      Promise.resolve(ok).then((h) => h?.remove?.()).catch(() => {});
      Promise.resolve(bad).then((h) => h?.remove?.()).catch(() => {});
      fn(v);
    };
    const ok = PN.addListener('registration', (t) => finish(resolve, t.value));
    const bad = PN.addListener('registrationError', (e) => finish(reject, new Error(`No se pudo activar: ${e.error || 'error'}`)));
    PN.register().catch((e) => finish(reject, e));
    setTimeout(() => finish(reject, new Error('El celular no respondió. Revisa tu internet e intenta de nuevo.')), 20000);
  });
}

async function remindOn(a) {
  const url = `/api/appointments/${encodeURIComponent(a.code)}/remind`;
  const PN = nativePush();
  if (PN) {
    const perm = await PN.requestPermissions();
    if (perm.receive !== 'granted') throw new Error('Sin permiso no podemos avisarte. Actívalo en los ajustes del celular.');
    await PN.createChannel({ id: 'citas', name: 'Citas', description: 'Avisos de citas', importance: 5, visibility: 1, vibration: true }).catch(() => {});
    PN.addListener('pushNotificationActionPerformed', (e) => {
      const u = e.notification?.data?.url;
      if (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//')) location.href = u;
    });
    const token = await nativeToken(PN);
    localStorage.setItem('turnito:fcm', token);
    return api(url, { method: 'POST', body: { fcmToken: token } });
  }
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Sin permiso no podemos avisarte. Puedes activarlo en los ajustes del navegador.');
  }
  const sub = await subscription();
  return api(url, { method: 'POST', body: { subscription: sub.toJSON() } });
}

async function remindOff(a) {
  let endpoint = '';
  if (nativePush()) endpoint = `fcm:${localStorage.getItem('turnito:fcm') || ''}`;
  else endpoint = (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription())?.endpoint || '';
  if (endpoint) await api(`/api/appointments/${encodeURIComponent(a.code)}/remind`, { method: 'DELETE', body: { endpoint } });
}

/** Sube las fotos de la reseña una por una (ya comprimidas). Devuelve la cita actualizada o null. */
async function uploadReviewPhotos(code, files) {
  let last = null;
  for (const file of files) {
    try {
      const { blob, width, height } = await compressImage(file, { maxSide: 1400 });
      const res = await fetch(`/api/appointments/${encodeURIComponent(code)}/review/photo?w=${width}&h=${height}`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type },
        body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo subir la foto.');
      last = data.appointment;
    } catch (err) {
      toast(err.message, 'error');
      break;
    }
  }
  return last;
}

// «Agregar fotos» cuando la reseña ya está publicada.
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'review-photo-input') return;
  const code = params.get('c');
  const label = e.target.closest('label');
  label.classList.add('busy');
  const after = await uploadReviewPhotos(code, [...e.target.files].slice(0, 3));
  label.classList.remove('busy');
  if (after) {
    render(after);
    toast('¡Foto agregada!');
  }
});
