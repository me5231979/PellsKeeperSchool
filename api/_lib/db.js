import pg from 'pg';

pg.types.setTypeParser(1082, String); // a plain date stays "2027-01-10"; as a moment it could slip a day

let pool;
const getPool = () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  pool ??= new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 4,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 8_000,
    statement_timeout: 8_000,
    allowExitOnIdle: true,
  }).on('error', (e) => console.error('db idle connection', e.code || e.message));
  return pool;
};

export const q = async (text, values) => (await getPool().query(text, values)).rows;

export async function tx(work) {
  const c = await getPool().connect();
  let broken;
  try {
    await c.query("begin; set local lock_timeout = '5s'");
    const out = await work(async (text, values) => (await c.query(text, values)).rows);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch((r) => { broken = r; });
    throw e;
  } finally {
    c.release(broken);
  }
}

export const closeDb = async () => { const p = pool; pool = undefined; await p?.end(); };
