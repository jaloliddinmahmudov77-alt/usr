'use strict';
// node test.js      Runs the real server on a spare port with a throw-away database.
const os = require('node:os'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert'), { test, after } = require('node:test');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usr-')); process.env.DATA = dir;
const { server, db, SERVER_KEY } = require('./server.js'); let base;
const secret = () => 'sinov-' + Math.random().toString(36).slice(2) + 'Zz9';
const call = async (method, url, body, head = {}) => { const r = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...head }, body: body && JSON.stringify(body) }); return { code: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], raw: r.headers.get('set-cookie'), ...(await r.json().catch(() => ({}))) }; };
after(() => { server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('accounts, play time, premium', async t => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + server.address().port; const pass = secret(); let web, game, web2;
  await t.test('registration', async () => {
    assert.equal((await call('POST', '/api/register', { name: 'ab', password: pass })).code, 400); assert.equal((await call('POST', '/api/register', { name: '<b>x</b>', password: pass })).code, 400); assert.equal((await call('POST', '/api/register', { name: 'Sardor_01', password: 'short' })).code, 400);
    const r = await call('POST', '/api/register', { name: 'Sardor_01', password: pass }); assert.equal(r.code, 200); assert.match(r.raw, /HttpOnly; SameSite=Strict/); web = { cookie: r.cookie };
    assert.equal((await call('POST', '/api/register', { name: 'SARDOR_01', password: pass })).code, 409);
    const row = db.prepare('SELECT * FROM users').get(); assert.ok(!Buffer.from(row.pass).toString('latin1').includes(pass)); assert.equal(row.gems, 0);
  });
  await t.test('sign in from the game', async () => {
    assert.equal((await call('POST', '/api/game/login', { name: 'Sardor_01', password: pass + 'x' })).code, 401); assert.equal((await call('POST', '/api/game/login', { name: 'yoq_bunday', password: pass })).code, 401);
    const r = await call('POST', '/api/game/login', { name: 'sardor_01', password: pass }); assert.equal(r.code, 200); assert.equal(r.name, 'Sardor_01'); assert.equal(r.online.length, 64); game = { authorization: 'Bearer ' + r.token };
    assert.equal((await call('GET', '/api/me', null, game)).code, 401, 'a game key is no web session'); assert.equal((await call('GET', '/api/game/me')).code, 401);
  });
  await t.test('progress shows on the website', async () => {
    const profile = JSON.stringify({ money: 12_500_000, car: 'nexia2', cars: ['nexia2', 'damas'], xp: 950, rides: 7, done: ['a'], bests: [{ id: 'race-markaz', seconds: 310.4 }], licence: true });
    assert.equal((await call('POST', '/api/game/save', { body: 'junk' }, game)).code, 400); assert.equal((await call('POST', '/api/game/save', { body: JSON.stringify({ profile, tuning: {} }) }, game)).code, 200);
    const me = await call('GET', '/api/me', null, web); assert.deepEqual([me.progress.money, me.progress.cars.length, me.progress.level, me.progress.rides], [12_500_000, 2, 4, 7]); assert.ok(me.progress.part > 0 && me.progress.part < 1);
    assert.equal(JSON.parse((await call('GET', '/api/game/save', null, game)).body).profile, profile);
  });
  await t.test('10 million for 15 minutes, by the server clock only', async () => {
    const id = db.prepare('SELECT id FROM users').get().id, back = s => db.prepare('UPDATE users SET beat = beat - ? WHERE id = ?').run(s, id);
    await call('POST', '/api/game/beat', {}, game); back(5000); let r = await call('POST', '/api/game/beat', { played: 99999 }, game); assert.equal(r.next, 900, 'a long silence is not play');
    for (let i = 0; i < 14; i++) { back(60); r = await call('POST', '/api/game/beat', {}, game); } assert.equal(r.grants.length, 0); back(60); r = await call('POST', '/api/game/beat', {}, game); assert.deepEqual(r.grants.map(g => [g.kind, g.value]), [['money', '10000000']]);
    for (let i = 0; i < 30; i++) r = await call('POST', '/api/game/beat', {}, game); assert.equal(r.grants.length, 1, 'beating faster earns nothing');
    await call('POST', '/api/game/taken', { ids: [r.grants[0].id] }, game); assert.equal((await call('GET', '/api/game/me', null, game)).grants.length, 0);
  });
  await t.test('orders give gems only when the admin confirms, once', async () => {
    const o = await call('POST', '/api/order', { id: 'gems550' }, web); assert.equal(o.code, 200); assert.equal((await call('GET', '/api/me', null, web)).gems, 0);
    assert.equal((await call('POST', '/api/admin/confirm', { id: o.order, paid: true }, web)).code, 403); db.prepare('UPDATE users SET admin = 1').run();
    assert.equal((await call('POST', '/api/admin/confirm', { id: o.order, paid: true }, web)).code, 200); assert.equal((await call('POST', '/api/admin/confirm', { id: o.order, paid: true }, web)).code, 409); assert.equal((await call('GET', '/api/me', null, web)).gems, 550);
    assert.equal((await call('POST', '/api/order', { id: 'gems100' }, { ...web, origin: 'https://evil.example' })).code, 403);
  });
  await t.test('spending gems', async () => {
    let r = await call('POST', '/api/spend', { id: 'vip30' }, web); assert.equal(r.gems, 250); assert.ok(r.vip > Date.now() / 1000 + 29 * 86400); assert.equal(r.reward, 20_000_000);
    r = await call('POST', '/api/game/spend', { id: 'car-lacetti' }, game); assert.equal(r.gems, 30); assert.deepEqual(r.grants.map(g => g.value), ['lacetti']); assert.equal((await call('POST', '/api/spend', { id: 'car-lacetti' }, web)).code, 409); assert.equal((await call('POST', '/api/spend', { id: 'car-seal' }, web)).code, 402);
  });
  await t.test('admin: bans, mutes and gifts reach the game and the game servers', async () => {
    const link = { authorization: 'Bearer ' + SERVER_KEY }; await call('POST', '/api/register', { name: 'Bezori', password: secret() }).then(r => web2 = { cookie: r.cookie }); let web2x = web2; const pass2 = secret();
    await call('POST', '/api/register', { name: 'Shovqin', password: pass2 }); const p2 = await call('POST', '/api/game/login', { name: 'Shovqin', password: pass2 }), game2 = { authorization: 'Bearer ' + p2.token }; assert.equal(p2.code, 200);
    for (const u of ['players', 'online', 'marks', 'log']) assert.equal((await call('GET', '/api/admin/' + u, null, web2x)).code, 403); assert.equal((await call('POST', '/api/admin/act', { id: 1, do: 'gems', amount: 5 }, web2x)).code, 403); assert.equal((await call('GET', '/api/admin/players')).code, 401);
    const seen = await call('GET', '/api/admin/players?q=shov', null, web); assert.equal(seen.total, 1); const him = seen.players[0]; assert.equal(him.name, 'Shovqin'); const act = x => call('POST', '/api/admin/act', { id: him.id, ...x }, web);
    assert.equal((await call('POST', '/api/server/sync', { port: 7801, players: [] }, { authorization: 'Bearer nope' })).code, 403); const sync = x => call('POST', '/api/server/sync', { port: 7801, name: 'Zominlik 1', players: [{ key: him.key, name: 'Shovqin', money: 5e6, cars: 1 }], ...x }, link);
    assert.equal((await sync()).give.length, 0); assert.equal((await call('GET', '/api/admin/online', null, web)).players[0].account, 'Shovqin');
    assert.equal((await act({ do: 'gems', amount: 77 })).code, 200); assert.equal((await act({ do: 'gems', amount: 1e9 })).code, 400); assert.equal((await act({ do: 'car', car: 'ferrari' })).code, 400); assert.equal((await act({ do: 'car', car: 'k5' })).code, 200); assert.equal((await act({ do: 'money', amount: 3_000_000 })).code, 200); assert.equal((await act({ do: 'money', amount: 2_000_000, where: 'online' })).code, 200);
    const me = await call('GET', '/api/game/me', null, game2); assert.equal(me.gems, 77); assert.deepEqual(me.grants.map(g => g.value), ['k5', '3000000']);
    let r = await sync(); assert.deepEqual(r.give.map(g => [g.kind, g.value]), [['money', '2000000']]); r = await sync({ taken: r.give.map(g => g.id) }); assert.equal(r.give.length, 0, 'a gift arrives once');
    await act({ do: 'mute', hours: 1 }); assert.deepEqual((await sync()).muted, [him.key]); await act({ do: 'unmute' }); assert.equal((await sync()).muted.length, 0);
    await act({ do: 'ban', hours: 24, reason: 'aldash' }); assert.equal((await sync()).banned[0].text, 'aldash'); assert.equal((await call('GET', '/api/game/me', null, game2)).code, 401); r = await call('POST', '/api/game/login', { name: 'Shovqin', password: pass2 }); assert.equal(r.code, 423); assert.match(r.error, /aldash/);
    await act({ do: 'unban' }); assert.equal((await call('POST', '/api/game/login', { name: 'Shovqin', password: pass2 })).code, 200); assert.equal((await call('POST', '/api/admin/act', { id: 1, do: 'ban' }, web)).code, 409, 'admins are not banned'); assert.ok((await call('GET', '/api/admin/log', null, web)).code === 200);
  });
  await t.test('signing out and closed doors', async () => {
    await call('POST', '/api/game/logout', {}, game); assert.equal((await call('GET', '/api/game/me', null, game)).code, 401); await call('POST', '/api/logout', {}, web); assert.equal((await call('GET', '/api/me', null, web)).code, 401);
    for (const u of ['/../server.js', '/..%2fserver.js', '/%2e%2e/data/usr.db', '/data/usr.db']) assert.notEqual((await fetch(base + u)).status, 200);
    let last; for (let i = 0; i < 12; i++) last = await call('POST', '/api/login', { name: 'Sardor_01', password: 'wrong-' + i }); assert.equal(last.code, 429);
  });
});
