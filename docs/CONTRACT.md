# RED LEDGER — Build Contract

The single source of truth that every part of the code base follows. Read `docs/DESIGN.md` for the *why*.
If this document and the code disagree, fix the code (or, if the contract is wrong, fix both and say so).

## 0. Stack & conventions

- Node.js ≥ 22.13, ES modules everywhere (`"type": "module"`). No TypeScript, no bundler, no build step at
  runtime. Dependencies: `express@5`, `pg` (only used when `DATABASE_URL` is set). Database: built-in
  `node:sqlite` by default (file `data/redledger.db`, override with `DB_PATH`), Postgres when `DATABASE_URL` is
  set. Tests: `node --test` (`npm test`).
- Browser: vanilla ES modules, no framework, no CDN. Everything is self-hosted (icons, fonts).
- `shared/` holds pure modules used by **both** server and browser. Express serves it at `/shared/*`.
  The browser imports `/shared/data.js`, `/shared/formulas.js`, `/shared/format.js`, `/shared/content.js`.
  **Everything under `shared/` is public.** Data the player must not read (dialogue odds and effects) lives under
  `server/`: dialogue events and outcome lines are in `server/game/story.js`, never served.
- The server is authoritative for every number. The browser only previews with the same formulas.
- Times: server timestamps are epoch **milliseconds**; durations in game data are **seconds**.
- Money is a JS number (may become very large). Display with `formatMoney` from `shared/format.js`.

### File ownership (who may edit what)

| Area | Files |
|---|---|
| Foundation (already written) | `shared/data.js`, `shared/formulas.js`, `shared/format.js`, `scripts/*`, `public/assets/*`, `public/css/fonts.css`, `docs/*` |
| Server | `server/**`, `test/**`, `Dockerfile`, `.dockerignore`, deploy files |
| Client | `public/index.html`, `public/css/app.css` (and other new css files), `public/js/**` **except** `public/js/portraits.js` and `public/js/hideouts.js` (this includes the music player `public/js/music.js`) |
| Portraits | `public/js/portraits.js`, `public/dev/portraits.html` + `public/dev/portraits.js` (dev preview page, served only in dev mode) |
| Hideout scenes | `public/js/hideouts.js`, `public/dev/hideouts.html` + `public/dev/hideouts.js` (dev preview page, served only in dev mode), `test/hideouts.test.js` |
| Writing | `shared/content.js` (characters, tutorial, tips, title quotes), `server/game/story.js` (`EVENTS`, `OUTCOME_LINES`) |

Foundation files may receive bug fixes from anyone, but keep exported names and semantics stable and mention
the change in your report.

## 1. Assets

- **Icons:** sprite at `/assets/icons.svg`; ids are `gi-<name>` where `<name>` is a game-icons.net name (or one of
  the game's own glyphs in `CUSTOM`, such as `fedora-crew`). The list of available names is `/assets/icons.json` (and
  `ICONS` in `scripts/build-icons.mjs`). Always build the markup with `icon()` from `public/js/ui.js`: it uses
  `SPRITE` from `public/js/sprite.js`, the sprite's address with a content hash (`/assets/icons.svg?v=…`), because
  the sprite is cached for a day and an unversioned address would draw a newly added icon as nothing in a browser
  that kept the old sprite. Icons use `fill="currentColor"`, so color them with CSS `color`. To add icons: append to
  `ICONS` and run `npm run build:icons` (it rewrites the sprite, `icons.json` and `sprite.js`; a test checks the hash
  and that every icon the client names is in the sprite).
- **Fonts:** `/css/fonts.css` declares `Oswald`, `Playfair Display` (normal+italic), `Special Elite`, `Inter`.
- **Music:** `public/assets/audio/smooth-criminals.mp3` (“Smooth Criminals”, 128 kbps stereo MP3, 3:28, tags
  stripped, a soft fade at the end so the loop point is smooth). It is the owner's own track (made with Suno, all
  rights reserved), not an open-licensed asset: do not re-encode, rename or redistribute it separately. The server
  serves `.mp3` with `Cache-Control: public, max-age=604800` and answers byte-range requests (206) so it streams.
  Only `public/js/music.js` loads it (see §6).
- Credits: icons are CC BY 3.0 (Lorc, Delapouite & contributors, game-icons.net) and must stay credited in
  `CREDITS.md` and in-game (Dossier → Credits). Fonts are SIL OFL. The music is credited in `CREDITS.md` and in-game
  (Dossier → Credits).

## 2. HTTP API

All endpoints are under `/api`, JSON in and out. Authentication is an HttpOnly cookie `rl_session`
(SameSite=Lax; `Secure` in production). **Every non-GET request must send the header
`X-Requested-With: RedLedger`**, otherwise the server answers 403 (CSRF guard).

Success: `200 { ok: true, ...payload }`. Failure: `4xx/5xx { ok: false, error: "Human readable sentence.", code?: "string" }`.
Unauthenticated access to a protected endpoint: `401 { ok:false, error:"Not signed in.", code:"auth" }`.
Malformed requests (bad JSON: `code:"bad_json"`; other client errors such as a bad percent-encoded URL:
`400 code:"bad_request"`; bodies with a `Content-Encoding` (gzip/deflate are never inflated): `415 code:"bad_request"`;
over 10 KB: `413 code:"too_large"`) are answered plainly and **not logged**. Off `/api` they are plain text.

