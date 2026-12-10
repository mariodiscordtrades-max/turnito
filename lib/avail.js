// Disponibilidad de horarios: cálculo puro (sin base de datos), para poder probarlo aparte.
//
// Dos modos:
//  - Sin profesionales: el negocio atiende hasta `capacity` clientes a la vez (como siempre).
//  - Con profesionales: cada cita es de una persona; un hueco está libre si alguno de los
//    profesionales que hacen ese servicio está libre (o el elegido por el cliente).
// Los bloqueos (vacaciones, almuerzo, feriados…) pueden ser de todo el negocio o de un profesional.

import { peakLoad, toMin, fromMin } from './time.js';

const overlaps = (a, start, end) => a.start_min < end && a.end_min > start;

/**
 * Datos de un día ya cargados:
 * {
 *   capacity,                       // clientes a la vez (solo sin profesionales)
 *   hours: { open, close } | null,  // horario del día ("HH:MM")
 *   appts: [{ id, start_min, end_min, staff_id }],   // citas que ocupan (no canceladas)
 *   blocks: [{ staff_id, start_min, end_min }],      // bloqueos de ese día (día completo = 0..1440)
 *   staff: [{ id, services: Set<number> | null }],   // profesionales activos (null = hace todos)
 * }
 */
export function dayClosed(day) {
  if (!day.hours) return true;
  // Cerrado si un bloqueo de todo el negocio cubre el horario completo.
  const open = toMin(day.hours.open);
  const close = toMin(day.hours.close);
  return day.blocks.some((b) => b.staff_id == null && b.start_min <= open && b.end_min >= close);
}

/** ¿Este profesional está libre en [start, end)? */
function staffFree(day, staffId, start, end, excludeId) {
  if (day.appts.some((a) => a.staff_id === staffId && a.id !== excludeId && overlaps(a, start, end))) return false;
  return !day.blocks.some((b) => (b.staff_id == null || b.staff_id === staffId) && overlaps(b, start, end));
}

/**
 * Profesionales que pueden tomar una cita en [start, end).
 * - Devuelve null si el negocio no usa profesionales y el hueco está libre por capacidad.
 * - Devuelve [] si no hay sitio.
 * - Con profesionales, devuelve los ids libres (ya filtrados por servicio y por el elegido).
 */
export function whoCanTake(day, start, end, { serviceId, staffId = null, excludeId = 0 } = {}) {
  if (day.blocks.some((b) => b.staff_id == null && overlaps(b, start, end))) return [];
  const appts = day.appts.filter((a) => a.id !== excludeId);

  if (!day.staff.length) {
    return peakLoad(appts, start, end) < day.capacity ? null : [];
  }

  const active = new Set(day.staff.map((s) => s.id));
  // Citas sin profesional (de antes de tener equipo, o de alguien que ya no está): ocupan a "alguien".
  const unassigned = peakLoad(appts.filter((a) => !active.has(a.staff_id)), start, end);
  const freeAll = day.staff.filter((s) => staffFree(day, s.id, start, end, excludeId));
  if (freeAll.length <= unassigned) return [];
  return freeAll
    .filter((s) => (staffId ? s.id === staffId : true))
    .filter((s) => !s.services || serviceId == null || s.services.has(serviceId))
    .map((s) => s.id);
}

/**
 * Horas de inicio libres de un día para un servicio.
 * earliest: minuto mínimo (ya con la antelación); step: cada cuántos minutos.
 */
export function freeTimes(day, { duration, serviceId, staffId = null, earliest = -Infinity, step = 15 }) {
  if (!day.hours) return [];
  const open = toMin(day.hours.open);
  const close = toMin(day.hours.close);
  const out = [];
  for (let t = open; t + duration <= close; t += step) {
    if (t < earliest) continue;
    const who = whoCanTake(day, t, t + duration, { serviceId, staffId });
    if (who === null || who.length) out.push(fromMin(t));
  }
  return out;
}

/** Elige profesional entre varios libres: el que tiene menos citas ese día (reparte el trabajo). */
export function pickStaff(day, candidates) {
  const load = (id) => day.appts.filter((a) => a.staff_id === id).length;
  return [...candidates].sort((a, b) => load(a) - load(b) || a - b)[0];
}

/** "1,2,3" → Set(1,2,3); "" → null (hace todos los servicios). */
export const parseServiceIds = (s) => {
  const ids = String(s ?? '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? new Set(ids) : null;
};

/** Bloqueos que tocan una fecha, convertidos a minutos de ese día. */
export function blocksOn(blocks, date) {
  return blocks
    .filter((b) => b.date_from <= date && b.date_to >= date)
    .map((b) => ({
      staff_id: b.staff_id ?? null,
      start_min: b.start_min ?? 0,
      end_min: b.end_min ?? 1440,
    }));
}
