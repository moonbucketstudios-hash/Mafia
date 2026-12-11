// The words and looks of the SORT and DIAL rounds (docs/plays/work.md), shared so the server and the stage agree on
// every card: shared/play/sort.js deals cards that point into these tables (a tell id and a line number), the stage
// draws them (public/js/play/engines/sort.js, dial.js), and every string here runs through copyCheck in
// test/play-sort-dial.test.js. Pure data, public like everything under shared/.
//
// Two SORT decks and the DIAL's look:
// - 'crates' (Check the Crates, Arms): load good iron; kick back a gun with its serial still on it (an armory tag
//   hangs off it), rust on the metal, or a cracked stock or grip.
// - 'door' (Work the Door, Nightlife, the Paradise Lounge): let paying guests in; turn away the morals-squad cop (a
//   badge under the coat), the Herald's photographer (a press camera), the Vescari spotter (a single rose on the
//   lapel) and the man on Roxie's list (her pinned note with a cross on it). The cards are only men at the door:
//   adult guests in their good clothes and the men the door keeps out. The women who work at the Lounge are never on a
//   card: the door is what keeps them safe.
// - 'dial' (Crack the Dial, Heists): three numbers from the inside man, one dial, lift on each number.

/** A SORT deck: what the stage calls the two moves, and the lines on its cards. */
export const SORT_DECKS = Object.freeze({
  crates: Object.freeze({
    id: 'crates',
    racket: 'arms',
    title: 'Check the Crates',
    icon: 'wooden-crate',
    kicker: 'Arms',
    hint: 'Swipe right to load good iron, left to kick back the bad',
    unit: 'Crate',
    yes: 'Load', // swipe right (in)
    no: 'Kick back', // swipe left (out)
    stampIn: 'Loaded',
    stampOut: 'Kicked back',
    /** Words painted on the cards' art: a crate's lot, its stencil, the armory tag on a gun with its serial. */
    words: Object.freeze({ lot: 'Lot', stencil: 'Port Carmine · Machine parts', tag: 'Armory', tagNo: 'No' }),
    /** The guns in the crates: every one has wood (a stock or grip) and metal, so any tell can land on any of them. */
    items: Object.freeze(['tommy', 'rifle', 'pistol', 'shotgun']),
    good: Object.freeze([
      'Serial filed smooth, oiled, wrapped in wax paper. Load.',
      'Numbers ground off clean. Action like butter. Load.',
      'Straight from the boat, no marks on it. Load.',
      'Clean bore, tight action, no story. Load.',
      'Wrapped in an army blanket, not a scratch. Load.',
      'Bolt shuts like a bank vault. Load.',
      'Smells of gun oil and nothing else. Load.',
      'Walnut and blued steel, serial gone. Load.'
    ]),
    tells: Object.freeze({
      tag: Object.freeze({
        label: 'Serial on it',
        lines: Object.freeze([
          'Armory tag still on the guard. Traceable. Back.',
          'Serial bright as a badge. Kick it back.',
          'Numbers on it a cop could read. Back.',
          'Inventory tag from the depot. Kick it back.'
        ])
      }),
      rust: Object.freeze({
        label: 'Rust',
        lines: Object.freeze([
          'Rust in the action. It would jam. Back.',
          'Sat a month in a wet hold. Kick it back.',
          'Pitted barrel, orange bloom. Back.',
          'Rust on the metal. Nobody pays for that. Back.'
        ])
      }),
      crack: Object.freeze({
        label: 'Cracked stock',
        lines: Object.freeze([
          'Stock split down the grain. Kick it back.',
          'Cracked wood. It would fold on the first shot. Back.',
          'Somebody used it as a hammer. Back.',
          'Hairline in the wood, wider by Friday. Back.'
        ])
      })
    })
  }),
  door: Object.freeze({
    id: 'door',
    racket: 'vice',
    nightlife: true,
    title: 'Work the Door',
    icon: 'door-watcher',
    kicker: 'Nightlife',
    hint: 'Swipe right to let a guest in. Swipe left on trouble',
    unit: 'Guest',
    yes: 'Let in',
    no: 'Turn away',
    stampIn: 'In',
    stampOut: 'Out',
    /** Words painted on the cards' art: the club's name on every card and its neon, and the name on the pinned note. */
    words: Object.freeze({ club: 'Paradise Lounge', sign: 'Paradise', note: 'Roxie' }),
    good: Object.freeze([
      'Dock foreman, payday, tips the band. In.',
      'Salesman from out of town, new money, old suit. In.',
      'Regular. Pays cash, minds his manners. In.',
      'Bank clerk, Friday wages, tips the coat check. In.',
      'Bandleader\'s brother. Drinks rye, pays his tab. In.',
      'Councilman, hat low, wallet open. In.',
      'Sailor on shore leave, sober and polite. In.',
      'Shipping agent, pays the cover twice. In.',
      'Won at the track, buying rounds for the bar. In.'
    ]),
    tells: Object.freeze({
      badge: Object.freeze({
        label: 'Morals Squad',
        lines: Object.freeze([
          'New shoes, no ring, drinking club soda. Cop.',
          'A badge under the coat. Morals Squad.',
          'Asks too much about the back room. Cop.',
          'Paid in exact change and wrote it down. Cop.'
        ])
      }),
      camera: Object.freeze({
        label: 'The Herald',
        lines: Object.freeze([
          'Press camera under his coat. Herald.',
          'Flashbulbs in his pocket. The Herald sent him.',
          'Ink on his cuffs, a camera on a strap. Herald.',
          'Wants the names inside for Sunday. Herald.'
        ])
      }),
      rose: Object.freeze({
        label: 'Vescari',
        lines: Object.freeze([
          'A single red rose on his lapel. Vescari.',
          'Counts the exits, not the drinks. Vescari.',
          'Rose pin, cold smile. Vescari\'s man.',
          'Old money suit, brass knuckles. Vescari spotter.'
        ])
      }),
      list: Object.freeze({
        label: 'Roxie\'s list',
        lines: Object.freeze([
          'Top line of Roxie\'s list. Out.',
          'Roxie barred him in the spring. He knows why. Out.',
          'Roxie never forgets a face. Neither do you. Out.',
          'Roxie said if he shows, he walks. Out.'
        ])
      })
    })
  })
});

