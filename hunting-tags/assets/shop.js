const $ = selector => document.querySelector(selector);
const money = value => '$' + value.toLocaleString('en-US');
const rememberedKey = 'hunting-remembered-account';
const machine = $('#machine');
const paused = $('#paused');
const cabinet = $('.cabinet');
const result = $('#result');
const spinButton = $('#spin');
const shopStatus = $('#shop-status');
const walker = $('#walker');
const huntingLink = $('#hunting-link');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const guestStart = 1_500;
const keys = new Set();
const player = { x: 50, y: 79 };
let guest = readHuntingGuestTags() ?? { coins: guestStart, tags: [], equippedTag: '' };
let huntingOpen = false;
let approaching = false;
let busy = false;
let spin = null;
let audioContext;

function readSave(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function profile() {
  const name = readSave(rememberedKey);
  if (typeof name === 'string' && /^[a-z0-9 ]{2,16}$/i.test(name)) {
    const key = 'hunting-profile:' + name.toLowerCase();
    const saved = readSave(key);
    if (saved?.nickname === name && typeof saved.coinCode?.hash === 'string' && typeof saved.coinCode?.salt === 'string') {
      return { key, saved };
    }
  }
  return { key: null, saved: readHuntingGuestTags() ?? guest };
}

function coins(account) {
  const { saved, key } = account;
  return Number.isSafeInteger(saved.coins) && saved.coins >= 0 ? saved.coins : key ? 50 : guestStart;
}

function unlimited(saved) {
  return saved.coinCode?.millionCoinBoost === true;
}

function saveWallet(account, next, cost = 0) {
  next.coins = coins(account) - cost;
  if (!account.key) {
    guest = next;
    writeHuntingGuestTags(next);
    return true;
  }
  const { saved } = account;
  next.tagShopVersion = (saved.tagShopVersion ?? 0) + 1;
  next.tagShopSpent = (saved.tagShopSpent ?? 0) + cost;
  try {
    localStorage.setItem(account.key, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

function awardTag(save, tag) {
  setHuntingTagCount(save, tag.name, huntingTagCount(save, tag.name) + 1);
  save.tagShopAwards = { ...save.tagShopAwards, [tag.name]: (save.tagShopAwards?.[tag.name] ?? 0) + 1 };
  save.equippedTag = tag.name;
}

function withWallet(action) {
  const key = profile().key;
  const apply = () => {
    const account = profile();
    if (account.key === key) return action(account);
  };
  return key && navigator.locks ? navigator.locks.request(key + ':tag-wallet', apply) : Promise.resolve(apply());
}

async function buyTag(tag) {
  await withWallet(account => {
    const { saved } = account;
    if (!unlimited(saved) && coins(account) < tag.price) {
      shopStatus.textContent = `You need ${money(tag.price)} for a ${tag.name} tag.`;
      return;
    }
    const next = { ...saved };
    awardTag(next, tag);
    shopStatus.textContent = saveWallet(account, next, unlimited(saved) ? 0 : tag.price)
      ? `${tag.name} tag added to inventory.` : 'Your purchase could not be saved.';
  });
  render();
}

const cards = HuntingTagCatalog.map(tag => {
  const card = document.createElement('article');
  card.className = 'tag';
  card.dataset.rarity = tag.rarity;
  const icon = document.createElement('span');
  icon.className = 'tag-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = tag.icon;
  const title = document.createElement('h3');
  title.textContent = tag.name;
  const rarity = document.createElement('p');
  rarity.className = 'rarity';
  rarity.textContent = tag.reward ? `${tag.rarity} · ${money(tag.reward)} trophy` : tag.rarity;
  const count = document.createElement('p');
  card.append(icon, title, rarity, count);
  if (tag.price !== undefined) {
    const buy = document.createElement('button');
    buy.type = 'button';
    buy.textContent = `Buy · ${money(tag.price)}`;
    buy.setAttribute('aria-label', `Buy ${tag.name} tag for ${money(tag.price)}`);
    buy.addEventListener('click', () => buyTag(tag));
    card.append(buy);
  }
  const visit = document.createElement('a');
  card.append(visit);
  $('#tag-list').append(card);
  return { tag, count, visit };
});

for (const { name, odds } of [...HuntingTagCatalog, { name: 'No win', odds: 20 }]) {
  const line = document.createElement('li');
  const label = document.createElement('span');
  const chance = document.createElement('strong');
  label.textContent = name;
  chance.textContent = odds + '%';
  line.append(label, chance);
  $('#odds').append(line);
}

function render() {
  const account = profile();
  const { key, saved } = account;
  $('#profile').textContent = key ? `Playing as ${saved.nickname}` : 'Guest wallet stays in this tab. Stay signed in to HUNTING to use your profile.';
  const balance = unlimited(saved) ? 'Unlimited funds' : money(coins(account));
  $('#balance').textContent = balance;
  $('#machine-balance').textContent = 'Balance ' + money(coins(account));
  $('#spin-price').textContent = money(huntingSpinPrice) + ' per spin';
  spinButton.disabled = busy || Boolean(spin) || (!saved.pendingTagSpin && coins(account) < huntingSpinPrice);
  $('#machine-close').disabled = busy || Boolean(spin);
  spinButton.textContent = saved.pendingTagSpin && !spin ? 'RESUME SPIN' : 'SPIN';
  $('#collection').textContent = `${HuntingTagCatalog.reduce((total, tag) => total + huntingTagCount(saved, tag.name), 0)} tags`;
  for (const { tag, count, visit } of cards) {
    const owned = huntingTagCount(saved, tag.name);
    count.textContent = `In inventory · ${owned}`;
    visit.hidden = owned === 0;
    visit.href = huntingOpen ? `../hunting/?map=${tag.spot}` : '../';
    visit.textContent = huntingOpen ? `Visit ${tag.location} ↗` : 'Unlock HUNTING in the Arcade ↗';
  }
}

function wakeAudio() {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  try {
    audioContext ??= new Audio();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  } catch {}
}

function tone(frequency, volume, duration, delay = 0) {
  if (!audioContext || audioContext.state !== 'running') return;
  const start = audioContext.currentTime + delay;
  const note = audioContext.createOscillator();
  const gain = audioContext.createGain();
  note.type = frequency < 180 ? 'triangle' : 'sine';
  note.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(.001, start + duration);
  note.connect(gain).connect(audioContext.destination);
  note.start(start);
  note.stop(start + duration);
}

const reelCells = [...document.querySelectorAll('.reel')].map(reel => Array.from({ length: 3 }, () => {
  const cell = document.createElement('div');
  cell.className = 'symbol';
  const icon = document.createElement('span');
  const name = document.createElement('small');
  cell.append(icon, name);
  reel.append(cell);
  return { cell, icon, name };
}));
const reelPositions = [0, 1, 2];
const reelTimes = [3.2, 4.15, 5.15];
const mod = (value, count) => ((value % count) + count) % count;

function renderReel(reel, position) {
  const index = Math.floor(position);
  const offset = position - index;
  for (const [slot, { cell, icon, name }] of reelCells[reel].entries()) {
    const tag = HuntingTagCatalog[mod(index - slot + 1, HuntingTagCatalog.length)];
    if (name.textContent !== tag.name) {
      name.textContent = tag.name;
      icon.textContent = tag.icon;
    }
    cell.style.transform = `translateY(${(slot - 1 + offset) * 100}%)`;
  }
}

function startReels(account, pending) {
  const stops = pending.symbols.map((name, reel) => {
    const count = HuntingTagCatalog.length;
    const start = reelPositions[reel];
    const target = HuntingTagCatalog.findIndex(tag => tag.name === name);
    return start + (reel + 5) * count + mod(target - start, count);
  });
  spin = { pending, key: account.key, starts: [...reelPositions], stops, time: 0, finishing: false };
  cabinet.dataset.state = 'spin';
  result.textContent = 'Spinning…';
  tone(155, .035, .2);
}

async function startSpin() {
  if (busy || spin) return;
  wakeAudio();
  busy = true;
  render();
  try {
    await withWallet(account => {
      const { saved } = account;
      if (saved.pendingTagSpin) {
        startReels(account, saved.pendingTagSpin);
        return;
      }
      if (coins(account) < huntingSpinPrice) return;
      const pending = { id: Date.now(), symbols: drawHuntingReels() };
      if (!saveWallet(account, { ...saved, pendingTagSpin: pending }, huntingSpinPrice)) {
        result.textContent = 'The spin could not be saved.';
        return;
      }
      startReels(account, pending);
    });
  } finally {
    busy = false;
    render();
  }
}

function winningTag(symbols) {
  if (symbols.length !== 3 || !symbols.every(symbol => symbol === symbols[0])) return null;
  return HuntingTagCatalog.find(tag => tag.name === symbols[0]) ?? null;
}

async function finishSpin(current, tag) {
  current.finishing = true;
  let settled = false;
  try {
    await withWallet(account => {
      if (account.key !== current.key) return;
      const { saved } = account;
      if (!saved.pendingTagSpin) {
        settled = true;
        return;
      }
      if (saved.pendingTagSpin.id !== current.pending.id) return;
      const next = { ...saved };
      delete next.pendingTagSpin;
      if (tag) awardTag(next, tag);
      settled = saveWallet(account, next);
    });
  } finally {
    spin = null;
    cabinet.dataset.state = settled ? tag?.rarity ?? 'loss' : 'idle';
    if (!settled) {
      result.textContent = 'Open the machine again to finish saving your spin.';
    } else if (!tag) {
      result.textContent = 'NO WIN!';
      tone(130, .05, .28);
    } else {
      result.textContent = tag.rarity === 'Ultra Legendary' ? `ULTRA LEGENDARY TAG UNLOCKED! ${tag.name.toUpperCase()}`
        : tag.rarity === 'Rare' ? 'RARE TAG WON! MOUNTAIN LION' : `${tag.name.toUpperCase()} TAG WON!`;
      const fanfare = tag.reward ? [392, 523, 659, 784, 1047, 1319]
        : tag.rarity === 'Ultra Legendary' ? [330, 440, 554, 660, 880] : [440, 554, 659];
      fanfare.forEach((note, index) => tone(note, .07, .4, index * .12));
    }
    render();
  }
}

function updateReels(step) {
  if (!spin || spin.finishing) return;
  spin.time += step;
  for (const [reel, duration] of reelTimes.entries()) {
    const progress = Math.min(1, spin.time / duration);
    const position = spin.starts[reel] + (spin.stops[reel] - spin.starts[reel]) * (1 - (1 - progress) ** 3);
    if (Math.floor(position) !== Math.floor(reelPositions[reel]) && progress > .6) tone(240 + reel * 62, .04, .05);
    reelPositions[reel] = position;
    if (!reducedMotion.matches || progress === 1) renderReel(reel, position);
  }
  if (spin.time < reelTimes.at(-1)) return;
  const tag = winningTag(spin.pending.symbols);
  if (tag?.rarity === 'Ultra Legendary' && spin.time < reelTimes.at(-1) + .6) {
    cabinet.dataset.state = 'blackout';
    result.textContent = '';
    return;
  }
  void finishSpin(spin, tag);
}

function openMachine() {
  approaching = false;
  keys.clear();
  machine.showModal();
  render();
  if (!spinButton.disabled) spinButton.focus();
}

function closeMachine() {
  if (spin || busy) return;
  machine.close();
  player.y = 53;
  walker.style.top = player.y + '%';
}

function updateLodge(step) {
  const horizontal = Number(keys.has('ArrowRight') || keys.has('KeyD')) - Number(keys.has('ArrowLeft') || keys.has('KeyA'));
  const vertical = Number(keys.has('ArrowDown') || keys.has('KeyS')) - Number(keys.has('ArrowUp') || keys.has('KeyW'));
  const dx = approaching ? 50 - player.x : horizontal;
  const dy = approaching ? 40 - player.y : vertical;
  const distance = Math.hypot(dx, dy);
  if (distance > 0) {
    const stride = approaching ? Math.min(distance, 64 * step) : 42 * step;
    player.x = Math.max(7, Math.min(93, player.x + dx / distance * stride));
    player.y = Math.max(39, Math.min(92, player.y + dy / distance * stride));
    walker.style.left = player.x + '%';
    walker.style.top = player.y + '%';
  }
  if (Math.abs(player.x - 50) < 12 && player.y < 45) openMachine();
}

const walkKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS']);
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'KeyP' && !event.repeat) {
    event.preventDefault();
    if (paused.open) paused.close();
    else paused.showModal();
    return;
  }
  if (event.key === 'Escape' && !paused.open && !machine.open && !event.repeat) {
    event.preventDefault();
    paused.showModal();
    return;
  }
  if (!walkKeys.has(event.code) || paused.open || machine.open) return;
  event.preventDefault();
  approaching = false;
  keys.add(event.code);
});
document.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());
$('#walk-machine').addEventListener('click', () => {
  keys.clear();
  if (reducedMotion.matches) openMachine();
  else approaching = true;
});
$('#machine-close').addEventListener('click', closeMachine);
machine.addEventListener('cancel', event => {
  event.preventDefault();
  if (spin) paused.showModal();
  else closeMachine();
});
$('#pause').addEventListener('click', () => { keys.clear(); paused.showModal(); });
$('#machine-pause').addEventListener('click', () => paused.showModal());
$('#resume').addEventListener('click', () => paused.close());
spinButton.addEventListener('click', startSpin);

