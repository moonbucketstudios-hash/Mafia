// Builds public/assets/icons.svg: an SVG sprite of the game-icons.net icons the game uses.
// Icons by Lorc, Delapouite and contributors (https://game-icons.net), licensed CC BY 3.0.
// Usage in HTML:  <svg class="icon"><use href="/assets/icons.svg#gi-pistol-gun"/></svg>
// Run:  npm run build:icons   (needs the @iconify-json/game-icons dev dependency)
// It also writes public/js/sprite.js, the sprite's address with a content hash: the sprite is cached for a day, so a
// browser that kept yesterday's copy would otherwise draw a new icon (the Messages bubble, say) as nothing at all.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ICONS = [
  // brand & navigation
  'fedora', 'gun-rose', 'dagger-rose', 'rose', 'shut-rose', 'pentagram-rose', 'wax-seal', 'stamper',
  'house', 'family-house', 'locked-fortress', 'guarded-tower', 'pistol-gun', 'two-shadows', 'shadow-follower',
  'team-upgrade', 'person', 'shop', 'swap-bag', 'briefcase', 'suitcase', 'black-book', 'notebook',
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

/**
 * The game's own glyphs, drawn for it in the same solid style (512 x 512, one fill), for marks game-icons.net has no
 * good answer to. fedora-crew: the Crew mark, a fedora-and-collar bust with a second one behind it.
 */
export const CUSTOM = {
  'fedora-crew': { width: 512, height: 512, body: '<path fill="currentColor" d="M198.8 40 189.2 40 186.1 44.3 180.5 47.8 173 50.1 165.1 50.8 156.7 50 149.7 47.8 144 44.3 140.9 40 131 40 110.9 60.1 106.5 98.8 86.1 102 72 105.7 67.3 107.8 64.3 110 62.9 112.2 63.4 114.4 65.2 116.3 68.9 118.5 81 122.4 99 125.7 121.4 128.1 146.8 129.5 171.7 129.7 197.9 128.9 220.5 127.1 221.5 118.6 223.3 112.8 226.7 107.7 234.2 100.2 223.7 98.8 219.2 60.1ZM340.4 96.9 338.8 99.7 336.5 102.2 329.4 106.7 320.6 109.4 310.2 110.4 299.7 109.4 290.9 106.7 283.9 102.2 281.6 99.7 280 96.9 267.6 96.9 242.5 122.1 236.9 170.4 211.5 174.3 193.9 179 188 181.7 184.2 184.4 182.5 187.1 183.1 189.9 187.4 193.7 195.6 197.2 207.6 200.5 222.9 203.4 241 205.7 261.3 207.5 283.2 208.6 306 209.1 351.2 208 372.2 206.4 391.2 204.3 407.6 201.6 420.8 198.5 430.4 195 436.2 191.3 437.9 188.2 437 185.4 433.5 182.3 428.2 179.7 419.7 176.9 410.2 174.6 383.4 170.4 377.9 122.1 352.7 96.9ZM213 152.4 211.8 138.8 188.7 140.2 165.1 140.6 141.4 140.2 118.3 138.8 117.4 145.1 117.1 152.4 117.5 158.7 118.7 165.9 121.7 175.3 125.6 183.2 131.1 190.9 137.7 197.3 144.5 201.8 152.6 205.3 161.1 207 169.7 206.9 166.5 203.3 164.2 199.7 162.5 195.8 161.4 191.3 161.2 186.8 161.9 182.1 163.3 177.8 165.4 173.9 168.3 170.1 172 166.7 176.4 163.8 181.9 161 195 156.4ZM369.8 228.2 368.6 220.4 339.7 222.1 310.2 222.7 280.6 222.1 251.8 220.4 250.6 228.2 250.2 236.2 250.6 244.2 251.8 252 255.1 263.9 260.9 275.8 268.5 286.3 276.9 294.1 287.2 300.6 298.5 304.5 310.2 305.9 320.9 304.7 331.3 301.4 341.9 295.4 350.5 287.8 358.4 277.7 364 267 368.1 254.2 370 241.9ZM323.7 329.1 296.6 329.1 301.5 348.4 318.9 348.4ZM219.1 240.4 200.8 235.6 192.9 235 165.1 298.5 137.2 235 129.3 235.6 111 240.4 95.7 246.2 83.4 252.3 71.8 259.4 61.1 267.3 49.9 277.6 41.5 287.3 35.4 295.8 30.1 304.7 25.8 313.9 21.8 325.3 19.6 335 18.3 344.8 18 354.7 19 366.5 20.8 376.2 24.3 387.7 28.3 397.1 33.2 406.1 40.2 416.4 46.9 424.6 54.5 432.3 64.5 440.8 75.5 448.5 85.4 454.2 95.7 459.2 107.1 463.7 110 450.3 114.4 436.4 120 423.2 127 410.2 133.7 399.9 142.9 388 153.2 376.8 164.5 366.4 176.7 356.9 189.7 348.3 203.6 340.6 218.1 333.8 235.9 327.2 254.7 321.9 266.9 319.5 277.6 319.5 269.3 314.9 261.5 309.1 254.3 302.4 247.4 294 240.4 282.9 234.8 270.2 231.2 257.5 229.2 244ZM268.8 340.7 248.3 345.6 231.6 351.3 215.7 358.3 200.7 366.5 186.7 375.9 176 384.6 166.2 393.9 155.7 406 148.1 416.6 140.4 430 134.3 443.9 130.5 455.9 127.6 470.5 126.5 482.8 126.8 497.6 128.7 512 491.6 512 493.1 502.5 493.9 492.7 493.9 482.8 493.1 473 489.9 455.9 486.9 446.3 483.3 436.9 475 421 469.4 412.3 463 403.9 450.3 390.1 442.3 382.8 433.6 375.9 414.8 363.6 404.7 358.3 391.5 352.4 377.7 347.4 363.5 343.3 351.5 340.7 345 340.7 323.6 389.4 318.9 353.3 301.5 353.3 296.8 389.4 275.4 340.7Z"/>' }
};

