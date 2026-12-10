// Procedural Port Carmine skyline: three silhouette layers under a blood moon, lit windows, antenna beacons,
// a water tower and a harbor crane. Deterministic (same city every visit). Returns SVG markup.
// The red lives in the sky (the moon and its halo) and in the windows and beacons; the buildings, the haze and
// the clouds are neutral charcoal, so the silhouettes read against the glow instead of melting into it.
import { seeded } from './util.js';

const W = 1600;
const H = 520;

function layer(rnd, { base, minH, maxH, minW, maxW, fill, windows, winColor, winChance, extras = false }) {
  let x = -20;
  let shapes = '';
  let wins = '';
  let beacons = '';
  while (x < W + 20) {
    const w = minW + rnd() * (maxW - minW);
    const h = minH + rnd() ** 1.6 * (maxH - minH);
    const top = base - h;
    const kind = rnd();
    let d;
    if (kind < 0.16) {
      // stepped art-deco top
      const s = Math.min(w * 0.22, 18);
      d = `M${x},${base}V${top + s * 2}H${x + s}V${top + s}H${x + s * 2}V${top}H${x + w - s * 2}V${top + s}H${x + w - s}V${top + s * 2}H${x + w}V${base}Z`;
    } else if (kind < 0.26) {
      // spire
      const cx = x + w / 2;
      d = `M${x},${base}V${top + 26}L${cx - 6},${top + 10}L${cx},${top - 34}L${cx + 6},${top + 10}L${x + w},${top + 26}V${base}Z`;
      beacons += `<circle class="beacon" cx="${cx.toFixed(1)}" cy="${(top - 34).toFixed(1)}" r="2.4"/>`;
    } else if (kind < 0.36) {
      // slanted roof
      d = `M${x},${base}V${top + 18}L${x + w},${top}V${base}Z`;
    } else {
      d = `M${x},${base}V${top}H${x + w}V${base}Z`;
      if (extras && rnd() < 0.25) {
        // antenna mast
        const ax = x + w * (0.3 + rnd() * 0.4);
        d += `M${ax - 1},${top}V${top - 28}H${ax + 1}V${top}Z`;
        if (rnd() < 0.6) beacons += `<circle class="beacon" cx="${ax.toFixed(1)}" cy="${(top - 28).toFixed(1)}" r="2"/>`;
      }
    }
    shapes += d;
    if (windows) {
      const cols = Math.floor((w - 8) / 9);
      const rows = Math.floor((h - 24) / 13);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rnd() > winChance) continue;
          const wx = x + 6 + c * 9;
          const wy = top + 16 + r * 13;
          const a = (0.25 + rnd() * 0.75).toFixed(2);
          wins += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="4" height="6" fill="${winColor}" fill-opacity="${a}"/>`;
        }
      }
    }
    x += w + (rnd() < 0.2 ? rnd() * 10 : 0);
  }
  return `<path d="${shapes}" fill="${fill}"/>${wins}${beacons}`;
}

export function skylineSVG(seed = 1931) {
  const rnd = seeded(seed);
  const far = layer(rnd, { base: H, minH: 150, maxH: 330, minW: 40, maxW: 90, fill: '#100e0e', windows: true, winColor: '#8a1018', winChance: 0.18, extras: true });
  const mid = layer(rnd, { base: H, minH: 90, maxH: 250, minW: 50, maxW: 120, fill: '#0c0b0b', windows: true, winColor: '#d4142a', winChance: 0.08, extras: true });
  const near = layer(rnd, { base: H, minH: 40, maxH: 150, minW: 70, maxW: 170, fill: '#050505', windows: true, winColor: '#ff3b4a', winChance: 0.035 });
  // water tower + harbor crane on the near layer
  const tower = `<g fill="#050505"><rect x="1180" y="330" width="62" height="40" rx="6"/><path d="M1176 334h70l-35-22z"/><path d="M1186 370l-8 62h5l8-62zm46 0l8 62h-5l-8-62zm-24 0v62h4v-62z"/></g>`;
  const crane = `<g fill="#070707"><path d="M210 520V250h10v270z"/><path d="M150 250h190v8H150z"/><path d="M214 250l-60 0 60-40z" fill-opacity=".9"/><path d="M318 258v96h2v-96z"/><rect x="310" y="354" width="18" height="12"/></g>`;
  return `<svg class="skyline__svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="sky-moon" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#ff3b4a" stop-opacity=".95"/>
        <stop offset=".55" stop-color="#b0101c" stop-opacity=".9"/>
        <stop offset="1" stop-color="#6e0910" stop-opacity=".85"/>
      </radialGradient>
      <radialGradient id="sky-halo" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#d4142a" stop-opacity=".34"/>
        <stop offset=".5" stop-color="#d4142a" stop-opacity=".1"/>
        <stop offset="1" stop-color="#d4142a" stop-opacity="0"/>
      </radialGradient>
      <filter id="sky-soft2" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.5"/></filter>
      <filter id="sky-soft8" x="-10%" y="-200%" width="120%" height="500%"><feGaussianBlur stdDeviation="7"/></filter>
      <linearGradient id="sky-fog" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1a1817" stop-opacity="0"/>
        <stop offset="1" stop-color="#1a1817" stop-opacity=".42"/>
      </linearGradient>
    </defs>
    <circle cx="760" cy="190" r="250" fill="url(#sky-halo)"/>
    <circle class="skyline__moon" cx="760" cy="190" r="108" fill="url(#sky-moon)"/>
    <g fill="#6e0910" opacity=".32" filter="url(#sky-soft2)"><circle cx="722" cy="160" r="20"/><circle cx="792" cy="206" r="28"/><circle cx="742" cy="236" r="11"/><circle cx="806" cy="146" r="9"/></g>
    <g fill="#141212" filter="url(#sky-soft8)"><ellipse cx="736" cy="170" rx="160" ry="8" opacity=".6"/><ellipse cx="812" cy="228" rx="190" ry="11" opacity=".55"/><ellipse cx="690" cy="246" rx="96" ry="6" opacity=".45"/></g>
    <g class="skyline__far">${far}</g>
    <rect x="0" y="300" width="${W}" height="220" fill="url(#sky-fog)"/>
    <g class="skyline__mid">${mid}</g>
    ${crane}${tower}
    <g class="skyline__near">${near}</g>
  </svg>`;
}
