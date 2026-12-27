'use strict';
const CARS = { nexia2: 'Nexia 2', matiz: 'Daewoo Matiz', vaz2106: 'VAZ 2106', damas: 'Chevrolet Damas', gentra: 'Chevrolet Gentra', cobalt: 'Chevrolet Cobalt', lacetti: 'Lacetti (poyga)', onix: 'Chevrolet Onix', e34: 'BMW E34', monza: 'Chevrolet Monza', tracker: 'Chevrolet Tracker 2', chazor: 'BYD Chazor', malibu: 'Chevrolet Malibu 2', k5: 'KIA K5', songplusdmi: 'BYD Song Plus DM-i', songplus: 'BYD Song Plus EV', seal: 'BYD Seal', sealion7: 'BYD Sealion 7' };
const RACES = { 'race-markaz': 'Markaz aylanasi', 'race-bozor': 'Bozor aylanasi', 'race-shimol': 'Shimoliy aylana', 'race-halqa': 'Katta halqa' };
const $ = s => document.querySelector(s), page = document.body.dataset.page;
/** Text always goes in as text, never as markup. */
function el(tag, props = {}, ...kids) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e) e[k] = v; else e.setAttribute(k, v); e.append(...kids.filter(k => k != null)); return e; }
const som = n => Math.round(n).toLocaleString('en').replaceAll(',', ' ') + " so'm", day = t => new Date(t * 1000).toLocaleDateString('uz-Latn'), hours = s => s < 3600 ? Math.floor(s / 60) + ' daqiqa' : `${Math.floor(s / 3600)} soat ${Math.floor(s % 3600 / 60)} daqiqa`;
async function ask(url, body) { let r; try { r = await fetch('/api/' + url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw new Error("Server javob bermayapti. Internetni tekshirib, qayta urinib ko'ring."); } const d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.error), { code: r.status }); return d; }
function say(text, good) { const s = $('.say'); s.textContent = text; s.className = 'say ' + (good ? 'good' : 'bad'); s.scrollIntoView({ block: 'nearest' }); }
const picture = id => el('img', { src: `img/cars/${CARS[id] ? id : 'nexia2'}.webp`, alt: '', width: 640, height: 300 });
function table(heads, rows) { return el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(h => el('th', { className: h[1] || '', scope: 'col' }, h[0])))), el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map((c, i) => el('td', { className: heads[i][1] || '' }, c))))))); }

