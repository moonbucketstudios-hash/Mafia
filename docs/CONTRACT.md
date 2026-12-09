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
- The server is authoritative for every number. The browser only previews with the same formulas.
- Times: server timestamps are epoch **milliseconds**; durations in game data are **seconds**.
- Money is a JS number (may become very large). Display with `formatMoney` from `shared/format.js`.

### File ownership (who may edit what)

| Area | Files |
|---|---|
| Foundation (already written) | `shared/data.js`, `shared/formulas.js`, `shared/format.js`, `scripts/*`, `public/assets/*`, `public/css/fonts.css`, `docs/*` |
| Server | `server/**`, `test/**`, `Dockerfile`, `.dockerignore`, deploy files |
| Client | `public/index.html`, `public/css/app.css` (and other new css files), `public/js/**` **except** `public/js/portraits.js` |
| Portraits | `public/js/portraits.js`, `public/dev/portraits.html` (dev preview page) |
| Writing | `shared/content.js` |

Foundation files may receive bug fixes from anyone, but keep exported names and semantics stable and mention
the change in your report.

## 1. Assets

- **Icons:** sprite at `/assets/icons.svg`; ids are `gi-<name>` where `<name>` is a game-icons.net name. The list
  of available names is `/assets/icons.json` (and `ICONS` in `scripts/build-icons.mjs`). Usage:
  `<svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#gi-pistol-gun"></use></svg>`.
  Icons use `fill="currentColor"`, so color them with CSS `color`. To add icons: append to `ICONS` and run
  `npm run build:icons`.
- **Fonts:** `/css/fonts.css` declares `Oswald`, `Playfair Display` (normal+italic), `Special Elite`, `Inter`.
- Credits: icons are CC BY 3.0 (Lorc, Delapouite & contributors, game-icons.net) and must stay credited in
  `CREDITS.md` and in-game (Dossier → Credits). Fonts are SIL OFL.

## 2. HTTP API

All endpoints are under `/api`, JSON in and out. Authentication is an HttpOnly cookie `rl_session`
(SameSite=Lax; `Secure` in production). **Every non-GET request must send the header
`X-Requested-With: RedLedger`**, otherwise the server answers 403 (CSRF guard).

Success: `200 { ok: true, ...payload }`. Failure: `4xx/5xx { ok: false, error: "Human readable sentence.", code?: "string" }`.
Unauthenticated access to a protected endpoint: `401 { ok:false, error:"Not signed in.", code:"auth" }`.

| Method & path | Body | Payload |
|---|---|---|
| `GET /api/health` | | `{}` |
| `POST /api/auth/register` | `{ name, password, avatar: { seed, gender } }` | `{ me }` + cookie |
| `POST /api/auth/login` | `{ name, password }` | `{ me }` + cookie |
| `POST /api/auth/logout` | | `{}` |
| `GET /api/me` | | `{ me }` |
| `GET /api/state` | | `{ view }` |
| `POST /api/ops/start` | `{ opId, crewIds: [] }` | `{ view, result: { run } }` or, if a raid fired, `{ view, result: { outcome } }` |
| `POST /api/ops/collect` | `{ runId }` | `{ view, result: { outcome } }` |
| `POST /api/ops/collect-all` | | `{ view, result: { outcomes: [] } }` |
| `POST /api/crew/hire` | `{ candidateId }` | `{ view, result: { member } }` |
| `POST /api/crew/reroll` | | `{ view }` |
| `POST /api/crew/fire` | `{ crewId }` | `{ view }` |
| `POST /api/crew/train` | `{ crewId }` | `{ view, result: { member } }` |
| `POST /api/crew/bonus` | `{ crewId }` | `{ view }` |
| `POST /api/fronts/buy` | `{ frontId }` | `{ view }` |
| `POST /api/fronts/upgrade` | `{ frontId }` | `{ view }` |
| `POST /api/hideout/upgrade` | | `{ view }` |
| `POST /api/upgrades/buy` | `{ upgradeId }` | `{ view }` |
| `POST /api/payroll/hire` | `{ payrollId }` | `{ view }` |
| `POST /api/payroll/drop` | `{ payrollId }` | `{ view }` |
| `POST /api/heat/laylow` | `{ on: boolean }` | `{ view }` |
| `POST /api/heat/bribe` | | `{ view }` |
| `POST /api/jail/bail` | | `{ view }` |
| `POST /api/events/choose` | `{ optionId }` | `{ view, result: { title, text, effects: ["-$400", "Heat -15", …] } }` |
| `POST /api/tutorial/done` | | `{ view }` |
| `GET /api/leaderboard?limit=100` | | `{ rows, you, total }` |
| `GET /api/wire?limit=40` | | `{ items }` |
| `GET /api/players/:id` | | `{ profile }` |

