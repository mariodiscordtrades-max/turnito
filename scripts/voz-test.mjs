// Pruebas del intérprete de citas por voz (public/js/voz.js). Uso: node scripts/voz-test.mjs
import { parseVoice, yesNo, answerName, pickChoice, spokenTime } from '../public/js/voz.js';

const services = [
  { id: 1, name: 'Corte de caballero' },
  { id: 2, name: 'Corte + barba' },
  { id: 3, name: 'Perfilado de barba' },
  { id: 4, name: 'Manicure semipermanente' },
  { id: 5, name: 'Pedicure spa' },
  { id: 6, name: 'Cejas con hilo' },
  { id: 7, name: 'Masaje relajante (60 min)' },
  { id: 8, name: 'Tinte y secado' },
];
const today = '2026-11-29'; // domingo

const cases = [
  ['Carlos quiere un corte con barba mañana a las cuatro y media de la tarde', { name: 'Carlos', serviceId: 2, date: '2026-11-30', times: ['16:30'] }],
  ['Anota a María Pérez para manicure el viernes a las 10 de la mañana', { name: 'María Pérez', serviceId: 4, date: '2026-12-04', times: ['10:00'] }],
  ['cita para José el martes a las 3 para corte', { name: 'José', serviceId: 1, date: '2026-12-01', times: ['03:00', '15:00'] }],
  ['La señora Carmen viene hoy a las 5:30 pm para un tinte', { name: 'Carmen', serviceId: 8, date: '2026-11-29', times: ['17:30'] }],
  ['Agenda a Luis Rodríguez pasado mañana a las 9 y cuarto corte de caballero', { name: 'Luis Rodríguez', serviceId: 1, date: '2026-12-01', times: ['09:15', '21:15'] }],
  ['Andreína quiere cejas el 15 de diciembre a las 11', { name: 'Andreína', serviceId: 6, date: '2026-12-15', times: ['11:00', '23:00'] }],
  ['Pedro necesita perfilado de barba el sábado a las 2 de la tarde', { name: 'Pedro', serviceId: 3, date: '2026-12-05', times: ['14:00'] }],
  ['a nombre de Valentina masaje relajante el jueves a las 16:00', { name: 'Valentina', serviceId: 7, date: '2026-12-03', times: ['16:00'] }],
  ['Ponme a Gabriel mañana al mediodía para corte', { name: 'Gabriel', serviceId: 1, date: '2026-11-30', times: ['12:00'] }],
  ['Rosa quiere pedicure el lunes a las 5 menos cuarto de la tarde', { name: 'Rosa', serviceId: 5, date: '2026-11-30', times: ['16:45'] }],
  ['Daniel corte mañana a la una de la tarde su número es 0414 123 4567', { serviceId: 1, date: '2026-11-30', times: ['13:00'], phone: '04141234567' }],
  ['Ana Gómez quiere manicure el 3 a las 10', { name: 'Ana Gómez', serviceId: 4, date: '2026-12-03', times: ['10:00', '22:00'] }],
  ['turno para Miguel el próximo miércoles a las 8 de la noche corte y barba', { name: 'Miguel', serviceId: 2, date: '2026-12-02', times: ['20:00'] }],
  ['Sofía viene mañana a las 4 p. m. para cejas', { name: 'Sofía', serviceId: 6, date: '2026-11-30', times: ['16:00'] }],
  ['Agrega a Jesús el domingo a las once para corte', { name: 'Jesús', serviceId: 1, date: '2026-12-06', times: ['11:00', '23:00'] }],
  ['Kevin quiere corte y barba el 2/12 a las 3 y 15 de la tarde', { name: 'Kevin', serviceId: 2, date: '2026-12-02', times: ['15:15'] }],
  ['Elena quiere una cita mañana a las nueve de la mañana', { name: 'Elena', date: '2026-11-30', times: ['09:00'], serviceId: null }],
  ['la clienta Yuleisy quiere manicure semipermanente el viernes que viene a las 3', { name: 'Yuleisy', serviceId: 4, date: '2026-12-04', times: ['03:00', '15:00'] }],
  // Casos difíciles encontrados en la revisión
  ['Un corte mañana para las cuatro de la tarde', { name: '', serviceId: 1, date: '2026-11-30', times: ['16:00'] }],
  ['Jesús de la Cruz quiere un corte', { name: 'Jesús de la Cruz' }],
  ['Agéndame a José mañana a las 3', { name: 'José', times: ['03:00', '15:00'] }],
  ['Marta viene a la una menos cuarto de la tarde', { times: ['12:45'] }],
  ['Rafael viene a las doce de la noche', { times: ['00:00'] }],
  ['Laura viene el viernes por la mañana a las cuatro', { date: '2026-12-04', times: ['04:00'] }],
  ['Óscar mañana a las cuatro 0412 123 4567', { times: ['04:00', '16:00'], phone: '04121234567' }],
  ['Luisa el 15/13 a las 3', { date: null }],
  // Como se habla en Venezuela
  ['pa mañana a las 4 corte pa José', { name: 'José', date: '2026-11-30', times: ['04:00', '16:00'] }],
  ["Apúntame a Rosa pa'l viernes a las 3 de la tarde tinte", { name: 'Rosa', serviceId: 8, times: ['15:00'] }],
  ['Apúntame a Rosa pal viernes a las 3 de la tarde tinte', { name: 'Rosa', serviceId: 8, date: '2026-12-04', times: ['15:00'] }],
  ['José esta tarde a las 5 corte', { name: 'José', date: '2026-11-29', times: ['17:00'] }],
  ['Carlos esta noche a las 8 corte y barba', { serviceId: 2, date: '2026-11-29', times: ['20:00'] }],
  ['Ender corte mañana en la tardecita a las 4', { name: 'Ender', date: '2026-11-30', times: ['16:00'] }],
  ['a eso de las 3 de la tarde viene Luis para corte', { name: 'Luis', times: ['15:00'] }],
  ['anótame a Daniela para el próximo sábado a las 11 de la mañana manicure', { name: 'Daniela', serviceId: 4, date: '2026-12-05', times: ['11:00'] }],
  ['mañana en la mañana a las 9 Jhonny corte', { name: 'Jhonny', date: '2026-11-30', times: ['09:00'] }],
  ['María corte mañana a las cuatro su número es cero cuatro catorce uno dos tres cuatro cinco seis siete', { name: 'María', phone: '04141234567' }],
  ['María corte mañana su número es cero cuatro catorce ciento veintitrés cuarenta y cinco sesenta y siete', { phone: '04141234567' }],
  ['Pedro corte el 15 a las 4 30', { phone: '', times: ['04:30', '16:30'] }],
];

