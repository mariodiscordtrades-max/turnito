// Página pública de un negocio (/negocio?s=slug), armada en el servidor.
//
// WhatsApp, Instagram y Facebook no ejecutan JavaScript: para que el enlace compartido muestre
// el nombre, la descripción y la foto del negocio, esos datos tienen que venir ya en el HTML.
// El resto de la página la pinta negocio.js en el navegador, como siempre.

/**
 * Estilos que el dueño puede elegir para su página. color = barra del navegador en el celular;
 * swatch = las muestras que ve en el panel. Los colores completos están en /css/estilos.css.
 */
export const ESTILOS = {
  '': { label: 'Vení', color: '#140b2b', swatch: ['#fbf4ea', '#140b2b', '#ff4f2b'] },
  negro: { label: 'Negro', color: '#0b0b0c', swatch: ['#0b0b0c', '#4a4a50', '#d32f2f'] },
  plateado: { label: 'Plateado', color: '#2a2e35', swatch: ['#eceef1', '#2a2e35', '#9aa3ad'] },
  blanco: { label: 'Blanco', color: '#ffffff', swatch: ['#ffffff', '#e9e9ec', '#111111'] },
  verde: { label: 'Verde', color: '#0f2e1f', swatch: ['#eef5ef', '#0f2e1f', '#1f8a4c'] },
  dorado: { label: 'Dorado', color: '#17130c', swatch: ['#17130c', '#2a2318', '#d4a645'] },
  azul: { label: 'Azul', color: '#0b1f3a', swatch: ['#eef3fb', '#0b1f3a', '#2563eb'] },
  rojo: { label: 'Rojo', color: '#2a0d0d', swatch: ['#fbf1f0', '#2a0d0d', '#c62828'] },
  rosado: { label: 'Rosado', color: '#3a1026', swatch: ['#fdf1f5', '#3a1026', '#e0457b'] },
};
export const styleOf = (s) => (Object.hasOwn(ESTILOS, s ?? '') ? s ?? '' : '');

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * meta: { title, description, image, url, style } — todo opcional (sin datos: textos generales de Vení).
 */
export function negocioPage(meta = {}) {
  const style = styleOf(meta.style);
  const title = meta.title || 'Agenda tu cita en Vení';
  const description = meta.description || 'Mira servicios, precios y horarios, y agenda tu cita en segundos.';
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
  <meta name="theme-color" content="${ESTILOS[style].color}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/img/icon-180.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="preload" href="/fonts/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/styles.css">
  <link rel="stylesheet" href="/css/motion.css">
  <link rel="stylesheet" href="/css/veni.css">
  <link rel="stylesheet" href="/css/estilos.css">
</head>
<body class="pub"${style ? ` data-estilo="${style}"` : ''}>
  <header class="top"><div class="wrap nav"><a class="logo" href="/" aria-label="Vení, inicio"><img class="logo-mark" src="/img/logo-mark.svg" alt="" width="34" height="34">ven<span>í</span></a><nav id="nav"></nav></div></header>
  <main>
    <div id="page" class="wrap"><div class="spinner"></div></div>
  </main>
  <footer class="foot"><div class="wrap">© Vení · Hecho para Venezuela 🇻🇪</div></footer>
  <script type="module" src="/js/negocio.js"></script>
</body>
</html>
`;
}
