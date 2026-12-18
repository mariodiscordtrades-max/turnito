// Páginas legales: /privacidad, /terminos y /cookies. Se arman en el servidor desde aquí.
//
// Para cambiar el correo de contacto, edita CONTACTO (o pon la variable de entorno CONTACT_EMAIL en Vercel).
// Si se dejara vacío, las páginas dirían que el correo de soporte se publicará pronto.

const CONTACTO = process.env.CONTACT_EMAIL || 'veniappsupport@gmail.com';
const ACTUALIZADO = '14 de diciembre de 2026';
// Titular del servicio (aviso legal). Cambia aquí si Vení pasa a estar a nombre de una empresa con RIF.
const TITULAR = 'ZuliaWeb';
const SEDE = 'Maracaibo, estado Zulia, Venezuela';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const contacto = () =>
  CONTACTO
    ? `escríbenos a <a href="mailto:${esc(CONTACTO)}">${esc(CONTACTO)}</a>`
    : 'escríbenos por el correo de soporte que publicaremos en esta página (muy pronto)';

/** Pie de página con los enlaces legales (también lo usan las demás páginas públicas). */
export const LEGAL_LINKS =
  '<nav class="foot-legal" aria-label="Información legal"><a href="/privacidad">Política de privacidad</a><a href="/terminos">Términos de uso</a><a href="/cookies">Política de cookies</a><a href="/aviso-legal">Aviso legal</a></nav>';

