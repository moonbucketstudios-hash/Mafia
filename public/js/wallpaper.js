// Rain on a window over Port Carmine at night: the city is out of focus behind the glass (soft silhouettes, window
// lights and street-light bokeh), the drops on the glass are sharp. Bone light, neutral charcoal, red only as the
// neon accents. Deterministic for a seed. Returns SVG markup sized by CSS (slice around the centre).
import { seeded } from './util.js';

const f = (n) => Number(n.toFixed(1));

function skyline(rnd, { w, base, minH, maxH, minW, maxW, fill, winA, winChance, redChance }) {
  let x = -30;
  let d = '';
  let wins = '';
  while (x < w + 30) {
    const bw = minW + rnd() * (maxW - minW);
    const bh = minH + rnd() ** 1.5 * (maxH - minH);
    const top = base - bh;
    const k = rnd();
    if (k < 0.18) {
      const s = Math.min(bw * 0.2, 9);
      d += `M${f(x)},${base}V${f(top + s * 2)}H${f(x + s)}V${f(top + s)}H${f(x + s * 2)}V${f(top)}H${f(x + bw - s * 2)}V${f(top + s)}H${f(x + bw - s)}V${f(top + s * 2)}H${f(x + bw)}V${base}Z`;
    } else if (k < 0.27) {
      const cx = x + bw / 2;
      d += `M${f(x)},${base}V${f(top + 12)}L${f(cx)},${f(top - 22)}L${f(x + bw)},${f(top + 12)}V${base}Z`;
    } else {
      d += `M${f(x)},${base}V${f(top)}H${f(x + bw)}V${base}Z`;
      if (rnd() < 0.3) { const ax = x + bw * (0.3 + rnd() * 0.4); d += `M${f(ax - 0.6)},${f(top)}V${f(top - 18)}H${f(ax + 0.6)}V${f(top)}Z`; }
    }
    const cols = Math.max(1, Math.floor((bw - 4) / 5.2));
    const rows = Math.max(1, Math.floor((bh - 10) / 7));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rnd() > winChance) continue;
        const red = rnd() < redChance;
        const a = (winA * (0.35 + rnd() * 0.65)).toFixed(2);
        wins += `<rect x="${f(x + 3 + c * 5.2)}" y="${f(top + 7 + r * 7)}" width="2.6" height="3.4" fill="${red ? '#ff3b4a' : '#f4eee6'}" fill-opacity="${a}"/>`;
      }
    }
    x += bw + (rnd() < 0.2 ? rnd() * 6 : 0);
  }
  return `<path d="${d}" fill="${fill}"/>${wins}`;
}

/** One drop on the glass: a lens that shows a little of the lit city (bright bottom), a dark rim, a sharp specular. */
function drop(x, y, r, rnd) {
  const ry = r * (1.05 + rnd() * 0.25);
  const rot = f((rnd() - 0.5) * 30);
  let s = `<g transform="translate(${f(x)} ${f(y)}) rotate(${rot})">`;
  if (r > 1.6) s += `<ellipse cx="0" cy="${f(ry * 0.35)}" rx="${f(r * 1.05)}" ry="${f(ry * 0.9)}" fill="#000" fill-opacity=".38"/>`;
  s += `<ellipse rx="${f(r)}" ry="${f(ry)}" fill="url(#wp-drop)"/>`;
  s += `<ellipse rx="${f(r)}" ry="${f(ry)}" fill="none" stroke="url(#wp-rim)" stroke-width="${f(Math.max(0.35, r * 0.16))}"/>`;
  if (r > 1) s += `<ellipse cx="${f(-r * 0.36)}" cy="${f(-ry * 0.42)}" rx="${f(r * 0.26)}" ry="${f(ry * 0.18)}" fill="#fff" fill-opacity="${(0.35 + rnd() * 0.3).toFixed(2)}" transform="rotate(-30 ${f(-r * 0.36)} ${f(-ry * 0.42)})"/>`;
  return `${s}</g>`;
}

