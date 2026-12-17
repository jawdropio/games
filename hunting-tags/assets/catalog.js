const HuntingTagCatalog = [
  { name: 'Deer', rarity: 'Common', weight: 520_000, icon: '🦌', price: 20, spot: 'deer-meadows', location: 'Deer Meadows', animal: 'Trophy Deer' },
  { name: 'Moose', rarity: 'Uncommon', weight: 160_000, icon: '🫎', price: 45, spot: 'moose-wetlands', location: 'Moose Wetlands', animal: 'Trophy Moose' },
  { name: 'Elk', rarity: 'Uncommon', weight: 140_000, icon: '🦌', price: 45, spot: 'elk-clearing', location: 'Elk Clearing', animal: 'Trophy Elk' },
  { name: 'Bear', rarity: 'Uncommon', weight: 130_000, icon: '🐻', price: 45, spot: 'bear-woods', location: 'Bear Woods', animal: 'Trophy Bear' },
  { name: 'Mountain Lion', rarity: 'Rare', weight: 49_999, icon: '🐾', price: 100, spot: 'mountain-lion-range', location: 'Mountain Lion Range', animal: 'Trophy Mountain Lion' },
  { name: 'Trophy Moose', rarity: 'Ultra Legendary', weight: 1, icon: '🏆', spot: 'trophy-moose-sanctuary', location: 'Trophy Moose Sanctuary', animal: 'Ultra Legendary Trophy Moose', reward: 1_000_000 }
];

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

function drawHuntingTag() {
  let roll = Math.floor(Math.random() * 1_000_000);
  return HuntingTagCatalog.find(tag => (roll -= tag.weight) < 0);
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
