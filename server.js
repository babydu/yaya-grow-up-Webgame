// Minimal static server + global site-config API (no external dependencies).
//
//   PORT=8080 OPS_TOKEN=your-token node server.js
//
// - Serves the whole folder as static files.
// - GET  data/site-config.json  -> public config every visitor reads (static).
// - POST /api/site-config       -> writes data/site-config.json (global, live)
//                                  requires header x-admin-token === OPS_TOKEN.
//
// The admin token is read from the OPS_TOKEN env var, falling back to the
// adminToken declared in config.js, so operators can keep a single source.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sanitizeHtml = require('./sanitize-html.js');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'site-config.json');
const STATS_FILE = process.env.STATS_FILE ? path.resolve(process.env.STATS_FILE) : path.join(DATA_DIR, 'stats.json');

// The write token comes from the OPS_TOKEN env var. When it is absent we fall
// back to the adminToken declared in config.js, which is served to every
// visitor, so in that case publishing is NOT actually protected (see /api/ops-status
// and the guided warning printed at startup + shown in the ops panel).
let _token = '', _tokenResolved = false;
function readToken() {
  if (_tokenResolved) return _token;
  _tokenResolved = true;
  if (process.env.OPS_TOKEN) { _token = String(process.env.OPS_TOKEN); return _token; }
  try {
    const src = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
    const m = /adminToken\s*:\s*['"]([^'"]+)['"]/.exec(src);
    if (m) { _token = m[1]; return _token; }
  } catch (_) { /* ignore */ }
  _token = 'mkx7d2';
  return _token;
}
// "Protected" only when the secret lives in the environment: config.js is public.
function tokenStatus() {
  readToken();
  return { writeProtected: !!process.env.OPS_TOKEN, source: process.env.OPS_TOKEN ? 'env' : 'config' };
}
function randomToken() { return crypto.randomBytes(24).toString('base64url'); }

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8'
};

