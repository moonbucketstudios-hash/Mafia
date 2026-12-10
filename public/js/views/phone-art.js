// A dead prepaid burner on Two-Tone's pawn counter under a single lamp, a pawn ticket tied to it, an ashtray with a
// live cigarette (the one red accent). The phone is drawn flat (top view) and laid onto the counter with an oblique
// transform; its thickness is the same outline offset toward screen-down (5.5, 9.8). No external assets.
function keypad() {
  let s = '';
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      const x = 9 + c * 19;
      const y = 98 + r * 12.5;
      s += `<rect x="${x}" y="${y}" width="16" height="9.5" rx="4.6" fill="url(#bn-key)" stroke="#000" stroke-opacity=".7" stroke-width=".6"/>`;
      s += `<rect x="${x + 2}" y="${y + 1}" width="12" height="1.2" rx=".6" fill="#efe4d2" fill-opacity=".14"/>`;
      s += `<rect x="${x + 6.5}" y="${y + 4.2}" width="3" height="1.4" rx=".6" fill="#efe4d2" fill-opacity=".34"/>`;
    }
  }
  return s;
}

/** The phone in its own coordinates: 74 × 160, top face. */
function phoneTop() {
  return `
    <rect x="0" y="0" width="74" height="160" rx="15" fill="url(#bn-body)"/>
    <rect x=".6" y=".6" width="72.8" height="158.8" rx="14.5" fill="none" stroke="url(#bn-edge)" stroke-width="1.2"/>
    <rect x="27" y="7" width="20" height="3" rx="1.5" fill="#050505" stroke="#efe4d2" stroke-opacity=".12" stroke-width=".5"/>
    <rect x="9" y="17" width="56" height="46" rx="5" fill="#030303" stroke="#000" stroke-width="1"/>
    <rect x="11" y="19" width="52" height="42" rx="3.5" fill="url(#bn-glass)"/>
    <path d="M11 44 L40 19 H52 L11 56 Z" fill="#efe4d2" fill-opacity=".05"/>
    <ellipse cx="44" cy="27" rx="11" ry="4" fill="#efe4d2" fill-opacity=".07" transform="rotate(-18 44 27)"/>
    <rect x="9" y="70" width="17" height="8" rx="4" fill="url(#bn-key)" stroke="#000" stroke-opacity=".7" stroke-width=".6"/>
    <rect x="48" y="70" width="17" height="8" rx="4" fill="url(#bn-key)" stroke="#000" stroke-opacity=".7" stroke-width=".6"/>
    <circle cx="37" cy="80" r="12" fill="url(#bn-key)" stroke="#000" stroke-opacity=".75" stroke-width=".8"/>
    <circle cx="37" cy="80" r="5.4" fill="#141312" stroke="#efe4d2" stroke-opacity=".14" stroke-width=".6"/>
    <path d="M28 72.5 A12 12 0 0 1 46 72.5" fill="none" stroke="#efe4d2" stroke-opacity=".2" stroke-width=".8"/>
    ${keypad()}
    <rect x="30" y="150" width="14" height="2" rx="1" fill="#000" fill-opacity=".6"/>`;
}

