import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const IS_VERCEL = Boolean(process.env.VERCEL);
export const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  '';
export const IS_POSTGRES = Boolean(DATABASE_URL);
export const HAS_BLOB_STORAGE = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

// On Vercel without persistent disk, use /tmp for any transient scratch files
export const DATA_DIR = IS_VERCEL ? '/tmp/notver_data' : path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = IS_VERCEL ? '/tmp/notver_uploads' : path.join(ROOT_DIR, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'app.db');

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch {
  // ignore in restricted environments
}

export const PEYZAJ_STUDENTS = [
  { order_no: 11, student_no: '260203008', full_name: 'Elif Nur Demirkol' },
  { order_no: 12, student_no: '260203010', full_name: 'Emine Ebrar Kaya' },
  { order_no: 13, student_no: '260203013', full_name: 'Gizem Yeniay' },
  { order_no: 14, student_no: '260203014', full_name: 'Argeş Yılmaz' },
  { order_no: 15, student_no: '260203015', full_name: 'Misan Alnaiemi' },
  { order_no: 16, student_no: '260203016', full_name: 'Emir Demircan' },
  { order_no: 17, student_no: '260203017', full_name: 'İklim Cennet Adıyeke' },
  { order_no: 18, student_no: '260203018', full_name: 'Erden Akan' },
  { order_no: 19, student_no: '260203020', full_name: 'Mehmet Semih Güven' },
  { order_no: 20, student_no: '260203021', full_name: 'İpek Cebeci' },
  { order_no: 21, student_no: '260203023', full_name: 'Çisem Çağla Yılmaz' },
  { order_no: 22, student_no: '260203024', full_name: 'Ceyda Kesen' },
  { order_no: 23, student_no: '260203025', full_name: 'Ece Yiğitefe' },
  { order_no: 24, student_no: '260203026', full_name: 'Nazike Nisa Baydıllı' },
  { order_no: 25, student_no: '260203027', full_name: 'Nurullah Aslanoğlu' },
  { order_no: 26, student_no: '260203028', full_name: 'Ali Vural' },
  { order_no: 27, student_no: '260203029', full_name: 'Merve Gökkaya' },
  { order_no: 28, student_no: '260203030', full_name: 'Elif Nur Tonbul' },
  { order_no: 29, student_no: '260203031', full_name: 'Berkay Erkoç' },
  { order_no: 30, student_no: '260203033', full_name: 'Merve Arak' },
  { order_no: 31, student_no: '260203034', full_name: 'Derya Karaca' },
  { order_no: 32, student_no: '260203035', full_name: 'Sena Özkaya' },
  { order_no: 33, student_no: '260203036', full_name: 'Ayşe Yaprak Kale' },
  { order_no: 34, student_no: '260203037', full_name: 'Yazel Tilim' },
  { order_no: 35, student_no: '260203038', full_name: 'Aykut Eren Cengiz' },
  { order_no: 36, student_no: '260203040', full_name: 'Muhammet Kayra Eryiğit' },
  { order_no: 37, student_no: '260203041', full_name: 'Nurhayat Çağıran' },
  { order_no: 38, student_no: '260203042', full_name: 'Elif Kardelen Demir' },
  { order_no: 39, student_no: '260203043', full_name: 'Tuluhan Karaaslan' },
  { order_no: 40, student_no: '260203044', full_name: 'Elif Toran' },
  { order_no: 41, student_no: '260203046', full_name: 'Sami Yusuf Güler' },
  { order_no: 42, student_no: '260203048', full_name: 'Hatice Azra Yaman' },
  { order_no: 43, student_no: '260203049', full_name: 'Elif Eylül Arı' },
  { order_no: 44, student_no: '260203066', full_name: 'Ahmet Yüreğil' },
  { order_no: 45, student_no: '260203069', full_name: 'Hakan Canlıoğlu' },
  { order_no: 46, student_no: '260203073', full_name: 'Solmaz Yuniszada' },
  { order_no: 47, student_no: '260203075', full_name: 'Ceylin Azra Aksoy' },
  { order_no: 48, student_no: '260203077', full_name: 'Miraç Duman' },
  { order_no: 49, student_no: '260203078', full_name: 'Kevser Topçu' },
  { order_no: 50, student_no: '260203079', full_name: 'Kerim Talha Uzanlık' },
];

