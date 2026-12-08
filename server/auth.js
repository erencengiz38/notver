import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DATABASE_URL, IS_VERCEL, queryOne } from './db.js';

const SECRET_PATH = path.join(DATA_DIR, '.secret');

function getSecret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET.trim();
  if (IS_VERCEL || DATABASE_URL) {
    // Deterministic across all Vercel serverless containers without requiring extra env setup
    const seed = `${DATABASE_URL || ''}:${process.env.BLOB_READ_WRITE_TOKEN || ''}:${
      process.env.TEACHER_PASSWORD || '1234'
    }:notver-caku-v1`;
    return crypto.createHash('sha256').update(seed).digest('hex');
  }
  try {
    if (fs.existsSync(SECRET_PATH)) return fs.readFileSync(SECRET_PATH, 'utf8').trim();
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_PATH, s);
    return s;
  } catch {
    return crypto.createHash('sha256').update('notver-caku-local-fallback').digest('hex');
  }
}

const SECRET = getSecret();
export const COOKIE_NAME = 'notver_session';

export function signToken(payload) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getUserFromToken(token) {
  const payload = verifyToken(token);
  if (!payload?.uid) return null;
  return (
    (await queryOne(
      'SELECT id, order_no, student_no, username, full_name, role, joined_pin, device_lock, last_seen_at FROM users WHERE id = ?',
      [payload.uid]
    )) || null
  );
}

export function extractToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.cookies?.[COOKIE_NAME]) return req.cookies[COOKIE_NAME];
  if (typeof req.query?.token === 'string') return req.query.token;
  return null;
}

export async function requireAuth(req, res, next) {
  try {
    const user = await getUserFromToken(extractToken(req));
    if (!user) return res.status(401).json({ error: 'Giriş yapmanız gerekiyor.' });
    req.user = user;
    next();
  } catch (err) {
    res.status(500).json({ error: err.message || 'Oturum doğrulanamadı.' });
  }
}

export function requireTeacher(req, res, next) {
  if (req.user?.role !== 'teacher') {
    return res.status(403).json({ error: 'Sadece öğretmen erişebilir.' });
  }
  next();
}

export function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(4);
  let out = '';
  for (let i = 0; i < 4; i++) out += chars[bytes[i] % chars.length];
  return `PFT-${out}`;
}

export function generateFileToken() {
  return crypto.randomBytes(16).toString('hex');
}