const pages = {
  async index() {
    $('#cars').append(...Object.entries(CARS).map(([id, n]) => el('div', {}, picture(id), el('span', {}, n))));
    const top = await ask('top'); $('#top').append(top.length ? table([['Haydovchi'], ['Daraja', 'n'], ['Mashinalar', 'n'], ["O'ynagan vaqti", 'n']], top.map(t => [el('span', {}, t.name, t.vip ? el('span', { className: 'vip' }, 'VIP') : null), t.level, t.cars, hours(t.played)])) : el('p', { className: 'empty' }, "Hali hech kim yo'q. Birinchi bo'lib profil oching va o'yinga kiring."));
  },
  login: () => form('#login', 'login'), register: () => form('#register', 'register'),
  async profile(me) {
    if (!me) return location.replace('/kirish');
    const p = me.progress, box = $('#profile'); box.replaceChildren();
    box.append(el('div', { className: 'who' }, el('div', {}, el('h1', {}, me.name, me.vip ? el('span', { className: 'vip' }, 'VIP') : null), el('p', { className: 'lead' }, me.vip ? `VIP ${day(me.vip)} gacha` : `${day(me.created)} dan beri o'yinda`),
      p ? el('div', { className: 'level' }, `${p.level}-daraja`, el('div', { className: 'track', role: 'progressbar', ariaValueNow: Math.round(p.part * 100), ariaLabel: 'Keyingi darajagacha' }, el('i'))) : null), el('div', { className: 'purse' }, p ? el('b', {}, som(p.money)) : null, el('b', { className: 'g' }, me.gems + ' olmos'), el('a', { href: '/dokon' }, "Do'konga o'tish"))));
    if (p) box.querySelector('.track i').style.width = p.part * 100 + '%';
    if (me.waiting.length) box.append(el('p', { className: 'note' }, "O'yinga kirganingizda sizni kutmoqda: " + me.waiting.map(g => g.kind === 'car' ? CARS[g.value] || g.value : som(g.value)).join(', ')));
    if (!p) box.append(el('p', { className: 'note' }, "O'yinni oching, bosh menyuda ismingiz ustiga bosing va shu profil bilan kiring. Mashinalaringiz va pulingiz shu yerda ko'rinadi."));
    const facts = [["O'ynagan vaqti", hours(me.played)], ['Keyingi mukofot', `${Math.ceil(me.next / 60)} daqiqadan keyin`], ['Mukofot', som(me.reward)]]; if (p) facts.push(['Taksi safarlari', p.rides], ['Tugatilgan ishlar', p.done], ["To'langan jarimalar", som(p.fines)], ['Haydovchilik guvohnomasi', p.licence ? 'Bor' : "Yo'q"]);
    box.append(el('dl', { className: 'facts' }, ...facts.map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, String(b))))));
    if (p) box.append(el('section', {}, el('h2', {}, `Garaj: ${p.cars.length} ta mashina`), el('div', { className: 'garage' }, ...p.cars.map(c => el('div', {}, picture(c), el('span', { className: c === p.car ? 'now' : '' }, (CARS[c] || c) + (c === p.car ? ', hozir shunda' : '')))))));
    if (p?.bests.length) box.append(el('section', {}, el('h2', {}, 'Poygalardagi eng yaxshi vaqt'), table([['Poyga'], ['Vaqt', 'n']], p.bests.map(b => [RACES[b.id] || b.id, `${Math.floor(b.seconds / 60)}:${(b.seconds % 60).toFixed(1).padStart(4, '0')}`]))));
    if (me.orders.length) box.append(el('section', {}, el('h2', {}, 'Buyurtmalar'), el('p', { className: 'say' }), table([['Nima'], ['Sana'], ['Narxi', 'n'], ['Holati', 'n']], me.orders.map(o => [o.title, day(o.created), som(o.price), o.status === 'pending' ? el('button', { className: 'button quiet', onclick: () => act('order/cancel', { id: o.id }) }, 'Bekor qilish') : { paid: "To'landi", cancelled: 'Bekor qilindi' }[o.status]]))));
    box.append(el('section', {}, el('button', { className: 'button quiet', onclick: async () => { await ask('logout', {}); location.href = '/'; } }, 'Profildan chiqish')));
  },
  async shop(me) {
    const shop = await ask('shop'); if (me) $('#purse').append(el('b', { className: 'g' }, me.gems + ' olmos'), el('span', { className: 'lead' }, me.name));
    const go = f => me ? f() : location.href = '/kirish', owned = p => p.kind === 'car' && (me?.progress?.cars.includes(p.value) || me?.waiting.some(w => w.value === p.value));
    $('#gems').append(...shop.gems.map(p => el('li', {}, el('div', { className: 'pic' }, p.kind === 'car' ? picture(p.value) : el('b', {}, p.kind === 'vip' ? 'VIP' : p.value / 1e6 + ' mln')), el('div', {}, el('h3', {}, p.title), el('p', {}, p.about)), el('span', { className: 'cost' }, p.gems + ' olmos'), el('button', { className: 'button', disabled: owned(p) || !!me && me.gems < p.gems, onclick: () => go(async () => { if (confirm(`${p.title}: ${p.gems} olmosga olinsinmi?`)) await act('spend', { id: p.id }, p.kind === 'vip' ? 'VIP yoqildi.' : "Olindi. O'yinga kirganingizda hisobingizga tushadi."); }) }, owned(p) ? 'Sizda bor' : me && me.gems < p.gems ? 'Olmos yetmaydi' : 'Olish'))));
    $('#money').append(...shop.money.map(p => el('li', {}, el('div', { className: 'pic' }, el('b', {}, String(p.gems))), el('div', {}, el('h3', {}, p.title), p.tag ? el('p', { className: 'tag' }, p.tag + ' foydali') : null), el('span', { className: 'cost' }, som(p.price)), el('button', { className: 'button', onclick: () => go(() => act('order', { id: p.id }, "Buyurtma qabul qilindi. To'lov tasdiqlangach olmos tushadi. Holatini profilingizda ko'rasiz.")) }, 'Buyurtma berish'))));
    const kept = sessionStorage.getItem('said'); if (kept) { sessionStorage.removeItem('said'); say(kept, true); }
  },
  admin: me => desk(me),
};
async function act(url, body, text) { try { await ask(url, body); if (text) sessionStorage.setItem('said', text); location.reload(); } catch (e) { if (e.code === 401) location.href = '/kirish'; else say(e.message); } }
function form(sel, url) { const f = $(sel), b = f.querySelector('button'); f.addEventListener('submit', async e => { e.preventDefault(); b.disabled = true; say('', true); try { await ask(url, Object.fromEntries(new FormData(f))); location.href = '/profil'; } catch (x) { say(x.message); b.disabled = false; } }); }
(async () => {
  let me = null; try { me = await ask('me'); } catch { }
  document.querySelectorAll('[data-in]').forEach(e => e.hidden = !me); document.querySelectorAll('[data-out]').forEach(e => e.hidden = !!me); document.querySelectorAll('[data-admin]').forEach(e => e.hidden = !me?.admin);
  try { await pages[page]?.(me); } catch (e) { const m = $('main'); m.append(el('p', { className: 'wrap empty' }, e.message)); }
})();
