# RED LEDGER · Street Tips

While the boss has the game open, the street drops a **tip** every 4-7 minutes: an offer with a burning fuse. Take it
and play one short round (4-9 s) for cash, or, for the Snitch, for heat relief. Let it go, or let the fuse burn out,
and nothing is lost. Ignore every tip and the game is exactly what it was before: a tip never blocks a job, never
costs anything unless taken, and goes away on its own.

Kind id `tip` (`server/game/kinds/tips.js`), feature switch `LIVE.tip` (`shared/play/features.js`, no phone text).
The foundation's rules ([README.md](README.md)) hold throughout; this page says only what Street Tips adds.

**The switch.** With `LIVE.tip` false the street goes quiet at once: no tip spawns, an offer on the street goes on the
next tick, a take or a pass is refused with "Not open yet." (code `not_open`), and the page draws no card, no pill
and no buzz. A round already dealt still finishes and pays (`makeTipKind({ live })` builds the kind with any switch,
for tests).

## 1. The four tips

No tip is a tap-on-cue game (the owner's decision): the NEEDLE and the WHACK stay in the dev drill and the sandbox.

| Kind | Rank | Engine (art) | Card | Take heat | Clean | Perfect | A miss |
|---|---|---|---|---|---|---|---|
| `wallet` Fat Wallet | 0 | LIFT (`coat`: navy, camel or tweed) | Lift it | +2 | the tip's worth | 1.5 × Clean | FUMBLED, +4 heat |
| `engine` Running Engine | 0 | POUR, one bag (`rpm`) | Boost it | +4 | the tip's worth | 1.5 × Clean | FUMBLED, +4 heat |
| `snitch` Snitch in the Window | 1 | SCAN (`tenement`) | Find him | 0 | heat −6 | heat −10, respect | FUMBLED, no heat |
| `monte` Three-Card Monte | 2 | MONTE (`crate`) | Find her | +3 | pot 1 sm | ladder to 4 sm | LOST: the stake |

- **Worth.** A tip's worth is a seeded 1.5-2.5 street minutes (`streetMinute(rank)`), and no tip pays more than
  3.75 street minutes (the cap). Respect is 8 × minutes × the slot factor, on a Clean or a Perfect (the Snitch: on a
  Perfect only).
- **Heat.** Taking a tip adds its take heat at once (the card says so: "Heat +2"). A missed Wallet or Engine adds 4
  more. Closing the stage, a timeout or a late finish is an abandon: FUMBLED with no extra heat (PLAN §3.2). A page
  grades its own round, so a client of its own could forfeit every miss instead of sending it and skip those 4 heat;
  the game's stage always sends what was played, and the take heat is paid either way. The heat a report shows is
  what really went on: near the 100 ceiling a take adds less than its card says (`meta.heatAdded`).
- **County.** Nothing on the street reaches a cell: no tip spawns or can be taken there, and a round taken before a
  bust that is finished from County is an abandon (FUMBLED with no extra heat; a Monte is LOST), the same as a Work It
  round, which stops counting at the cell door.
- **Practice.** The first Wallet, Engine and Snitch are their engine's practice round (softer params, and a try
  never grades below Clean). The Running Engine's one key is a look of the POUR with a practice round of its own
  (`s.plays.seen['pour:rpm']`), so it neither spends nor needs the scale's: Work It's Bag It still opens with its own
  demo. A practice round with no input at all (the wallet never moved, no hold, no window marked) is FUMBLED, with no
  fumble heat: the gift is for trying.
- **The Snitch** spawns only at heat 20 or more, or while laying low, and at most once per 15 minutes. Its relief
  goes through a cap of 20 heat in any rolling hour, counted exactly from `s.tips.cools` (`[[at, heat]]`, the last
  hour's relief; the ledger's `heatRelief` keeps the books and counts too).