**Dev-only endpoints** (registered only when `RL_DEV=1` and `NODE_ENV` is not `production`; for local QA):
`POST /api/dev/grant { cash?, clean?, respect?, heat? }` adds the amounts (heat sets the value),
`POST /api/dev/finish` makes every active run finish now (`endsAt = now`) and clears jail,
`POST /api/dev/event { eventId? }` spawns a pending dialogue event (random eligible one when no id).
All return `{ view }`.

- `me = { playerId, name }`.
- Names: 3–20 chars, letters, digits, spaces and `.'_-`, must contain a letter, unique case-insensitively,
  trimmed, inner whitespace collapsed. Passwords: 6–100 chars. `avatar.seed` is an integer 0..2³¹−1,
  `avatar.gender` is `'m'` or `'f'`.
- Leaderboard `rows`: `[{ position, playerId, name, rankIndex, rankTitle, score, cash, crew, avatar, isYou }]`
  sorted by score desc; `you = { position, score } | null`; `total` = number of players.
- Wire `items`: `[{ id, t, kind, text, playerId, playerName }]`, newest first. kinds: `join`, `rank`, `heist`,
  `bust`, `raid`, `front`, `event`, `leader`, `crew`.
- Profile: `{ playerId, name, avatar, rankIndex, rankTitle, score, breakdown: {cash, crew, fronts, property},
  crewCount, crewByRole: {role: n}, fronts: [{ id, level }], hideout, heatLevel, stats: { opsSuccess, busts,
  earned, raids }, joinedAt, lastActive, position }`. Never expose cash split, log, password data, or events.