export function wallpaperSVG({ w = 390, h = 844, seed = 1931, id = 'wp' } = {}) {
  const rnd = seeded(seed);
  const hz = Math.round(h * 0.66); // the street line, behind the dock
  const far = skyline(rnd, { w, base: hz, minH: 120, maxH: 300, minW: 18, maxW: 44, fill: '#131313', winA: 0.42, winChance: 0.14, redChance: 0.04 });
  const mid = skyline(rnd, { w, base: hz + 26, minH: 70, maxH: 210, minW: 26, maxW: 62, fill: '#0d0d0d', winA: 0.8, winChance: 0.11, redChance: 0.06 });
  const near = skyline(rnd, { w, base: hz + 70, minH: 30, maxH: 120, minW: 40, maxW: 90, fill: '#080808', winA: 0.85, winChance: 0.05, redChance: 0.1 });

  let bokeh = ''; // street-light and headlight bokeh, out of focus behind the glass
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w;
    const y = hz - 40 + rnd() * (h - hz + 10);
    const r = 5 + rnd() ** 1.8 * 24;
    const red = rnd() < 0.2;
    const c = red ? '#ff3b4a' : '#efe4d2';
    const a = red ? 0.08 + rnd() * 0.09 : 0.035 + rnd() * 0.07;
    bokeh += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${c}" fill-opacity="${a.toFixed(3)}" stroke="${c}" stroke-opacity="${(a * 1.6).toFixed(3)}" stroke-width="${f(r * 0.12)}"/>`;
  }
  let lamps = ''; // a column of warm street lamps along the avenue, receding
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    lamps += `<circle cx="${f(34 + t * 120)}" cy="${f(hz + 58 - t * 46)}" r="${f(13 - t * 9)}" fill="#f3e6cf" fill-opacity="${(0.16 - t * 0.08).toFixed(3)}"/>`;
  }
  let drops = ''; // rain: drops (power-law sizes), a few runs with beads along them
  for (let i = 0; i < 230; i++) drops += drop(rnd() * w, rnd() * h, 0.5 + rnd() ** 3.2 * 4.6, rnd);
  for (let i = 0; i < 9; i++) drops += drop(rnd() * w, rnd() * h, 4.5 + rnd() * 2.6, rnd);
  let runs = '';
  for (let i = 0; i < 9; i++) {
    const x0 = 14 + rnd() * (w - 28);
    const y0 = rnd() * h * 0.55;
    const len = 90 + rnd() * 260;
    let d = `M${f(x0)},${f(y0)}`;
    let x = x0;
    for (let k = 1; k <= 9; k++) { x += (rnd() - 0.5) * 5; d += `L${f(x)},${f(y0 + (len * k) / 9)}`; }
    const wdt = 1.1 + rnd() * 1.4;
    runs += `<path d="${d}" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="${f(wdt + 0.8)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    runs += `<path d="${d}" fill="none" stroke="#efe4d2" stroke-opacity=".09" stroke-width="${f(wdt)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    runs += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width=".45" transform="translate(-${f(wdt * 0.3)} 0)" stroke-linecap="round"/>`;
    runs += drop(x, y0 + len + 2, 2.4 + rnd() * 1.6, rnd);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="wallpaper" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#050505"/><stop offset=".42" stop-color="#0b0a0a"/>
      <stop offset=".66" stop-color="#1b1715"/><stop offset=".78" stop-color="#0d0b0b"/><stop offset="1" stop-color="#060606"/>
    </linearGradient>
    <radialGradient id="${id}-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#efe4d2" stop-opacity=".12"/><stop offset="1" stop-color="#efe4d2" stop-opacity="0"/></radialGradient>
    <radialGradient id="${id}-red" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#d4142a" stop-opacity=".22"/><stop offset="1" stop-color="#d4142a" stop-opacity="0"/></radialGradient>
    <radialGradient id="wp-drop" cx=".5" cy=".72" r=".6"><stop offset="0" stop-color="#efe4d2" stop-opacity=".2"/><stop offset=".55" stop-color="#efe4d2" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient>
    <linearGradient id="wp-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".6" stop-color="#efe4d2" stop-opacity=".08"/><stop offset="1" stop-color="#efe4d2" stop-opacity=".32"/></linearGradient>
    <radialGradient id="${id}-vig" cx=".5" cy=".46" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient>
    <linearGradient id="${id}-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".16" stop-color="#000" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>
    <filter id="${id}-b3" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.2"/></filter>
    <filter id="${id}-b2" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.3"/></filter>
    <filter id="${id}-b6" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>
    <filter id="${id}-b14" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#${id}-sky)"/>
  <ellipse cx="${f(w * 0.45)}" cy="${hz - 10}" rx="${f(w * 0.85)}" ry="150" fill="url(#${id}-glow)"/>
  <ellipse cx="${f(w * 0.9)}" cy="${hz + 10}" rx="110" ry="150" fill="url(#${id}-red)"/>
  <g filter="url(#${id}-b3)" opacity=".9">${far}</g>
  <g filter="url(#${id}-b2)">${mid}</g>
  <g filter="url(#${id}-b2)">${near}</g>
  <g filter="url(#${id}-b14)"><rect x="${f(w * 0.9)}" y="${hz - 40}" width="9" height="112" rx="4" fill="#ff3b4a" opacity=".55"/></g>
  <g filter="url(#${id}-b3)"><rect x="${f(w * 0.9 + 2)}" y="${hz - 34}" width="5" height="100" rx="2.5" fill="#ff5a66" opacity=".7"/></g>
  <g filter="url(#${id}-b6)">${lamps}${bokeh}</g>
  <rect width="${w}" height="${h}" fill="#000" fill-opacity=".18"/>
  <g>${runs}${drops}</g>
  <rect width="${w}" height="${h}" fill="url(#${id}-shade)"/>
  <rect width="${w}" height="${h}" fill="url(#${id}-vig)"/>
</svg>`;
}

let installed = false;
let wideInstalled = false;
const toUrl = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/**
 * Sets the phone wallpaper as a CSS custom property (--ph-wall) once per page load. A cached data-URL background
 * keeps its ~1,000 nodes out of the DOM: morph never diffs them and the browser rasterizes it once.
 */
export function installWallpaper() {
  if (installed) return;
  installed = true;
  document.documentElement.style.setProperty('--ph-wall', toUrl(wallpaperSVG({ id: 'wp' })));
}

/** The wide version behind the desktop device (--ph-wall-wide), made the first time the desktop stage needs it. */
export function installWideWallpaper() {
  if (wideInstalled) return;
  wideInstalled = true;
  document.documentElement.style.setProperty('--ph-wall-wide', toUrl(wallpaperSVG({ w: 1200, h: 824, seed: 77, id: 'wpw' })));
}
