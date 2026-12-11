// Routing tables with no browser or /shared dependencies (main.js uses them; test/routes.test.js pins them).
/**
 * Old addresses keep working: the phone once held Jobs, Crew, Fronts and The Ledger, and before that the Street had its
 * own tab. (The Black Market is a phone app again, #/phone/market, as well as the Business page, #/market.) Their hashes are rewritten (with their params) to where each page lives now. Returns the
 * new hash, or null when the path is current. Before the burner a phone hash shows the "No phone" screen and keeps
 * the URL, so a deep link (#/phone/recruits) survives the purchase.
 * Recruiting has two doors: the Crew page's Recruit tab (#/crew/recruit, where links from the pages lead) and the
 * phone's Recruits app (#/phone/recruits, where links inside the phone lead). An old phone address for it
 * (#/phone/crew/recruit) stays in the phone.
 */
export function aliasOf(parts) {
  const [name, ...rest] = parts;
  const tail = (list) => (list.length ? `/${list.map(encodeURIComponent).join('/')}` : '');
  switch (name) {
    case 'street': return '#/ops/street';
    case 'business': return '#/fronts';
    case 'crew': // the Roster (#/crew) and the Recruit tab (#/crew/recruit)
      if (rest[0] === 'recruit') return rest.length > 1 ? '#/crew/recruit' : null;
      if (rest[0] === 'recruits') return '#/crew/recruit';
      return rest.length ? '#/crew' : null;
    case 'recruit': case 'recruits': return '#/crew/recruit';
    case 'player': return rest[0] ? null : '#/ledger';
    case 'phone': {
      const [app, ...sub] = rest;
      switch (app) {
        case 'jobs': return `#/ops${tail(sub.slice(0, 1))}`;
        case 'crew': return sub[0] === 'recruit' ? '#/phone/recruits' : '#/crew';
        case 'fronts': return '#/fronts';
        case 'market': return sub.length ? '#/phone/market' : null; // the Black Market app
        case 'ledger': return sub[0] ? `#/player${tail(sub.slice(0, 1))}` : '#/ledger';
        default: return null;
      }
    }
    default: return null;
  }
}

/**
 * Where a phone text's button leads (shared/content.js PHONE_TEXTS `app`, and `cat` for a racket on Operations). The
 * texts are read inside the phone, so the Black Market opens as the phone's app.
 */
export function textHref(app, cat = '') {
  switch (app) {
    case 'ops': case 'jobs': return cat ? `#/ops/${encodeURIComponent(cat)}` : '#/ops';
    case 'crew': return '#/crew';
    case 'fronts': return '#/fronts';
    case 'ledger': return '#/ledger';
    case 'market': case 'recruits': case 'msgs': case 'wire': case 'contacts': case 'settings': return `#/phone/${app}`;
    default: return '';
  }
}
