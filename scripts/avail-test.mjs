// Pruebas del cálculo de horarios libres (lib/avail.js): node scripts/avail-test.mjs
import assert from 'node:assert/strict';
import { freeTimes, whoCanTake, pickStaff, dayClosed, blocksOn, parseServiceIds } from '../lib/avail.js';

const H = { open: '09:00', close: '12:00' };
const base = (over = {}) => ({ capacity: 1, hours: H, appts: [], blocks: [], staff: [], ...over });
const opts = { duration: 60, serviceId: 1, step: 60 };
let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log('✓', name);
};

t('sin equipo: capacidad 1', () => {
  const day = base({ appts: [{ id: 1, start_min: 600, end_min: 660, staff_id: null }] });
  assert.deepEqual(freeTimes(day, opts), ['09:00', '11:00']);
});
t('sin equipo: capacidad 2', () => {
  const day = base({ capacity: 2, appts: [{ id: 1, start_min: 600, end_min: 660, staff_id: null }] });
  assert.deepEqual(freeTimes(day, opts), ['09:00', '10:00', '11:00']);
});
t('bloqueo de horas del negocio', () => {
  const day = base({ blocks: [{ staff_id: null, start_min: 600, end_min: 660 }] });
  assert.deepEqual(freeTimes(day, opts), ['09:00', '11:00']);
});
t('bloqueo de día completo cierra el día', () => {
  const day = base({ blocks: [{ staff_id: null, start_min: 0, end_min: 1440 }] });
  assert.deepEqual(freeTimes(day, opts), []);
  assert.equal(dayClosed(day), true);
  assert.equal(dayClosed(base()), false);
});
const team = [
  { id: 10, services: null },
  { id: 20, services: new Set([2]) },
];
t('con equipo: cada uno atiende a uno', () => {
  const day = base({ staff: team, appts: [{ id: 1, start_min: 540, end_min: 600, staff_id: 10 }] });
  assert.deepEqual(freeTimes(day, opts), ['10:00', '11:00']); // el 20 no hace el servicio 1
  assert.deepEqual(freeTimes(day, { ...opts, serviceId: 2 }), ['09:00', '10:00', '11:00']);
});
t('con equipo: profesional elegido', () => {
  const day = base({ staff: team, appts: [{ id: 1, start_min: 540, end_min: 600, staff_id: 20 }] });
  assert.deepEqual(freeTimes(day, { ...opts, serviceId: 2, staffId: 20 }), ['10:00', '11:00']);
  assert.deepEqual(freeTimes(day, { ...opts, serviceId: 2 }), ['09:00', '10:00', '11:00']);
});
t('bloqueo de un profesional', () => {
  const day = base({ staff: team, blocks: [{ staff_id: 10, start_min: 0, end_min: 1440 }] });
  assert.deepEqual(freeTimes(day, opts), []);
  assert.deepEqual(freeTimes(day, { ...opts, serviceId: 2 }), ['09:00', '10:00', '11:00']);
});
t('citas sin profesional ocupan a alguien', () => {
  const day = base({ staff: team, appts: [{ id: 1, start_min: 540, end_min: 600, staff_id: null }] });
  assert.deepEqual(freeTimes(day, { ...opts, serviceId: 2 }), ['09:00', '10:00', '11:00']);
  assert.deepEqual(whoCanTake(day, 540, 600, { serviceId: 2 }).length, 2); // 2 libres, 1 cita sin asignar → queda sitio
  const busy = base({ staff: team, appts: [{ id: 1, start_min: 540, end_min: 600, staff_id: null }, { id: 2, start_min: 540, end_min: 600, staff_id: 99 }] });
  assert.deepEqual(whoCanTake(busy, 540, 600, { serviceId: 2 }), []);
});
t('excluir la propia cita al reabrir', () => {
  const day = base({ appts: [{ id: 5, start_min: 540, end_min: 600, staff_id: null }] });
  assert.deepEqual(whoCanTake(day, 540, 600, { excludeId: 5 }), null);
  assert.deepEqual(whoCanTake(day, 540, 600, {}), []);
});
t('reparte el trabajo', () => {
  const day = base({ staff: team, appts: [{ id: 1, start_min: 540, end_min: 600, staff_id: 10 }] });
  assert.equal(pickStaff(day, [10, 20]), 20);
});
t('antelación', () => {
  assert.deepEqual(freeTimes(base(), { ...opts, earliest: 601 }), ['11:00']);
});
t('bloqueos por fecha', () => {
  const rows = [{ staff_id: null, date_from: '2026-12-20', date_to: '2026-12-22', start_min: 720, end_min: 780 }, { staff_id: 3, date_from: '2026-12-21', date_to: '2026-12-21', start_min: null, end_min: null }];
  assert.deepEqual(blocksOn(rows, '2026-12-19'), []);
  assert.deepEqual(blocksOn(rows, '2026-12-21'), [{ staff_id: null, start_min: 720, end_min: 780 }, { staff_id: 3, start_min: 0, end_min: 1440 }]);
});
t('servicios del profesional', () => {
  assert.equal(parseServiceIds(''), null);
  assert.deepEqual([...parseServiceIds('3,1')], [3, 1]);
});
t('cita sin profesional no se queda sin quien la atienda', () => {
  const both = [{ id: 10, services: null }, { id: 20, services: null }];
  const day = base({
    staff: both,
    appts: [
      { id: 1, start_min: 600, end_min: 660, staff_id: null }, // 10:00–11:00 sin asignar
      { id: 2, start_min: 555, end_min: 615, staff_id: 10 }, // Ana hasta las 10:15
    ],
  });
  // A las 10:30 solo puede tomarla Ana: Bea tiene que cubrir la cita sin asignar.
  assert.deepEqual(whoCanTake(day, 630, 690, { serviceId: 1 }), [10]);
  assert.deepEqual(whoCanTake(day, 630, 690, { serviceId: 1, staffId: 20 }), []);
  // Sin la cita de Ana, ambos pueden (el otro cubre la sin asignar).
  const free = base({ staff: both, appts: [{ id: 1, start_min: 600, end_min: 660, staff_id: null }] });
  assert.deepEqual(whoCanTake(free, 630, 690, { serviceId: 1 }), [10, 20]);
  assert.deepEqual(whoCanTake(free, 660, 720, { serviceId: 1 }), [10, 20]);
});
console.log(`\nTodo bien (${n} pruebas)`);
