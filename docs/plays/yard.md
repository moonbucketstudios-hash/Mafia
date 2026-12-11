# RED LEDGER · Do Your Time

Jail is no longer dead air. While the boss sits in County, the jail banner (Operations, and at the top of the
Hideout) and the HUD jail chip's dialog get a **Do your time** row with two moves:

- **Make your call** (engine ROTARY): dial Ferro's number from memory on the inmate phone. CONNECTED cuts 20% of the
  time left and of the bail (35% with a Lawyer on the crew).
- **Slip an envelope** (engine GUARD): slide an envelope across the visiting table while the guard looks away.
  SLIPPED cuts 30% of the time left (bail shrinks with it); CAUGHT adds 15%, once per sentence.

Ignoring it is exactly the game as it was: nothing happens unless the boss presses one of the two buttons, and no cash
is ever created. The kind is `yard` (`server/game/kinds/yard.js`); the rules are shared by the server and the page in
`shared/play/yard.js`; the jail terms are `server/game/jail.js`. Content: a jail, a phone call and a bribe envelope.
No prison violence, abuse or sexual content; the guard is just a guard.

## 1. The rules (`shared/play/yard.js`)

```js
YARD = {
  call: { frac: 0.2, lawyerFrac: 0.35, minLeftMs: 30_000, max: 1 },
  env:  { frac: 0.3, minLeftMs: 45_000, max: 1, longMax: 2, longMs: 300_000 },
  caughtFrac: 0.15,  // CAUGHT adds this share of the time left, once per sentence
  cap: 0.5,          // the most one sentence can be cut, all cuts together
  floorMs: 5000      // nothing releases the boss sooner than 5 s from now
}
```

- **One call per sentence**, with at least 30 s left.
- **One envelope per sentence, two when the sentence is long** (it runs 5 min or more, since → until; a cut that takes
  it under 5 min does not take the second envelope away: `yard.long` remembers it). At least 45 s left.
- **The envelope comes with the second sentence.** On the boss's very first term (`yard.first`) the row shows the
  call only (on a wide banner it keeps the width it has beside the envelope, half the row).
- **Spent the moment it starts.** `start` counts the attempt on the term before it deals the play; a forfeit, an
  expiry or a late finish does not give it back.
- **Cuts compound and stop at half.** 20% then 30% is 44% in all; the cut that would pass 50% is trimmed to land on
  it exactly (`cappedFrac`, `addCut`), and from then on both buttons say "That is all the time this sentence will
  give." A catch is not a cut: it does not count toward the cap.
- **The count lives on the term** (`s.jail.yard`), so a second bust that merges into a running term keeps it (no free
  second call); a fresh term starts over.
- **A play belongs to its sentence.** `start` keeps the term's identity (`s.jail.term`, `termOf`) in the play's hidden
  record; a finish that finds the boss out, or serving another sentence (bail while dialling, then a fresh charge), is
  refused with "You are already out." and moves nothing. The new sentence keeps its own call and envelope.
- **The sirens come first.** While The Getaway has a chase on the books (`sirensOn`: on offer with its fuse burning,
  or running), neither move starts: a cut made on the bust's time while a getaway can still give that time back would
  be given back twice. Hands up, the fuse, or the chase landing opens them again at once. A play that was already
  open when the bust landed still finishes; The Getaway then gives back only what is left of the bust's time after
  that cut (chase.md §4).

`yardOptions(s, now)` → `null` when free, else `{ left, cut, capped, lawyer, call: Option, env: Option }` with
`Option = { ref, used, max, frac, ok, show?, code?, why? }`, plus `sirens` (a chase is on the books). The page draws
the row from it and the server refuses a start with the same `why` and `code`:

| code | why (both sides) |
|---|---|
| `first` | The envelope comes with your next sentence. |
| `used` | You made your call. One per sentence. / No more envelopes this sentence. |
| `capped` | That is all the time this sentence will give. |
| `chase` | The sirens come first. |
| `short` | Not worth it with under 30 seconds to go. (45 for the envelope) |

