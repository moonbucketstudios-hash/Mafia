# RED LEDGER — Game & Visual Design

> *Every empire starts with one dirty dollar.*

RED LEDGER is an online, never-ending mafia empire builder set in the fictional noir city of **Port Carmine**.
It is played entirely through icons, buttons and dialogue: no walking around, no maps to explore. You run
operations, recruit and manage a crew of NPCs, buy legitimate fronts to wash your money, keep the law off your
back, and climb **The Ledger**, the global leaderboard ranked by empire value.

It is an original game. It shares a genre with other mafia/idle-management games but no names, characters,
art, text or numbers with any of them.

---

## 1. Core loop

1. **Run operations** (jobs) from six rackets: Street, Narcotics, Arms, Rackets, Heists and Vice. Each costs some
   cash up front, takes real time (8 seconds to 6 hours), needs certain crew, and pays out when you **collect** it.
   Within a rank, rackets trade money for safety: quiet jobs (cards, loans, a burlesque door) pay less per minute
   with little heat; loud ones (heists, a corner war, a contract hit) pay and impress more and run much hotter.
2. **Every job raises your heat.** Heat (0–100) multiplies your bust chance and cools down over time.
3. When you collect, the job resolves: **Clean job** (full payout), **Sideways** (partial payout) or **Busted**
   (no payout, part of your dirty stash seized, you go to jail for a while, crew on the job may be arrested, and
   you lose a little respect, never a rank).
4. Spend money to grow: **hire crew**, **buy fronts**, **upgrade the hideout**, buy **equipment**, put cops,
   judges and senators **on the payroll**.
5. **Respect** from jobs raises your **rank**, which unlocks bigger jobs, better crew roles and bigger fronts.
6. The game never ends: ranks continue past Kingpin as *Legend I, II, III…*, hideout and front levels are
   unlimited, crew level up forever. You compete on The Ledger.

## 2. Money

| | Dirty cash ("the Stash") | Clean money |
|---|---|---|
| Comes from | Operations, idle dealers & gunrunners, events | Fronts' income, laundering |
| Risk | A bust seizes 15–30% of it (less with a Hidden Vault, lawyers, bookkeepers, a bribed captain) | Untouchable |
| Spending | Spent first | Spent automatically when the stash runs out |

Fronts and bookkeepers **launder** dirty cash into clean money automatically every hour. "Operating
professionally" means: keep your stash laundered, keep heat low, vary your jobs, bring lookouts, pay your crew.

## 3. Heat & getting busted

- Heat bands: **Cold** (0) · **Warm** (25) · **Hot** (50) · **Blazing** (75) · **Federal** (90).
- Bust chance = base risk × heat factor (0.5× at 0 heat → 3× at 100) × pattern factor × crew factors × equipment
  & payroll factors, clamped between a floor and 90%.
- **Patterns:** the cops allow two quick repeats of the same job; from the fourth quick run on, each repeat adds
  +12% risk (one repeat is forgotten every 3 minutes; burner phones soften this).
- **Federal heat (90+):** starting any job may trigger a **federal raid**: 35% of the unprotected stash seized,
  5% of your clean money frozen, and 5 minutes in jail.
- Cooling off: heat decays every minute (faster with lawyers, lookouts and payroll). **Lay low** for 10 minutes
  to triple decay once every job is back in (no new jobs meanwhile; a crew still out on a job keeps the city
  watching, so laying low while every slot is busy buys nothing), or **grease the precinct** for an instant −30
  heat. Ending a lay-low early gives back the extra heat it shed; a lay-low promised in a dialogue cannot be ended
  early.
- **Jail:** no new jobs until released. Collecting finished jobs, managing crew and fronts still work.
  **Bail** gets you out immediately; it gets cheaper the longer you sit. A second sentence while inside runs
  concurrently (the later release wins) and its bail is added to what you still owe.

## 4. Crew

Ten roles you can hire, each with a portrait, a name and nickname, level, skill (0–100), loyalty (0–100) and an
hourly wage, plus one person no recruiter can find (Delia Ashe, below).

| Role | Unlocks at | What they do |
|---|---|---|
| Lookout | Street Rat | −risk on any job, a little heat decay |
| Dealer | Street Rat | Needed for narcotics, +narcotics payout, earns dirty cash while idle |
| Muscle | Runner | Needed for rackets/vice/heists, +payout, fewer botched jobs |
| Wheelman | Hustler | Faster jobs, −risk, fewer crew arrests |
| Gunrunner | Hustler | Needed for arms deals, +arms payout, earns while idle |
| Cook | Associate | Needed to manufacture product, big narcotics bonus |
| Bookkeeper | Associate | Launders money while idle, smaller seizures, +rackets/vice payout |
| Lawyer | Soldier | On retainer (never on jobs): shorter jail, smaller seizures, fewer arrests, cooler heat |
| Hacker | Enforcer | Needed for vault jobs, much lower heist risk |
| Triggerman | Capo | Big payouts on heavy jobs, more respect |
| *Courtesan* | Capo, story only | Delia Ashe, if she chooses you: never on jobs, never trained, no bed; her book pays you a cut every hour |

- **Recruiting:** a pool of 4+ candidates refreshes every 10 minutes (or pay to "ask around"). Hiring costs
  more as your crew grows. Crew capacity comes from the **hideout** level.
- **Growth:** crew gain XP on jobs and level up automatically; you can also pay to **train** them a level.
  Higher level = stronger effects and higher wages.
