'use strict';
// UZBEK STREET RACING: accounts, profiles and the premium shop. No packages needed: Node 22.13 or newer.
//   node server.js                    http://127.0.0.1:8177
//   node server.js --admin <name>     lets an existing account confirm payments
// Settings by environment: HOST, PORT, DATA (folder of the database), HTTPS=1 when it stands behind https.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const HOST = process.env.HOST || '127.0.0.1', PORT = +(process.env.PORT || 8177), DATA = process.env.DATA || path.join(__dirname, 'data'), HTTPS = process.env.HTTPS === '1';
const REWARD = 10_000_000, VIP_REWARD = 20_000_000, REWARD_SECONDS = 15 * 60, BEAT_MAX = 75;
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'usr.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, salt BLOB NOT NULL, pass BLOB NOT NULL, created INTEGER NOT NULL, admin INTEGER NOT NULL DEFAULT 0,
  gems INTEGER NOT NULL DEFAULT 0 CHECK(gems >= 0), vip INTEGER NOT NULL DEFAULT 0, played INTEGER NOT NULL DEFAULT 0, toward INTEGER NOT NULL DEFAULT 0, beat INTEGER NOT NULL DEFAULT 0, online TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS saves(user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS grants(id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, value TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL, taken INTEGER);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, product TEXT NOT NULL, title TEXT NOT NULL, gems INTEGER NOT NULL, price INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL, closed INTEGER, by TEXT);
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY, user INTEGER NOT NULL, gems INTEGER NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS marks(key TEXT PRIMARY KEY, name TEXT NOT NULL, banned INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', muted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS parcels(id INTEGER PRIMARY KEY, key TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, created INTEGER NOT NULL, taken INTEGER);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, admin TEXT NOT NULL, target TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS parcels_waiting ON parcels(key) WHERE taken IS NULL;`);
// The game servers prove themselves with this key. It stays in the data folder and is never part of the game players get.
const KEYFILE = path.join(DATA, 'server.key');
if (!fs.existsSync(KEYFILE)) fs.writeFileSync(KEYFILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SERVER_KEY = fs.readFileSync(KEYFILE, 'utf8').trim();
const CARS = new Set(['nexia2', 'matiz', 'vaz2106', 'damas', 'gentra', 'cobalt', 'lacetti', 'onix', 'e34', 'monza', 'tracker', 'chazor', 'malibu', 'k5', 'songplusdmi', 'songplus', 'seal', 'sealion7']);
const products = JSON.parse(fs.readFileSync(path.join(__dirname, 'products.json'), 'utf8'));
const q = {}; const sql = s => q[s] ??= db.prepare(s), one = (s, ...a) => sql(s).get(...a), all = (s, ...a) => sql(s).all(...a), run = (s, ...a) => sql(s).run(...a);
const now = () => Math.floor(Date.now() / 1000), sha = s => crypto.createHash('sha256').update(s).digest('hex');
function atomic(f) { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

const adminAt = process.argv.indexOf('--admin');
if (adminAt > 0) { const r = run('UPDATE users SET admin = 1 WHERE name = ?', process.argv[adminAt + 1] || ''); console.log(r.changes ? 'Tayyor: endi u to\'lovlarni tasdiqlay oladi.' : 'Bunday foydalanuvchi yo\'q. Avval saytda ro\'yxatdan o\'ting.'); process.exit(r.changes ? 0 : 1); }

class Refusal extends Error { constructor(code, text) { super(text); this.code = code; } }
const no = (code, text) => { throw new Refusal(code, text); };
const scrypt = (p, salt) => new Promise((ok, bad) => crypto.scrypt(p, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 << 20 }, (e, k) => e ? bad(e) : ok(k)));

// ---- slowing down guessers and floods
const tries = new Map();
function limit(key, most, seconds) { const t = now(); let e = tries.get(key); if (!e || e.until < t) tries.set(key, e = { n: 0, until: t + seconds }); if (++e.n > most) no(429, "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring."); }
setInterval(() => { const t = now(); for (const [k, e] of tries) if (e.until < t) tries.delete(k); run('DELETE FROM sessions WHERE expires < ?', t); }, 60_000).unref();

function open(user, kind) { const token = crypto.randomBytes(32).toString('base64url'); run('INSERT INTO sessions VALUES(?,?,?,?)', sha(token), user, kind, now() + (kind === 'web' ? 14 : 90) * 86400); return token; }
function who(req, kind) {
  let token = '';
  if (kind === 'game') token = (req.headers.authorization || '').replace(/^Bearer /, '');
  else token = (req.headers.cookie || '').split(/; */).map(c => c.split('=')).find(c => c[0] === 'usr')?.[1] || '';
  if (!token) return null;
  const s = one('SELECT user FROM sessions WHERE hash = ? AND kind = ? AND expires > ?', sha(token), kind, now());
  return s ? one('SELECT * FROM users WHERE id = ?', s.user) : null;
}
const need = (req, kind = 'web') => { const u = who(req, kind) || no(401, 'Avval profilingizga kiring.'); if (kind === 'game') allowed(u); return u; };
const chief = req => { const u = need(req); if (!u.admin) no(403, 'Bu sahifa faqat admin uchun.'); return u; };

// ---- bans and mutes hang on the same fingerprint the game servers know a player by
const FOREVER = 4_102_444_800, keyOf = u => sha(u.online).slice(0, 40).toUpperCase(), mark = key => one('SELECT * FROM marks WHERE key = ?', key);
const until = t => t >= FOREVER ? 'butunlay' : new Date(t * 1000).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' gacha';
function allowed(u) { const m = mark(keyOf(u)); if (m && m.banned > now()) no(423, `Profilingiz bloklangan: ${until(m.banned)}.${m.reason ? ' Sabab: ' + m.reason : ''}`); }
const servers = new Map();                                                    // what each game server said last
const playing = () => { const t = now(), out = []; for (const [port, s] of servers) if (t - s.at < 40) for (const p of s.players) out.push({ ...p, port, server: s.name }); return out; };

async function register({ name, password }, ip) {
  limit('reg' + ip, 8, 3600);
  name = String(name ?? '').trim(); password = String(password ?? '');
  if (!/^[\p{L}\d_'-]{3,16}$/u.test(name)) no(400, "Ism 3–16 belgi bo'lsin: harf, raqam, _ yoki -");
  if (password.length < 8 || password.length > 200) no(400, "Parol kamida 8 belgi bo'lsin.");
  if (password.toLowerCase().includes(name.toLowerCase())) no(400, 'Parol ichida ismingiz bo\'lmasin.');
  if (one('SELECT 1 FROM users WHERE name = ?', name)) no(409, 'Bu ism band. Boshqasini tanlang.');
  const salt = crypto.randomBytes(16), pass = await scrypt(password, salt);
  try { return Number(run('INSERT INTO users(name, salt, pass, created, online) VALUES(?,?,?,?,?)', name, salt, pass, now(), crypto.randomBytes(32).toString('hex')).lastInsertRowid); }
  catch (e) { if (/UNIQUE/.test(e.message)) no(409, 'Bu ism band. Boshqasini tanlang.'); throw e; }
}
const nobody = crypto.randomBytes(16);
async function login({ name, password }, ip) {
  name = String(name ?? '').trim(); limit('in' + ip, 30, 600); limit('in' + name.toLowerCase(), 10, 600);
  const u = one('SELECT * FROM users WHERE name = ?', name), k = await scrypt(String(password ?? '').slice(0, 200), u ? Buffer.from(u.salt) : nobody); // same work either way
  if (!u || !crypto.timingSafeEqual(k, Buffer.from(u.pass))) no(401, "Ism yoki parol noto'g'ri.");
  return u;
}

// ---- what the game saved, read carefully: it comes from the player's own computer
const num = (v, max = 1e15) => Number.isFinite(+v) ? Math.max(0, Math.min(max, Math.floor(+v))) : 0, list = (v, n = 60) => Array.isArray(v) ? v.slice(0, n) : [];
const level = xp => Math.min(100, 1 + Math.floor(Math.sqrt(xp / 100)));
function progress(user) {
  const s = one('SELECT * FROM saves WHERE user = ?', user.id); if (!s) return null;
  let p; try { p = JSON.parse(JSON.parse(s.body).profile); } catch { return null; }
  const xp = num(p.xp), l = level(xp);
  return { updated: s.updated, money: num(p.money), car: String(p.car || '').slice(0, 24), cars: list(p.cars).map(c => String(c).slice(0, 24)), done: list(p.done).length, rides: num(p.rides), licence: !!p.licence, fines: num(p.fines),
    bests: list(p.bests, 12).map(b => ({ id: String(b.id).slice(0, 24), seconds: +(+b.seconds || 0).toFixed(1) })), xp, level: l, part: l >= 100 ? 1 : (xp - (l - 1) ** 2 * 100) / ((l ** 2 - (l - 1) ** 2) * 100) };
}
const face = u => ({ name: u.name, created: u.created, admin: !!u.admin, gems: u.gems, vip: u.vip > now() ? u.vip : 0, played: u.played, next: REWARD_SECONDS - u.toward, reward: u.vip > now() ? VIP_REWARD : REWARD });
const waiting = u => all('SELECT id, kind, value, reason FROM grants WHERE user = ? AND taken IS NULL ORDER BY id LIMIT 50', u.id);
const give = (user, kind, value, reason) => run('INSERT INTO grants(user, kind, value, reason, created) VALUES(?,?,?,?,?)', user, kind, String(value), reason, now());

function spend(u, id) {
  const item = products.gems.find(p => p.id === id) || no(404, "Bunday narsa yo'q.");
  return atomic(() => {
    if (item.kind === 'car' && (progress(u)?.cars.includes(item.value) || one("SELECT 1 FROM grants WHERE user = ? AND kind = 'car' AND value = ?", u.id, item.value))) no(409, 'Bu mashina sizda bor.');
    if (!run('UPDATE users SET gems = gems - ? WHERE id = ? AND gems >= ?', item.gems, u.id, item.gems).changes) no(402, "Olmos yetarli emas.");
    run('INSERT INTO ledger(user, gems, reason, created) VALUES(?,?,?,?)', u.id, -item.gems, item.id, now());
    if (item.kind === 'vip') run('UPDATE users SET vip = MAX(vip, ?) + ? WHERE id = ?', now(), item.value * 86400, u.id); else give(u.id, item.kind, item.value, item.title);
    return face(one('SELECT * FROM users WHERE id = ?', u.id));
  });
}

const api = {
  'POST /api/register': async (b, req, res) => { const id = await register(b, req.ip); cookie(res, open(id, 'web')); return { ok: true }; },
  'POST /api/login': async (b, req, res) => { const u = await login(b, req.ip); cookie(res, open(u.id, 'web')); return { ok: true }; },
  'POST /api/logout': (b, req, res) => { const t = (req.headers.cookie || '').match(/(?:^|; )usr=([^;]+)/)?.[1]; if (t) run('DELETE FROM sessions WHERE hash = ?', sha(t)); cookie(res, '', 0); return { ok: true }; },
  'GET /api/me': (b, req) => { const u = need(req); return { ...face(u), progress: progress(u), waiting: waiting(u), orders: all('SELECT id, title, price, status, created FROM orders WHERE user = ? ORDER BY id DESC LIMIT 20', u.id) }; },
  'GET /api/shop': () => ({ money: products.money, gems: products.gems }),
  'GET /api/top': () => all('SELECT u.name, u.vip, u.played, s.body FROM users u JOIN saves s ON s.user = u.id ORDER BY u.played DESC LIMIT 100').map(r => { let p = {}; try { p = JSON.parse(JSON.parse(r.body).profile); } catch { } return { name: r.name, vip: r.vip > now(), played: r.played, level: level(num(p.xp)), cars: list(p.cars).length }; }).sort((a, b) => b.level - a.level || b.played - a.played).slice(0, 10),
  'POST /api/spend': (b, req) => spend(need(req), b.id),
  'POST /api/order': (b, req) => {
    const u = need(req), p = products.money.find(p => p.id === b.id) || no(404, "Bunday narsa yo'q."); limit('order' + u.id, 10, 3600);
    if (one("SELECT COUNT(*) n FROM orders WHERE user = ? AND status = 'pending'", u.id).n >= 3) no(409, "Sizda 3 ta to'lanmagan buyurtma bor. Avval ularni yakunlang.");
    return { order: Number(run('INSERT INTO orders(user, product, title, gems, price, created) VALUES(?,?,?,?,?,?)', u.id, p.id, p.title, p.gems, p.price, now()).lastInsertRowid) };
  },
  'POST /api/order/cancel': (b, req) => { const u = need(req); if (!run("UPDATE orders SET status = 'cancelled', closed = ? WHERE id = ? AND user = ? AND status = 'pending'", now(), num(b.id), u.id).changes) no(404, 'Buyurtma topilmadi.'); return { ok: true }; },
  'GET /api/admin/orders': (b, req) => { chief(req); return all("SELECT o.id, o.title, o.gems, o.price, o.status, o.created, u.name FROM orders o JOIN users u ON u.id = o.user ORDER BY o.status = 'pending' DESC, o.id DESC LIMIT 100"); },
  // The money has reached the owner by some other way; the admin says so and only then are gems given, once.
  'POST /api/admin/confirm': (b, req) => {
    const a = chief(req);
    return atomic(() => {
      const o = one('SELECT * FROM orders WHERE id = ?', num(b.id)) || no(404, 'Buyurtma topilmadi.');
      if (!run("UPDATE orders SET status = ?, closed = ?, by = ? WHERE id = ? AND status = 'pending'", b.paid ? 'paid' : 'cancelled', now(), a.name, o.id).changes) no(409, 'Bu buyurtma allaqachon yopilgan.');
      if (b.paid) { run('UPDATE users SET gems = gems + ? WHERE id = ?', o.gems, o.user); run('INSERT INTO ledger(user, gems, reason, created) VALUES(?,?,?,?)', o.user, o.gems, 'order ' + o.id, now()); }
      return { ok: true };
    });
  },
  // ---- looking after the players
  'GET /api/admin/players': (b, req) => {
    chief(req); const find = String(req.query.get('q') || '').trim().slice(0, 24).replace(/[%_\\]/g, ''), page = num(req.query.get('page'), 10_000), t = now(), on = new Map(playing().map(p => [p.key, p]));
    const rows = all('SELECT * FROM users WHERE name LIKE ? ORDER BY beat DESC, id DESC LIMIT 25 OFFSET ?', '%' + find + '%', page * 25);
    return { total: one('SELECT COUNT(*) n FROM users WHERE name LIKE ?', '%' + find + '%').n, page, players: rows.map(u => { const p = progress(u), k = keyOf(u), m = mark(k), o = on.get(k); return { id: u.id, key: k, name: u.name, admin: !!u.admin, gems: u.gems, vip: u.vip > t ? u.vip : 0, created: u.created, played: u.played, seen: u.beat, money: p?.money ?? 0, level: p?.level ?? 1, cars: p?.cars ?? [], banned: m?.banned > t ? m.banned : 0, reason: m?.reason ?? '', muted: m?.muted > t ? m.muted : 0, online: o ? { server: o.server, money: o.money, cars: o.cars } : null }; }) };
  },
  'GET /api/admin/online': (b, req) => {
    chief(req); const t = now(), known = new Map(all('SELECT id, name, online FROM users').map(u => [keyOf(u), u]));
    return { servers: [...servers].map(([port, s]) => ({ port, name: s.name, count: s.players.length, alive: t - s.at < 40 })).sort((a, c) => a.port - c.port), players: playing().map(p => { const m = mark(p.key), u = known.get(p.key); return { ...p, id: u?.id ?? 0, account: u?.name ?? '', muted: m?.muted > t ? m.muted : 0 }; }) };
  },
  'GET /api/admin/marks': (b, req) => { chief(req); return all('SELECT * FROM marks WHERE banned > ? OR muted > ? ORDER BY name LIMIT 200', now(), now()); },
  'GET /api/admin/log': (b, req) => { chief(req); return all('SELECT admin, target, action, detail, created FROM audit ORDER BY id DESC LIMIT 100'); },
  'POST /api/admin/act': (b, req) => {
    const a = chief(req); limit('act' + a.id, 120, 60);
    const u = b.id ? one('SELECT * FROM users WHERE id = ?', num(b.id)) || no(404, "Bunday o'yinchi yo'q.") : null, key = u ? keyOf(u) : /^[0-9A-F]{40}$/.test(b.key) ? b.key : no(400, "O'yinchi tanlanmagan."), name = u?.name ?? playing().find(p => p.key === key)?.name ?? mark(key)?.name ?? 'mehmon';
    const act = String(b.do), text = String(b.reason ?? '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 120), amount = num(b.amount, 1e12), hours = num(b.hours, 1e6), end = hours ? now() + hours * 3600 : FOREVER, online = b.where === 'online' || !u;
    if (['ban', 'mute', 'kick'].includes(act) && u?.admin) no(409, "Adminni bloklab bo'lmaydi.");
    const set = (what, value) => run(`INSERT INTO marks(key, name, ${what}) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET ${what} = excluded.${what}, name = excluded.name`, key, name, value), send = (kind, value) => run('INSERT INTO parcels(key, kind, value, created) VALUES(?,?,?,?)', key, kind, String(value), now());
    let note = '';
    atomic(() => {
      switch (act) {
        case 'ban': set('banned', end); set('reason', text); if (u) run("DELETE FROM sessions WHERE user = ? AND kind = 'game'", u.id); note = until(end) + (text ? '. ' + text : ''); break;
        case 'unban': set('banned', 0); break;
        case 'mute': set('muted', end); note = until(end) + (text ? '. ' + text : ''); break;
        case 'unmute': set('muted', 0); break;
        case 'kick': send('kick', text || 'admin'); note = text; break;
        case 'message': if (!text) no(400, 'Xabar matnini yozing.'); send('message', text); note = text; break;
        case 'money': if (amount < 1000 || amount > 10_000_000_000) no(400, "Summa 1 000 dan 10 milliard so'mgacha bo'lsin."); if (online) send('money', amount); else give(u.id, 'money', amount, 'admin'); note = `${amount.toLocaleString('en').replaceAll(',', ' ')} so'm, ${online ? 'onlayn' : 'yakka'}`; break;
        case 'car': if (!CARS.has(b.car)) no(400, "Bunday mashina yo'q."); if (online) send('car', b.car); else give(u.id, 'car', b.car, 'admin'); note = `${b.car}, ${online ? 'onlayn' : 'yakka'}`; break;
        case 'gems': if (!u) no(400, 'Olmos faqat saytda profili bor o\'yinchiga beriladi.'); if (amount < 1 || amount > 100_000) no(400, "Olmos 1 dan 100 000 gacha bo'lsin."); run('UPDATE users SET gems = gems + ? WHERE id = ?', amount, u.id); run('INSERT INTO ledger(user, gems, reason, created) VALUES(?,?,?,?)', u.id, amount, 'admin ' + a.name, now()); note = amount + ' olmos'; break;
        case 'vip': if (!u) no(400, 'VIP faqat saytda profili bor o\'yinchiga beriladi.'); if (amount < 1 || amount > 3650) no(400, "Kun 1 dan 3650 gacha bo'lsin."); run('UPDATE users SET vip = MAX(vip, ?) + ? WHERE id = ?', now(), amount * 86400, u.id); note = amount + ' kun'; break;
        default: no(400, 'Bunday amal yo\'q.');
      }
      run('INSERT INTO audit(admin, target, action, detail, created) VALUES(?,?,?,?,?)', a.name, name, act, note, now());
    });
    return { ok: true };
  },
  // Every game server calls here every few seconds: who is on it, and what the admins have decided meanwhile.
  'POST /api/server/sync': (b, req) => {
    const given = Buffer.from(sha((req.headers.authorization || '').replace(/^Bearer /, ''))), right = Buffer.from(sha(SERVER_KEY)); if (!crypto.timingSafeEqual(given, right)) no(403, 'Server kaliti noto\'g\'ri.');
    const list_ = list(b.players, 200).map(p => ({ key: String(p.key).slice(0, 40), name: String(p.name).slice(0, 24), money: num(p.money), cars: num(p.cars), role: num(p.role, 9) }));
    servers.set(num(b.port, 65535), { name: String(b.name ?? '').slice(0, 40), players: list_, at: now() });
    for (const id of list(b.taken, 200)) run('UPDATE parcels SET taken = ? WHERE id = ? AND taken IS NULL', now(), num(id));
    const t = now(), give_ = []; for (const p of list_) for (const g of all('SELECT id, key, kind, value FROM parcels WHERE key = ? AND taken IS NULL ORDER BY id LIMIT 20', p.key)) give_.push(g);
    return { banned: all('SELECT key, reason FROM marks WHERE banned > ?', t).map(m => ({ key: m.key, text: m.reason })), muted: all('SELECT key FROM marks WHERE muted > ?', t).map(m => m.key), give: give_ };
  },
  // ---- the game itself
  'POST /api/game/login': async (b, req) => { const u = await login(b, req.ip); allowed(u); return { token: open(u.id, 'game'), ...mine(u) }; },
  'POST /api/game/logout': (b, req) => { run('DELETE FROM sessions WHERE hash = ?', sha((req.headers.authorization || '').replace(/^Bearer /, ''))); return { ok: true }; },
  'GET /api/game/me': (b, req) => mine(need(req, 'game')),
  'GET /api/game/save': (b, req) => { const s = one('SELECT * FROM saves WHERE user = ?', need(req, 'game').id); return { body: s?.body ?? '', updated: s?.updated ?? 0 }; },
  'POST /api/game/save': (b, req) => {
    const u = need(req, 'game'); limit('save' + u.id, 40, 60);
    if (typeof b.body !== 'string' || b.body.length > 60_000) no(400, 'Saqlash fayli yaroqsiz.');
    try { JSON.parse(JSON.parse(b.body).profile); } catch { no(400, 'Saqlash fayli yaroqsiz.'); }
    run('INSERT INTO saves VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET body = excluded.body, updated = excluded.updated', u.id, b.body, now()); return { updated: now() };
  },
  // Time played is measured here, between two signs of life, never told by the game.
  'POST /api/game/beat': (b, req) => {
    const u = need(req, 'game'), t = now(), gap = t - u.beat; let played = gap > 0 && gap <= BEAT_MAX ? gap : 0, toward = u.toward + played;
    atomic(() => { if (toward >= REWARD_SECONDS) { toward -= REWARD_SECONDS; give(u.id, 'money', u.vip > t ? VIP_REWARD : REWARD, 'time'); } run('UPDATE users SET beat = ?, played = played + ?, toward = ? WHERE id = ?', t, played, toward, u.id); });
    return mine(one('SELECT * FROM users WHERE id = ?', u.id));
  },
  'POST /api/game/taken': (b, req) => { const u = need(req, 'game'); for (const id of list(b.ids, 50)) run('UPDATE grants SET taken = ? WHERE id = ? AND user = ? AND taken IS NULL', now(), num(id), u.id); return { ok: true }; },
  'POST /api/game/spend': (b, req) => { const u = need(req, 'game'); spend(u, b.id); return mine(one('SELECT * FROM users WHERE id = ?', u.id)); },
};
const mine = u => ({ ...face(u), id: u.id, online: u.online, grants: waiting(u) });

function cookie(res, token, age = 14 * 86400) { res.setHeader('Set-Cookie', `usr=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${HTTPS ? '; Secure' : ''}`); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const PUBLIC = path.join(__dirname, 'public'), PAGES = { '/': 'index.html', '/kirish': 'login.html', '/royxat': 'register.html', '/profil': 'profile.html', '/dokon': 'shop.html', '/admin': 'admin.html' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); req.ip = req.socket.remoteAddress; req.query = url.searchParams;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    if (url.pathname.startsWith('/api/')) {
      const f = api[req.method + ' ' + url.pathname] || no(404, 'Topilmadi.'); let body = {};
      if (req.method === 'POST') {
        const from = req.headers.origin; if (from && new URL(from).host !== req.headers.host) no(403, 'Boshqa saytdan kelgan so\'rov.');
        if (!/^application\/json/.test(req.headers['content-type'] || '')) no(415, 'JSON kerak.');
        let text = '', size = 0; for await (const c of req) { size += c.length; if (size > 100_000) no(413, 'Juda katta.'); text += c.toString('latin1'); }
        try { body = JSON.parse(Buffer.from(text, 'latin1').toString('utf8') || '{}'); } catch { no(400, 'JSON xato.'); } if (!body || typeof body !== 'object') no(400, 'JSON xato.');
      }
      const out = JSON.stringify(await f(body, req, res)); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(out); return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') no(405, 'Mumkin emas.');
    const file = path.normalize(path.join(PUBLIC, PAGES[url.pathname] || decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) no(404, 'Bunday sahifa yo\'q.');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': file.endsWith('.html') ? 'no-cache' : 'max-age=3600' }); fs.createReadStream(file).pipe(res);
  } catch (e) {
    const code = e instanceof Refusal ? e.code : e instanceof URIError || e instanceof TypeError && /URL/.test(e.message) ? 400 : 500; if (code === 500) console.error(e);
    if (!res.headersSent) res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: code === 500 ? "Serverda xato. Keyinroq urinib ko'ring." : e.message }));
  }
});
server.requestTimeout = 15_000; server.headersTimeout = 10_000;
if (require.main === module) server.listen(PORT, HOST, () => console.log(`UZBEK STREET RACING sayti: http://${HOST}:${PORT}`));
module.exports = { server, db, SERVER_KEY };