| Method & path | Body | Payload |
|---|---|---|
| `GET /api/health` | | `{}` |
| `POST /api/auth/register` | `{ name, password, avatar: { seed, gender } }` | `{ me }` + cookie |
| `POST /api/auth/login` | `{ name, password }` | `{ me }` + cookie |
| `POST /api/auth/logout` | | `{}` |
| `POST /api/auth/logout-all` | | `{}` (ends every session of the player, this one included; clears the cookie) |
| `GET /api/me` | | `{ me }` |
| `GET /api/state` | | `{ view }` |
| `POST /api/ops/start` | `{ opId, crewIds: [] }` | `{ view, result: { run } }` or, if a raid fired, `{ view, result: { outcome } }` |
| `POST /api/ops/collect` | `{ runId }` | `{ view, result: { outcome } }` |
| `POST /api/ops/collect-all` | `{ cats?: [categoryId] }` (only those rackets; optional, no client sends it today) | `{ view, result: { outcomes: [] } }` |
| `POST /api/crew/hire` | `{ candidateId }` | `{ view, result: { member } }` |
| `POST /api/crew/reroll` | | `{ view }` |
| `POST /api/crew/fire` | `{ crewId }` | `{ view }` |
| `POST /api/crew/train` | `{ crewId }` | `{ view, result: { member } }` |
| `POST /api/crew/bonus` | `{ crewId }` | `{ view }` |
| `POST /api/fronts/buy` | `{ frontId }` | `{ view }` |
| `POST /api/fronts/upgrade` | `{ frontId }` | `{ view }` |
| `POST /api/hideout/upgrade` | `{ level? }` (the level the client is moving from) | `{ view }`; a `level` that is no longer the player's hideout (another device moved first) is refused: `400 code:"stale"` |
| `POST /api/upgrades/buy` | `{ upgradeId, level? }` (the level the client is buying from) | `{ view }`; a `level` that is no longer the player's (the burner bought in another tab) is refused: `400 code:"stale"` |
| `POST /api/payroll/hire` | `{ payrollId }` | `{ view }` |
| `POST /api/payroll/drop` | `{ payrollId }` | `{ view }` |
| `POST /api/heat/laylow` | `{ on: boolean }` | `{ view }` |
| `POST /api/heat/bribe` | | `{ view }` |
| `POST /api/jail/bail` | | `{ view }` |
| `POST /api/events/choose` | `{ optionId }` | `{ view, result: { title, text, effects: ["-$400", "Heat -15", …], unlock?: 'vice' } }`; `unlock: 'vice'` when the choice was Roxie's word (the Nightlife racket, id `vice`, opens; the client shows it as a promotion) |
| `POST /api/roxie/visit` | — | `{ view, result: { visit: 'roxie' } }`: Roxie's event is now waiting (`view.event`). Before her word (Nightlife racket shut) it is her offer, `roxie_offer`, and needs `VICE_RESPECT` (250, `shared/data.js`) respect: below it `400 code:"respect"` ("Roxie does not talk business with a nobody…"). After her word it is one of her visits (`roxie_tip`, `roxie_fine`, `roxie_warning`, not the last one again). Also no other event waiting, not in jail, and not before `state.roxieAt` (she is back `ROXIE_VISIT_MINUTES` = 30 after each meeting, the offer included) |
| `POST /api/tutorial/done` | | `{ view }` |
| `POST /api/phone/sync` | `{ booted?, got?: { textId: ms }, read?: [textId] }` | `{ view }`; merges what this device's burner has seen into `state.phone` (earliest times win, read only grows, unknown text ids are dropped). Needs a burner (`400` otherwise). |
| `POST /api/play/start` | `{ kind, ref?, reduced? }` (`kind`: `work tip squeeze chase yard`, plus `drill` in dev mode; `reduced: true` when the device asks for reduced motion, anything else is dropped) | `{ view, result: { play, forfeited? } }`; `play = { id, kind, ref, engine, skin, params, goAt, deadline, issuedAt, meta, now }`. Hands-on rounds: [docs/plays/README.md](plays/README.md) §2. Release 1 kinds answer `400 code:"not_open"` ("Not open yet.") until their feature ships; `squeeze` has no start (`400 code:"no_start"`: a collect deals it, [docs/plays/squeeze.md](plays/squeeze.md)); an unknown kind is `400 code:"bad_kind"` |
| `POST /api/play/finish` | `{ id, inputs }` (`inputs` deep-copied through a whitelist: [docs/plays/README.md](plays/README.md) §2) | `{ view, result: { report } }`; `report = { id, kind, grade, stamp, parts, score, effects, fault?, late?, next?, … }`. Malformed, early or impossible inputs are graded as the worst grade, not refused; a used or unknown id is `400 code:"play_gone"` |
| `POST /api/play/forfeit` | `{ id }` | `{ view, result: { report } }` (the kind's neutral result) |
| `POST /api/play/next` | `{ id, choice: 'walk' \| 'again' }` | `{ view, result: { report } }` or `{ view, result: { play, forfeited? } }` |
| `POST /api/play/pass` | `{ kind, ref? }` | `{ view, result: {} }` (let an offer go) |
| `GET /api/leaderboard?limit=100` | | `{ rows, you, total }` |
| `GET /api/wire?limit=40` | | `{ items }` |
| `GET /api/players/:id` | | `{ profile }` |

**Dev-only endpoints** (registered only when `RL_DEV=1` **and** `NODE_ENV` is unset, `development`, `dev` or `test`
(any letter case) **and** `PORT` is not 80/443 **and** no `DATABASE_URL` is set; otherwise the server prints a loud
`RL_DEV=1 IGNORED` warning. The `/dev/*` preview pages are only served in that mode too):
`POST /api/dev/grant { cash?, clean?, respect?, heat? }` adds the amounts (heat sets the value),
`POST /api/dev/finish` makes every active run finish now (`endsAt = now`, its start moved back by as much, so the run
keeps its planned time and a job ended early still counts as the length it was planned at), clears jail and brings
Roxie back to the avenue (`roxieAt = now`),
`POST /api/dev/event { eventId? }` spawns a pending dialogue event (random eligible one when no id).
`POST /api/dev/jail { seconds? }` puts the boss in jail for `seconds` (10-3600, default 120) as a bust would.
`POST /api/dev/bust` ends every active run now (moved back the same way) with risk 1 and no botch, so the next
collect is a bust (The Getaway QA; "No job on the clock to bust." when there is none).
`POST /api/dev/tip { kind?, fuseS? }` puts a street tip of that kind on the street now (any rank; `fuseS` shortens
its fuse), or with no kind makes the next tip due at the next `GET /api/state` ([docs/plays/tips.md](plays/tips.md)).
All return `{ view }`. Dev mode also adds the `drill` play kind: `POST /api/play/start { kind: 'drill', ref }` with
`ref` = a built engine's id (`sort:crates` or `sort:door` for a deck, `count:roll`, `count:envelope` or
`count:register` for the COUNT's art, `lift:navy` or `lift:tweed` for the LIFT's coat; add `:practice` for a practice
round) deals a
real round with no game effect, for the stage and QA ([docs/plays/README.md](plays/README.md) §8). Outside dev mode it
does not exist.