- **Loyalty:** rises with successful jobs and bonuses, falls when arrested or when wages go unpaid (unpaid wages
  alone never push anyone below 1, so a dry spell while you sleep cannot empty the hideout). Disloyal crew walk
  out, or worse, a rat appears in the ranks (dialogue event).
- **Story crew:** a role marked `story` never comes up for hire and joins only through its own dialogue arc. Such a
  member shows on the roster (her own portrait, status "Her own hours", her cut instead of a wage, no Train) and in
  the hideout's crew count, but takes no bed, is never offered in the job planner, and is never singled out by the
  generic crew scenes (walkouts, rats, Ferry Street): only her own events speak to her.

## 5. Fronts, hideout, equipment, payroll

- **Fronts** (Laundromat → Pizzeria → Car Wash / Motor Lodge → Pawn Shop / Burlesque Club → Jazz Club →
  Construction Co. → Shipping Line → Grand Hotel → Casino → Private Bank → Media Empire; Associate and Soldier
  offer two each): clean income + laundering capacity per hour, upgradable
  forever (+25% output per level; each upgrade costs 1.6× the last). Fronts are the idle backbone and the
  laundry: they keep the money coming while you are away, but an active boss earns most of it from operations.
- **Hideout** (Back Alley → … → Island Estate → Fortress I, II, …): +3 crew capacity per level, an extra
  operation slot every 2 levels. Each level costs 2.3× the previous one.
- **Equipment** (5 levels each): Burner Phones, Police Scanner, Fake IDs, Hidden Vault, Armored Cars.
- **Payroll** (up-front bribe + hourly upkeep): Beat Cop, Detective, Precinct Captain, Judge, Senator.

## 6. Dialogue events

Encounters with recurring characters interrupt the routine: a detective leaning on your car, a fence with a
"fell off a truck" deal, a reporter asking questions, a rival Don demanding tribute, a crew member asking for a
raise, a rat in the ranks, the Feds parked outside, a madam who wants protection, a body that would not stay in
the harbor. Each offers 2–4 choices with costs, requirements (e.g.
needs Muscle) and uncertain outcomes. The odds stay on the server: the player sees labels, hints and costs, never
the dice. Money amounts scale with your rank up to Kingpin (×2 per rank), respect much more gently (full base
value for the first ranks, then a quarter of the money scale), so dialogues season the climb but never carry it:
operations are how you rise.

- **Conditions** decide who sees what: rank, heat, crew on hand, cash, a front you own (the Starlite's room
  fourteen only happens to motel owners) and **story flags**: a choice can be remembered (silently, server-side)
  so a later scene follows up on it. Odette Marchand's arc runs offer → her client book → the night the Vescaris
  burn her house, and ends early if you sell her out, or get greedy at the first meeting and are shown the door.
- **Delia Ashe** (Capo and up) is the woman in Judge Pike's photograph. Keep her name out of it (hand Pike the
  negatives, or squeeze him) and, soon after, she is waiting in your booth: thirty-two, a camel coat, her own book.
  She works for herself, and offers to keep doing so under your protection on her terms: her clients, her rates,
  her rooms, you keep the vice squad off her door and take the split she names. Shake on it and she joins the crew
  as the game's one story-only member, a Courtesan who never works your jobs but pays a cut every hour (about
  $10,400 into the safe against $2,200 for her share at the start, roughly a Jazz Club). Or stake her a fresh
  start out of town, or pass. Give Pike her name and she never comes. While she is on the books, a vice sergeant
  kicks in her door (back her up and she remembers; shrug, or take a bigger cut for the trouble, and she buys a
  railroad timetable) and she asks, once and politely, for a better split. Unpaid cuts and broken promises drain
  her loyalty; low loyalty puts a one-way ticket on your desk (square up, offer the split, or hold the door), and
  at zero she leaves town on the morning express with her own note in the Log and her own line on The Wire. She
  never comes back. **Framing:** nobody owns Delia. The player sells protection to an adult who chose her work and
  sets its terms; she does not escape, she quits. No scene shows sex, coercion or violence against her, and every
  line about her is checked against ownership words in `test/delia.test.js`.
- **Repeatable encounters** carry a cooldown (server-side, per event), so a light scene stays a rare treat: Roxie,
  fifteen years on Pell Avenue, offers a three-second look under her coat for the price of a cheap street job (no
  heat, next to no respect). Paying plays a full-screen scene before her closing line (an option's `scene`; the
  flash scene and its owner switches are described in the README).
- **Payout buffs** from dialogues (a tip-off, a discount, a blind eye) last 24 hours. All buffs on one job add up
  to at most +100%; buffs that do not fit under that cap wait for the next job. A buff for "any job" ignores jobs
  that are small change at your rank (under 5% of the best job you have unlocked).

## 7. The Ledger (leaderboard) & The Wire

- **Empire value** = (dirty cash + clean money + crew value (what you paid to hire & train them) + fronts value
  (what you paid for them) + property (hideout & equipment spending)) × **crew bonus**. Payroll bribes are spent,
  not owned. The crew bonus is +2% per crew member on the books (10 crew ×1.2, 60 crew ×2.2): the city measures a
  boss by cash *and* by the people who answer to them, and the hideout's crew capacity keeps it honest.
