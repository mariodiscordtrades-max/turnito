# Vení (antes Turnito)

Citas para barberías, peluquerías, uñas y spas, adaptado a **Venezuela**:

- Precios en dólares y, si el negocio guarda su **tasa del día**, el equivalente en bolívares (`Bs. 1.234,50`).
- Cada negocio marca sus **formas de pago** (Pago Móvil, Zelle, efectivo en $ o Bs., punto de venta, transferencia, Binance) y sus indicaciones. Vení no cobra: solo informa.
- Celulares venezolanos (0412, 0414, 0416, 0422, 0424, 0426), escritos como `0414-1234567`. Un número extranjero se acepta si se escribe con `+`.
- Horas en formato de 12 horas (`4:30 pm`) y sugerencias de ciudades venezolanas.

El código admite otros países (`lib/db.js` → `COUNTRIES`); Venezuela es el país por defecto (`DEFAULT_COUNTRY`).

- **Clientes:** buscan por servicio, ciudad o categoría, eligen día y hora y reservan solo con nombre y celular, sin crear cuenta. Reciben un enlace para ver la cita, añadirla al calendario, escribir al negocio por WhatsApp o cancelarla.
- **Negocios:** crean su página en minutos y gestionan servicios, horario y capacidad (cuántos clientes atienden a la vez). Tienen una agenda diaria con recordatorios por WhatsApp en un toque.

## Cómo arrancarlo

Necesitas Node.js 24 o superior.

```powershell
npm install
npm start
```

Abre http://localhost:3000. La primera vez se crean negocios de ejemplo. La contraseña del negocio demo (`demo@veni.app`; en bases creadas antes, `demo@turnito.app`) se inventa al azar y se muestra en la consola; para fijarla, define `DEMO_PASSWORD` antes de la primera vez.

En local la base de datos es **PGlite** (Postgres embebido, en `data/pglite`), sin contraseñas ni servicios externos. Para empezar de cero, borra la carpeta `data/`.

## En producción (Vercel + Neon)

- Web: https://turnito-eta.vercel.app — proyecto `turnito` del equipo ZuliaWeb, región São Paulo (`gru1`).
- Base de datos: Neon (plan Free, São Paulo), conectada desde Vercel → Storage. Vercel inyecta `DATABASE_URL`; con ella la app usa Postgres por red.
- Subir una versión nueva: `npx vercel deploy --prod --scope zulia-web`
- Probar la web publicada: `node scripts/smoke.mjs https://turnito-eta.vercel.app` (crea datos de prueba; bórralos con `scripts/cleanup-tests.mjs`).
- Volver a crear los datos demo: `node scripts/reset-demo.mjs <env>` (solo borra si no hay cuentas reales).
- `SEED_DEMO=1` crea los negocios demo. **Quítalo y vacía la base antes de abrir al público**: la cuenta demo tiene contraseña pública.

## Estructura

| Archivo | Qué hace |
| --- | --- |
| `server.js` | Servidor y API (Express) |
| `lib/db.js` | Conexión a Postgres (Neon o PGlite), esquema, países, categorías y datos demo |
| `lib/time.js` | Fechas, horas y cálculo de ocupación |
| `public/` | Páginas: `index` (buscador), `negocio` (reserva), `reserva` (cita del cliente), `entrar`, `panel` |

## Reglas de reserva

- Horarios cada 15 minutos dentro del horario del negocio, con 30 minutos de antelación mínima y hasta 30 días por delante.
- Nunca se supera la capacidad del negocio en ningún momento.
- Un mismo celular puede tener como máximo 3 citas próximas por negocio.

## Seguridad

- Límite de intentos guardado en Postgres (compartido por todas las instancias de Vercel). Solo cuentan los fallos de inicio de sesión: 8 por cuenta + IP y 40 por cuenta cada 15 min. Hay límites generosos por IP para registro, citas y consultas de citas, porque en Venezuela muchos usuarios móviles comparten IP.
- Contraseñas con scrypt asíncrono, el mismo tiempo de respuesta exista o no el correo, y rechazo de contraseñas obvias. El cambio de contraseña cierra todas las sesiones.
- Cabeceras: CSP estricta (solo scripts propios), sin iframes, nosniff y HSTS. Además, las escrituras desde otro sitio se rechazan (Origin + JSON obligatorio).
- Los códigos de cita tienen 128 bits. El panel no pisa los cambios hechos por el cliente al mismo tiempo.

## Día del lanzamiento (checklist)

1. Quitar `SEED_DEMO` en Vercel → Settings → Environment Variables (la cuenta demo tiene contraseña pública).
2. Borrar los datos demo: `node scripts/reset-demo.mjs <env>`. Con `SEED_DEMO` quitado ya no se vuelven a crear.
3. Volver a subir: `npx vercel deploy --prod --scope zulia-web`.
4. Activar copias de seguridad / restauración en Neon (el plan Free guarda un historial corto).

## Fotos

Cada negocio puede subir **foto de perfil**, **portada** y hasta **30 fotos de trabajos** (Panel → Fotos), con descripción y orden. Se ven en las tarjetas del buscador y en su página, con un mosaico y un visor a pantalla completa (flechas, teclado, deslizar en el celular).

- Las fotos se comprimen en el navegador antes de subirlas: WebP, máx. 1600 px (perfil: cuadrado de 512 px).
- El servidor solo acepta JPG, PNG o WebP comprobando su contenido real (nada de SVG). Límite: 60 subidas por hora y negocio.
- **Almacenamiento:** en Vercel, Vercel Blob (almacén `turnito-fotos`, público, São Paulo; variable `BLOB_READ_WRITE_TOKEN`). En local, la carpeta `data/uploads`.

## Recuperar la contraseña

"¿Olvidaste tu contraseña?" (en `/entrar`) envía un enlace de un solo uso que caduca en 30 minutos (`/restablecer#t=…`; el código va tras el `#` para que no llegue a los registros del servidor). Al usarlo se cierran todas las sesiones. La respuesta es la misma exista o no la cuenta.

- **En local:** sin servicio de correo, el enlace aparece en la consola y en la propia pantalla ("Modo desarrollo").
- **En producción:** hasta que se configure el correo, la página dice claramente que la recuperación aún no está activa.
- **Para activarla:**
  1. Tener un dominio propio y verificarlo en Resend (registros DNS).
  2. Conectar Resend al proyecto: `npx vercel integration add resend --scope zulia-web` (añade `RESEND_API_KEY`).
  3. Añadir `EMAIL_FROM`, por ejemplo `Vení <no-responder@tudominio.com>`, y volver a subir.

## Pendiente

- Dominio propio + Resend para activar el correo de recuperación (ver arriba).
- Verificar el celular del cliente con un código por WhatsApp/SMS (requiere un proveedor).
- Página de privacidad (necesita un correo de contacto del responsable).
- Tasa BCV automática y zona horaria por negocio para países con varias (México, Argentina…).
