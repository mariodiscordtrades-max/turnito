// Imágenes para compartir que arma el propio navegador (sin servidor de imágenes):
//  · storyImage(): una reseña en formato historia (1080 × 1920) para Instagram o WhatsApp.
//  · posterImage() / posterPdf(): el cartel con el código QR para pegar en el local (carta).
//  · deliver(): la comparte (app de Android o celular) o la descarga (computadora).

import { initials } from './common.js';

const FONT = "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif";

/** Colores de la página del negocio («rojo-oscuro» → fondo, superficie, texto, acento). */
export function paletteOf(style, colors) {
  const key = String(style || '').replace(/-oscuro$/, '') || 'veni';
  const dark = /-oscuro$/.test(style || '');
  const c = colors?.[key] ?? colors?.veni ?? { claro: ['#fbf4ea', '#140b2b', '#ff4f2b'], oscuro: ['#0b0b0c', '#1c1c1f', '#ff4f2b'] };
  if (dark) return { bg: c.oscuro[0], surface: c.oscuro[1], ink: '#f5f4f7', soft: '#b9b8c2', accent: c.oscuro[2], deep: c.oscuro[1], dark: true };
  const ink = key === 'neutro' ? '#111111' : c.claro[1];
  return { bg: c.claro[0], surface: '#ffffff', ink, soft: mix(ink, c.claro[0], 0.62), accent: c.claro[2], deep: ink, dark: false };
}

/** Blanco y negro para imprimir gastando poca tinta. */
export const INK_SAVER = { bg: '#ffffff', surface: '#ffffff', ink: '#111111', soft: '#555555', accent: '#111111', deep: '#111111', dark: false };

function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Negro o blanco, el que mejor se lea sobre ese color. */
function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#111111' : '#ffffff';
}

async function fontsReady() {
  try {
    await Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(`${w} 40px 'Bricolage Grotesque'`)));
  } catch {}
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Parte el texto en líneas que caben en «width»; corta con «…» si pasa de maxLines. */
function wrap(ctx, text, width, maxLines = Infinity) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= width || !line) line = test;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    let last = cut[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    cut[maxLines - 1] = `${last.replace(/[\s,.;:]+$/, '')}…`;
    return cut;
  }
  return lines;
}

/** Dibuja una imagen recortada para llenar el rectángulo (como object-fit: cover). */
function drawCover(ctx, img, x, y, w, h, r) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s;
  const sh = h / s;
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}

