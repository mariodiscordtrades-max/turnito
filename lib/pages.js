// Página pública de un negocio (/negocio?s=slug), armada en el servidor.
//
// WhatsApp, Instagram y Facebook no ejecutan JavaScript: para que el enlace compartido muestre
// el nombre, la descripción y la foto del negocio, esos datos tienen que venir ya en el HTML.
// El resto de la página la pinta negocio.js en el navegador, como siempre.

/**
 * Estilos de la página de cada negocio: un color y un fondo (claro u oscuro). Se guardan como "rojo" (fondo
 * claro) o "rojo-oscuro"; "" es Vení con fondo claro. claro/oscuro = muestras que ve el dueño en el panel
 * (fondo, superficie, acento); color = barra del navegador con fondo claro. Los colores completos están en
 * /css/estilos.css.
 */
export const COLORES = {
  veni: { label: 'Vení', color: '#140b2b', claro: ['#fbf4ea', '#140b2b', '#ff4f2b'], oscuro: ['#0b0b0c', '#1c1c1f', '#ff4f2b'] },
  rojo: { label: 'Rojo', color: '#2a0d0d', claro: ['#fbf1f0', '#2a0d0d', '#c62828'], oscuro: ['#0b0b0c', '#1c1c1f', '#e53935'] },
  verde: { label: 'Verde', color: '#0f2e1f', claro: ['#eef5ef', '#0f2e1f', '#1f8a4c'], oscuro: ['#0b0b0c', '#1c1c1f', '#2fae63'] },
  azul: { label: 'Azul', color: '#0b1f3a', claro: ['#eef3fb', '#0b1f3a', '#2563eb'], oscuro: ['#0b0b0c', '#1c1c1f', '#4f86f7'] },
  rosado: { label: 'Rosado', color: '#3a1026', claro: ['#fdf1f5', '#3a1026', '#e0457b'], oscuro: ['#0b0b0c', '#1c1c1f', '#ef6f9b'] },
  oro: { label: 'Dorado', color: '#1c1710', claro: ['#faf6ec', '#1c1710', '#b8892b'], oscuro: ['#17130c', '#2a2318', '#d4a645'] },
  plateado: { label: 'Plateado', color: '#2a2e35', claro: ['#eceef1', '#2a2e35', '#8c95a1'], oscuro: ['#0b0b0c', '#1c1c1f', '#b8c0ca'] },
  neutro: { label: 'Blanco y negro', color: '#ffffff', claro: ['#ffffff', '#e9e9ec', '#111111'], oscuro: ['#0b0b0c', '#4a4a50', '#d32f2f'] },
};
// Nombres de la primera versión (solo existían como estilos completos). La base de datos se convierte sola (v9).
const ANTIGUOS = { negro: 'neutro-oscuro', blanco: 'neutro', dorado: 'oro-oscuro' };

/** "rojo-oscuro" → { color: 'rojo', dark: true }. Cualquier valor desconocido es Vení con fondo claro. */
export function parseStyle(raw) {
  const s = ANTIGUOS[raw] ?? String(raw ?? '');
  const dark = s.endsWith('-oscuro');
  const color = (dark ? s.slice(0, -'-oscuro'.length) : s) || 'veni';
  return Object.hasOwn(COLORES, color) ? { color, dark } : { color: 'veni', dark: false };
}
/** Forma guardada y enviada al navegador: "" (Vení claro), "rojo", "rojo-oscuro", "veni-oscuro"… */
export function styleOf(raw) {
  const { color, dark } = parseStyle(raw);
  return dark ? `${color}-oscuro` : color === 'veni' ? '' : color;
}
/** ¿Es un estilo válido tal como llega del panel? */
export const isStyle = (s) => {
  const v = String(s);
  const color = v.endsWith('-oscuro') ? v.slice(0, -'-oscuro'.length) : v;
  return color === '' || Object.hasOwn(COLORES, color);
};

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * meta: { title, description, image, url, style } — todo opcional (sin datos: textos generales de Vení).
 */
export function negocioPage(meta = {}) {
  const { color, dark } = parseStyle(meta.style);
  const themeColor = dark ? (color === 'oro' ? '#17130c' : '#0b0b0c') : COLORES[color].color;
  const styleAttrs = color !== 'veni' || dark ? ` data-estilo="${color}"${dark ? ' data-modo="oscuro"' : ''}` : '';
  const title = meta.title || 'Agenda tu cita en Vení';
  const description = meta.description || 'Mira servicios, precios y horarios, y agenda tu cita en segundos.';
  // Sin foto del negocio, la vista previa usa la imagen de Vení (así ninguna plataforma elige una al azar).
  if (!meta.image && meta.url) meta = { ...meta, image: new URL('/img/og.png', meta.url).href, imageAlt: 'Vení: agenda tu cita' };
  const tags = [
    `<meta name="description" content="${esc(description)}">`,
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Vení">',
    '<meta property="og:locale" content="es_VE">',
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    meta.url ? `<meta property="og:url" content="${esc(meta.url)}">` : '',
    meta.image ? `<meta property="og:image" content="${esc(meta.image)}">` : '',
    meta.image && meta.imageAlt ? `<meta property="og:image:alt" content="${esc(meta.imageAlt)}">` : '',
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`,
    meta.url ? `<link rel="canonical" href="${esc(meta.url)}">` : '',
    // Datos del negocio para Google (nombre, dirección, horario, estrellas, servicios). «<» escapado: no cierra la etiqueta.
    meta.jsonLd ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c')}</script>` : '',
  ]
    .filter(Boolean)
    .join('\n  ');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  ${tags}
  <meta name="theme-color" content="${themeColor}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/img/icon-180.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="preload" href="/fonts/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/styles.css">
  <link rel="stylesheet" href="/css/motion.css">
  <link rel="stylesheet" href="/css/veni.css">
  <link rel="stylesheet" href="/css/estilos.css">
</head>
<body class="pub"${styleAttrs}>
  <header class="top"><div class="wrap nav"><a class="logo" href="/" aria-label="Vení, inicio"><img class="logo-mark" src="/img/logo-mark.svg" alt="" width="34" height="34">ven<span>í</span></a><nav id="nav"></nav></div></header>
  <main>
    <div id="page" class="wrap"><div class="spinner"></div></div>
  </main>
  <footer class="foot"><div class="wrap">© Vení · Hecho en Venezuela <nav class="foot-legal" aria-label="Información legal"><a href="/privacidad">Política de privacidad</a><a href="/terminos">Términos de uso</a><a href="/cookies">Política de cookies</a><a href="/aviso-legal">Aviso legal</a></nav></div></footer>
  <script type="module" src="/js/negocio.js"></script>
  <script src="/js/tabbar.js" defer></script>
</body>
</html>
`;
}