function sanitizeConfig(input) {
  const out = {};
  if (input && typeof input === 'object') {
    if (input.site && typeof input.site === 'object') {
      out.site = { footerNote: String(input.site.footerNote || '').slice(0, 200) };
    }
    if (input.ads && typeof input.ads === 'object') {
      const items = Array.isArray(input.ads.items) ? input.ads.items.slice(0, 30).map(a => {
        if (!a || typeof a !== 'object') return null;
        const text = sanitizeHtml(String(a.text || '')).slice(0, 2000);
        if (!text) return null;
        let link = String(a.link || '').trim();
        if (link && !/^https?:\/\//i.test(link) && link[0] !== '/') link = '';
        return {
          id: String(a.id || 'ad-' + Math.random().toString(36).slice(2, 8)),
          slot: a.slot === 'top' ? 'top' : 'bottom',
          text, link, enabled: a.enabled !== false
        };
      }).filter(Boolean) : [];
      out.ads = {
        topEnabled: input.ads.topEnabled !== false,
        bottomEnabled: input.ads.bottomEnabled !== false,
        items
      };
    }
    if (input.announcement && typeof input.announcement === 'object') {
      const an = input.announcement;
      let link = String(an.link || '').trim();
      if (link && !/^https?:\/\//i.test(link) && link[0] !== '/') link = '';
      out.announcement = {
        enabled: an.enabled === true,
        version: Number.isSafeInteger(an.version) ? an.version : 0,
        title: sanitizeHtml.strip(String(an.title || '')).slice(0, 120),
        body: sanitizeHtml(String(an.body || '')).slice(0, 4000),
        link,
        ticker: an.ticker !== false,
        modal: an.modal !== false
      };
    }
  }
  out.prices = {};
  if (input.prices && typeof input.prices === 'object' && !Array.isArray(input.prices)) {
    let n = 0;
    for (const [k, v] of Object.entries(input.prices)) {
      if (n >= 500) break;
      const id = String(k).slice(0, 80);
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      const num = Number(v);
      if (Number.isSafeInteger(num) && num >= 1 && num <= 1000000) { out.prices[id] = num; n++; }
    }
  }
  if (input.gameplay && typeof input.gameplay === 'object') {
    const v = input.gameplay.vigilSeconds;
    out.gameplay = { vigilSeconds: (Number.isSafeInteger(v) && v >= 60 && v <= 600) ? v : 150 };
  }
  if (input.analytics && typeof input.analytics === 'object') {
    const a = input.analytics;
    const mid = String(a.measurementId || '').trim().slice(0, 40);
    out.analytics = {
      firstParty: a.firstParty !== false,
      provider: a.provider === 'ga4' ? 'ga4' : '',
      measurementId: /^[A-Za-z0-9-]{0,40}$/.test(mid) ? mid : '',
      respectDNT: a.respectDNT !== false,
      requireConsent: a.requireConsent === true
    };
  }
  out.updatedAt = Date.now();
  return out;
}

// Anonymous first-party analytics: whitelisted counters only, clamped, no PII.
const STAT_FIELDS = {
  pageview: 10000, session: 10000, activeSeconds: 3600, careActions: 10000,
  adopts: 1000, checkins: 1000, stageUps: 1000, nannySeconds: 3600,
  pointsEarned: 100000, pointsSpent: 100000, criticals: 1000,
  adopt_cat: 1000, adopt_dog: 1000, adopt_baby: 1000, adopt_plant: 1000,
  care_food: 10000, care_clean: 10000, care_mood: 10000, care_energy: 10000,
  stage_0: 1000, stage_1: 1000, stage_2: 1000, stage_3: 1000
};
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function sanitizeStat(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const key of Object.keys(STAT_FIELDS)) {
    const n = Number(input[key]);
    if (Number.isFinite(n) && n > 0) out[key] = Math.min(STAT_FIELDS[key], Math.round(n));
  }
  return out;
}
function readStats() {
  try { const v = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); if (v && typeof v === 'object') return v; } catch (_) { /* ignore */ }
  return { totals: {}, daily: {}, updatedAt: 0 };
}
function writeJsonAtomic(file, value, cb) {
  fs.mkdir(DATA_DIR, { recursive: true }, () => {
    const tmp = file + '.tmp';
    fs.writeFile(tmp, JSON.stringify(value, null, 2), err => {
      if (err) return cb(err);
      fs.rename(tmp, file, cb);
    });
  });
}
const rateBuckets = new Map();
function rateAllowed(ip) {
  const now = Date.now();
  const arr = (rateBuckets.get(ip) || []).filter(t => now - t < 60000);
  if (arr.length >= 120) { rateBuckets.set(ip, arr); return false; }
  arr.push(now);
  rateBuckets.set(ip, arr);
  if (rateBuckets.size > 5000) rateBuckets.clear();
  return true;
}

// ---- live presence (in-memory) ----
// Tracks ephemeral per-tab ids sent with the stats heartbeat. Gives "active
// now / online now / active today" without any persistent identifier or PII.
// Resets on restart; history lives in stats.json.
const PRESENCE_TTL = 60000; // a tab counts as present if heard from in 60s
const presence = new Map(); // id -> { seen: ms, visible: bool }
const ACTIVE_DAY = { day: '', ids: new Set() };
function presenceDay() { return today(); }
function touchPresence(id, visible) {
  if (!id) return;
  const now = Date.now();
  presence.set(id, { seen: now, visible: !!visible });
  const d = presenceDay();
  if (ACTIVE_DAY.day !== d) { ACTIVE_DAY.day = d; ACTIVE_DAY.ids = new Set(); }
  ACTIVE_DAY.ids.add(id);
  if (presence.size > 20000) {
    for (const [k, v] of presence) { if (now - v.seen > PRESENCE_TTL) presence.delete(k); }
  }
}
function presenceCounts() {
  const now = Date.now();
  let onlineNow = 0, activeNow = 0;
  for (const [k, v] of presence) {
    if (now - v.seen > PRESENCE_TTL) { presence.delete(k); continue; }
    onlineNow++;
    if (v.visible) activeNow++;
  }
  if (ACTIVE_DAY.day !== presenceDay()) { ACTIVE_DAY.day = presenceDay(); ACTIVE_DAY.ids = new Set(); }
  return { onlineNow, activeNow, activeToday: ACTIVE_DAY.ids.size, updatedAt: now };
}

