// Administración de Vení: pagos de los planes, plan de cada negocio y datos de pago que ven los negocios.
// Solo entra quien tenga su correo en ADMIN_EMAILS (variable de entorno del servidor).
import { $, api, esc, toast } from './common.js';

const app = $('#app');
const fullDate = (ms) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));

function planText(p) {
  if (p.forever) return `${p.name} · sin vencimiento`;
  if (p.expired) return `${p.name} · vencido`;
  return `${p.name}${p.trial ? ' (prueba)' : ''} · hasta ${fullDate(p.until)}${p.grace ? ' · en gracia' : ''}`;
}

async function load() {
  let data;
  try {
    data = await api('/api/admin/overview');
  } catch {
    app.innerHTML = '<div class="empty">No tienes acceso a esta página. <a href="/entrar">Entrar</a></div>';
    return;
  }
  const pending = data.payments.filter((p) => p.status === 'pendiente');
  const options = data.plans.map((p) => `<option value="${p.key}">${esc(p.name)}</option>`).join('');
  app.innerHTML = `
    <h1>Administración</h1>

    <section class="card form-card">
      <h3>Pagos por revisar (${pending.length})</h3>
      ${
        data.payments.length
          ? `<ul class="pay-list">${data.payments
              .map(
                (p) => `<li>
                  <span><b>${esc(p.businessName)}</b> · ${esc(p.planName)} ${p.period === 'año' ? 'anual' : 'mensual'} · $${p.amount} por ${esc(p.methodLabel)}
                    <small>Ref. ${esc(p.ref)} · ${fullDate(p.createdAt)}</small></span>
                  ${
                    p.status === 'pendiente'
                      ? `<span class="actions"><button class="btn btn-sm" data-pay="${p.id}" data-status="aprobado">Aprobar</button><button class="btn btn-sm btn-ghost" data-pay="${p.id}" data-status="rechazado">Rechazar</button></span>`
                      : `<span class="pay-status ${p.status}">${p.status === 'aprobado' ? 'Aprobado' : 'Rechazado'}</span>`
                  }
                </li>`,
              )
              .join('')}</ul>`
          : '<p class="muted">Todavía no hay pagos.</p>'
      }
    </section>

    <section class="card form-card" style="margin-top:20px">
      <h3>Datos de pago que ven los negocios</h3>
      <form id="settings">
        <div class="field"><label for="s-info">Cómo pagar (Pago Móvil, Zelle, Binance…)</label>
          <textarea id="s-info" name="payInfo" rows="5" maxlength="1000" placeholder="Pago Móvil: banco, teléfono y cédula&#10;Zelle: correo y nombre&#10;Binance: ID o correo">${esc(data.payInfo)}</textarea></div>
        <div class="field"><label for="s-wa">WhatsApp para pagos (con código de país, solo números)</label>
          <input id="s-wa" name="payWhatsapp" inputmode="numeric" value="${esc(data.payWhatsapp)}" placeholder="584141234567"></div>
        <button class="btn btn-ghost" type="submit">Guardar</button>
      </form>
    </section>

    <section class="card form-card" style="margin-top:20px">
      <h3>Negocios (${data.businesses.length})</h3>
      <div class="admin-list">
        ${data.businesses
          .map(
            (b) => `<div class="admin-row" data-biz="${b.id}">
              <div><b><a href="/negocio?s=${encodeURIComponent(b.slug)}" target="_blank" rel="noopener">${esc(b.name)}</a></b>
                <small class="muted">${esc(b.city)} · ${esc(b.ownerEmail)} · desde ${fullDate(b.createdAt)}</small>
                <small>${esc(planText(b.plan))}</small></div>
              <div class="admin-tools">
                <select aria-label="Plan">${options.replace(`value="${b.plan.key}"`, `value="${b.plan.key}" selected`)}</select>
                <select aria-label="Duración"><option value="30">1 mes</option><option value="365">1 año</option><option value="forever">Para siempre</option></select>
                <button class="btn btn-sm btn-ghost" data-set>Cambiar</button>
              </div>
            </div>`,
          )
          .join('')}
      </div>
    </section>`;
}

app.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  try {
    if (btn.dataset.pay) {
      const approve = btn.dataset.status === 'aprobado';
      if (!confirm(approve ? '¿Aprobar este pago? Se suma el tiempo al plan del negocio.' : '¿Rechazar este pago?')) return;
      btn.disabled = true;
      await api(`/api/admin/payments/${btn.dataset.pay}`, { method: 'POST', body: { status: btn.dataset.status } });
      toast(approve ? 'Pago aprobado y plan activado' : 'Pago rechazado');
      load();
    } else if (btn.matches('[data-set]')) {
      const row = btn.closest('[data-biz]');
      const [plan, length] = [...row.querySelectorAll('select')].map((s) => s.value);
      if (!confirm('¿Cambiar el plan de este negocio?')) return;
      await api(`/api/admin/businesses/${row.dataset.biz}/plan`, { method: 'PUT', body: length === 'forever' ? { plan, forever: true } : { plan, days: Number(length) } });
      toast('Plan cambiado');
      load();
    }
  } catch (err) {
    toast(err.message, 'err');
    btn.disabled = false;
  }
});

app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    await api('/api/admin/settings', { method: 'PUT', body: { payInfo: form.payInfo.value, payWhatsapp: form.payWhatsapp.value } });
    toast('Datos de pago guardados');
  } catch (err) {
    toast(err.message, 'err');
  }
});

load();
