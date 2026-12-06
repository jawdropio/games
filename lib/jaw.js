// jaw.js: JawDrop building blocks for games on jawjaw.app.
// Add to a game with:  <script src="../lib/jaw.js"></script>
//
//   Leaderboard
//     await Jaw.scores.show(score)          // asks for 3-letter initials, saves, shows the top 10
//     await Jaw.scores.showBoard()          // just shows the top 10
//     await Jaw.scores.submit('JAW', 123)   // → { rank, top }      (no screens)
//     await Jaw.scores.top()                // → [{ name, score, at }]
//     await Jaw.scores.boards()             // → [{ board, scores }]  boards that have scores
//   Boards: split a game's leaderboard (per difficulty, per map, ...). Every call takes an optional
//   board, either a name or a mix of things, and each board has its own top 10:
//     Jaw.scores.show(score, { board: 'hard' })
//     Jaw.scores.show(score, { board: { map: 3, mode: 'hard' } })     // same as board 'map:3|mode:hard'
//     Jaw.scores.showBoard({ board: 'hard', title: 'Hard mode' })     // title: what the screen calls it
//
//   Feedback
//     Jaw.feedback.button()                 // adds a 💬 button; players send a rating + short note
//     await Jaw.feedback.send(5, 'so fun')  // (no screens)
//
//   Linking games (2-4 players, each on their own computer)
//     const link = await Jaw.link.lobby({ players: 2 })   // Host/Join screen with a 4-letter room code
//     link.isHost                           // true on the computer that hosted
//     link.send({ x, y })                   // host: to every guest (or link.send(data, guestId)); guest: to host
//     link.on('message', (data, from) => …)
//     link.on('join', id => …); link.on('leave', id => …); link.on('close', () => …)
//     link.players                          // guest ids connected (host only)
//     (no screens: await Jaw.link.host({ onCode }) / await Jaw.link.join('FROG'))
//
// Gameplay messages go straight between the players' browsers (WebRTC). The server only helps
// them find each other, so keep messages small and send them often (inputs or positions).
(function () {
  'use strict';
  const API = 'https://jaw-api.mjwest.workers.dev';
  const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];

  // The game's slug: /<slug>/ on jawjaw.app, /play/<slug>/ in the studio.
  const parts = location.pathname.split('/').filter(Boolean);
  let GAME = (parts[0] === 'play' ? parts[1] : parts[0]) || '';
  if (/\.html?$/.test(GAME)) GAME = '';

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  async function call(path, body) {
    if (!GAME) throw new Error('jaw.js: could not tell which game this is (call Jaw.init({ game: "my-game" }))');
    let r;
    try {
      r = await fetch(`${API}${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    } catch { throw new Error('Could not reach the internet.'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
    return data;
  }

  // ---------- screens (a small overlay that fits any game) ----------
  const CSS = `
  .jaw-veil{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(8,4,24,.72);font:16px/1.4 system-ui,sans-serif}
  .jaw-box{background:#1c1340;color:#f4f1ff;border:3px solid #ffcf3f;border-radius:18px;padding:22px 24px;width:min(360px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.5);text-align:center}
  .jaw-box h2{margin:0 0 10px;font-size:24px}.jaw-box p{margin:8px 0}
  .jaw-box input,.jaw-box textarea{width:100%;box-sizing:border-box;background:#120b2e;color:#fff;border:2px solid #4a3a8a;border-radius:12px;padding:10px;font:inherit}
  .jaw-initials{font:900 34px/1 ui-monospace,monospace!important;text-align:center;letter-spacing:12px;text-transform:uppercase}
  .jaw-row{display:flex;gap:10px;justify-content:center;margin-top:14px;flex-wrap:wrap}
  .jaw-btn{border:0;border-radius:12px;padding:10px 16px;font:800 16px system-ui,sans-serif;cursor:pointer;background:#ffcf3f;color:#2a1a00}
  .jaw-btn.ghost{background:#2c2160;color:#f4f1ff}.jaw-btn:disabled{opacity:.5;cursor:default}
  .jaw-board{list-style:none;margin:10px 0 0;padding:0;text-align:left;font:700 18px ui-monospace,monospace}
  .jaw-board li{display:flex;justify-content:space-between;padding:4px 10px;border-radius:8px}
  .jaw-board li:nth-child(odd){background:#251a52}.jaw-board li.me{background:#ffcf3f;color:#2a1a00}
  .jaw-err{color:#ff7a9c;min-height:1.4em;margin:8px 0 0}
  .jaw-rate{display:flex;gap:6px;justify-content:center;margin:6px 0 10px}
  .jaw-rate button{font-size:28px;background:none;border:2px solid transparent;border-radius:10px;cursor:pointer;padding:2px 4px}
  .jaw-rate button.on{border-color:#ffcf3f;background:#2c2160}
  .jaw-code{font:900 48px/1 ui-monospace,monospace;letter-spacing:10px;color:#ffcf3f;margin:10px 0}
  .jaw-fab{position:fixed;right:14px;bottom:14px;z-index:2147482000;width:48px;height:48px;border-radius:50%;border:3px solid #ffcf3f;background:#1c1340;font-size:22px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4)}`;
  function css() {
    if (document.getElementById('jaw-css')) return;
    const s = document.createElement('style'); s.id = 'jaw-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Opens an overlay; keys pressed inside it don't reach the game.
  function screen(html) {
    css();
    const veil = document.createElement('div'); veil.className = 'jaw-veil';
    veil.innerHTML = `<div class="jaw-box">${html}</div>`;
    const stop = (e) => e.stopPropagation();
    ['keydown', 'keyup', 'keypress'].forEach(t => veil.addEventListener(t, stop));
    document.body.appendChild(veil);
    const $ = (sel) => veil.querySelector(sel);
    return { veil, $, close: () => veil.remove() };
  }
  function boardHtml(top, mine) {
    if (!top.length) return '<p>No scores yet. Be the first!</p>';
    let marked = false;
    return `<ol class="jaw-board">${top.map((r, i) => {
      const me = !marked && mine && r.name === mine.name && r.score === mine.score; if (me) marked = true;
      return `<li class="${me ? 'me' : ''}"><span>${i + 1}. ${esc(r.name)}</span><span>${Number(r.score).toLocaleString()}</span></li>`;
    }).join('')}</ol>`;
  }

  // ---------- leaderboard ----------
  // 'Hard Mode' → 'hard-mode';  { mode: 'Hard', map: 3 } → 'map:3|mode:hard'  (keys sorted, so order doesn't matter)
  const part = (v) => String(v ?? '').toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  function boardKey(b) {
    if (b == null || b === '') return '';
    if (typeof b === 'object') return Object.keys(b).sort().filter(k => b[k] != null && b[k] !== '').map(k => `${part(k)}:${part(b[k])}`).join('|').slice(0, 60);
    return part(b).slice(0, 60);
  }
  const q = (board) => (board ? `?board=${encodeURIComponent(board)}` : '');
  const titleFor = (opts) => opts.title ? ` · ${esc(opts.title)}` : (opts.board ? ` · ${esc(boardKey(opts.board).replace(/\|/g, ' · ').replace(/:/g, ' '))}` : '');

  const scores = {
    top: (opts = {}) => call(`/scores/${GAME}${q(boardKey(opts.board))}`).then(r => r.top),
    boards: () => call(`/scores/${GAME}/boards`).then(r => r.boards),
    submit: (name, score, opts = {}) => call(`/scores/${GAME}`, { name, score: Math.round(score), board: boardKey(opts.board) || undefined }),
    showBoard(opts = {}) {
      return new Promise(async (done) => {
        const s = screen(`<h2>🏆 Top 10${titleFor(opts)}</h2><div class="jaw-list"><p>Loading…</p></div><div class="jaw-row"><button class="jaw-btn">OK</button></div>`);
        s.$('.jaw-btn').onclick = () => { s.close(); done(); };
        try { s.$('.jaw-list').innerHTML = boardHtml(await scores.top(opts)); }
        catch (e) { s.$('.jaw-list').innerHTML = `<p class="jaw-err">${esc(e.message)}</p>`; }
      });
    },
    // Ask for initials, save, then show where they landed. Resolves with {rank, top} or null (skipped).
    show(score, opts = {}) {
      score = Math.round(score);
      return new Promise((done) => {
        const s = screen(`<h2>🏆 ${score.toLocaleString()}!</h2><p>Type your initials${titleFor(opts)}</p>
          <input class="jaw-initials" maxlength="3" autocomplete="off" spellcheck="false" value="${esc(store.get('jaw:initials') || '')}">
          <p class="jaw-err"></p>
          <div class="jaw-row"><button class="jaw-btn ghost" data-skip>Skip</button><button class="jaw-btn" data-save>Save</button></div>`);
        const input = s.$('input'), err = s.$('.jaw-err'), save = s.$('[data-save]');
        input.oninput = () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3); };
        input.onkeydown = (e) => { if (e.key === 'Enter') save.click(); };
        s.$('[data-skip]').onclick = () => { s.close(); done(null); };
        save.onclick = async () => {
          if (input.value.length !== 3) { err.textContent = 'Use 3 letters.'; return; }
          save.disabled = true; err.textContent = '';
          try {
            const r = await scores.submit(input.value, score, opts);
            store.set('jaw:initials', input.value);
            s.$('.jaw-box').innerHTML = `<h2>🏆 You're #${r.rank}!</h2>${titleFor(opts) ? `<p>${titleFor(opts).slice(3)}</p>` : ''}${boardHtml(r.top, { name: input.value, score })}
              <div class="jaw-row"><button class="jaw-btn">OK</button></div>`;
            s.$('.jaw-btn').onclick = () => { s.close(); done(r); };
            s.$('.jaw-btn').focus();
          } catch (e) { err.textContent = e.message; save.disabled = false; }
        };
        setTimeout(() => input.focus(), 30);
      });
    },
  };

  // ---------- feedback ----------
  const FACES = ['😡', '🙁', '😐', '🙂', '🤩'];
  const feedback = {
    send: (rating, text) => call(`/feedback/${GAME}`, { rating: rating || null, text: text || '' }),
    open() {
      return new Promise((done) => {
        let rating = 0;
        const s = screen(`<h2>💬 What do you think?</h2>
          <div class="jaw-rate">${FACES.map((f, i) => `<button type="button" data-r="${i + 1}">${f}</button>`).join('')}</div>
          <textarea maxlength="300" rows="3" placeholder="Ideas? Bugs? (no personal info)"></textarea>
          <p class="jaw-err"></p>
          <div class="jaw-row"><button class="jaw-btn ghost" data-cancel>Cancel</button><button class="jaw-btn" data-send>Send</button></div>`);
        s.$('.jaw-rate').onclick = (e) => {
          const b = e.target.closest('button'); if (!b) return;
          rating = +b.dataset.r; s.veil.querySelectorAll('.jaw-rate button').forEach(x => x.classList.toggle('on', x === b));
        };
        s.$('[data-cancel]').onclick = () => { s.close(); done(false); };
        s.$('[data-send]').onclick = async () => {
          const text = s.$('textarea').value.trim();
          if (!rating && !text) { s.$('.jaw-err').textContent = 'Pick a face or type something.'; return; }
          s.$('[data-send]').disabled = true;
          try {
            await feedback.send(rating, text);
            s.$('.jaw-box').innerHTML = `<h2>🙌 Thanks!</h2><p>The game maker will see it.</p><div class="jaw-row"><button class="jaw-btn">OK</button></div>`;
            s.$('.jaw-btn').onclick = () => { s.close(); done(true); };
          } catch (e) { s.$('.jaw-err').textContent = e.message; s.$('[data-send]').disabled = false; }
        };
      });
    },
    button() {
      css();
      if (document.querySelector('.jaw-fab')) return;
      const b = document.createElement('button'); b.className = 'jaw-fab'; b.title = 'Send feedback'; b.textContent = '💬';
      b.onclick = () => feedback.open();
      document.body.appendChild(b);
    },
  };

  // ---------- linking games ----------
  const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (they look like 1 and 0)
  const newCode = () => Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');

  const REASONS = { taken: 'taken', full: 'That room is full.', 'no-room': 'No game with that code.' };

  class Link {
    constructor(isHost) {
      this.isHost = isHost; this.id = isHost ? 'host' : null;
      this.channels = new Map();   // peer id → RTCDataChannel (host: guests; guest: 'host')
      this.pcs = new Map();
      this.handlers = {};
      this.ws = null;
    }
    get players() { return [...this.channels.keys()].filter(id => this.channels.get(id).readyState === 'open'); }
    on(type, fn) { (this.handlers[type] ||= []).push(fn); return this; }
    emit(type, ...args) { for (const fn of this.handlers[type] || []) { try { fn(...args); } catch (e) { console.error(e); } } }
    send(data, to) {
      const msg = JSON.stringify(data);
      const targets = this.isHost ? (to ? [to] : [...this.channels.keys()]) : ['host'];
      for (const id of targets) { const ch = this.channels.get(id); if (ch?.readyState === 'open') ch.send(msg); }
    }
    // Stop letting new players in (closes the server connection; players already in stay connected).
    lock() { try { this.ws?.close(); } catch {} this.ws = null; }
    close() { this.lock(); for (const pc of this.pcs.values()) pc.close(); this.pcs.clear(); this.channels.clear(); }

    signal(to, data) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ to, data })); }
    wire(id, ch) {
      this.channels.set(id, ch);
      ch.onopen = () => { this.emit('_open', id); if (this.isHost) this.emit('join', id); };
      ch.onmessage = (e) => { let d; try { d = JSON.parse(e.data); } catch { return; } this.emit('message', d, id); };
      ch.onclose = () => {
        if (!this.channels.has(id)) return;
        this.channels.delete(id); this.pcs.get(id)?.close(); this.pcs.delete(id);
        if (this.isHost) this.emit('leave', id); else this.emit('close');
      };
    }
    peer(id) {
      const pc = new RTCPeerConnection({ iceServers: ICE });
      pc.onicecandidate = (e) => { if (e.candidate) this.signal(this.isHost ? id : 'host', { ice: e.candidate }); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') this.emit('_failed', id); };
      this.pcs.set(id, pc);
      return pc;
    }
    async onSignal(from, data) {
      if (this.isHost) {
        const pc = this.pcs.get(from); if (!pc) return;
        if (data.sdp) await pc.setRemoteDescription(data.sdp);
        else if (data.ice) await pc.addIceCandidate(data.ice).catch(() => {});
      } else {
        let pc = this.pcs.get('host');
        if (data.sdp) {
          if (!pc) { pc = this.peer('host'); pc.ondatachannel = (e) => this.wire('host', e.channel); }
          await pc.setRemoteDescription(data.sdp);
          await pc.setLocalDescription(await pc.createAnswer());
          this.signal('host', { sdp: pc.localDescription });
        } else if (data.ice && pc) await pc.addIceCandidate(data.ice).catch(() => {});
      }
    }
    // The host starts the connection for each guest who joins the room.
    async invite(id) {
      const pc = this.peer(id);
      this.wire(id, pc.createDataChannel('game', { ordered: true }));
      await pc.setLocalDescription(await pc.createOffer());
      this.signal(id, { sdp: pc.localDescription });
    }
    connect(code, role) {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${API.replace(/^http/, 'ws')}/link/${code}?role=${role}`);
        this.ws = ws; let settled = false;
        const fail = (msg) => { if (!settled) { settled = true; reject(new Error(msg)); } };
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === 'welcome') { this.id = m.id; settled = true; resolve(); }
          else if (m.type === 'error') fail(REASONS[m.reason] || m.reason);
          else if (m.type === 'join' && this.isHost) this.invite(m.id).catch(err => console.error('jaw.js invite', err));
          else if (m.type === 'leave' && this.isHost && this.channels.get(m.id)?.readyState !== 'open') { this.pcs.get(m.id)?.close(); this.pcs.delete(m.id); this.channels.delete(m.id); }
          else if (m.type === 'msg') this.onSignal(m.from, m.data).catch(err => console.error('jaw.js signal', err));
        };
        ws.onerror = () => fail('Could not reach the internet.');
        ws.onclose = (e) => { if (this.ws === ws) this.ws = null; fail(REASONS[e.reason] || 'Connection closed.'); };
      });
    }
  }

  const link = {
    // Host a room. Calls onCode(code) once there's a code to share. Resolves with the Link right away;
    // listen for 'join' to know when players arrive.
    async host({ onCode } = {}) {
      if (!GAME) throw new Error('jaw.js: unknown game');
      for (let tries = 0; tries < 6; tries++) {
        const l = new Link(true), code = newCode();
        try { await l.connect(`${code}`, 'host'); l.code = code; onCode?.(code); return l; }
        catch (e) { if (e.message !== 'taken') throw e; }
      }
      throw new Error('Could not get a room code. Try again.');
    },
    // Join a room by code. Resolves once connected directly to the host.
    async join(code) {
      code = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (code.length !== 4) throw new Error('Codes are 4 letters.');
      const l = new Link(false);
      await l.connect(code, 'guest');
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("Couldn't connect. Try both players on the same Wi-Fi.")), 20000);
        l.on('_open', () => { clearTimeout(t); resolve(); });
        l.on('_failed', () => { clearTimeout(t); reject(new Error("Couldn't connect. Try both players on the same Wi-Fi.")); });
      }).catch(e => { l.close(); throw e; });
      l.lock(); // connected directly; the server isn't needed any more
      return l;
    },
    // Host/Join screen. Resolves with a connected Link (host: when the room is full or they press Start).
    lobby({ players = 2 } = {}) {
      players = Math.max(2, Math.min(4, players));
      return new Promise((done) => {
        const s = screen(`<h2>🔗 Play together</h2><p>One player hosts, the other joins with the code.</p>
          <div class="jaw-row"><button class="jaw-btn" data-host>Host a game</button></div>
          <p>or join:</p><input class="jaw-initials" maxlength="4" placeholder="CODE" autocomplete="off" spellcheck="false">
          <p class="jaw-err"></p><div class="jaw-row"><button class="jaw-btn ghost" data-join>Join</button></div>`);
        const err = (m) => { const e = s.$('.jaw-err'); if (e) e.textContent = m; };
        const input = s.$('input');
        input.oninput = () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); };
        input.onkeydown = (e) => { if (e.key === 'Enter') s.$('[data-join]').click(); };
        s.$('[data-join]').onclick = async () => {
          err(''); s.$('[data-join]').disabled = true; s.$('[data-join]').textContent = 'Connecting…';
          try { const l = await link.join(input.value); s.close(); done(l); }
          catch (e) { err(e.message); s.$('[data-join]').disabled = false; s.$('[data-join]').textContent = 'Join'; }
        };
        s.$('[data-host]').onclick = async () => {
          try {
            const l = await link.host();
            s.$('.jaw-box').innerHTML = `<h2>🔗 Your code</h2><div class="jaw-code">${l.code}</div>
              <p class="jaw-who">Waiting for players… (0/${players - 1})</p>
              <div class="jaw-row"><button class="jaw-btn ghost" data-cancel>Cancel</button><button class="jaw-btn" data-start disabled>Start</button></div>`;
            const start = () => { l.lock(); s.close(); done(l); };
            const update = () => {
              const n = l.players.length;
              s.$('.jaw-who').textContent = n ? `${n} player${n > 1 ? 's' : ''} joined! (${n}/${players - 1})` : `Waiting for players… (0/${players - 1})`;
              s.$('[data-start]').disabled = !n;
              if (n >= players - 1) start();
            };
            l.on('join', update).on('leave', () => s.veil.isConnected && update());
            s.$('[data-start]').onclick = start;
            s.$('[data-cancel]').onclick = () => { l.close(); s.close(); done(null); };
          } catch (e) { err(e.message); }
        };
      });
    },
  };

  window.Jaw = {
    init({ game } = {}) { if (game) GAME = game; return window.Jaw; },
    get game() { return GAME; },
    scores, feedback, link,
    boardKey,
  };
})();
