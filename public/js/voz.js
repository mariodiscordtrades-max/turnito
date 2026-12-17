/**
 * Intérprete de citas dictadas por voz (gratis, sin inteligencia artificial).
 *
 * Recibe el texto que reconoce el navegador, por ejemplo:
 *   "Carlos quiere un corte con barba mañana a las cuatro y media de la tarde"
 * y devuelve lo que entendió:
 *   { name: 'Carlos', serviceId: 7, date: '2026-12-01', times: ['16:30'], phone: '' }
 *
 * No toca la página: solo texto de entrada y datos de salida, para poder probarlo aparte
 * (scripts/voz-test.mjs). Lo que no entiende lo deja vacío y el panel lo pide.
 */

// ---------- Texto ----------

/** Minúsculas, sin tildes (salvo la ñ) y sin puntuación que estorbe. */
export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/ñ/g, '\u0000')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\u0000/g, 'ñ')
    .replace(/\b([ap])\s*\.\s*m\s*\.?/g, '$1m') // "p. m." → "pm"
    .replace(/[¿?¡!,;"“”]/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNITS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintiuna: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28,
  veintinueve: 29,
};
const TENS = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
// Para los celulares dictados en grupos: "cero cuatro catorce, ciento veintitrés, cuarenta y cinco…".
const HUNDREDS = {
  cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500,
  seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
};

/**
 * Cambia números escritos con letras por cifras: "cuatro y cuarenta y cinco" → "4 y 45".
 * "un"/"una" se dejan como palabra (casi siempre son artículos: "una cita", "un corte").
 */
export function wordsToDigits(text) {
  const words = text.split(' ');
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w in HUNDREDS) {
      // "ciento veintitrés" → 123, "cuatrocientos doce" → 412, "ciento cuarenta y cinco" → 145
      let n = HUNDREDS[w];
      const next = words[i + 1];
      if (next in TENS) {
        n += TENS[next];
        i++;
        if (words[i + 1] === 'y' && UNITS[words[i + 2]] > 0 && UNITS[words[i + 2]] < 10) {
          n += UNITS[words[i + 2]];
          i += 2;
        }
      } else if (next in UNITS && UNITS[next] > 0) {
        n += UNITS[next];
        i++;
      }
      out.push(String(n));
    } else if (w in TENS) {
      let n = TENS[w];
      // "treinta y cinco" → 35
      if (words[i + 1] === 'y' && words[i + 2] in UNITS && UNITS[words[i + 2]] < 10 && UNITS[words[i + 2]] > 0) {
        n += UNITS[words[i + 2]];
        i += 2;
      }
      out.push(String(n));
    } else if (w in UNITS && !['un', 'una', 'uno'].includes(w)) {
      out.push(String(UNITS[w]));
    } else {
      out.push(w);
    }
  }
  return out.join(' ');
}

// ---------- Fechas ----------

function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

const DAY_NAMES = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
const MONTHS = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

/** Fecha de un día del mes; si ese día ya pasó, se entiende el mes (o el año) siguiente. */
function dayOfMonth(today, day, month) {
  if (!(day >= 1 && day <= 31) || (month !== undefined && !(month >= 1 && month <= 12))) return null;
  let [y, m] = today.split('-').map(Number);
  const d0 = Number(today.slice(8));
  if (month !== undefined) {
    if (month < m || (month === m && day < d0)) y += 1;
    m = month;
  } else if (day < d0) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  // Descarta fechas imposibles como 31 de noviembre.
  return addDays(iso, 0) === iso ? iso : null;
}

// "por la mañana", "en la tarde"…: momento del día, no la fecha de mañana.
const DAYPART = /\b(?:(?:por|en|de) la|esta) (mañana|tarde|noche)\b/;

