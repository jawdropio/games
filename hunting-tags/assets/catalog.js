const HuntingTagCatalog = [
  { name: 'Trail Scout', rarity: 'Common', weight: 32, icon: '🌿', price: 20 },
  { name: 'Mud Runner', rarity: 'Common', weight: 28, icon: '🥾', price: 20 },
  { name: 'Lake Skipper', rarity: 'Uncommon', weight: 18, icon: '🌊', price: 45 },
  { name: 'Savanna Sprinter', rarity: 'Uncommon', weight: 12, icon: '☀️', price: 45 },
  { name: 'Moon Tracker', rarity: 'Rare', weight: 7, icon: '🌙', price: 100 },
  { name: 'Golden Tusker', rarity: 'Epic', weight: 2, icon: '⭐', price: 250 },
  { name: 'Diamond Ranger', rarity: 'Legendary', weight: 1, icon: '💎', price: 500 }
];

function drawHuntingTag() {
  let roll = Math.random() * 100;
  return HuntingTagCatalog.find(tag => (roll -= tag.weight) < 0) ?? HuntingTagCatalog.at(-1);
}
