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
const machineSignIn = $('#machine-signin');
const autoToggle = $('#auto-toggle');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const keys = new Set();
const player = { x: 50, y: 79 };
let huntingOpen = false;
let approaching = false;
let busy = false;
let autoSpin = false;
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
  return { key: null, saved: {} };
}

function coins(account) {
  const { saved, key } = account;
  return Number.isSafeInteger(saved.coins) && saved.coins >= 0 ? saved.coins : key ? 50 : 0;
}

function unlimited(saved) {
  return saved.coinCode?.millionCoinBoost === true;
}

function saveWallet(account, next, cost = 0) {
  if (!account.key) return false;
  next.coins = coins(account) - cost;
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
  if (!key) return Promise.resolve();
  const apply = () => {
    const account = profile();
    if (account.key === key) return action(account);
  };
  return navigator.locks ? navigator.locks.request(key + ':tag-wallet', apply) : Promise.resolve(apply());
}

function canAutoSpin(account) {
  return account.key === 'hunting-profile:jaw123';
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
  let buy;
  if (tag.price !== undefined) {
    buy = document.createElement('button');
    buy.type = 'button';
    buy.textContent = `Buy · ${money(tag.price)}`;
    buy.setAttribute('aria-label', `Buy ${tag.name} tag for ${money(tag.price)}`);
    buy.addEventListener('click', () => buyTag(tag));
    card.append(buy);
  }
  const visit = document.createElement('a');
  card.append(visit);
  $('#tag-list').append(card);

  const inventoryRow = document.createElement('li');
  inventoryRow.dataset.rarity = tag.rarity;
  const name = document.createElement('span');
  name.textContent = tag.name + ' Tag';
  const quantity = document.createElement('strong');
  inventoryRow.append(name, quantity);
  $('#machine-tags').append(inventoryRow);
  return { tag, count, quantity, visit, buy };
});

