import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = process.env.DB_PATH || path.join(dataDir, 'studybuddy.db');
const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// ---- Migrations -------------------------------------------------------------
db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
  name TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

const migrationsDir = path.join(__dirname, '..', 'migrations');
const applied = new Set(db.prepare('SELECT name FROM _migrations').all().map((r) => r.name));
for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
  if (applied.has(file)) continue;
  const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file);
    db.exec('COMMIT');
    console.log(`[db] applied migration ${file}`);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// small helper: new uuid-ish id without extra deps
export function newId() {
  return crypto.randomUUID();
}

export function nowISO() {
  return new Date().toISOString();
}

export const DATA_DIR = dataDir;
export default db;