let pgPool = null;
let sqliteDb = null;
let initPromise = null;

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

async function getPgPool() {
  if (pgPool) return pgPool;
  const mod = await import('pg');
  const Pool = mod.Pool || mod.default?.Pool;
  pgPool = new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1')
      ? false
      : { rejectUnauthorized: false },
    max: 5,
  });
  return pgPool;
}

async function getSqliteDb() {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync } = await import('node:sqlite');
  sqliteDb = new DatabaseSync(DB_PATH);
  sqliteDb.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
  `);
  return sqliteDb;
}

export async function queryAll(sql, params = []) {
  await ensureDbReady();
  if (IS_POSTGRES) {
    const pool = await getPgPool();
    const res = await pool.query(toPgSql(sql), params);
    return res.rows;
  }
  const db = await getSqliteDb();
  return db.prepare(sql).all(...params);
}

export async function queryOne(sql, params = []) {
  await ensureDbReady();
  if (IS_POSTGRES) {
    const pool = await getPgPool();
    const res = await pool.query(toPgSql(sql), params);
    return res.rows[0] || null;
  }
  const db = await getSqliteDb();
  return db.prepare(sql).get(...params) || null;
}

export async function execute(sql, params = []) {
  await ensureDbReady();
  if (IS_POSTGRES) {
    const pool = await getPgPool();
    const res = await pool.query(toPgSql(sql), params);
    return { changes: res.rowCount || 0 };
  }
  const db = await getSqliteDb();
  const res = db.prepare(sql).run(...params);
  return { changes: Number(res.changes || 0) };
}

export async function insertAndGetId(sql, params = []) {
  await ensureDbReady();
  if (IS_POSTGRES) {
    const pool = await getPgPool();
    const pgSql = /\bRETURNING\b/i.test(sql) ? toPgSql(sql) : `${toPgSql(sql)} RETURNING id`;
    const res = await pool.query(pgSql, params);
    return Number(res.rows[0]?.id);
  }
  const db = await getSqliteDb();
  const res = db.prepare(sql).run(...params);
  return Number(res.lastInsertRowid);
}

async function initPostgresSchema() {
  const pool = await getPgPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      order_no INTEGER,
      student_no TEXT UNIQUE,
      username TEXT UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
      joined_pin TEXT NOT NULL DEFAULT '',
      device_lock TEXT NOT NULL DEFAULT '',
      last_seen_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS works (
      id SERIAL PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anonymous_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS work_students (
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (work_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS work_files (
      id SERIAL PRIMARY KEY,
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      file_token TEXT NOT NULL UNIQUE,
      stored_name TEXT NOT NULL,
      blob_url TEXT NOT NULL DEFAULT '',
      original_name TEXT NOT NULL,
      anonymous_label TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_ext TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS votes (
      id SERIAL PRIMARY KEY,
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      voter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      score DOUBLE PRECISION NOT NULL CHECK (score >= 0 AND score <= 100),
      updated_at TEXT NOT NULL DEFAULT '',
      UNIQUE(work_id, voter_id)
    );
  `);

  // Safe migrations for existing Postgres schemas
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_pin TEXT NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS device_lock TEXT NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TEXT NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE work_files ADD COLUMN IF NOT EXISTS blob_url TEXT NOT NULL DEFAULT ''`);

  // Seed default settings
  const initialPin = String(crypto.randomInt(100000, 1000000));
  const defaults = [
    ['voting_open', '1'],
    ['voting_pin', initialPin],
    ['session_title', 'Peyzaj Mimarlığı — Güz Dönemi'],
    ['device_lock_enabled', '1'],
    ['olympic_average', '0'],
    ['hide_first_page', '0'],
  ];
  for (const [k, v] of defaults) {
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
      [k, v]
    );
  }

  // Seed teacher + 40 students if empty
  const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM users`);
  if (Number(cntRes.rows[0]?.cnt || 0) === 0) {
    await pool.query(
      `INSERT INTO users (order_no, student_no, username, full_name, role)
       VALUES (NULL, NULL, 'hoca', 'Öğretim Üyesi', 'teacher')
       ON CONFLICT (username) DO NOTHING`
    );
    for (const s of PEYZAJ_STUDENTS) {
      await pool.query(
        `INSERT INTO users (order_no, student_no, username, full_name, role)
         VALUES ($1, $2, NULL, $3, 'student')
         ON CONFLICT (student_no) DO NOTHING`,
        [s.order_no, s.student_no, s.full_name]
      );
    }
  }
}

