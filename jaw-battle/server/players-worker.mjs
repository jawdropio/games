// JAW BATTLE player list + gifts (a Cloudflare Worker, for a grown-up to deploy).
//   - Each player picks a made-up NICKNAME (no real names!). We store only: nickname, when they joined, last seen.
//   - The game boss (you!) can GIVE a player coins, a skin or a gun. The player's game picks the gift up next time it opens.
// Needs: a KV namespace bound as JAW_KV, and a secret called ADMIN_TOKEN (see README.md). Never put the token in the game files.
const OK_NAME = /^[A-Za-z0-9 ]{3,16}$/;
const keyOf = n => n.toLowerCase().replace(/ /g, '');
const RESERVED = ['jwtb']; // nicknames only the game boss can have (add more here)
// ranks: every 5000 points = one rank up (Silver is the lowest, Diamond the best)
const TIERS = ['Silver', 'Gold', 'Platinum', 'Diamond'];
const tierOf = pts => TIERS[Math.max(0, Math.min(TIERS.length - 1, Math.floor(pts / 5000)))];
const OK_CODE = /^[A-Za-z0-9]{1,10}$/; // a player's secret code: 1 to 10 letters or numbers
async function hashCode(code, salt) { // the code is never stored, only a scrambled version of it
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 20000 }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const total = p => Math.max(0, (p.earned || 0) + (p.bonus || 0));

function cors(h = {}) { return { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', ...h }; }
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors({ 'Content-Type': 'application/json' }) });
const err = (status, msg) => json({ error: msg }, status);