- The Ledger ranks every boss in the city by empire value. Click a name to see their public dossier.
- **The Wire** is a city-wide news ticker: new arrivals, rank promotions, big heists, busts, raids, new #1s, and
  the louder vice and blood jobs (a pimp in plaster, a crowded harbor floor, a councilman's sudden resignation).
- Passive income keeps accruing for up to 12 hours after your last action, so the board stays alive.

## 8. Ranks

Street Rat → Runner → Hustler → Associate → Soldier → Enforcer → Capo → Underboss → Boss → Don → Godfather →
Kingpin → Legend I → Legend II → … (each Legend tier needs 1.5× the respect of the previous). Every rank adds
+10% to all operation payouts, compounding (Kingpin ×2.85, Legend V ×4.6). Crew and buff payout bonuses multiply
on top, so a "+12%" Dealer is worth +12% at every rank. Bribes, bail and dialogue stakes grow with rank up to
Kingpin and then stay put; Legend tiers are about income, not inflation.

## 9. Content rating (18+)

RED LEDGER is an adults-only crime game, and the writing uses that room on purpose: this is a city of blood, vice
and bad decisions. The agreed lines, for every writer and every future feature:

- **In:** blood and violence, told vividly and briefly in the noir manner (beatings, knee-cappings, hits, bodies
  in the harbor, blood on the floor, a chalk outline); prostitution as one of the city's vice rackets (women on
  the Avenue, a cathouse, a high-end escort ring, a madam, blackmail photographs of a john who is a judge or a
  councilman); a burlesque club; adult language, in character and with restraint; drugs and guns.
- **Out:** sex acts on screen, and nudity anywhere but the one flash scene (Roxie on Pell Avenue, an adult, opens her
  coat for a few seconds when the player pays her: the owner's own video, `public/assets/art/flash.mp4`, plays there;
  the drawn fallback shows a plain skin-tone torso with no anatomical detail and an optional PAID IN FULL stamp;
  README "Owner notes: the flash scene"); sexual violence of any kind; anything involving minors (every sex worker
  and every character is an adult, and nobody is described as young or girlish in a sexual way); trafficking or
  forced prostitution as something the player runs (the vice racket is run with adult workers who set their own
  rates; exploitation exists only as something villains do, which the player can fight, expose or blackmail);
  slurs; lingering anatomical gore.
- **Agency:** every scene offers a ruthless and a decent way through, and both have a price in heat, respect,
  loyalty or money. Decency is often rewarded (the women on Pell Avenue remember who picked up the phone), and
  cruelty is remembered too.
