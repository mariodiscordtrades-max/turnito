// Planes de Vení: qué incluye cada uno y en qué punto está la suscripción de un negocio.
// Columnas en businesses: plan ('basico' | 'pro' | 'elite'), plan_until (ms; NULL = sin vencimiento)
// y plan_trial (1 mientras dura la prueba gratis).

export const DAY = 864e5;
export const TRIAL_DAYS = 60;
export const GRACE_DAYS = 3;

export const PLANS = {
  basico: { key: 'basico', name: 'Básico', month: 10, year: 100, staff: 1, photos: 6, videos: 0, pro: false, elite: false },
  pro: { key: 'pro', name: 'Pro', month: 20, year: 200, staff: 5, photos: 30, videos: 5, pro: true, elite: false },
  elite: { key: 'elite', name: 'Élite', month: 35, year: 350, staff: 50, photos: 60, videos: 15, pro: true, elite: true },
};
export const PERIODS = { mes: 30, año: 365 };

/** Estado de la suscripción: plan elegido, días que quedan y si está en gracia o vencida. */
export function planState(b, now = Date.now()) {
  const plan = PLANS[b.plan] ?? PLANS.pro;
  const until = b.plan_until == null ? null : Number(b.plan_until);
  if (until == null) return { plan, trial: false, forever: true, until: null, daysLeft: null, grace: false, expired: false };
  const expired = now >= until + GRACE_DAYS * DAY;
  return {
    plan,
    trial: !!b.plan_trial,
    forever: false,
    until,
    daysLeft: Math.max(0, Math.ceil((until - now) / DAY)),
    grace: now >= until && !expired,
    expired,
  };
}

/** Lo que el negocio puede usar hoy. Vencido: lo del Básico y sin reservas desde su página. */
export function limitsOf(b, now = Date.now()) {
  const s = planState(b, now);
  return s.expired ? { ...PLANS.basico, bookings: false, expired: true } : { ...s.plan, bookings: true, expired: false };
}

/** Nueva fecha de vencimiento al pagar: se suma desde hoy o desde el vencimiento (también el de la prueba), lo que sea más tarde. */
export function extendUntil(b, period, now = Date.now()) {
  const from = b.plan_until == null ? now : Math.max(now, Number(b.plan_until));
  return from + PERIODS[period] * DAY;
}
