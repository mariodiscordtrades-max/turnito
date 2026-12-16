// Pruebas de las funciones de equipo, bloqueos, tasa BCV, avisos y vista previa.
// Uso: node scripts/features-test.mjs [URL_BASE]   (solo local: crea una cuenta y un negocio de prueba)
const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
let cookie = '';
let failures = 0;
const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'x-forwarded-for': ip, ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { cookie } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return [res.status, await res.json().catch(() => null)];
}
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${name}${ok ? '' : `  → esperado ${JSON.stringify(expected)}, obtenido ${JSON.stringify(actual)}`}`);
}
function nextWeekday(wd) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 2);
  while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const tue = nextWeekday(2);
const wed = nextWeekday(3);
const thu = nextWeekday(4);
const run = Date.now().toString(36);
const phone = (n) => `0414${String(Date.now()).slice(-5)}${String(n).padStart(2, '0')}`;

check('registro', (await call('POST', '/api/auth/register', { name: 'Pedro Prueba', email: `equipo-${run}@example.test`, password: 'prueba-1234', terms: true }))[0], 201);
const created = await call('POST', '/api/my/business', {
  name: `Barbería Equipo ${run}`, category: 'barberia', country: 'VE', city: 'Maracaibo', address: '', whatsapp: '0414-1234567', description: 'Cortes clásicos', capacity: 1,
});
check('crear negocio', created[0], 201);
const slug = created[1].business.slug;
await call('PUT', '/api/my/hours', { days: [2, 3, 4].map((wd) => ({ weekday: wd, open: '09:00', close: '12:00' })) });
const corte = (await call('POST', '/api/my/services', { name: 'Corte', duration: 60, price: 10 }))[1].service;
const barba = (await call('POST', '/api/my/services', { name: 'Barba', duration: 60, price: 5 }))[1].service;
const slots = async (svc, date, staff = '') => (await call('GET', `/api/businesses/${slug}/slots?service=${svc}&date=${date}${staff ? `&staff=${staff}` : ''}`))[1].slots;

// ----- Tasa -----
const rate = (await call('GET', '/api/rates'))[1];
check('tasas BCV disponibles', rate.usd > 0 && rate.eur > 0, true);
let r = await call('PUT', '/api/my/rate', { mode: 'bcv_eur' });
check('tasa euro BCV', [r[0], r[1].business.rateMode, r[1].business.usdRate], [200, 'bcv_eur', rate.eur]);
r = await call('PUT', '/api/my/rate', { mode: 'bcv_usd' });
check('tasa dólar BCV', [r[1].business.rateMode, r[1].business.usdRate], ['bcv_usd', rate.usd]);
r = await call('PUT', '/api/my/rate', { mode: 'manual', rate: 50.5 });
check('tasa propia', [r[1].business.rateMode, r[1].business.usdRate], ['manual', 50.5]);
r = await call('PUT', '/api/my/rate', { mode: 'bcv_usd' });
check('volver al BCV conserva la propia', r[1].business.manualRate, 50.5);
check('panel viejo (solo tasa) vuelve a manual', (await call('PUT', '/api/my/rate', { rate: 60 }))[1].business.rateMode, 'manual');
check('modo inválido', (await call('PUT', '/api/my/rate', { mode: 'paralelo' }))[0], 400);
await call('PUT', '/api/my/rate', { mode: 'bcv_usd' });
check('página pública usa la tasa BCV', (await call('GET', `/api/businesses/${slug}`))[1].business.usdRate, rate.usd);

// ----- Sin equipo: como siempre -----
check('sin equipo: horas libres', await slots(corte.id, tue), ['09:00', '09:15', '09:30', '09:45', '10:00', '10:15', '10:30', '10:45', '11:00']);

// ----- Equipo -----
const ana = (await call('POST', '/api/my/staff', { name: 'Ana', serviceIds: [] }))[1].staff;
const luis = (await call('POST', '/api/my/staff', { name: 'Luis', serviceIds: [barba.id] }))[1].staff;
check('equipo creado', [ana.serviceIds, luis.serviceIds], [null, [barba.id]]);
check('servicio ajeno ignorado', (await call('POST', '/api/my/staff', { name: 'Zoe', serviceIds: [999999] }))[0], 400);
const pub = (await call('GET', `/api/businesses/${slug}`))[1];
check('equipo en la página pública', pub.staff.map((s) => s.name), ['Ana', 'Luis']);

const book = (body) => call('POST', `/api/businesses/${slug}/appointments`, { date: tue, note: '', ...body });
let b1 = await book({ serviceId: barba.id, time: '09:00', name: 'Cliente Uno', phone: phone(1), staffId: luis.id });
check('reserva con Luis', b1[0], 201);
check('Luis ya no tiene las 9', (await slots(barba.id, tue, luis.id)).includes('09:00'), false);
check('pero Ana sí (cualquiera)', (await slots(barba.id, tue)).includes('09:00'), true);
check('corte: Luis no lo hace', (await call('POST', `/api/businesses/${slug}/appointments`, { date: tue, time: '10:00', serviceId: corte.id, name: 'Cliente X', phone: phone(9), staffId: luis.id }))[0], 409);
let b2 = await book({ serviceId: barba.id, time: '09:00', name: 'Cliente Dos', phone: phone(2) });
check('cualquiera → Ana', b2[0], 201);
const a2 = (await call('GET', `/api/appointments/${b2[1].code}`))[1].appointment;
check('asignada a Ana', a2.staffName, 'Ana');
check('las 9 ya llenas', (await slots(barba.id, tue)).includes('09:00'), false);
check('tercera a las 9: ocupado', (await book({ serviceId: barba.id, time: '09:00', name: 'Cliente Tres', phone: phone(3) }))[0], 409);

// ----- Bloqueos -----
check('bloqueo con fechas al revés', (await call('POST', '/api/my/blocks', { dateFrom: wed, dateTo: tue, allDay: true }))[0], 400);
let bk = await call('POST', '/api/my/blocks', { dateFrom: tue, allDay: false, start: '09:00', end: '10:00', reason: 'Diligencia' });
check('bloqueo con aviso de citas', [bk[0], bk[1].conflicts], [201, 2]);
check('bloqueo quita las 9:30', (await slots(barba.id, tue)).includes('09:30'), false);
check('a las 10 sigue libre', (await slots(barba.id, tue)).includes('10:00'), true);
const day = await call('POST', '/api/my/blocks', { dateFrom: wed, allDay: true, reason: 'Feriado' });
check('día bloqueado', (await slots(corte.id, wed)).length, 0);
const days = (await call('GET', `/api/businesses/${slug}/days?service=${corte.id}`))[1].days;
check('día bloqueado sin horas en el calendario', days.find((d) => d.date === wed)?.free, 0);
await call('POST', '/api/my/blocks', { dateFrom: thu, allDay: true, staffId: ana.id, reason: 'Vacaciones de Ana' });
check('Ana de vacaciones: sin corte ese día', (await slots(corte.id, thu)).length, 0);
check('Luis sí hace barba ese día', (await slots(barba.id, thu)).length > 0, true);
const summary = (await call('GET', `/api/my/appointments/summary?from=${tue}&days=3`))[1].days;
check('resumen marca el día bloqueado', summary.map((d) => d.blocked), [false, true, false]);
const list = (await call('GET', `/api/my/blocks`))[1].blocks;
check('lista de bloqueos', list.length, 3);
check('quitar bloqueo', (await call('DELETE', `/api/my/blocks/${day[1].block.id}`))[0], 200);
check('día desbloqueado', (await slots(corte.id, wed)).length > 0, true);

// ----- Agenda del panel -----
const agenda = (await call('GET', `/api/my/appointments?date=${tue}`))[1];
check('agenda con profesional', agenda.appointments.map((a) => a.staffName).sort(), ['Ana', 'Luis']);
check('agenda con bloqueos del día', agenda.blocks.map((x) => x.reason), ['Diligencia']);
const own = await call('POST', '/api/my/appointments', { serviceId: corte.id, date: tue, time: '11:00', name: 'Walk In', phone: '', note: '', staffId: ana.id });
check('cita del panel con Ana', own[0], 201);
const start = (await call('GET', '/api/my/appointments/new'))[1];
check('citas nuevas: primera consulta marca las que ya existen', start.seen.length >= 3 && start.cursor > 0 && start.appointments.length === 0, true);
const fresh = (await call('GET', '/api/my/appointments/new?after=0'))[1];
check('citas nuevas solo de la web', fresh.appointments.map((a) => a.clientName).sort(), ['Cliente Dos', 'Cliente Uno']);

// Cancelar y reabrir respeta el equipo
const ap = agenda.appointments.find((a) => a.staffName === 'Luis');
await call('PATCH', `/api/my/appointments/${ap.id}`, { status: 'cancelada', from: 'confirmada' });
check('no se reabre dentro de un bloqueo', (await call('PATCH', `/api/my/appointments/${ap.id}`, { status: 'confirmada', from: 'cancelada' }))[0], 409);
await call('DELETE', `/api/my/blocks/${bk[1].block.id}`);
check('sin el bloqueo sí se reabre', (await call('PATCH', `/api/my/appointments/${ap.id}`, { status: 'confirmada', from: 'cancelada' }))[0], 200);

// Quitar a alguien: sus citas se mantienen
check('quitar a Luis', (await call('DELETE', `/api/my/staff/${luis.id}`))[0], 200);
check('Luis ya no aparece', (await call('GET', `/api/businesses/${slug}`))[1].staff.map((s) => s.name), ['Ana']);
check('su cita sigue ocupando sitio', (await slots(barba.id, tue)).includes('09:00'), false);

// ----- Avisos -----
check('suscripción inválida', (await call('POST', '/api/my/push', { subscription: { endpoint: 'https://evil.example.com/x', keys: { p256dh: 'abc', auth: 'def' } } }))[0], 400);
check(
  'suscripción válida',
  (await call('POST', '/api/my/push', { subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/prueba-${run}`, keys: { p256dh: 'BAbc_def-1', auth: 'xyz_1' } } }))[0],
  200,
);
const pt = (await call('POST', '/api/my/push/test'))[1];
check('prueba de aviso informa el fallo', [pt.devices, pt.sent, pt.errors.length], [1, 0, 1]);
check('borrar suscripción', (await call('DELETE', '/api/my/push', { endpoint: `https://fcm.googleapis.com/fcm/send/prueba-${run}` }))[0], 200);

