// Borra los datos que crea scripts/smoke.mjs (citas y cuentas de prueba).
// Uso: node scripts/cleanup-tests.mjs <archivo .env con DATABASE_URL>
import fs from 'node:fs';
import pg from 'pg';

const envFile = process.argv[2];
const line = fs.readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
if (!line) throw new Error('No hay DATABASE_URL en el archivo');
const url = line.slice('DATABASE_URL='.length).replace(/^"|"$/g, '');

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('BEGIN');
  const appts = await client.query(
    `DELETE FROM appointments
     WHERE client_name ~ '^(Cliente [A-DXY]|Paralelo [0-9]|Spam Spam|Cancela Yo|Extranjero Prueba|Cliente Manual)$' RETURNING id`,
  );
  const users = await client.query(`DELETE FROM users WHERE email LIKE 'prueba-%@example.test' RETURNING id`);
  await client.query('COMMIT');
  console.log(`Borradas ${appts.rowCount} citas de prueba y ${users.rowCount} cuentas de prueba (con sus negocios).`);
  const counts = await client.query(
    `SELECT (SELECT COUNT(*)::int FROM users) AS users, (SELECT COUNT(*)::int FROM businesses) AS businesses,
            (SELECT COUNT(*)::int FROM appointments) AS appointments`,
  );
  console.log('Quedan:', counts.rows[0]);
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  await client.end();
}
