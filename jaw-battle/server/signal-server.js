// JAW BATTLE "room code" server (for the grown-up to run).
// It only helps two players find each other with a short 4-digit code. It does NOT run the game
// and it stores nothing for long: each room is forgotten after 10 minutes (or as soon as it is used).
// Run it with:   node signal-server.js        (needs Node 16+, no installs)
// Then put its https:// address in index.html (SIGNAL_URL) — see README.md.
const http = require('http');
const PORT = process.env.PORT || 8787;
const TTL = 10 * 60 * 1000, MAX_ROOMS = 500, MAX_BODY = 30000, MAX_REQ_PER_MIN = 90;
const rooms = new Map();   // code -> { offer, answer, t }
const hits = new Map();    // ip -> { n, t }

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(obj === undefined ? '' : JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((ok, bad) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > MAX_BODY) { bad(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch (e) { bad(e); } });
    req.on('error', bad);
  });
}
const validDesc = (x, type) => x && x.type === type && typeof x.sdp === 'string' && x.sdp.length > 0 && x.sdp.length < 20000;
function newCode() { for (let i = 0; i < 60; i++) { const c = String(1000 + Math.floor(Math.random() * 9000)); if (!rooms.has(c)) return c; } return null; }

setInterval(() => { const now = Date.now(); for (const [c, r] of rooms) if (now - r.t > TTL) rooms.delete(c); for (const [ip, h] of hits) if (now - h.t > 60000) hits.delete(ip); }, 30000).unref();

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || '?', now = Date.now(), h = hits.get(ip) || { n: 0, t: now };
  if (now - h.t > 60000) { h.n = 0; h.t = now; } h.n++; hits.set(ip, h);
  if (h.n > MAX_REQ_PER_MIN) return send(res, 429, { error: 'slow down' });
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = (req.url || '/').split('?')[0], parts = url.split('/').filter(Boolean);
  try {
    if (req.method === 'GET' && parts.length === 0) return send(res, 200, { ok: true, name: 'JAW BATTLE room code server', rooms: rooms.size });
    if (req.method === 'POST' && parts[0] === 'host' && parts.length === 1) {       // host: store the offer, get a 4-digit code
      const b = await readBody(req);
      if (!validDesc(b.offer, 'offer')) return send(res, 400, { error: 'bad offer' });
      if (rooms.size >= MAX_ROOMS) return send(res, 503, { error: 'busy' });
      const code = newCode(); if (!code) return send(res, 503, { error: 'busy' });
      rooms.set(code, { offer: b.offer, answer: null, t: now }); return send(res, 200, { code });
    }
    const code = /^\d{4}$/.test(parts[1] || '') ? parts[1] : null, room = code && rooms.get(code);
    if (req.method === 'GET' && parts[0] === 'offer' && parts.length === 2) {       // guest: look up the offer
      if (!room) return send(res, 404, { error: 'no such code' });
      if (room.answer) return send(res, 409, { error: 'someone already joined' });
      return send(res, 200, { offer: room.offer });
    }
    if (req.method === 'POST' && parts[0] === 'answer' && parts.length === 2) {     // guest: leave the answer
      if (!room) return send(res, 404, { error: 'no such code' });
      const b = await readBody(req);
      if (room.answer) return send(res, 409, { error: 'someone already joined' });
      if (!validDesc(b.answer, 'answer')) return send(res, 400, { error: 'bad answer' });
      room.answer = b.answer; return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && parts[0] === 'answer' && parts.length === 2) {      // host: pick up the answer (then the room is deleted)
      if (!room) return send(res, 404, { error: 'no such code' });
      if (!room.answer) return send(res, 200, { answer: null });
      rooms.delete(code); return send(res, 200, { answer: room.answer });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) { return send(res, 400, { error: 'bad request' }); }
});
if (require.main === module) server.listen(PORT, () => console.log('JAW BATTLE room code server listening on port ' + PORT));
module.exports = { server, rooms };