// ----- Vista previa del enlace -----
const html = await (await fetch(`${BASE}/negocio?s=${slug}`)).text();
check('vista previa con el nombre', html.includes(`<meta property="og:title" content="Barbería Equipo ${run} · Agenda tu cita">`), true);
check('vista previa con imagen', /og:image" content="[^"]+\/img\/og\.png"/.test(html), true);
check('vista previa con precio', html.includes('Servicios desde $5'), true);
const html2 = await (await fetch(`${BASE}/negocio?s=%3Cscript%3E`)).text();
check('slug raro: página general', html2.includes('<title>Agenda tu cita en Vení</title>') && !html2.includes('<script>'), true);

// ----- Seña por Pago Móvil -----
const pm = { bank: '0134', phone: '0414-1234567', doc: 'V-12345678', holder: 'Pedro Prueba' };
check('seña: porcentaje fuera de rango', (await call('PUT', '/api/my/deposit', { on: true, type: 'pct', amount: 2, ...pm }))[0], 400);
check('seña: banco que no existe', (await call('PUT', '/api/my/deposit', { on: true, type: 'pct', amount: 50, ...pm, bank: '9999' }))[0], 400);
check('seña del 50% activada', (await call('PUT', '/api/my/deposit', { on: true, type: 'pct', amount: 50, ...pm }))[0], 200);
const sb = await book({ date: wed, serviceId: corte.id, time: '09:00', name: 'Cliente Seña', phone: phone(4) });
let sa = (await call('GET', `/api/appointments/${sb[1].code}`))[1].appointment;
check('seña = mitad del precio ($10 → $5)', [sa.deposit.amount, sa.deposit.status], [5, 'pendiente']);
check('cliente ve los datos del Pago Móvil', [sa.deposit.pagoMovil.bank, sa.deposit.pagoMovil.phone, sa.deposit.pagoMovil.doc], ['0134', '04141234567', 'V12345678']);
check('referencia muy corta', (await call('POST', `/api/appointments/${sb[1].code}/deposit`, { ref: '12' }))[0], 400);
check('cliente reporta el pago', (await call('POST', `/api/appointments/${sb[1].code}/deposit`, { ref: '0012345678' }))[1].appointment.deposit.status, 'reportado');
const sid = (await call('GET', `/api/my/appointments?date=${wed}`))[1].appointments.find((a) => a.clientName === 'Cliente Seña');
check('el dueño ve la referencia', [sid.deposit.status, sid.deposit.ref], ['reportado', '0012345678']);
check('el dueño confirma la seña', (await call('POST', `/api/my/appointments/${sid.id}/deposit`, { status: 'pagado' }))[0], 200);
sa = (await call('GET', `/api/appointments/${sb[1].code}`))[1].appointment;
check('pagada: ya no se muestran los datos de pago', [sa.deposit.status, sa.deposit.pagoMovil], ['pagado', null]);
check('pagada: no se puede volver a reportar', (await call('POST', `/api/appointments/${sb[1].code}/deposit`, { ref: '999999' }))[0], 409);
await call('PUT', '/api/my/deposit', { on: true, type: 'fijo', amount: 8, ...pm });
const sb2 = await book({ date: wed, serviceId: barba.id, time: '10:00', name: 'Cliente Seña Fija', phone: phone(5) });
check('seña fija nunca pasa del precio ($8 en un servicio de $5)', (await call('GET', `/api/appointments/${sb2[1].code}`))[1].appointment.deposit.amount, 5);
await call('PUT', '/api/my/deposit', { on: false, ...pm });
const sb3 = await book({ date: wed, serviceId: barba.id, time: '11:00', name: 'Cliente Sin Seña', phone: phone(6) });
check('sin seña activada la cita no pide seña', (await call('GET', `/api/appointments/${sb3[1].code}`))[1].appointment.deposit, null);

// ----- Reseñas: estrellas, promedio, ocultar y fotos -----
// El panel deja anotar una cita que empezó hace poco: con un servicio de 5 minutos ya terminó y se puede reseñar.
const caracas = Object.fromEntries(
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]),
);
const today = `${caracas.year}-${caracas.month}-${caracas.day}`;
const nowMin = Number(caracas.hour) * 60 + Number(caracas.minute);
if (nowMin < 40) {
  console.log('… reseñas: se saltan cerca de la medianoche en Caracas (no hay hora ya terminada hoy)');
} else {
  const todayWd = new Date(`${today}T12:00:00Z`).getUTCDay();
  const hours = [2, 3, 4].filter((wd) => wd !== todayWd).map((wd) => ({ weekday: wd, open: '09:00', close: '12:00' }));
  await call('PUT', '/api/my/hours', { days: [...hours, { weekday: todayWd, open: '00:00', close: '23:59' }] });
  const cejas = (await call('POST', '/api/my/services', { name: 'Cejas rápidas', duration: 5, price: 3 }))[1].service;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const past = (await call('GET', `/api/my/slots?service=${cejas.id}&date=${today}`))[1].slots.find((t) => toMin(t) + 5 <= nowMin);
  const done = await call('POST', '/api/my/appointments', { serviceId: cejas.id, date: today, time: past, name: 'Rosa Reseña', phone: '', note: '' });
  check('cita ya terminada anotada desde el panel', done[0], 201);
  const rcode = done[1].code;
  check('reseña con 6 estrellas no vale', (await call('POST', `/api/appointments/${rcode}/review`, { stars: 6, comment: '' }))[0], 400);
  check('reseña de 4 estrellas', (await call('POST', `/api/appointments/${rcode}/review`, { stars: 4, comment: 'Muy bien, rápido' }))[0], 201);
  check('solo una reseña por cita', (await call('POST', `/api/appointments/${rcode}/review`, { stars: 1, comment: '' }))[0], 409);
  check('una cita futura no se puede reseñar', (await call('POST', `/api/appointments/${sb3[1].code}/review`, { stars: 5, comment: '' }))[0], 409);
  let page = (await call('GET', `/api/businesses/${slug}`))[1];
  check('promedio en la página pública', page.business.rating, { avg: 4, count: 1 });
  check('nombre corto en público', page.reviews[0].name, 'Rosa R.');
  const rid = (await call('GET', '/api/my/reviews'))[1].reviews[0].id;
  check('el dueño responde', (await call('PUT', `/api/my/reviews/${rid}/reply`, { reply: '¡Gracias, Rosa!' }))[0], 200);
  check('el dueño oculta el comentario', (await call('POST', `/api/my/reviews/${rid}/hide`, { hidden: true, reason: 'Prueba' }))[0], 200);
  page = (await call('GET', `/api/businesses/${slug}`))[1];
  check('oculta: sin texto pero las estrellas siguen contando', [page.reviews[0].comment, page.reviews[0].reply, page.business.rating], ['', '¡Gracias, Rosa!', { avg: 4, count: 1 }]);
  if ((await call('GET', '/api/config'))[1].photos) {
    // PNG de 1×1 píxel.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const photo = await fetch(`${BASE}/api/appointments/${rcode}/review/photo?w=1&h=1`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png });
    check('foto en la reseña', [photo.status, (await photo.json()).appointment.review.photos.length], [201, 1]);
    const fake = await fetch(`${BASE}/api/appointments/${rcode}/review/photo?w=1&h=1`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: Buffer.from('no soy una imagen') });
    check('archivo que no es imagen rechazado', fake.status, 400);
  }
}