async function initSqliteSchema() {
  const db = await getSqliteDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no INTEGER,
      student_no TEXT UNIQUE,
      username TEXT UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('teacher', 'student'))
    );

    CREATE TABLE IF NOT EXISTS works (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anonymous_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS work_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      file_token TEXT NOT NULL UNIQUE,
      stored_name TEXT NOT NULL,
      blob_url TEXT NOT NULL DEFAULT '',
      original_name TEXT NOT NULL,
      anonymous_label TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_ext TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      voter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      score REAL NOT NULL CHECK (score >= 0 AND score <= 100),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(work_id, voter_id)
    );

    CREATE TABLE IF NOT EXISTS work_students (
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (work_id, student_id)
    );
  `);

  db.exec(`
    INSERT OR IGNORE INTO work_students (work_id, student_id)
    SELECT id, student_id FROM works;
  `);

  const workCols = db.prepare(`PRAGMA table_info(works)`).all().map((c) => c.name);
  if (!workCols.includes('version')) {
    db.exec(`ALTER TABLE works ADD COLUMN version INTEGER NOT NULL DEFAULT 1`);
  }
  if (!workCols.includes('updated_at')) {
    db.exec(`ALTER TABLE works ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`);
  }

  const userCols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  if (!userCols.includes('joined_pin')) {
    db.exec(`ALTER TABLE users ADD COLUMN joined_pin TEXT NOT NULL DEFAULT ''`);
  }
  if (!userCols.includes('device_lock')) {
    db.exec(`ALTER TABLE users ADD COLUMN device_lock TEXT NOT NULL DEFAULT ''`);
  }
  if (!userCols.includes('last_seen_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN last_seen_at TEXT NOT NULL DEFAULT ''`);
  }

  const fileCols = db.prepare(`PRAGMA table_info(work_files)`).all().map((c) => c.name);
  if (!fileCols.includes('blob_url')) {
    db.exec(`ALTER TABLE work_files ADD COLUMN blob_url TEXT NOT NULL DEFAULT ''`);
  }

  const initialPin = String(crypto.randomInt(100000, 1000000));
  const defaults = [
    ['voting_open', '1'],
    ['voting_pin', initialPin],
    ['session_title', 'Peyzaj Mimarlığı — Güz Dönemi'],
    ['device_lock_enabled', '1'],
    ['olympic_average', '0'],
    ['hide_first_page', '0'],
  ];
  const insSetting = db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`);
  for (const [k, v] of defaults) insSetting.run(k, v);

  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount === 0) {
    db.exec('BEGIN TRANSACTION');
    try {
      db.prepare(
        `INSERT INTO users (order_no, student_no, username, full_name, role)
         VALUES (NULL, NULL, 'hoca', 'Öğretim Üyesi', 'teacher')`
      ).run();

      const ins = db.prepare(
        `INSERT INTO users (order_no, student_no, username, full_name, role)
         VALUES (?, ?, NULL, ?, 'student')`
      );
      for (const s of PEYZAJ_STUDENTS) {
        ins.run(s.order_no, s.student_no, s.full_name);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function ensureDbReady() {
  if (!initPromise) {
    initPromise = (IS_POSTGRES ? initPostgresSchema() : initSqliteSchema()).catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