- **The Monte.** Taking it spends the stake (0.5 street minute, from the stash then clean money, like any spend).
  Find the red queen to win the first pot (1 street minute, so twice the stake). Then choose: **Walk away** banks the
  pot, **Double it** deals the next level (pot 2, then 4 street minutes; more swaps, less time). A wrong card, no card
  or an abandoned shuffle loses the stake and the pot. The second double banks itself. An unanswered choice walks
  (the foundation's 30 s rule). A boss jailed or laying low since the win cannot sit down for the double: his
  Double it walks with the pot. The game is honest: every swap is in plain sight, and the `?` on the card says so.
- **Crew.** An idle Lookout adds 5 s to every fuse. An idle Dealer slows the Monte shuffle by 10%. An idle Wheelman
  widens the Engine's green band by 200 r/min on each side (72-88 becomes 70-90).

## 2. The spawner

`s.tips = { offer, nextAt, lastKind, n, gap?, snitchAt?, quietAt?, kinds?, times?, cools? }` (public; the view
carries it). `times` holds the spawn times of the last 24 h (at most 40), `cools` the Snitch's relief of the last hour;
both are pruned on every tick.

- Spawns happen only in `housekeeping` with `ctx.present` (the page's `GET /api/state` poll), never on an action or
  the background sweep. Nothing spawns while the tutorial is open, in jail, while a dialogue event is pending, while
  a play or a choice is open, or while an offer waits.
- **The first tip is scripted:** 90 s after the first presence tick past the tutorial, Rosa at The Last Call sends
  the Fat Wallet "The camel coat" (`coat: 'camel'`, the coat on the stage) with a coach line ("Take it, then draw his
  wallet out slow. Crawl when he stirs."). It waits while the boss lays low.
- After that, a seeded gap of 240-420 s, counted from a take, a pass or the burnout. Never the same kind twice in a
  row. Laying low: the Snitch only (taking any other kind is refused, and an offer of another kind goes when the
  boss starts laying low).
- Fuses: Wallet 50 s, Engine 60 s, Snitch 40 s, Monte 60 s. A take up to 1.5 s past the fuse still counts.
- At most 40 tips in any rolling 24 h, counted exactly from `s.tips.times` (the 24 hourly buckets of `s.day` cover
  23-24 h, so they alone would let a few more through as an hour rolls off). At the cap Rosa says the street went
  quiet (a Log line, at most once a day; the client shows it once as a toast).
- A first-ever tip of each kind carries `fresh: true` (the client says "New street tip: NAME").

## 3. Contract

Routes (foundation, README §2):

| Route | Body | Result |
|---|---|---|
| `POST /api/play/start` | `{ kind: 'tip', ref: offerId, reduced? }` | `{ play }` (refused: "That tip is gone.", "Nothing on the street reaches a cell.", "You are laying low. Only the snitch is worth the risk.", the Monte stake's spend refusal, or "Not open yet." with the switch off) |
| `POST /api/play/finish` | `{ id, inputs }` | `{ report }` |
| `POST /api/play/next` | `{ id, choice: 'walk' \| 'again' }` | `{ report }` (walk) or `{ play }` (the double) |
| `POST /api/play/pass` | `{ kind: 'tip', ref: offerId }` | `{}` (refused: "That tip is gone.", or "Not open yet." with the switch off) |
| `POST /api/dev/tip` (dev only) | `{ kind?, fuseS? }` | `{ view }`: with a kind, that tip now (any rank); without, the next tip is due at the next presence poll |

**Offer** (`view.state.tips.offer`): `{ id, kind, name, title, line, move, at, until, minutes, clean, perfect, cap,
respect, heat, coat?, stake?, pots?, relief?, from?, coach?, first?, fresh? }`. Money is whole dollars; `at` and
`until` are server ms. A Fat Wallet's `coat` is the mark's (`TIP_KINDS.wallet.coats`, the same index as its title: the
sailor's navy pea coat, the alderman's camel, the tout's tweed); the round is dealt on it. For a Monte, `clean` is the first pot and `perfect` the top of the ladder; for the Snitch both are 0
and `relief = { clean: 6, perfect: 10 }`.

**Play** (`result.play`): the engine's params plus `skin = { title, icon, art?, hint }` and `meta = { tip, kind,
name, minutes, clean, perfect, cap, respect, heat, heatAdded, stake?, pots?, level?, reduced?, relief? }` (`heat` is
the card's figure, `heatAdded` what the take really added). The Wallet's params are LIFT params with `art: 'coat'`
and the offer's `coat`; the Snitch's SCAN params with `art: 'tenement'`. The Engine's params are POUR params dealt
with `{ bags: 1, art: 'rpm', wheelman }`: one bag with `g: 80`, `tol` from a perfect band of ±3 and a green band of ±8
(±10 with an idle Wheelman, role `driver`) around 80, and `spill` at 92 (`shared/play/pour.js rpmParams`, re-exported
by tips.js; Work It's Spark the Wires deals the same reading).

**Inputs:** Wallet `{ path: [[t, p 0..1000]] }`; Engine `{ holds: [[downMs, upMs]] }`; Snitch `{ taps: [[t, w]] }`;
Monte `{ pick: 0..2, at }` or `{}`. A practice round never grades below GOOD, so the kind tells "did nothing" (a
FUMBLED, no heat) from "tried" itself: a LIFT whose wallet never moved (mark `still`), a POUR with no hold, a SCAN
with no window marked.

**Reports** (`result.report`, effects with `k` in cash, heat, respect; zero effects are left out):

| Kind | Grade | Stamp | Effects / extra |
|---|---|---|---|
| Wallet, Engine | `PERFECT` / `CLEAN` | `PERFECT` / `LIFTED` or `BOOSTED` | cash, heat (the take), respect; `rankUp?` |
| Snitch | `PERFECT` / `CLEAN` | `PERFECT` / `SPOOKED` | heat −relief, respect (Perfect); `relief`, `rankUp?` |
| Wallet, Engine, Snitch | `FUMBLED` | `FUMBLED` | heat (take + fumble) |
| Monte win | `WON` | `WON` | `pot`, `next: { options: ['walk', 'again'], pot, double }` (no effects yet) |
| Monte walk / top level | `WON` | `BANKED` / `WON` | cash +pot, respect; `pot` |
| Monte loss | `LOST` | `LOST` | cash −stake; `pot` (what was on the table) |

## 4. Engines

**LIFT** (`shared/play/lift.js`, README, LIFT). A close-up of the mark's coat in an evening crowd: draw the wallet out
at his pace, never faster, and ease off to a crawl when he stirs. Clear with little attention is PERFECT, a brisk
draw that still comes out GOOD, a rush or a yank that turns him (or a draw so slow he walks) a MISS. 7.5 s.

**SCAN** (`shared/play/scan.js`, README, SCAN). A tenement facade across the street through field glasses: find the
man on the phone with notes on the sill and his eyes on the car, and hold the sights on his window to mark him. Within
par with no wrong window is PERFECT; after par, or after one wrong window, GOOD; two wrong windows or never found, a
MISS. 6.5 s.

**MONTE** (`shared/play/monte.js`). Three cards; the red queen shows face up for 700 ms, turns, and is shuffled:
5-8 swaps in 3 s, then 7-10 in 2.6 s, then 9-12 in 2.2 s (×1.1 with a Dealer, never more than ×1.5). The pick opens
150 ms after the shuffle and stays open 4 s. The queen is PERFECT, anything else a MISS. The queen's place follows
from the public params, exactly as it does for a sharp eye at a real table.

**The Running Engine** is the POUR (`shared/play/pour.js`) read as a tachometer: r/min = 8,000 × fill ÷ target, so
the gauge sits on 8,000 when the pour would be on its line. Hold the key, let go so it settles in the green before the
9,200 alarm.

## 5. On the page

Renderers (`public/js/play/engines/`): `lift.js` (the coat), `scan.js` (the facade), `monte.js` (the crate, three
cards, a pad of three, keys 1-3; on a miss the queen is shown; on an upright phone the console is the crate's lid,
filling the height under the hint, with the three keys lying on it as card backs like the crate's, as large as the
console lets them: dim through the shuffle, glowing once the pick is open, raised when picked), and `pour-rpm.js` (the tachometer, a 96 px key in
the thumb zone, Space; `pour.js` hands it any round with art `rpm`). The stage's `LOOKS` has `pour.rpm`,
`lift.coat`, `scan.tenement` and `monte.crate`. Sounds are only the existing sfx names (tap, key, knock, deny, coins, cash,
carriage, sting, buzz, open, close).

Client hooks (`public/js/play/kinds/tips.js`, through `kinds/index.js` only):

- `railCards(view, now)`: one card `{ key: 'tip-ID', html, ready: true, order: -1 }` while the offer is live: a fuse
  ring round the kind's medal (Rosa's portrait for the scripted one), the move and the heat, the title, the stakes
  (Clean and Perfect, Heat −6 and −10, or Stake and Win with a `?`), **Take it** (`data-act="tip-take"`) and **Let it
  go** (`data-act="tip-pass"`, a 250 ms crumple first). The fuse trembles in its last 10 s; a burnt card crumples
  and leaves without waiting for the next poll. Narrow rails (under 300 px) get a compact card (the tip's name on two
  lines if it needs them); on phones both buttons are 44 px high with 8 px between them. On a desk's rail (640 px and up) the card is one row with the two
  buttons side by side on its right edge, like every other card in the rail; on the full-width rail of Operations
  (900 px and up) the tip's own line (Rosa's, or the street's) fills the middle, set off by a hairline, so the card
  reads as one ticket. Off a desk an ordinary tip's line stays hidden. The `?` keeps a 12 px halo of tap area around it.
- A card that lands on a poll does not shove the page under the player's finger: the rail it opens slides open
  (260 ms, none under reduced motion), and the card ignores taps for its first 600 ms. While Take it is on its way,
  Let it go is disabled, and taking or passing clears the tip's own toasts (arrival, the `?`) so none sit over the
  stage.
- `pocketPill(view, now, { route })`: a 44 px pill beside the phone (`data-act="tip-open"`) with the fuse ring and a
  small tag under it (the clean take, the stake, or "Heat −10"), off Operations, the Hideout and the phone, and never
  while quiet. On phones the page gets room at its foot so the pill never covers the last row, and toasts stack above
  the pill. A boss with no burner yet has the dead handset's $600 ticket just under the pill: there the pill steps
  up and wears its tag on top, so the two price tags never touch. Tapping it opens
  Operations, scrolls to the card and focuses Take it.
- `stage(meta)`: the kicker "Street tip · NAME" and the stakes bar; for a Monte, the level ("First hand", "Double",
  "Second double"), the pot ladder, and the choice labels "Walk away · bank $X" and "Double it". Amounts shown side by
  side (the ladder, Clean and Perfect on the card and over the stage, Stake and Win) keep one format: exact dollars,
  or all short (`$27.4K › $54.8K › $109.5K`) once one of them reaches $100K. `given`: what giving the round up (the ×,
  Esc, before it is over) costs, said in a toast once the sheet is gone, the same way as Work It's: "Tip given up. The
  heat stays on you." (no heat added: "Tip given up."; the Snitch: "Tip given up. The snitch keeps his window."); a
  Monte: "You walked from the crate mid-shuffle. The stake stays on it." (after a double: "The stake and the $X pot
  stay on it.").
- `onReport`: a red edge flash on FUMBLED or LOST. On a Monte win, closing the stage on the choice (the ×, Esc) is
  the walk: the client sends `next` with `walk` at once and says so ("Walked away from the crate: $X into the
  stash."), instead of leaving the server to walk it quietly later. `stamps`: CLEAN, FUMBLED, WON, LOST.
- While the stage is up, toasts let taps through to it (`pointer-events: none`), so a toast can never eat a tap on
  the pad.
- On a new offer: one buzz (sfx `buzz`, the pocket shakes, a short vibration only after the page has had a tap), and
  never twice for the same tip, a reload included (`localStorage['rl.tips.seen']`, the last 24 offers).

**Waiting its turn.** A tip that lands while a modal holds the screen (an operation report, a squeeze being held in
it, the stage, a dialogue or a sheet) makes no buzz, shake or toast over it, and its pill steps aside (`.has-modal`).
They come 250 ms after the last modal closes, once the director has opened whatever it had queued next; a tip whose
fuse burnt out meanwhile never buzzes. The server spawns as usual: an open squeeze is no stage play, so it never holds
a tip back, and taking a tip never forfeits a squeeze (`test/tips.test.js`, "Street Tips and The Squeeze together").

**The quiet switch** (`public/js/play/tips-quiet.js`, `localStorage['rl.tips'] = { quiet }`): in the Dossier's
settings ("Street tips") and in the phone's Settings app ("Street tips: quiet"). Quiet means no buzz and no pill;
the card still shows on Operations and in the Hideout. Both switches stay in step.

## 6. Settled for the package

- The Engine's perfect band is 77-83 (±3 around 80) and its green 72-88, from `rpmParams`, not the POUR's default
  tolerances; the alarm is at 92.
- Rosa's first line arrives as the card's own line plus a toast, not as a phone text (Street Tips has no phone text).
- A Monte never deals a practice round: the stake is real from the first hand.
- A missed Snitch adds no heat (only the Wallet and the Engine fumble loudly).
- The relief cap is per rolling hour (`s.tips.cools`), and the daily cap per rolling 24 h (`s.tips.times`).
- The Monte's walk stamps BANKED, a top-level win WON.
- The pill also hides in the Hideout, where the card is on screen.

## 7. Tests

`test/tips.test.js`: the spawner (presence only, the scripted first tip, gaps, never twice in a row, laying low, the
Snitch's heat and spacing, the daily cap and Rosa's line, jail and events), every report shape, the Monte ladder and
its choice, the Engine's bands, the dev helper, `copyCheck` over every server and client string, and the client
hooks (card, pill, quiet, stage labels, stamps and their sounds, the two switches). `test/play-engines.test.js`
covers MONTE with every other engine, `test/play-lift-scan.test.js` the LIFT and the SCAN, and
`test/plays-together.test.js` the tips with the other four features (no tip deals a tap-on-cue round, the Wallet's
coats and cap, County).