// ----- Perfil del cliente y notas -----
{
  const cel = phone(77);
  for (const [date, svc] of [[tue, corte.id], [wed, barba.id]]) {
    const time = (await slots(svc, date)).at(-1);
    const r = await call('POST', '/api/my/appointments', { serviceId: svc, date, time, name: 'Luis Perfil', phone: cel, note: '', staffId: null });
    check(`cita para el perfil (${date})`, r[0], 201);
  }
  const { clients } = (await call('GET', '/api/my/clients'))[1];
  const luis = clients.find((c) => c.name === 'Luis Perfil');
  check('el cliente aparece una vez con sus 2 citas', luis?.total, 2);
  let p = await call('GET', `/api/my/clients/profile?key=${encodeURIComponent(luis.key)}`);
  check('perfil: historial con servicios y precios', [p[0], p[1].appointments.map((a) => [a.date, a.service, a.price])], [200, [[wed, 'Barba', 5], [tue, 'Corte', 10]]]);
  check('perfil: sin nota al principio', p[1].note, '');
  check('guardar nota', (await call('PUT', '/api/my/clients/note', { key: luis.key, note: 'Degradado bajo, máquina 1' }))[0], 200);
  p = await call('GET', `/api/my/clients/profile?key=${encodeURIComponent(luis.key)}`);
  check('la nota queda guardada', p[1].note, 'Degradado bajo, máquina 1');
  check('cambiar la nota', (await call('PUT', '/api/my/clients/note', { key: luis.key, note: 'Ahora con barba' }))[0], 200);
  check('nota cambiada', (await call('GET', `/api/my/clients/profile?key=${encodeURIComponent(luis.key)}`))[1].note, 'Ahora con barba');
  check('nota de un cliente que no existe', (await call('PUT', '/api/my/clients/note', { key: '580000000000', note: 'x' }))[0], 404);
  check('perfil de un cliente que no existe', (await call('GET', '/api/my/clients/profile?key=nadie'))[0], 404);
  check('nota demasiado larga', (await call('PUT', '/api/my/clients/note', { key: luis.key, note: 'x'.repeat(1001) }))[0], 400);
  // Otro negocio no puede leer ni escribir clientes ajenos.
  const mine = cookie;
  cookie = '';
  await call('POST', '/api/auth/register', { name: 'Otra Dueña', email: `otro-${run}@example.test`, password: 'prueba-1234', terms: true });
  await call('POST', '/api/my/business', { name: `Otra ${run}`, category: 'barberia', country: 'VE', city: 'Maracaibo', address: '', whatsapp: '0414-7654321', description: '', capacity: 1 });
  check('otro negocio no ve el perfil', (await call('GET', `/api/my/clients/profile?key=${encodeURIComponent(luis.key)}`))[0], 404);
  check('otro negocio no escribe la nota', (await call('PUT', '/api/my/clients/note', { key: luis.key, note: 'hack' }))[0], 404);
  cookie = mine;
}

console.log(failures ? `\n${failures} fallo(s)` : '\nTodo correcto');
process.exit(failures ? 1 : 0);