The kind also refuses `bad_ref` ("Pick the call or the envelope.") and `not_jailed` ("You are not in jail."). The
feature switch is `LIVE.yard` in `shared/play/features.js` (on): with it off the kind refuses every start with
"Not open yet." (`not_open`) and the page shows nothing.

## 2. The term (`server/game/jail.js`, `docs/CONTRACT.md` "Jail terms")

`s.jail = { since, until, bail, reason, yard, term }`, with
`yard = { call, env, cut (0..0.5), caught, first, long }` (`freshYard`, `yardOf`) and `term` the sentence's identity
(the `since` of the fresh term it began as; `termOf(jail)` reads `since` for a term from before identities).

- `imposeJail` keeps `yardOf(running)` and `termOf(running)` when a term merges into a running one, and starts a
  fresh term at `freshYard({ first })` with `term: now`, `first` when `stats.jailSeconds` was 0 (the boss's very first
  term).
- **Migration:** a term from before Do Your Time has no `yard`; `yardOf` reads it as a fresh sentence that is not
  the first (both moves offered), and the first start writes the count. Nothing runs at load.
- `shortenJail(s, now, frac)`: `newUntil = max(now + 5 s, now + left × (1 − frac))`, never later than it was;
  `bail × (newUntil − since) / (until − since)`, so `bailCost` at `now` drops by the same share;
  `stats.jailSeconds` drops by the seconds cut. → `{ until, ms (≤ 0), bail (≤ 0) }`.
- `lengthenJail(s, now, frac)`: the mirror image, `newUntil = now + left × (1 + frac)` exactly (the 5 s floor is
  for cuts only), never sooner. → `{ until, ms (≥ 0), bail (≥ 0) }`.
- `shortenJailBy(s, now, ms)` / `lengthenJailBy(s, now, ms)`: the same by a length of time; `jailLeft(s, now)`.
- `releaseJailBy(s, now, ms)`: gives `ms` back in full with no floor; when that covers the rest of the stay the boss
  walks (`s.jail = null`). → `{ until (0 once free), ms (≤ 0), bail (≤ 0) }`.
- The Getaway moves the sentence only through these: `lengthenJailBy` for the penalty of running, `releaseJailBy`
  for what WINGED and GOT AWAY give back. A GOT AWAY that puts back the term from before the bust keeps what was
  used of this count on it (a wrong number during the sirens stays made).
- All of them do nothing (and return zeros) when the boss is not in jail.

## 3. The API

`POST /api/play/start { kind: 'yard', ref: 'call' | 'envelope' }` → `{ view, result: { play } }`, the play's
`engine` `rotary` or `guard`, `skin: null`. The first round of each engine is a practice round (`isPractice`).

`POST /api/play/finish { id, inputs }` → `{ view, result: { report } }`:

| grade | stamp | effects | line | extra fields |
|---|---|---|---|---|
| `CONNECTED` | Connected | `[{ k: 'jail', v: −ms }, { k: 'bail', v: −$ }]` | "Ferro. Sit tight, the lawyer is on his way." (Lawyer: "Ferro. Sit tight. Your lawyer is already in the judge's chambers.") | `ref, dialled, lawyer, cut` |
| `WRONG_NUMBER` | Wrong number | `[]` | "Wrong number. The guard taps his watch." | `ref, dialled, wrongAt` |
| `SLIPPED` | Slipped | `[{ k: 'jail', v: −ms }, { k: 'bail', v: −$ }]` | "{Span} off. Somebody upstairs likes you." (from the real cut in whole seconds rounded up, as the chip under it counts them: a 59.2 s catch "adds one minute" beside +1:00; from a minute on to the nearest half minute: "A minute and a half off…") | `ref, reachedAt, cut` |
| `CAUGHT` | Caught | first time `[{ k: 'jail', v: +ms }, { k: 'bail', v: +$ }]`, then `[]` | "Caught. The guard pockets the envelope and adds {span} to your sentence." / "Caught again. He keeps the envelope and only shakes his head." | `ref, caughtAt, cut` |
| `MISS` | Visiting over | `[]` | "Visiting hours are over. The envelope goes back in your coat." (time ran out short of the hand) | `ref, cut` |
| `MISS` | Line dead | `[]` | "The line went dead before anyone heard you." (a finish after deadline + 2 s) | `ref` |
| `FORFEIT` | — | `[]` | "You hung up." / "You kept the envelope in your coat." | `ref` |

