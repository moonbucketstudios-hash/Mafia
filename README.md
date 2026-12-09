# RED LEDGER

> *Every empire starts with one dirty dollar.*

An online, never-ending **mafia empire builder** played entirely through icons, buttons and dialogue.
Start as a Street Rat in the noir city of **Port Carmine** with a few hundred dollars. Run jobs, hire a crew,
buy fronts to wash your money, keep the heat off your back, and climb **The Ledger**: the city-wide
leaderboard ranked by the value of your empire (cash + crew + businesses + property).

Blood red on black. No walking around. Just you, your crew, and the cops.

![Hideout](docs/screenshots/desktop-hideout.png)

## Features

- **25 operations** across Street, Narcotics, Arms, Rackets and Heists: real-time jobs from 8 seconds to 6 hours.
- **Heat & busts:** every job raises your heat; collect a job and it can come back **CLEAN**, **SIDEWAYS** or
  **BUSTED** (seized cash, jail, arrested crew). Repeating the same job makes you predictable. At Federal heat the
  FBI can raid you.
- **A crew of NPCs** in 10 roles (Lookout, Dealer, Muscle, Wheelman, Gunrunner, Cook, Bookkeeper, Lawyer, Hacker,
  Triggerman), each with a unique procedurally drawn noir portrait, a name and nickname, level, skill, loyalty and
  wages. They level up forever.
- **Dirty vs clean money:** fronts (Laundromat → Media Empire) earn clean income and launder your stash so the
  cops cannot seize it.
- **Hideout, equipment and payroll:** expand your crew capacity and run more jobs at once; buy burner phones,
  scanners, fake IDs, a hidden vault, armored cars; put a beat cop, a detective, a captain, a judge or a senator
  on the payroll.
- **Dialogue events** with recurring characters: Detective Calloway, Nico the fence, reporter Lena Price,
  Don Vescari, Agent Hale of the FBI, Cousin Tony…
- **Endless progression:** ranks from Street Rat to Kingpin, then Legend I, II, III… Front and hideout levels
  never cap.
- **Online:** accounts, a global leaderboard, public dossiers, and **The Wire**, a live city news feed.

## Run it locally

Requires **Node.js 22.13+**.

```bash
npm install
npm start            # http://localhost:3000
```

Data is stored in SQLite at `data/redledger.db` (built into Node, nothing to install).

Development helpers:

```bash
npm run dev          # restart on file changes
npm test             # engine + API tests
RL_DEV=1 npm start   # enables /api/dev/* cheat endpoints for local testing (never in production)
```

## Put it online

The game is a single Node.js server (API + static files) and a database. Any host that runs Node or Docker works.

| Setting | Meaning |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `NODE_ENV=production` | Secure cookies, proxy-aware |
| `DATABASE_URL` | Use PostgreSQL instead of SQLite (recommended for hosted deployments) |
| `DB_PATH` | SQLite file location (default `data/redledger.db`) |
| `SESSION_DAYS` | How long sign-ins last (default 30) |

**Option A: Docker on any server/VPS**

```bash
docker build -t red-ledger .
docker run -d -p 80:3000 -e NODE_ENV=production -v redledger-data:/app/data --name red-ledger red-ledger
```

**Option B: Render / Railway / Fly.io** — create a web service from this repository (it has a Dockerfile).
Either attach a persistent volume mounted at `/app/data` (for SQLite), or add a PostgreSQL database and set
`DATABASE_URL`. Set `NODE_ENV=production`. Put it behind HTTPS (all three do this for you).

## How it's built

- `shared/` — game data, formulas and story content, used by both the server (authoritative) and the browser
  (previews). **Balance lives in `shared/data.js`.**
- `server/` — Express 5 API, game engine, SQLite/Postgres storage, sessions, leaderboard, The Wire.
- `public/` — the browser client: vanilla ES modules, no build step. Character portraits are generated in
  `public/js/portraits.js`.
- `docs/DESIGN.md` — game and visual design. `docs/CONTRACT.md` — API, state and engine rules.

## Credits

Icons by [game-icons.net](https://game-icons.net) (Lorc, Delapouite & contributors), CC BY 3.0. Fonts under the
SIL Open Font License. See [CREDITS.md](CREDITS.md).