- Rate limits: auth endpoints 10/minute/IP; other mutating endpoints ~20/second/player burst. 429 with
  `{ ok:false, error:"Slow down." }`.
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
  jail: null | { since, until, bail, reason },  // bail = full bail amount at `since`
  hideout: 1,
  upgrades: { burners: 0, scanner: 0, fake_ids: 0, vault: 0, armored: 0 },
  payroll: { beat_cop: false, detective: false, captain: false, judge: false, senator: false },
  crew: [Member],
  recruits: { list: [Candidate], refreshAt },
  fronts: { [frontId]: { level, invested } },
  active: [Run],
  pattern: { [opId]: { n, t } },
  buffs: [{ id, kind: 'payout', value, cat: null | categoryId, uses, label }],
  event: null | EventInstance,             // server-side; the view exposes a sanitized form (see §4)
  nextEventAt,
  log: [{ t, kind, text }],                // newest first, max GAME.maxLog; kinds: op bust raid crew front upgrade event rank wage jail system
  stats: { opsStarted, opsSuccess, opsBotched, busts, raids, earned, seized, wagesPaid, bribesPaid, eventsSeen, jailSeconds, bestScore },
  flags: { tutorialDone: false },
  seq: 1                                   // id counter for crew/runs/buffs/candidates
}
Member    = { id, name, nick, gender, seed, role, level, xp, skill, loyalty, invested, hiredAt, runId: null, jailUntil: 0, hurtUntil: 0, wageMult: 1 }
Candidate = { id, name, nick, gender, seed, role, level, skill, loyalty }      // price = hireCost(candidate, crew.length)
Run       = { runId, opId, startedAt, endsAt, crew: [ids], cost, risk, botch, payMin, payMax, respect, heat, jailSeconds, seizeFrac, arrestChance }
```

Crew status is derived with `crewStatus(m, now)`: `jailed` › `busy` (has runId) › `hurt` › `idle`.

## 4. The view (what `GET /api/state` and every action return)

```js
view = {
  now,                      // server ms; the browser keeps an offset to its own clock
  state,                    // the persisted state with `event` removed
  event: null | { id, npc, crew: null | { id, name, nick, gender, seed, role }, title, text,
                  options: [{ id, label, hint, cost, disabled, reason }] },   // cost already scaled; text tokens already filled
  derived: {
    rank,                   // rankForRespect(state.respect)
    heat: { value, level }, // level = heatLevel(heat)
    mods,                   // empireModifiers(state, now) — includes all hourly rates
    hideout,                // hideoutInfo(state.hideout)
    empire,                 // empireValue(state)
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
  event: boolean }         // true if a dialogue event is now pending (view.event)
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
- Clear expired `jail` and `layLowUntil`. Crew with loyalty ≤ 0 walk out (log).
- If `now ≥ recruits.refreshAt`: generate a new candidate list, `refreshAt = now + recruitRefreshMinutes`.
- `lastTick = now`. Actions (not reads or the sweep) set `lastActive = now`.

**Start operation:** tick → `validateOp` (400 with its message) → if `heat ≥ GAME.raidHeat` and
`rng < GAME.raidChance`: **raid** (seize `raidSeize × seizeMult` of the unprotected stash, jail
`raidJailSeconds × jailMult`, heat −30, nothing started, no cost paid) → else pay `op.cost` (stash first), take
`opPreview(state, op, crewIds, now)` as the run snapshot, `endsAt = now + time·1000`, consume one use of each
buff in `buffIds`, `heat = min(100, heat + op.heat)`, `pattern[op] = { n: runs + 1, t: now }`, set each member's
`runId`, `stats.opsStarted++`.

**Collect:** run must exist and `endsAt ≤ now + 1000`. Roll `rng < run.risk` → busted; else `rng < run.botch` →
botched; else success.
- success: `payout = randInt(payMin, payMax)` to stash; `respect += run.respect`; each member +`run.respect` xp,
  +1 loyalty; `stats.earned`, `stats.opsSuccess`.
- botched: payout × random 0.3–0.5; respect and xp halved; heat +3; `stats.opsBotched`.
- busted: no payout; `seized = round(stash × (1 − mods.protect) × run.seizeFrac)`; jail
  `{ since: now, until: max(existing, now + jailSeconds·1000), bail, reason: op.name }` with
  `bail = max(100, round(0.25 × avgPay + 50 × rankScale(rank) ^ 0.85))`; heat + `GAME.bustHeat`; respect +25% of
  `run.respect`; each member: `rng < run.arrestChance` → `jailUntil = now + 2·jailSeconds·1000`, loyalty −10, else
  loyalty −3; xp +25%; `stats.busts`, `stats.seized`, `stats.jailSeconds`.
- Members: `runId = null`; level up while `xp ≥ xpForNext(level)` (subtract, `level++`, skill +2..6 capped 100).
- Rank-up → log; Wire post for ranks ≥ 3 (Associate).
- Event trigger: if no pending event, `now ≥ nextEventAt` and `rng < GAME.eventChanceOnCollect`, spawn one;
  `nextEventAt = now + eventCooldownMinutes`.

**Other actions** (all tick first, validate, spend with "stash first, then clean", log a line, return the view):
hire (`crew.length < crewCap`, price `hireCost(c, crew.length)`, `invested = price`), fire (not busy; others −2
loyalty), train (not busy; `trainCost`; level+1, skill +2..5, `invested += cost`), bonus (`bonusCost`; loyalty
+`GAME.bonusLoyalty`, cap 100), reroll (`rerollCost`; new list; reset refresh timer), buy/upgrade front
(rank-gated, `invested` tracks all spending), hideout upgrade (`hideoutInfo(level).nextCost`), equipment
(`upgradeCost`), payroll hire (rank-gated, pay `upfront`, `stats.bribesPaid`) / drop, lay low on (`layLowUntil =
now + layLowMinutes`) / off, bribe (needs heat ≥ 5; `bribeCost`; heat − `GAME.bribeHeatDrop`), bail
(`bailCost`; clears jail), tutorial done.

**Candidates:** pool size `recruitPoolSize + floor(hideout / 3)` (max 8). Roles: those with `ROLES[r].rank ≤
rank.index`, cheaper roles more common; at rank 0 the first two candidates are a Lookout and a Dealer. Level
`1 + floor(rng² × (1 + floor(rank/2)))`. Skill 25–85 (5% chance 85–99). Loyalty 55–80. Gender `'f'` ~35%.
Names: diverse (Italian, Irish, Jewish, Polish, Puerto Rican, Mexican, Russian, Chinese, Black American,
Greek…) first + last names, and a nickname ~60% of the time. Seed: random int 0..2³¹−1.

**New player:** stash `GAME.startCash`, hideout 1, fresh candidates, `nextEventAt = now + 3 min`, a welcome log
line, a Wire `join` post.

### Events (`shared/content.js` → `EVENTS`, interpreted by `server/game/events.js`)

- Eligible: `minRank ≤ rank`, all `when` conditions hold. Pick by `weight`. Fill tokens `{player} {crew} {city}
  {amount}`. Store an `EventInstance` `{ id, npc, crewId, createdAt, options: [{ id, cost }] }` (costs scaled by
  `rankScale(rank)`), expose the view form (§4).
- Choose: option must exist and not be disabled (affordable; required role has an idle member). Pay cost. Pick an
  outcome by normalized `chance` (+ `boost`). Apply effects: `cash` and `respect` × `rankScale(rank)`; `heat`
  absolute (clamped 0..100); `loyalty` all crew; `crewLoyalty`, `crewWageMult`, `removeCrew`, `hurtCrew`
  (minutes) on the `{crew}` target; `jail` seconds; `layLow` minutes; `buff` added with a fresh id; `news` to the
  Wire. Negative cash larger than the player's money empties stash then clean, never below 0. Return
  `{ title, text, effects: [human-readable strings] }`.
- The server must validate content at startup (`validateContent()`), and a test runs it over all `EVENTS`.

## 6. Browser modules

- `public/js/portraits.js` (Portraits owner) exports:
  - `portraitSVG({ seed, gender, role }, { size = 200, mood } = {}) → string` — complete `<svg>` markup,
    deterministic for the same input, unique internal ids per call (safe to render hundreds on one page).
    `role` may be any ROLES id, `'boss'`, or undefined.
  - `npcPortraitSVG(npcId, { size } = {}) → string` for every key of `NPCS` in `shared/content.js`.
  - `PORTRAIT_VERSION` (string).
- Everything else in `public/js/` belongs to the Client owner. Routes are hash based: `#/hideout`, `#/ops`,
  `#/ops/<category>`, `#/crew`, `#/crew/recruit`, `#/fronts`, `#/market`, `#/ledger`, `#/wire`, `#/dossier`,
  `#/player/<id>`.

## 7. Database

Tables (SQL that runs on both SQLite and Postgres):
- `players(id TEXT PK, name TEXT, name_lower TEXT UNIQUE, pass_hash TEXT, created_at BIGINT, last_active BIGINT,
  last_tick BIGINT, score DOUBLE PRECISION, cash DOUBLE PRECISION, crew_count INTEGER, rank_index INTEGER,
  avatar TEXT, state TEXT, version INTEGER)` + index on `score`.
- `sessions(token_hash TEXT PK, player_id TEXT, created_at BIGINT, expires_at BIGINT)`.
- `wire(id INTEGER/SERIAL PK, created_at BIGINT, player_id TEXT, player_name TEXT, kind TEXT, text TEXT)`.

Writes use optimistic locking (`UPDATE … WHERE id = ? AND version = ?`) plus an in-process per-player mutex.

## 8. Environment variables

`PORT` (default 3000), `DB_PATH` (SQLite file, default `data/redledger.db`), `DATABASE_URL` (use Postgres),
`NODE_ENV=production` (secure cookies, trust proxy), `SESSION_DAYS` (default 30).