const PAGES = {
  privacidad: {
    title: 'Política de privacidad',
    intro: 'Aquí te contamos, sin letra pequeña, qué datos guarda Vení, para qué y qué puedes hacer con ellos.',
    body: () => `
<h2>Quiénes somos</h2>
<p>Vení es una plataforma para que barberías, salones, spas y otros negocios de Venezuela reciban citas en línea, y para que sus clientes las agenden sin crear cuenta. La ofrece ${esc(TITULAR)}, desde ${esc(SEDE)} (más datos en el <a href="/aviso-legal">aviso legal</a>). Si tienes cualquier pregunta sobre tus datos, ${contacto()}.</p>

<h2>Qué datos guardamos</h2>
<h3>Si tienes un negocio en Vení</h3>
<ul>
  <li><b>Tu cuenta:</b> nombre, correo y contraseña. La contraseña se guarda cifrada: nadie en Vení puede verla.</li>
  <li><b>Tu negocio:</b> nombre, categoría, ciudad, dirección, WhatsApp, descripción, fotos, servicios y precios, horarios, formas de pago, tasa del dólar, estilo de tu página y los nombres de tu equipo.</li>
  <li><b>Avisos al celular:</b> si los activas, un identificador de tu navegador o de la app para poder enviarte el aviso de cada cita nueva.</li>
</ul>
<h3>Si agendas una cita</h3>
<ul>
  <li>Tu nombre, tu número de celular (WhatsApp) y la nota que quieras dejar.</li>
  <li>Los datos de la cita: servicio, día, hora y, si elegiste, la persona que te atiende.</li>
  <li>Si marcas «recordar mis datos», tu nombre y número se guardan <b>solo en tu teléfono</b> para llenar la próxima reserva más rápido.</li>
  <li>Si dejas una reseña después de tu cita: tus estrellas, tu comentario y el servicio. <b>Se publican en la página del negocio</b> con tu primer nombre y la inicial de tu apellido (por ejemplo, «Luis M.»), nunca con tu número.</li>
</ul>
<h3>Datos técnicos</h3>
<ul>
  <li>Para frenar abusos (por ejemplo, alguien que reserva cientos de citas falsas) usamos tu dirección IP convertida en un código que no permite saber quién eres. Ese código se borra a las 24 horas.</li>
  <li>Nuestro proveedor de alojamiento guarda registros técnicos de las visitas por poco tiempo, para detectar errores.</li>
</ul>

<h2>Para qué los usamos</h2>
<ul>
  <li>Para que el negocio reciba y gestione tus citas, y para mostrar su página pública.</li>
  <li>Para enviar al negocio el aviso de cada cita nueva y, si lo pides, el correo para recuperar tu contraseña.</li>
  <li>Para mantener Vení seguro y funcionando.</li>
</ul>
<p><b>No vendemos tus datos, no mostramos publicidad y no los usamos para nada más.</b></p>

<h2>Con quién se comparten</h2>
<ul>
  <li><b>El negocio donde agendas</b> ve tu nombre, tu número, tu nota y los datos de la cita, para atenderte y escribirte por WhatsApp si hace falta.</li>
  <li><b>La página de cada negocio es pública:</b> cualquiera puede ver su nombre, dirección, servicios, precios, horarios, fotos y reseñas. De los clientes solo se muestran las reseñas que ellos mismos publican, con su primer nombre y una inicial; nunca su número.</li>
  <li><b>Proveedores que hacen funcionar Vení</b>, que solo usan los datos para darnos su servicio:
    <ul>
      <li>Vercel (alojamiento y fotos, Estados Unidos). También nos da Vercel Web Analytics, que cuenta las visitas a la web sin cookies y sin guardar datos que te identifiquen: solo la página vista, de qué sitio llegaste, el país y el tipo de dispositivo y navegador.</li>
      <li>Neon (base de datos, Brasil).</li>
      <li>Resend (envío de correos).</li>
      <li>Google Firebase (avisos a la app de Android).</li>
    </ul>
    Por eso tus datos pueden guardarse fuera de Venezuela.
  </li>
  <li><b>Dictado por voz:</b> si el negocio dicta una cita con el micrófono, el reconocimiento de voz lo hace el navegador o el teléfono (por ejemplo, Google). Vení solo recibe el texto, nunca el audio.</li>
  <li>Si una autoridad competente nos lo exige conforme a la ley.</li>
</ul>

<h2>Cuánto tiempo los guardamos</h2>
<ul>
  <li>Los datos de la cuenta y del negocio, mientras la cuenta exista.</li>
  <li>Las citas, mientras exista el negocio, porque forman su historial.</li>
  <li>Las sesiones abiertas duran 30 días; el código de seguridad de la IP, 24 horas.</li>
</ul>

<h2>Tus derechos</h2>
<p>Puedes pedir ver, corregir o borrar tus datos, o saber qué hacemos con ellos. Si tienes un negocio, puedes cambiar casi todo desde tu panel. Para borrar tu cuenta o si agendaste una cita y quieres que borremos tus datos, ${contacto()} y te respondemos en un plazo razonable. También puedes pedírselo directamente al negocio.</p>
<p>Esto se basa en el derecho de acceso a tus datos (habeas data) y a la privacidad que reconoce la Constitución de la República Bolivariana de Venezuela (artículos 28 y 60).</p>

<h2>Seguridad</h2>
<p>Todo viaja cifrado (HTTPS), las contraseñas se guardan cifradas y la sesión usa una cookie que el código de la página no puede leer. Ningún sistema es perfecto, pero cuidamos tus datos como si fueran nuestros.</p>

<h2>Menores de edad</h2>
<p>Vení no está pensado para menores de 18 años sin el permiso de su representante.</p>

<h2>Cambios</h2>
<p>Si cambiamos esta política, actualizaremos la fecha de abajo. Si el cambio es importante, lo avisaremos en Vení.</p>`,
  },

  terminos: {
    title: 'Términos de uso',
    intro: 'Las reglas para usar Vení, explicadas en simple. Al crear una cuenta o agendar una cita, las aceptas.',
    body: () => `
<h2>Qué es Vení</h2>
<p>Vení es una herramienta que conecta a negocios con sus clientes para agendar citas. <b>El servicio (el corte, las uñas, el masaje…) lo presta el negocio, no Vení.</b> Por eso el negocio es el responsable de la calidad, los precios, los horarios, la atención y lo que pase en su local.</p>

<h2>Pagos</h2>
<p>Vení no cobra ni procesa pagos. Lo que pagues por un servicio lo arreglas directamente con el negocio, por los medios que él indique. Los montos en bolívares son una referencia calculada con la tasa que eligió el negocio (la oficial del BCV o la suya).</p>
<p>Para los clientes, agendar en Vení es gratis. Los negocios pagan una suscripción (Básico, Pro o Élite) después de 60 días de prueba sin tarjeta. Si un plan vence, nada se borra: la página sigue visible, pero deja de recibir reservas hasta que se pague. Si cambiamos los precios, lo avisaremos antes y nunca con efecto hacia atrás.</p>

<h2>Si tienes un negocio</h2>
<ul>
  <li>Da datos reales y mantenlos al día: nombre, dirección, horarios, precios y WhatsApp.</li>
  <li>Cuida tu contraseña. Lo que se haga desde tu cuenta es tu responsabilidad.</li>
  <li>Sube solo fotos y textos tuyos o que tengas permiso de usar, y nada ilegal, engañoso u ofensivo.</li>
  <li>Usa los datos de tus clientes solo para atender sus citas, nunca para enviarles publicidad que no pidieron ni para compartirlos con otros.</li>
  <li>Atiende las citas que aceptas o avisa al cliente si no puedes.</li>
</ul>

<h2>Si agendas una cita</h2>
<ul>
  <li>Usa tu nombre y tu número reales, para que el negocio pueda contactarte.</li>
  <li>Si no puedes ir, avísale al negocio por WhatsApp lo antes posible.</li>
  <li>No hagas reservas falsas: Vení limita las reservas seguidas para evitar abusos.</li>
</ul>

<h2>Lo que no está permitido</h2>
<p>Usar Vení para engañar o molestar a otros, intentar entrar a cuentas ajenas, saturar o atacar el sistema, o copiar los datos de los negocios de forma automática. Si pasa, podemos suspender o borrar la cuenta.</p>

<h2>Disponibilidad</h2>
<p>Trabajamos para que Vení funcione siempre, pero puede haber fallas: cortes de internet, de luz o del propio sistema, o avisos que no llegan si el teléfono está apagado o sin conexión. Revisa tu panel con frecuencia. Vení se ofrece «tal como está» y no respondemos por pérdidas causadas por esas fallas, ni por lo que ocurra entre el negocio y sus clientes, en la medida en que la ley lo permita.</p>

<h2>Privacidad</h2>
<p>Cómo tratamos tus datos lo explicamos en la <a href="/privacidad">política de privacidad</a>.</p>

<h2>Cambios y ley</h2>
<p>Podemos actualizar estos términos; la fecha de abajo indica la última versión. Se rigen por las leyes de la República Bolivariana de Venezuela. Para cualquier duda o reclamo, ${contacto()}.</p>`,
  },

  cookies: {
    title: 'Política de cookies',
    intro: 'Vení usa lo mínimo para funcionar. Nada de publicidad ni de rastreo.',
    body: () => `
<h2>Qué cookies usamos</h2>
<p>Una sola, y solo si tienes un negocio y entras a tu panel:</p>
<div class="legal-table"><table>
  <thead><tr><th>Nombre</th><th>Para qué</th><th>Duración</th></tr></thead>
  <tbody><tr><td><code>sid</code></td><td>Mantener tu sesión abierta en el panel. El código de la página no puede leerla.</td><td>30 días o hasta que cierres sesión</td></tr></tbody>
</table></div>
<p>Los clientes que solo agendan citas no reciben ninguna cookie.</p>

<h2>Lo que se guarda en tu teléfono</h2>
<p>Además, algunas preferencias se guardan solo en tu navegador (almacenamiento local) y no se envían a nadie:</p>
<ul>
  <li>Tu nombre y número, si marcaste «recordar mis datos» al agendar.</li>
  <li>El código de las citas que agendaste o abriste en ese teléfono, para mostrarlas en «Mis citas».</li>
  <li>El modo claro u oscuro del panel.</li>
  <li>Si activaste los avisos en ese dispositivo y si quieres que el dictado por voz te lea las respuestas.</li>
</ul>
<p>Puedes borrarlo cuando quieras desde los ajustes de tu navegador (borrar datos del sitio).</p>

<h2>Lo que no usamos</h2>
<p>No usamos cookies de publicidad, de redes sociales ni de estadísticas de terceros. Por eso no te pedimos aceptar cookies: las que usamos son necesarias para que Vení funcione.</p>
<p>Para saber cuánta gente visita Vení usamos Vercel Web Analytics, que funciona sin cookies y sin guardar nada en tu teléfono.</p>

<p>Más detalles en la <a href="/privacidad">política de privacidad</a>. Dudas: ${contacto()}.</p>`,
  },

  'aviso-legal': {
    title: 'Aviso legal',
    intro: 'Quién está detrás de Vení, cómo contactarnos y bajo qué reglas funciona este sitio web de citas para barberías, salones y spas.',
    body: () => `
<h2>Titular</h2>
<ul>
  <li><b>Nombre comercial:</b> ${esc(TITULAR)}</li>
  <li><b>Servicio:</b> Vení, plataforma de citas en línea para negocios de belleza y bienestar</li>
  <li><b>Ubicación:</b> ${esc(SEDE)}</li>
  <li><b>Contacto:</b> ${CONTACTO ? `<a href="mailto:${esc(CONTACTO)}">${esc(CONTACTO)}</a>` : 'el correo de soporte que publicaremos en esta página'}</li>
  <li><b>Sitio web:</b> veniapp.vercel.app</li>
</ul>

<h2>Qué hace Vení</h2>
<p>Vení le da a cada negocio una página donde sus clientes ven servicios, precios y horarios, y agendan su cita. Vení no presta los servicios de belleza ni cobra por ellos: cada negocio es responsable de lo que ofrece, de sus precios y de cómo cobra.</p>

<h2>Contenido de los negocios</h2>
<p>Los nombres, fotos, precios y textos de cada página los publica su negocio. Las reseñas las escriben los clientes. Si ves algo falso u ofensivo, ${contacto()} y lo revisamos.</p>

<h2>Propiedad intelectual</h2>
<p>El nombre Vení, su logo, el diseño y el código de este sitio pertenecen a ${esc(TITULAR)}. Las fotos y textos de cada negocio son de su dueño.</p>

<h2>Reglas</h2>
<p>El uso de Vení se rige por los <a href="/terminos">términos de uso</a>, la <a href="/privacidad">política de privacidad</a> y la <a href="/cookies">política de cookies</a>, y por las leyes de la República Bolivariana de Venezuela.</p>`,
  },
};

