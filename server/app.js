import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { del, put } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import {
  HAS_BLOB_STORAGE,
  IS_POSTGRES,
  IS_VERCEL,
  ROOT_DIR,
  UPLOADS_DIR,
  ensureDbReady,
  execute,
  insertAndGetId,
  queryAll,
  queryOne,
} from './db.js';
import {
  COOKIE_NAME,
  extractToken,
  generateCode,
  generateFileToken,
  getUserFromToken,
  requireAuth,
  requireTeacher,
  signToken,
} from './auth.js';
import { parsePptxSlides, readPptxMedia } from './pptxParser.js';
import { convertPptxToPdf, prewarmPptxPdf } from './pptxConverter.js';
import { buildStyledExcelBuffer } from './excelExport.js';
import { generateDemoJpg, generateDemoPdf, generateDemoPptx } from './demoGenerator.js';

const TEACHER_PASSWORD = process.env.TEACHER_PASSWORD || '1234';
const ALLOWED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.pptx']);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safe = ALLOWED_EXTS.has(ext) ? ext : '.pdf';
    cb(null, `w_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safe}`);
  },
});

const uploadFileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ALLOWED_EXTS.has(ext)) return cb(null, true);
  cb(new Error('Sadece PDF, JPG, JPEG ve PPTX dosyaları yüklenebilir.'));
};

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 35 * 1024 * 1024, files: 10 },
  fileFilter: uploadFileFilter,
});

function mimeForExt(ext) {
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.pptx') {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  return 'image/jpeg';
}

function round2(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return null;
  return Math.round(Number(n) * 100) / 100;
}

function nowIso() {
  return new Date().toISOString();
}

function generateVotingPin() {
  return String(crypto.randomInt(100000, 1000000));
}

async function getSetting(key) {
  const row = await queryOne('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : null;
}

async function setSetting(key, value) {
  await execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, String(value)]
  );
}

async function isVotingOpen() {
  const val = await getSetting('voting_open');
  return val === null || val === '1';
}

async function getVotingPin() {
  const val = await getSetting('voting_pin');
  if (val) return val;
  const fresh = generateVotingPin();
  await setSetting('voting_pin', fresh);
  return fresh;
}

async function getSessionTitle() {
  const val = await getSetting('session_title');
  return val?.trim() || 'Peyzaj Mimarlığı — Güz Dönemi';
}

async function isDeviceLockEnabled() {
  const val = await getSetting('device_lock_enabled');
  return val === null || val === '1';
}

async function isOlympicAverage() {
  return (await getSetting('olympic_average')) === '1';
}

async function isHideFirstPage() {
  return (await getSetting('hide_first_page')) === '1';
}

function extractDeviceId(req) {
  const raw = req.headers['x-device-id'] || req.body?.device_id || '';
  return String(raw).trim().slice(0, 128);
}

function computeAverage(scores, olympic) {
  if (!scores || scores.length === 0) return null;
  const nums = scores.map((s) => Number(s)).filter((n) => !Number.isNaN(n));
  if (nums.length === 0) return null;
  if (olympic && nums.length >= 3) {
    const sorted = [...nums].sort((a, b) => a - b);
    const trimmed = sorted.slice(1, sorted.length - 1);
    return round2(trimmed.reduce((sum, x) => sum + x, 0) / trimmed.length);
  }
  return round2(nums.reduce((sum, x) => sum + x, 0) / nums.length);
}

function detectSuspiciousVoter(scores) {
  if (!scores || scores.length < 5) return null;
  const nums = scores.map((s) => Number(s));
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const avg = round2(nums.reduce((a, b) => a + b, 0) / nums.length);

  if (min === max) {
    return { reason: `Verdiği ${nums.length} oyun tamamı aynı (${min} puan)` };
  }
  if (avg !== null && avg <= 25) {
    return { reason: `Verdiği ${nums.length} oyun ortalaması aşırı düşük (${avg})` };
  }
  const extremeCount = nums.filter((n) => n <= 10 || n >= 99).length;
  if (extremeCount / nums.length >= 0.8) {
    return {
      reason: `Oyların %${Math.round((extremeCount / nums.length) * 100)}'i uç değerde (0–10 veya 99–100)`,
    };
  }
  return null;
}

function scoreToLetterServer(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '-';
  const s = Number(val);
  if (s >= 96) return 'A1';
  if (s >= 93) return 'A2';
  if (s >= 90) return 'A3';
  if (s >= 86) return 'B1';
  if (s >= 80) return 'B2';
  if (s >= 75) return 'B3';
  if (s >= 70) return 'C1';
  if (s >= 65) return 'C2';
  if (s >= 60) return 'C3';
  return 'F3';
}

function setCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_VERCEL,
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

function blindOrder(workId, voterId) {
  return crypto
    .createHash('sha256')
    .update(`${workId}:${voterId}:caku`)
    .digest('hex')
    .slice(0, 8);
}

async function cleanupStoredFiles(fileRows) {
  for (const f of fileRows) {
    if (f.blob_url && HAS_BLOB_STORAGE && !String(f.stored_name || '').startsWith('demo_')) {
      try {
        await del(f.blob_url);
      } catch {
        // ignore blob delete errors
      }
    }
    if (f.stored_name && !String(f.stored_name).startsWith('demo_')) {
      const p = path.join(UPLOADS_DIR, f.stored_name);
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    }
  }
}

