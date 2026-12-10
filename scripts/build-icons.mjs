// Builds public/assets/icons.svg: an SVG sprite of the game-icons.net icons the game uses.
// Icons by Lorc, Delapouite and contributors (https://game-icons.net), licensed CC BY 3.0.
// Usage in HTML:  <svg class="icon"><use href="/assets/icons.svg#gi-pistol-gun"/></svg>
// Run:  npm run build:icons   (needs the @iconify-json/game-icons dev dependency)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ICONS = [
  // brand & navigation
  'fedora', 'gun-rose', 'dagger-rose', 'rose', 'shut-rose', 'pentagram-rose', 'wax-seal', 'stamper',
  'house', 'family-house', 'locked-fortress', 'guarded-tower', 'pistol-gun', 'two-shadows', 'shadow-follower',
  'meeple-group', 'team-upgrade', 'person', 'shop', 'swap-bag', 'briefcase', 'suitcase', 'black-book', 'notebook',
  'newspaper', 'id-card', 'open-folder', 'archive-research', 'settings-knobs', 'gears', 'exit-door', 'steel-door',
  'secret-door', 'padlock', 'padlock-open', 'key', 'skeleton-key', 'laurels-trophy', 'trophy', 'diamond-trophy',
  // money
  'money-stack', 'cash', 'coins', 'coins-pile', 'two-coins', 'crown-coin', 'coinflip', 'banknote', 'bank',
  'piggy-bank', 'gold-bar', 'gold-stack', 'pay-money', 'receive-money', 'take-my-money', 'wallet', 'expense',
  'strongbox', 'locked-chest', 'open-treasure-chest', 'duffel-bag', 'shoulder-bag', 'gym-bag', 'locked-box',
  'combination-lock', 'dial-padlock',
  // status
  'flame', 'fire', 'small-fire', 'thermometer-hot', 'laurel-crown', 'crown', 'imperial-crown', 'sharp-crown',
  'jewel-crown', 'crowned-skull', 'chess-king', 'throne-king', 'star-medal', 'medal', 'ribbon-medal', 'rank-1',
  'rank-2', 'rank-3', 'hourglass', 'stopwatch', 'alarm-clock', 'pocket-watch', 'watch',
  // law
  'police-badge', 'police-car', 'police-officer-head', 'police-target', 'siren', 'handcuffs', 'handcuffed',
  'imprisoned', 'prisoner', 'banging-gavel', 'gavel', 'scales', 'sherlock-holmes', 'magnifying-glass',
  'finger-print', 'crime-scene-tape', 'cctv-camera', 'sniffing-dog', 'eye-target', 'all-seeing-eye', 'door-watcher',
  // weapons
  'revolver', 'glock', 'colt-m1911', 'luger', 'uzi', 'ak47', 'm3-grease-gun', 'shotgun', 'sawed-off-shotgun',
  'crossed-pistols', 'bullets', 'ammo-box', 'silenced', 'crosshair', 'targeted', 'human-target', 'headshot',
  'gunshot', 'bullet-impacts', 'bright-explosion', 'dynamite', 'grenade', 'smoke-bomb', 'switchblade',
  'bowie-knife', 'butterfly-knife', 'dripping-knife', 'meat-cleaver', 'brass-knuckles', 'fist', 'baseball-bat',
  'crowbar', 'lead-pipe', 'telescopic-baton',
  // narcotics
  'hemp', 'poppy', 'powder', 'powder-bag', 'medicine-pills', 'pill', 'syringe', 'crystal-growth',
  'bubbling-flask', 'round-bottom-flask', 'test-tubes', 'gas-mask', 'lab-coat',
  // crew & people
  'binoculars', 'spyglass', 'steering-wheel', 'race-car', 'jeep', 'car-key', 'city-car', 'laptop', 'microchip',
  'robber', 'robber-mask', 'robber-hand', 'balaclava', 'spy', 'hooded-figure', 'hoodie', 'muscle-up', 'biceps',
  'sunglasses', 'tie', 'bow-tie', 'top-hat', 'cigar', 'cigarette', 'smoking-pipe', 'lighter', 'smoking-finger',
  'lips', 'hand-ok', 'shaking-hands', 'rat', 'raven', 'cobra', 'wolf-head', 'quill-ink', 'contract',
  'scroll-unfurled', 'papers', 'envelope', 'rotary-phone', 'candlestick-phone', 'smartphone', 'walkie-talkie', 'chat-bubble',
  'passport', 'key-card', 'lockpicks', 'lock-picking', 'mailbox', 'microphone', 'old-microphone',
  // places & businesses
  'street-light', 'double-street-lights', 'washing-machine', 'full-pizza', 'pizza-slice', 'saxophone', 'crane',
  'cargo-crane', 'cargo-ship', 'harbor-dock', 'speed-boat', 'truck', 'hanging-sign', 'tavern-sign',
  'greek-temple', 'modern-city', 'warehouse', 'factory', 'wooden-crate', 'cardboard-box-closed', 'night-sky',
  'heavy-rain', 'fog', 'umbrella', 'direction-signs',
  // vice
  'poker-hand', 'rolling-dices', 'rolling-dice-cup', 'slot-machine', 'card-ace-spades', 'spade-skull',
  'boxing-glove', 'boxing-ring', 'wine-bottle', 'martini', 'glass-shot', 'champagne-cork', 'brandy-bottle',
  'diamond-ring', 'big-diamond-ring', 'cut-diamond', 'diamonds', 'pearl-necklace',
  // vice racket & blood (18+ content)
  'high-heel', 'lipstick', 'theater-curtains', 'female-legs', 'photo-camera', 'heart-key', 'bed', 'perfume-bottle',
  'wine-glass', 'broken-bone', 'knee-cap', 'cement-shoes', 'spiked-bat', 'knife-thrust', 'bleeding-wound',
  'hasty-grave', 'trench-spade', 'drowning',
  // outcomes & mood
  'skull-crossed-bones', 'death-skull', 'broken-skull', 'cracked-mask', 'coffin', 'tombstone',
  'chalk-outline-murder', 'bloody-stash', 'blood', 'drop', 'heart-drop', 'bleeding-heart', 'broken-heart',
  'chained-heart', 'hazard-sign', 'stop-sign', 'heart-plus', 'first-aid-kit', 'bandage-roll', 'dust-cloud',
  'eye-shield', 'checked-shield', 'shield', 'black-hand-shield', 'radar-sweep', 'radio-tower',
  // sound
  'sound-on', 'sound-off'
];

const set = JSON.parse(fs.readFileSync(require.resolve('@iconify-json/game-icons/icons.json'), 'utf8'));
const uniq = [...new Set(ICONS)];
const missing = uniq.filter((n) => !set.icons[n]);
if (missing.length) {
  console.error('Missing icons:', missing.join(', '));
  process.exit(1);
}
const symbols = uniq.map((n) => {
  const ic = set.icons[n];
  const w = ic.width || set.width || 512;
  const h = ic.height || set.height || 512;
  return `<symbol id="gi-${n}" viewBox="0 0 ${w} ${h}">${ic.body}</symbol>`;
});
const out = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n<!-- Icons from https://game-icons.net by Lorc, Delapouite and contributors. License: CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/) -->\n${symbols.join('\n')}\n</svg>\n`;
fs.mkdirSync(path.join(root, 'public/assets'), { recursive: true });
fs.writeFileSync(path.join(root, 'public/assets/icons.svg'), out);
fs.writeFileSync(path.join(root, 'public/assets/icons.json'), JSON.stringify(uniq, null, 0) + '\n');
console.log(`Wrote ${uniq.length} icons (${(out.length / 1024).toFixed(0)} KB) to public/assets/icons.svg`);