export const LEGAL_PAGES = Object.keys(PAGES);

export function legalPage(key, origin = 'https://veniapp.vercel.app') {
  const p = PAGES[key];
  const nav = LEGAL_PAGES.map((k) => `<a href="/${k}"${k === key ? ' aria-current="page"' : ''}>${esc(PAGES[k].title.replace(/^Política de /, '').replace(/^./, (c) => c.toUpperCase()))}</a>`).join('');
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(p.title)} — Vení</title>
  <meta name="description" content="${esc(p.intro)}">
  <link rel="canonical" href="${esc(origin)}/${key}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Vení">
  <meta property="og:locale" content="es_VE">
  <meta property="og:url" content="${esc(origin)}/${key}">
  <meta property="og:title" content="${esc(p.title)} — Vení">
  <meta property="og:description" content="${esc(p.intro)}">
  <meta property="og:image" content="${esc(origin)}/img/og.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#140b2b">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/img/icon-180.png">
  <link rel="preload" href="/fonts/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/css/styles.css">
  <link rel="stylesheet" href="/css/motion.css">
  <link rel="stylesheet" href="/css/veni.css">
  ${process.env.VERCEL ? '<script defer src="/_vercel/insights/script.js"></script>' : ''}
</head>
<body class="pub">
  <header class="top"><div class="wrap nav"><a class="logo" href="/" aria-label="Vení, inicio"><img class="logo-mark" src="/img/logo-mark.svg" alt="" width="34" height="34">ven<span>í</span></a><nav><a class="link" href="/">Buscar</a></nav></div></header>
  <main class="wrap legal">
    <nav class="legal-nav" aria-label="Páginas legales">${nav}</nav>
    <h1>${esc(p.title)}</h1>
    <p class="legal-intro">${esc(p.intro)}</p>
    ${p.body()}
    <p class="legal-date">Última actualización: ${ACTUALIZADO}.</p>
  </main>
  <footer class="foot"><div class="wrap">© Vení · Hecho para Venezuela 🇻🇪 ${LEGAL_LINKS}</div></footer>
  <script src="/js/tabbar.js" defer></script>
</body>
</html>
`;
}
