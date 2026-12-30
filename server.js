'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'mood-ring.db');

// The four moods. Keep in sync with public/app.js.
const MOODS = ['happy', 'tired', 'angry', 'sleepy'];

// ---------- Database ----------
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS teachers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS moods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    mood TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_moods_teacher
    ON moods(teacher_id, created_at DESC, id DESC);
`);

const q = {
  allTeachers: db.prepare('SELECT * FROM teachers ORDER BY name COLLATE NOCASE ASC'),
  getTeacher: db.prepare('SELECT * FROM teachers WHERE id = ?'),
  findTeacherByName: db.prepare('SELECT * FROM teachers WHERE lower(name) = lower(?)'),
  insertTeacher: db.prepare(
    'INSERT INTO teachers (name, subject, department, created_at) VALUES (?, ?, ?, ?)'
  ),
  latestMood: db.prepare(
    'SELECT id, mood, created_at FROM moods WHERE teacher_id = ? ORDER BY created_at DESC, id DESC LIMIT 1'
  ),
  moodCount: db.prepare('SELECT COUNT(*) AS n FROM moods WHERE teacher_id = ?'),
  recentMoods: db.prepare(
    'SELECT id, mood, created_at FROM moods WHERE teacher_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
  ),
  insertMood: db.prepare('INSERT INTO moods (teacher_id, mood, created_at) VALUES (?, ?, ?)'),
};

// ---------- Helpers ----------
function cleanText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 20000) {
        reject(fail(400, 'That request is too big.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(fail(400, 'That request was not valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function teacherById(id) {
  const teacher = q.getTeacher.get(id);
  if (!teacher) throw fail(404, 'We could not find that teacher.');
  return teacher;
}

function teacherSummary(row) {
  const latest = q.latestMood.get(row.id) || null;
  const count = Number(q.moodCount.get(row.id).n);
  return {
    id: row.id,
    name: row.name,
    subject: row.subject,
    department: row.department,
    latest,
    count,
  };
}

// ---------- API ----------
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]

  // GET /api/teachers
  if (req.method === 'GET' && parts.length === 2 && parts[1] === 'teachers') {
    const teachers = q.allTeachers.all().map(teacherSummary);
    return sendJson(res, 200, { teachers });
  }

  // POST /api/teachers
  if (req.method === 'POST' && parts.length === 2 && parts[1] === 'teachers') {
    const body = await readJson(req);
    const name = cleanText(body.name);
    const subject = cleanText(body.subject);
    const department = cleanText(body.department);

    if (!name) throw fail(400, 'Please add the teacher\'s name.');
    if (!subject) throw fail(400, 'Please add the subject.');
    if (name.length > 60) throw fail(400, 'Please keep the name under 60 letters.');
    if (subject.length > 60) throw fail(400, 'Please keep the subject under 60 letters.');
    if (department.length > 60) throw fail(400, 'Please keep the department under 60 letters.');

    const existing = q.findTeacherByName.get(name);
    if (existing) {
      throw fail(409, `${existing.name} is already on the list. Tap the name to open it.`);
    }

    const info = q.insertTeacher.run(name, subject, department, new Date().toISOString());
    const teacher = q.getTeacher.get(Number(info.lastInsertRowid));
    return sendJson(res, 201, { teacher: teacherSummary(teacher) });
  }

  // GET /api/teachers/:id
  if (req.method === 'GET' && parts.length === 3 && parts[1] === 'teachers') {
    const id = Number(parts[2]);
    if (!Number.isInteger(id) || id < 1) throw fail(404, 'We could not find that teacher.');
    const row = teacherById(id);
    const history = q.recentMoods.all(id, 12);
    return sendJson(res, 200, { teacher: { ...teacherSummary(row), history } });
  }

  // POST /api/teachers/:id/moods
  if (req.method === 'POST' && parts.length === 4 && parts[1] === 'teachers' && parts[3] === 'moods') {
    const id = Number(parts[2]);
    if (!Number.isInteger(id) || id < 1) throw fail(404, 'We could not find that teacher.');
    teacherById(id);

    const body = await readJson(req);
    if (!MOODS.includes(body.mood)) throw fail(400, 'Please pick one of the four moods.');

    const info = q.insertMood.run(id, body.mood, new Date().toISOString());
    const row = q.getTeacher.get(id);
    const history = q.recentMoods.all(id, 12);
    return sendJson(res, 201, {
      mood: { id: Number(info.lastInsertRowid), mood: body.mood },
      teacher: { ...teacherSummary(row), history },
    });
  }

  throw fail(404, 'That page does not exist.');
}

// ---------- Static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }

  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, '.' + pathname);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

// ---------- Server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url);
    }
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    if (!res.headersSent) {
      sendJson(res, status, { error: status >= 500 ? 'Something went wrong on our side.' : err.message });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Teacher Mood Ring is running at http://localhost:${PORT}`);
});