An expiry (housekeeping, 5 s past the deadline) is a `MISS` with `expired: true` and no effect. A finish when the
boss is already out (bail, or the term ran out), or serving another sentence than the one the play started on, is
refused: "You are already out." Effects with a 0 value are left out. Each cut or catch logs a `jail` line ("One
call to Ferro, and the lawyer is on his way: forty-two seconds off your sentence.").

**The outcome follows the engine's marks, not the band.** A practice round never grades below GOOD (README §5), so
the kind reads `graded.wrongAt === -1` (all seven right) for the call and `graded.marks[0] === 'slipped'` for the
envelope: the practice round is easier, never free. Any fault (`malformed`, `count`, `gap`) on the envelope is CAUGHT;
on the call it is a WRONG_NUMBER.

## 4. ROTARY (`shared/play/rotary.js`)

The number is the 555 exchange and four seeded digits. A paper slip shows it for 1.5 s after GO (practice: 2.5 s,
and it stays scratched on the wall, `params.pin`), then it is gone. Digit n (1-9, 0 as 10) travels n × 30° from its
hole to the finger stop at four o'clock; a release past 80% of that counts; the wheel springs back at ten holes a
second (`(d || 10) × 100` ms) and the next digit cannot start until it is back.

- Params: `{ v, digits, showMs, pin, stepDeg: 30, countAt: 0.8, returnPerStepMs: 100, dragMinMs: 250, limitMs
  (25 s; practice 30 s), practice }`.
- Inputs: `{ digits: [{ d: 0..9, at }] }`, `at` = the release in ms from GO, at most 7, at least 350 ms apart.
- `earliestAt(params, prev) = (prev ? prev.at + returnMs(prev.d) : showMs) + 250`. A digit sooner than that makes
  the inputs impossible (fault `gap`, the worst grade). `floorMs` is the ideal dial's last release.
- `grade` → `{ ok, parts (1 per right digit), marks, dialled, wrongAt (first wrong position, or -1), score, grade }`.
  All seven right is PERFECT; anything less, a missing digit or one after the limit is a MISS.

The stage (`public/js/play/engines/rotary.js`): the steel inmate phone on a cinderblock wall with a red Dymo strip of
the seven slots; on the thumb, the black bakelite wheel (neutral greys, bone-ringed holes, chrome finger stop), the
holes 48 units across (44 px or more on a phone, 375x667 included, and on a tall desk). The finger goes into a hole
and drags the wheel round (pointer capture; a drag that jumps more than 100° is ignored); a clack and sparks at the
stop; the wheel ticks back ('key' per hole). A finger put in the next hole while the wheel is still springing home is
kept: the hole shows a ring and a short buzz, and the finger catches the hole the moment the wheel is free (a key
press waits the same way), so a quick dialer never loses a digit to the spring. Keys 0-9 dial on a desk. Practice refuses a wrong hole with a 'deny' and a ghost finger pulls the first
digit before GO. A wrong digit ends the call at once ("Wrong number", a shake); seven right ring twice ('buzz') and
"Somebody picks up". On CONNECTED the result shows Ferro's portrait and types his line (`dialogue.js` typewriter).

## 5. GUARD (`shared/play/guard.js`)

Slide the envelope 280 px across the felt to the visitor's hand. The guard starts looking away, then turns back and
forth on a seeded schedule (away 0.9-2.0 s, watching 0.8-1.6 s); his keys jingle 400 ms before he turns to look, and
he gives 150 ms of grace when he turns. Moving more than 3 px within any 100 ms while he watches is caught. The felt
drags: the envelope never moves faster than 0.15 px/ms, so the crossing takes two or three looks away. 12 s limit.

- Params: `{ v, track: 280, speed: 0.15, tellMs: 400, graceMs: 150, still: 3, stillMs: 100, maxStep: 60, slack: 4,
  limitMs: 12_000, practice, watches: [{ a, b }] }` (practice: looks away 1.3× longer, looks 0.8× shorter, and he
  never catches).
- Inputs: `{ path: [[t, x], …] }`, x = 0-280 at t ms from GO, at most 300 samples, t increasing and ≥ 30 ms apart;
  straight lines between samples. A step over 60 px, faster than the felt, or off the table is `malformed`.
- `grade` → `{ ok, parts: [score], marks: ['slipped' | 'caught' | 'short'], caught, caughtAt, reachedAt, x, score,
  grade }`. Helpers: `watchAt`, `nextWatch`, `xAt`, `reachedAt`, `caughtAt(params, path, until)`, `pathFault`.

The stage (`public/js/play/engines/guard.js`): the visiting room, the guard's wire-glass window with an eye medallion
that lights while he watches, the keys, the red wood table with a felt groove, the visitor's hand. **Hold to slide**:
a finger held anywhere on the play area (or Space / → on a desk) slides the envelope at the felt's pace; lifting it
stops the envelope dead. A resting thumb never twitches it and no stroke is thrown away. The thumb zone is the hint
and a big red SLIDE plate (like POUR's HOLD) and nothing else: one word per surface. The plate says what the thumb
should do, HOLD "to slide" while he looks away, LET GO "he turns" from the keys' jingle (the plate dims, its lamp goes
red) and LET GO "he is looking" while he watches (dark, pulsing if it is still held); its chevrons march while the
envelope moves and a hairline along its foot shows how far it has gone. The art says FREEZE while he looks and is the
only picture of the envelope (no second track under the thumb, no HUD line). Each state is a word and a shape as well
as a light (`data-mode`: away, tell, watch, caught, slipped), so reduced motion loses nothing, and a screen reader
hears his mood as it changes ("He looks away", "He turns: let go", "Freeze"). The
keys tell is three 'key' clicks; caught is a red flash, a shake, a buzz and 'busted'; slipped is sparks and 'coins'.
A practice guard freezes the envelope while he looks and says "He would have seen that".

## 6. The page (`public/js/play/kinds/yard.js`, `public/css/play-yard.css`)

- `blockerExtras('jail', v, now)` → the row (`yardRow`): a kicker "Do your time", one button per move
  (`data-act="yard-call"` / `"yard-envelope"`, 52 px tall, its gain "−20% time and bail" / "−30% time and bail ·
  risky", a pip per attempt left), and a note on the cut so far or the cap. A button that cannot start is disabled,
  says why in short ("Call made", "Envelope spent", "Under 30 s left", "Half the sentence is gone") and carries the
  server's own words as its title and label. A live button carries a hidden countdown (`data-cd`,
  `data-cd-on="refresh"`, `public/js/live.js`) to the moment too little time is left for it, so the page refreshes
  then and the button goes out when the server would start refusing it, not at the next poll. On phones under 380 px
  the gain wraps instead of losing its tag (no-break spaces keep "· risky" with its word). Nothing for laying low.
- `outcomeExtra(o, v)` → the same row (`yardRow(v, now, { report: true })`, class `yard--report`) in the operation
  report of a bust or a raid that left the boss in County, before the report's buttons, when the call or the envelope
  can start right now (nothing otherwise). While SIRENS is up for that bust there is no row: the boss may still get
  away; The Getaway adds it (`reportRow(panel, modal)`) once the chase lands, so a boss who got boxed in can make the
  call at once. `reportRow` keeps the row in step with the view while the report is open (bail posted, time running
  out). A start from the report closes the report under the stage, so the round ends on the page. In the report the
  two buttons stack once they would cut their words short. The operation report's panel does not scroll (its stamp
  spills over the edges); `fitReport(panel)` lets one that grew taller than the screen scroll (`.is-tall`), so its
  buttons stay in reach (a chased bust with the row at 360x740); a report that fits keeps today's look.
