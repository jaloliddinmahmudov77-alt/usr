'use strict';
/** The admins' desk. Everything here is checked again by the server. */
const TIMES = [[1, '1 soat'], [24, '1 kun'], [168, '7 kun'], [720, '30 kun'], [0, 'Butunlay']], ROLES = ['', 'Taksist', 'Oshpaz', 'Usta', 'Evakuator'];
const when = t => t >= 4_102_444_800 ? 'butunlay' : new Date(t * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' gacha', ago = t => { if (!t) return 'hali kirmagan'; const s = Date.now() / 1000 - t; return s < 90 ? 'hozir' : s < 3600 ? Math.floor(s / 60) + ' daqiqa oldin' : s < 86400 ? Math.floor(s / 3600) + ' soat oldin' : Math.floor(s / 86400) + ' kun oldin'; };
const field = (label, input) => el('label', {}, label, input), choose = (name, all) => el('select', { name }, ...all.map(([v, t]) => el('option', { value: v }, t)));
const WHERE = p => p.id ? field('Qayerga', choose('where', [['solo', "Yakka o'yin profiliga"], ['online', 'Onlayn hisobiga']])) : null;
const ACTS = {
  money: p => ({ title: 'Pul berish', fields: [field("Summa, so'm", el('input', { name: 'amount', type: 'number', min: 1000, max: 10000000000, step: 1000, value: 10000000, required: true })), WHERE(p)] }),
  car: p => ({ title: 'Mashina berish', fields: [field('Mashina', choose('car', Object.entries(CARS))), WHERE(p)] }),
  gems: () => ({ title: 'Olmos berish', fields: [field('Nechta olmos', el('input', { name: 'amount', type: 'number', min: 1, max: 100000, value: 100, required: true }))] }),
  vip: () => ({ title: 'VIP berish', fields: [field('Necha kun', el('input', { name: 'amount', type: 'number', min: 1, max: 3650, value: 30, required: true }))] }),
  message: () => ({ title: 'Xabar yuborish', hint: "O'yinchi onlayn o'ynayotganida ekraniga chiqadi.", fields: [field('Xabar', el('input', { name: 'reason', maxLength: 120, required: true }))] }),
  kick: () => ({ title: 'Serverdan chiqarish', hint: 'Qayta kira oladi. Kirmasligi uchun ban bering.', fields: [field('Sabab', el('input', { name: 'reason', maxLength: 120 }))] }),
  mute: () => ({ title: 'Ovozini o\'chirish', hint: "Boshqalar uning ovozini eshitmaydi.", fields: [field('Qancha vaqtga', choose('hours', TIMES)), field('Sabab', el('input', { name: 'reason', maxLength: 120 }))] }),
  ban: () => ({ title: 'Ban berish', hint: "Profilga ham, onlayn serverga ham kira olmaydi.", fields: [field('Qancha vaqtga', choose('hours', TIMES)), field('Sabab (o\'yinchi ko\'radi)', el('input', { name: 'reason', maxLength: 120 }))] }),
};
function act_(p, what) {
  if (!ACTS[what]) return send(p, { do: what });
  const d = $('#act'), a = ACTS[what](p), f = d.querySelector('form'); d.querySelector('h2').textContent = a.title + ': ' + p.name; d.querySelector('.hint').textContent = a.hint || ''; d.querySelector('.fields').replaceChildren(...a.fields.filter(Boolean)); d.returnValue = '';
  d.onclose = () => { if (d.returnValue === 'ok') send(p, { do: what, ...Object.fromEntries(new FormData(f)) }); }; d.showModal();
}
async function send(p, body) { try { await ask('admin/act', p.id ? { id: p.id, ...body } : { key: p.key, ...body }); say(`${p.name}: bajarildi.`, true); await show(tab); } catch (e) { say(e.message); } }
const small = (text, on, kind = '') => el('button', { className: 'mini ' + kind, onclick: on }, text), tag = (text, kind = '') => el('span', { className: 'mark ' + kind }, text);
const tools = (p, solo) => el('div', { className: 'tools' }, small('Pul', () => act_(p, 'money')), small('Mashina', () => act_(p, 'car')), p.id ? small('Olmos', () => act_(p, 'gems')) : null, p.id ? small('VIP', () => act_(p, 'vip')) : null, solo && !p.online ? null : small('Xabar', () => act_(p, 'message')), solo && !p.online ? null : small('Chiqarish', () => act_(p, 'kick')),
  p.admin ? null : p.muted ? small('Mute olish', () => act_(p, 'unmute'), 'good') : small('Mute', () => act_(p, 'mute'), 'bad'), p.admin ? null : p.banned ? small('Bandan olish', () => act_(p, 'unban'), 'good') : small('Ban', () => act_(p, 'ban'), 'bad'));
let tab = 'players', find = '', at = 0;
const views = {
  async players(box) {
    const r = await ask(`admin/players?q=${encodeURIComponent(find)}&page=${at}`), look = el('input', { type: 'search', placeholder: "Ism bo'yicha qidirish", value: find, ariaLabel: "Ism bo'yicha qidirish" }); let wait;
    look.oninput = () => { clearTimeout(wait); wait = setTimeout(async () => { find = look.value; at = 0; await show('players'); const n = $('input[type=search]'); n.focus(); n.setSelectionRange(find.length, find.length); }, 350); };
    box.append(el('div', { className: 'find' }, look, el('span', { className: 'hint' }, `${r.total} ta o'yinchi`)));
    if (!r.players.length) return box.append(el('p', { className: 'empty' }, find ? 'Bunday ism topilmadi.' : "Hali hech kim ro'yxatdan o'tmagan."));
    box.append(el('ul', { className: 'people' }, ...r.players.map(p => el('li', {}, el('div', {}, el('h3', {}, p.name, p.admin ? tag('Admin', 'blue') : null, p.vip ? tag('VIP', 'gold') : null, p.online ? tag(p.online.server, 'green') : null, p.banned ? tag('Ban ' + when(p.banned), 'red') : null, p.muted ? tag('Mute ' + when(p.muted), 'red') : null),
      el('p', { className: 'hint' }, `${p.level}-daraja, ${som(p.money)}, ${p.gems} olmos, ${p.cars.length} ta mashina. O'ynagan: ${hours(p.played)}. Oxirgi marta: ${ago(p.seen)}`), p.online ? el('p', { className: 'hint' }, `Onlayn hisobi: ${som(p.online.money)}, ${p.online.cars} ta mashina`) : null, p.banned && p.reason ? el('p', { className: 'hint' }, 'Sabab: ' + p.reason) : null), tools(p, true)))));
    if (r.total > 25) box.append(el('div', { className: 'row' }, el('button', { className: 'button quiet', disabled: !at, onclick: () => { at--; show('players'); } }, 'Oldingi'), el('span', {}, `${at + 1} / ${Math.ceil(r.total / 25)}`), el('button', { className: 'button quiet', disabled: (at + 1) * 25 >= r.total, onclick: () => { at++; show('players'); } }, 'Keyingi')));
  },
  async online(box) {
    const r = await ask('admin/online'); box.append(el('div', { className: 'facts' }, ...r.servers.map(s => el('div', {}, el('span', { className: 'hint' }, s.name), el('b', {}, s.alive ? `${s.count} / 100` : "O'chiq")))));
    if (!r.servers.length) return box.append(el('p', { className: 'empty' }, "O'yin serverlari hali ulanmagan. Ularni start-servers.bat bilan yoqing."));
    box.append(r.players.length ? el('ul', { className: 'people' }, ...r.players.map(p => el('li', {}, el('div', {}, el('h3', {}, p.name, tag(p.server, 'green'), ROLES[p.role] ? tag(ROLES[p.role], 'blue') : null, p.account ? null : tag('Mehmon'), p.muted ? tag('Mute ' + when(p.muted), 'red') : null), el('p', { className: 'hint' }, `${som(p.money)}, ${p.cars} ta mashina${p.account && p.account !== p.name ? '. Profili: ' + p.account : ''}`)), tools(p)))) : el('p', { className: 'empty' }, "Hozir serverlarda hech kim yo'q."));
  },
  async marks(box) {
    const t = Date.now() / 1000, r = await ask('admin/marks'); box.append(r.length ? table([['Kim'], ['Ban'], ['Mute'], ['Sabab'], ['', 'n']], r.map(m => [m.name, m.banned > t ? when(m.banned) : '', m.muted > t ? when(m.muted) : '', m.reason, el('div', { className: 'tools' }, m.banned > t ? small('Bandan olish', () => act_(m, 'unban'), 'good') : null, m.muted > t ? small('Mute olish', () => act_(m, 'unmute'), 'good') : null)])) : el('p', { className: 'empty' }, "Ban yoki mute olgan o'yinchi yo'q."));
  },
  async orders(box) {
    const r = await ask('admin/orders'); box.append(el('p', { className: 'lead' }, 'Pul haqiqatan kelganini tekshirib, keyin tasdiqlang. Olmos shu zahoti beriladi.'));
    const close = async (o, paid) => { if (paid && !confirm(`${o.name} ${som(o.price)} to'laganini tekshirdingizmi?`)) return; try { await ask('admin/confirm', { id: o.id, paid }); await show('orders'); } catch (e) { say(e.message); } };
    box.append(r.length ? table([['№'], ['Kim'], ['Nima'], ['Sana'], ['Narxi', 'n'], ['', 'n']], r.map(o => [o.id, o.name, o.title, day(o.created), som(o.price), o.status !== 'pending' ? { paid: "To'landi", cancelled: 'Bekor qilindi' }[o.status] : el('div', { className: 'tools' }, small('Pul keldi', () => close(o, true), 'good'), small('Bekor qilish', () => close(o, false), 'bad'))])) : el('p', { className: 'empty' }, "Buyurtma yo'q."));
  },
  async log(box) {
    const names = { ban: 'Ban', unban: 'Bandan olindi', mute: 'Mute', unmute: 'Mute olindi', kick: 'Chiqarildi', message: 'Xabar', money: 'Pul', car: 'Mashina', gems: 'Olmos', vip: 'VIP' }, r = await ask('admin/log');
    box.append(r.length ? table([['Vaqt'], ['Admin'], ['Kimga'], ['Amal'], ['Tafsilot']], r.map(l => [new Date(l.created * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), l.admin, l.target, names[l.action] || l.action, l.detail])) : el('p', { className: 'empty' }, 'Hali amal bajarilmagan.'));
  },
};
async function show(name) { tab = name; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name)); const box = el('div'); try { await views[name](box); } catch (e) { box.append(el('p', { className: 'empty' }, e.message)); } if (tab === name) $('#view').replaceChildren(box); }
function desk(me) {
  if (!me) return location.replace('/kirish'); if (!me.admin) { $('#tabs').hidden = true; return $('#view').append(el('p', { className: 'empty' }, 'Bu sahifa faqat admin uchun.')); }
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { $('#say').textContent = ''; show(b.dataset.tab); }); show('players'); setInterval(() => { if (tab === 'online' && !$('#act').open) show('online'); }, 10_000);
}