const set = JSON.parse(fs.readFileSync(require.resolve('@iconify-json/game-icons/icons.json'), 'utf8'));
const uniq = [...new Set([...ICONS, ...Object.keys(CUSTOM)])];
const missing = uniq.filter((n) => !set.icons[n] && !CUSTOM[n]);
if (missing.length) {
  console.error('Missing icons:', missing.join(', '));
  process.exit(1);
}
const symbols = uniq.map((n) => {
  const ic = CUSTOM[n] || set.icons[n];
  const w = ic.width || set.width || 512;
  const h = ic.height || set.height || 512;
  return `<symbol id="gi-${n}" viewBox="0 0 ${w} ${h}">${ic.body}</symbol>`;
});
const out = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n<!-- Icons from https://game-icons.net by Lorc, Delapouite and contributors. License: CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/). fedora-crew is the game's own. -->\n${symbols.join('\n')}\n</svg>\n`;
fs.mkdirSync(path.join(root, 'public/assets'), { recursive: true });
fs.writeFileSync(path.join(root, 'public/assets/icons.svg'), out);
fs.writeFileSync(path.join(root, 'public/assets/icons.json'), JSON.stringify(uniq, null, 0) + '\n');
const version = createHash('sha256').update(out).digest('hex').slice(0, 10);
fs.writeFileSync(path.join(root, 'public/js/sprite.js'), `// Generated by scripts/build-icons.mjs (npm run build:icons): do not edit.
// The icon sprite's address, versioned by its content. The sprite is cached for a day, so a fixed address would let a
// browser pair new markup with yesterday's sprite and draw a newly added icon as nothing.
export const SPRITE = '/assets/icons.svg?v=${version}';
`);
console.log(`Wrote ${uniq.length} icons (${(out.length / 1024).toFixed(0)} KB) to public/assets/icons.svg`);