let fails = 0;
for (const [text, want] of cases) {
  const got = parseVoice(text, { services, today });
  const bad = Object.entries(want).filter(([k, v]) => JSON.stringify(got[k]) !== JSON.stringify(v));
  if (bad.length) {
    fails++;
    console.log(`✘ "${text}"`);
    for (const [k, v] of bad) console.log(`    ${k}: esperado ${JSON.stringify(v)}, obtenido ${JSON.stringify(got[k])}`);
  } else console.log(`✔ ${text}`);
}
for (const [t, want] of [['sí', 'yes'], ['Sí, guárdala', 'yes'], ['dale', 'yes'], ['no, cancela', 'no'], ['mmm', null], ['listo', 'yes'], ['sí, espera', null], ['no sé', null], ['mejor no', 'no'], ['sí, a las cinco', null], ['sí, por favor', 'yes']]) {
  if (yesNo(t) !== want) { fails++; console.log(`✘ yesNo("${t}") → ${yesNo(t)}`); }
}
// Horas relativas (son las 15:47)
for (const [text, want] of [
  ['Carlos quiere corte de caballero en una hora', { name: 'Carlos', date: today, times: ['17:00'] }],
  ['José perfilado de barba ahorita', { name: 'José', serviceId: 3, date: today, times: ['16:00'] }],
  ['Ana cejas en media hora', { name: 'Ana', date: today, times: ['16:30'] }],
  ['Luis Gómez corte dentro de 20 minutos', { name: 'Luis Gómez', times: ['16:15'] }],
  ['Pedro corte en hora y media', { times: ['17:30'] }],
  ['Rosa tinte mañana a las 5', { name: 'Rosa', date: '2026-11-30', times: ['05:00', '17:00'] }],
]) {
  const got = parseVoice(text, { services, today, nowMin: 15 * 60 + 47 });
  const bad = Object.entries(want).filter(([k, v]) => JSON.stringify(got[k]) !== JSON.stringify(v));
  if (bad.length) { fails++; console.log(`✘ "${text}"`, bad.map(([k]) => `${k}: ${JSON.stringify(got[k])}`).join(', ')); }
  else console.log(`✔ ${text}`);
}
// Respuestas cortas a las preguntas del asistente
const choices = ['15:30', '16:30', '17:00'];
const pick = (t) => pickChoice(t, choices);
for (const [fn, input, want] of [
  [answerName, 'Carlos Pérez', 'Carlos Pérez'], [answerName, 'se llama María José', 'María José'], [answerName, 'el señor Rodríguez', 'Rodríguez'],
  [pick, 'la primera', '15:30'], [pick, 'la última', '17:00'], [pick, 'a las cinco', '17:00'], [pick, 'cuatro y media', '16:30'], [pick, 'mmm', null],
  [(t) => pickChoice(t, ['04:00', '16:00']), 'de la tarde', '16:00'],
  [spokenTime, '16:30', 'las 4 y media de la tarde'], [spokenTime, '13:15', 'la 1 y cuarto de la tarde'], [spokenTime, '12:00', 'las 12 del mediodía'],
  [(t) => yesNo(t, { another: true }), 'otra', 'yes'], [yesNo, 'otra', null], [(t) => yesNo(t, { another: true }), 'sí, otra', 'yes'],
  [(t) => parseVoice(t, { services, today, nowMin: 23 * 60 }).times.includes(null), 'Ana corte en hora y media', false],
]) {
  const got = fn(input);
  if (got !== want) { fails++; console.log(`✘ "${input}" → ${JSON.stringify(got)}, esperado ${JSON.stringify(want)}`); }
}
console.log(fails ? `\n${fails} prueba(s) fallaron` : '\nTodo bien');
process.exit(fails ? 1 : 0);