export function createApp({ broadcast = () => {}, getWsOnlineIds = () => [] } = {}) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(cors({ origin: true, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  // Ensure DB schema & baseline data exist before handling API requests
  app.use('/api', async (_req, res, next) => {
    try {
      await ensureDbReady();
      next();
    } catch (err) {
      res.status(500).json({ error: `Veritabanı bağlantısı kurulamadı: ${err.message}` });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      vercel: IS_VERCEL,
      postgres: IS_POSTGRES,
      blobStorage: HAS_BLOB_STORAGE,
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      blobUploads: HAS_BLOB_STORAGE,
      realtimeMode: IS_VERCEL ? 'poll' : 'ws',
    });
  });

  // ============================
  // AUTH (1 TEACHER + 1 STUDENT)
  // ============================

  app.post('/api/login/teacher', async (req, res) => {
    try {
      const { username, password } = req.body || {};
      const u = String(username || '').trim().toLowerCase();
      const p = String(password || '').trim();

      const validUser = u === 'hoca' || u === 'hoca@karatekin.edu.tr';
      const validPass = p === TEACHER_PASSWORD || p === 'hoca123';
      if (!validUser || !validPass) {
        return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı. (hoca / 1234)' });
      }

      const teacher = await queryOne(`SELECT * FROM users WHERE role = 'teacher' LIMIT 1`);
      const token = signToken({ uid: teacher.id, role: 'teacher' });
      setCookie(res, token);
      res.json({ token, user: teacher });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/login/student', async (req, res) => {
    try {
      const cleanNo = String(req.body?.student_no || '').trim();
      if (!cleanNo) return res.status(400).json({ error: 'Öğrenci numaranızı girin.' });

      const student = await queryOne(
        `SELECT * FROM users WHERE student_no = ? AND role = 'student' LIMIT 1`,
        [cleanNo]
      );
      if (!student) {
        return res
          .status(404)
          .json({ error: 'Bu öğrenci numarası kayıtlı sınıf listesinde bulunamadı.' });
      }

      const deviceId = extractDeviceId(req);
      const currentPin = await getVotingPin();
      if (
        (await isDeviceLockEnabled()) &&
        student.joined_pin === currentPin &&
        student.device_lock &&
        deviceId &&
        student.device_lock !== deviceId
      ) {
        return res.status(403).json({
          error:
            'Bu öğrenci numarası şu anda başka bir cihazda kilitli. Cihaz değiştirdiyseniz öğretmeninizden cihaz kilidini açmasını isteyin.',
        });
      }

      await execute('UPDATE users SET last_seen_at = ? WHERE id = ?', [nowIso(), student.id]);
      const token = signToken({ uid: student.id, role: 'student' });
      setCookie(res, token);
      res.json({ token, user: student });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/logout', async (req, res) => {
    try {
      const user = await getUserFromToken(extractToken(req));
      const deviceId = extractDeviceId(req);
      if (user && user.role === 'student') {
        const canClear = !user.device_lock || !deviceId || user.device_lock === deviceId;
        if (canClear) {
          await execute(
            `UPDATE users SET joined_pin = '', device_lock = '', last_seen_at = '' WHERE id = ?`,
            [user.id]
          );
          broadcast('presence');
        }
      }
      res.clearCookie(COOKIE_NAME);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ============================
  // TEACHER DASHBOARD BUILDER
  // ============================

  async function buildTeacherState() {
    const [
      votingOpen,
      votingPin,
      sessionTitle,
      deviceLockEnabled,
      olympicAverage,
      hideFirstPage,
      students,
      works,
      files,
      votes,
      workStudentLinks,
    ] = await Promise.all([
      isVotingOpen(),
      getVotingPin(),
      getSessionTitle(),
      isDeviceLockEnabled(),
      isOlympicAverage(),
      isHideFirstPage(),
      queryAll(
        `SELECT id, order_no, student_no, full_name, joined_pin, device_lock, last_seen_at
         FROM users WHERE role = 'student' ORDER BY order_no ASC, student_no ASC`
      ),
      queryAll(
        `SELECT w.*, u.full_name AS student_name, u.student_no, u.order_no
         FROM works w JOIN users u ON u.id = w.student_id
         ORDER BY w.id DESC`
      ),
      queryAll(`SELECT * FROM work_files ORDER BY sort_order ASC`),
      queryAll(
        `SELECT v.*,
                vu.full_name AS voter_name, vu.student_no AS voter_no,
                w.anonymous_code, w.title AS work_title, w.student_id AS owner_id,
                ou.full_name AS owner_name, ou.student_no AS owner_no
         FROM votes v
         JOIN users vu ON vu.id = v.voter_id
         JOIN works w ON w.id = v.work_id
         JOIN users ou ON ou.id = w.student_id
         ORDER BY v.updated_at DESC, v.id DESC`
      ),
      queryAll(
        `SELECT ws.work_id, u.id, u.order_no, u.student_no, u.full_name
         FROM work_students ws
         JOIN users u ON u.id = ws.student_id
         ORDER BY u.order_no ASC, u.student_no ASC`
      ),
    ]);

    const wsOnlineSet = new Set(getWsOnlineIds());
    const cutoffMs = Date.now() - 90 * 1000;

    const filesByWork = new Map();
    for (const f of files) {
      if (!filesByWork.has(f.work_id)) filesByWork.set(f.work_id, []);
      filesByWork.get(f.work_id).push(f);
    }

    const ownersByWork = new Map();
    for (const row of workStudentLinks) {
      if (!ownersByWork.has(row.work_id)) ownersByWork.set(row.work_id, []);
      ownersByWork.get(row.work_id).push({
        id: row.id,
        order_no: row.order_no,
        student_no: row.student_no,
        full_name: row.full_name,
      });
    }

    const votesByWork = new Map();
    const votesByVoter = new Map();
    const voterScoresMap = new Map();
    for (const v of votes) {
      if (!votesByWork.has(v.work_id)) votesByWork.set(v.work_id, []);
      votesByWork.get(v.work_id).push(v);
      votesByVoter.set(v.voter_id, (votesByVoter.get(v.voter_id) || 0) + 1);
      if (!voterScoresMap.has(v.voter_id)) voterScoresMap.set(v.voter_id, []);
      voterScoresMap.get(v.voter_id).push(Number(v.score));
    }

    const workList = works.map((w) => {
      const owners = ownersByWork.get(w.id) || [
        { id: w.student_id, order_no: w.order_no, student_no: w.student_no, full_name: w.student_name },
      ];
      const wVotes = votesByWork.get(w.id) || [];
      const avg = computeAverage(
        wVotes.map((x) => Number(x.score)),
        olympicAverage
      );
      const workExpectedPeers = Math.max(0, students.length - owners.length);
      return {
        id: w.id,
        student_id: w.student_id,
        student_name: owners.map((o) => o.full_name).join(', '),
        student_no: owners.map((o) => o.student_no).join(', '),
        order_no: owners[0]?.order_no ?? w.order_no,
        owners,
        isGroup: owners.length > 1,
        anonymous_code: w.anonymous_code,
        title: w.title,
        version: w.version || 1,
        created_at: w.created_at,
        updated_at: w.updated_at || w.created_at,
        files: filesByWork.get(w.id) || [],
        voteCount: wVotes.length,
        expectedPeers: workExpectedPeers,
        remainingPeers: Math.max(0, workExpectedPeers - wVotes.length),
        average: avg,
      };
    });

    const worksByStudent = new Map();
    for (const w of workList) {
      for (const owner of w.owners) {
        if (!worksByStudent.has(owner.id)) worksByStudent.set(owner.id, []);
        worksByStudent.get(owner.id).push(w);
      }
    }

    let totalPossibleVotes = 0;
    let totalCastVotes = 0;

    const studentRows = students.map((st) => {
      const myWorks = worksByStudent.get(st.id) || [];
      const targetToVote = workList.length - myWorks.length;
      const votedCount = votesByVoter.get(st.id) || 0;
      const remainingToVote = Math.max(0, targetToVote - votedCount);

      totalPossibleVotes += targetToVote;
      totalCastVotes += votedCount;

      const scored = myWorks.filter((w) => w.average !== null);
      const generalAverage =
        scored.length > 0
          ? round2(scored.reduce((s, w) => s + w.average, 0) / scored.length)
          : null;

      const givenScores = voterScoresMap.get(st.id) || [];
      const givenAverage = computeAverage(givenScores, false);
      const suspiciousVoter = detectSuspiciousVoter(givenScores);
      const lastSeenMs = st.last_seen_at ? Date.parse(st.last_seen_at) : 0;
      const isOnline = wsOnlineSet.has(st.id) || (Boolean(lastSeenMs) && lastSeenMs >= cutoffMs);

      return {
        id: st.id,
        order_no: st.order_no,
        student_no: st.student_no,
        full_name: st.full_name,
        isOnline,
        hasJoinedPin: st.joined_pin === votingPin,
        isDeviceLocked: Boolean(st.device_lock && st.joined_pin === votingPin),
        givenAverage,
        suspiciousVoter,
        works: myWorks.map((w) => ({
          id: w.id,
          anonymous_code: w.anonymous_code,
          title: w.title,
          average: w.average,
          voteCount: w.voteCount,
          expectedPeers: w.expectedPeers,
        })),
        generalAverage,
        votedCount,
        targetToVote,
        remainingToVote,
      };
    });

    const joinedCount = studentRows.filter((s) => s.hasJoinedPin).length;
    const onlineCount = studentRows.filter((s) => s.isOnline).length;
    const suspiciousCount = studentRows.filter((s) => s.suspiciousVoter !== null).length;
    const lockedCount = studentRows.filter((s) => s.isDeviceLocked).length;
    const validAvgs = studentRows.map((s) => s.generalAverage).filter((v) => v !== null);
    const classAverage =
      validAvgs.length > 0
        ? round2(validAvgs.reduce((a, b) => a + b, 0) / validAvgs.length)
        : null;

    return {
      votingOpen,
      votingPin,
      sessionTitle,
      deviceLockEnabled,
      olympicAverage,
      hideFirstPage,
      joinedCount,
      lockedCount,
      suspiciousCount,
      onlineCount,
      totalStudents: students.length,
      totalWorks: workList.length,
      totalCastVotes,
      totalPossibleVotes,
      classAverage,
      students: studentRows,
      works: workList,
      votes: votes.map((v) => {
        const owners = ownersByWork.get(v.work_id) || [
          { id: v.owner_id, full_name: v.owner_name, student_no: v.owner_no },
        ];
        return {
          id: v.id,
          work_id: v.work_id,
          voter_id: v.voter_id,
          owner_id: v.owner_id,
          owner_ids: owners.map((o) => o.id),
          voter_name: v.voter_name,
          voter_no: v.voter_no,
          owner_name: owners.map((o) => o.full_name).join(', '),
          owner_no: owners.map((o) => o.student_no).join(', '),
          anonymous_code: v.anonymous_code,
          work_title: v.work_title,
          score: round2(v.score),
          updated_at: v.updated_at,
        };
      }),
    };
  }

  // ============================
  // TEACHER API
  // ============================

  app.get('/api/teacher/dashboard', requireAuth, requireTeacher, async (_req, res) => {
    try {
      res.json(await buildTeacherState());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/voting', requireAuth, requireTeacher, async (req, res) => {
    try {
      const open = req.body?.votingOpen ? '1' : '0';
      await setSetting('voting_open', open);
      broadcast('voting');
      res.json({ votingOpen: open === '1' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/pin', requireAuth, requireTeacher, async (req, res) => {
    try {
      const customRaw =
        req.body?.pin !== undefined ? String(req.body.pin).replace(/\s+/g, '').trim() : '';
      let nextPin = '';
      if (customRaw) {
        if (!/^[0-9]{4,8}$/.test(customRaw)) {
          return res
            .status(400)
            .json({ error: 'Oylama numarası 4 ile 8 hane arasında rakamlardan oluşmalıdır.' });
        }
        nextPin = customRaw;
      } else {
        const prev = await getVotingPin();
        nextPin = generateVotingPin();
        while (nextPin === prev) nextPin = generateVotingPin();
      }

      await setSetting('voting_pin', nextPin);
      await execute(`UPDATE users SET joined_pin = '', device_lock = '' WHERE role = 'student'`);
      broadcast('pin_changed');
      res.json({ votingPin: nextPin });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/settings', requireAuth, requireTeacher, async (req, res) => {
    try {
      const { deviceLockEnabled, olympicAverage, hideFirstPage } = req.body || {};
      if (typeof deviceLockEnabled === 'boolean') {
        await setSetting('device_lock_enabled', deviceLockEnabled ? '1' : '0');
      }
      if (typeof olympicAverage === 'boolean') {
        await setSetting('olympic_average', olympicAverage ? '1' : '0');
      }
      if (typeof hideFirstPage === 'boolean') {
        await setSetting('hide_first_page', hideFirstPage ? '1' : '0');
      }
      broadcast('settings_updated');
      res.json({
        deviceLockEnabled: await isDeviceLockEnabled(),
        olympicAverage: await isOlympicAverage(),
        hideFirstPage: await isHideFirstPage(),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/session-title', requireAuth, requireTeacher, async (req, res) => {
    try {
      const title = String(req.body?.title || '').trim();
      if (!title) {
        return res.status(400).json({ error: 'Genel ders / ödev adı boş bırakılamaz.' });
      }
      const cleanTitle = title.slice(0, 120);
      await setSetting('session_title', cleanTitle);
      broadcast('session_updated');
      res.json({ sessionTitle: cleanTitle });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Direct client-to-Vercel-Blob signed upload handler (bypasses 4.5MB serverless body limit!)
  app.post('/api/teacher/blob-upload', async (req, res) => {
    try {
      const jsonResponse = await handleUpload({
        body: req.body,
        request: req,
        onBeforeGenerateToken: async () => {
          const user = await getUserFromToken(extractToken(req));
          if (!user || user.role !== 'teacher') {
            throw new Error('Sadece öğretmen dosya yükleyebilir.');
          }
          return {
            allowedContentTypes: [
              'application/pdf',
              'image/jpeg',
              'image/jpg',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            ],
            maximumSizeInBytes: 35 * 1024 * 1024,
            addRandomSuffix: true,
          };
        },
      });
      res.json(jsonResponse);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Blob yükleme izni alınamadı.' });
    }
  });

  function parseOptionalMultipart(req, res, next) {
    if (req.is('multipart/form-data')) {
      return upload.array('files', 10)(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message });
        next();
      });
    }
    next();
  }

  async function saveWorkFilesList(workId, localFiles, blobFiles) {
    const items = [];
    if (Array.isArray(blobFiles) && blobFiles.length > 0) {
      blobFiles.forEach((bf, idx) => {
        const orig = String(bf.original_name || 'dosya.pdf');
        const ext = path.extname(orig).toLowerCase() || '.pdf';
        const label =
          ext === '.pdf'
            ? `Belge ${idx + 1} (.pdf)`
            : ext === '.pptx'
            ? `Sunum ${idx + 1} (.pptx)`
            : `Görsel ${idx + 1} (${ext})`;
        items.push({
          stored_name: String(bf.pathname || `blob_${Date.now()}_${idx}${ext}`),
          blob_url: String(bf.url || ''),
          original_name: orig,
          label,
          mime_type: String(bf.mime_type || mimeForExt(ext)),
          file_ext: ext,
          size_bytes: Number(bf.size_bytes || 0),
          sort_order: idx,
        });
      });
    } else if (Array.isArray(localFiles) && localFiles.length > 0) {
      localFiles.forEach((f, idx) => {
        const ext = path.extname(f.originalname || '').toLowerCase() || '.pdf';
        const label =
          ext === '.pdf'
            ? `Belge ${idx + 1} (.pdf)`
            : ext === '.pptx'
            ? `Sunum ${idx + 1} (.pptx)`
            : `Görsel ${idx + 1} (${ext})`;
        items.push({
          stored_name: f.filename,
          blob_url: '',
          original_name: f.originalname,
          label,
          mime_type: mimeForExt(ext),
          file_ext: ext,
          size_bytes: f.size,
          sort_order: idx,
        });
      });
    }

    for (const item of items) {
      await execute(
        `INSERT INTO work_files (work_id, file_token, stored_name, blob_url, original_name, anonymous_label, mime_type, file_ext, size_bytes, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workId,
          generateFileToken(),
          item.stored_name,
          item.blob_url,
          item.original_name,
          item.label,
          item.mime_type,
          item.file_ext,
          item.size_bytes,
          item.sort_order,
        ]
      );
    }
  }

  app.post(
    '/api/teacher/works',
    requireAuth,
    requireTeacher,
    parseOptionalMultipart,
    async (req, res) => {
      const localFiles = req.files || [];
      const blobFiles = Array.isArray(req.body?.blob_files) ? req.body.blob_files : [];

      const cleanupLocal = () => {
        for (const f of localFiles) {
          const p = path.join(UPLOADS_DIR, f.filename);
          if (fs.existsSync(p)) {
            try {
              fs.unlinkSync(p);
            } catch {
              // ignore
            }
          }
        }
      };

      try {
        if (localFiles.length === 0 && blobFiles.length === 0) {
          return res
            .status(400)
            .json({ error: 'En az bir PDF, JPG, JPEG veya PPTX dosyası seçin.' });
        }

        let rawIds = [];
        if (req.body?.student_ids) {
          const parsed =
            typeof req.body.student_ids === 'string'
              ? JSON.parse(req.body.student_ids)
              : req.body.student_ids;
          if (Array.isArray(parsed)) rawIds = parsed.map((x) => Number(x)).filter(Boolean);
        }
        if (rawIds.length === 0 && req.body?.student_id) {
          const single = Number(req.body.student_id);
          if (single) rawIds = [single];
        }
        const uniqueIds = Array.from(new Set(rawIds));
        if (uniqueIds.length === 0) {
          cleanupLocal();
          return res.status(400).json({ error: 'En az bir öğrenci seçin.' });
        }

        const validStudents = [];
        for (const sid of uniqueIds) {
          const st = await queryOne(
            `SELECT id, full_name FROM users WHERE id = ? AND role = 'student'`,
            [sid]
          );
          if (st) validStudents.push(st);
        }
        if (validStudents.length === 0) {
          cleanupLocal();
          return res.status(400).json({ error: 'Geçerli öğrenci bulunamadı.' });
        }

        const primaryId = validStudents[0].id;
        const cntRow = await queryOne(
          'SELECT COUNT(*) AS cnt FROM work_students WHERE student_id = ?',
          [primaryId]
        );
        const existingCount = Number(cntRow?.cnt || 0);
        const title = String(req.body?.title || '').trim() || `Ödev ${existingCount + 1}`;

        let code = generateCode();
        while (await queryOne('SELECT id FROM works WHERE anonymous_code = ?', [code])) {
          code = generateCode();
        }

        const ts = nowIso();
        const workId = await insertAndGetId(
          `INSERT INTO works (student_id, anonymous_code, title, version, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`,
          [primaryId, code, title, ts, ts]
        );

        for (const st of validStudents) {
          await execute(
            `INSERT INTO work_students (work_id, student_id) VALUES (?, ?) ON CONFLICT DO NOTHING`,
            [workId, st.id]
          );
        }

        await saveWorkFilesList(workId, localFiles, blobFiles);

        if (!IS_VERCEL) {
          for (const f of localFiles) {
            if (path.extname(f.originalname || '').toLowerCase() === '.pptx') {
              prewarmPptxPdf(path.join(UPLOADS_DIR, f.filename));
            }
          }
        }

        broadcast('work_added');
        res.status(201).json({
          ok: true,
          anonymous_code: code,
          ownerCount: validStudents.length,
          message:
            validStudents.length > 1
              ? `${validStudents.length} kişilik grup ödevi ${code} koduyla yüklendi.`
              : `Ödev ${code} koduyla yüklendi.`,
        });
      } catch (e) {
        cleanupLocal();
        res.status(500).json({ error: e.message || 'Yükleme başarısız.' });
      }
    }
  );

  app.put(
    '/api/teacher/works/:id',
    requireAuth,
    requireTeacher,
    parseOptionalMultipart,
    async (req, res) => {
      const workId = Number(req.params.id);
      const localFiles = req.files || [];
      const blobFiles = Array.isArray(req.body?.blob_files) ? req.body.blob_files : [];

      const cleanupLocal = () => {
        for (const f of localFiles) {
          const p = path.join(UPLOADS_DIR, f.filename);
          if (fs.existsSync(p)) {
            try {
              fs.unlinkSync(p);
            } catch {
              // ignore
            }
          }
        }
      };

      try {
        const existing = await queryOne('SELECT * FROM works WHERE id = ?', [workId]);
        if (!existing) {
          cleanupLocal();
          return res.status(404).json({ error: 'Ödev bulunamadı.' });
        }

        const nextTitle = String(req.body?.title || '').trim() || existing.title;
        const confirmReset =
          req.body?.confirm_reset_votes === true ||
          String(req.body?.confirm_reset_votes || '') === 'true';

        const votingOpen = await isVotingOpen();
        const vcRow = await queryOne('SELECT COUNT(*) AS cnt FROM votes WHERE work_id = ?', [
          workId,
        ]);
        const voteCount = Number(vcRow?.cnt || 0);

        if ((votingOpen || voteCount > 0) && !confirmReset) {
          cleanupLocal();
          return res.status(409).json({
            requiresResetConfirm: true,
            votingOpen,
            voteCount,
            error: votingOpen
              ? `Oylama aktifken ödev doğrudan güncellenemez. Güncellerseniz mevcut ${voteCount} oy sıfırlanır ve ödevin yeni hali tüm öğrencilere tekrar düşer.`
              : `Bu ödeve verilmiş ${voteCount} oy bulunuyor. Güncellerseniz bu oylar sıfırlanır ve ödev tekrar puanlamaya açılır.`,
          });
        }

        const replacingFiles = localFiles.length > 0 || blobFiles.length > 0;
        const oldFiles = replacingFiles
          ? await queryAll('SELECT stored_name, blob_url FROM work_files WHERE work_id = ?', [
              workId,
            ])
          : [];

        const nextVersion = Number(existing.version || 1) + 1;
        const delRes = await execute('DELETE FROM votes WHERE work_id = ?', [workId]);
        const deletedVotes = delRes.changes;

        await execute('UPDATE works SET title = ?, version = ?, updated_at = ? WHERE id = ?', [
          nextTitle,
          nextVersion,
          nowIso(),
          workId,
        ]);

        if (replacingFiles) {
          await execute('DELETE FROM work_files WHERE work_id = ?', [workId]);
          await saveWorkFilesList(workId, localFiles, blobFiles);
          await cleanupStoredFiles(oldFiles);

          if (!IS_VERCEL) {
            for (const f of localFiles) {
              if (path.extname(f.originalname || '').toLowerCase() === '.pptx') {
                prewarmPptxPdf(path.join(UPLOADS_DIR, f.filename));
              }
            }
          }
        }

        broadcast('work_updated');
        res.json({
          ok: true,
          version: nextVersion,
          resetVotesCount: deletedVotes,
          message: `${existing.anonymous_code} güncellendi (v${nextVersion}). ${
            deletedVotes > 0 ? `${deletedVotes} mevcut oy sıfırlandı; ` : ''
          }yeni hali öğrencilerin karşısına tekrar düştü.`,
        });
      } catch (e) {
        cleanupLocal();
        res.status(500).json({ error: e.message || 'Güncelleme başarısız.' });
      }
    }
  );

  // ============================
  // TEACHER STUDENT MANAGEMENT
  // ============================

  app.post('/api/teacher/students', requireAuth, requireTeacher, async (req, res) => {
    try {
      const fullName = String(req.body?.full_name || '').trim();
      const studentNo = String(req.body?.student_no || '').trim();
      const orderNoRaw = req.body?.order_no;

      if (!fullName || !studentNo) {
        return res.status(400).json({ error: 'Öğrenci numarası ve ad soyad zorunludur.' });
      }

      const dup = await queryOne('SELECT id FROM users WHERE student_no = ?', [studentNo]);
      if (dup) {
        return res.status(409).json({ error: `${studentNo} numaralı öğrenci zaten kayıtlı.` });
      }

      let nextOrder;
      if (orderNoRaw !== undefined && orderNoRaw !== null && String(orderNoRaw).trim() !== '') {
        nextOrder = Number(orderNoRaw);
      } else {
        const nxtRow = await queryOne(
          `SELECT COALESCE(MAX(order_no), 0) + 1 AS nxt FROM users WHERE role = 'student'`
        );
        nextOrder = Number(nxtRow?.nxt || 1);
      }

      const id = await insertAndGetId(
        `INSERT INTO users (order_no, student_no, username, full_name, role)
         VALUES (?, ?, NULL, ?, 'student')`,
        [nextOrder, studentNo, fullName]
      );
      const student = await queryOne('SELECT * FROM users WHERE id = ?', [id]);
      broadcast('students_updated');
      res.status(201).json({ ok: true, student });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put('/api/teacher/students/:id', requireAuth, requireTeacher, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await queryOne(`SELECT * FROM users WHERE id = ? AND role = 'student'`, [
        id,
      ]);
      if (!existing) return res.status(404).json({ error: 'Öğrenci bulunamadı.' });

      const fullName = String(req.body?.full_name || '').trim();
      const studentNo = String(req.body?.student_no || '').trim();
      const orderNo =
        req.body?.order_no !== undefined && String(req.body.order_no).trim() !== ''
          ? Number(req.body.order_no)
          : existing.order_no;

      if (!fullName || !studentNo) {
        return res.status(400).json({ error: 'Öğrenci numarası ve ad soyad zorunludur.' });
      }

      const dup = await queryOne('SELECT id FROM users WHERE student_no = ? AND id != ?', [
        studentNo,
        id,
      ]);
      if (dup) {
        return res.status(409).json({ error: `${studentNo} numarası başka bir öğrencide kayıtlı.` });
      }

      await execute('UPDATE users SET order_no = ?, student_no = ?, full_name = ? WHERE id = ?', [
        orderNo,
        studentNo,
        fullName,
        id,
      ]);
      broadcast('students_updated');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/students/unlock-all', requireAuth, requireTeacher, async (_req, res) => {
    try {
      await execute(`UPDATE users SET device_lock = '', joined_pin = '' WHERE role = 'student'`);
      broadcast('students_updated');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/students/:id/unlock', requireAuth, requireTeacher, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await queryOne(
        `SELECT id, full_name FROM users WHERE id = ? AND role = 'student'`,
        [id]
      );
      if (!existing) return res.status(404).json({ error: 'Öğrenci bulunamadı.' });
      await execute(`UPDATE users SET device_lock = '', joined_pin = '' WHERE id = ?`, [id]);
      broadcast('students_updated');
      res.json({ ok: true, message: `${existing.full_name} için cihaz kilidi açıldı.` });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/teacher/students/:id/votes', requireAuth, requireTeacher, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await queryOne(
        `SELECT id, full_name FROM users WHERE id = ? AND role = 'student'`,
        [id]
      );
      if (!existing) return res.status(404).json({ error: 'Öğrenci bulunamadı.' });
      const delRes = await execute('DELETE FROM votes WHERE voter_id = ?', [id]);
      broadcast('vote_updated');
      res.json({
        ok: true,
        deleted: delRes.changes,
        message: `${existing.full_name} öğrencisinin verdiği ${delRes.changes} oy silindi.`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/teacher/students/:id', requireAuth, requireTeacher, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const existing = await queryOne(`SELECT * FROM users WHERE id = ? AND role = 'student'`, [
        id,
      ]);
      if (!existing) return res.status(404).json({ error: 'Öğrenci bulunamadı.' });

      const primaryWorks = await queryAll('SELECT id FROM works WHERE student_id = ?', [id]);
      for (const w of primaryWorks) {
        const other = await queryOne(
          'SELECT student_id FROM work_students WHERE work_id = ? AND student_id != ? LIMIT 1',
          [w.id, id]
        );
        if (other) {
          await execute('UPDATE works SET student_id = ? WHERE id = ?', [other.student_id, w.id]);
        }
      }

      const files = await queryAll(
        `SELECT wf.stored_name, wf.blob_url FROM work_files wf JOIN works w ON w.id = wf.work_id WHERE w.student_id = ?`,
        [id]
      );
      await execute('DELETE FROM users WHERE id = ?', [id]);
      await cleanupStoredFiles(files);

      broadcast('students_updated');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/teacher/works/:id', requireAuth, requireTeacher, async (req, res) => {
    try {
      const workId = Number(req.params.id);
      const files = await queryAll(
        'SELECT stored_name, blob_url FROM work_files WHERE work_id = ?',
        [workId]
      );
      await execute('DELETE FROM works WHERE id = ?', [workId]);
      await cleanupStoredFiles(files);
      broadcast('work_deleted');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/teacher/works', requireAuth, requireTeacher, async (_req, res) => {
    try {
      const files = await queryAll('SELECT stored_name, blob_url FROM work_files');
      await execute('DELETE FROM votes');
      await execute('DELETE FROM work_files');
      await execute('DELETE FROM work_students');
      await execute('DELETE FROM works');
      await cleanupStoredFiles(files);
      broadcast('work_deleted');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/teacher/demo-seed', requireAuth, requireTeacher, async (req, res) => {
    try {
      const fileType = ['pdf', 'jpg', 'pptx', 'mixed'].includes(req.body?.fileType)
        ? req.body.fileType
        : 'pdf';
      const perStudent = Math.min(3, Math.max(1, Number(req.body?.perStudent || 1)));

      const students = await queryAll(
        `SELECT id, order_no, full_name FROM users WHERE role = 'student' ORDER BY order_no ASC`
      );

      const demoTitles = [
        'Kent Parkı Konsept Paftası',
        '1/500 Bitkilendirme Planı',
        'Tatlıçay Ekolojik Koridoru',
        'Yağmur Bahçesi Tasarımı',
        'Kampüs Giriş Meydanı',
        'Seyir Terası ve Sirkülasyon',
      ];

      async function prepareDemoAsset(fn, generator, mimeType) {
        const fp = path.join(UPLOADS_DIR, fn);
        if (!fs.existsSync(fp)) await generator(fp);
        const buf = fs.readFileSync(fp);
        let blobUrl = '';
        if (HAS_BLOB_STORAGE) {
          const cachedKey = `demo_blob_url_${fn}`;
          const existingUrl = await getSetting(cachedKey);
          if (existingUrl) {
            blobUrl = existingUrl;
          } else {
            const uploaded = await put(`demo/${fn}`, buf, {
              access: 'public',
              contentType: mimeType,
              addRandomSuffix: true,
            });
            blobUrl = uploaded.url;
            await setSetting(cachedKey, blobUrl);
          }
        }
        return { stored_name: fn, size: buf.length, blob_url: blobUrl };
      }

      const needJpg = fileType === 'jpg' || fileType === 'mixed';
      const needPdf = fileType === 'pdf' || fileType === 'mixed';
      const needPptx = fileType === 'pptx' || fileType === 'mixed';

      const jpgPool = [];
      if (needJpg) {
        for (let i = 1; i <= 3; i++) {
          jpgPool.push(
            await prepareDemoAsset(`demo_pafta_${i}.jpg`, (fp) => generateDemoJpg(fp, i * 19 + 5), 'image/jpeg')
          );
        }
      }
      const pdfPool = [];
      if (needPdf) {
        for (let i = 1; i <= 2; i++) {
          pdfPool.push(
            await prepareDemoAsset(
              `demo_rapor_${i}.pdf`,
              (fp) => generateDemoPdf(fp, demoTitles[i - 1]),
              'application/pdf'
            )
          );
        }
      }
      const pptxPool = [];
      if (needPptx) {
        for (let i = 1; i <= 2; i++) {
          pptxPool.push(
            await prepareDemoAsset(
              `demo_sunum_${i}.pptx`,
              (fp) => generateDemoPptx(fp, demoTitles[i + 2]),
              'application/vnd.openxmlformats-officedocument.presentationml.presentation'
            )
          );
        }
      }

      let created = 0;
      const ts = nowIso();
      for (let sIdx = 0; sIdx < students.length; sIdx++) {
        const st = students[sIdx];
        for (let k = 0; k < perStudent; k++) {
          let code = generateCode();
          while (await queryOne('SELECT id FROM works WHERE anonymous_code = ?', [code])) {
            code = generateCode();
          }
          const title =
            demoTitles[(sIdx + k) % demoTitles.length] + (perStudent > 1 ? ` — ${k + 1}` : '');
          const workId = await insertAndGetId(
            `INSERT INTO works (student_id, anonymous_code, title, version, created_at, updated_at)
             VALUES (?, ?, ?, 1, ?, ?)`,
            [st.id, code, title, ts, ts]
          );
          await execute(
            `INSERT INTO work_students (work_id, student_id) VALUES (?, ?) ON CONFLICT DO NOTHING`,
            [workId, st.id]
          );

          const chosenType =
            fileType === 'mixed' ? ['pdf', 'jpg', 'pptx'][(sIdx + k) % 3] : fileType;

          if (chosenType === 'pdf') {
            const f = pdfPool[(sIdx + k) % pdfPool.length];
            await execute(
              `INSERT INTO work_files (work_id, file_token, stored_name, blob_url, original_name, anonymous_label, mime_type, file_ext, size_bytes, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
              [
                workId,
                generateFileToken(),
                f.stored_name,
                f.blob_url,
                `demo_odev_${sIdx + 1}.pdf`,
                'Belge 1 — PDF (.pdf)',
                'application/pdf',
                '.pdf',
                f.size,
              ]
            );
          } else if (chosenType === 'jpg') {
            const f = jpgPool[(sIdx + k) % jpgPool.length];
            await execute(
              `INSERT INTO work_files (work_id, file_token, stored_name, blob_url, original_name, anonymous_label, mime_type, file_ext, size_bytes, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
              [
                workId,
                generateFileToken(),
                f.stored_name,
                f.blob_url,
                `demo_pafta_${sIdx + 1}.jpg`,
                'Pafta 1 — Görsel (.jpg)',
                'image/jpeg',
                '.jpg',
                f.size,
              ]
            );
          } else {
            const f = pptxPool[(sIdx + k) % pptxPool.length];
            await execute(
              `INSERT INTO work_files (work_id, file_token, stored_name, blob_url, original_name, anonymous_label, mime_type, file_ext, size_bytes, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
              [
                workId,
                generateFileToken(),
                f.stored_name,
                f.blob_url,
                `demo_sunum_${sIdx + 1}.pptx`,
                'Sunum 1 — Slayt (.pptx)',
                'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                '.pptx',
                f.size,
              ]
            );
          }
          created++;
        }
      }

      broadcast('work_added');
      res.status(201).json({
        ok: true,
        created,
        message: `${students.length} öğrenciye toplam ${created} adet (${fileType.toUpperCase()}) demo ödev yüklendi.`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Demo yükleme başarısız.' });
    }
  });

  app.delete('/api/teacher/votes/:id', requireAuth, requireTeacher, async (req, res) => {
    try {
      await execute('DELETE FROM votes WHERE id = ?', [Number(req.params.id)]);
      broadcast('vote_updated');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/teacher/export.xlsx', requireAuth, requireTeacher, async (_req, res) => {
    try {
      const state = await buildTeacherState();
      const buf = await buildStyledExcelBuffer(state);
      const safeFile =
        state.sessionTitle
          .toLowerCase()
          .replace(/ğ/g, 'g')
          .replace(/ü/g, 'u')
          .replace(/ş/g, 's')
          .replace(/ı/g, 'i')
          .replace(/ö/g, 'o')
          .replace(/ç/g, 'c')
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'notver_caku_sonuclar';

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}_sonuclar.xlsx"`);
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Excel dosyası oluşturulamadı.' });
    }
  });

  app.get('/api/teacher/export.csv', requireAuth, requireTeacher, async (_req, res) => {
    try {
      const state = await buildTeacherState();
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const today = new Date().toLocaleDateString('tr-TR');

      const lines = [
        [
          'Ders / Oturum Adı',
          state.sessionTitle,
          'Tarih',
          today,
          'Ortalama Yöntemi',
          state.olympicAverage ? 'Olimpik Ortalama (En düşük/yüksek hariç)' : 'Standart Ortalama',
        ]
          .map(esc)
          .join(';'),
        '',
        [
          'Sıra No',
          'Öğrenci No',
          'Ad Soyad',
          'Ödev Puanları',
          'Oyladığı / Kalan',
          'Genel Ortalama',
          'Harf Notu',
        ]
          .map(esc)
          .join(';'),
      ];

      for (const s of state.students) {
        const worksSummary = s.works
          .map((w) => `${w.title}: ${w.average ?? '-'} (${w.voteCount} oy)`)
          .join(' | ');
        lines.push(
          [
            s.order_no ?? '',
            s.student_no,
            s.full_name,
            worksSummary || '-',
            `${s.votedCount}/${s.targetToVote} (${s.remainingToVote} kaldı)`,
            s.generalAverage !== null ? String(s.generalAverage).replace('.', ',') : '-',
            scoreToLetterServer(s.generalAverage),
          ]
            .map(esc)
            .join(';')
        );
      }

      lines.push(
        [
          '',
          '',
          'SINIF ORTALAMASI',
          '',
          '',
          state.classAverage !== null ? String(state.classAverage).replace('.', ',') : '-',
          scoreToLetterServer(state.classAverage),
        ]
          .map(esc)
          .join(';')
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="notver_caku_sonuclar.csv"');
      res.send('\uFEFF' + lines.join('\r\n'));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================
  // STUDENT API (STRICTLY BLIND)
  // ============================

  app.post('/api/student/join-pin', requireAuth, async (req, res) => {
    try {
      if (req.user.role !== 'student') {
        return res.status(403).json({ error: 'Sadece öğrenciler oylama numarasına katılabilir.' });
      }
      const entered = String(req.body?.pin || '').replace(/[\s-]+/g, '').trim();
      if (!entered) {
        return res
          .status(400)
          .json({ error: 'Öğretmenin tahtaya yazdığı oylama numarasını girin.' });
      }
      const currentPin = await getVotingPin();
      if (entered !== currentPin) {
        return res
          .status(400)
          .json({ error: 'Oylama numarası hatalı. Tahtadaki kodu kontrol edip tekrar deneyin.' });
      }

      const deviceId = extractDeviceId(req);
      if (
        (await isDeviceLockEnabled()) &&
        req.user.joined_pin === currentPin &&
        req.user.device_lock &&
        deviceId &&
        req.user.device_lock !== deviceId
      ) {
        return res.status(403).json({
          error:
            'Bu öğrenci numarası başka bir cihazda kilitli. Telefon değiştirdiyseniz öğretmeninizden cihaz kilidini açmasını isteyin.',
        });
      }

      await execute(
        'UPDATE users SET joined_pin = ?, device_lock = ?, last_seen_at = ? WHERE id = ?',
        [currentPin, deviceId || req.user.device_lock || '', nowIso(), req.user.id]
      );
      broadcast('presence');
      res.json({
        ok: true,
        votingOpen: await isVotingOpen(),
        message: 'Giriş başarılı!',
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/student/dashboard', requireAuth, async (req, res) => {
    try {
      const uid = req.user.id;
      if (req.user.role === 'student') {
        await execute('UPDATE users SET last_seen_at = ? WHERE id = ?', [nowIso(), uid]);
      }

      const [votingOpen, olympicAverage, hideFirstPage, currentPin, sessionTitle, totalStRow] =
        await Promise.all([
          isVotingOpen(),
          isOlympicAverage(),
          isHideFirstPage(),
          getVotingPin(),
          getSessionTitle(),
          queryOne(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'`),
        ]);

      const deviceId = extractDeviceId(req);
      const deviceBlocked =
        req.user.role === 'student' &&
        (await isDeviceLockEnabled()) &&
        req.user.joined_pin === currentPin &&
        Boolean(req.user.device_lock) &&
        Boolean(deviceId) &&
        req.user.device_lock !== deviceId;
      const pinVerified =
        !deviceBlocked && (req.user.role === 'teacher' || req.user.joined_pin === currentPin);
      const totalStudents = Number(totalStRow?.cnt || 0);

      const rawPeers = await queryAll(
        `SELECT id, anonymous_code, title, version, created_at
         FROM works
         WHERE id NOT IN (SELECT work_id FROM work_students WHERE student_id = ?)`,
        [uid]
      );
      rawPeers.sort((a, b) => blindOrder(a.id, uid).localeCompare(blindOrder(b.id, uid)));

      const givenRows = await queryAll('SELECT work_id, score FROM votes WHERE voter_id = ?', [
        uid,
      ]);
      const myGivenVotes = new Map(givenRows.map((v) => [v.work_id, round2(v.score)]));

      const allFiles = await queryAll(
        `SELECT work_id, file_token, original_name, anonymous_label, mime_type, file_ext, size_bytes, sort_order
         FROM work_files ORDER BY sort_order ASC`
      );
      const filesByWork = new Map();
      for (const f of allFiles) {
        if (!filesByWork.has(f.work_id)) filesByWork.set(f.work_id, []);
        filesByWork.get(f.work_id).push(f);
      }

      const peerWorks = pinVerified
        ? rawPeers.map((w) => ({
            id: w.id,
            anonymous_code: w.anonymous_code,
            title: w.title,
            version: w.version || 1,
            files: (filesByWork.get(w.id) || []).map((f) => ({
              file_token: f.file_token,
              anonymous_label: f.anonymous_label,
              mime_type: f.mime_type,
              file_ext: f.file_ext,
              size_bytes: f.size_bytes,
              sort_order: f.sort_order,
            })),
            myScore: myGivenVotes.has(w.id) ? myGivenVotes.get(w.id) : null,
          }))
        : [];

      const rawMine = await queryAll(
        `SELECT w.id, w.anonymous_code, w.title, w.version, w.created_at
         FROM works w
         JOIN work_students ws ON ws.work_id = w.id
         WHERE ws.student_id = ?
         ORDER BY w.id ASC`,
        [uid]
      );

      const myWorks = [];
      for (const w of rawMine) {
        const gsRow = await queryOne(
          'SELECT COUNT(*) AS cnt FROM work_students WHERE work_id = ?',
          [w.id]
        );
        const groupSize = Math.max(1, Number(gsRow?.cnt || 1));
        const workExpectedPeers = Math.max(0, totalStudents - groupSize);
        const received = await queryAll('SELECT score FROM votes WHERE work_id = ?', [w.id]);
        const avg = computeAverage(
          received.map((r) => Number(r.score)),
          olympicAverage
        );
        myWorks.push({
          id: w.id,
          anonymous_code: w.anonymous_code,
          title: w.title,
          version: w.version || 1,
          groupSize,
          files: (filesByWork.get(w.id) || []).map((f) => ({
            file_token: f.file_token,
            original_name: f.original_name,
            anonymous_label: f.anonymous_label,
            mime_type: f.mime_type,
            file_ext: f.file_ext,
            size_bytes: f.size_bytes,
            sort_order: f.sort_order,
          })),
          voteCount: received.length,
          expectedPeers: workExpectedPeers,
          remainingPeers: Math.max(0, workExpectedPeers - received.length),
          average: avg,
        });
      }

      const scoredMine = myWorks.filter((w) => w.average !== null);
      const generalAverage =
        scoredMine.length > 0
          ? round2(scoredMine.reduce((s, w) => s + w.average, 0) / scoredMine.length)
          : null;

      res.json({
        votingOpen,
        pinVerified,
        deviceBlocked,
        olympicAverage,
        hideFirstPage,
        sessionTitle,
        totalPeerWorks: rawPeers.length,
        peerWorks,
        myWorks,
        generalAverage,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/student/vote', requireAuth, async (req, res) => {
    try {
      if (req.user.role !== 'student') {
        return res.status(403).json({ error: 'Sadece öğrenciler puan verebilir.' });
      }
      const currentPin = await getVotingPin();
      if (req.user.joined_pin !== currentPin) {
        return res
          .status(403)
          .json({ error: 'Önce öğretmenin tahtaya yazdığı oylama numarasını girmelisiniz.' });
      }
      const deviceId = extractDeviceId(req);
      if (
        (await isDeviceLockEnabled()) &&
        req.user.device_lock &&
        deviceId &&
        req.user.device_lock !== deviceId
      ) {
        return res.status(403).json({
          error:
            'Bu öğrenci numarası başka bir cihazda kilitli. Öğretmeninizden kilidi açmasını isteyin.',
        });
      }
      if (!(await isVotingOpen())) {
        return res.status(400).json({ error: 'Oylama şu anda kapalı.' });
      }

      const workId = Number(req.body?.work_id);
      const score = Number(req.body?.score);
      if (!workId || Number.isNaN(score) || score < 0 || score > 100) {
        return res.status(400).json({ error: '0 ile 100 arasında geçerli bir puan girin.' });
      }

      const work = await queryOne('SELECT id, student_id, anonymous_code FROM works WHERE id = ?', [
        workId,
      ]);
      if (!work) return res.status(404).json({ error: 'Ödev bulunamadı.' });

      const isOwner = await queryOne(
        'SELECT 1 AS ok FROM work_students WHERE work_id = ? AND student_id = ?',
        [workId, req.user.id]
      );
      if (work.student_id === req.user.id || isOwner) {
        return res.status(403).json({ error: 'Kendi (veya grubunuzun) ödevinizi puanlayamazsınız.' });
      }

      const existingVote = await queryOne(
        'SELECT id, score FROM votes WHERE work_id = ? AND voter_id = ?',
        [workId, req.user.id]
      );
      if (existingVote) {
        return res.status(409).json({
          error: `Bu ödeve zaten ${round2(existingVote.score)} puan verdiniz. Verilen puan değiştirilemez.`,
        });
      }

      const cleanScore = round2(score);
      const ts = nowIso();
      try {
        await execute(
          `INSERT INTO votes (work_id, voter_id, score, updated_at) VALUES (?, ?, ?, ?)`,
          [workId, req.user.id, cleanScore, ts]
        );
      } catch (insertErr) {
        const msg = String(insertErr?.message || '');
        if (insertErr?.code === '23505' || msg.includes('UNIQUE') || msg.includes('duplicate key')) {
          return res
            .status(409)
            .json({ error: 'Bu ödeve zaten oy verdiniz. Verilen puan değiştirilemez.' });
        }
        throw insertErr;
      }
      await execute('UPDATE users SET last_seen_at = ? WHERE id = ?', [ts, req.user.id]);

      broadcast('vote_updated');
      res.json({
        ok: true,
        score: cleanScore,
        message: `${work.anonymous_code} için ${cleanScore} puan kaydedildi.`,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================
  // FILE & PPTX SERVING (ANONYMOUS)
  // ============================

  app.get('/api/files/:fileToken', requireAuth, async (req, res) => {
    try {
      const file = await queryOne(
        `SELECT wf.*, w.anonymous_code FROM work_files wf JOIN works w ON w.id = wf.work_id WHERE wf.file_token = ?`,
        [req.params.fileToken]
      );
      if (!file) return res.status(404).json({ error: 'Dosya bulunamadı.' });

      // On Vercel Blob, redirect to anonymous CDN URL (bypasses 4.5MB serverless response limit!)
      if (file.blob_url) {
        res.setHeader('Cache-Control', 'private, max-age=3600');
        return res.redirect(302, file.blob_url);
      }

      const fp = path.join(UPLOADS_DIR, file.stored_name);
      if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Dosya yok.' });

      res.setHeader('Content-Type', file.mime_type);
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${file.anonymous_code}_${file.sort_order + 1}${file.file_ext}"`
      );
      fs.createReadStream(fp).pipe(res);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/files/:fileToken/pdf', requireAuth, async (req, res) => {
    try {
      // Serverless Vercel has no PowerPoint/LibreOffice; return 404 immediately so browser uses 16:9 PPTX canvas
      if (IS_VERCEL) {
        return res.status(404).json({ error: 'Browser PPTX mode' });
      }
      const file = await queryOne(
        `SELECT wf.*, w.anonymous_code FROM work_files wf JOIN works w ON w.id = wf.work_id WHERE wf.file_token = ?`,
        [req.params.fileToken]
      );
      if (!file || file.file_ext !== '.pptx') {
        return res.status(404).json({ error: 'Sunum bulunamadı.' });
      }
      const pptxPath = path.join(UPLOADS_DIR, file.stored_name);
      const pdfPath = await convertPptxToPdf(pptxPath);
      if (!pdfPath || !fs.existsSync(pdfPath)) {
        return res.status(404).json({ error: 'Sunum PDF önizlemesi oluşturulamadı.' });
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${file.anonymous_code}_${file.sort_order + 1}.pdf"`
      );
      fs.createReadStream(pdfPath).pipe(res);
    } catch {
      res.status(404).json({ error: 'Sunum PDF önizlemesi oluşturulamadı.' });
    }
  });

  app.get('/api/files/:fileToken/slides', requireAuth, async (req, res) => {
    try {
      const file = await queryOne('SELECT * FROM work_files WHERE file_token = ?', [
        req.params.fileToken,
      ]);
      if (!file || file.file_ext !== '.pptx') {
        return res.status(404).json({ error: 'Sunum bulunamadı.' });
      }
      const fp = path.join(UPLOADS_DIR, file.stored_name);
      if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Dosya yok.' });

      let slides = await parsePptxSlides(fp);
      if (req.user.role === 'student' && (await isHideFirstPage()) && slides.length > 1) {
        const isOwner = await queryOne(
          'SELECT 1 AS ok FROM work_students WHERE work_id = ? AND student_id = ?',
          [file.work_id, req.user.id]
        );
        if (!isOwner) slides = slides.slice(1);
      }
      res.json({ slides });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/files/:fileToken/media/:mediaName', requireAuth, async (req, res) => {
    try {
      const file = await queryOne('SELECT * FROM work_files WHERE file_token = ?', [
        req.params.fileToken,
      ]);
      if (!file) return res.status(404).json({ error: 'Dosya bulunamadı.' });
      const media = await readPptxMedia(path.join(UPLOADS_DIR, file.stored_name), req.params.mediaName);
      if (!media) return res.status(404).json({ error: 'Görsel bulunamadı.' });
      res.setHeader('Content-Type', media.mimeType);
      res.send(media.data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Serve built static frontend when running standalone (not Vercel CDN)
  const DIST_DIR = path.join(ROOT_DIR, 'dist');
  if (!IS_VERCEL && fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  return app;
}