/** Busca la fecha en el texto (ya sin la hora, para no confundir "de la mañana" con "mañana"). */
export function findDate(text, today) {
  const t = text.replace(new RegExp(DAYPART.source, 'g'), ' ');
  if (/\bpasado mañana\b/.test(t)) return addDays(today, 2);

  // "el 15 de diciembre", "15/12"
  let m = t.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\b/);
  if (m) return dayOfMonth(today, Number(m[1]), Number(m[2]));
  m = t.match(new RegExp(String.raw`\b(?:el\s+)?(\d{1,2}|primero)\s+de\s+(${Object.keys(MONTHS).join('|')})\b`));
  if (m) return dayOfMonth(today, m[1] === 'primero' ? 1 : Number(m[1]), MONTHS[m[2]]);

  // "el viernes", "este viernes", "el próximo viernes", "el lunes de la semana que viene"
  m = t.match(new RegExp(String.raw`\b(este|esta|el|la|proximo|para el)?\s*(${Object.keys(DAY_NAMES).join('|')})\b((?:\s+de)?\s+(?:la otra semana|la semana que viene|la proxima semana))?`));
  if (m) {
    const target = DAY_NAMES[m[2]];
    if (m[3]) {
      // Ese día dentro de la semana siguiente (de lunes a domingo).
      const nextMonday = addDays(today, 7 - ((weekday(today) + 6) % 7));
      return addDays(nextMonday, (target + 6) % 7);
    }
    let diff = (target - weekday(today) + 7) % 7;
    if (diff === 0) diff = m[1] === 'este' ? 0 : 7; // "el lunes" dicho un lunes = el de la semana que viene
    return addDays(today, diff);
  }

  if (/\bmañana\b/.test(t)) return addDays(today, 1);
  if (/\bhoy\b/.test(t) || /\besta (mañana|tarde|noche)\b/.test(text)) return today;

  // "el día 15" o "para el 15"
  m = t.match(/\b(?:el dia|el|para el)\s+(\d{1,2})\b(?!\s*(?::|y\s+\d|de la|am|pm|hora|minuto))/);
  if (m) return dayOfMonth(today, Number(m[1]));
  return null;
}

// ---------- Hora ----------

const PERIOD = '(de la mañana|de la madrugada|de la tarde|de la noche|del mediodia|del dia|am|pm|a m|p m)';

/**
 * Busca la hora. Devuelve { times, rest }:
 *  - times: horas posibles "HH:MM" (dos si no dijo mañana/tarde: "a las 4" → 04:00 y 16:00);
 *  - rest: el texto sin la hora, para buscar ahí la fecha y el nombre.
 */
