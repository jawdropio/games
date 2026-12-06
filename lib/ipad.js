// ipad.js: makes a game friendly on iPad / tablets / phones.
// Add it near the TOP of a game's <head> (before the game's own script):
//     <script src="../lib/ipad.js"></script>
//
// What it does by itself:
//   - viewport that fits the screen, no pinch / double-tap zoom, no text-selection or "hold to copy" popups
//   - no pull-to-refresh bounce, no grey tap flash
//   - sound works after the first tap (iPad keeps sound locked until a touch)
//   - "add to Home Screen" opens the game full screen
//
// For games that use the KEYBOARD, add on-screen buttons (they only show on touch screens):
//     IPad.pad({ dpad: 'arrows',                      // or 'wasd'; leave out for no D-pad
//                buttons: [ { label: '⬆️', key: ' ' }, { label: 'B', key: 'x' } ] })
//   Each button sends real keyboard events (keydown while held, keyup when let go), so the game
//   doesn't need to change. Names for key: ' ' (space), 'Enter', 'Escape', 'ArrowUp', 'a', 'p' ...
//   Extra options:  side: 'left' | 'right' (where the D-pad goes, default left)
//                   always: true   (show even without a touch screen, for testing)
//                   size: 64       (button size in px)
//   IPad.pad() returns { show(), hide(), destroy() }.
//   IPad.isTouch is true on touch screens.
(function () {
  'use strict';
  if (window.IPad) return;

  const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && matchMedia('(pointer: coarse)').matches);

  // ---------- 1. page setup ----------
  function head(tag, attrs) {
    const el = document.createElement(tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    (document.head || document.documentElement).appendChild(el);
    return el;
  }
  let vp = document.querySelector('meta[name="viewport"]');
  if (!vp) vp = head('meta', { name: 'viewport' });
  vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
  head('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  head('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  head('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' });

  const css = document.createElement('style');
  css.textContent = `
    html { touch-action: manipulation; overscroll-behavior: none; -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; }
    body { overscroll-behavior: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
    canvas { touch-action: none; -webkit-touch-callout: none; }
    input, textarea, select { -webkit-user-select: text; user-select: text; }
    img { -webkit-user-drag: none; }
  `;
  (document.head || document.documentElement).appendChild(css);

  // pinch-zoom (Safari ignores user-scalable=no)
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));

  // ---------- 2. sound: unlock after the first touch ----------
  const Orig = window.AudioContext || window.webkitAudioContext;
  const ctxs = [];
  if (Orig) {
    const Wrapped = function (...args) { const c = new Orig(...args); ctxs.push(c); return c; };
    Wrapped.prototype = Orig.prototype;
    window.AudioContext = Wrapped; window.webkitAudioContext = Wrapped;
    const unlock = () => { for (const c of ctxs) { if (c.state !== 'running') { try { c.resume().catch(() => {}); } catch (e) {} } } };
    ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click', 'keydown'].forEach(ev => addEventListener(ev, unlock, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); });
  }

  // ---------- 3. on-screen keyboard buttons ----------
  const KEYS = {
    ' ': ['Space', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9], Shift: ['ShiftLeft', 16], Control: ['ControlLeft', 17],
    ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40],
  };
  function keyInfo(key) {
    if (KEYS[key]) return { key, code: KEYS[key][0], keyCode: KEYS[key][1] };
    if (/^[a-zA-Z]$/.test(key)) return { key, code: 'Key' + key.toUpperCase(), keyCode: key.toUpperCase().charCodeAt(0) };
    if (/^[0-9]$/.test(key)) return { key, code: 'Digit' + key, keyCode: key.charCodeAt(0) };
    return { key, code: key, keyCode: 0 };
  }
  function fire(type, key) {
    const k = keyInfo(key);
    const ev = new KeyboardEvent(type, { key: k.key, code: k.code, bubbles: true, cancelable: true });
    try { Object.defineProperty(ev, 'keyCode', { get: () => k.keyCode }); Object.defineProperty(ev, 'which', { get: () => k.keyCode }); } catch (e) {}
    (document.body || document).dispatchEvent(ev);
  }

  function pad(opts) {
    opts = opts || {};
    const size = opts.size || 64, gap = 8;
    const root = document.createElement('div');
    root.setAttribute('data-ipad-pad', '');
    root.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:5000;pointer-events:none;display:' + (isTouch || opts.always ? 'flex' : 'none') + ';justify-content:space-between;align-items:flex-end;padding:12px calc(14px + env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) calc(14px + env(safe-area-inset-left));';
    const held = new Map(); // pointerId -> { el, key }

    function makeBtn(label, key, extra) {
      const b = document.createElement('div');
      b.textContent = label;
      b.style.cssText = 'pointer-events:auto;touch-action:none;width:' + size + 'px;height:' + size + 'px;border-radius:' + (extra && extra.square ? '16px' : '50%') + ';background:rgba(20,10,50,.45);border:3px solid rgba(255,255,255,.55);color:#fff;font:800 ' + Math.round(size * 0.34) + 'px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;backdrop-filter:blur(2px);';
      const down = e => {
        e.preventDefault(); e.stopPropagation();
        try { b.setPointerCapture(e.pointerId); } catch (x) {}
        if (!held.has(e.pointerId)) { held.set(e.pointerId, { el: b, key }); b.style.background = 'rgba(255,210,63,.65)'; fire('keydown', key); }
      };
      const up = e => {
        const h = held.get(e.pointerId); if (!h) return;
        held.delete(e.pointerId); b.style.background = 'rgba(20,10,50,.45)'; fire('keyup', key);
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', e => e.preventDefault());
      return b;
    }

    const left = document.createElement('div'), right = document.createElement('div');
    for (const side of [left, right]) side.style.cssText = 'display:flex;gap:' + gap + 'px;align-items:flex-end;pointer-events:none;';
    if (opts.dpad) {
      const keys = opts.dpad === 'wasd' ? { up: 'w', left: 'a', down: 's', right: 'd' } : { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' };
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid;grid-template-columns:repeat(3,' + size + 'px);grid-template-rows:repeat(3,' + size + 'px);gap:' + gap + 'px;pointer-events:none;';
      const cells = [[null, '▲', keys.up], ['◀', null, null], [null, null, null]];
      const at = (r, c, label, key) => { const b = makeBtn(label, key); b.style.gridRow = r; b.style.gridColumn = c; grid.appendChild(b); };
      at(1, 2, '▲', keys.up); at(2, 1, '◀', keys.left); at(2, 3, '▶', keys.right); at(3, 2, '▼', keys.down);
      (opts.side === 'right' ? right : left).appendChild(grid);
    }
    const btns = opts.buttons || [];
    if (btns.length) {
      const col = document.createElement('div');
      col.style.cssText = 'display:flex;flex-wrap:wrap-reverse;gap:' + gap + 'px;justify-content:flex-end;max-width:' + (size * 2 + gap + 4) + 'px;pointer-events:none;';
      for (const bt of btns) col.appendChild(makeBtn(bt.label, bt.key, bt));
      (opts.dpad && opts.side === 'right' ? left : right).appendChild(col);
    }
    root.appendChild(left); root.appendChild(right);
    const add = () => (document.body || document.documentElement).appendChild(root);
    if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);

    // let go of everything if the page is hidden
    document.addEventListener('visibilitychange', () => { if (document.hidden) for (const [id, h] of held) { held.delete(id); fire('keyup', h.key); } });
    return {
      show() { root.style.display = 'flex'; },
      hide() { root.style.display = 'none'; for (const [id, h] of held) { held.delete(id); fire('keyup', h.key); } },
      destroy() { this.hide(); root.remove(); },
    };
  }

  window.IPad = { isTouch, pad };
})();