- `me = { playerId, name }`.
- Names: 3–20 code points after trimming (inner whitespace collapsed), only letters (`\p{L}`), decimal digits, spaces
  and `.'_-`, at least one letter, no invisible (default-ignorable) characters, every letter from one script (Han,
  kana and Hangul count as one). Unique case-insensitively (409) **and** by look-alike skeleton
  (`server/identity.js`: NFKC, Cyrillic/Greek → Latin, `I`/`1` → `l`, `0` → `O`, `rn` → `m`, `vv` → `w`; 409 for a
  look-alike of an existing name). Story characters' names, honorific forms and nicknames (`NPCS`) are reserved (400).
  Passwords: 6–100 chars. `avatar.seed` is an integer 0..2³¹−1,
  `avatar.gender` is `'m'` or `'f'`.
- Leaderboard `rows`: `[{ position, playerId, name, rankIndex, rankTitle, score, cash, crew, avatar, isYou }]`
  sorted by score desc; `you = { position, score } | null`; `total` = number of players.
- Wire `items`: `[{ id, t, kind, text, playerId, playerName }]`, newest first. kinds: `join`, `rank`, `heist`,
  `bust`, `raid`, `front`, `event`, `leader`, `crew`, `vice` (a Nightlife job that made the papers; labelled "After dark"), `blood` (a violent
  job that did).
- Profile: `{ playerId, name, avatar, rankIndex, rankTitle, score, breakdown: {cash, crew, fronts, property, crewMult},
  crewCount, crewByRole: {role: n}, fronts: [{ id, level }], hideout, heatLevel, stats: { opsSuccess, busts,
  earned, raids }, joinedAt, lastActive, position }`. `score = round((cash + crew + fronts + property) × crewMult)`
  (see `empireValue`). Never expose cash split, log, password data, or events.
- Rate limits (429 `{ ok:false, error:"Slow down.", code:"rate" }` or a sentence for the auth limits): auth endpoints
  10/minute/IP; successful sign-ups 8/hour/IP (only created accounts count); 5 failed sign-ins per account name per
  15 minutes from any IP (checked before the password hash, cleared by a success); mutating game endpoints 20 burst
  at 10/second per player; `GET /api/state` 40 burst at 10/second per player; other GETs (Ledger, Wire, dossiers)
  30 burst at 5/second per player, or per IP when signed out. The client IP is the socket address unless
  `TRUST_PROXY` says otherwise (§8), so a forged `X-Forwarded-For` gets no fresh bucket.
