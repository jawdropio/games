// JAW BATTLE player list + gifts (a Cloudflare Worker, for a grown-up to deploy).
//   - Each player picks a made-up NICKNAME (no real names!). We store only: nickname, when they joined, last seen.
//   - The game boss (you!) can GIVE a player coins, a skin or a gun. The player's game picks the gift up next time it opens.
// Needs: a KV namespace bound as JAW_KV, and a secret called ADMIN_TOKEN (see README.md). Never put the token in the game files.
const OK_NAME = /^[A-Za-z0-9 ]{3,16}$/;
const keyOf = n => n.toLowerCase().replace(/ /g, '');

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
      const k = 'p:' + keyOf(name), old = await kv.get(k, 'json');
      if (old) return err(409, 'That nickname is taken. Pick another!');
      const token = crypto.randomUUID() + crypto.randomUUID().slice(0, 8), now = Date.now();
      await kv.put(k, JSON.stringify({ name, token, created: now, seen: now }));
      return json({ name, token });
    }
    // a player's game asks "did the boss send me anything?" (needs their secret token)
    if (request.method === 'POST' && path === '/claim') {
      const b = await body(request); if (!b) return err(400, 'bad request');
      const k = 'p:' + keyOf(String(b.name || '')), p = await kv.get(k, 'json');
      if (!p || !safeEqual(p.token, b.token)) return err(403, 'unknown player');
      p.seen = Date.now(); await kv.put(k, JSON.stringify(p));
      const gk = 'g:' + keyOf(p.name), gifts = (await kv.get(gk, 'json')) || [];
      if (gifts.length) await kv.delete(gk);
      return json({ gifts });
    }
    // ---- the game boss only (needs the ADMIN_TOKEN) ----
    if (path.startsWith('/admin')) {
      if (!isAdmin(request, env)) return err(401, 'admin token needed');
      if (request.method === 'GET' && path === '/admin/players') {
        const list = await kv.list({ prefix: 'p:', limit: 1000 }), out = [];
        for (const k of list.keys) { const p = await kv.get(k.name, 'json'); if (p) out.push({ name: p.name, created: p.created, seen: p.seen }); }
        return json({ players: out });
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
