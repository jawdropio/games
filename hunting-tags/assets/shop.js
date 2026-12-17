const $ = selector => document.querySelector(selector);
const rememberedKey = 'hunting-remembered-account';
const paused = $('#paused');
const cabinet = $('.cabinet');
const result = $('#result');
const spinButton = $('#spin');
const profileLabel = $('#profile');
const huntingLink = $('#hunting-link');
const machineSignIn = $('#machine-signin');
const autoToggle = $('#auto-toggle');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const updatesPerSecond = 60;
const autoSpinsPerSecond = 100;
const autoBatchSize = 5;
let huntingOpen = false;
let busy = false;
let autoSpin = false;
let autoCredit = 0;
let autoSpins = 0;
let autoWins = 0;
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
  return Number.isSafeInteger(saved.coins) ? saved.coins : key ? 50 : 0;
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

const inventory = HuntingTagCatalog.map(tag => {
  const inventoryRow = document.createElement('li');
  inventoryRow.dataset.rarity = tag.rarity;
  const name = document.createElement('span');
  name.textContent = tag.name + ' Tag';
  const quantity = document.createElement('strong');
  const cashIn = document.createElement('a');
  inventoryRow.append(name, quantity, cashIn);
  $('#machine-tags').append(inventoryRow);
  return { tag, quantity, cashIn };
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
  autoToggle.textContent = autoSpin ? 'Stop auto-spin · Shift+3' : 'Auto-spin 100/s · Shift+3';
  autoToggle.setAttribute('aria-pressed', String(autoSpin));
  profileLabel.hidden = !key;
  profileLabel.textContent = key ? `Playing as ${saved.nickname}` : '';
  const amount = coins(account);
  const balance = amount < 0 ? `Debt ${formatHuntingCoins(-amount)}` : formatHuntingCoins(amount);
  $('#machine-balance').textContent = key ? (amount < 0 ? balance : 'Balance ' + balance) : '';
  $('#spin-price').textContent = formatHuntingCoins(huntingSpinPrice) + ' per spin';
  spinButton.disabled = !key || busy || Boolean(spin) || autoSpin || !canAffordSpin;
  machineSignIn.hidden = Boolean(key);
  machineSignIn.href = huntingOpen ? '../hunting/?tag-shop=signin' : '../';
  machineSignIn.textContent = huntingOpen ? 'Sign in to HUNTING ↗' : 'Unlock HUNTING in the Arcade ↗';
  huntingLink.hidden = !key;
  huntingLink.href = huntingOpen ? '../hunting/' : '../';
  huntingLink.textContent = huntingOpen ? 'Play HUNTING ↗' : 'Unlock HUNTING in the Arcade ↗';
  spinButton.textContent = saved.pendingTagSpin && !spin ? 'RESUME SPIN' : 'SPIN';
  const active = activeHuntingTag(saved);
  const reserveUrl = `../hunting/?map=${huntingTagReserveMap}`;
  for (const { tag, quantity, cashIn } of inventory) {
    const owned = huntingTagCount(saved, tag.name);
    quantity.textContent = String(owned);
    const resume = active === tag;
    cashIn.hidden = Boolean(spin) || busy || autoSpin || !(resume || (!active && owned > 0));
    cashIn.href = huntingOpen ? (resume ? reserveUrl : `${reserveUrl}&cash-in=${encodeURIComponent(tag.name)}`) : '../';
    cashIn.textContent = huntingOpen ? (resume ? 'Resume hunt ↗' : 'Cash in one tag ↗') : 'Unlock HUNTING ↗';
    cashIn.setAttribute('aria-label', huntingOpen ? (resume ? `Resume ${tag.name} hunt` : `Cash in one ${tag.name} tag`) : 'Unlock HUNTING');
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
const normalDistances = [32, 42, 53];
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
  for (const [reel, distance] of normalDistances.entries()) {
    const previous = reelStrips[reel][Math.floor(reelPositions[reel])];
    const strip = Array.from({ length: distance + 2 }, () => HuntingTagCatalog[Math.floor(Math.random() * HuntingTagCatalog.length)]);
    strip[0] = previous;
    strip[distance] = HuntingTagCatalog.find(tag => tag.name === pending.symbols[reel]);
    reelStrips[reel] = strip;
    reelPositions[reel] = 0;
  }
  spin = { pending, key: account.key, tick: 0, finishing: false };
  cabinet.dataset.state = 'spin';
  result.textContent = 'Spinning…';
  tone(155, .035, .2);
}

async function startSpin() {
  const account = profile();
  if (busy || spin || paused.open || !account.key || (autoSpin && !account.saved.pendingTagSpin)) return;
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
            ? 'That reel lineup changed. Your 500 C was returned.' : 'The refund could not be saved.';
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

function playWinSound(tag) {
  const fanfare = tag.reward ? [392, 523, 659, 784, 1047, 1319] : [440, 554, 659];
  fanfare.forEach((note, index) => tone(note, .07, .4, index * .12));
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
      result.textContent = 'Press Resume Spin to finish saving your spin.';
    } else if (!tag) {
      result.textContent = 'NO WIN!';
      tone(130, .05, .28);
    } else {
      result.textContent = tag.rarity === 'Ultra Legendary' ? `ULTRA LEGENDARY TAG UNLOCKED! ${tag.name.toUpperCase()}`
        : tag.rarity === 'Rare' ? 'RARE TAG WON! MOUNTAIN LION' : `${tag.name.toUpperCase()} TAG WON!`;
      if (tag.rarity !== 'Ultra Legendary') result.textContent += ' Cash it in from MY TAGS.';
      playWinSound(tag);
    }
    render();
  }
}

function updateSpin() {
  if (spin.finishing) return;
  spin.tick++;
  for (const [reel, deadline] of normalStops.entries()) {
    const progress = Math.min(1, spin.tick / deadline);
    const position = normalDistances[reel] * (1 - (1 - progress) ** 3);
    if (Math.floor(position) !== Math.floor(reelPositions[reel]) && progress > .6) tone(240 + reel * 62, .04, .05);
    reelPositions[reel] = position;
    if (!reducedMotion.matches || progress === 1) renderReel(reel, position);
  }
  const lastStop = normalStops.at(-1);
  if (spin.tick < lastStop) return;
  const symbols = reelPositions.map((position, reel) => reelStrips[reel][position].name);
  const tag = winningTag(symbols);
  if (tag?.rarity === 'Ultra Legendary' && spin.tick < lastStop + 36) {
    cabinet.dataset.state = 'blackout';
    result.textContent = '';
    return;
  }
  void finishSpin(spin, tag);
}

function showAutoResults() {
  result.textContent = `${autoSpins.toLocaleString()} spins · ${autoWins.toLocaleString()} tags won`;
}

async function runAutoSpins(requested) {
  busy = true;
  try {
    await withWallet(account => {
      if (!autoSpin || paused.open || !canAutoSpin(account)) return;
      if (account.saved.pendingTagSpin) {
        autoSpin = false;
        result.textContent = 'Press Resume Spin to finish your saved spin.';
        return;
      }
      const count = Math.min(requested, Math.floor(coins(account) / huntingSpinPrice));
      if (count <= 0) return;
      const next = { ...account.saved };
      let wins = 0;
      let symbols;
      let jackpot;
      for (let index = 0; index < count; index++) {
        symbols = drawHuntingReels();
        const tag = winningTag(symbols);
        if (!tag) continue;
        awardTag(next, tag);
        wins++;
        if (tag.reward) jackpot = tag;
      }
      if (!saveWallet(account, next, count * huntingSpinPrice)) throw new Error('Auto-spin save failed');
      const previous = autoSpins;
      autoSpins += count;
      autoWins += wins;
      cabinet.dataset.state = jackpot ? jackpot.rarity : 'spin';
      (jackpot ? [jackpot.name, jackpot.name, jackpot.name] : symbols).forEach((name, reel) => {
        reelStrips[reel] = HuntingTagCatalog;
        reelPositions[reel] = HuntingTagCatalog.findIndex(tag => tag.name === name);
        renderReel(reel, reelPositions[reel]);
      });
      if (jackpot) {
        $('#auto-jackpot').textContent = 'ULTRA LEGENDARY TAG UNLOCKED! TROPHY MOOSE';
        playWinSound(jackpot);
      }
      if (coins(account) - count * huntingSpinPrice < huntingSpinPrice) {
        autoSpin = false;
        cabinet.dataset.state = jackpot?.rarity ?? 'idle';
        showAutoResults();
      } else if (Math.floor(previous / 10) !== Math.floor(autoSpins / 10)) showAutoResults();
    });
  } catch {
    autoSpin = false;
    cabinet.dataset.state = 'idle';
    result.textContent = 'Auto-spin stopped. The last batch could not be saved.';
  } finally {
    busy = false;
    render();
  }
}

function toggleAutoSpin() {
  const account = profile();
  if (paused.open || !canAutoSpin(account)) return;
  if (!autoSpin && !spin && !account.saved.pendingTagSpin && coins(account) < huntingSpinPrice) {
    result.textContent = 'You need 500 C to spin.';
    return;
  }
  wakeAudio();
  autoSpin = !autoSpin;
  autoCredit = 0;
  if (autoSpin) {
    autoSpins = 0;
    autoWins = 0;
    $('#auto-jackpot').textContent = '';
    if (!spin && !busy) {
      if (account.saved.pendingTagSpin) void startSpin();
      else result.textContent = 'Auto-spinning at 100 spins per second…';
    }
  } else if (!spin) {
    cabinet.dataset.state = 'idle';
    showAutoResults();
  }
  render();
}

document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.shiftKey && event.code === 'Digit3' && canAutoSpin(profile())) {
    event.preventDefault();
    if (!event.repeat) toggleAutoSpin();
    return;
  }
  if ((event.code === 'KeyP' || event.key === 'Escape') && !event.repeat) {
    event.preventDefault();
    if (paused.open) paused.close();
    else paused.showModal();
  }
});
$('#pause').addEventListener('click', () => paused.showModal());
$('#resume').addEventListener('click', () => paused.close());
spinButton.addEventListener('click', startSpin);
autoToggle.addEventListener('click', toggleAutoSpin);

let previousFrame;
let lag = 0;
const step = 1 / updatesPerSecond;
function frame(now) {
  lag += Math.min(.15, (now - (previousFrame ?? now)) / 1000);
  previousFrame = now;
  while (lag >= step - 1e-9) {
    if (!paused.open) {
      if (spin) updateSpin();
      else if (autoSpin) autoCredit = Math.min(autoCredit + autoSpinsPerSecond, 15 * updatesPerSecond);
    }
    lag -= step;
  }
  if (autoSpin && !spin && !busy && !paused.open && autoCredit >= autoBatchSize * updatesPerSecond) {
    const count = Math.floor(autoCredit / updatesPerSecond);
    autoCredit -= count * updatesPerSecond;
    void runAutoSpins(count);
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
requestAnimationFrame(frame);