let previousFrame;
let lag = 0;
const step = 1 / 60;
function frame(now) {
  lag += Math.min(.15, (now - (previousFrame ?? now)) / 1000);
  previousFrame = now;
  while (lag >= step) {
    if (!paused.open) {
      if (machine.open) updateReels(step);
      else updateLodge(step);
    }
    lag -= step;
  }
  requestAnimationFrame(frame);
}

window.addEventListener('pageshow', render);
window.addEventListener('storage', render);
fetch('../games.json', { cache: 'no-store' })
  .then(response => response.json())
  .then(games => {
    const hunting = games.find(game => game.slug === 'hunting');
    const refreshLink = () => {
      let unlocked = false;
      try { unlocked = localStorage.getItem('earlybird:hunting') === hunting?.earlyBird; } catch {}
      huntingOpen = Boolean(hunting && (!hunting.comingSoon || !hunting.earlyBird || unlocked));
      huntingLink.href = huntingOpen ? '../hunting/' : '../';
      huntingLink.textContent = huntingOpen ? 'Play HUNTING ↗' : 'HUNTING in the Arcade ↗';
      render();
    };
    refreshLink();
    window.addEventListener('storage', refreshLink);
    window.addEventListener('pageshow', refreshLink);
  })
  .catch(() => {});
reelPositions.forEach((position, reel) => renderReel(reel, position));
render();
requestAnimationFrame(frame);
