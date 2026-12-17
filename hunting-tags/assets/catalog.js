const huntingSpinPrice = 500;
const HuntingTagCatalog = [
  { name: 'Deer', rarity: 'Common', weight: 240_000, icon: '🦌', price: 20, spot: 'deer-meadows', location: 'Deer Meadows', animal: 'Trophy Deer' },
  { name: 'Moose', rarity: 'Uncommon', weight: 120_000, icon: '🫎', price: 45, spot: 'moose-wetlands', location: 'Moose Wetlands', animal: 'Trophy Moose' },
  { name: 'Elk', rarity: 'Uncommon', weight: 120_000, icon: '🦌', price: 45, spot: 'elk-clearing', location: 'Elk Clearing', animal: 'Trophy Elk' },
  { name: 'Bear', rarity: 'Uncommon', weight: 120_000, icon: '🐻', price: 45, spot: 'bear-woods', location: 'Bear Woods', animal: 'Trophy Bear' },
  { name: 'Mountain Lion', rarity: 'Rare', weight: 160_000, icon: '🐾', price: 100, spot: 'mountain-lion-range', location: 'Mountain Lion Range', animal: 'Trophy Mountain Lion' },
  { name: 'Dall Sheep', rarity: 'Ultra Legendary', weight: 39_000, icon: '🐏', spot: 'dall-sheep-ridge', location: 'Dall Sheep Ridge', animal: 'Trophy Dall Sheep' },
  { name: 'Trophy Moose', rarity: 'Ultra Legendary', weight: 1_000, icon: '🏆', spot: 'trophy-moose-sanctuary', location: 'Trophy Moose Sanctuary', animal: 'Ultra Legendary Trophy Moose', reward: 1_000_000 }
].map(tag => ({ ...tag, odds: tag.weight / 10_000 }));

const HuntingLegacyTags = [
  { name: 'Trail Scout', rarity: 'Common', icon: '🌿' },
  { name: 'Mud Runner', rarity: 'Common', icon: '🥾' },
  { name: 'Lake Skipper', rarity: 'Uncommon', icon: '🌊' },
  { name: 'Savanna Sprinter', rarity: 'Uncommon', icon: '☀️' },
  { name: 'Moon Tracker', rarity: 'Rare', icon: '🌙' },
  { name: 'Golden Tusker', rarity: 'Epic', icon: '⭐' },
  { name: 'Diamond Ranger', rarity: 'Legendary', icon: '💎' }
];

const HuntingKnownTags = [...HuntingTagCatalog, ...HuntingLegacyTags];
const huntingGuestTagsKey = 'hunting-tag-guest';

function huntingTagCount(save, name) {
  const count = save?.tagCounts?.[name];
  if (Number.isSafeInteger(count) && count >= 0) return count;
  return Array.isArray(save?.tags) && save.tags.includes(name) ? 1 : 0;
}

function setHuntingTagCount(save, name, count) {
  save.tagCounts = { ...save.tagCounts, [name]: count };
  save.tags = HuntingKnownTags.filter(tag => huntingTagCount(save, tag.name) > 0).map(tag => tag.name);
  if (count === 0 && save.equippedTag === name) save.equippedTag = '';
}

function drawHuntingReels() {
  let roll = Math.floor(Math.random() * 1_000_000);
  const award = HuntingTagCatalog.find(tag => (roll -= tag.weight) < 0);
  if (award) return [award.name, award.name, award.name];
  const symbols = Array.from({ length: 3 }, () => HuntingTagCatalog[Math.floor(Math.random() * HuntingTagCatalog.length)].name);
  if (symbols[0] === symbols[1] && symbols[1] === symbols[2]) {
    const index = HuntingTagCatalog.findIndex(tag => tag.name === symbols[2]);
    symbols[2] = HuntingTagCatalog[(index + 1) % HuntingTagCatalog.length].name;
  }
  return symbols;
}

function readHuntingGuestTags() {
  try { return JSON.parse(sessionStorage.getItem(huntingGuestTagsKey)); }
  catch { return null; }
}

function writeHuntingGuestTags(save) {
  try {
    sessionStorage.setItem(huntingGuestTagsKey, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}