// ---- visitor retention (in-memory id sets, never persisted) ----
// Anonymous per-browser ids let the stats answer "do players come back"
// without storing any identity on disk. Only per-day counters are written to
// stats.json; the id sets live in memory and are rolled over nightly.
const VISITOR_DAYS = 8; // keep today plus the previous week
const visitorDays = []; // [{ day, ids:Set }], newest last
function touchVisitor(id, day) {
  let last = visitorDays[visitorDays.length - 1];
  if (!last || last.day !== day) {
    visitorDays.push({ day, ids: new Set() });
    while (visitorDays.length > VISITOR_DAYS) visitorDays.shift();
    last = visitorDays[visitorDays.length - 1];
  }
  // Check history before adding today, so "first seen today" is unambiguous.
  const prev1 = visitorDays.length >= 2 ? visitorDays[visitorDays.length - 2].ids : null;
  const pastWeek = visitorDays.slice(0, -1).reduce((acc, d) => { d.ids.forEach(x => acc.add(x)); return acc; }, new Set());
  const newToday = !last.ids.has(id);
  const returned = !!(prev1 && prev1.has(id));
  const returned7 = pastWeek.has(id);
  last.ids.add(id);
  return { newToday, returned, returned7 };
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  // Block server source, test files, dotfiles, the git dir, and runtime data
  // that must stay behind the admin token (stats.json holds the analytics the
  // token-gated /api/stats serves; *.tmp are mid-write scratch files).
  const blocked = rel === '/server.js' || /\.test\.cjs$/i.test(rel)
    || rel.startsWith('/.') || rel.startsWith('/.git')
    || /^\/data\/stats\.json$/i.test(rel) || /^\/data\/[^/]+\.tmp$/i.test(rel);
  if (blocked) {
    return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  }
  const filePath = path.normalize(path.join(ROOT, rel));
  // Guard against sibling-prefix traversal (e.g. /workspace_evil vs /workspace).
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    return send(res, 403, 'text/plain; charset=utf-8', 'Forbidden');
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(filePath).pipe(res);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    if (p === '/api/stat') {
      if (req.method !== 'POST') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
      const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
      if (!rateAllowed(ip)) return send(res, 429, MIME['.json'], JSON.stringify({ ok: false, error: 'rate-limited' }));
      let raw = '';
      req.on('data', c => { raw += c; if (raw.length > 20000) { raw = ''; req.destroy(); } });
      req.on('end', () => {
        let body;
        try { body = JSON.parse(raw || '{}'); } catch (_) { return send(res, 400, MIME['.json'], JSON.stringify({ ok: false, error: 'bad-json' })); }
        // Presence heartbeat: validate ephemeral id (p + base36), no PII.
        const pid = typeof body.presenceId === 'string' && /^p[0-9a-z]{4,64}$/i.test(body.presenceId) ? body.presenceId : '';
        if (pid) touchPresence(pid, body.visible !== false);
        // Anonymous returning-visitor id (v + base36). Distinct from presence:
        // it persists in the player's browser purely to make "came back"
        // countable; ids are never written to disk, only per-day aggregates.
        const vid = typeof body.visitor === 'string' && /^v[0-9a-z]{6,32}$/i.test(body.visitor) ? body.visitor : '';
        const add = sanitizeStat(body);
        const hourOk = Number.isInteger(body.hour) && body.hour >= 0 && body.hour < 24;
        if (!Object.keys(add).length && !hourOk && !vid) return send(res, 200, MIME['.json'], JSON.stringify({ ok: true, ignored: true, presence: !!pid }));
        const stats = readStats();
        stats.totals = stats.totals || {}; stats.daily = stats.daily || {}; stats.hourly = stats.hourly || {};
        const day = today();
        const bucket = stats.daily[day] || (stats.daily[day] = {});
        for (const [k, v] of Object.entries(add)) {
          stats.totals[k] = (stats.totals[k] || 0) + v;
          bucket[k] = (bucket[k] || 0) + v;
        }
        if (hourOk) {
          stats.hourly[body.hour] = (stats.hourly[body.hour] || 0) + 1;
          bucket.hourly = bucket.hourly || {};
          bucket.hourly[body.hour] = (bucket.hourly[body.hour] || 0) + 1;
        }
        if (vid) {
          const r = touchVisitor(vid, day);
          if (r.newToday) {
            bucket.visitors = (bucket.visitors || 0) + 1;
          }
          if (r.returned) bucket.returning = (bucket.returning || 0) + 1;
          if (r.returned7) bucket.returning7 = (bucket.returning7 || 0) + 1;
        }
        const days = Object.keys(stats.daily).sort();
        while (days.length > 60) delete stats.daily[days.shift()];
        stats.updatedAt = Date.now();
        writeJsonAtomic(STATS_FILE, stats, err => {
          if (err) return send(res, 500, MIME['.json'], JSON.stringify({ ok: false, error: 'write-failed' }));
          send(res, 200, MIME['.json'], JSON.stringify({ ok: true }));
        });
      });
      return;
    }

    if (p === '/api/stats') {
      if (req.method !== 'GET') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
      const token = req.headers['x-admin-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (token !== readToken()) return send(res, 401, MIME['.json'], JSON.stringify({ ok: false, error: 'unauthorized' }));
      return send(res, 200, MIME['.json'], JSON.stringify(readStats()));
    }

    if (p === '/api/presence') {
      if (req.method !== 'GET') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
      const token = req.headers['x-admin-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (token !== readToken()) return send(res, 401, MIME['.json'], JSON.stringify({ ok: false, error: 'unauthorized' }));
      return send(res, 200, MIME['.json'], JSON.stringify(presenceCounts()));
    }

    if (p === '/api/ops-status') {
      if (req.method !== 'GET') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
      const token = req.headers['x-admin-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (token !== readToken()) return send(res, 401, MIME['.json'], JSON.stringify({ ok: false, error: 'unauthorized' }));
      return send(res, 200, MIME['.json'], JSON.stringify(tokenStatus()));
    }

    if (p === '/api/site-config') {
      if (req.method === 'GET') {
        fs.readFile(CONFIG_FILE, 'utf8', (err, data) => {
          if (err) return send(res, 200, MIME['.json'], '{}');
          send(res, 200, MIME['.json'], data);
        });
        return;
      }
      if (req.method === 'POST') {
        const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
        if (!rateAllowed(ip)) return send(res, 429, MIME['.json'], JSON.stringify({ ok: false, error: 'rate-limited' }));
        const token = req.headers['x-admin-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (token !== readToken()) return send(res, 401, MIME['.json'], JSON.stringify({ ok: false, error: 'unauthorized' }));
        let raw = '';
        req.on('data', c => { raw += c; if (raw.length > 200000) { raw = ''; req.destroy(); } });
        req.on('end', () => {
          let body;
          try { body = JSON.parse(raw || '{}'); } catch (_) { return send(res, 400, MIME['.json'], JSON.stringify({ ok: false, error: 'bad-json' })); }
          const clean = sanitizeConfig(body);
          fs.mkdir(DATA_DIR, { recursive: true }, () => {
            const tmp = CONFIG_FILE + '.tmp';
            fs.writeFile(tmp, JSON.stringify(clean, null, 2), err => {
              if (err) return send(res, 500, MIME['.json'], JSON.stringify({ ok: false, error: 'write-failed' }));
              fs.rename(tmp, CONFIG_FILE, err2 => {
                if (err2) return send(res, 500, MIME['.json'], JSON.stringify({ ok: false, error: 'rename-failed' }));
                send(res, 200, MIME['.json'], JSON.stringify({ ok: true, updatedAt: clean.updatedAt }));
              });
            });
          });
        });
        return;
      }
      return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
    serveStatic(req, res, p);
  });
}

if (require.main === module) {
  if (process.argv.includes('--print-token')) {
    console.log(randomToken());
    process.exit(0);
  }
  const port = Number(process.env.PORT) || 8000;
  createServer().listen(port, () => {
    console.log(`site server on http://localhost:${port}`);
    const st = tokenStatus();
    if (st.writeProtected) {
      console.log('  ops write token: OPS_TOKEN (protected)');
    } else {
      console.log('\n  ! OPS_TOKEN is not set. Publishing is protected only by the\n    public adminToken in config.js, which every visitor can read.\n\n    To secure the panel:\n      1) generate a strong token:  node server.js --print-token\n      2) start with it:            OPS_TOKEN=<that token> PORT=' + port + ' node server.js\n      3) in the ops panel, paste it into "运维写入密钥" and publish.\n');
    }
  });
}

module.exports = { createServer, sanitizeConfig, readToken, tokenStatus, randomToken, CONFIG_FILE, STATS_FILE, sanitizeStat, touchPresence, presenceCounts, touchVisitor };