- The title screen states the 18+ rating before anyone signs up: on a first visit an age gate ("Adults only. RED LEDGER
  contains blood, vice and adult language.") sits over the blurred, inert title with **I'm 18 or older** and
  **Leave** (Leave goes to a blank page). The answer is kept in localStorage `rl.age18` (for this visit only when
  storage is blocked); a browser that is still signed in is asked too, before the game mounts. `public/js/agegate.js`
  (used by `title.js` and `main.js` `enterGame`), styles in `public/css/vice.css`.

---

# Visual direction: "Blood Noir"

Black, smoke and bone with one blood-red accent: film-noir mood, the luxury of an old leather ledger.
Graphic-novel contrast, never cartoony.

**Red has one job.** It is the accent, the danger, the brand and the primary action, never the surface. When
everything is red nothing reads (and large saturated red areas tire the eyes), so the screens are built from
neutral charcoal and ink, lit with bone, with red kept for what it means. Aim for roughly 60% near-black/charcoal,
30% bone/white/grey text and light, and at most 10% red on any content screen (the title screen's red-lit skyline
may carry more). Measured on the main screens at 390×844 and 1440×900, strongly red pixels (hue within ±20° of 0,
saturation > .45, lightness > .12) average under 2% of a content screen.

## Palette (CSS custom properties, defined in `public/css/app.css`)

| Token | Value | Use |
|---|---|---|
| `--ink` | `#070707` | page background |
| `--coal` | `#0e0d0d` | panels, nav rail |
| `--ash` | `#161514` | cards |
| `--smoke` | `#201e1d` | raised / hover surfaces |
| `--card` | `#181716 → #121111` | card gradient (`--card-raised`: `#201e1d → #161514`) |
| `--mat` | `#0b0b0b` | the dark mat every portrait sits on |
| `--frame` | `rgba(236,227,211,.2)` | the bone hairline around a portrait |
| `--line` | `rgba(236,227,211,.11)` | default hairline borders and dividers |
| `--line-soft` | `rgba(236,227,211,.065)` | quiet dividers inside a card |
| `--line-strong` | `rgba(236,227,211,.24)` | hover and focus borders, dashed "empty" frames |
| `--line-red` | `rgba(255,59,74,.55)` | emphasis only: danger, jail, a missing requirement, an error |
| `--blood-900` | `#3a0408` | deep fills (danger washes, the brand seal) |
| `--blood-700` | `#6e0910` | button gradient end, count badges |
| `--blood-600` | `#8a0b14` | brand red |
| `--blood-500` | `#b0101c` | button gradient start |
| `--crimson` | `#d4142a` | icons and bars (3.4:1 on a card, so never small text), the logo |
| `--ember` | `#ff3b4a` | small red text (kickers, links, warnings: 5.2:1 on a card), active nav, live highlights |
| `--white-hot` | `#ffd9d2` | the hottest end of the heat gauge, the #1 ring on The Ledger |
| `--bone` | `#ece3d3` | primary text (14:1 on a card) |
| `--parchment` | `#c9bba5` | secondary text (9.7:1) |
| `--dust` | `#a39890` | muted text and neutral icons (6.5:1) |
| `--steel` | `#8d857f` | disabled text (5:1; disabled is also dashed and unlit, not only dimmer) |

One exception to the red-and-bone palette: **money green**, a fresh banknote, saturated and softly lit, never neon,
and never mixed up with the reds.

| Token | Value | Use |
|---|---|---|
| `--cash` | `#7cd35b` | money you hold or earn: Stash, Clean, empire cash, payouts, takes, Ledger scores, income per hour |
| `--cash-hot` | `#bff59e` | a counter while it rolls up; the take's highlight |
| `--cash-dim` | `#63ad4b` | small money: hourly rates, laundering; the start of a savings bar |
| `--cash-glow` | `rgba(112, 214, 88, .45)` | glow around a big take or a rising counter |
| `--cash-haze` | `rgba(112, 214, 88, .2)` | resting halo on the status bar's money, the savings bar's edge |

Prices and costs stay bone (spending must read differently from earning), turning ember only while you cannot afford
them, and losses stay ember. An empty amount
($0 stash, $0 clean, no laundering) is bone too: green is only for money you actually have. Money moving from the
Stash to Clean through the laundry is a transfer, not a loss: the Stash's hourly rate shows in dust while laundering
explains most of its fall (red returns when wages are what drain it). The live counters flash only on a real change of
fortune (a payout, a purchase, a seizure, bail: when a new server snapshot arrives, the old one is projected to the
moment the new one was taken and only their difference counts, less what a change in the hourly rates could explain,
so drift gathered in a hidden tab, a clock re-sync or a free rate change such as dropping a payroll contact never
flashes); the steady drift of laundering, front income, wages and cooling heat ticks in place in the resting
colour, so a stash that launders all day stays green. `--cash` is 9.8:1
on a card and 10.7:1 on the status bar, `--cash-dim` 6.6:1 on a card.

No other hues (no blue, purple, teal or gold; neutral greys are fine). Success is shown in bone/ivory, danger in
ember; the heat gauge runs blood → crimson → ember → white-hot. The hideout scenes' **raid** mood keeps its red and
blue police lights.

**Where red stays:** the brand (logo, seal, "RED" in the rail), the active nav item (ember icon, ember bar or
underline), primary buttons, danger and its states (heat, bust risk from Moderate up, busted/raided, jail, disloyal
crew, missing requirements, errors, losses), the heat gauge (its band word is bone at Cold and Warm, ember from
Hot up), rank (rank icons, rank progress), ready states (a job
ready to collect, a hideout you can afford), the count badge, one kicker above each title, and the icon inside each
medallion. **Where it went neutral:** page and card backgrounds, card borders, the rail, status bar and tab bar,
the phone's widgets, app tiles and dock, modal panels and scrims, dialogue choice rows, ghost/secondary buttons, chips and pills, progress tracks
and job progress fills, capacity meters and level pips, the scrollbar, medallion discs, and every portrait frame.

**Contrast:** every text run is at least 4.5:1 on its real background (3:1 for display text ≥ 24px or ≥ 18.66px
bold), disabled text included. Small red text uses `--ember`, never `--crimson`; a small label that is not itself
an accent is bone/parchment/dust with the red carried by its icon (crew roles, rank lines, wire kickers). The QA
audit samples the real pixels behind each text run.

## Type

- **Playfair Display** (700/900, italic for headlines): logo, page titles, big numbers in hero areas.
- **Oswald** (400–600, uppercase, letter-spacing .08–.16em): navigation, buttons, labels, stat values
  (`font-variant-numeric: tabular-nums`).
- **Special Elite** (typewriter): dialogue, flavor text, dossiers, outcome stamps' captions.
- **Inter** (400–600): small body copy and descriptions where readability matters.

## Surfaces & atmosphere

- Page: near-black with a faint bone haze from above, a black vignette at the edges and the barest blood shadow in
  one corner, a very faint film-grain overlay (SVG noise, ~5% opacity) and, in hero areas, diagonal venetian-blind
  stripes of pale light (bone at ~3%), not red. No red haze over large areas.
- Cards: charcoal gradient (`--card`), a bone hairline (`--line`), a 1px inner top highlight; hover brightens the
  hairline (`--line-strong`) instead of glowing. A selected or ready card gets one red mark: an ember underline, a
  3px ember edge, or a thin crimson top line. Danger cards (jail, disloyal, a hot job) get `--line-red`.
- Icons (game-icons.net) sit inside circular **medallions**: a charcoal disc, a thin bone ring, and a crimson icon
  (the disc's one accent) that turns ember on hover. Neutral info icons (chips, stats, books, logs) are dust.
- Buttons: primary = blood gradient, bone uppercase Oswald text, inner highlight, a soft red glow on hover (the
  only button that is red); secondary/ghost = bone text on a bone hairline, its icon turning ember on hover;
  disabled = steel text on a dashed hairline, no glow. A button you cannot afford yet is just a disabled button:
  steel label and icon, with only its price in ember (what is missing), so a broke player's screen is not a wall of
  red. **Plan the job is red primary** on every job card (and the Plan pill on every job row in the phone): a grey
  button read as "not available", so an action you can take now is never grey. Start the job, Hire, Buy, Upgrade
  and Collect are red primary too; disabled stays plainly different (steel, no red).
- Inside the phone the same rule is drawn natively (docs/PHONE.md 3.7.1): pill buttons on list rows, red for the
  action a row exists for, a grey fill when it cannot be taken, the price in ember while you are short.
- **Portrait frames:** wherever a face sits (status bar, rail profile card, hero, crew and recruit cards, payroll
  contacts, plan sheet, dialogue panel, title picker, teaser and Ledger rows), it sits on a neutral dark mat
  (`--mat`) with a thin bone hairline (`--frame`), never a red border, red fill or red glow behind it, so the
  bone-lit faces stand out (the Dossier photo keeps its white print border). Active or picked faces add an ember ring outside the hairline (your
  portrait while the Dossier is open, the picked boss on the title screen); the #1 on The Ledger gets a white-hot
  ring. Crew and payroll cards crop the portrait to fill their face column like a photo, so the character is as
  big as the card allows.
- Glows are few and mean something: the primary button on hover, ready states (a hideout you can afford, a job to
  collect, the hot badge), the heat gauge at Blazing+, the tutorial spotlight, a busted/raided report.
- Outcome results land as a **rubber stamp** (CLEAN JOB / SIDEWAYS / BUSTED / RAIDED) with a thud animation.
- Dialogue: a cinematic letterboxed panel: large character portrait on the left, name plate, typewriter text
  that reveals quickly (click to skip), choices as stacked buttons with cost/requirement chips.
- Motion is purposeful and subtle: rolling cash counters, progress bars with an ember leading edge, a pulsing
  heat gauge at Blazing+, smoke drifting on the title screen. Honour `prefers-reduced-motion`.

## Audio

- One piece of music: **“Smooth Criminals”**, an original slow jazz instrumental (the owner's own track), looping
  under everything, title screen included. It is the room tone of a smoky club, not a soundtrack: on by default at
  a modest volume (35%), fading in over ~2.5 s on the first click or key press (browsers allow no sound before a
  gesture) and fading out over ~0.5 s when switched off or when the tab is hidden. Sound effects are separate
  (see Sound).
- It never interrupts: route changes, dialogues, outcome stamps, sign-in and sign-out all play over it. A file that
  fails to load turns it off quietly for the visit.
- It never fights the player's own audio. If the OS pauses it (a call, another app's music or podcast, headphones
  unplugged), it stays paused: stray taps in the game do not take the sound back, only the speaker button, **M**,
  the OS media controls or leaving and coming back to the tab resume it. On iPhone/iPad (Safari 16.4+) the page's
  audio session is *ambient*: the music mixes with other apps' audio and is silent when the Ring/Silent switch is on
  silent, as background music in a game should be.
- Controls: a round speaker button (game-icons `sound-on` / `sound-off`) at the end of the status bar (under the
  Ledger chip on phones) and in the title screen's top corner; the Dossier's **Settings** panel (music toggle + volume
  slider, next to Sign out and Sign out everywhere; the first panel under the file on phones, top of the right
  column on desktop); the **M** key. The button shows what you hear, in three states:
  **on** (playing) = ember speaker with a soft glow, `aria-pressed="true"`, "Music on"; **paused** (on, but silent:
  before the first click, after the browser blocked it, or paused by the OS) = a quiet parchment speaker,
  "Music paused", and pressing it starts the music rather than switching it off; **off** = dusty crossed speaker on
  a dashed ring, "Music off". Unavailable (the file failed) = steel, dashed, disabled. The slider is a thin blood
  track with a bone bead.

## Sound

Short, dry, close-miked effects, the foley of a noir film: felt and brass, glass and steel, nothing chirpy and no
game-show chimes. Every one is original, synthesized in code by `public/js/sfx-synth.js` (modal resonators, filtered
noise, a small plate reverb; a seeded generator, so a render is the same every time) and rendered once per page,
in a worker where the browser allows. `public/js/sfx.js` plays them; `public/js/sfx-rules.js` decides what plays
when. `node scripts/render-sfx.mjs [dir]` writes them all as WAV files and prints their levels.

| Sound | When | Length | Peak |
|---|---|---|---|
| `tap` | any button, chip or `[data-act]` control | 0.05 s | -20 dBFS |
| `press` | the red primary action (`btn--primary`, `--accent`, `--danger`, `--cta`): Continue, Plan, Start the job | 0.10 s | -17.5 |
| `deny` | a disabled, refused or busy control: a dull double tick | 0.14 s | -21 |
| `open` / `close` | a phone app opens / back to the home screen: glassy ticks | 0.18 / 0.16 s | -22 / -23 |
| `key` | the typewriter (dialogue, tutorial): six varied clacks, the space bar on spaces | 0.08 s | -24 |
| `carriage` | a line that typed to the end (not a skipped one): the margin bell, the carriage thrown back | 0.75 s | -21 |
| `text` | texts arriving while the phone is open, and the burner's first text: a two-note ping | 0.72 s | -15 |
| `buzz` | texts arriving anywhere else: the phone vibrating on a desk | 0.60 s | -16 |
| `knock` | a dialogue event opens (once per event; the typing waits for it) | 0.72 s | -11 |
| `coins` | a small clean payout (a job report, a dialogue result) | 0.50 s | -10 |
| `cash` | a payout worth the register (≥ $500 and ≥ 10% of your stash): latch, drawer, the bell struck twice | 1.20 s | -4 |
| `sting` | a botched job, bad news in a dialogue result, heat climbing into Hot or worse: low piano, timpani, strings | 1.70 s | -6 |
| `rankup` | a promotion: a swell, a hit and a major chord | 2.00 s | -3 |
| `shot` | a violent job that went clean: one distant shot, before the payout | 1.40 s | -9 |
| `busted` | busted, a raid, or a dialogue that ends in jail: siren whoop, cuffs ratchet, cell door slam | 2.30 s | -1.2 |

- **Levels:** every peak at or under -1 dBFS (BUSTED is the loudest at -1.2), UI ticks 15+ dB under the register
  and 20+ dB under BUSTED, keys under taps. Each sound is faded in and out (no clicks) and high-passed (no DC). Each play
  varies a little: a few cents of pitch, a dB or two quieter, and for most a different take.
- **One sound per moment:** one delegated capture-phase click listener (`button, [data-act], [role=button]`) picks
  tap, press or deny; Collect stays silent so the report speaks, its sound landing with the stamp. BUSTED wins over
  everything: nothing else of the story plays while it does. Each sound has a minimum gap, so it never stacks on
  itself.
- **The typewriter** clacks every 2-3 characters and never closer than ~45 ms (about 15 a second at the usual
  speed), quietly, and stops the instant the line is skipped or done.
- **Never in the way:** nothing plays before the first click or key press (browsers allow none, and nothing plays on
  page load), or while the tab is hidden. The effects have their own Web Audio context (iOS: an *ambient* session,
  so the Silent switch mutes them) and never duck, pause or restart the music.
- **Settings:** "Effects on/off" and its own volume slider in the Dossier's Settings panel (and the phone's Settings
  app), under the music controls. On by default at 60%; remembered in `localStorage['rl.sfx'] = { on, vol }`.

## Characters

All characters are drawn procedurally as **noir silhouette portraits**: near-black figures lit from behind by a
blood-red rim light, faces mostly in shadow with just enough planes (cheekbone, nose, jaw) and eye glints to feel
alive. They sit on a neutral dark mat with a bone hairline (never a red frame), so the red figure reads against the
charcoal interface. Hats, hair, clothing and accessories (cigarettes with glowing embers, sunglasses with a red glint, round
glasses, scars, earrings, pearls) vary by seed, gender and role, so every crew member is unique. Story characters
(the Consigliere, Detective Calloway, Nico the fence, Agent Hale…) are hand-tuned variants with signature
features.

## Hideout scenes

Every hideout has its own illustration, drawn procedurally in the same language as the portraits (deep black
silhouettes on neutral charcoal, bone moonlight and warm-white practicals for key and rim, red only as one accent
light per scene, haze, rain or dust, film grain and a vignette), 16:9, built by `hideoutSceneSVG(level, { width, height, mood })` in `public/js/hideouts.js`:

1. **Back Alley:** a wet alley looking out to a lit street where a red neon blade hangs in the rain and bleeds into
   the wet stones, fire escape, dumpster, steam from a manhole.
2. **Basement Room:** a bare bulb over a card table, a man in a hat, a barred window at street level, a red exit
   lamp over the stairs.
3. **Chop Garage:** a sedan up on a lift, a welder throwing sparks, the roll-up door half open on the rain, a red
   neon blade on the wall.
4. **Warehouse:** tall arched windows on a night sky with the city's red glow low in the panes, moonlight shafts, a
   black sedan idling between crates.
5. **Social Club:** checkered floor, back bar, a small stage with velvet curtains, a crystal chandelier.
6. **Penthouse:** floor-to-ceiling glass over the night skyline with a band of red city glow on the horizon, the
   boss with a glass, a grand piano.
7. **Mansion:** a columned house behind an iron gate, a lit fountain, cypresses, a limousine.
8. **Compound:** a villa behind razor wire, guard towers with searchlights, armoured SUVs in the rain.
9. **Island Estate:** three cantilevered glass pavilions stepping down a moonlit headland, an infinity pool on the
   lowest deck, garden lamps and terrace palms, a lit zig-zag stair to the dock, a yacht at anchor under the moon.
   The villa sits in the centre band, so it survives every crop (desktop panel, 2:1 tablet, 4:3 phone).
10. **Fortress I, II, …:** an art-deco tower crowned in red neon over the city, seen from a rooftop. It grows with
    every tier (taller towards a cap, more setbacks, lit floors and searchlights), and each early tier adds one
    thing that reads even in the small "Next" still: II a wing tower, III a second wing, IV a star-shaped bastion
    ring outlined in neon and a patrol helicopter, V a cloud deck and a white-hot crown, VI red banners on the
    citadel. The tier's Roman numeral burns in red neon over the gate (geometry, not text).

**Moods:** night (default); **raid** (red and blue police lights wash the scene) while you are in jail or at Blazing
heat or worse; **dawn** (a pale haze) while you lie low. The art never contains text, so it works at any size and
crops well (the SVG slices around its centre).

Where they appear: the **Your hideout** panel (the current place large, the next one as a small still), and the
Dossier / public dossier as a taped-in "Known residence" surveillance print. Each scene string is cached per
level, mood and place, and the morph layer never re-parses it: the live tick and the 10-second refresh leave the
picture alone. Each picture sits on its own compositing layer, and the "Ready to move" glow animates only the
opacity of a fixed shadow, so nothing re-rasters the art per frame. `/dev/hideouts.html` (dev mode) previews every
level and mood.

## Layout

- **Three sections**, the same on the desktop rail and the phone tab bar: **Hideout** (`family-house`) ·
  **Phone** (`smartphone`) · **Street** (`street-light`). On phones the Phone tab is the hero: a raised round button in
  the middle of the tab bar (ember ring while it is open). Everything past the street lives in the phone as apps
  (see *The Phone* below and [docs/PHONE.md](PHONE.md)): Jobs (the five rackets after the street), Crew, Black
  Market, Fronts, Contacts (the payroll), The Ledger (rankings, public dossiers), The Wire, Messages and Settings.
- **The burner gate:** the phone works once you own a burner (Burner Phones level 1, $600, a new boss starts with
  $300; `hasPhone(state)` in `shared/formulas.js`, the server stays permissive). Until then the Phone tab carries a
  small padlock and opens the **No phone** screen, and Hideout and Street are the whole game: a noob throwing weed on
  the corner. Bosses who were already in business when the phone arrived (any crew, front or payroll, or rank Runner
  and up) were given a burner once by a server migration (`flags.phoneChecked`, `flags.phoneGrandfathered`) and get
  one "welcome back" text instead of the lessons. The Black Market still sells burner levels 2 to 5.
- **Old addresses keep working:** `#/ops`, `#/ops/<racket>`, `#/crew[/recruit]`, `#/fronts`, `#/business`,
  `#/market`, `#/ledger`, `#/wire` and `#/player/<id>` are rewritten to `#/street` or `#/phone/<app>[/…]`. In the
  phone **Esc** goes back: from a nested page (a thread, a public dossier) to its app, from an app to the home screen.
- **Your portrait is the way to your Dossier:** the rail's profile card (desktop) and, on phones, a small round
  portrait with a thin bone ring at the left of the status bar ("Your dossier"); both gain an ember outer ring while
  the Dossier is open. The rank block in the status bar also leads there. The Dossier's **Settings** panel (also the
  phone's Settings app) holds the music and sound-effect controls, Sign out and Sign out everywhere.
- **Badges:** Street shows how many street jobs are ready to collect (ember), or grey how many are running. Phone
  shows ready jobs from the other rackets plus unread texts; a text that arrives while you are elsewhere buzzes the
  Phone tab. Hideout shows a small pulsing ember dot (no number) when the next hideout becomes affordable; screen
  readers hear "you can afford a bigger hideout". The dot is news, not a permanent light: it goes out once the Your
  hideout panel has been on screen while you could afford that level (remembered per boss in localStorage
  `rl.hqSeen`), and comes back only for the next level. The panel's ember glow pulses for half a minute after that
  first sight, then sits lit without pulsing.
- **Desktop (≥1024px):** left navigation rail (logo, sections, profile card), top status bar (Stash, Clean,
  Heat gauge, Respect/rank progress, Jail/Lay-low chip), content area with card grids. 760–1023px: the rail shrinks
  to icons. Hideout and Street are full-width pages; the Phone is a handset (a 390px screen with 46px corners, a
  metal bezel, a punch-hole camera, side buttons and a glare) standing on a dimmed noir desk, its apps scrolling
  inside it, with an "Esc · Back" hint beside it.
- **Mobile (<760px):** compact two-row status bar (your portrait, Stash, Clean, Ledger chip / Heat, Rank, music),
  bottom tab bar (Hideout, Phone, Street), modals as bottom sheets. Every tap target ≥ 44px. With a burner the Phone
  route is the phone itself: the status bar steps aside and the phone fills the screen above the tab bar, with its
  own status strip (local time ticking each minute, CARMINE TEL, signal, battery) and the chips the status bar would
  have shown (jail, laying low, an event waiting, lost contact). Cash and heat never leave the screen: every app's
  header carries a wallet line (stash, clean, heat), and the home screen's widgets show them live.

## Screens

1. **Title / Sign-in:** rain over a black skyline under a red moon, the RED LEDGER logo, "What do they call you?",
   pick your boss portrait from six generated faces, set a password.
2. **Hideout (dashboard):** boss portrait hero with rank & empire value and the hourly books; then **Your hideout**,
   a wide panel right under the hero. On desktop: on the left the scene of where you live now
   (`.hideout-scene[data-level]`, see *Hideout scenes*; it fills the height of the text beside it), with a small
   "Lv N" tag; on the right its name, beds and job slots, then a dashed "Next" box: a small still of the next place
   (dimmed while you save, lit once you can afford it, its medallion in the corner) and its name, what it adds
   (+beds, +1 job slot when it changes), the move-in cost, a green savings bar of your cash toward it and
   **Move in**. Past level 9 the small still carries a plate with the next tier's numeral. Below 1024px the panel
   stacks: the scene runs full width (2:1 on tablets, 4:3 on phones) with its title card (name, beds, job slots)
   laid over the bottom on a dark scrim, and the tag reads "Your hideout · Lv N"; the Next box sits below. On phones
   the hero drops the Ledger-position chip (the status bar already shows it) and its hourly books, which become their
   own card after the jobs; on phones shorter than 640px the cash split goes too and the panel tightens. The hideout
   scene starts above the fold on every phone. When you can afford the move the box turns solid, the panel glows ember and says "Ready
   to move". Moving in crossfades the scenes: the old place fades and drifts back under the new one, which settles
   in from a slight push-in with a flash of light, while the name and the next place rise in; a toast says "You
   moved into the …" (named from the server's answer). Only the device that pressed **Move in** plays it; another
   signed-in device just shows the new place, and a **Move in** pressed there at the old price is refused ("You
   already moved. Check the new price.") instead of buying a second level. With reduced motion the swap is instant. If the button can no longer be pressed afterwards,
   keyboard focus moves to the panel. `#/hideout/move` (Crew → Upgrade hideout) scrolls the panel up under the
   status bar (far enough that **Move in** clears the phone tab bar) and focuses it. Below: active operations, **Next unlocks** (what the next rank opens: jobs, crew roles,
   fronts, gear and payroll contacts as compact icon chips, one of each kind first, at most six and then a "+N more"
   chip that opens the rest, plus "N respect to Rank"; past Kingpin a line on Legend
   tiers raising every payout), Consigliere tip, crew summary, recent business and The Wire. On narrow screens
   the panels run in that order: jobs, the books (phones), next unlocks, tip, crew, log, Wire.
3. **The Street:** the street jobs only (the first racket) and the street runs on the clock, with **Collect** /
   **Collect all** for those; jobs from the other rackets are counted in a line that leads to the phone. Before the
   burner a banner counts the cash still missing for one. Job cards (icon, name, flavor, cost, time, payout, heat,
   risk meter, required crew chips) → crew assignment sheet with live risk/payout preview → running jobs with
   countdown → collect. With every slot busy, "More slots" leads to the hideout panel (`#/hideout/move`).
4. **No phone** (the Phone tab before the burner): a dead burner on Two-Tone's pawn counter (a tagged $600 handset
   next to a smoking match), "Nobody can reach you. You can't reach anybody.", one button **Buy a burner · $600**
   (disabled, with a green bar of your cash toward it, until you can afford it), and the six apps it opens, dimmed.
   Buying it plays a ~3 s boot (black glass, the mark and "No SIM", "SIM found · Carmine Tel", the wallpaper, the
   widgets rising and the apps popping in) that a tap or any key skips and reduced motion leaves out; then the
   Consigliere's first text drops in as a notification.
5. **The Phone** (with a burner; [docs/PHONE.md](PHONE.md)): it looks and behaves like a phone. A rain-on-glass noir
   wallpaper (drawn once, not per tick) under one strict four-column grid: frosted-glass widgets snapped to it, the
   **Stash** (4×2: dirty and clean, live, the hourly flow and where it is washed), **Heat** (2×2: a 270° ring in the
   gauge's colours, the band and how fast it cools), **On the clock** (2×2: the next two runs, then a red **Collect**
   or **Find work**) and **The Wire** (4×1, the newest line; it opens the Wire app); a row of four apps, page dots and
   a frosted dock (Jobs, Crew, Market, Messages). App icons are uniform squircles of dark glass with one glyph each in
   a palette colour (ember, bone, cash green for Fronts), white labels, classic red badges; pressing one dims it. An
   app that is not open yet shows a padlock; opening it says what it holds, "Opens at <rank>" and a respect bar. When
   an app unlocks its padlock pops off and the tile glows once. Apps zoom out of their icon into a native frame: a
   navigation bar (back chevron, title) over a quiet wallet line, then inset grouped lists with pill buttons
   (red for the action a row exists for); closing shrinks them back into the icon, nested pages slide.
   - **Jobs:** a segmented control for Narcotics, Arms, Rackets, Heists and Vice (a locked one dimmed with a padlock),
     **On the clock** as rows (a thin bar or Collect), then one row per job: name, "40s · $253–$363 · 5% risk", the
     crew it needs, and a red **Plan** pill. Plan opens the planner as the phone's sheet.
   - **Crew:** Roster and Recruit. Roster rows (round face, role, level, where they are, loyalty as a small bar) open
     a sheet with the meters and Train (red) / Bonus / Fire; candidates carry a red "Hire $X" pill.
   - **Black Market:** heat as one card (number, band, bar, Lay low, a red Grease), bail when jailed, equipment rows
     with level pips and a red price pill. (The hideout upgrade lives on the Hideout screen only.)
   - **Fronts:** figures (clean income, laundering), owned rows with Upgrade, for-sale rows with Buy.
   - **Contacts:** the Consigliere and Two-Tone (to their threads) and the payroll: the cop, detective, captain,
     judge and senator you can put on it.
   - **The Ledger:** your seat, then a row per boss (place, face, rank, a green empire value); a row opens that boss's
     public dossier.
   - **The Wire:** city news, one headline per row.
   - **Messages:** texts from Matteo Ferro (the Consigliere) and Nico "Two-Tone" Bellandi, worked out on the client
     from your progress (`PHONE_TEXTS` in `shared/content.js`: the boot, crew, heat, jail, each rank, each Legend
     tier). They teach the apps (a text can carry a button that opens one); read and unread are kept per boss in
     localStorage `rl.phone` and on the server (`state.phone`, so every device agrees), unread ones badge the Messages app and the Phone tab. A burner only receives: dialogue
     events stay face to face, as modals.
   - **Settings:** your profile (to the Dossier), a music switch and volume, a sound-effects switch and volume, sign out.
6. **Tutorial:** the Consigliere points at the stash, the Street tab, the heat gauge and, last, the Phone tab ("get
   yourself a burner"); crew, fronts and the Ledger are taught later by text.
7. **Dossier** (from your portrait): the confidential file (polaroid, facts, a taped-in "Known residence" print of
   your hideout), your stats, **Settings** (music, sound effects, sign out, sign out everywhere), log, credits. Public dossiers of other bosses
   carry the same residence print (with police lights at Blazing heat or worse).
