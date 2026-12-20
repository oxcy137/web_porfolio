import http from 'node:http';
import { createReadStream, createWriteStream, existsSync, statSync, unlinkSync, renameSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
const MAX_UPLOAD = 400 * 1024 * 1024;
const MAX_IMAGE = 25 * 1024 * 1024;
const IDS = new Set(['planb', 'zenflow', 'geardx', 'inkflow', 'scanner', 'gotham', 'lumi', 'marmol', 'axiom']);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff'
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function safePath(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.includes('\0')) return null;
  const abs = path.resolve(ROOT, '.' + rel);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

function serveStatic(req, res, absPath) {
  let st;
  try { st = statSync(absPath); } catch { return sendJson(res, 404, { ok: false, error: 'not found' }); }
  if (st.isDirectory()) {
    absPath = path.join(absPath, 'index.html');
    try { st = statSync(absPath); } catch { return sendJson(res, 404, { ok: false, error: 'not found' }); }
  }
  const ext = path.extname(absPath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' };
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start = m[1] === '' ? null : parseInt(m[1], 10);
      let end = m[2] === '' ? null : parseInt(m[2], 10);
      if (start === null && end === null) return sendJson(res, 416, { ok: false });
      if (start === null) { start = Math.max(0, st.size - end); end = st.size - 1; }
      else if (end === null || end >= st.size) end = st.size - 1;
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return createReadStream(absPath, { start, end }).pipe(res);
    }
  }
  res.writeHead(200, { ...base, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(absPath).pipe(res);
}

function handleUpload(req, res, id) {
  if (!IDS.has(id)) return sendJson(res, 400, { ok: false, error: 'proyecto inválido' });
  const dir = path.join(ROOT, 'assets', 'video');
  try { mkdirSync(dir, { recursive: true }); } catch {}
  const dest = path.join(dir, `proj-${id}.mp4`);
  const tmp = path.join(dir, `.proj-${id}.${process.pid}.${Date.now()}.tmp`);
  const out = createWriteStream(tmp);
  let size = 0, aborted = false, finished = false;
  const fail = (code, msg) => {
    if (finished) return; finished = true;
    try { out.destroy(); } catch {}
    try { unlinkSync(tmp); } catch {}
    if (!res.headersSent) sendJson(res, code, { ok: false, error: msg });
  };
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_UPLOAD) { req.resume(); fail(413, 'archivo demasiado grande'); out.destroy(); }
  });
  req.on('aborted', () => { aborted = true; fail(499, 'subida cancelada'); });
  out.on('error', () => fail(500, 'no se pudo escribir el archivo'));
  out.on('finish', () => {
    if (finished || aborted) return;
    if (size === 0) { try { unlinkSync(tmp); } catch {} finished = true; return sendJson(res, 400, { ok: false, error: 'archivo vacío' }); }
    try {
      renameSync(tmp, dest);
    } catch { try { unlinkSync(tmp); } catch {} return fail(500, 'no se pudo guardar'); }
    finished = true;
    sendJson(res, 200, { ok: true, id, bytes: size, file: `assets/video/proj-${id}.mp4` });
  });
  req.pipe(out);
}

function handleImageUpload(req, res) {
  const dir = path.join(ROOT, 'assets', 'img');
  try { mkdirSync(dir, { recursive: true }); } catch {}
  const dest = path.join(dir, 'profile.png');
  const tmp = path.join(dir, `.profile.${process.pid}.${Date.now()}.tmp`);
  const out = createWriteStream(tmp);
  let size = 0, finished = false;
  const fail = (code, msg) => {
    if (finished) return; finished = true;
    try { out.destroy(); } catch {}
    try { unlinkSync(tmp); } catch {}
    if (!res.headersSent) sendJson(res, code, { ok: false, error: msg });
  };
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_IMAGE) { req.resume(); fail(413, 'imagen demasiado grande'); }
  });
  req.on('aborted', () => fail(499, 'subida cancelada'));
  out.on('error', () => fail(500, 'no se pudo escribir el archivo'));
  out.on('finish', () => {
    if (finished) return;
    if (size === 0) { try { unlinkSync(tmp); } catch {} finished = true; return sendJson(res, 400, { ok: false, error: 'archivo vacío' }); }
    let magic = Buffer.alloc(0);
    try { magic = readFileSync(tmp).subarray(0, 8); } catch {}
    if (!magic.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) { try { unlinkSync(tmp); } catch {} finished = true; return sendJson(res, 400, { ok: false, error: 'formato inválido' }); }
    try { renameSync(tmp, dest); } catch { try { unlinkSync(tmp); } catch {} return fail(500, 'no se pudo guardar'); }
    finished = true;
    sendJson(res, 200, { ok: true, bytes: size, file: 'assets/img/profile.png' });
  });
  req.pipe(out);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, `http://${HOST}`); } catch { return sendJson(res, 400, { ok: false }); }
  if (url.pathname === '/__savevid' && req.method === 'POST') return handleUpload(req, res, url.searchParams.get('id') || '');
  if (url.pathname === '/__saveimg' && req.method === 'POST') return handleImageUpload(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
  const abs = safePath(url.pathname);
  if (!abs) return sendJson(res, 400, { ok: false, error: 'bad path' });
  if (!existsSync(abs)) return sendJson(res, 404, { ok: false, error: 'not found' });
  serveStatic(req, res, abs);
});

server.listen(PORT, HOST, () => {
  console.log(`portfolio server ready http://${HOST}:${PORT}`);
});
