// Pruebas de humo de la API de Vení.
// Uso: node scripts/smoke.mjs [URL_BASE]   (por defecto http://localhost:3000)
// Crea datos de prueba (citas en los negocios demo y una cuenta "prueba-<hora>@example.test" con su negocio);
// nunca modifica la configuración de los negocios demo. No lo uses contra producción con clientes reales.
// Hace unas 25 citas: más de 2 pasadas por hora desde la misma IP chocan con el límite de citas (429).

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const DEMO_EMAIL = process.env.DEMO_EMAIL || 'demo@turnito.app'; // las bases nuevas usan demo@veni.app
let cookie = '';
let failures = 0;

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { cookie } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    redirect: 'manual',
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0].startsWith('sid=;') || /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(set) ? '' : set.split(';')[0];
  return [res.status, await res.json().catch(() => null)];
}

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${name}${ok ? '' : `  → esperado ${JSON.stringify(expected)}, obtenido ${JSON.stringify(actual)}`}`);
}

// Próximo día con un día de la semana dado (0 = domingo), al menos a 2 días vista.
function nextWeekday(wd) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 2);
  while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const tue = nextWeekday(2);
const wed = nextWeekday(3);
const run = Date.now().toString(36);
// Celular venezolano de prueba, escrito como allá: 0414 + 7 dígitos.
const phone = (n) => `0414${String(Date.now()).slice(-5)}${String(n).padStart(2, '0')}`;

// Páginas estáticas
for (const p of ['/', '/negocio', '/reserva', '/entrar', '/panel', '/css/styles.css', '/js/common.js']) {
  const r = await fetch(BASE + p);
  check(`GET ${p}`, r.status, 200);
}

// Búsqueda
check('buscar "barba" en "maracaibo"', (await call('GET', '/api/businesses?q=barba&city=maracaibo'))[1]?.businesses?.map((b) => b.name), ['Barbería El Catire']);
check('filtrar categoría spa', (await call('GET', '/api/businesses?category=spa'))[1]?.businesses?.map((b) => b.name), ['Spa Brisas del Lago']);
const catire = (await call('GET', '/api/businesses/barberia-el-catire'))[1]?.business;
check('el demo muestra formas de pago', (catire?.paymentMethods?.length ?? 0) > 0, true);
check('reloj de 12 h y bolívares en Venezuela', [catire?.clock12, catire?.bolivares, catire?.currency], [true, true, 'USD']);

// Reservas y capacidad (Spa Brisas del Lago tiene capacidad 2)
const SPA = 'spa-brisas-del-lago';
const spa = (await call('GET', `/api/businesses/${SPA}`))[1];
const masaje = spa.services.find((s) => s.duration === 60).id;
check('días disponibles: 31', (await call('GET', `/api/businesses/${SPA}/days?service=${masaje}`))[1]?.days?.length, 31);
const book = (slug, sid, date, time, name, ph) => call('POST', `/api/businesses/${slug}/appointments`, { serviceId: sid, date, time, name, phone: ph });
const a = await book(SPA, masaje, wed, '10:00', 'Cliente A', phone(1));
check('reserva A 10:00', a[0], 201);
check('reserva B 11:00', (await book(SPA, masaje, wed, '11:00', 'Cliente B', phone(2)))[0], 201);
check('reserva C 10:30 (máximo simultáneo 2)', (await book(SPA, masaje, wed, '10:30', 'Cliente C', phone(3)))[0], 201);
check('reserva D 10:30 rechazada (lleno)', (await book(SPA, masaje, wed, '10:30', 'Cliente D', phone(4)))[0], 409);

const parallel = await Promise.all([5, 6, 7, 8, 9].map((i) => book(SPA, masaje, wed, '15:00', `Paralelo ${i}`, phone(i))));
check('5 reservas simultáneas al mismo hueco: solo 2 entran', parallel.map((p) => p[0]).sort(), [201, 201, 409, 409, 409]);

const spamPhone = phone(20);
const spam = [];
for (const t of ['09:00', '12:00', '14:00', '16:00']) spam.push((await book(SPA, masaje, wed, t, 'Spam Spam', spamPhone))[0]);
check('máximo 3 citas por celular', spam, [201, 201, 201, 429]);

// Teléfonos venezolanos
check('fijo de Caracas (0212) rechazado', (await book(SPA, masaje, wed, '17:00', 'Cliente D', '0212-1234567'))[0], 400);
check('operadora inexistente (0415) rechazada', (await book(SPA, masaje, wed, '17:00', 'Cliente D', '0415-1234567'))[0], 400);
check('número extranjero con + aceptado', (await book(SPA, masaje, wed, '18:00', 'Extranjero Prueba', '+1 305 555 1234'))[0], 201);
const apptA = await call('GET', `/api/appointments/${a[1].code}`);
check('celular guardado en formato internacional (cita visible)', apptA[0], 200);

const [, { code }] = await book(SPA, masaje, wed, '17:00', 'Cancela Yo', phone(21));
check('ver cita', (await call('GET', `/api/appointments/${code}`))[1]?.appointment?.status, 'confirmada');
check('cancelar cita', (await call('POST', `/api/appointments/${code}/cancel`))[0], 200);
check('cancelar dos veces', (await call('POST', `/api/appointments/${code}/cancel`))[0], 409);
check('datos inválidos', (await book(SPA, masaje, wed, '25:00', 'X', '1'))[0], 400);
check('sin JSON (CSRF)', (await fetch(`${BASE}/api/auth/logout`, { method: 'POST', body: 'x', headers: { 'Content-Type': 'text/plain' } })).status, 415);

// Cuenta y panel
const email = `prueba-${run}@example.test`;
check('registro', (await call('POST', '/api/auth/register', { name: 'Ana Prueba', email, password: 'prueba-1234', terms: true }))[0], 201);
check('panel sin negocio', (await call('GET', '/api/my/services'))[0], 404);
const created = await call('POST', '/api/my/business', { name: `Uñas Ana ${run}`, category: 'unas', country: 'MX', city: 'Puebla', address: '', whatsapp: '2221234567', description: '', capacity: 1 });
check('crear negocio', created[0], 201);
const slug = created[1].business.slug;
check('whatsapp con prefijo', created[1].business.whatsapp, '522221234567');
const svc = await call('POST', '/api/my/services', { name: `Manicure francesa ${run}`, duration: 45, price: 250 });
check('crear servicio', svc[0], 201);
check('precio nulo rechazado', (await call('POST', '/api/my/services', { name: 'X', duration: 30, price: null }))[0], 400);
check('buscar por servicio nuevo', (await call('GET', `/api/businesses?q=francesa%20${run}&city=PUEBLA`))[1].businesses.map((b) => b.slug), [slug]);
// Fotos (perfil, portada, galería)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const up = (kind, body, type = 'image/png') =>
  fetch(`${BASE}/api/my/images?kind=${kind}&w=1&h=1`, { method: 'POST', headers: { 'Content-Type': type, cookie }, body }).then(async (r) => [
    r.status,
    await r.json().catch(() => null),
  ]);
const absUrl = (u) => (u.startsWith('http') ? u : BASE + u);
const avatar = await up('avatar', PNG);
if (avatar[0] === 503) {
  check('sin almacenamiento de fotos: aviso claro (503)', avatar[0], 503);
} else {
  check('subir foto de perfil', avatar[0], 201);
  check('la foto se puede ver', (await fetch(absUrl(avatar[1].business.avatarUrl))).status, 200);
  check('subir portada', (await up('banner', PNG))[0], 201);
  check('archivo disfrazado de imagen rechazado', (await up('gallery', Buffer.from('<svg onload="alert(1)"></svg>----------')))[0], 400);
  check('SVG no permitido', (await up('gallery', PNG, 'image/svg+xml'))[0], 415);
  const g1 = await up('gallery', PNG);
  const g2 = await up('gallery', PNG);
  check('subir dos fotos a la galería', [g1[0], g2[0]], [201, 201]);
  const [id1, id2] = [g1[1].photo.id, g2[1].photo.id];
  const pub = (await call('GET', `/api/businesses/${slug}`))[1];
  check('galería y fotos en la página pública', [pub.gallery.length, !!pub.business.avatarUrl, !!pub.business.bannerUrl], [2, true, true]);
  check('reordenar galería', (await call('PUT', '/api/my/gallery/order', { ids: [id2, id1] }))[0], 200);
  check('orden aplicado', (await call('GET', `/api/businesses/${slug}`))[1].gallery.map((p) => p.id), [id2, id1]);
  check('orden con ids ajenos rechazado', (await call('PUT', '/api/my/gallery/order', { ids: [id1, 1] }))[0], 409);
  check('describir foto', (await call('PATCH', `/api/my/gallery/${id1}`, { caption: 'Degradado con diseño' }))[1]?.photo?.caption, 'Degradado con diseño');
  check('borrar foto de la galería', (await call('DELETE', `/api/my/gallery/${id1}`))[0], 200);
  if (!g1[1].photo.url.startsWith('http')) check('el archivo se borra del disco', (await fetch(absUrl(g1[1].photo.url))).status, 404);
  await call('DELETE', `/api/my/gallery/${id2}`);
  check('quitar foto de perfil', (await call('DELETE', '/api/my/images/avatar'))[1]?.business?.avatarUrl, null);
  check('quitar portada', (await call('DELETE', '/api/my/images/banner'))[1]?.business?.bannerUrl, null);
}
check('renombrar mantiene el enlace', (await call('POST', '/api/my/business', { name: `Uñas Ana Studio ${run}`, category: 'unas', country: 'MX', city: 'Puebla', address: '', whatsapp: '2221234567', description: '', capacity: 1 }))[1].business.slug, slug);
check('país inválido', (await call('POST', '/api/my/business', { name: 'X X', category: 'unas', country: 'constructor', city: 'Puebla', whatsapp: '2221234567', capacity: 1 }))[0], 400);
// Venezuela: formas de pago, WhatsApp y tasa del día — sobre el negocio de prueba, nunca sobre los demos.
const veBiz = { name: `Uñas Ana Studio ${run}`, category: 'unas', country: 'VE', city: 'Maracaibo', address: '', whatsapp: '0414-1234567', description: '', capacity: 1, paymentNotes: '' };
check('forma de pago inexistente', (await call('POST', '/api/my/business', { ...veBiz, paymentMethods: ['bitcoin_cash'] }))[0], 400);
check('WhatsApp de negocio venezolano inválido', (await call('POST', '/api/my/business', { ...veBiz, whatsapp: '0261-7654321', paymentMethods: [] }))[0], 400);
const saved = await call('POST', '/api/my/business', { ...veBiz, paymentMethods: ['binance', 'pago_movil', 'zelle', 'efectivo_usd', 'pago_movil'] });
check('formas de pago guardadas en orden y sin repetir', saved[1]?.business?.paymentMethods?.map((p) => p.key), ['pago_movil', 'zelle', 'efectivo_usd', 'binance']);
check('WhatsApp 0414 guardado como 58414…', saved[1]?.business?.whatsapp, '584141234567');
check('guardar tasa del día', (await call('PUT', '/api/my/rate', { rate: 98.5 }))[1]?.business?.usdRate, 98.5);
check('tasa inválida', (await call('PUT', '/api/my/rate', { rate: -3 }))[0], 400);
check('borrar tasa', (await call('PUT', '/api/my/rate', { rate: null }))[1]?.business?.usdRate, null);
check('horario solo martes', (await call('PUT', '/api/my/hours', { days: [{ weekday: 2, open: '10:00', close: '14:00' }] }))[0], 200);
check('horario inválido', (await call('PUT', '/api/my/hours', { days: [null] }))[0], 400);
check('miércoles cerrado', (await book(slug, svc[1].service.id, wed, '10:00', 'Cliente X', phone(30)))[0], 409);

const x = await book(slug, svc[1].service.id, tue, '10:00', 'Cliente X', phone(31));
check('reserva X martes', x[0], 201);
await call('POST', `/api/appointments/${x[1].code}/cancel`);
const y = await book(slug, svc[1].service.id, tue, '10:00', 'Cliente Y', phone(32));
check('reserva Y en el hueco liberado', y[0], 201);
const list = (await call('GET', `/api/my/appointments?date=${tue}`))[1].appointments;
const xId = list.find((a) => a.clientName === 'Cliente X').id;
check('reabrir X supera capacidad', (await call('PATCH', `/api/my/appointments/${xId}`, { status: 'confirmada' }))[0], 409);
check('pasar X a "no asistió" también supera capacidad', (await call('PATCH', `/api/my/appointments/${xId}`, { status: 'no_asistio' }))[0], 409);
const yId = list.find((a) => a.clientName === 'Cliente Y').id;
check('panel con estado desactualizado no pisa cambios', (await call('PATCH', `/api/my/appointments/${yId}`, { status: 'completada', from: 'cancelada' }))[0], 409);
check('marcar Y atendida', (await call('PATCH', `/api/my/appointments/${yId}`, { status: 'completada', from: 'confirmada' }))[0], 200);
check('código de cita de 128 bits', y[1].code.length, 22);

// Agenda: resumen semanal, horas libres del panel y citas anotadas por el negocio
const summary = (await call('GET', `/api/my/appointments/summary?from=${tue}&days=7`))[1].days;
check('resumen: 7 días, martes abierto con 1 cita activa', [summary.length, summary[0].open, summary[0].count], [7, '10:00', 1]);
check('resumen: miércoles cerrado', summary[1].open, null);
const ownerSlots = (await call('GET', `/api/my/slots?service=${svc[1].service.id}&date=${tue}`))[1].slots;
check('horas libres del panel (sin la ocupada)', [ownerSlots.includes('11:00'), ownerSlots.includes('10:00')], [true, false]);
check('cita manual sin celular', (await call('POST', '/api/my/appointments', { serviceId: svc[1].service.id, date: tue, time: '11:00', name: 'Cliente Manual', phone: '' }))[0], 201);
check('cita manual en hora ocupada', (await call('POST', '/api/my/appointments', { serviceId: svc[1].service.id, date: tue, time: '11:00', name: 'Cliente Manual', phone: '' }))[0], 409);
check('cita manual con celular inválido', (await call('POST', '/api/my/appointments', { serviceId: svc[1].service.id, date: tue, time: '12:00', name: 'Cliente Manual', phone: '0212-1234567' }))[0], 400);
const manual = (await call('GET', `/api/my/appointments?date=${tue}`))[1].appointments.find((a) => a.clientName === 'Cliente Manual');
check('la cita manual aparece en la agenda sin celular', [manual?.start, manual?.clientPhone], ['11:00', '']);
check('el cliente no puede cancelar una cita ya atendida', (await call('POST', `/api/appointments/${y[1].code}/cancel`))[0], 409);
check('id fuera de rango → 404 (no 500)', (await call('PUT', '/api/my/services/2147483648', { name: 'Xx', duration: 30, price: 1 }))[0], 404);
check('cita con id fuera de rango → 404', (await call('PATCH', '/api/my/appointments/99999999999', { status: 'completada' }))[0], 404);
check('borrar servicio', (await call('DELETE', `/api/my/services/${svc[1].service.id}`))[0], 200);
check('negocio sin servicios no aparece', (await call('GET', `/api/businesses?q=${run}`))[1].businesses.length, 0);
// Contraseñas
check('cambiar contraseña con la actual mal', (await call('PUT', '/api/auth/password', { current: 'nope-nope', next: 'otra-frase-segura' }))[0], 400);
check('nueva contraseña obvia rechazada', (await call('PUT', '/api/auth/password', { current: 'prueba-1234', next: '12345678' }))[0], 400);
const oldCookie = cookie;
check('cambiar contraseña', (await call('PUT', '/api/auth/password', { current: 'prueba-1234', next: 'otra-frase-segura' }))[0], 200);
const withOld = await (await fetch(`${BASE}/api/me`, { headers: { cookie: oldCookie } })).json();
check('la sesión anterior (y sus copias) queda cerrada', withOld.user, null);
check('este dispositivo recibe una sesión nueva', (await call('GET', '/api/me'))[1].user?.email, email);
check('cerrar sesión', (await call('POST', '/api/auth/logout'))[0], 200);
check('sesión cerrada', (await call('GET', '/api/me'))[1].user, null);
check('entrar con la contraseña nueva', (await call('POST', '/api/auth/login', { email, password: 'otra-frase-segura' }))[0], 200);
await call('POST', '/api/auth/logout');
check('registro sin aceptar los términos rechazado', (await call('POST', '/api/auth/register', { name: 'Ana Prueba', email: `prueba-${run}-c@example.test`, password: 'prueba-1234' }))[0], 400);
check('registro con contraseña obvia rechazado', (await call('POST', '/api/auth/register', { name: 'Ana Prueba', email: `prueba-${run}-b@example.test`, password: 'password1', terms: true }))[0], 400);

// Recuperar la contraseña
check('pedir enlace con correo inválido', (await call('POST', '/api/auth/forgot', { email: 'no-es-correo' }))[0], 400);
const forgot = await call('POST', '/api/auth/forgot', { email });
const noAccount = await call('POST', '/api/auth/forgot', { email: `nadie-${run}@example.test` });
if (forgot[0] === 503) {
  // Producción sin servicio de correo: debe decirlo claramente en vez de fingir que lo envió.
  check('sin servicio de correo: aviso claro (503)', noAccount[0], 503);
} else {
  check('pedir enlace (cuenta existente)', forgot[0], 200);
  check('pedir enlace (cuenta inexistente): misma respuesta', [noAccount[0], noAccount[1].ok], [200, true]);
  const resetToken = new URLSearchParams(forgot[1].devLink.split('#')[1]).get('t');
  check('enlace válido', (await call('POST', '/api/auth/reset/check', { token: resetToken }))[1].valid, true);
  check('token inventado no vale', (await call('POST', '/api/auth/reset/check', { token: 'x'.repeat(43) }))[1].valid, false);
  check('restablecer con contraseña obvia rechazado', (await call('POST', '/api/auth/reset', { token: resetToken, password: '12345678' }))[0], 400);
  const sessionBefore = cookie;
  check('restablecer contraseña', (await call('POST', '/api/auth/reset', { token: resetToken, password: 'frase-recuperada-ok' }))[0], 200);
  check('queda dentro con sesión nueva', (await call('GET', '/api/me'))[1].user?.email, email);
  check('las sesiones anteriores se cierran', (await (await fetch(`${BASE}/api/me`, { headers: { cookie: sessionBefore } })).json()).user, null);
  check('el enlace no se puede reusar', (await call('POST', '/api/auth/reset', { token: resetToken, password: 'otra-frase-distinta' }))[0], 400);
  await call('POST', '/api/auth/logout');
  check('la contraseña vieja ya no entra', (await call('POST', '/api/auth/login', { email, password: 'otra-frase-segura' }))[0], 401);
  check('la nueva sí', (await call('POST', '/api/auth/login', { email, password: 'frase-recuperada-ok' }))[0], 200);
  await call('POST', '/api/auth/logout');
}

// Límite de intentos: como mucho 8 intentos por cuenta cada 15 min; luego se bloquea
// (también con la contraseña buena). El inicio de sesión correcto de arriba ya cuenta como uno.
const fails = [];
for (let i = 0; i < 12; i++) {
  const s = (await call('POST', '/api/auth/login', { email, password: `mala-${i}` }))[0];
  fails.push(s);
  if (s === 429) break;
}
check('bloqueo tras como mucho 8 intentos', fails.at(-1) === 429 && fails.length <= 9 && fails.slice(0, -1).every((s) => s === 401), true);
check('bloqueada también con la contraseña buena', (await call('POST', '/api/auth/login', { email, password: 'otra-frase-segura' }))[0], 429);

// Cabeceras de seguridad y origen
const head = await fetch(`${BASE}/api/config`);
check('cabecera CSP', head.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"), true);
check('cabecera nosniff', head.headers.get('x-content-type-options'), 'nosniff');
const page = await fetch(`${BASE}/`);
check('CSP también en las páginas', page.headers.get('content-security-policy')?.includes("script-src 'self'"), true);
check('petición desde otro sitio bloqueada', (await fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://malicioso.example' }, body: '{}' })).status, 403);
// Solo con DEMO_PASSWORD (la contraseña no se guarda en el código). Solo lectura: el negocio demo es real.
if (process.env.DEMO_PASSWORD) {
  check('login demo', (await call('POST', '/api/auth/login', { email: DEMO_EMAIL, password: process.env.DEMO_PASSWORD }))[0], 200);
  check('panel demo', ((await call('GET', '/api/my/services'))[1]?.services?.length ?? 0) > 0, true);
}
check('login incorrecto', (await call('POST', '/api/auth/login', { email: DEMO_EMAIL, password: 'nope' }))[0], 401);

console.log(failures ? `\n${failures} prueba(s) fallaron` : '\nTodo correcto');
process.exit(failures ? 1 : 0);