- `stage(play)` → kicker "Do your time · One call" / "Do your time · Visiting room", titles "Call Ferro" / "Slip the
  Guard".
- `stamps`: CONNECTED (rotary phone, 'text'), WRONG_NUMBER (candlestick phone, 'deny'), SLIPPED (envelope, 'coins'),
  CAUGHT (handcuffs, the BUSTED look, 'busted'). MISS uses the stage's own stamp with the report's word.
- `onReport` puts the report's line over the effect chips: CONNECTED with Ferro's portrait, typed; the rest plain.
  Under the chips the **sentence card** (`sentenceCard`; markup `sentenceHtml`, arithmetic `sentenceClock`):
  "Carmine County · Time left", the clock as it would read without the move struck through, an arrow, and the big
  figure, which rolls from that time to the time left now (700 ms, from 650 ms after the result), lands with a flash
  and from then on ticks down like the jail clock (`data-cd`); the bail at its price now (`data-bail`), and a bar
  toward the 50% stop with the note on the cut so far ("This sentence is 20% shorter…" / "Half this sentence is
  gone…"). The two figures are always the chip's figure apart (whole seconds rounded up, read at one instant). A cut
  that took the last seconds ends on "Walked free"; a move that changed nothing shows the clock alone; out of County
  with nothing moved there is no card. Reduced motion: no roll, it lands at once.
  A Done button after the card (line, chips, card, then Done in thumb reach) closes the stage; it closes by itself
  once the line has been read. They follow right under the stamped art (the veil darkens the art alone and the thumb
  zone's frame goes with the dial), not adrift in the middle of the tall zone the dial needed, and on a 390 px phone
  they fill the zone instead of leaving half the screen as plain sheet; side by side on a short landscape screen they
  stay centred beside it (compact card, no bar). The stamps on the yard's stages are 32 px, so "Visiting over" fits
  the art at 390 px. On a desk (760 px wide and tall or more) the thumb zone is 350 px tall from the start (390 px from
  860 px tall), so the sheet does not grow when the result lands.
- Esc or the X before the round is over forfeits it, and the attempt was spent when it started: once the stage has
  gone a toast says so ("You hung up. That call is spent." / "You kept the envelope. That try is spent.").
- **Where to find it.** On the Hideout the jail banner (with the row) is the first thing in the column while the boss
  is in County, above the hero and Operations (`public/js/views/hideout.js`). The HUD jail chip (`bail-prompt`) opens
  a dialog with the bail and, under it, the same row (`blockerExtras('jail')`); without the cash for bail it still
  opens, titled "Sitting in County", with the row and no pay button (`public/js/main.js`, `confirmDialog` `extra`).
- Sounds are from the set only: tap, deny, key, buzz, text, coins, busted.

## 7. The phone text

`jail.call` (Ferro, `when: 'jail'`, feature `yard`): "They give you one call. Make it to me. Dial from memory; the
guards do not lend paper." It links to Operations ("Make your call", `app: 'ops'`), where the row is. It goes out
with `LIVE.yard`, once, the first time a boss with a burner is in jail. While
a chase from the bust is on offer or running (`s.plays.chase`), the jail texts wait (`public/js/phonebook.js`): a boss
who gets away is never told about the call; one who is boxed in gets it as the chase lands.

## 8. Dev

`POST /api/dev/jail { seconds? }` (dev mode only, 404 otherwise) puts the boss in County for `seconds` (10-3600,
default 120) as a bust would, merging into a running term. `POST /api/dev/finish` clears it.

## 9. Settled for the package

- **A fifth outcome.** An envelope that never reaches the hand before 12 s is neither slipped nor caught: MISS
  "Visiting over", no effect (the plan named four grades).
- **The felt has a speed limit** (0.15 px/ms), so the envelope cannot be flicked across in one look away; a path
  faster than that is malformed, and malformed is caught.
- **A wrong digit ends the call** at once (it is a wrong number either way; no reason to dial four more).
- **The digit's time is the wheel's.** A release before the wheel is back would be impossible input; the stage
  clamps a hurried digit's `at` to `earliestAt` (the wheel was still turning) instead of sending it.
- **The second envelope stays** once a long sentence is cut under 5 min (`yard.long`).
- **No rail cards.** Do Your Time shows only in the jail banners; there is nothing to do about it when free.
- **The practice number stays on the wall**, and practice is not a free win (outcomes from the marks, §3).
