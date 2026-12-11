import { $, $$, api, esc, renderNav, params, busy } from './common.js';

const me = await renderNav();
if (me.user) location.replace('/panel');
else localStorage.removeItem('turnito:sesion');

const form = $('#auth-form');
const LABELS = { login: 'Entrar', register: 'Crear cuenta', forgot: 'Enviarme el enlace' };
let mode = 'login';

function setMode(m) {
  mode = m;
  for (const t of $$('.tab')) t.classList.toggle('on', t.dataset.mode === m);
  for (const el of $$('.register-only')) el.classList.toggle('hidden', m !== 'register');
  for (const el of $$('.forgot-only')) el.classList.toggle('hidden', m !== 'forgot');
  for (const el of $$('.login-only')) el.classList.toggle('hidden', m !== 'login');
  $('.pass-field').classList.toggle('hidden', m === 'forgot');
  $('.tabs').classList.toggle('hidden', m === 'forgot');
  $('#auth-submit').textContent = LABELS[m];
  form.password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('#auth-error').innerHTML = '';
}

for (const t of $$('.tab')) t.addEventListener('click', () => setMode(t.dataset.mode));
$('#forgot-link').addEventListener('click', (e) => {
  e.preventDefault();
  setMode('forgot');
  form.email.focus();
});
$('#back-link').addEventListener('click', (e) => {
  e.preventDefault();
  setMode('login');
});
if (params.get('registro')) setMode('register');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const restore = busy($('#auth-submit'));
  try {
    if (mode === 'forgot') {
      const res = await api('/api/auth/forgot', { method: 'POST', body: { email: form.email.value } });
      // Mismo mensaje exista o no la cuenta.
      $('#auth-error').innerHTML = `<div class="banner" style="margin-bottom:14px">
        <b>Revisa tu correo.</b> Si hay una cuenta con <b>${esc(form.email.value.trim())}</b>, te llegará un enlace en unos minutos
        (mira también en spam).${res.devLink ? `<br><br><span class="small">Modo desarrollo, sin servicio de correo: <a href="${esc(res.devLink)}">abrir el enlace</a></span>` : ''}
      </div>`;
      restore();
      return;
    }
    const body = { email: form.email.value, password: form.password.value };
    if (mode === 'register') {
      if (!form.terms.checked) throw new Error('Para crear tu cuenta, acepta los términos y la política de privacidad.');
      body.name = form.name.value;
      body.terms = true;
    }
    await api(mode === 'login' ? '/api/auth/login' : '/api/auth/register', { method: 'POST', body });
    location.href = '/panel';
  } catch (err) {
    $('#auth-error').innerHTML = `<div class="error-msg">${esc(err.message)}</div>`;
    restore();
  }
});