- Caches: the Ledger top 200 + total and the Wire are served from 5-second single-flight caches (dropped on a new
  #1, a sign-up, a ghost prune or a Wire post); your own Ledger line is always fresh. `/api/state` polls reuse a
  position up to 30 s old; actions and `GET /api/leaderboard` refresh it.
- Sign-up news: at most one named `join` Wire post per 2 minutes; the quiet sign-ups in between are summed up in
  one nameless post.
- Security headers: CSP `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self';
  font-src 'self'; connect-src 'self'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: same-origin`. JSON body limit 10 KB.
- **XSS:** player names and any server text are plain text. The browser must escape them before inserting HTML.

## 3. State (persisted per player, JSON)

```js
{
  v: 1,
  name, avatar: { seed, gender },
  createdAt, lastTick, lastActive,         // ms
  stash, clean,                            // dirty cash, clean money
  respect, heat,                           // heat 0..100
  layLowUntil: 0,
  layLowLockedUntil: 0,                    // the part of a lay-low imposed by a dialogue (cannot be ended early)
  layLowBonus: 0,                          // heat shed beyond the normal rate while laying low by choice
  jail: null | { since, until, bail, reason, yard, term },  // bail = full bail amount at `since`; yard: Do Your Time's count (docs/plays/yard.md); term: the sentence's identity
  hideout: 1,
  upgrades: { burners: 0, scanner: 0, fake_ids: 0, vault: 0, armored: 0 },
  payroll: { beat_cop: false, detective: false, captain: false, judge: false, senator: false },
  crew: [Member],
  recruits: { list: [Candidate], refreshAt },
  fronts: { [frontId]: { level, invested } },
  active: [Run],
  pattern: { [opId]: { n, t } },
  buffs: [{ id, kind: 'payout', value, cat: null | categoryId, uses, label, expiresAt }],  // expiresAt ms (absent: never)
  event: null | EventInstance,             // server-side; the view exposes a sanitized form (see §4)
  nextEventAt,
  recentEvents: [eventId],                 // last few events seen (newest first), make repeats less likely
  storyFlags: [flag],                      // choices dialogues remember (e.g. 'madam_partner'); server-only, like recentEvents.
                                           // 'vice_open' (formulas VICE_FLAG): Roxie gave her word, the Nightlife racket is open; the view
                                           // says so as state.flags.viceOpen (viceOpen(state) reads either)
  roxieAt: 0,                              // Roxie is off Pell Avenue until then (Find Roxie, POST /api/roxie/visit)
  eventCooldowns: { [eventId]: ms },       // repeatable events with a `cooldown` cannot come back by chance until then; server-only
  log: [{ t, kind, text }],                // newest first, max GAME.maxLog; kinds: op bust raid crew front upgrade event rank wage jail system
  stats: { opsStarted, opsSuccess, opsBotched, busts, raids, earned, seized, wagesPaid, bribesPaid, eventsSeen, jailSeconds, bestScore,
           rounds, perfects, perfectStreak, bestPerfectStreak, squeezed, squeezeStreak, bestSqueezeStreak, getaways, closeCalls },  // the second line: plays
  flags: { tutorialDone: false, phoneChecked: true, phoneGrandfathered?: true, burnerAt?: ms,  // the phone migration; when the first burner was bought (docs/PHONE.md)
           viceChecked: true, viceGrandfathered?: true, metRoxie?: true },  // Roxie's word migration (below); she has made her offer
  phone: { booted: 0, got: { [textId]: ms }, read: { [textId]: 1 } },  // the burner's memory, shared by every device (POST /api/phone/sync)
  // Plays (docs/plays/README.md §4):
  plays: { open: null | Play, seen: { [engine | 'sort:<deck>']: n }, squeeze: [], chase: null,  // public; one stage play at most
           choice: null | { id, kind, ref, engine, skin, meta, options, until } },
  hidden: { plays: { [playId]: { at, seed?, secret? } },    // server-only (seeds, secrets); the view strips it wholesale
            squeeze?: { [id]: { L, at } } },                // where each open squeeze snaps (docs/plays/squeeze.md); gone when empty
  day: { b: [[hourIndex, { [counter]: n }]] },              // the rolling 24 h ledger, at most 24 hourly buckets
  tips: { offer: null | Offer, nextAt: 0, lastKind: null, n: 0, gap?, snitchAt?, quietAt?, kinds?, times?, cools? },
                                           // Street Tips (docs/plays/tips.md): one offer on the street at most
  seq: 1                                   // id counter for crew/runs/buffs/candidates/plays
}
Member    = { id, name, nick, gender, seed, role, level, xp, skill, loyalty, invested, hiredAt, runId: null, jailUntil: 0, hurtUntil: 0, wageMult: 1,
              npc?: npcId }                // story crew only (see below): the NPC whose name and portrait the member carries
Candidate = { id, name, nick, gender, seed, role, level, skill, loyalty }      // price = hireCost(candidate, bedsUsed(state))
Run       = { runId, opId, startedAt, endsAt, crew: [ids], cost, risk, botch, payMin, payMax, respect, heat, jailSeconds, seizeFrac, arrestChance,
              planned,                     // ms, set at start (older runs: endsAt − startedAt)
              mods: { shave, heat, loyalty },   // what plays did to this run, clamped (docs/plays/README.md §12)
              work: { n, done: [], lastAt } }   // Work It rounds for this run (older runs: n 0)
```

Crew status is derived with `crewStatus(m, now)`: `jailed` › `busy` (has runId) › `hurt` › `idle`.

**Story crew.** A role with `story: true` (today only `courtesan`) is never recruited (`HIRE_ROLES` = `ROLE_ORDER`
without story roles), never works jobs (`validateOp` refuses with `offJobs`; `worksJobs(m)` is false, like a lawyer
on retainer), is never trained, and keeps her own rooms: `bedsUsed(state)` (the hideout's beds and the hire-price
crew count) leaves story members out. Her passive and her wage (the client labels it "her cut") work like anyone's.
Only a dialogue effect `joinCrew: key` brings one in, built from `STORY_CREW[key]` in `server/game/story.js` (name
from `NPCS[key]`, `npc: key`, level 1, `invested: 0`), and never a second copy while she is on the crew. When her
loyalty reaches 0 she leaves with her own Log line and Wire item (`STORY_CREW[key].walkout`), and firing her logs
`STORY_CREW[key].fired`, instead of the generic lines.

## 4. The view (what `GET /api/state` and every action return)

```js
view = {
  now,                      // server ms; the browser keeps an offset to its own clock
  state,                    // the persisted state with `event`, `recentEvents`, `eventCooldowns`, `storyFlags` and `hidden` removed
                            // (`hidden` holds play seeds and secrets: docs/plays/README.md §5; `state.plays` stays)
  event: null | { id, npc, crew: null | { id, name, nick, gender, seed, role, npc? }, title, text,
                  options: [{ id, label, hint, cost, disabled, reason }] },   // cost already scaled; text tokens already filled
  derived: {
    rank,                   // rankForRespect(state.respect)
    heat: { value, level }, // level = heatLevel(heat)
    mods,                   // empireModifiers(state, now) — includes all hourly rates and layLowMult (1 or GAME.layLowDecayMult)
    hideout,                // hideoutInfo(state.hideout)
    empire,                 // empireValue(state) = { total, cash, crew, fronts, property, crewMult }
    bail,                   // bailCost(state.jail, now)
    bribeCost,              // bribeCost(heat, rank.index)
    rerollCost,             // rerollCost(rank.index)
    position                // current leaderboard position (1-based) or null
  }
}
```

### Outcome (returned by collect / raid)

```js
{ type: 'success' | 'botched' | 'busted' | 'raid', opId, runId, title: 'CLEAN JOB' | 'SIDEWAYS' | 'BUSTED' | 'RAIDED',
  line,                    // flavor sentence from OUTCOME_LINES
  payout, respect, heatDelta, seized, jailSeconds,
  crewArrested: [{ id, name }], crewLevelUps: [{ id, name, level }],
  rankUp: null | { from: { index, title }, to: { index, title } },
  event: boolean,          // true if a dialogue event is now pending (view.event)
  squeeze?: { id, runId, base, flares, full, until, issuedAt, who, line, flare, coach, streak } }
                           // a single collect that deals The Squeeze (docs/plays/squeeze.md); never on Collect all
```

## 5. Engine rules (server/game)

All randomness goes through an injectable RNG (`() => number in [0,1)`), defaulting to `crypto`-backed random, so
tests can be deterministic.

**tick(state, now)** runs before every read/action and in a background sweep every 5 minutes:
- Passive window: from `lastTick` to `min(now, lastActive + GAME.offlineCapHours h)`; simulate in ≤10-minute steps
  using `empireModifiers` at each step: `stash += dirtyPerHour·h`; `clean += cleanPerHour·h`; then pay
  `wagesPerHour + upkeepPerHour` from stash, then clean. Unaffordable: drop all payroll first (log it), then every
  crew member loses `GAME.wageMissedLoyaltyPerHour × unpaidShare × h` loyalty. Then launder
  `min(stash, launderPerHour·h)` from stash to clean. Track `stats.wagesPaid`.
- Heat decays by `heatDecayPerMin × minutes` over the **full** elapsed time (not capped), never below 0.
  Laying low multiplies the rate by `GAME.layLowDecayMult` only while **no run is in progress**
  (`jobsRunning(state, t)`: some run has `endsAt > t`; finished, uncollected runs do not count). `mods.layLowMult`
  says which factor applied. Steps also break at `layLowUntil`, `layLowLockedUntil` and, while laying low, at each
  run's `endsAt`. Heat shed beyond the normal rate during a chosen (not locked) lay-low accrues in `layLowBonus`:
  `normal = heatBefore − (heatDecayPerMin / mods.layLowMult) × minutes`, `layLowBonus += max(0, normal − heat)`.
- Clear expired `jail`, `layLowUntil` (with `layLowLockedUntil` and `layLowBonus`) and buffs past `expiresAt`.
  Crew with loyalty ≤ 0 walk out (log).
- If `now ≥ recruits.refreshAt`: generate a new candidate list, `refreshAt = now + recruitRefreshMinutes`.
- `lastTick = now`. Actions (not reads or the sweep) set `lastActive = now`, except housekeeping that changes
  nothing worth playing for: `tutorial/done` and ending a lay-low that is not running are **passive** and do not
  refresh the offline cap.
- Missed wages never push loyalty below 1 on their own (`loyalty = max(min(loyalty, 1), loyalty − loss)`), so an
  income gap while offline cannot empty the crew; members already at 0 still walk out.
- `addLog` keeps `log` newest-first even for back-dated lines (e.g. a jail release stamped `jail.until`).

**Roxie's word (the Nightlife racket).** The racket players read as Nightlife keeps the id `vice` everywhere in code
and data (`cat: 'vice'`, `vice_open`, `VICE_RESPECT`, `vice.css`), so saves and links stay stable; no text a player
reads says "vice" (`test/vice.test.js` checks content and code). Every Nightlife job needs the story flag `vice_open`:
`validateOp` refuses without it (`VICE_LOCKED`: "The Nightlife racket runs on Roxie's word. Find her on Pell Avenue
once you have 250 respect."), on the server and in the browser. From `VICE_RESPECT` respect Roxie makes her offer: on
the next collect that can bring a dialogue (no event waiting, `nextEventAt` passed; once, until `flags.metRoxie`), by
chance later (`roxie_offer`, `cooldown` 6 h), or at once with Find Roxie. Taking it (`effects.flag: 'vice_open'`)
opens the racket: respect, a Log line (`rank`), a Wire post (`vice`, naming the boss) and `result.unlock = 'vice'`.
Saying no leaves the door open. Runs already on the clock always finish. **Migration**, once per save
(`flags.viceChecked`, set on new bosses): a boss at `VICE_RESPECT` or more who had met Roxie or worked Nightlife (a
Nightlife run on the clock, in `pattern`, or in the Log) keeps the racket (`vice_open`, `flags.viceGrandfathered`);
anyone else goes through Roxie, and a `metRoxie` from the old chance meeting is cleared so her offer comes.

**Start operation:** tick → `validateOp` (400 with its message) → if `heat ≥ GAME.raidHeat` and
`rng < GAME.raidChance`: **raid** (seize `min(0.9, raidSeize × seizeMult)` of the unprotected stash, freeze
`raidCleanSeize × (1 − protect)` of clean money, jail `raidJailSeconds × jailMult` with the bust bail formula
below (avgPay = the op's base average pay), heat −30, nothing started, no cost paid) → else pay `op.cost` (stash
first), take `opPreview(state, op, crewIds, now)` as the run snapshot, `endsAt = now + time·1000`, consume one use
of each buff in `buffIds`, `heat = min(100, heat + op.heat)`, `pattern[op] = { n: runs + 1, t: now }`, set each
member's `runId`, `stats.opsStarted++`.

**opPreview payouts:** `payMult = rankPayoutMult(rank) × (1 + crew payout bonuses + buffBonus)` with
`rankPayoutMult(r) = (1 + GAME.rankPayoutBonus)^r`. Buffs come from `payoutBuffs(state, op, now)`: live payout buffs
(not past `expiresAt`) whose `cat` is the op's category, then general ones (`cat: null`), oldest first, added up to
`GAME.maxBuffBonus`; buffs past the cap are not used (`buffIds` lists only the used ones, `buffBonus` their capped
sum). General buffs skip trivial jobs: average base pay below `GAME.buffMinPayShare` × the best average base pay
among ops unlocked at the player's rank. `patternRuns` never counts a run as remembered longer because `now` reads
earlier than `pattern.t` (clock skew).

**Collect:** run must exist and `endsAt ≤ now + 1000`. Roll `rng < run.risk` → busted; else `rng < run.botch` →
botched; else success.
- success: `payout = randInt(payMin, payMax)` to stash; `respect += run.respect`; each member +`run.respect` xp,
  +1 loyalty; `stats.earned`, `stats.opsSuccess`.
- botched: payout × random 0.3–0.5; respect and xp halved; heat +3; `stats.opsBotched`.
- busted: no payout; `seized = round(stash × (1 − mods.protect) × run.seizeFrac)`; jail for `jailSeconds` with
  `bail = max(100, round(0.25 × avgPay + 50 × rankScale(rank) ^ 0.85))` (avgPay = (payMin + payMax) / 2), reason
  `op.name`; heat + `GAME.bustHeat`; respect −25% of `run.respect`, never below the current rank's threshold (a bust
  costs face, never a rank); xp +25% of `run.respect`; each member: `rng < run.arrestChance` → `jailUntil = now + 2·jailSeconds·1000`, loyalty −10, else
  loyalty −3; xp +25%; `stats.busts`, `stats.seized`, `stats.jailSeconds`.
- Members: `runId = null`; level up while `xp ≥ xpForNext(level)` (subtract, `level++`, skill +2..6 capped 100).
- Rank-up → log; Wire post for ranks ≥ 3 (Associate).
- Event trigger: if no pending event, `now ≥ nextEventAt` and `rng < GAME.eventChanceOnCollect`, spawn one;
  `nextEventAt = now + eventCooldownMinutes`.

**Jail terms** (`server/game/jail.js`, used by busts, raids and dialogue outcomes): a new term while one is running
keeps the later release (`until = max(running.until, now + seconds·1000)`), and the charges stack: the new full
`bail` is what was still owed on the running term (`bailCost(running, now)`) plus the new charge, with
`since = now`. `stats.jailSeconds` grows only by the time actually added. `bailCost(jail, now) =
max(10, ceil(bail × clamp((until − now) / (until − since), 0, 1)))`, 0 once released, never above the full bail.
A term carries Do Your Time's count, `yard = { call, env, cut, caught, first, long }`: kept when a term merges into a
running one, fresh otherwise (`first` on the boss's very first term); a term without it reads as fresh
(`shared/play/yard.js` `yardOf`). It also carries its identity, `term` (the `since` of the fresh term it began as,
kept through merges; `termOf` reads `since` for a term without one), so a play started on one sentence never lands on
the next one after bail. `shortenJail(s, now, frac)` / `lengthenJail(s, now, frac)` move the release by a
share of the time left (a cut never sooner than now + 5 s), scale `bail` with the stay so `bailCost` moves by the same
share, and keep `stats.jailSeconds` honest ([docs/plays/yard.md](plays/yard.md) §2); `releaseJailBy(s, now, ms)` gives
time back with no floor and frees the boss when it covers the rest (The Getaway, [docs/plays/chase.md](plays/chase.md)).

**Other actions** (all tick first, validate, spend with "stash first, then clean", log a line, return the view):
hire (`bedsUsed(state) < crewCap`, price `hireCost(c, bedsUsed(state))`, `invested = price`), fire (not busy; others −2
loyalty), train (not busy, not a story member; `trainCost`; level+1, skill +2..5, `invested += cost`), bonus (`bonusCost`; loyalty
+`GAME.bonusLoyalty`, cap 100), reroll (`rerollCost`; new list; reset refresh timer), buy/upgrade front
(rank-gated, `invested` tracks all spending), hideout upgrade (`hideoutInfo(level).nextCost`), equipment
(`upgradeCost`), payroll hire (rank-gated, pay `upfront`, `stats.bribesPaid`) / drop, lay low on (`layLowUntil =
max(layLowUntil, now + layLowMinutes)`) / off (refused while `layLowLockedUntil > now`; adds `layLowBonus` back to
heat), bribe (needs heat ≥ 5; `bribeCost`; heat − `GAME.bribeHeatDrop`), bail
(`bailCost`; clears jail), tutorial done.

**Candidates:** pool size `recruitPoolSize + floor(hideout / 3)` (max 8). Roles: `HIRE_ROLES` with `ROLES[r].rank ≤
rank.index`, cheaper roles more common; at rank 0 the first two candidates are a Lookout and a Dealer. Level
`1 + floor(rng² × (1 + floor(rank/2)))`. Skill 25–85 (5% chance 85–99). Loyalty 55–80. Gender `'f'` ~35%.
Names: diverse (Italian, Irish, Jewish, Polish, Puerto Rican, Mexican, Russian, Chinese, Black American,
Greek…) first + last names, and a nickname ~60% of the time. Seed: random int 0..2³¹−1.

**New player:** stash `GAME.startCash`, hideout 1, fresh candidates, `nextEventAt = now + 3 min`, a welcome log
line, a Wire `join` post.

### Events (`server/game/story.js` → `EVENTS`, interpreted by `server/game/events.js`)

- Eligible: `minRank ≤ rank`, all `when` conditions hold (among them `respectMin`: at least that much respect;
  `flag` / `noFlag`: story flags), and a repeatable event's `cooldown` has run out. Pick by `weight`. Fill tokens `{player} {crew} {city}
  {amount}`. Store an `EventInstance` `{ id, npc, crewId, crewName, rankIndex, createdAt, options: [{ id, cost }] }`
  (costs scaled by `rankScale(rank)`; `rankIndex` is the rank at spawn, used for every amount of this event),
  expose the view form (§4).
- Choose: option must exist and not be disabled (affordable; required role has an idle member). Pay cost. Pick an
  outcome by normalized `chance` (+ `boost`). Apply effects: `cash` × `rankScale(rank)`; `respect` ×
  `eventRespectScale(rank)` = `max(1, rankScale(rank) × GAME.eventRespectMult)`; `heat` absolute (clamped 0..100);
  `loyalty` all crew; `crewLoyalty`, `crewWageMult`, `removeCrew`, `hurtCrew` (minutes) on the `{crew}` target;
  `joinCrew: key` adds the story member `STORY_CREW[key]` (effect line "<first name> joins your crew"; nothing if
  she is already on the crew);
  `jail` seconds (bail `max(100, round((100 + 2·seconds) × rankScale(rank)^0.85))`, jail rules above); `layLow`
  minutes (also sets `layLowLockedUntil`: a promise cannot be broken early); `buff` added with a fresh id and
  `expiresAt = now + GAME.buffHours h`; `news` to the Wire. Negative cash larger than the player's money empties stash then clean, never below 0. Return
  `{ title, text, effects: [human-readable strings] }`.
- Targets: story members are only ever the `{crew}` target of events whose `when.role` is their role (with
  `lowLoyalty` too, only members of that role count); generic crew events, `lowLoyalty` included, pass them by.
- The server must validate content at startup (`validateContent()`), and a test runs it over all `EVENTS` and
  `STORY_CREW` (keyed by an NPC id, a story role, both walkout lines and the fired line; tokens `{player} {city}`).

### Scaling helpers (`shared/formulas.js`)

- `rankScale(r) = 2^min(r, 11)`: event cash and costs, bribes (`(150 + 25·heat) × rankScale^0.85`), bail
  (`… × rankScale^0.85`) and recruit rerolls (`150 × rankScale^0.8`) grow with rank up to Kingpin and then stay put.
- `rankForRespect(respect)` is constant-time and total: NaN counts as 0, Infinity as `Number.MAX_VALUE`.
- `empireValue(state) = { total: round((cash + crew + fronts + property) × crewMult), …, crewMult }` with
  `crewMult = 1 + GAME.crewScoreBonus × crew.length` (The Ledger score; `players.score` stores `total`).

## 6. Browser modules

- `public/js/portraits.js` (Portraits owner) exports:
  - `portraitSVG({ seed, gender, role }, { size = 200, mood } = {}) → string` — complete `<svg>` markup,
    deterministic for the same input, unique internal ids per call (safe to render hundreds on one page).
    `role` may be any ROLES id, `'boss'`, or undefined. (The client's `portrait()` in `ui.js` draws a member with
    `npc` through `npcPortraitSVG` instead, so a story crew member keeps her hand-tuned face on every card.)
  - `npcPortraitSVG(npcId, { size } = {}) → string` for every key of `NPCS` in `shared/content.js`.
  - `PORTRAIT_VERSION` (string).
- `public/js/hideouts.js` (Hideout scenes owner) exports:
  - `hideoutSceneSVG(level, { width = 640, height = 360, mood = 'night' } = {}) → string` — a complete, original
    procedural `<svg>` of the hideout at that level: 1 Back Alley … 9 Island Estate, then Fortress I, II, … (10+),
    which escalates with the tier. viewBox `0 0 640 360`, `preserveAspectRatio="xMidYMid slice"` (any box crops
    around the centre). `mood`: `'night'`, `'raid'` (police lights), `'dawn'` (pale haze); anything else is night.
    Pure and deterministic apart from a per-call id prefix (several scenes can share a page). No text, images,
    scripts, styles or external URLs; at most 30 KB a scene (enforced by `test/hideouts.test.js`). Odd levels (0,
    negative, NaN, strings) draw level 1; huge levels are capped at 99999.
  - `HIDEOUT_SCENE_VERSION` (string).
  The client never calls it directly in views: `hideoutScene(level, { mood, width, height, slot, extra })` in
  `public/js/ui.js` caches the string per (level, mood, size, slot) and wraps it in `<span class="scene-art"
  data-pk data-scene>`, so `morph()` skips the SVG on re-renders. Use a distinct `slot` for each place a scene can
  appear on one page (`hq`, `next`, `dossier`, `profile`), so two copies never share SVG ids. `hideouts.js` is not
  part of the title screen: `preloadScenes()` (ui.js, called when the game starts) imports it on demand and fills any
  empty `.scene-art[data-scene]` placeholder rendered before it arrived.
- `public/js/music.js` (Client owner) is the background music player: `initMusic()` (once, at startup),
  `musicToggle({ extra, key, text })` and `musicControls()` (HTML builders for the toggle button and the
  Dossier's Settings panel, `#settings`; the markup always reflects the current state, so `morph()` re-renders stay correct),
  `setMusic(on)`, `toggleMusic()`, `setMusicVolume(v)`, `musicStatus()` → `'off' | 'waiting' | 'playing' |
  'unavailable'` (also mirrored on `<html data-music>`). The preference is `localStorage['rl.music'] = { on, vol }`
  (default `{ on: true, vol: 0.35 }`). Nothing is created or downloaded before the first user gesture, or ever while
  the music is off. Controls use the delegated action `data-act="music"`; the key **M** toggles (not while typing,
  not with modifier keys). The toggle is pressed only while the music plays; in `'waiting'` (on but silent) it reads
  "Music paused" and a press starts the music instead of switching it off. After the OS pauses the element, only the
  toggle, **M**, the Media Session or a hidden-to-visible cycle resume it (not any other gesture).
- `public/js/sfx.js` (Client owner) plays the sound effects (docs/DESIGN.md "Sound"): `initSfx()` (once, at
  startup), `sfx(name, { delay })`, and the game's hooks `sfxOutcome(o, { violent })` (outcome.js), `sfxEffects(effects)`,
  `sfxEvent(ev)` and `typingSound(el)` (dialogue.js), `sfxTexts(fresh)` (main.js), and the controls: `sfxControls()`
  (the Dossier's Settings panel), `sfxToggle({ extra, key, text })` and `sfxVolume()` (the phone's Settings app rows):
  toggle `data-act="sfx"` + `input[data-sfx-vol]`, kept in step on every change (morph()-safe). Clicks are one delegated capture listener: a control plays `tap`,
  `press` for a primary class (`--primary`, `--accent`, `--danger`, `--cta`), `deny` when disabled/`aria-disabled`/busy;
  `data-sfx="off"` silences one, `data-sfx="tap|press|deny|open|close"` names its sound. The sounds are rendered by
  `public/js/sfx-synth.js` (pure, no imports, also used by `scripts/render-sfx.mjs` and the tests) and chosen by
  `public/js/sfx-rules.js` (pure). Its own AudioContext, created at the first gesture; it never touches the music.
  The preference is `localStorage['rl.sfx'] = { on, vol }` (default `{ on: true, vol: 0.6 }`).
- Everything else in `public/js/` belongs to the Client owner. Routes are hash based: `#/hideout`,
  `#/hideout/move` (scrolls to and focuses the hideout panel, `#hq`), `#/ops`, `#/ops/<category>`, `#/crew`,
  `#/fronts`, `#/market`, `#/ledger`, `#/wire`, `#/dossier`, `#/player/<id>`, and the phone (docs/PHONE.md):
  `#/phone`, `#/phone/msgs[/<thread>]`, `#/phone/recruits`, `#/phone/wire`, `#/phone/contacts`, `#/phone/settings`.
  Old hashes are rewritten by `aliasOf()` in `public/js/routes.js` (`#/street` → `#/ops/street`, `#/business` →
  `#/fronts`, `#/crew/recruit` → `#/phone/recruits`, the phone's old `jobs`, `crew`, `fronts`, `market` and `ledger`
  apps → their pages); anything else goes to `#/hideout`.
- Navigation (`NAV` in `public/js/shell.js`): five sections, the same on the desktop rail and the phone tab bar:
  `hideout` (`#/hideout`), `ops` (`#/ops…`), `crew` (`#/crew…`), `business` (`#/fronts`, `#/market`) and `ledger`
  (`#/ledger`, `#/wire`, `#/player/<id>`). Business and The Ledger have a sub-page bar (`#subnav`) under the status
  bar; links carry `aria-current="page"`. The Dossier has no tab: it opens from your portrait (rail profile card,
  the phone status bar's `.status-me`) and the status bar's rank block. The phone is not a section: a status-bar
  button (`.sb-phone`) and a rail entry open it, with the unread texts as its badge. Tutorial focus keys
  (`data-focus`, see `TUTORIAL` in `shared/content.js`): `status-cash`, `status-heat` (status bar), `operations`,
  `phone` (the phone button), `crew`, `fronts` (the Business tab), `ledger` (The Ledger tab), plus `hideout`,
  `street`, `business`, `market`, `wire`.
- Hideout scenes in the client (`sceneMood(state, now)` in `public/js/views/common.js` picks the mood: `'raid'` in
  jail or at Blazing+ heat, `'dawn'` while laying low, else `'night'`):
  - Hideout screen, `#hq` panel: `.hideout-scene[data-level]` holds the current scene (key `scene`, stable across
    levels); `.hq__thumb` holds the next level's scene (always night; past level 9 a `.hq__thumbtier` plate names
    the tier, e.g. "II"). A move-in keeps the old picture for ~1.6 s as `.scene-art--out` under the new one
    (crossfade) only on the device that pressed **Move in**; other devices pick up the new level silently. With
    reduced motion the swap is instant. The success toast names the place from the server's answer.
  - Dossier and public dossier (`#/dossier`, `#/player/<id>`): `.file__home`, a "Known residence" print of the
    boss's current hideout (`profile.hideout.level`; a public dossier shows `'raid'` at Blazing or Federal heat).

## 7. Database

Tables (SQL that runs on both SQLite and Postgres):
- `players(id TEXT PK, name TEXT, name_lower TEXT UNIQUE, name_skel TEXT, pass_hash TEXT, created_at BIGINT,
  last_active BIGINT, last_tick BIGINT, score DOUBLE PRECISION, cash DOUBLE PRECISION, crew_count INTEGER,
  rank_index INTEGER, avatar TEXT, state TEXT, version INTEGER)`. Indexes: `score`, `players_board_idx (score DESC,
  created_at, id)` (the Ledger order), `last_active` (the sweep), `name_skel` (look-alike check). `name_skel` is
  added by a start-up migration that fills it in for older rows; sign-up re-checks it under a per-skeleton lock.
- `sessions(token_hash TEXT PK, player_id TEXT, created_at BIGINT, expires_at BIGINT)`. At most 5 per player (a new
  sign-in revokes the oldest); sliding renewal never goes past `created_at + SESSION_MAX_DAYS`.
- `wire(id INTEGER/SERIAL PK, created_at BIGINT, player_id TEXT, player_name TEXT, kind TEXT, text TEXT)` + index on
  `player_id`.
- Ghost accounts (older than 7 days, never active after sign-up, no crew, score ≤ `GAME.startCash`) are deleted
  hourly by the sweep, each in its own transaction that re-checks the conditions, with their sessions and Wire rows.

Writes use optimistic locking (`UPDATE … WHERE id = ? AND version = ?`) plus an in-process per-player mutex.

## 8. Environment variables

| Variable | Meaning |
|---|---|
| `PORT` | default 3000 |
| `DB_PATH` | SQLite file, default `data/redledger.db` |
| `DATABASE_URL` | use Postgres |
| `NODE_ENV=production` | `Secure` session cookie and HSTS, no dev endpoints. **Needs HTTPS in front**: browsers drop a `Secure` cookie on plain `http://` (except on localhost), so nobody could stay signed in. Serve the game through a TLS-terminating reverse proxy (Caddy, Traefik, nginx, or the host platform's HTTPS). |
| `TRUST_PROXY` | Express `trust proxy`: unset = players connect directly (X-Forwarded-For ignored); a hop count (e.g. `1`) or a list of proxy addresses when every request comes through proxies you control. Defaults to `1` on Render, Railway and Fly.io. Never set it when the game port is reachable directly. |
| `COOKIE_SECURE` | `0` drops the `Secure` flag. **Local testing of a production build only**: it sends the session cookie in clear text. |
| `SESSION_DAYS` | sliding sign-in lifetime, default 30 |
| `SESSION_MAX_DAYS` | absolute sign-in lifetime however active, default 90 |
| `RL_DEV=1` | dev cheat endpoints (§2); ignored when `NODE_ENV` is not a development value, on port 80/443, or with `DATABASE_URL` |

The server logs a startup warning when cookies are `Secure` but no `TRUST_PROXY` is configured (the usual sign of a
production build served without its TLS proxy).