function safeEqual(a, b) { // compare secrets without leaking where they differ
  a = String(a || ''); b = String(b || ''); let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
const isAdmin = (req, env) => !!env.ADMIN_TOKEN && safeEqual(req.headers.get('Authorization'), 'Bearer ' + env.ADMIN_TOKEN);
async function body(req) { try { const t = await req.text(); if (t.length > 4000) return null; return JSON.parse(t || '{}'); } catch (e) { return null; } }

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/', kv = env.JAW_KV;
    if (!kv) return err(500, 'server is not set up (no JAW_KV)');
    if (request.method === 'GET' && path === '/') return json({ ok: true, name: 'JAW BATTLE players' });

    // a new player picks a nickname -> gets a secret player token (kept inside their browser)
    if (request.method === 'POST' && path === '/players/jaw-battle') {
      const b = await body(request); if (!b) return err(400, 'bad request');
      const name = String(b.name || '').trim().replace(/\s+/g, ' ');
      if (!OK_NAME.test(name) || /\d{4,}/.test(name)) return err(400, 'Pick 3 to 16 letters or numbers (no long numbers).');
      const k = 'p:' + keyOf(name), old = await kv.get(k, 'json'), reserved = RESERVED.includes(keyOf(name));
      if (reserved && !isAdmin(request, env)) return err(403, 'That nickname belongs to the game boss.');
      if (old && reserved) return json({ name: old.name, token: old.token }); // the boss signing in again (new computer)
      if (old) return err(409, 'That nickname is taken. Pick another!');
      const code = String(b.code || '');
      if (!reserved && !OK_CODE.test(code)) return err(400, 'Make a secret code: 1 to 10 letters or numbers.');
      const token = crypto.randomUUID() + crypto.randomUUID().slice(0, 8), now = Date.now(), rec = { name, token, created: now, seen: now, earned: 0, bonus: 0 };
      if (!reserved) { rec.salt = crypto.randomUUID(); rec.hash = await hashCode(code, rec.salt); }
      await kv.put(k, JSON.stringify(rec));
      return json({ name, token });
    }
    // sign in on another computer / switch accounts: nickname + secret code -> your token and your saved progress
    if (request.method === 'POST' && path === '/login') {
      const b = await body(request); if (!b) return err(400, 'bad request');
      const key = keyOf(String(b.name || '')), k = 'p:' + key, p = await kv.get(k, 'json');
      if (!p) return err(404, 'no account with that nickname');
      if (!p.hash) return err(400, 'this account has no code (ask the game boss)');
      const fk = 'f:' + key, f = (await kv.get(fk, 'json')) || { n: 0, t: 0 }, now = Date.now();
      if (f.n >= 5 && now - f.t < 600000) return err(429, 'too many tries');
      if (now - f.t >= 600000) f.n = 0;
      const h = await hashCode(String(b.code || ''), p.salt);
      if (!safeEqual(h, p.hash)) { f.n++; f.t = now; await kv.put(fk, JSON.stringify(f)); return err(403, 'wrong code'); }
      await kv.delete(fk); p.seen = now; await kv.put(k, JSON.stringify(p));
      return json({ name: p.name, token: p.token, save: p.save || '', points: total(p), tier: tierOf(total(p)) });
    }
    // a player's game asks "did the boss send me anything?" (needs their secret token)
    if (request.method === 'POST' && path === '/claim') {
      const b = await body(request); if (!b) return err(400, 'bad request');
      const k = 'p:' + keyOf(String(b.name || '')), p = await kv.get(k, 'json');
      if (!p || !safeEqual(p.token, b.token)) return err(403, 'unknown player');
      p.seen = Date.now();
      if (typeof b.save === 'string' && b.save.length <= 8000) p.save = b.save; // progress saved to the account
      const e = Math.floor(+b.earned); if (Number.isFinite(e) && e > (p.earned || 0)) { p.earned = Math.min(e, 5000000); await kv.delete('board'); } // points the player earned by playing (never goes down)
      await kv.put(k, JSON.stringify(p));
      const gk = 'g:' + keyOf(p.name), gifts = (await kv.get(gk, 'json')) || [];
      if (gifts.length) await kv.delete(gk);
      return json({ gifts, bonus: p.bonus || 0, points: total(p), tier: tierOf(total(p)) });
    }
    // the rank board: everyone who has played, best first (anyone can look)
    if (request.method === 'GET' && path === '/board') {
      const cached = await kv.get('board', 'json');
      if (cached && Date.now() - cached.t < 30000) return json({ board: cached.board });
      const list = await kv.list({ prefix: 'p:', limit: 1000 }), rows = [];
      for (const k of list.keys) { const p = await kv.get(k.name, 'json'); if (p && (p.earned > 0 || p.bonus)) rows.push({ name: p.name, points: total(p), tier: tierOf(total(p)) }); }
      rows.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
      const board = rows.slice(0, 100); await kv.put('board', JSON.stringify({ t: Date.now(), board }));
      return json({ board });
    }
    // ---- the game boss only (needs the ADMIN_TOKEN) ----
    if (path.startsWith('/admin')) {
      if (!isAdmin(request, env)) return err(401, 'admin token needed');
      if (request.method === 'GET' && path === '/admin/players') {
        const list = await kv.list({ prefix: 'p:', limit: 1000 }), out = [];
        for (const k of list.keys) { const p = await kv.get(k.name, 'json'); if (p) out.push({ name: p.name, created: p.created, seen: p.seen, earned: p.earned || 0, bonus: p.bonus || 0, points: total(p), tier: tierOf(total(p)) }); }
        return json({ players: out });
      }
      if (request.method === 'POST' && path === '/admin/points') { // move someone up or down: +5000 = one rank up
        const b = await body(request); if (!b) return err(400, 'bad request');
        const k = 'p:' + keyOf(String(b.name || '')), p = await kv.get(k, 'json'); if (!p) return err(404, 'no player with that nickname');
        const n = Math.trunc(+b.points); if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 1000000) return err(400, 'points must be a number');
        p.bonus = Math.max(-1000000, Math.min(1000000, (p.bonus || 0) + n)); await kv.put(k, JSON.stringify(p)); await kv.delete('board');
        return json({ ok: true, name: p.name, points: total(p), tier: tierOf(total(p)) });
      }
      if (request.method === 'POST' && path === '/admin/code') { // forgot your code? the boss can set a new one
        const b = await body(request); if (!b) return err(400, 'bad request');
        const k = 'p:' + keyOf(String(b.name || '')), p = await kv.get(k, 'json'); if (!p) return err(404, 'no player with that nickname');
        const code = String(b.code || ''); if (!OK_CODE.test(code)) return err(400, 'code must be 1 to 10 letters or numbers');
        p.salt = crypto.randomUUID(); p.hash = await hashCode(code, p.salt); await kv.put(k, JSON.stringify(p)); await kv.delete('f:' + keyOf(p.name));
        return json({ ok: true, name: p.name });
      }
      if (request.method === 'POST' && path === '/admin/gift') {
        const b = await body(request); if (!b) return err(400, 'bad request');
        const p = await kv.get('p:' + keyOf(String(b.name || '')), 'json'); if (!p) return err(404, 'no player with that nickname');
        const g = { at: Date.now() };
        if (Number.isFinite(+b.coins) && +b.coins > 0) g.coins = Math.min(100000, Math.floor(+b.coins));
        if (typeof b.skin === 'string' && /^[a-z]{2,12}$/.test(b.skin)) g.skin = b.skin;
        if (Number.isInteger(+b.gun) && +b.gun >= 0 && +b.gun <= 9 && b.gun !== '') g.gun = +b.gun;
        if (typeof b.note === 'string') g.note = b.note.slice(0, 60);
        if (!g.coins && !g.skin && g.gun === undefined) return err(400, 'nothing to give');
        const gk = 'g:' + keyOf(p.name), gifts = (await kv.get(gk, 'json')) || []; gifts.push(g); await kv.put(gk, JSON.stringify(gifts.slice(-20)));
        return json({ ok: true, gave: g, to: p.name });
      }
    }
    return err(404, 'not found');
  },
};