export function findTime(t) {
  if (/\b(al |a )?mediodia\b/.test(t) && !/\bdel mediodia\b/.test(t)) {
    return { times: ['12:00'], rest: t.replace(/\b(al |a )?mediodia\b/, ' ') };
  }
  const re = new RegExp(
    String.raw`\b(?:a las|a la|para las|para la|las|la|tipo|como a las|a eso de las)\s+(\d{1,2}|una)(?!\d)` +
      String.raw`(?:\s*(?::|h)\s*(\d{2})(?!\d)|\s+y\s+(media|cuarto|\d{1,2})(?!\d)|\s+(\d{2})(?!\d))?` +
      String.raw`(?:\s+menos\s+(cuarto|\d{1,2})(?!\d))?` +
      String.raw`(?:\s+(?:en punto|y pico))?` +
      String.raw`(?:\s*${PERIOD})?`,
  );
  let m = t.match(re);
  // También "16:30" o "4:30 pm" sin "a las" delante.
  if (!m) m = t.match(new RegExp(String.raw`\b(\d{1,2})\s*:\s*(\d{2})(?!\d)()()()(?:\s*${PERIOD})?`));
  if (!m) return { times: [], rest: t };

  const rest = t.replace(m[0], ' ');
  let h = m[1] === 'una' ? 1 : Number(m[1]);
  let min = 0;
  if (m[2]) min = Number(m[2]);
  else if (m[3]) min = m[3] === 'media' ? 30 : m[3] === 'cuarto' ? 15 : Number(m[3]);
  else if (m[4]) min = Number(m[4]);
  if (h > 23 || min > 59) return { times: [], rest };

  // El momento del día puede venir pegado ("a las 4 de la tarde") o suelto ("el viernes por la tarde a las 4").
  const period = m[6] || (rest.match(DAYPART) || [])[1] || '';
  // Primero se pasa a 24 horas y después se resta el "menos cuarto".
  let options;
  if (h >= 13 || (h === 0 && !m[5])) options = [h];
  else if (/tarde|pm|p m/.test(period)) options = [h === 12 ? 12 : h + 12];
  else if (/noche/.test(period)) options = [h === 12 ? 0 : h < 5 ? h : h + 12]; // "12 de la noche" = 00:00
  else if (/mediodia/.test(period)) options = [12];
  else if (/mañana|madrugada|am|a m|del dia/.test(period)) options = [h === 12 ? 0 : h];
  else options = h === 12 ? [12] : [h, h + 12]; // sin "de la tarde": las dos opciones
  const less = m[5] ? (m[5] === 'cuarto' ? 15 : Number(m[5])) : 0;
  const times = options
    .map((hh) => (hh * 60 + min - less + 1440) % 1440)
    .map((x) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`)
    .sort();
  return { times: [...new Set(times)], rest };
}

// ---------- Teléfono ----------

// Celulares como se dictan: "0414 123 4567", "0414-1234567", "+58 414 123 45 67", "+1 305 555 1234".
const PHONE = /(?:\+\s?\d{1,3}[\s-]?\d{3}|\b0\d{3})[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b|\+\s?\d{1,3}[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}\b|\b0\d{10}\b/;

export function findPhone(t) {
  const m = t.match(PHONE);
  if (m) return { phone: m[0].replace(/[\s-]/g, ''), rest: t.replace(m[0], ' ') };
  // Dictado en pedazos: "0 4 14 1 2 3 4 5 6 7" o "0414 123 45 67" ("uno" también cuenta como 1).
  for (const run of t.matchAll(/(?:\b(?:\d+|uno|un)\b[\s-]*){3,}/g)) {
    const digits = run[0].replace(/\bun[o]?\b/g, '1').replace(/\D/g, '');
    const said = /(?:numero|celular|telefono|cel|whatsapp|tlf)(?:\s+es)?\s*$/.test(t.slice(0, run.index));
    const phone = digits.length === 10 && digits.startsWith('4') ? `0${digits}` : digits;
    if (/^0\d{10}$/.test(phone) || (said && /^(?:58)?\d{10,11}$/.test(phone))) return { phone, rest: t.replace(run[0], ' ') };
  }
  return { phone: '', rest: t };
}

// ---------- Servicio ----------

const FILLER = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'con', 'para', 'en', 'a', 'un', 'una', 'al', 'por', 'sin', 'mas', '+']);
const stem = (w) => w.replace(/(es|s)$/, '').replace(/[aeo]$/, '');
const keywords = (s) => normalize(s).replace(/[+/()-]/g, ' ').split(' ').filter((w) => w.length > 1 && !FILLER.has(w)).map(stem);

/** Escoge el servicio cuyo nombre más se parece a lo dicho ("corte y barba" → "Corte + barba"). */
export function findService(t, services) {
  const said = new Set(keywords(t));
  let best = null;
  for (const s of services) {
    const kw = keywords(s.name);
    if (!kw.length) continue;
    const hits = kw.filter((k) => said.has(k)).length;
    if (!hits) continue;
    // Más palabras acertadas gana; a igualdad, el nombre más corto (más exacto).
    const score = hits * 10 + (hits / kw.length) * 5;
    if (!best || score > best.score) best = { id: s.id, score };
  }
  return best?.id ?? null;
}

// ---------- Nombre ----------

// Palabras que nunca son parte del nombre del cliente.
const NOT_NAME = new Set([
  'una', 'un', 'cita', 'turno', 'hora', 'para', 'mañana', 'hoy', 'pasado', 'el', 'la', 'que', 'me', 'te', 'se',
  'quiere', 'necesita', 'viene', 'agenda', 'anota', 'agrega', 'pon', 'ponme', 'apunta', 'cliente', 'clienta',
  'señor', 'señora', 'senor', 'senora', 'sr', 'sra', 'don', 'doña', 'dona', 'nombre', 'de', 'del', 'a', 'al', 'con', 'y',
  'quiero', 'nueva', 'nuevo', 'otra', 'otro', 'este', 'esta', 'proximo', 'las', 'los', 'por', 'favor', 'mi', 'su',
  'media', 'cuarto', 'tarde', 'noche', 'mediodia', 'madrugada', 'am', 'pm', 'numero', 'celular', 'telefono', 'es',
  'en', 'punto', 'tipo', 'como', 'eso', 'semana', 'dia', 'pa', 'esta', 'llega', 'hola', 'oye', 'bueno', 'ok', 'okey',
  'anotame', 'anotale', 'agendame', 'agendale', 'agregame', 'agregale', 'apuntame', 'apuntale', 'reservame', 'reservale', 'ponle',
  ...Object.keys(DAY_NAMES), ...Object.keys(MONTHS), ...Object.keys(UNITS), ...Object.keys(TENS),
]);
// Partículas de apellidos compuestos: "Jesús de la Cruz", "Ana del Valle".
const PARTICLES = new Set(['de', 'del', 'la', 'los', 'las']);
const NAME_WORD = String.raw`\p{L}[\p{L}'-]*`;
const VERBS = '(?:quiere|quisiera|necesita|viene|vendrá|vendra|va a venir|desea|pide|pidió|pidio|tiene|reservó|reservo|reserva|agendó|agendo)';
const COMMANDS = '(?:an[oó]t[aá]|ag[eé]nd[aá]|agr[eé]g[aá]|p[oó]n|ap[uú]nt[aá]|res[eé]rv[aá])(?:me|le)?';
const capitalize = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/** Busca el nombre del cliente en el texto original (conserva tildes y mayúsculas). */
export function findName(original, serviceWords = new Set()) {
  const t = ` ${String(original).replace(/[¿?¡!,;.:"“”]/g, ' ').replace(/\s+/g, ' ')} `;
  const stop = (w) => {
    const plain = normalize(w);
    // Se corta en palabras de fecha/hora o de los servicios ("Valentina masaje…").
    return NOT_NAME.has(plain) || /\d/.test(w) || serviceWords.has(stem(plain));
  };
  const take = (raw) => {
    const words = raw.trim().split(' ').filter(Boolean);
    const kept = [];
    for (let i = 0; i < words.length && kept.length < 6; i++) {
      const w = words[i];
      const plain = normalize(w);
      // "de la Cruz": las partículas solo cuentan si siguen a un nombre y van antes de una palabra en mayúscula.
      if (kept.length && PARTICLES.has(plain)) {
        let j = i;
        while (j < words.length && PARTICLES.has(normalize(words[j]))) j++;
        const next = words[j];
        if (next && /^\p{Lu}/u.test(next) && !stop(next)) {
          kept.push(...words.slice(i, j).map((x) => x.toLowerCase()), capitalize(next));
          i = j;
          continue;
        }
        break;
      }
      if (stop(w)) {
        if (kept.length) break;
        continue; // salta "la señora" delante del nombre
      }
      kept.push(capitalize(w));
    }
    return kept.join(' ');
  };
  const X = `((?:${NAME_WORD}\\s+){0,5}${NAME_WORD})`;
  const B = '(?<![\\p{L}])'; // inicio de palabra (también con tildes)
  const patterns = [
    [`${B}a nombre de\\s+${X}`],
    [`${B}se llama\\s+${X}`],
    [`${B}(?:cita|turno|hora|espacio)\\s+(?:para|a)\\s+${X}`],
    [`(?:^|\\s)${X}\\s+${VERBS}(?![\\p{L}])`, true],
    [`${B}${COMMANDS}\\s+(?:a\\s+)?${X}`],
    [`${B}(?:viene|llega|vendrá|vendra)\\s+(?:el|la)?\\s*${X}`],
    [`${B}para\\s+${X}`],
  ];
  for (const [src, beforeVerb] of patterns) {
    const m = t.match(new RegExp(src, 'iu'));
    if (!m) continue;
    // En "Carlos quiere…" el nombre está justo antes del verbo: se toma desde la última palabra que corta.
    let raw = m[1];
    if (beforeVerb) {
      const words = raw.split(' ');
      let from = words.length;
      while (from > 0 && (!stop(words[from - 1]) || PARTICLES.has(normalize(words[from - 1])))) from--;
      raw = words.slice(from).join(' ');
    }
    const name = take(raw);
    if (name) return name;
  }
  return '';
}

// ---------- Todo junto ----------

/**
 * @param {string} text Lo que entendió el reconocimiento de voz.
 * @param {{ services: {id:number,name:string}[], today: string }} ctx
 */
export function parseVoice(said, { services, today, staff = [], nowMin = null }) {
  // Como se habla: "pa' mañana" → "para mañana", "en la tardecita" → "en la tarde".
  const text = String(said)
    .replace(/(^|\s)pa'?(?=\s)/giu, '$1para')
    .replace(/(^|\s)pa'?l(?=\s)/giu, '$1para el')
    .replace(/\b(tarde|noche|mañan)(?:ita|cita)\b/giu, (_, w) => (w.toLowerCase() === 'mañan' ? 'mañana' : w));
  const t0 = wordsToDigits(normalize(text));
  const { phone, rest: t1 } = findPhone(t0);
  // "en una hora", "ahorita": hora relativa a este momento (solo si sabemos la hora actual).
  const rel = nowMin === null ? null : findRelative(t1, nowMin);
  const serviceWords = new Set(services.flatMap((s) => keywords(s.name)));
  const { times, rest: t2 } = rel ? { times: [rel.time], rest: rel.rest } : findTime(t1);
  return {
    text,
    name: findName(text, serviceWords) || leadingName(text, serviceWords) || capitalName(text, serviceWords),
    serviceId: findService(t2, services),
    date: findDate(t2, today) ?? (rel ? today : null),
    times,
    phone,
    staffId: findStaff(t0, staff),
  };
}

/** "mañana a las 9 Jhonny corte": el reconocimiento escribe los nombres con mayúscula; se toma el primero. */
function capitalName(text, serviceWords) {
  const words = String(text).replace(/[¿?¡!,;.:"“”]/g, ' ').trim().split(/\s+/).slice(1);
  const kept = [];
  for (const w of words) {
    const plain = normalize(w);
    const ok = /^\p{Lu}\p{Ll}/u.test(w) && !NOT_NAME.has(plain) && !serviceWords.has(stem(plain));
    if (ok && kept.length < 3) kept.push(w);
    else if (kept.length) break;
  }
  return kept.join(' ');
}

/** "Carlos Pérez corte mañana…": nombre al comienzo, sin verbo, hasta la primera palabra que no es nombre. */
function leadingName(text, serviceWords) {
  const words = String(text).replace(/[¿?¡!,;.:"“”]/g, ' ').trim().split(/\s+/);
  const kept = [];
  for (const w of words) {
    const plain = normalize(w);
    if (NOT_NAME.has(plain) || /\d/.test(w) || serviceWords.has(stem(plain)) || kept.length >= 3) break;
    kept.push(capitalize(w));
  }
  return kept.join(' ');
}

// ---------- Horas relativas ----------

const QTY = { un: 1, una: 1, media: 0.5, dos: 2, tres: 3 };
/**
 * "en una hora", "en media hora", "dentro de 20 minutos", "en hora y media", "ahora", "ahorita", "ya mismo".
 * Devuelve { time: "HH:MM" (redondeada al siguiente cuarto de hora), rest } o null.
 */
export function findRelative(t, nowMin) {
  const toTime = (min) => {
    const x = Math.ceil(min / 15) * 15;
    if (x >= 1440) return null;
    return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  };
  let m = t.match(/\b(?:en|dentro de)\s+(una|un|media|dos|tres|\d{1,3})\s+(horas?|minutos?|min)(\s+y\s+media)?\b/);
  if (m) {
    const n = QTY[m[1]] ?? Number(m[1]);
    const add = /^h/.test(m[2]) ? n * 60 + (m[3] ? 30 : 0) : n;
    const time = toTime(nowMin + add);
    return time ? { time, rest: t.replace(m[0], ' ') } : null;
  }
  m = t.match(/\ben\s+hora\s+y\s+media\b/);
  if (m) {
    const time = toTime(nowMin + 90);
    return time ? { time, rest: t.replace(m[0], ' ') } : null; // pasada la medianoche: se pregunta la hora
  }
  m = t.match(/\b(?:ahorita|ahora mismo|ya mismo|de una vez|ahora)\b/);
  if (m && !/\b(?:a las|a la)\s+\d/.test(t)) {
    const time = toTime(nowMin);
    return time ? { time, rest: t.replace(m[0], ' ') } : null;
  }
  return null;
}

// ---------- Respuestas cortas (cuando el asistente pregunta lo que falta) ----------

/** Respuesta a "¿A nombre de quién?": "Carlos Pérez", "se llama Ana", "de Luis". */
export function answerName(text) {
  const found = findName(text);
  if (found) return found;
  const words = String(text)
    .replace(/[¿?¡!,;.:"“”]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !NOT_NAME.has(normalize(w)) && !/\d/.test(w))
    .slice(0, 4);
  return words.map(capitalize).join(' ');
}

const ORDINALS = { primera: 0, primero: 0, segunda: 1, segundo: 1, tercera: 2, tercero: 2, cuarta: 3, cuarto: 3 };
/**
 * Elige una hora de una lista a partir de la respuesta: "a las 5", "la primera", "la última", "en la tarde".
 * Devuelve la hora "HH:MM" o null.
 */
export function pickChoice(text, choices) {
  if (!choices.length) return null;
  const t = wordsToDigits(normalize(text));
  const { times } = findTime(/\d/.test(t) && !/\b(?:a las|a la|las|la)\s+\d/.test(t) ? `a las ${t}` : t);
  const byTime = choices.filter((c) => times.includes(c));
  if (byTime.length === 1) return byTime[0];
  if (/\bultima\b/.test(t)) return choices[choices.length - 1];
  const ord = Object.keys(ORDINALS).find((w) => new RegExp(String.raw`\b${w}\b`).test(t) && !/\by cuarto\b/.test(t));
  if (ord && choices[ORDINALS[ord]]) return choices[ORDINALS[ord]];
  const mins = (c) => Number(c.slice(0, 2)) * 60 + Number(c.slice(3));
  const part = (t.match(/\b(mañana|tarde|noche|madrugada)\b/) || [])[1];
  if (part) {
    const fit = choices.filter((c) => {
      const x = mins(c);
      return part === 'mañana' ? x >= 300 && x < 720 : part === 'tarde' ? x >= 720 && x < 1140 : part === 'noche' ? x >= 1140 || x < 300 : x < 300;
    });
    if (fit.length === 1) return fit[0];
  }
  return byTime[0] ?? null;
}

/** "16:30" → "cuatro y media de la tarde" (para leerlo en voz alta). */
export function spokenTime(hhmm) {
  const h = Number(hhmm.slice(0, 2));
  const m = Number(hhmm.slice(3));
  const h12 = h % 12 || 12;
  const mins = m === 0 ? '' : m === 30 ? ' y media' : m === 15 ? ' y cuarto' : ` y ${m}`;
  const part = h === 12 ? ' del mediodía' : h < 5 ? ' de la madrugada' : h < 12 ? ' de la mañana' : h < 19 ? ' de la tarde' : ' de la noche';
  return `${h12 === 1 ? 'la' : 'las'} ${h12}${mins}${h === 0 && m === 0 ? ' de la noche' : part}`;
}

/**
 * Profesional que atiende: "con Pedro", "con la señora María", "con Ana Gómez".
 * Devuelve su id solo si el nombre señala a una sola persona del equipo.
 */
export function findStaff(t, staff = []) {
  if (!staff.length) return null;
  const people = staff.map((s) => ({ id: s.id, words: normalize(s.name).split(' ') }));
  const re = /(?:^| )con (?:el |la )?(?:se(?:ñ|n)ora? |sra? |do(?:ñ|n)a |don )?([a-zñ]+)(?: ([a-zñ]+))?/g;
  for (const m of t.matchAll(re)) {
    const [, first, second] = m;
    const byFirst = people.filter((p) => p.words[0] === first);
    if (byFirst.length === 1) return byFirst[0].id;
    const byBoth = byFirst.filter((p) => p.words[1] && p.words[1] === second);
    if (byBoth.length === 1) return byBoth[0].id;
  }
  return null;
}

/**
 * Respuestas habladas para confirmar o cancelar. Solo respuestas cortas y claras:
 * "sí, espera" o "no sé" no cuentan (devuelve null y se sigue esperando).
 */
const YES = new Set(['si', 'dale', 'listo', 'guarda', 'guardala', 'guardar', 'confirma', 'confirmala', 'confirmar', 'correcto', 'ok', 'okey', 'perfecto', 'anotala', 'agendala', 'exacto', 'eso']);
const NO = new Set(['no', 'cancela', 'cancelar', 'cancelala', 'olvidalo', 'nada']);
const YES_FILLER = new Set(['esta', 'bien', 'de', 'una', 'por', 'favor', 'asi', 'todo', 'claro', 'la', 'pues', 'ya']);
const DOUBT = new Set(['espera', 'pero', 'momento', 'aguanta', 'cambia', 'se', 'creo', 'todavia', 'aun']);
export function yesNo(text, { another = false } = {}) {
  // "otra"/"otro" solo vale como sí cuando se pregunta «¿Otra cita?» (no al confirmar la que se está dictando).
  const words = normalize(text).split(' ').map((w) => (another && (w === 'otra' || w === 'otro') ? 'si' : w)).filter(Boolean);
  if (!words.length || words.length > 4 || words.some((w) => DOUBT.has(w))) return null;
  const t = words.join(' ');
  if (NO.has(words[0]) || t === 'mejor no') return words.length <= 2 ? 'no' : null;
  // Un "sí" solo cuenta si todo lo dicho es confirmación ("sí, a las cinco" no: trae un cambio).
  if (words.every((w) => YES.has(w) || YES_FILLER.has(w)) && (YES.has(words[0]) || t === 'esta bien' || t === 'de una')) return 'yes';
  return null;
}