async function drawAvatar(ctx, biz, x, y, size, pal) {
  const img = await loadImage(biz.avatarUrl);
  if (img) return drawCover(ctx, img, x, y, size, size, size * 0.28);
  roundRect(ctx, x, y, size, size, size * 0.28);
  ctx.fillStyle = pal.accent;
  ctx.fill();
  ctx.fillStyle = textOn(pal.accent);
  ctx.font = `700 ${Math.round(size * 0.4)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials(biz.name), x + size / 2, y + size / 2 + 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawStars(ctx, n, x, y, size, on, off) {
  ctx.font = `400 ${size}px ${FONT}`;
  ctx.textBaseline = 'top';
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i < n ? on : off;
    ctx.fillText('★', x + i * size * 1.08, y);
  }
  ctx.textBaseline = 'alphabetic';
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const toBlob = (c, type, q) => new Promise((ok) => c.toBlob(ok, type, q));

// ---------- Historia con una reseña ----------

/**
 * review: { stars, comment, clientName, photos: [{url}], reply }
 * biz: { name, categoryLabel, city, avatarUrl }, pal: paletteOf(...), link: «veniapp.vercel.app/n/…»
 */
export async function storyImage({ review, biz, pal, link }) {
  await fontsReady();
  const W = 1080;
  const H = 1920;
  const M = 84;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);

  // Cabecera: logo, nombre y ciudad
  await drawAvatar(ctx, biz, M, 120, 128, pal);
  ctx.fillStyle = pal.ink;
  ctx.font = `700 54px ${FONT}`;
  const nameLines = wrap(ctx, biz.name, W - M * 2 - 160, 2);
  nameLines.forEach((l, i) => ctx.fillText(l, M + 160, 172 + i * 60));
  ctx.fillStyle = pal.soft;
  ctx.font = `500 32px ${FONT}`;
  ctx.fillText([biz.categoryLabel, biz.city].filter(Boolean).join(' · '), M + 160, 172 + nameLines.length * 60 + 4);

  // Tarjeta de la reseña: se mide primero para centrarla en el espacio libre
  const cardX = M;
  const cardW = W - M * 2;
  const pad = 64;
  const inner = cardW - pad * 2;
  const photo = review.photos?.[0] ? await loadImage(review.photos[0].url) : null;
  const photoH = photo ? 560 : 0;
  const comment = String(review.comment || '').trim();
  let size = comment.length > 260 ? 42 : comment.length > 140 ? 50 : 60;
  if (photo) size = Math.min(size, 48);
  ctx.font = `500 ${size}px ${FONT}`;
  // Solo estrellas: estrellas grandes y «5 de 5 estrellas» en vez del comentario
  const lines = comment ? wrap(ctx, `“${comment}”`, inner, photo ? 6 : 10) : [`${review.stars} de 5 estrellas`];
  if (!comment) size = 60;
  const starSize = comment ? 76 : 112;
  const lh = Math.round(size * 1.3);
  ctx.font = `400 32px ${FONT}`;
  const replyLines = review.reply ? wrap(ctx, review.reply, inner - 48, 3) : [];
  const replyH = replyLines.length ? 64 + 44 + replyLines.length * 44 + 8 : 0;
  const cardH = pad + (photo ? photoH + 48 : 0) + starSize + 36 + lines.length * lh + (lines.length ? 36 : 0) + 44 + replyH + pad;

  const top = 360;
  const bottom = H - 360;
  const cardY = Math.max(top, top + (bottom - top - cardH) / 2);
  roundRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fillStyle = pal.dark ? pal.surface : '#ffffff';
  ctx.fill();
  if (!pal.dark) {
    ctx.strokeStyle = mix(pal.ink, '#ffffff', 0.88);
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  let y = cardY + pad;
  if (photo) {
    drawCover(ctx, photo, cardX + pad, y, inner, photoH, 28);
    y += photoH + 48;
  }
  drawStars(ctx, review.stars, cardX + pad, y, starSize, pal.accent, pal.dark ? '#3a3a40' : mix(pal.ink, '#ffffff', 0.85));
  y += starSize + 36;
  ctx.fillStyle = pal.ink;
  ctx.font = `${comment ? 500 : 700} ${size}px ${FONT}`;
  for (const l of lines) {
    ctx.fillText(l, cardX + pad, y + size);
    y += lh;
  }
  if (lines.length) y += 36;
  ctx.fillStyle = pal.soft;
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(`— ${review.clientName}`, cardX + pad, y + 34);
  y += 44;
  if (replyLines.length) {
    y += 40;
    const boxH = 44 + replyLines.length * 44 + 32;
    roundRect(ctx, cardX + pad, y, inner, boxH, 24);
    ctx.fillStyle = pal.dark ? mix(pal.surface, '#ffffff', 0.06) : mix(pal.ink, '#ffffff', 0.94);
    ctx.fill();
    ctx.fillStyle = pal.ink;
    ctx.font = `600 30px ${FONT}`;
    ctx.fillText('Respuesta del negocio', cardX + pad + 24, y + 48);
    ctx.fillStyle = pal.soft;
    ctx.font = `400 32px ${FONT}`;
    replyLines.forEach((l, i) => ctx.fillText(l, cardX + pad + 24, y + 96 + i * 44));
  }

  // Llamado a agendar
  const ctaY = H - 300;
  ctx.font = `700 46px ${FONT}`;
  const ctaText = 'Agenda tu cita';
  const ctaW = ctx.measureText(ctaText).width + 112;
  roundRect(ctx, (W - ctaW) / 2, ctaY, ctaW, 104, 52);
  ctx.fillStyle = pal.accent;
  ctx.fill();
  ctx.fillStyle = textOn(pal.accent);
  ctx.textAlign = 'center';
  ctx.fillText(ctaText, W / 2, ctaY + 68);
  ctx.fillStyle = pal.ink;
  ctx.font = `600 36px ${FONT}`;
  ctx.fillText(link, W / 2, ctaY + 172);
  ctx.fillStyle = pal.soft;
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText('Hecho con Vení', W / 2, H - 56);
  ctx.textAlign = 'left';

  return toBlob(c, 'image/png');
}

// ---------- Cartel con el código QR (carta: 8,5 × 11 pulgadas) ----------

const POSTER = { W: 2550, H: 3300 }; // carta a 300 ppp

/** qr: { size, bits } (de /api/my/qr). mode: 'color' | 'bn'. */
async function drawPoster({ biz, pal, qr, link, mode }) {
  await fontsReady();
  const p = mode === 'bn' ? INK_SAVER : { ...pal, bg: pal.dark ? '#ffffff' : pal.bg, ink: pal.dark ? '#111111' : pal.ink };
  const deep = mode === 'bn' ? '#111111' : pal.dark ? pal.surface : pal.deep === '#ffffff' ? '#111111' : pal.deep;
  const { W, H } = POSTER;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = mode === 'bn' ? '#ffffff' : p.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';

  // Cabecera con el nombre del negocio
  const headH = 760;
  if (mode === 'bn') {
    ctx.fillStyle = '#111111';
    ctx.fillRect(170, headH - 12, W - 340, 12);
  } else {
    ctx.fillStyle = deep;
    ctx.fillRect(0, 0, W, headH);
  }
  const onHead = mode === 'bn' ? '#111111' : textOn(deep);
  ctx.fillStyle = onHead;
  ctx.font = `700 170px ${FONT}`;
  const nameLines = wrap(ctx, biz.name, W - 400, 2);
  const nameTop = nameLines.length > 1 ? 300 : 380;
  nameLines.forEach((l, i) => ctx.fillText(l, W / 2, nameTop + i * 190));
  ctx.globalAlpha = 0.75;
  ctx.font = `500 76px ${FONT}`;
  ctx.fillText([biz.categoryLabel, biz.city].filter(Boolean).join(' · '), W / 2, nameTop + nameLines.length * 190 + 40);
  ctx.globalAlpha = 1;

  // Frase grande
  ctx.fillStyle = mode === 'bn' ? '#111111' : p.ink;
  ctx.font = `700 178px ${FONT}`;
  ctx.fillText('Agenda tu próxima', W / 2, headH + 290);
  ctx.fillStyle = mode === 'bn' ? '#111111' : p.accent;
  ctx.fillText('cita aquí', W / 2, headH + 490);

  // Código QR sobre blanco, siempre oscuro para que lo lea cualquier cámara
  const box = 1240;
  const bx = (W - box) / 2;
  const by = headH + 620;
  roundRect(ctx, bx, by, box, box, 64);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 16;
  ctx.strokeStyle = mode === 'bn' ? '#111111' : p.accent;
  ctx.stroke();
  const quiet = 4;
  const cells = qr.size + quiet * 2;
  const cell = Math.floor((box - 80) / cells);
  const qx = bx + (box - cell * cells) / 2 + quiet * cell;
  const qy = by + (box - cell * cells) / 2 + quiet * cell;
  // El color oscuro del negocio si es bien oscuro; si no, negro (un QR claro falla al escanear).
  ctx.fillStyle = mode === 'bn' || textOn(deep) !== '#ffffff' ? '#111111' : deep;
  for (let r = 0; r < qr.size; r++) {
    for (let col = 0; col < qr.size; col++) {
      if (qr.bits[r * qr.size + col] === '1') ctx.fillRect(qx + col * cell, qy + r * cell, cell + 0.5, cell + 0.5);
    }
  }

  // Instrucciones y enlace
  ctx.fillStyle = mode === 'bn' ? '#111111' : p.ink;
  ctx.font = `600 84px ${FONT}`;
  ctx.fillText('Escanea con la cámara de tu celular', W / 2, by + box + 190);
  ctx.fillStyle = mode === 'bn' ? '#444444' : p.soft;
  ctx.font = `500 64px ${FONT}`;
  ctx.fillText(`o entra a ${link}`, W / 2, by + box + 300);
  ctx.font = `500 58px ${FONT}`;
  ctx.fillText('Sin llamar · Sin crear cuenta · Confirmación al instante', W / 2, H - 230);
  ctx.font = `600 48px ${FONT}`;
  ctx.fillText('Hecho con Vení', W / 2, H - 130);
  ctx.textAlign = 'left';
  return c;
}

export async function posterImage(opts) {
  const c = await drawPoster(opts);
  return toBlob(c, 'image/png');
}

/** El mismo cartel como PDF tamaño carta: una página con la imagen a 300 ppp. */
export async function posterPdf(opts) {
  const c = await drawPoster(opts);
  const jpg = new Uint8Array(await (await toBlob(c, 'image/jpeg', 0.92)).arrayBuffer());
  return jpegPdf(jpg, c.width, c.height, 612, 792);
}

/** PDF mínimo de una página con una imagen JPEG que la llena (pw × ph en puntos). */
function jpegPdf(jpg, iw, ih, pw, ph) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let len = 0;
  const push = (chunk) => {
    const b = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    parts.push(b);
    len += b.length;
  };
  const obj = (n, body) => {
    offsets[n] = len;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = len;
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
  push(jpg);
  push('\nendstream\nendobj\n');
  const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const xref = len;
  push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(offsets[n]).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// ---------- Entregar el archivo ----------

const toBase64 = (blob) =>
  new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = bad;
    r.readAsDataURL(blob);
  });

/**
 * App de Android (1.5+): lo guarda y abre el menú de compartir del teléfono.
 * Celular con navegador: menú de compartir. Computadora: lo descarga.
 * Devuelve 'shared' | 'downloaded' | 'cancel' | 'update' (app vieja sin compartir).
 */
export async function deliver(blob, filename, { title = '', text = '' } = {}) {
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.()) {
    const { Share, Filesystem } = cap.Plugins ?? {};
    if (!Share || !Filesystem) return 'update';
    const { uri } = await Filesystem.writeFile({ path: filename, data: await toBase64(blob), directory: 'CACHE' });
    try {
      await Share.share({ title, text, files: [uri], dialogTitle: title || 'Compartir' });
      return 'shared';
    } catch {
      return 'cancel';
    }
  }
  const file = new File([blob], filename, { type: blob.type });
  const touch = matchMedia('(hover: none)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancel';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'downloaded';
}