/** The verdict a card's line ends on ("Load.", "Kick it back.", "In.", "Out."): the practice round's teaching word. */
const VERDICT = /\s+(?:Load|Back|Kick it back|In|Out)\.$/;

/**
 * The line on a card (a tell's line, or a good one): in full on a practice round, which teaches what each kind of
 * card gets; after that without its closing verdict, so the art and the words are the read, not the last word.
 */
export function cardLine(deck, card, { practice = false } = {}) {
  const line = deck.tells[card.t]?.lines[card.c] ?? deck.good[card.c] ?? '';
  return practice ? line : line.replace(VERDICT, '');
}

/** The SORT deck ids, in the order the sandbox lists them. */
export const DECK_IDS = Object.freeze(Object.keys(SORT_DECKS));

/** The DIAL's look and words. */
export const DIAL_LOOK = Object.freeze({
  id: 'dial',
  racket: 'heists',
  title: 'Crack the Dial',
  icon: 'combination-lock',
  kicker: 'Heists',
  hint: 'Turn the dial to each number and lift on it',
  short: 'Turn, then lift on the number', // the hint where the thumb zone is too short for the whole line
  slip: 'From the inside man',
  plate: 'Carmine Trust & Safe Co.',
  hud: 'Number',
  keys: 'Arrow keys turn · Enter sets',
  marks: Object.freeze({ perfect: 'Dead on', good: 'One off', close: 'Two off', miss: 'Missed', easy: 'Easy, one at a time', demo: 'Lift on it' })
});

/** The words a SORT round shows as cards go (the stage's callouts), the pad's swipe cue and the practice demo's word. */
export const SORT_CALLS = Object.freeze({
  right: 'Right',
  wrong: 'Wrong',
  early: 'Too quick',
  slow: 'Too slow',
  order: 'Wrong card',
  swipe: 'Swipe the card',
  demo: 'Like that'
});

/**
 * The stage's default looks for the two engines, by art (public/js/play/stage.js LOOKS): a sort round's params carry
 * art 'crates' or 'door', a dial round's 'dial'. A kind's skin can still put its own title on top.
 */
export const SORT_LOOKS = Object.freeze(Object.fromEntries(DECK_IDS.map((id) => [id, Object.freeze({ title: SORT_DECKS[id].title, icon: SORT_DECKS[id].icon, hint: SORT_DECKS[id].hint })])));
export const DIAL_LOOKS = Object.freeze({ dial: Object.freeze({ title: DIAL_LOOK.title, icon: DIAL_LOOK.icon, hint: DIAL_LOOK.hint }) });
