// Borra las cuentas demo (y en cascada sus negocios, servicios, horarios y citas) para que
// la app vuelva a crear los datos de demostración en el siguiente arranque (con SEED_DEMO=1).
// Se niega a hacer nada si en la base hay alguna cuenta que no sea de demostración.
// Uso: node scripts/reset-demo.mjs <archivo .env con DATABASE_URL>
import fs from 'node:fs';
import pg from 'pg';

const line = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
if (!line) throw new Error('No hay DATABASE_URL en el archivo');
const url = line.slice('DATABASE_URL='.length).replace(/^"|"$/g, '').replace(/sslmode=require\b/, 'sslmode=verify-full');

const DEMO_EMAIL = "(email IN ('demo@turnito.app', 'demo@veni.app') OR email LIKE 'negocio%@demo.turnito.app' OR email LIKE 'negocio%@demo.veni.app')";
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('BEGIN');
  const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM users WHERE NOT ${DEMO_EMAIL}`);
  if (rows[0].n > 0) throw new Error(`Hay ${rows[0].n} cuenta(s) que no son de demostración: no borro nada.`);
  const del = await client.query(`DELETE FROM users WHERE ${DEMO_EMAIL}`);
  await client.query('DELETE FROM sessions');
  await client.query('COMMIT');
  const left = await client.query(
    'SELECT (SELECT COUNT(*)::int FROM users) AS users, (SELECT COUNT(*)::int FROM businesses) AS businesses, (SELECT COUNT(*)::int FROM appointments) AS appointments',
  );
  console.log(`Borradas ${del.rowCount} cuentas demo. Quedan:`, left.rows[0]);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
