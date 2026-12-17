(() => {
  const get = id => document.getElementById('survival-' + id);
  const setup = get('setup');
  const game = get('game');
  const status = get('status');
  const board = get('canvas');
  const ctx = board.getContext('2d');
  const pause = get('pause');
  const retry = get('retry');
  const actions = [...game.querySelectorAll('[data-survival-action]')];
  const meters = Object.fromEntries(['health', 'hunger', 'thirst', 'warmth'].map(key => [key, get(key)]));
  const levels = {
    easy: { name: 'Easy', help: 'Berries, logs, and clean water are close to camp.', spread: 1, firstRain: 95, rain: 29, drain: .64, regrow: 27 },
    medium: { name: 'Medium', help: 'Supplies are spread out, and rain comes sooner.', spread: 1.65, firstRain: 65, rain: 39, drain: .9, regrow: 39 },
    hard: { name: 'Hard', help: 'Supplies are scarce. Rain comes early and drains warmth faster.', spread: 2.25, firstRain: 38, rain: 52, drain: 1.22, regrow: 55 }
  };
  const supplies = {
    food: { name: 'Berries', icon: '🫐' },
    water: { name: 'Spring water', icon: '💧' },
    wood: { name: 'Logs', icon: '🪵' },
    leather: { name: 'Leather bundle', icon: '🧶' }
  };
  const campX = 420, campY = 285, worldWidth = 840, worldHeight = 570;
  const step = 1 / 60;
  const colors = ['#ffda81', '#74d9ec', '#ff99ba', '#a7ec91'];
  const movement = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0]
  };
  const recipes = { fire: ['wood', 2], shelter: ['wood', 4], coat: ['leather', 2] };
  const keys = new Set();
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let round = null;
  let link = null;
  let destination = null;
  let queuedAction = '';
  let frameId = 0, last = 0, accumulated = 0, networkTime = 0;
  let waitForHost = 0;
  let pointer = null;

  // Terrain details are the same on every player's screen.
  let seed = 387;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const grass = Array.from({ length: 540 }, () => [random() * worldWidth, random() * worldHeight, random()]);
  const trees = Array.from({ length: 100 }, () => ({
    x: random() * worldWidth, y: random() * worldHeight, size: 10 + random() * 15
  })).filter(tree => distance(tree, { x: campX, y: campY }) > 105);

  function selectedLevel() {
    return setup.querySelector('input:checked').value;
  }

  function showSetup(message = '') {
    setup.hidden = false;
    game.hidden = true;
    get('level-help').textContent = levels[selectedLevel()].help;
    status.textContent = message;
  }

  function newRound(level, players) {
    const locations = [
      ['wood', -48, -26], ['food', 45, 38], ['water', 51, -48], ['leather', -68, 47],
      ['wood', -56, 56], ['wood', 82, 12], ['wood', 107, -58], ['wood', -105, -42],
      ['leather', 92, 75], ['food', -55, -91], ['food', 113, 39], ['water', -128, 0],
      ['wood', 0, 106], ['food', 2, -106], ['wood', -140, 83], ['food', -147, 53],
      ['water', 140, 87], ['leather', 140, -94]
    ];
    return {
      level, time: 0, rain: false, wood: 0, leather: 0, paused: false, ended: false,
      players: players.map((id, slot) => ({
        id, slot, x: campX + slot * 14 - 20, y: campY + 12, health: 100,
        hunger: 100, thirst: 100, warmth: 100, coat: false, notice: '', noticeTime: 0
      })),
      structures: [],
      nodes: locations.map(([kind, x, y]) => ({
        kind, x: campX + x * levels[level].spread, y: campY + y * levels[level].spread, ready: 0
      }))
    };
  }

  const remote = new Map();
  const localId = () => link?.id ?? 'solo';
  const localPlayer = () => round?.players.find(player => player.id === localId());

  function notice(player, message) {
    player.notice = message;
    player.noticeTime = round.time + 3;
  }

  function nearbyNode(player) {
    let nearest, range = 37;
    for (const node of round.nodes) {
      const gap = distance(player, node);
      if (node.ready <= round.time && gap < range) {
        nearest = node;
        range = gap;
      }
    }
    return nearest;
  }

  function use(player, action) {
    if (action === 'gather') {
      const node = nearbyNode(player);
      if (!node) return notice(player, 'Move closer to a supply to gather it.');
      if (node.kind === 'food') {
        if (player.hunger > 94) return notice(player, 'Save these berries for when you’re hungry.');
        player.hunger = Math.min(100, player.hunger + 48);
        notice(player, 'You ate some berries.');
      } else if (node.kind === 'water') {
        if (player.thirst > 94) return notice(player, 'Your thirst meter is full.');
        player.thirst = 100;
        notice(player, 'You drank clean spring water.');
        return;
      } else {
        round[node.kind] += node.kind === 'wood' ? 2 : 1;
        notice(player, node.kind === 'wood' ? 'Added 2 wood to camp supplies.' : 'Added 1 leather to camp supplies.');
      }
      node.ready = round.time + levels[round.level].regrow;
      return;
    }
    const recipe = Object.hasOwn(recipes, action) ? recipes[action] : null;
    if (!recipe) return;
    const [material, cost] = recipe;
    if (action === 'coat' && player.coat) return notice(player, 'You’re already wearing a warm coat.');
    if (round[material] < cost) return notice(player, `You need ${cost} ${material}.`);
    if (action !== 'coat' && round.structures.some(site => site.kind === action && distance(site, player) < 76)) {
      return notice(player, `There’s already a ${action === 'fire' ? 'campfire' : 'shelter'} nearby.`);
    }
    round[material] -= cost;
    if (action === 'coat') {
      player.coat = true;
      notice(player, 'Warm coat equipped.');
    } else {
      round.structures.push({ kind: action, x: player.x, y: player.y });
      notice(player, action === 'fire' ? 'Campfire lit. Stay close to warm up.' : 'Shelter built. Stay close to keep the rain off.');
    }
  }

  function inputFor(player) {
    let x = 0, y = 0;
    for (const key of keys) {
      x += movement[key][0];
      y += movement[key][1];
    }
    if (!x && !y && destination && player) {
      const dx = destination.x - player.x, dy = destination.y - player.y;
      const gap = Math.hypot(dx, dy);
      if (gap > 5) {
        x = dx / gap;
        y = dy / gap;
      }
    }
    const norm = Math.max(1, Math.hypot(x, y));
    return { x: x / norm, y: y / norm };
  }

  function simulate() {
    if (!round || round.paused || round.ended || document.hidden) return;
    const level = levels[round.level];
    round.time += step;
    round.rain = round.time >= level.firstRain && (round.time - level.firstRain) % 95 < level.rain;
    for (const player of round.players) {
      if (player.health <= 0) continue;
      const local = player.id === localId();
      const received = remote.get(player.id);
      const input = local ? inputFor(player) : received && received.expires > round.time ? received : { x: 0, y: 0 };
      player.x = clamp(player.x + input.x * 116 * step, 15, worldWidth - 15);
      player.y = clamp(player.y + input.y * 116 * step, 15, worldHeight - 15);
      const action = local ? queuedAction : received?.action;
      if (action) {
        use(player, action);
        if (local) queuedAction = '';
        else received.action = '';
      }
      const fire = round.structures.some(site => site.kind === 'fire' && distance(site, player) < 64);
      const shelter = round.structures.some(site => site.kind === 'shelter' && distance(site, player) < 52);
      player.hunger = clamp(player.hunger - level.drain * .58 * step, 0, 100);
      player.thirst = clamp(player.thirst - level.drain * .85 * step, 0, 100);
      const warmth = fire ? 7 : round.rain && !shelter ? -(player.coat ? .52 : 2.8) * level.drain : 2.1;
      player.warmth = clamp(player.warmth + warmth * step, 0, 100);
      const trouble = [player.hunger, player.thirst, player.warmth].filter(value => value <= 0).length;
      player.health = clamp(player.health + (trouble ? -4.8 * trouble : fire && player.hunger > 40 && player.thirst > 40 ? 2.2 : 0) * step, 0, 100);
    }
    round.ended = round.players.every(player => player.health === 0);
  }

  function mapView() {
    const scale = Math.min(board.clientWidth / worldWidth, board.clientHeight / worldHeight) || 1;
    return { scale, left: (board.clientWidth - worldWidth * scale) / 2, top: (board.clientHeight - worldHeight * scale) / 2 };
  }

  function circle(x, y, radius, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function icon(text, x, y, size = 23) {
    ctx.font = `bold ${size}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff6df';
    ctx.fillText(text, x, y);
  }

  function draw() {
    if (!round || !ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(board.clientWidth * dpr), height = Math.round(board.clientHeight * dpr);
    if (board.width !== width || board.height !== height) {
      board.width = width;
      board.height = height;
    }
    const { scale, left, top } = mapView();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, board.clientWidth, board.clientHeight);
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, worldWidth, worldHeight);
    ctx.clip();
    ctx.fillStyle = round.rain ? '#335948' : '#4b754b';
    ctx.fillRect(0, 0, worldWidth, worldHeight);
    for (const [x, y, tiny] of grass) {
      ctx.fillStyle = tiny > .5 ? '#dcdf9b24' : '#132e292b';
      ctx.fillRect(x, y, 3 + tiny * 5, 2);
    }
    circle(campX, campY, 65, '#9c876075');
    icon('CAMP', campX, campY - 16, 15);
    for (const tree of trees) {
      circle(tree.x + 4, tree.y + 5, tree.size, '#17352d55');
      circle(tree.x, tree.y, tree.size, '#28503b');
      circle(tree.x - 4, tree.y - 5, tree.size * .72, '#3b6746');
    }
    const player = localPlayer();
    const nearest = player && nearbyNode(player);
    for (const node of round.nodes) {
      const ready = node.ready <= round.time;
      circle(node.x, node.y, node === nearest ? 19 : 16, node === nearest ? '#ffe095' : '#172c26bb');
      ctx.globalAlpha = ready ? 1 : .3;
      icon(supplies[node.kind].icon, node.x, node.y);
      ctx.globalAlpha = 1;
    }
    for (const site of round.structures) {
      const fire = site.kind === 'fire';
      circle(site.x, site.y, fire ? 64 : 52, fire ? '#ffaa442e' : '#e8e1b126');
      circle(site.x, site.y, 19, '#23372be8');
      icon(fire ? '🔥' : '⛺', site.x, site.y, 27);
    }
    if (round.rain) {
      ctx.strokeStyle = '#b6e2f377';
      ctx.beginPath();
      for (let i = 0; i < 82; i++) {
        const y = (i * 137 + round.time * 405) % worldHeight;
        const x = (i * 237 + y * .18) % worldWidth;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 4, y - 13);
      }
      ctx.stroke();
    }
    for (const teammate of round.players) {
      const { x, y, slot, health, coat } = teammate;
      if (health <= 0) continue;
      circle(x + 3, y + 4, 13, '#182e26aa');
      circle(x, y, 13, teammate === player ? '#fff5c5' : '#20382d');
      circle(x, y, 10, colors[slot]);
      icon(teammate === player ? 'You' : `P${slot + 1}`, x, y - 23, 15);
      if (coat) icon('🧥', x, y, 14);
    }
    ctx.restore();
  }

  function showText(element, message) {
    if (element.textContent !== message) element.textContent = message;
  }

  function refresh() {
    if (!round) return;
    const player = localPlayer();
    const elapsed = Math.floor(round.time);
    const level = levels[round.level];
    const cycle = (round.time - level.firstRain) % 95;
    const nextRain = Math.ceil(cycle < 0 ? -cycle : 95 - cycle);
    const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
    showText(get('weather'), `${level.name} · ${clock} · ${round.rain ? '🌧 Rain' : `Rain in ${nextRain}s`}${link ? ` · ${round.players.length}/4 players` : ''}`);
    showText(get('stock'), `Camp supplies · 🪵 ${round.wood} wood · 🧶 ${round.leather} leather${player?.coat ? ' · 🧥 Coat on' : ''}`);
    if (player) for (const [key, meter] of Object.entries(meters)) meter.value = Math.ceil(player[key]);
    showText(pause, round.paused ? 'Resume' : 'Pause');
    pause.disabled = round.ended || (link && !link.isHost);
    retry.hidden = Boolean(link) || !round.ended;
    for (const button of actions) button.disabled = !player?.health || round.paused || round.ended;
    const node = player?.health && nearbyNode(player);
    showText(actions[0], node ? `Gather ${supplies[node.kind].name.toLowerCase()} (E)` : 'Gather (E)');
    showText(status, round.ended ? `Camp lasted ${clock}.` : round.paused ? 'Camp paused.' :
      player?.health === 0 ? 'You’re out this round. Watch your friends keep going.' :
      player?.noticeTime > round.time ? player.notice : link && !link.isHost ? 'The host controls pause.' : '');
  }

  function tick(now) {
    const elapsed = Math.min((now - last) / 1000, .1);
    last = now;
    if (!link || link.isHost) {
      accumulated += elapsed;
      while (accumulated >= step) {
        simulate();
        accumulated -= step;
      }
    }
    if (link) {
      networkTime += elapsed;
      if (networkTime >= .05) {
        networkTime %= .05;
        if (link.isHost) link.send({ survival: 'state', round });
        else {
          link.send({ survival: 'input', ...inputFor(localPlayer()), action: queuedAction });
          queuedAction = '';
        }
      }
    }
    draw();
    refresh();
    frameId = requestAnimationFrame(tick);
  }

  function resetInput() {
    keys.clear();
    destination = null;
    queuedAction = '';
    pointer = null;
  }

  function resetRound() {
    cancelAnimationFrame(frameId);
    clearTimeout(waitForHost);
    const previousLink = link;
    link = null;
    previousLink?.close();
    round = null;
    remote.clear();
    resetInput();
  }

  function showRound() {
    setup.hidden = true;
    game.hidden = false;
    last = performance.now();
    accumulated = networkTime = 0;
    frameId = requestAnimationFrame(tick);
  }

  get('toggle').addEventListener('click', () => {
    if (online || onlineButton.disabled) {
      showOnlineStatus('Leave the online hunt to start Survival Mode.');
      return;
    }
    showSetup();
    openExtra(survivalMenu);
  });
  setup.addEventListener('change', () => showSetup());
  get('solo').addEventListener('click', () => {
    round = newRound(selectedLevel(), ['solo']);
    showRound();
  });
  get('online').addEventListener('click', async () => {
    const level = selectedLevel();
    survivalLobbyPending = true;
    survivalMenu.close();
    try {
      link = await Jaw.init({ game: 'hunting' }).link.lobby({ players: 4 });
    } catch {
      status.textContent = 'Couldn’t open the online lobby. Try again.';
    } finally {
      survivalLobbyPending = false;
    }
    openExtra(survivalMenu);
    if (!link) return;
    const connected = link;
    if (connected.isHost) round = newRound(level, [connected.id, ...connected.players]);
    else {
      showSetup('Waiting for the Survival Mode host…');
      get('solo').disabled = get('online').disabled = true;
      waitForHost = setTimeout(() => {
        resetRound();
        showSetup('Use a room code from Survival Mode, or ask the host to press Start.');
        get('solo').disabled = get('online').disabled = false;
      }, 20000);
    }
    connected.on('message', (message, from) => {
      if (link !== connected || !message) return;
      if (!connected.isHost && message.survival === 'state' &&
          Array.isArray(message.round?.players) && message.round.players.some(player => player.id === connected.id)) {
        round = message.round;
        clearTimeout(waitForHost);
        if (game.hidden) showRound();
      } else if (connected.isHost && message.survival === 'input' && connected.players.includes(from)) {
        const x = clamp(Number(message.x) || 0, -1, 1), y = clamp(Number(message.y) || 0, -1, 1);
        const magnitude = Math.max(1, Math.hypot(x, y));
        const action = typeof message.action === 'string' ? message.action : '';
        remote.set(from, { x: x / magnitude, y: y / magnitude, action: action || remote.get(from)?.action || '', expires: round.time + .7 });
      }
    });
    connected.on('leave', id => {
      if (link !== connected) return;
      const departed = round.players.find(player => player.id === id);
      round.players = round.players.filter(player => player.id !== id);
      remote.delete(id);
      const host = localPlayer();
      if (host && departed) notice(host, `Player ${departed.slot + 1} left camp.`);
    });
    connected.on('close', () => {
      if (link !== connected) return;
      resetRound();
      get('solo').disabled = get('online').disabled = false;
      showSetup('The host left camp.');
    });
    if (connected.isHost) showRound();
  });

  survivalMenu.addEventListener('close', () => {
    if (!survivalLobbyPending && !survivalMenu.open) {
      resetRound();
      get('solo').disabled = get('online').disabled = false;
    }
  });

  function togglePause() {
    if (!round || pause.disabled) return;
    resetInput();
    remote.clear();
    round.paused = !round.paused;
    refresh();
  }

  survivalMenu.addEventListener('cancel', event => {
    if (game.hidden) return;
    event.preventDefault();
    togglePause();
  });

  pause.addEventListener('click', togglePause);
  retry.addEventListener('click', () => {
    round = newRound(round.level, ['solo']);
    resetInput();
    refresh();
  });
  for (const button of actions) button.addEventListener('click', () => { queuedAction = button.dataset.survivalAction; });

  window.addEventListener('keydown', event => {
    if (!survivalMenu.open || game.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyP' && !event.repeat) togglePause();
    if (round.paused || round.ended || !localPlayer()?.health) return;
    if (Object.hasOwn(movement, event.code)) {
      event.preventDefault();
      destination = null;
      keys.add(event.code);
    }
    if (event.code === 'KeyE' && !event.repeat) queuedAction = 'gather';
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', resetInput);
  document.addEventListener('visibilitychange', () => {
    resetInput();
    last = performance.now();
    accumulated = 0;
  });

  function aimFor(event) {
    const bounds = board.getBoundingClientRect();
    const { scale, left, top } = mapView();
    destination = {
      x: clamp((event.clientX - bounds.left - left) / scale, 15, worldWidth - 15),
      y: clamp((event.clientY - bounds.top - top) / scale, 15, worldHeight - 15)
    };
  }

  board.addEventListener('pointerdown', event => {
    if (event.button !== 0 || round.paused || round.ended || !localPlayer()?.health) return;
    pointer = event.pointerId;
    board.setPointerCapture(pointer);
    aimFor(event);
  });
  board.addEventListener('pointermove', event => {
    if (pointer === event.pointerId) aimFor(event);
  });
  board.addEventListener('lostpointercapture', event => {
    if (pointer === event.pointerId) pointer = null;
  });
})();