export function burnerSVG({ id = 'bn', price = '$600' } = {}) {
  const W = 360;
  const H = 230;
  let planks = ''; // counter planks: lines bunch up toward the back (oblique view)
  for (let i = 1; i < 9; i++) {
    const y = 34 + (i / 9) ** 1.6 * 200;
    planks += `<path d="M0 ${y.toFixed(1)}H${W}" stroke="#000" stroke-opacity=".55" stroke-width="1"/><path d="M0 ${(y + 1).toFixed(1)}H${W}" stroke="#efe4d2" stroke-opacity=".025" stroke-width="1"/>`;
  }
  let grain = '';
  for (let i = 0; i < 26; i++) {
    const y = 40 + ((i * 37) % 190);
    const x = (i * 71) % W;
    grain += `<path d="M${x} ${y} q 40 ${((i % 3) - 1) * 1.6} 90 0" fill="none" stroke="#efe4d2" stroke-opacity=".018" stroke-width=".8"/>`;
  }
  return `<svg class="burner-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="A dead burner phone on a pawn-shop counter, a ticket tied to it">
  <defs>
    <linearGradient id="${id}-counter" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#090808"/><stop offset=".25" stop-color="#121010"/><stop offset="1" stop-color="#1a1716"/></linearGradient>
    <radialGradient id="${id}-pool" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#f1e5cf" stop-opacity=".26"/><stop offset=".45" stop-color="#f1e5cf" stop-opacity=".09"/><stop offset="1" stop-color="#f1e5cf" stop-opacity="0"/></radialGradient>
    <radialGradient id="${id}-vig" cx=".5" cy=".55" r=".72"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient>
    <linearGradient id="bn-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#34302d"/><stop offset=".45" stop-color="#1d1b1a"/><stop offset="1" stop-color="#0e0d0c"/></linearGradient>
    <linearGradient id="bn-edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#efe4d2" stop-opacity=".45"/><stop offset=".5" stop-color="#efe4d2" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>
    <linearGradient id="bn-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#151413"/><stop offset=".5" stop-color="#070707"/><stop offset="1" stop-color="#020202"/></linearGradient>
    <linearGradient id="bn-key" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2826"/><stop offset="1" stop-color="#141312"/></linearGradient>
    <linearGradient id="${id}-side" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c0b0b"/><stop offset="1" stop-color="#020202"/></linearGradient>
    <linearGradient id="${id}-ticket" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d8c9ad"/><stop offset="1" stop-color="#a99779"/></linearGradient>
    <radialGradient id="${id}-ember" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd9d2"/><stop offset=".35" stop-color="#ff3b4a"/><stop offset="1" stop-color="#ff3b4a" stop-opacity="0"/></radialGradient>
    <radialGradient id="${id}-tray" cx=".5" cy=".4" r=".6"><stop offset="0" stop-color="#2a2725"/><stop offset=".7" stop-color="#121110"/><stop offset="1" stop-color="#050505"/></radialGradient>
    <filter id="${id}-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="${id}-soft2" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2"/></filter>
    <filter id="${id}-smoke" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#${id}-counter)"/>
  <rect width="${W}" height="34" fill="#050505"/>
  <path d="M0 34H${W}" stroke="#efe4d2" stroke-opacity=".08"/>
  ${planks}${grain}
  <ellipse cx="170" cy="128" rx="200" ry="95" fill="url(#${id}-pool)"/>
  <g transform="translate(78 168)">
    <ellipse cx="0" cy="4" rx="13" ry="5.5" fill="#000" fill-opacity=".6" filter="url(#${id}-soft2)"/>
    <ellipse cx="0" cy="2" rx="11" ry="4.6" fill="#3a3633"/><ellipse cx="0" cy="0" rx="11" ry="4.6" fill="#6d6660"/><ellipse cx="0" cy="0" rx="8" ry="3.2" fill="none" stroke="#efe4d2" stroke-opacity=".2"/>
    <ellipse cx="17" cy="9" rx="11" ry="4.6" fill="#2e2b29"/><ellipse cx="17" cy="7" rx="11" ry="4.6" fill="#5a544f"/>
  </g>
  <g transform="translate(150 70) matrix(.93 .2 -.52 .5 0 0)">
    <rect x="11" y="20" width="74" height="160" rx="15" fill="#000" fill-opacity=".85" filter="url(#${id}-soft)"/>
    <rect x="5.5" y="9.8" width="74" height="160" rx="15" fill="url(#${id}-side)"/>
    <rect x="5.5" y="9.8" width="74" height="160" rx="15" fill="none" stroke="#efe4d2" stroke-opacity=".08"/>
    ${phoneTop()}
    <circle cx="62" cy="8" r="2" fill="#000"/>
  </g>
  <path d="M203 86 C 214 74, 232 70, 246 78" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="1.2" transform="translate(1 4)"/>
  <path d="M203 86 C 214 74, 232 70, 246 78" fill="none" stroke="#b9ab93" stroke-opacity=".8" stroke-width="1.1"/>
  <g transform="translate(244 58) rotate(14)">
    <rect x="3" y="5" width="64" height="38" rx="3" fill="#000" fill-opacity=".55" filter="url(#${id}-soft2)"/>
    <path d="M0 4 L8 0 H62 a3 3 0 0 1 3 3 V35 a3 3 0 0 1 -3 3 H8 L0 34 Z" fill="url(#${id}-ticket)"/>
    <circle cx="7" cy="19" r="2.4" fill="#1a1716"/>
    <path d="M14 9H58M14 30H58" stroke="#5c5142" stroke-opacity=".5" stroke-width=".6"/>
    <text x="16" y="17" font-family="Special Elite, Courier New, monospace" font-size="6.2" fill="#3b3226" letter-spacing=".6">No. 1931</text>
    <text x="15" y="28.5" font-family="Special Elite, Courier New, monospace" font-size="11.5" fill="#1d1712">${price}</text>
  </g>
  <g transform="translate(300 156)">
    <ellipse cx="0" cy="10" rx="34" ry="13" fill="#000" fill-opacity=".7" filter="url(#${id}-soft2)"/>
    <ellipse cx="0" cy="4" rx="30" ry="12" fill="#0b0a0a"/>
    <ellipse cx="0" cy="0" rx="30" ry="12" fill="url(#${id}-tray)" stroke="#efe4d2" stroke-opacity=".16" stroke-width=".8"/>
    <ellipse cx="0" cy="1" rx="18" ry="6.5" fill="#070606"/>
    <path d="M-6 -1 L-44 -15" stroke="#d9cfbf" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M-6 -1 L-15 -4.3" stroke="#8b6b4a" stroke-width="3.4" stroke-linecap="round"/>
    <circle cx="-44.5" cy="-15.2" r="6" fill="url(#${id}-ember)"/>
    <circle cx="-44.5" cy="-15.2" r="1.7" fill="#ffd9d2"/>
    <g filter="url(#${id}-smoke)" fill="none" stroke="#efe4d2" stroke-linecap="round">
      <path d="M-46 -20 C -52 -36, -38 -46, -46 -62 S -40 -86, -50 -100" stroke-opacity=".16" stroke-width="2.2"/>
      <path d="M-43 -22 C -36 -38, -50 -52, -40 -70 S -46 -92, -34 -108" stroke-opacity=".09" stroke-width="3"/>
    </g>
  </g>
  <rect width="${W}" height="${H}" fill="url(#${id}-vig)"/>
</svg>`;
}