const lossOdds = (1_000_000 - HuntingTagCatalog.reduce((total, tag) => total + tag.weight, 0)) / 10_000;
for (const { name, odds } of [...HuntingTagCatalog, { name: 'No win', odds: lossOdds }]) {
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
  const autoAllowed = canAutoSpin(account);
  const canAffordSpin = Boolean(saved.pendingTagSpin) || coins(account) >= huntingSpinPrice;
  if (!autoAllowed || !canAffordSpin) autoSpin = false;
  autoToggle.hidden = !autoAllowed;
  autoToggle.textContent = autoSpin ? 'Auto-spin on · Shift+3' : 'Auto-spin off · Shift+3';
  autoToggle.setAttribute('aria-pressed', String(autoSpin));
  $('#profile').textContent = key ? `Playing as ${saved.nickname}` : 'Sign in to HUNTING to buy or spin for tags.';
  const balance = unlimited(saved) ? 'Unlimited funds' : money(coins(account));
  $('#balance').textContent = key ? balance : '';
  $('#machine-balance').textContent = key ? 'Balance ' + money(coins(account)) : '';
  $('#spin-price').textContent = money(huntingSpinPrice) + ' per spin';
  spinButton.disabled = !key || busy || Boolean(spin) || !canAffordSpin;
  $('#machine-close').disabled = busy || Boolean(spin);
  machineSignIn.hidden = Boolean(key);
  machineSignIn.href = huntingOpen ? '../hunting/?tag-shop=signin' : '../';
  machineSignIn.textContent = huntingOpen ? 'Sign in to HUNTING ↗' : 'Unlock HUNTING in the Arcade ↗';
  huntingLink.href = key && huntingOpen ? '../hunting/' : machineSignIn.href;
  huntingLink.textContent = key && huntingOpen ? 'Play HUNTING ↗' : machineSignIn.textContent;
  spinButton.textContent = saved.pendingTagSpin && !spin ? 'RESUME SPIN' : 'SPIN';
  $('#collection').textContent = `${HuntingTagCatalog.reduce((total, tag) => total + huntingTagCount(saved, tag.name), 0)} tags`;
  for (const { tag, count, quantity, visit, buy } of cards) {
    const owned = huntingTagCount(saved, tag.name);
    count.textContent = `In inventory · ${owned}`;
    quantity.textContent = String(owned);
    if (buy) buy.disabled = !key;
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
const reelStrips = reelPositions.map(() => HuntingTagCatalog);
const normalStops = [192, 249, 309];
const fastStops = [6, 9, 12];
const mod = (value, count) => ((value % count) + count) % count;

function renderReel(reel, position) {
  const index = Math.floor(position);
  const offset = position - index;
  const strip = reelStrips[reel];
  for (const [slot, { cell, icon, name }] of reelCells[reel].entries()) {
    const tag = strip[mod(index - slot + 1, strip.length)];
    if (name.textContent !== tag.name) {
      name.textContent = tag.name;
      icon.textContent = tag.icon;
    }
    cell.style.transform = `translateY(${(slot - 1 + offset) * 100}%)`;
  }
}

function startReels(account, pending) {
  const fast = autoSpin && canAutoSpin(account);
  const distances = fast ? [7, 10, 13] : [32, 42, 53];
  for (const [reel, distance] of distances.entries()) {
    const previous = reelStrips[reel][Math.floor(reelPositions[reel])];
    const strip = Array.from({ length: distance + 2 }, () => HuntingTagCatalog[Math.floor(Math.random() * HuntingTagCatalog.length)]);
    strip[0] = previous;
    strip[distance] = HuntingTagCatalog.find(tag => tag.name === pending.symbols[reel]);
    reelStrips[reel] = strip;
    reelPositions[reel] = 0;
  }
  spin = { pending, key: account.key, distances, deadlines: fast ? fastStops : normalStops, tick: 0, fast, finishing: false };
  cabinet.dataset.state = 'spin';
  result.textContent = 'Spinning…';
  if (!fast) tone(155, .035, .2);
}

async function startSpin() {
  if (busy || spin || !profile().key) return;
  wakeAudio();
  busy = true;
  render();
  try {
    await withWallet(account => {
      const { saved } = account;
      if (saved.pendingTagSpin) {
        const { symbols } = saved.pendingTagSpin;
        if (!Array.isArray(symbols) || symbols.length !== 3 ||
            !symbols.every(name => HuntingTagCatalog.some(tag => tag.name === name))) {
          const next = { ...saved };
          delete next.pendingTagSpin;
          autoSpin = false;
          cabinet.dataset.state = 'idle';
          result.textContent = saveWallet(account, next, -huntingSpinPrice)
            ? 'That reel lineup changed. Your $500 was returned.' : 'The refund could not be saved.';
          return;
        }
        startReels(account, saved.pendingTagSpin);
        return;
      }
      if (coins(account) < huntingSpinPrice) return;
      const pending = { id: Date.now(), symbols: drawHuntingReels() };
      if (!saveWallet(account, { ...saved, pendingTagSpin: pending }, huntingSpinPrice)) {
        autoSpin = false;
        result.textContent = 'The spin could not be saved.';
        return;
      }
      startReels(account, pending);
    });
  } catch {
    autoSpin = false;
    result.textContent = 'The spin could not be saved.';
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
  } catch {
    settled = false;
  } finally {
    spin = null;
    cabinet.dataset.state = settled ? tag?.rarity ?? 'loss' : 'idle';
    if (!settled) {
      autoSpin = false;
      result.textContent = 'Open the machine again to finish saving your spin.';
    } else if (!tag) {
      result.textContent = 'NO WIN!';
      if (!current.fast) tone(130, .05, .28);
    } else {
      result.textContent = tag.rarity === 'Ultra Legendary' ? `ULTRA LEGENDARY TAG UNLOCKED! ${tag.name.toUpperCase()}`
        : tag.rarity === 'Rare' ? 'RARE TAG WON! MOUNTAIN LION' : `${tag.name.toUpperCase()} TAG WON!`;
      const fanfare = tag.reward ? [392, 523, 659, 784, 1047, 1319]
        : tag.rarity === 'Ultra Legendary' ? [330, 440, 554, 660, 880] : [440, 554, 659];
      if (current.fast && tag.rarity !== 'Ultra Legendary') tone(fanfare.at(-1), .025, .1);
      else fanfare.forEach((note, index) => tone(note, .07, .4, index * .12));
      if (current.fast && tag.rarity === 'Ultra Legendary') $('#auto-jackpot').textContent = result.textContent;
    }
    render();
    if (autoSpin && machine.open && !paused.open) void startSpin();
  }
}

function updateReels() {
  if (!spin) {
    if (autoSpin && !busy) void startSpin();
    return;
  }
  if (spin.finishing) return;
  spin.tick++;
  for (const [reel, deadline] of spin.deadlines.entries()) {
    const progress = Math.min(1, spin.tick / deadline);
    const position = spin.distances[reel] * (1 - (1 - progress) ** (spin.fast ? 1 : 3));
    if (!spin.fast && Math.floor(position) !== Math.floor(reelPositions[reel]) && progress > .6) tone(240 + reel * 62, .04, .05);
    reelPositions[reel] = position;
    if (!reducedMotion.matches || progress === 1) renderReel(reel, position);
  }
  const lastStop = spin.deadlines.at(-1);
  if (spin.tick < lastStop) return;
  const symbols = reelPositions.map((position, reel) => reelStrips[reel][position].name);
  const tag = winningTag(symbols);
  if (!spin.fast && tag?.rarity === 'Ultra Legendary' && spin.tick < lastStop + 36) {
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
  autoSpin = false;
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
function toggleAutoSpin() {
  const account = profile();
  if (!machine.open || paused.open || !canAutoSpin(account)) return;
  if (!autoSpin && !spin && !account.saved.pendingTagSpin && coins(account) < huntingSpinPrice) {
    result.textContent = 'You need $500 to spin.';
    return;
  }
  wakeAudio();
  autoSpin = !autoSpin;
  if (autoSpin) $('#auto-jackpot').textContent = '';
  render();
  if (autoSpin && !spin && !busy) void startSpin();
}

document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.shiftKey && event.code === 'Digit3' && machine.open && canAutoSpin(profile())) {
    event.preventDefault();
    if (!event.repeat) toggleAutoSpin();
    return;
  }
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
autoToggle.addEventListener('click', toggleAutoSpin);

let previousFrame;
let lag = 0;
const step = 1 / 60;
function frame(now) {
  lag += Math.min(.15, (now - (previousFrame ?? now)) / 1000);
  previousFrame = now;
  while (lag >= step) {
    if (!paused.open) {
      if (machine.open) updateReels();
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
      render();
    };
    refreshLink();
    window.addEventListener('storage', refreshLink);
    window.addEventListener('pageshow', refreshLink);
  })
  .catch(() => {});
reelPositions.forEach((position, reel) => renderReel(reel, position));
render();
if (window.location.hash === '#machine' && profile().key) openMachine();
requestAnimationFrame(frame);
