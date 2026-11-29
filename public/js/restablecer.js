import { $, api, esc, busy } from './common.js';

// El token viene después del "#": el navegador no lo envía al servidor ni lo guarda en registros.
// Lo leemos y lo quitamos de la barra de direcciones (por si alguien mira la pantalla o el historial).
const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
history.replaceState(null, '', '/restablecer');

const box = $('#box');

function expired() {
  box.innerHTML = `
    <div class="card load-in" style="text-align:center">
      <h1 style="font-size:1.5rem">Este enlace ya no sirve</h1>
      <p class="muted">Puede que haya caducado (duran 30 minutos) o que ya lo hayas usado. Pide uno nuevo y ábrelo enseguida.</p>
      <a class="btn" href="/entrar">Pedir otro enlace</a>
    </div>`;
}

async function init() {
  if (!token) return expired();
  try {
    const { valid } = await api('/api/auth/reset/check', { method: 'POST', body: { token } });
    if (!valid) return expired();
  } catch {
    return expired();
  }

  box.innerHTML = `
    <h1 class="load-in" style="font-size:1.8rem">Elige una contraseña nueva</h1>
    <p class="muted load-in" style="--d:1">Al guardarla se cerrará la sesión en todos tus dispositivos y entrarás con la nueva.</p>
    <form id="reset-form" class="card load-in" style="--d:2" novalidate>
      <div id="reset-error"></div>
      <div class="field">
        <label for="r-pass">Contraseña nueva</label>
        <input id="r-pass" name="password" type="password" autocomplete="new-password" minlength="8" required>
        <div class="hint">Mínimo 8 caracteres y nada obvio como 12345678. Una frase corta funciona muy bien.</div>
      </div>
      <div class="field">
        <label for="r-pass2">Repítela</label>
        <input id="r-pass2" name="password2" type="password" autocomplete="new-password" minlength="8" required>
      </div>
      <button class="btn btn-block" type="submit">Guardar y entrar</button>
    </form>`;

  $('#reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const showErr = (m) => ($('#reset-error').innerHTML = `<div class="error-msg">${esc(m)}</div>`);
    if (form.password.value !== form.password2.value) return showErr('Las dos contraseñas no coinciden.');
    const restore = busy(form.querySelector('button'));
    try {
      await api('/api/auth/reset', { method: 'POST', body: { token, password: form.password.value } });
      location.href = '/panel';
    } catch (err) {
      restore();
      if (err.status === 400 && /enlace/.test(err.message)) expired();
      else showErr(err.message);
    }
  });
}

init();
