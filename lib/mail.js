// Envío de correos. Usa Resend (https://resend.com) si están configuradas:
//   RESEND_API_KEY  → clave de la API de Resend
//   EMAIL_FROM      → remitente de un dominio verificado, p. ej. "Turnito <no-responder@tudominio.com>"
// Sin ellas, en desarrollo el correo se muestra en la consola y en producción no se envía nada.

const { RESEND_API_KEY, EMAIL_FROM } = process.env;

export const emailEnabled = Boolean(RESEND_API_KEY && EMAIL_FROM);
export const isProduction = process.env.NODE_ENV === 'production';

/** Envía un correo. Devuelve true si salió (o se mostró en consola en desarrollo). Nunca lanza. */
export async function sendEmail({ to, subject, text, html }) {
  if (!emailEnabled) {
    if (isProduction) {
      console.error('Correo no enviado: falta configurar RESEND_API_KEY y EMAIL_FROM.');
      return false;
    }
    console.log(`\n✉️  [correo de desarrollo] Para: ${to}\nAsunto: ${subject}\n\n${text}\n`);
    return true;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error('Resend rechazó el correo:', res.status, (await res.text()).slice(0, 300));
      return false;
    }
    return true;
  } catch (err) {
    console.error('Error enviando correo:', err.message);
    return false;
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Correo de "restablece tu contraseña". */
export function resetEmail({ name, link, minutes }) {
  const first = String(name).split(' ')[0];
  const text = [
    `Hola, ${first}:`,
    '',
    'Pediste restablecer la contraseña de tu cuenta de Turnito. Abre este enlace para elegir una nueva:',
    link,
    '',
    `El enlace sirve una sola vez y caduca en ${minutes} minutos.`,
    'Si no fuiste tú, ignora este correo: tu contraseña no cambia.',
    '',
    '— Turnito',
  ].join('\n');
  const html = `
  <div style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;max-width:480px;margin:0 auto;color:#18171c">
    <p style="font-size:22px;font-weight:800;letter-spacing:-0.04em;margin:0 0 24px">turnito<span style="color:#e0583a">.</span></p>
    <p>Hola, ${escapeHtml(first)}:</p>
    <p>Pediste restablecer la contraseña de tu cuenta de Turnito. Pulsa el botón para elegir una nueva:</p>
    <p style="margin:28px 0"><a href="${escapeHtml(link)}" style="background:#e0583a;color:#fff;text-decoration:none;padding:13px 24px;border-radius:999px;font-weight:700;display:inline-block">Elegir contraseña nueva</a></p>
    <p style="color:#6e6c78;font-size:14px">El enlace sirve una sola vez y caduca en ${minutes} minutos. Si no fuiste tú, ignora este correo: tu contraseña no cambia.</p>
  </div>`;
  return { subject: 'Restablece tu contraseña de Turnito', text, html };
}
