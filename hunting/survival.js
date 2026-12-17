(() => {
  const get = id => document.getElementById('survival-' + id);
  const survivalMenu = get('menu');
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
    easy: {
      name: 'Easy', help: 'Lots of wood and stone at camp, plus more buffalo and fuller chests.',
      spread: 1, firstRain: 95, rain: 29, drain: .64, regrow: 27, woodYield: 2,
      nodes: { wood: 10, stone: 8, food: 5, water: 3, leather: 3 }, buffalo: 6, chests: 5
    },
    medium: {
      name: 'Medium', help: 'Less wood, fewer buffalo, and smaller hauls from chests.',
      spread: 1.65, firstRain: 65, rain: 39, drain: .9, regrow: 39, woodYield: 2,
      nodes: { wood: 5, stone: 4, food: 3, water: 2, leather: 1 }, buffalo: 3, chests: 4
    },
    hard: {
      name: 'Hard', help: 'Only two log piles in the forest. Buffalo and hidden chests can keep your camp going.',
      spread: 2.25, firstRain: 38, rain: 52, drain: 1.22, regrow: 75, woodYield: 1,
      nodes: { wood: 2, stone: 3, food: 2, water: 2, leather: 0 }, buffalo: 2, chests: 3
    }
  };
  const supplies = {
    food: { name: 'Berries', icon: '🫐' },
    water: { name: 'Spring water', icon: '💧' },
    wood: { name: 'Logs', icon: '🪵' },
    stone: { name: 'Stone', icon: '🪨' },
    leather: { name: 'Leather bundle', icon: '🧶' }
  };
  const campX = 420, campY = 285, worldWidth = 840, worldHeight = 570;
  const step = 1 / 60;
  const buffaloFallTime = .9;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const colors = ['#ffda81', '#74d9ec', '#ff99ba', '#a7ec91'];
  const movement = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0]
  };
  const recipes = { fire: { wood: 2 }, shelter: { wood: 4 }, coat: { leather: 2 }, bench: { wood: 2, stone: 2 } };
  const buildings = {
    fire: { name: 'campfire', icon: '🔥', radius: 64, glow: '#ffaa442e', message: 'Campfire lit. Stay close to warm up.' },
    shelter: { name: 'shelter', icon: '⛺', radius: 52, glow: '#e8e1b126', message: 'Shelter built. Stay close to keep the rain off.' },
    bench: { name: 'workbench', icon: '🛠️', radius: 39, glow: '#d8ba8d46', message: 'Workbench built. Carry a buffalo here to make food and leather.' }
  };
  const buffaloSpawns = [[120, -66], [-119, 60], [-90, -105], [20, 144], [176, 76], [-177, -44]];
  const chestSpots = [[-290, -133], [288, 117], [145, -193], [-70, 201], [349, -117]];
  const chestLoot = {
    easy: [{ wood: 4, stone: 2, meals: 2 }, { wood: 3, meals: 3, leather: 2 }],
    medium: [{ wood: 2, stone: 1, meals: 1 }, { wood: 1, meals: 2, leather: 1 }],
    hard: [{ wood: 1, stone: 1 }, { meals: 1 }, { wood: 1, meals: 1 }]
  };
  const keys = new Set();
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const fallSettled = animal => round.time >= animal.downAt + buffaloFallTime;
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
    const difficulty = levels[level];
    const locations = {
      wood: [[-48, -26], [53, 15], [-56, 56], [82, 12], [107, -58], [-105, -42], [0, 106], [-140, 83], [79, 70], [-17, -76]],
      stone: [[13, -41], [-8, 52], [-71, -4], [75, -30], [106, 90], [38, 99], [107, -103], [-87, 100]],
      food: [[45, 38], [-55, -91], [113, 39], [2, -106], [-147, 53]],
      water: [[51, -48], [-128, 0], [140, 87]],
      leather: [[-68, 47], [92, 75], [140, -94]]
    };
    return {
      level, time: 0, rain: false, wood: 0, stone: 0, leather: 0, meals: 0, paused: false, ended: false,
      players: players.map((id, slot) => ({
        id, slot, x: campX + slot * 14 - 20, y: campY + 12, health: 100,
        hunger: 100, thirst: 100, warmth: 100, coat: false, carry: null, huntAt: 0, notice: '', noticeTime: 0
      })),
      structures: [],
      nodes: Object.entries(locations).flatMap(([kind, spots]) =>
        spots.slice(0, difficulty.nodes[kind]).map(([x, y]) => ({
          kind, x: campX + x * difficulty.spread, y: campY + y * difficulty.spread, ready: 0
        }))),
      buffalo: buffaloSpawns.slice(0, difficulty.buffalo).map(([x, y], id) => {
        const spread = 1 + (difficulty.spread - 1) * .48;
        const homeX = campX + x * spread, homeY = campY + y * spread;
        return { id, x: homeX, y: homeY, homeX, homeY, health: 2, carrier: null, returns: 0, downAt: 0 };
      }),
      chests: chestSpots.slice(0, difficulty.chests).map(([x, y], id) => ({
        id, x: campX + x, y: campY + y, found: false, open: false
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

  function closest(player, items, range, available) {
    let target;
    for (const item of items) {
      const gap = distance(player, item);
      if (gap < range && available(item)) {
        target = item;
        range = gap;
      }
    }
    return target;
  }

  function interaction(player) {
    if (player.carry !== null) {
      const bench = closest(player, round.structures, buildings.bench.radius, site => site.kind === 'bench');
      if (bench) return { type: 'prepare', item: bench, label: 'Prepare buffalo' };
    }
    const node = closest(player, round.nodes, 37, item => item.ready <= round.time);
    const chest = closest(player, round.chests, 37, item => item.found && !item.open);
    const buffalo = player.carry === null && closest(player, round.buffalo, 37,
      animal => animal.health === 0 && animal.carrier === null && animal.returns === 0 && fallSettled(animal));
    const targets = [
      node && { type: 'supply', item: node, label: `Gather ${supplies[node.kind].name.toLowerCase()}` },
      chest && { type: 'chest', item: chest, label: 'Open chest' },
      buffalo && { type: 'carry', item: buffalo, label: 'Carry buffalo' }
    ];
    return targets.filter(Boolean).sort((a, b) => distance(player, a.item) - distance(player, b.item))[0];
  }

  function gather(player) {
    const target = interaction(player);
    if (!target) return notice(player, player.carry === null ? 'Move closer to a supply or chest.' : 'Bring the buffalo to a workbench.');
    const { type, item } = target;
    if (type === 'carry') {
      player.carry = item.id;
      item.carrier = player.id;
      return notice(player, 'Carrying a buffalo. Bring it to a workbench.');
    }
    if (type === 'prepare') {
      const animal = round.buffalo[player.carry];
      animal.carrier = null;
      animal.returns = round.time + 70;
      player.carry = null;
      round.meals += 3;
      round.leather += 2;
      return notice(player, 'Buffalo prepared. Camp gained 3 meals and 2 leather.');
    }
    if (type === 'chest') {
      item.open = true;
      const loot = chestLoot[round.level];
      const haul = Object.entries(loot[item.id % loot.length]);
      for (const [material, count] of haul) round[material] += count;
      return notice(player, `Chest found! ${haul.map(([material, count]) => `${count} ${material === 'meals' && count === 1 ? 'meal' : material}`).join(', ')}.`);
    }
    if (item.kind === 'food') {
      if (player.hunger > 94) return notice(player, 'Save these berries for when you’re hungry.');
      player.hunger = Math.min(100, player.hunger + 48);
      notice(player, 'You ate some berries.');
    } else if (item.kind === 'water') {
      if (player.thirst > 94) return notice(player, 'Your thirst meter is full.');
      player.thirst = 100;
      return notice(player, 'You drank clean spring water.');
    } else {
      const count = item.kind === 'wood' ? levels[round.level].woodYield : 1;
      round[item.kind] += count;
      notice(player, `Added ${count} ${item.kind} to camp supplies.`);
    }
    item.ready = round.time + levels[round.level].regrow;
  }

  function use(player, action) {
    if (action === 'gather') return gather(player);
    if (action === 'hunt') {
      if (player.carry !== null) return notice(player, 'Take the buffalo you’re carrying to a workbench first.');
      if (round.time < player.huntAt) return;
      const animal = closest(player, round.buffalo, 72, buffalo => buffalo.health > 0);
      if (!animal) return notice(player, 'Move closer to a buffalo.');
      player.huntAt = round.time + .5;
      animal.health--;
      if (!animal.health) animal.downAt = round.time;
      return notice(player, animal.health ? 'One hit! Hunt again.' : 'Buffalo down. Move closer and press E to carry it.');
    }
    if (action === 'eat') {
      if (!round.meals) return notice(player, 'Make meals at a workbench or find them in chests.');
      if (player.hunger > 94) return notice(player, 'Save the meal for when you’re hungry.');
      round.meals--;
      player.hunger = Math.min(100, player.hunger + 62);
      return notice(player, 'You ate a camp meal.');
    }
    const recipe = Object.hasOwn(recipes, action) ? recipes[action] : null;
    if (!recipe) return;
    if (action === 'coat' && player.coat) return notice(player, 'You’re already wearing a warm coat.');
    const materials = Object.entries(recipe);
    if (materials.some(([material, amount]) => round[material] < amount)) {
      return notice(player, `You need ${materials.map(([material, amount]) => `${amount} ${material}`).join(' and ')}.`);
    }
    if (action !== 'coat' && round.structures.some(site => site.kind === action && distance(site, player) < 76)) {
      return notice(player, `There’s already a ${buildings[action].name} nearby.`);
    }
    for (const [material, amount] of materials) round[material] -= amount;
    if (action === 'coat') {
      player.coat = true;
      notice(player, 'Warm coat equipped.');
    } else {
      round.structures.push({ kind: action, x: player.x, y: player.y });
      notice(player, buildings[action].message);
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

  function dropBuffalo(player) {
    if (player.carry === null) return;
    const animal = round.buffalo[player.carry];
    animal.carrier = null;
    animal.x = player.x;
    animal.y = player.y;
    player.carry = null;
  }

  function advanceBuffalo() {
    for (const animal of round.buffalo) {
      if (animal.returns && animal.returns <= round.time) {
        animal.returns = 0;
        animal.health = 2;
        animal.x = animal.homeX;
        animal.y = animal.homeY;
      }
      if (animal.health === 0) continue;
      const phase = round.time * .44 + animal.id * 1.93;
      const x = animal.homeX + Math.cos(phase) * 35;
      const y = animal.homeY + Math.sin(phase * .83) * 28;
      const gap = Math.hypot(x - animal.x, y - animal.y);
      if (gap > 0) {
        const move = Math.min(1, step * 30 / gap);
        animal.x += (x - animal.x) * move;
        animal.y += (y - animal.y) * move;
      }
    }
  }

  function simulate() {
    if (!round || round.paused || round.ended || document.hidden) return;
    const level = levels[round.level];
    round.time += step;
    round.rain = round.time >= level.firstRain && (round.time - level.firstRain) % 95 < level.rain;
    advanceBuffalo();
    for (const player of round.players) {
      if (player.health <= 0) continue;
      const local = player.id === localId();
      const received = remote.get(player.id);
      const input = local ? inputFor(player) : received && received.expires > round.time ? received : { x: 0, y: 0 };
      const speed = player.carry === null ? 116 : 82;
      player.x = clamp(player.x + input.x * speed * step, 15, worldWidth - 15);
      player.y = clamp(player.y + input.y * speed * step, 15, worldHeight - 15);
      for (const chest of round.chests) {
        if (!chest.found && distance(chest, player) < 86) chest.found = true;
      }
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
      if (player.health === 0) dropBuffalo(player);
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

  function drawBuffalo(animal, highlighted) {
    const { x, y, health } = animal;
    circle(x, y, 19, highlighted ? '#ffe095' : '#23372be8');
    if (health) {
      icon('🦬', x, y, 28);
      return;
    }
    const progress = reducedMotion.matches ? 1 : clamp((round.time - animal.downAt) / buffaloFallTime, 0, 1);
    const lean = clamp((progress - .12) / .58, 0, 1);
    const settle = clamp((progress - .70) / .30, 0, 1);
    const turn = lean * lean * (3 - 2 * lean) * 1.46 - .14 * settle;
    const stumble = progress < .42 ? Math.sin(progress / .42 * Math.PI) : 0;
    ctx.save();
    ctx.translate(x + stumble * 3, y + stumble * 4 + lean * 3);
    ctx.rotate((animal.id % 2 ? -1 : 1) * turn);
    ctx.scale(1, 1 - stumble * .20 - lean * .13);
    icon('🦬', 0, 0, 28);
    ctx.restore();
    if (fallSettled(animal)) icon('Carry', x, y + 22, 13);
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
    const nearest = player?.health && interaction(player)?.item;
    for (const node of round.nodes) {
      const ready = node.ready <= round.time;
      circle(node.x, node.y, node === nearest ? 19 : 16, node === nearest ? '#ffe095' : '#172c26bb');
      ctx.globalAlpha = ready ? 1 : .3;
      icon(supplies[node.kind].icon, node.x, node.y);
      ctx.globalAlpha = 1;
    }
    for (const site of round.structures) {
      const { radius, glow, icon: symbol } = buildings[site.kind];
      circle(site.x, site.y, radius, glow);
      circle(site.x, site.y, 19, site === nearest ? '#ffe095' : '#23372be8');
      icon(symbol, site.x, site.y, 27);
    }
    for (const chest of round.chests) {
      if (!chest.found) continue;
      const { x, y, open } = chest;
      circle(x, y, 19, chest === nearest ? '#ffe095' : '#23372be8');
      ctx.fillStyle = '#573723';
      ctx.fillRect(x - 13, y - 7, 26, 16);
      ctx.fillStyle = open ? '#2a2419' : '#b67a3e';
      ctx.fillRect(x - 13, y - 7, 26, 8);
      ctx.fillStyle = open ? '#916538' : '#f9cb67';
      ctx.fillRect(x - 2, y - 2, 4, 6);
    }
    for (const animal of round.buffalo) {
      if (animal.carrier !== null || animal.returns) continue;
      drawBuffalo(animal, animal === nearest);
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
      const { x, y, slot, health, coat, carry } = teammate;
      if (health <= 0) continue;
      circle(x + 3, y + 4, 13, '#182e26aa');
      circle(x, y, 13, teammate === player ? '#fff5c5' : '#20382d');
      circle(x, y, 10, colors[slot]);
      icon(teammate === player ? 'You' : `P${slot + 1}`, x, y - 23, 15);
      if (coat) icon('🧥', x, y, 14);
      if (carry !== null) icon('🦬', x + 18, y + 10, 19);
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
    showText(get('stock'), `Camp supplies · 🪵 ${round.wood} wood · 🪨 ${round.stone} stone · 🧶 ${round.leather} leather · 🍲 ${round.meals} meals${player?.coat ? ' · 🧥 Coat on' : ''}${player && player.carry !== null ? ' · 🦬 Carrying buffalo' : ''}`);
    if (player) for (const [key, meter] of Object.entries(meters)) meter.value = Math.ceil(player[key]);
    showText(pause, round.paused ? 'Resume' : 'Pause');
    pause.disabled = round.ended || (link && !link.isHost);
    retry.hidden = Boolean(link) || !round.ended;
    for (const button of actions) button.disabled = !player?.health || round.paused || round.ended;
    const target = player?.health && interaction(player);
    showText(get('gather'), target ? `${target.label} (E)` : 'Gather (E)');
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
    showSetup();
    survivalMenu.showModal();
  });
  survivalMenu.querySelector('.dialog-close').addEventListener('click', () => survivalMenu.close());
  setup.addEventListener('change', () => showSetup());
  get('solo').addEventListener('click', () => {
    round = newRound(selectedLevel(), ['solo']);
    showRound();
  });
  get('online').addEventListener('click', async () => {
    const level = selectedLevel();
    survivalMenu.dataset.lobbyPending = 'true';
    survivalMenu.close();
    try {
      link = await Jaw.init({ game: 'hunting' }).link.lobby({ players: 4 });
    } catch {
      status.textContent = 'Couldn’t open the online lobby. Try again.';
    } finally {
      delete survivalMenu.dataset.lobbyPending;
    }
    survivalMenu.showModal();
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
          Array.isArray(message.round?.buffalo) && Array.isArray(message.round.players) &&
          message.round.players.some(player => player.id === connected.id)) {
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
      if (departed) dropBuffalo(departed);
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
    if (!survivalMenu.dataset.lobbyPending && !survivalMenu.open) {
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
    if (event.code === 'KeyF' && !event.repeat) queuedAction = 'hunt';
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
