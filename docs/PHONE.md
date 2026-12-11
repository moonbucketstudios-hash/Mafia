# RED LEDGER · The Phone

The phone is the burner in your pocket. A new boss starts with no phone and works the street by hand. The first
burner ($600 at Two-Tone's pawn counter) opens the real business: the rackets past the street, recruits, the Black
Market and fronts. The phone itself is a handset sticking out of your pocket, part of the game's furniture: at the
right end of the tab bar on phones, in the bottom-right corner on a desk (with a **Phone** entry on the desktop rail
too). It opens the phone over whatever page you were on. Its home screen is apps first, like a real phone: a page of
app icons over a dock, and the widgets one swipe to the right. It holds what a phone is for:
- **Messages**: texts from the Consigliere and Two-Tone;
- **Recruits**: who is looking for work, and hiring them;
- **Black Market**: the heat card (Lay low, Grease the precinct) and the gear, the same counter as the Business page;
- **The Wire**: the city's news;
- **Contacts**: your people and the payroll (cops, clerks and judges);
- **Settings**: your profile, music, sound effects, signing out.

The work, the crew, the fronts and The Ledger are pages of their own, in five sections:
**Hideout · Ops · Crew · Business · Ledger**. The Black Market is both: a Business page and a phone app. The home
screen also carries shortcuts to the Hideout, Operations, Fronts and The Ledger pages.

**Why it is this size.** The first version of this spec made the phone the hub of the whole game: three tabs
(Hideout · Phone · Street) and nine apps (Jobs, Crew, Black Market, Fronts, Contacts, The Ledger, The Wire, Messages,
Settings). Played for a while it was a bit much. Everything past the street sat one tap deeper inside a 390px screen,
the street was split from the rest of the work, and the game's big red pages became small rows. The owner asked for
the five sections back and for a phone that only carries the personal side: recruits, messages, the news, the
people on your payroll. That is what it holds now. Then the owner found the Black Market "hidden in a tab inside
another tab" and asked for it back as an app, for a home screen of apps with the widgets a swipe away, and for a
smaller handset in the pocket. Section 13 lists what changed and why.

This document is the implementation spec. It covers the concept, the information architecture, the phone OS look
with exact tokens, widgets, the boot sequence, the texts, the tutorial, the legacy migration, accessibility, and a
file-by-file plan with the risks. `docs/DESIGN.md` stays the source for the palette, type, surfaces and the pages
outside the phone. This file only adds to it.

Reference mocks (static HTML and CSS, rendered at 2x) were built outside the repo while the first version of this
spec was written:
- the mobile home screen at 390×844;
- the mobile "No phone" screen;
- the Crew app open on mobile;
- Messages;
- the desktop layout at 1440×900.

The reference art code for the wallpaper and the burner is in Appendix B, so nothing depends on those scratch files.

---

## 1. Concept and player journey

| Moment | What the player sees | Why |
|---|---|---|
| **Arrival** ($300, Street Rat) | Five sections: Hideout · Ops · Crew · Business · Ledger. The handset in the pocket at the end of the tab bar is dead: dark glass, a padlock and Two-Tone's $600 ticket on a string. The Consigliere's short tutorial: the stash, Operations, heat, "get a burner". | A noob throwing weed on a corner. One clear goal. |
| **Street hustle** (1–3 min) | Operations opens on the Street racket (Lift Some Wallets, Sell Dime Bags). The other racket tiles read "Burner", and their jobs show "Get a burner first". Operations, Crew (its Recruit tab), Fronts and the Black Market show a savings banner to $600; the Hideout's crew card becomes "Get a burner". The dead handset opens the "No phone" screen: a dead burner on Two-Tone's counter and one button. The Black Market's Burner Phones card sells it too. | The first purchase is a real goal, not a tax. |
| **Buy a burner** ($600) | About 3 s boot: black glass, logo, "NO SIM", then "SIM found · CARMINE TEL", then the app icons pop in, the dock rises and the first text from the Consigliere arrives. | The "unlock the phone" moment the owner asked for. |
| **With the burner** (Street Rat) | The rest of the business opens on its pages: Two-Tone's errand in Narcotics ("Carry a Package for Two-Tone", rank 0, no crew), the Crew page's **Recruit** tab (the same candidates as the phone's Recruits app), the Black Market's gear (on its Business page and in the phone's Black Market app). The phone's home: a page of icons (Hideout, Operations, Fronts, The Ledger, The Wire, Contacts) over a dock of Messages, Recruits, Black Market and Settings; a swipe shows the widgets (Recruits, On the clock, Messages, The Wire). Contacts: "Opens at Hustler". | The burner is the key to the business; the phone stays a phone. |
| **Runner** (60 respect) | Fronts and the first jobs of Narcotics and Arms open; Nightlife waits for Roxie's word (250 respect, then her offer on Pell Avenue). Texts arrive, each with a button to the page or racket it talks about ("Open Fronts", "Open Narcotics"). | Each new system is introduced by a text, in the Consigliere's voice. |
| **Hustler and up** | Contacts (payroll) unlocks. Every rank sends a short congratulation that names what just opened. | Rank-ups get a beat on the phone too. |

The **server stays permissive**. The burner is a client-side gate (`hasPhone(state)`), so a direct API call never
breaks a player. Legacy players are grandfathered on the server (section 9).

---

## 2. Information architecture

### 2.1 Sections and the phone in your pocket

Five sections, the same on the mobile tab bar and the desktop rail (`NAV` in `public/js/shell.js`):

| Section | Icon | Route(s) | Sub-pages | Badge | Focus keys |
|---|---|---|---|---|---|
| **Hideout** | `family-house` | `#/hideout` | | The pulsing ember dot when the next hideout is affordable and not yet seen (`rl.hqSeen`). | `hideout` |
| **Operations** ("Ops" on the tab bar) | `pistol-gun` | `#/ops[/<racket>]` | | An ember count of **ready runs** (every racket). If none are ready, a grey count of runs on the clock. | `operations street` |
| **Crew** | `fedora-crew` | `#/crew`, `#/crew/recruit` | Roster · Recruit | The **Recruit** tab counts the candidates looking for work (a red pill, "4 looking for work" for screen readers). | `crew` (the tabs: `crew`, `crew-recruit`) |
| **Business** | `briefcase` | `#/fronts`, `#/market` | Fronts · Black Market (also a phone app, `#/phone/market`) | | `business fronts market` |
| **The Ledger** ("Ledger") | `black-book` | `#/ledger`, `#/wire`, `#/player/<id>` | Rankings · The Wire | | `ledger wire` |

The sub-pages show as a segmented bar under the status bar (`renderSubnav`). The phone is **not** a section:
- **The handset in your pocket** (`public/js/pocket.js`, drawn into `#pocket` by `renderShell`; section 3.6): a
  burner sticking out of a jacket pocket, lit red, with "PHONE" under it. It is kept small: it is not the most
  important thing in the game. On phones it takes a 60px slot at the right end of the tab bar (the five tabs keep
  most of the bar) and reaches about 30px above it; on a desk it sits in a stitched patch pocket in the bottom-right
  corner of the viewport. Its screen counts the unread texts, or shows a chat glyph.
  Before the burner it is a dead handset with Two-Tone's $600 ticket, and it leads to his counter (`#/phone`).
  It carries `data-focus="phone"` for the tutorial and the `open` sound (`data-sfx="open"`); its `aria-label` says
  "Phone, no new texts", "Phone, 2 unread texts" or "Phone, locked: buy a burner for $600".
- **The rail entry** (desktop): "Phone", under a thin separator after the five sections (`data-key="nav-phone"`),
  with the phone's badge (2.5) and the `open` sound. It stays as a second door; the spotlight uses the handset.
- **While the phone is open** the pocket is empty. On phones its slot becomes **Put away** (a down chevron, lit like
  the tab of the page you are on, `data-sfx="close"`, "Put the phone away: back to Recruit"), which goes back to the
  page underneath; the phone route hides the status bar, and the tab bar stays with no section lit. On a desk the
  pocket hides (the phone has its own "Esc · Back to …" hint).
- The status bar has **no** phone button any more (the owner: a tiny icon at the top right read as a settings
  button, not as part of the game).

**The way back.** The shell remembers the last page that was not the phone (`phoneReturn()` in `shell.js`: its hash
and short name, such as "Black Market", "The Wire", "Dossier" or "Ops"). The home screen's way back sits in the
status strip where the clock is, the way a phone shows the app you came from ("◀ Black Market", `data-sfx="close"`,
labelled "Put the phone away: back to Black Market"); it and `Esc` on the home screen go there. On desktop the hint beside the handset reads "Esc · Back to Black Market". From an app, Back and `Esc` go to
the home screen; from a thread, to Messages.

The Dossier keeps no tab. It opens from:
- your portrait (the status bar on phones, the rail's profile card on desktop) and the rank block;
- the profile row at the top of the phone's **Settings** app.

### 2.2 Routes

`#/phone[/<app>[/…]]` is one view, `phone`, which routes to its apps. Every page is a top-level view.

| Hash | Shows |
|---|---|
| `#/hideout`, `#/hideout/move` | Hideout |
| `#/ops[/<racket>]` | Operations (`views/ops.js`). `racket` ∈ street, drugs, arms, rackets, heists, vice (Nightlife: the id is still `vice`). The default is the last one visited, else the Street. |
| `#/crew` | Crew: the Roster (`views/crew.js`) |
| `#/crew/recruit` | Crew: the **Recruit** tab, the same calling around as the phone's Recruits app (`recruitBody`) |
| `#/fronts`, `#/market` | Business: Fronts (`views/fronts.js`), Black Market (`views/market.js`) |
| `#/ledger`, `#/wire` | The Ledger: Rankings and The Wire (`views/ledger.js`) |
| `#/player/<id>` | A boss's public dossier, in The Ledger section (`views/dossier.js`) |
| `#/dossier` | Your Dossier |
| `#/phone` | The home screen, or the **No phone** screen before the burner |
| `#/phone/msgs[/<thread>]` | Messages: the thread list, or a thread (`ferro`, `nico`) |
| `#/phone/recruits` | Recruits |
| `#/phone/market` | The **Black Market** app: the same counter as the Business page (`marketApp` in `views/market.js`) |
| `#/phone/wire` | The Wire, phone-sized |
| `#/phone/contacts` | Contacts |
| `#/phone/settings` | Settings |

**Aliases.** Old hashes keep working: `aliasOf(parts)` in `public/js/routes.js` rewrites them with
`history.replaceState` (params kept) before a view is picked. `test/routes.test.js` pins every row.

| Old | New |
|---|---|
| `#/street` | `#/ops/street` |
| `#/business` | `#/fronts` |
| `#/crew/recruits`, `#/crew/recruit/<anything>` | `#/crew/recruit` |
| `#/recruit`, `#/recruits` | `#/crew/recruit` |
| `#/crew/<anything else>` | `#/crew` |
| `#/player` (no id) | `#/ledger` |
| `#/phone/jobs[/<racket>]` | `#/ops[/<racket>]` |
| `#/phone/crew` / `#/phone/crew/recruit` | `#/crew` / `#/phone/recruits` (inside the phone, recruiting stays a phone app) |
| `#/phone/fronts` | `#/fronts` |
| `#/phone/market/<anything>` | `#/phone/market` (`#/phone/market` itself is the app again; it used to alias to `#/market`) |
| `#/phone/ledger[/<id>]` | `#/ledger`, or `#/player/<id>` |
| anything unknown | `#/hideout` |

**Before the burner**, any `#/phone/…` renders the No phone screen and keeps the URL. After purchase and boot, the
requested app opens, so a deep link such as `#/phone/recruits` survives the whole detour.

**Links inside views** use the canonical hashes, so nothing bounces through an alias. A test
(`test/routes.test.js`) fails if a client file other than `routes.js` links to a retired hash.

**Two doors to recruiting.** Links outside the phone (the Hideout's crew card, the Ops shortfall "Hire", the
planner's "Find recruits", an empty roster) go to the Crew page's Recruit tab, `#/crew/recruit`. Links inside the
phone (the Recruits widget and dock icon, the Consigliere's "Find recruits" text) go to the app, `#/phone/recruits`.
`test/routes.test.js` fails if a client file outside the phone links to `#/phone/recruits`.

**Two doors to the Black Market.** Outside the phone it is the Business section's second tab, `#/market` (the status
bar's Laying low chip, the Ops heat tools). Inside the phone it is an app, `#/phone/market`: its dock icon, the phone's
own Laying low chip and every text's "Open the Black Market" (`textHref('market')`). Both draw `marketBody(v, now, {
frame })` from `views/market.js`, so a buy, a Lay low or a Grease works the same from either door (the same
`data-act`, `data-cost` and live counters).

### 2.3 Apps

| App (label) | id | Icon | Tile | Place | Body | Unlocks at |
|---|---|---|---|---|---|---|
| **Messages** | `msgs` | `chat-bubble` | Red, white glyph | Dock 1, Messages widget | `views/messages.js` | Street Rat (with the burner) |
| **Recruits** | `recruits` | `fedora-crew` | Bone, blood-red glyph | Dock 2, Recruits widget | `recruitsApp` in `views/crew.js` | Street Rat |
| **Black Market** | `market` | `swap-bag` | Black with a red rim, an ember glyph with a red glow from below | Dock 3 | `marketApp` in `views/market.js` (2.4) | Street Rat |
| **Settings** | `settings` | `settings-knobs` | Steel, dark glyph | Dock 4 | Your profile row ("Open your dossier" → `#/dossier`), Sound (a Music switch and volume, a Sound effects switch and volume), Account (Sign out, Sign out everywhere) | Street Rat |
| **The Wire** | `wire` | `newspaper` | Newsprint, dark glyph | Home page 1, The Wire widget | `phoneWireView` in `views/ledger.js` | Street Rat |
| **Contacts** | `contacts` | `id-card` | Warm grey, bone glyph | Home page 1 | Your people (Ferro and Two-Tone, each opens their thread), then the payroll (`payrollSection` from `views/market.js`) | **Hustler**: lowest `PAYROLL` rank |

**Shortcuts** (`SHORTCUTS` in `views/phone.js`): the first home page also holds four icons that put the phone away
and open a page, in the tab bar's order: **Hideout** (`family-house`, `#/hideout`), **Operations** (`pistol-gun`,
`#/ops`, with a badge of the runs ready to collect), **Fronts** (`shop`, `#/fronts`) and **The Ledger**
(`black-book`, `#/ledger`). Their tiles are dark red glass with the tab bar's red glyph, so they read as doors out of
the phone; they play the `close` sound and say so ("Fronts: opens the page"). Crew has no shortcut: Recruits is the
crew's door in the phone (and its fedora would appear twice), and the Crew tab is one tap away.

**The unlock rule.** An app unlocks at the lowest rank of the content it holds, derived from data so it can never
drift: `phoneAppRank(id)` in `shared/formulas.js` (`contacts`: `min(PAYROLL[*].rank)`; every other app: 0).
`appUnlockRank(id)` in `public/js/views/phone.js` calls it.

**Locked apps.** Today only Contacts, until Hustler.
- The tile:
  - turns grey: `#1a1817 → #0c0b0b`;
  - its glyph turns `--steel` at .55 opacity;
  - a 20px padlock disc sits on its top-right corner.
- The tile is still a link. Its `aria-label` is "Contacts, locked until Hustler".
- It opens the app frame with a **locked preview**:
  - the app's glyph with a padlock;
  - the line "Opens at Hustler";
  - one line about what the app holds ("Cops, clerks and judges who take an envelope and look the other way.");
  - a respect bar from your respect to the unlock rank;
  - one ghost pill, "Work the street" → `#/ops/street`.

**Unlock beat.** When the home screen next renders after an app unlocks:
- its padlock pops off (scale 1 → 0, 220ms);
- the tile glows ember once (1.2s);
- the app id is remembered in the per-boss phone record (section 7.3), so it plays only once.

Under reduced motion there is no animation.

### 2.4 The pages outside the phone

The burner gates the business, not the pages: every section opens before the burner and says what it is waiting for.

- **Operations** (`#/ops[/<racket>]`), top to bottom:
  1. A compact hero: the kicker "Six rackets. One city.", the title, and the **slots** strip (a pip per job slot,
     "2/3"); on phones the strip runs full width under the title, and on screens shorter than 760px the sub-line goes.
  2. **On the clock** (`#on-the-clock`): a card with every run (its crew's faces, a progress bar and the countdown,
     or a red **Collect** once it is done); its head holds a red **Collect all (n)** when two or more are ready, or
     **More slots** (→ `#/hideout/move`) when every slot is busy. Nothing running leaves one slim line in its place:
     "Nothing on the clock — pick a job below". With a job running the whole card fits above the fold at 390×844
     and 360×740.
  3. The blockers (jail, laying low), then the burner banner before the burner.
  4. The six **racket tiles**: name and "3/4 jobs", or a padlock and the rank that opens it, or "Burner" before the
     phone (every racket but the Street). Nightlife, until Roxie gives her word, reads "Roxie's word" over "Roxie ·
     180/250 respect" (then "Find Roxie"), whatever the rank. They scroll sideways on narrow screens.
  5. The racket's line, then its **job cards**. Before the burner a phone racket's cards show the job and a ghost
     "Get a burner first" (→ `#/phone`), and a line under the tiles explains it.
  6. On the Street racket, **Pell Avenue** closes the page (from Runner). Below `VICE_RESPECT` it is a line and a
     respect bar with no button; from there a red **Find Roxie** (her offer); once the Nightlife racket is open, Find
     Roxie with a countdown while she is off the avenue. While the racket is shut the same card opens the Nightlife tab,
     with the reason, above job cards that read "Requires Roxie's word".
- **Full hands are not an error.** When every slot is busy and nothing else blocks a job, its card shows a calm dust
  line, "Your hands are full · free in 0:18" (a live countdown to the first run that ends; "collect first" once one is
  ready), instead of a red reason. A link to a bigger hideout appears under it only when the player can afford one.
  Red stays for real blocks (rank, jail, laying low).
- **Collect all** collects every ready run. The server's optional `cats` filter (section 10) is kept for old
  clients; no caller sends it today.
- **Crew**, two tabs in the sub-page bar, **Roster | Recruit**:
  - **Roster** (`#/crew`): the roster as big cards (Train, Bonus, Fire; Delia has her own card with "Part ways") and
    the beds meter. No recruiting card any more: an empty roster says "No crew yet" with **Meet the candidates** →
    `#/crew/recruit` (before the burner, "Two-Tone's counter" → `#/phone`).
  - **Recruit** (`#/crew/recruit`, "Recruit" in the page head, the beds on its right): the same calling around as the
    phone's Recruits app, drawn by the same renderer (`recruitBody(v, now, { frame })` in `views/crew.js`): "New
    faces in 4:12" with a ghost **Ask around $X**, the full-hideout banner, the candidate cards with a red **Hire**,
    and the roles that will not work for you yet. Its tab carries the candidate count.
  - Before the burner the Recruit tab is the way to one: the burner savings banner ("Nobody hires a stranger they
    cannot call. With a burner, new faces are one call away.") and a dimmed "4 faces looking for work" card. No Hire.
- **Business**: **Fronts** (before the burner a front for sale reads "Burner first") and the **Black Market** (jail
  card, heat card with Lay low and Grease, equipment). Before the burner the Burner Phones card sells the phone
  itself (`data-act="phone-buy"`, the boot plays in the handset) and everything else reads "Burner first". The payroll
  lives in Contacts; a card on the Black Market says who is paid and opens it (`#/phone/contacts`).
  - **The Black Market app** (`#/phone/market`) is the same counter in the phone's app frame (3.7): the navigation
    bar ("‹ Home", "Black Market", the wallet), then the jail card while you are inside, the heat card (the number,
    "/ 100 · WARM", the gauge, and two tiles side by side: **Lay low**, "10 min off the street, no new jobs. Heat
    cools 3× faster.", with its countdown and "End" while it runs, and **Grease the precinct** with a red price
    button, "All quiet" when there is too little heat to grease). With nothing to cool (heat under 5, not laying
    low) the card folds to **one row**: the flame medal, "HEAT 0 COLD" (the number live), the level's line and an
    "All quiet" chip, so a new boss sees the gear and a red Buy on the first screen instead of two greyed tools;
    heat brings the big card back. Then the
    **Equipment** cards (icon medallion, name, level pips, what it does now and next, the level and a red **Buy**)
    and the payroll card, which opens Contacts. No burner banner (the phone is the burner) and no page head (the
    navigation bar names the app).
- **The Ledger**: Rankings (a row opens `#/player/<id>`) and The Wire, as pages.
- **Running-job summaries elsewhere** lead to the card at the top of Operations: the Hideout's On the clock panel
  ("Operations" while jobs run) and the phone's On the clock widget.

### 2.5 Badges and the buzz

| Where | Rule |
|---|---|
| Ops tab / rail | `ready` (all rackets) in ember. Otherwise `running` in grey. Otherwise nothing. |
| Hideout tab / rail | The affordable-and-unseen hideout dot. |
| The handset in your pocket | Its lit screen: `unread` in big white-hot digits over "TEXTS" ("99+" past 99), and the screen breathes. None unread: a chat glyph. Locked: dead glass, a padlock and the $600 ticket. |
| Phone rail entry (desktop) | Locked: a padlock disc. Unlocked: `unread` texts in ember ("99+" past 99). Otherwise nothing. |
| Crew's Recruit tab | The number of candidates looking for work. |
| Messages dock icon | `unread`, a red badge. |
| Recruits dock icon | The candidates looking for work. |
| Operations shortcut (home page 1) | Runs ready to collect ("Operations, 2 ready to collect: opens the page"). |
| Messages widget | The unread count in a red pill in its head ("12"; "12 new" where the widget is 180px wide or more). The pill never shrinks; the word "Messages" ellipsizes first. |

Screen readers hear "2 ready to collect" through `sr-only` text, and the handset's `aria-label` counts the unread
texts ("Phone, 2 unread texts").

**Off-phone buzz.** When a new text arrives while you are not on the phone route (`buzzPhone(fresh)` in
`shell.js`, `pocketRing` in `pocket.js`; section 3.6):
- the handset shakes in time with the `buzz` sound (two bursts over 620ms, the sound's two pulses and its tail),
  jumps further out of the pocket and slides a **bubble** out beside it for 4 s: the sender's face, first name and
  first words ("3 new texts · Nico: Police scanner…" when several land). Tapping the bubble opens the thread
  (Messages, for several senders). The rail entry's glyph shakes too;
- the `buzz` sound plays (a phone vibrating on a desk), where the phone route plays the `text` ping instead;
- a polite announcement: "New text on your phone." / "3 new texts on your phone.";
- under reduced motion: no shake and no jump; the handset's rim glows bright while the bubble is out.

On the phone route, a notification banner shows instead (section 7.2).

---

## 3. Phone OS anatomy

### 3.1 Tokens

These go into a new `public/css/phone.css`, which is linked from `index.html` after `screens.css`. All colours come
from the DESIGN.md palette. Red is an accent only. Vivid green is for money only.

```css
:root {
  /* phone OS */
  --ph-w: 390px;                              /* the desktop device's screen width (reference phone) */
  --ph-strip-h: 44px;                         /* phone status strip (mobile); 50px inside the desktop device */
  --ph-app: 60px;                             /* app icon (52px on a short screen) */
  --ph-dock-gap: 22px;                        /* mobile: between the dock and the tab bar, where the home indicator
                                                 sits (28px on a short screen) */
  --ph-app-bg: #050505;                       /* an open app's surface (its status strip is frosted over it) */
  /* desktop device */
  --dev-bezel: 12px;
  --dev-r: 58px;                              /* device outer radius */
  --dev-screen-r: 46px;                       /* screen radius */
  --dev-screen-h: clamp(640px, calc(100dvh - var(--sb-h, 76px) - 2 * var(--dev-bezel) - 56px), 820px);
}
.phone {                                      /* the home grid and the app surfaces */
  --hg-pad: 22px;                             /* grid side margin (18px short) */
  --hg-cx: 18px;                              /* column gap (16px short) */
  --hg-ry: 14px;                              /* row gap (12px short) */
  --hg-cell: 78px;                            /* row height: an icon and its label (70px short) */
  --pg-bg: #181716;                           /* an inset group's surface in an app */
  --pg-line: rgba(236, 227, 211, .09);        /* hairline between rows */
}
```
/* --tb-h: the tab bar's measured height (fallback 66px), set by shell.js like --sb-h. */
```

### 3.2 Mobile (< 760px)

On the phone route the **game HUD (status bar) hides** and the content padding goes to 0:
`.route-phone.has-phone .statusbar { display: none } .route-phone.has-phone .content { padding: 0; max-width: none }`.

The route class (`route-<view>`) and `has-phone` / `no-phone` go on `.shell` and are set by `setActiveNav`.

**The No phone screen is the exception: the HUD stays visible there.** That screen asks one question, "can I afford
$600?", and the stash belongs in view while you answer it.

The game tab bar is **always** visible, including inside apps, with no section lit while the phone is open.

Home screen, top to bottom, at 390×844. **Two pages that slide sideways** over a fixed dock: page 1 is app icons
only, page 2 the widgets. **One strict four-column grid** carries both pages and the dock; widgets snap to it.

| Block | Size | Notes |
|---|---|---|
| Safe-area top | `env(safe-area-inset-top)` | |
| **Phone strip** | 44px, sticky | Left (padding-left 26px): **the way back**, where a phone shows the app you came from: an ember ◀ and the page the phone was opened over ("◀ Hideout", "◀ Black Market", 2.1), Oswald 500 14px, the strip's full height as its target. It takes the clock's place on the home screen; in an app the clock is back. Carrier, signal and battery on the right (padding-right 22px, gap 7px). |
| Status chips | 34px, only when there is one | Jail, laying low, an event waiting, lost contact (3.3). On a short screen they take a row's worth back from the cells. |
| **Pager** (`.hpager`) | The full width, the rest of the height (14px under the strip) | A horizontal scroller, one page wide per page, `scroll-snap-type: x mandatory` with `scroll-snap-stop: always` (one page per flick), no scrollbar, `overscroll-behavior-x: contain`. |
| Page 1: **Apps** | 4 columns, 22px side margin, 18px column gap, rows of 78px, 24px row gap | Icons only (`HOME_GRID`): **Hideout · Operations · Fronts · The Ledger** (shortcuts to the pages), then **The Wire · Contacts**. The wallpaper's neon shows below them. |
| Page 2: **Widgets** | The same grid, 14px row gap | Row 1–2: **Recruits** 4×2. Row 3–4: **On the clock** 2×2 and **Messages** 2×2. Row 5: **The Wire** 4×1. |
| **Page dots** | Two 7px dots in 22px buttons | The page on screen lit white, the other bone at .34. Each dot is a button ("Page 2 of 2: Widgets", `aria-current` on the lit one) that slides to its page. |
| **Dock** | Radius 32px, 10px from the screen edges, 12px vertical padding | 4 apps (**Messages, Recruits, Black Market, Settings**), labelled like the grid, on the grid's columns. It does not move with the pages. |
| **Home indicator** | A 120×5 bar centred in the 22px under the dock (`--ph-dock-gap`) | Decoration on the home screen (`aria-hidden`, no pointer). |
| **Game tab bar** | `--tb-h` + safe-area bottom | The five sections. |

**The home fits its screen, like a phone's: it never scrolls up and down** (on phones `.phone--home` is `100dvh`
tall and the pager takes what the strip, the dots and the dock leave). A short screen (under 800px tall, or a
handset screen under 700px) shrinks the cells (70px), the icons (52px) and the Recruits widget's faces (54px). If
the widgets still need more room (360×640, 320×568), that page scrolls inside itself (`.hpage` has its own
`overflow-y`); the apps page never does, and nothing slides under the clock. Job names and the Wire headline
ellipsize.

**Turning the page** (`wirePager` in `views/phone.js`, wired once per pager node, kept in a `WeakSet`: morph drops
attributes the markup does not carry, so a `data-wired` flag would be lost on every re-render and the pager rewired.
A re-render (the poll, a banner's timers) therefore adds no listeners and never moves the pages under a finger; the
mouse drag's `is-dragging` class is drawn from the drag's state, so it survives one too):
- a finger or a trackpad scrolls the pager natively and the snap lands it;
- a mouse drags it (pointer events, from 6px of movement; a flick over .35px/ms or a drag past a third of the width
  turns the page, otherwise it springs back; the click that ends a drag is swallowed so no icon opens);
- the dots and `←` / `→` (on the home screen, outside forms and modals) slide to a page; when focus was in the
  pager it moves to the first icon or widget of the new page;
- the dots follow the scroll at once (`setHomePage`, no re-render), and the page is remembered while the phone is
  out: opening an app and coming back lands on the same page; putting the phone away resets it to the apps;
- under reduced motion the slide is instant.

The open-app zoom starts from the icon that was tapped (or the first visible icon for that app: on page 1 for
Contacts and The Wire, the dock for the rest), and closing an app shrinks back into it. Back on the home screen the
focus goes to that same visible icon or widget (The Wire opened from its widget hands the focus back to the widget,
not to the icon on the page that slid away).

### 3.3 Phone status strip

The clock, the carrier, the signal and the battery are `aria-hidden="true"`: decoration. On the home screen the
strip also holds the way back ("Put the phone away: back to Hideout"), a real link and the first tab stop. Contents:
- **Time**: Oswald 600 15px/1, letter-spacing .03em, tabular, bone.
  - The real local time, in the locale's hour cycle, **without** a day period ("9:47" or "21:47").
  - live.js ticks every `[data-clock]` once a minute.
- **Carrier**: "CARMINE TEL", Oswald 500 10px, letter-spacing .2em, uppercase, parchment.
- **Signal**: an SVG of 4 bars (17×11). Bar i sits at x = 4.4i, is 3 wide and 3 + 2.6i tall, has radius .8, and is
  filled bone. Bars that are not lit have fill-opacity .28. Online shows 3 lit bars.
- **Battery**: an SVG (26×12).
  - Outline: rect .6/.6, 21.8×10.8, radius 3.2, bone stroke at .45 opacity.
  - Fill: 2.4/2.4, 18.2·p × 7.2, radius 1.8. It is decorative, fixed at p = .76, and never nags.
  - Nub: a .5-opacity cap.

**States the hidden HUD used to show** move into a chip row directly under the strip (`.pchips`: 8px gap, 0 16px
8px padding). It is rendered by the same chip builder as `shell.js`:
- **Offline**: the carrier reads "NO SERVICE", the signal has 0 lit bars, and an ember chip says "Lost contact ·
  retrying". The `is-offline` class already exists on `<html>`.
- **Jail**: the status bar's jail chip (handcuffs, "In jail", a `data-cd` countdown, "Bail"), which opens the bail
  prompt.
- **Laying low**: the existing chip → `#/market`.

### 3.4 Wallpaper

The wallpaper is rain on a window over Port Carmine at night:
- the city is out of focus behind the glass;
- the drops are sharp;
- the light is bone on neutral charcoal;
- red appears only as a neon blade and a few windows.

It is generated (Appendix B.1, `wallpaperSVG({ w, h, seed })`, deterministic per seed). Parameters:
- horizon at `h·0.66`;
- three blurred skyline layers:
  - far: fill `#131313`, windows .42, blur 3.2;
  - mid: `#0d0d0d`, .8, blur 2.3;
  - near: `#080808`, .85;
- window colour `#f4eee6`, with 4–10% red `#ff3b4a`;
- 26 bokeh circles at blur 5;
- 7 receding street lamps;
- a red neon blade at `x = w·0.9`, with a crimson glow ellipse;
- an 18% black veil;
- 230 drops with sizes from a power law, 9 large drops, and 9 runs with a bead each;
- a top and bottom shade, then a vignette.

**How to ship it:**
- Generate the SVG string once per session, in a new `public/js/wallpaper.js`.
- Set it as a CSS custom property:
  `document.documentElement.style.setProperty('--ph-wall', 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")')`.
- Paint it with `.phone__wall { position: fixed; inset: 0; z-index: -1; background: #050505 var(--ph-wall) center / cover }`.

This keeps around 1,000 SVG nodes out of the DOM. morph never diffs them, the browser rasterizes once, and
`img-src 'self' data:` already allows it. The desktop backdrop reuses the same image, blurred (section 3.7).

### 3.5 App icons and dock

- **Icon**: a 60px squircle (radius 27%) with a warm top sheen, a hairline inner ring and a soft shadow. One glyph,
  half the tile. Each app has its own tile, like a real phone's, all in the game's palette: **Messages** red with a
  white bubble, **Recruits** a bone calling card with the fedora in blood red, **Black Market** black with a red rim,
  an ember bag and a red glow from below, **The Wire** newsprint with a dark paper, **Contacts** warm grey with a bone card, **Settings**
  steel with dark knobs. The **shortcuts** to the pages are dark red glass with the tab bar's red glyph, so the dock's
  four (red, bone, black with its red rim, steel) read apart at a glance and apart from the shortcuts above them. A per-app
  `--gs` evens out how big each piece of artwork reads.
- **Label**: Inter 500 11.5px, white, with a soft dark shadow, under every icon, the dock's too (the owner found
  things hard to find; a phone names its apps).
- **Badge**: a classic red circle (22px, `#f2303f`, white Inter 600 13px) on the tile's top-right corner, capped at
  "99+"; it is `aria-hidden` (the link's label says "3 new").
- **Pressed**: the tile scales to .9 and dims (brightness .6) in 80ms.
- **Locked**: no colour, the glyph in steel, a 20px padlock disc on the corner, the label at .62.
- **Dock**: frosted (`rgba(30,28,26,.44)`, `blur(30px) saturate(1.6)`), no outline, a 1px top highlight. It holds
  Messages, Recruits, Black Market and Settings and stays put while the pages slide.

### 3.6 The phone in your pocket

The owner found the old status-bar button "way too small … more like a settings button". The phone is now a
characterful handset that is part of the scene (then, loving it, asked for it "a bit smaller, its not the most
important thing in the game": about 25–30% smaller on phones and 15% on a desk, same design): a burner sticking out of a jacket pocket, lit red, labelled PHONE.
It is not a tab, so the tab bar still has no hero; it is a pocket at the end of it. `public/js/pocket.js` draws it
(`pocketHtml(view, { onPhone, back })`) into `<div class="pocket" id="pocket">`, mounted after the tab bar and
redrawn by `renderShell` on every store update. CSS in `public/css/phone.css` ("the phone in your pocket").

**Anatomy** (`.hs`, one link, `data-key="hs"`): `.hs__win` is the window the handset shows through, cut at the
pocket's mouth; `.hs__dev` is the handset (a dark body with a 1.5px ember rim and a red glow, volume and power keys,
tilted −7°), with `.hs__scr` (a red radial screen, a camera notch, a glare) showing the unread count (`.hs__n`, 30px,
white-hot glow, "TEXTS" under it) or a chat glyph; `.hs__lip` is the welt in front (dark leather with a dashed red
stitch); `.hs__label` says PHONE.

| | Phones (< 760px) | Desk (≥ 760px) |
|---|---|---|
| Where | A 60px slot at the right end of the tab bar (`.tabbar { padding-right: var(--pk-w) }`), a hairline separating it from the tabs (each of the five tabs gets about 66px at 390). The handset reaches 30px above the bar. | A stitched patch pocket (`.hs::after`, `::before` for the stitching), 120px wide, 24px from the right, 18px from the bottom of the viewport. |
| Handset | 44 × 82px, 64px out of the pocket, the count 22px, the label 10px | 72 × 134px, 92px out (tucked lower, so it barely touches the row of buttons above it), the count 34px, the label 11px |
| Under 380px wide | 56px slot, 42 × 78px handset, 61px out, 28px rise | |
| The bubble | To the left of the slot, above the tab bar, up to 300px wide, one line of text | To the left of the handset, 320px wide, two lines |
| On the phone route | The slot becomes **Put away** (`.hs--away`: a down chevron, an ember bar like the active tab, "Put away", or "Back" at Two-Tone's counter); it goes back to the page underneath (`phoneReturn()`) with the `close` sound. | Hidden (`.route-phone .pocket { display: none }`); the stage has its own way back. |

The link's box reaches up over the whole handset, so all of it is the hit area and the tutorial's spotlight frames
all of it.

**States.**
- `.has-news`: unread texts; the screen breathes (2.4s).
- `.is-buzzing` (620ms, `BUZZ_MS`): the `hs-buzz` keyframes, ±4° and ±1.5px in two bursts timed to the buzz sound's
  pulses (0–0.19 s and 0.28–0.47 s), then a settle. A second batch while the first is out starts the shake over.
- `.is-ringing` (while the bubble is out): the handset jumps 10px (15px on a desk) further out of the pocket.
- `.is-locked` (before the burner): grey rim, desaturated body, dead glass with a padlock, and a pawn ticket
  (`.hs__tag`, "$600" in typewriter type on a manila tag, on a string from the handset's corner).
- Hover (devices that hover) and keyboard focus raise it 5px; focus adds a white-hot and ember ring and underlines
  the label. `:active` presses it 2px back in.

**The bubble** (`.pkb`, `data-key="pkb-<text id>"`, a link): the sender's portrait (40px, 46px on a desk, ember
ring), the first name or "3 new texts", an "N new" pill when one sender sent several, "now", and the first words
(prefixed "Nico:" when several senders). It opens `#/phone/msgs/<thread>` (one sender) or `#/phone/msgs`, with the
`open` sound. It pops out of the handset (.42s), stays 4 s (`BUBBLE_MS`), and slides back in (.34s). Opening the
phone clears it (`pocketQuiet()`).

**Layers.** `.pocket` is `position: fixed; z-index: 72`: over the tab bar (70), under the sheets and modals (400+),
the dialogue (600) and the toasts, so events, outcomes, the bail sheet and the planner always cover it. On phones
toasts sit above the handset. Every page keeps its last card clear of it: the content's bottom padding is the tab
bar plus the rise plus 22px on phones, 172px on a desk. The phone route on a desk has no pocket and no corner to keep
clear: its content keeps the 70px (64px under 1024px) that the stage's negative margin cancels, so the desk is exactly
the window and never scrolls.

The sizes are custom properties on `:root` in `phone.css` (`--pk-w` the slot, `--pk-dev-w` / `--pk-dev-h` the
handset, `--pk-show` how much sticks out, `--pk-lift` the jump, `--pk-rise` the reach over the tab bar, `--pk-tilt`,
`--pk-win-l` / `--pk-win-r` the window it shows through), overridden under 380px and from 760px.
`test/pocket.test.js` pins them.

**The rail** (desktop) keeps its **Phone** entry under a `.rail__sep` hairline after the five sections: a steel
glyph and the padlock disc before the burner, the unread badge after, and a shake when a text lands.

### 3.7 An open app

| Part | Spec |
|---|---|
| Surface | Near-black `--ph-app-bg` (`#050505`). The wallpaper is hidden. The phone's status strip stays on top, frosted like the navigation bar, so the content scrolls under both. |
| **Navigation bar** | Sticky under the strip, `rgba(8,8,8,.84)` with `blur(22px)`, a hairline under it. A 44px row: **back** (a 11×19 chevron and the parent's short name, "Home", "Ledger", "Messages", Inter 16px; a link to the parent route, never `history.back()`), the **title** centred (an `<h1>`, Inter 600 17px, ellipsized), and an optional **action** on the right (The Wire: refresh). |
| **Wallet** | One quiet centred line under it: `money-stack` + stash (`data-live="stash"`, cash), `bank` + clean (cash-dim), an ember `flame` + heat (bone). Oswald 500 13.5px, tabular, 13px dust icons. |
| Body | Padding `14px 16px`, plus a bottom allowance for the tab bar. Groups 22px apart. The views drop their page heads in the phone: the navigation bar names the app. |
| **Home indicator** | A link to `#/phone` ("Home screen"). Desktop: a 134×5 bar at the bottom of the screen. Mobile: a 120×5 bar fixed just above the tab bar, over a short fade, so an app ends like a phone's screen; the navigation bar's back chevron is the other way home. |

**Keyboard.** `Esc` goes to the parent route: from a thread to Messages, from an app to home, from home to the page
the phone was opened over. It is ignored while a modal or dialogue is open or while focus is in a form field.

### 3.7.1 Inside an app: the native kit

The apps are drawn from the same builders (`public/js/views/phone-kit.js`), so the phone reads as one system.
Recruits is the exception: it reuses the Crew page's candidate cards, sized for the screen, so a recruit looks the
same in the phone and on the page.

- **Inset grouped list** (`group`): a quiet sentence-case heading (Inter 600 13px, dust) with an optional right-hand
  slot, rows on one 14px-radius surface (`--pg-bg`), an optional footnote. One level of grouping, no boxes in boxes.
- **Row** (`row`): a 30px rounded glyph square (`glyph`) or a round face (`face`), a title (Inter 600 15px), one dim
  line (13px) and an optional second dimmer line, then a value, a chevron or a **trail** beside it. Hairlines
  between rows start after the lead. The row is a link, a button or plain; a trail pill is never nested inside it.
- **Pill** (`pill`): Inter 650 14px, 32px tall. **Primary is red** and is used for the action a row exists for
  (Pay off $X in Contacts). Ghost (bone on .11) for the second choice ("Work the street" on a locked app), quiet
  (outlined) for Drop, danger (ember on red .13) for a destructive one. **Disabled is plainly different**: grey
  text on a faint fill, no red. A pill with `data-cost` is disabled by live.js while you are short, and its price
  turns ember; an affordable action never looks disabled.
- **Notice** (`notice`): an empty or error state (The Wire's "Quiet night", "The line is dead"; no messages).
- **Segmented control** (`segmented`) and the figure, bar and pip builders are kept in the kit for apps that need
  them; none of today's apps does.
- **Sheet** (`sheet`, `liveSheet`): a bottom sheet with a grabber. A live sheet redraws itself on every state change
  (morphed in place) and closes when what it shows is gone. Opened from inside the phone, a sheet or an alert (the
  payroll's Drop, Sign out) lives in the handset's screen on a desk (`openModal({ host: phoneHost(el) })`): it rises
  from the bottom of the phone, not the browser. Re-renders leave it alone (`data-morph-skip`) and it closes when
  the page moves on.

The apps:

| App | Layout |
|---|---|
| Recruits | The call: "New faces in 4:12" and a ghost **Ask around $X**; a banner with **Upgrade** when the beds are full; one card per candidate (portrait and level, role, name and nickname, what the role does, skill and loyalty meters, the hourly wage, the signing fee) with a red **Hire**; the roles that will not work for you yet, dimmed with their rank; and a line to the Crew page ("Your people are on the Crew page"). |
| Black Market | The Business page's cards in the app frame (2.4): the heat card with Lay low and Grease side by side, the Equipment cards with a red **Buy**, the payroll card. It is the one app, with Recruits, that keeps the game's big dramatic cards instead of the native list kit. |
| Contacts | Your people (rows that open their thread), the payroll (faces, effects, **Pay off $X** or Drop). |
| The Wire | One row per headline: a glyph for the kind (ember when hot), the headline, the kind and how long ago. Refresh in the navigation bar. |
| Messages | The thread list and the threads (7.1). |
| Settings | Your profile row (opens the dossier), Sound (a Music switch, a Volume row, a Sound effects switch, its Volume row), Account (Sign out, Sign out everywhere). |

### 3.7.2 Motion

- **Open**: the new page scales up from the centre of the icon (or widget) it opens from, .16 → 1 with a fade, in
  .36s (`cubic-bezier(.25,.8,.3,1)`).
- **Close**: the app's ghost (`.ph-ghost`) shrinks into the icon it opened from while the home grid settles from 1.1
  to 1 and the icon takes the landing. It starts as the app's screen (the frosted strip and navigation bar over the
  dark body), the home screen shows through it from early on, and on the way it turns into the icon's own tile and
  lands on it at the tile's size and corners (`ghostAim` measures the icon at rest and sets `--gx`/`--gy`,
  `--gsx`/`--gsy`, `--gr` and the tile's colours; .36s). So the app goes back into its icon and becomes it, rather
  than a black slab.
- **Push / pop**: a nested page (a dossier, a thread) slides in from the right; going back slides the parent in from
  the left. .28s. An app opened from another app fades in.
- A racket or a tab inside the same app has no motion; the segmented control is the feedback.
- **The home pages** slide sideways under a finger (native scroll-snap), or smoothly from the dots and the arrow keys.
  The dock and the dots stay put.
- The motion belongs to a page that just arrived: a re-render never replays it (the node keeps its class), and
  `prefers-reduced-motion` turns it off entirely.

### 3.8 Desktop (≥ 760px)

The rail and the HUD stay exactly as they are. The phone route renders a **stage**:

- **`.phone-stage`**
  - A grid `minmax(0,1fr) auto minmax(0,1fr)`, gap 40px, `min-height: calc(100dvh - var(--sb-h))`.
  - It bleeds over the content padding (margin `-26px -30px -70px`) and has `overflow: hidden`.
  - **Backdrop**: a dark desk at night, from the bottom layer up:
    - the wallpaper at .26 opacity with `blur(6px)` (the city's glow, far behind);
    - a warm lamp from the upper left (`rgba(255,214,160,.085)`), a soft pool around the phone and a darker floor
      at the bottom, over a warm near-black gradient;
    - a leather blotter under the handset (`::after`: up to 760px wide, radius 22px, a dark brown gradient with a
      faint stitched edge);
    - the handset casts a long shadow down and to the right, away from the lamp.
- **`.device`**
  - Overall size: 414 × (`--dev-screen-h` + 24) px. With a 900px-tall window the screen is 704px.
  - Padding `--dev-bezel` (12px), radius 58px.
  - Metal bezel: `linear-gradient(135deg, rgba(236,227,211,.28), transparent 18% 82%, rgba(236,227,211,.16))` over
    `linear-gradient(160deg, #2e2b29, #0c0b0b 42%, #1d1b1a 70%, #080707)`.
  - Rings: inset 1px bone .3, 2.5px #030303, 3.5px bone .07.
  - Drop shadows: `0 50px 90px -40px #000, 0 30px 60px -30px rgba(0,0,0,.9)`.
  - A floor shadow: an ellipse blurred 14px.
  - **Side buttons**, 4px wide, gradient `#0b0a0a → #3a3633 → #151413`:
    - action: left, top 118, 30 tall;
    - volume up: left, top 170, 54 tall;
    - volume down: left, top 236, 54 tall;
    - power: right, top 200, 86 tall.
- **`.device__screen`**
  - Size 390 × `--dev-screen-h`, radius 46px, `overflow: hidden`, background #000.
  - `container: screen / inline-size` (see the risks in section 12).
  - The phone scrolls **inside** it, with no visible scrollbar.
  - The strip is 50px tall, with padding `0 28px 0 32px`.
  - The home indicator is absolute at the bottom: 34px tall, bar at padding-top 20px.
- **Camera**: a 12px punch-hole, top 15px, centred, `radial-gradient(circle at 38% 34%, #3a3633, #0a0a0a 55%, #000)`.
- **Glare**: `linear-gradient(118deg, rgba(255,255,255,.075) 0%, rgba(255,255,255,.02) 26%, transparent 27%)` over
  the whole screen, with `pointer-events: none`.
- **Hint**: bottom of the left column, a `kbd` chip: "`Esc` · Back to Black Market" on the home screen (the page the
  phone was opened over), "`Esc` · Home screen" in an app, "`Esc` · Back" in a thread (Oswald 500 10.5px, .16em). It is hidden
  for `pointer: coarse`.

At 760–1023px the rail shrinks to icons (84px), and the stage still fits a 414px device. When the window is shorter
than ≈756px, the screen height floors at 560px and the page scrolls.

**Sheets from the phone live in the handset.** The alerts opened from an app (the payroll's Drop, Sign out) rise
inside the device's screen. Outcomes and dialogue events stay
page-level above the phone, with their existing sizing, focus trap and sheet behaviour.

### 3.9 Type summary

Inter for content; Oswald only for figures and the few small labels that stay in capitals (the strip's carrier).

| Element | Font |
|---|---|
| Strip time | Oswald 600 15px, tabular |
| Widget heads | Inter 600 13px, sentence case, with a 15px coloured glyph |
| Recruits role / foot | Inter 600 11.5px parchment / Inter 400 12.5px dust |
| Widget job name / time | Inter 600 12.5px / Oswald 500 12.5px tabular |
| Messages sender / text | Inter 600 13px bone / Inter 400 13px/1.35 parchment (bone while unread), 3 lines |
| Wire widget kicker / headline | Inter 600 12px dust / Inter 500 13.5px bone, 2 lines |
| App label | Inter 500 11.5px, white, under every icon (the dock's too) |
| Navigation bar back / title | Inter 400 16px / Inter 600 17px |
| Wallet | Oswald 500 13.5px tabular |
| Group heading | Inter 600 13px, dust |
| Row title / line | Inter 600 15px / Inter 400 13px |
| Pill | Inter 650 14px |
| Text bubbles | Inter 400 14.5px/1.42; time Inter 10.5px, dust |
| No phone title / line | Playfair Display italic 900 40px / Special Elite 17px/1.35 |

---

## 4. Widgets

All widgets sit on the **second home page** (a swipe right from the apps, 3.2), on the same grid, and share the glass
treatment:
- radius 22px, padding 14px 16px;
- `background: rgba(22,20,19,.52)` with `backdrop-filter: blur(26px) saturate(1.5)`;
- no outline: a 1px top highlight (`inset 0 1px 0 rgba(255,255,255,.075)`) and a soft drop shadow;
- every widget is a link; it dims and shrinks a little while pressed.

Every number is live through the existing live.js attributes. **No widget polls on its own.** Money and heat are not
widgets: the status bar shows them on every page, and every app's header carries the wallet line (3.7).

### 4.1 Recruits (4×2)

- **Head**: `fedora-crew` "Recruits", with "3 looking" (or "Nobody yet") on the right.
- **Faces**: up to three candidates, each a portrait with its role (glyph and name) under it. With nobody looking:
  "Everyone worth hiring already signed."
- **Foot**: `hourglass` "New faces 4:12" (`data-cd` on the recruit refresh) on the left; the beds on the right
  ("3/6 beds", ember when full).
- **Tap target**: `#/phone/recruits`. Outside the phone the same list is the Crew page's **Recruit** tab
  (`#/crew/recruit`).

### 4.2 On the clock (2×2)

- **Head**: `stopwatch` "On the clock", with `n/slots` on the right.
- **Rows**: up to 2 runs, ready ones first, then by `endsAt`.
  - Each row has the op's glyph in a small rounded square (ember when ready), the name (ellipsized), and a countdown
    (`data-cd=endsAt data-cd-on="run"`) or "Ready". A job with a Work It round ready has a lit ember and "Work it"
    beside its countdown, on the same line (a status, not a button: docs/plays/work.md §5).
  - More runs show as "+n more"; a widget too short for two rows and that line drops it whole (the head counts them).
- **Foot**: "Ready to collect" (or "2 ready to collect") in cash green when something is done, otherwise "Operations".
- **Empty state**: "Nothing on the clock. The street is waiting."
- **Tap target**: `#/ops`, the On the clock card at the top of Operations, where Collect lives. The widget has no
  button of its own.

### 4.3 Messages (2×2)

- **Head**: `chat-bubble` "Messages", with "2 new" in ember while texts are unread.
- **Body**: the newest text: a small round face and the sender's name, then up to three lines of the text.
  No texts yet: "No texts yet."
- **Tap target**: the newest sender's thread while it is unread (`#/phone/msgs/<id>`), otherwise `#/phone/msgs`.

### 4.4 The Wire (4×1)

- **Always drawn** (with The Wire's icon on page 1, one of its two ways in from home): "Tuning in…" until the line
  answers, "Quiet night. Nothing on The Wire yet." when there is no news.
- **Masthead tile**: 46×46, radius 12px, dark glass, a bone `newspaper` glyph.
- **Kicker**: "The Wire · *Kind* · 6m ago" (Inter 600 12px, dust; the kind in parchment, ember when hot).
- **Headline**: 2 lines, Inter 500 13.5px, bone.
- **Data**: the newest item from the `wire` remote. `phone.enter()` calls `fetchRemote('wire')` when the home screen
  opens.
- **Tap target**: `#/phone/wire`. The Wire is also a page (`#/wire`, The Ledger section) with the same news.

---

## 5. Before the burner: the "No phone" screen

`#/phone` (and any `#/phone/…`) while `!hasPhone(state)`. The HUD stays visible. On desktop the same content is a
normal page, centred, `max-width: 640px`.

Top to bottom:
1. **Kicker**: `pocket-watch` in ember, "Two-Tone's pawn counter · Saltmarket St."
2. **Title**: "No phone." (Playfair italic 900 40px).
3. **Art** (`figure`, aspect ratio 36/23, radius 16px, 1px frame).
   - A dead candybar burner lies on the counter under a single lamp, with a manila pawn ticket tied to it ("No. 1931
     / $600").
   - Two coins.
   - An ashtray with a lit cigarette. **Its ember is the only red in the picture.**
   - A "No service" pill sits top-left: the signal glyph with 0 bars, Oswald 10px .2em.
   - `role="img"` with a written description. The art is Appendix B.2.
4. **The line** (Special Elite 17px): "Nobody can reach you. You can't reach anybody."
5. **The buy box** (card, radius 14px, padding 14px):
   - **Goal row**: "<b data-goal-left="600">$188</b> to go", with "Burner **$600**" on the right.
     - When affordable, CSS `:has(.btn:not(.is-short))` swaps the row to "Two-Tone is waiting."
   - **Bar**: `bar bar--cash` with `data-goal="600"`, `role="progressbar"`.
   - **The CTA**: `<button class="btn btn--primary btn--block" data-act="phone-buy" data-cost="600">` with
     `smartphone`, "Buy a burner" and `<em>$600</em>`.
     - Short of cash, live.js marks it `.is-short` and disabled. It renders as a dashed ghost button with the price in
       ember.
     - When affordable, it is the red primary with a glow.
6. **Explanation** (14px, parchment): "In this city the work, the crew and the black market all come through a phone.
   Nico "Two-Tone" keeps a drawer of burners behind the counter: prepaid, no name, no questions."
7. **"What a phone opens"**: six dimmed tiles (Rackets, Recruits, Market, Fronts, Messages, Contacts), 42px, dust
   glyphs, in a dashed box.
8. **Link**: `street-light` "Meanwhile, work the street" → `#/ops/street`.

The `phone-buy` action is `act('/upgrades/buy', { upgradeId: 'burners', level: 0 }, { btn })`, with no toast (the
level makes a stale second tab fail instead of buying level 2). The boot sequence is the feedback. The Black Market's
Burner Phones card sends the same action and then opens `#/phone`, so the boot plays in the handset.

Other places that point here before the burner:
- **Hideout**: "The crew" panel is replaced by a **Get a burner** card: `smartphone` medal, "No phone, no crew.
  Nobody hires a stranger they cannot call.", the same goal bar, and a button → `#/phone`.
- **Operations, Crew's Recruit tab, Fronts, Black Market**: the burner banner ("A burner is $600 · $188 to go", a line on what it
  opens) and, where a deal needs the phone, a ghost "Get a burner first" or "Burner first" → `#/phone` (2.4).
- **The planner's Recruit link** reads "Get a burner to recruit" → `#/phone`.
- **Consigliere tips**: before the phone, the Hideout tip pool is `nophone` plus `heat` plus `jail` only (section 8).

The Black Market keeps selling **burner levels 2–5**, unchanged. Level 1 shows as owned.

---

## 6. Boot sequence

The boot plays once per boss: right after the purchase, or the first time a grandfathered player opens the phone. It is
remembered in the phone record (`booted`, section 7.3). It runs as an overlay inside the phone surface, which is the
whole content area on mobile and the device screen on desktop.

| t (s) | Beat |
|---|---|
| 0.00 | The purchase succeeds. The handset in the pocket comes alive (lit screen, red rim), and the rail entry's padlock disc pops off (scale 1 → 0, 180ms). The surface is black glass: `#000` with a faint 118° glare. |
| 0.15–0.90 | The `gun-rose` mark fades and scales in (.96 → 1) at the centre, with the RED LEDGER wordmark under it (Playfair italic 900 24px, RED in crimson). Below, "NO SIM" in Oswald 500 12.5px .2em, parchment. A 1px hairline fills under it. |
| 0.90–1.60 | "NO SIM" cross-fades to **"CARMINE TEL"** in bone, with four signal bars that fill one by one (150ms apart). The strip's bars light too, then the battery appears. |
| 1.70–2.40 | The wallpaper fades in behind (500ms) while the boot screen fades out (from 1.85s). The clock appears. |
| 1.95–2.50 | The first page's icons pop in (scale .6 → 1, fade, staggered about 40ms, `--ease-out`) under the fading boot screen (the skyline never sits there alone), then the page dots fade in and the dock rises last. |
| 3.20 | The **first text** drops in as a notification banner (section 7.2), with a 60ms vibration (where the browser allows it after a tap) and the two-note `text` ping of the sound effects (`sfx.js`, when they are on; docs/DESIGN.md "Sound"). The Messages badge counts up, and the handset's screen with it. |

- **Skip**: a "Skip" text button (bottom right, 44px target). Any click, tap or key also jumps to the final frame,
  and the key that skips does nothing else (an arrow would otherwise also turn the new home screen to the widgets).
- **Reduced motion**: there is no sequence. The home screen renders immediately, with the banner shown statically.
- **Announcement**: an `aria-live="polite"` region says "Phone unlocked. 2 new messages."
- **Deep link**: if a deep-linked app was waiting (section 2.2), the new home screen stays up for about a second after
  the final frame, then the app opens. A skip, or the player going somewhere, opens it at once.

---

## 7. Messages

### 7.1 UI

- **Thread list** (`#/phone/msgs`). Each row has:
  - a 48px portrait (`npcPortraitSVG`);
  - the name (Inter 600 15px);
  - a one-line preview in dust;
  - the time on the right;
  - when unread, a bold name and an 8px ember dot.

  The threads are **Matteo Ferro** ("The Consigliere") and **Nico "Two-Tone" Bellandi** ("Fence & Supplier"). Nico's
  thread is optional for v1.
- **Thread** (`#/phone/msgs/<id>`):
  - **Contact header**: a 64px round portrait with a frame ring and a 4px gap ring, the name in Inter 600 16px, and
    the title in Oswald 10.5px .18em, dust.
  - **Day separators**: "Earlier", "Yesterday", "Tonight", or a date, in Oswald 10px .2em, dust.
  - **Bubbles** are incoming only, left-aligned:
    - `max-width: 86%`, radius `20px 20px 20px 7px`;
    - `linear-gradient(180deg, #1f1d1c, #181716)` with a 1px inset ring;
    - Inter 14.5px/1.42 bone, and the time bottom-right in Inter 10.5px, dust.
  - **Unread bubbles** carry a 2px **ember left edge** until read.
  - **CTA**: a bubble can carry one pill link, such as "Open Narcotics" or "Find recruits" (Oswald 11.5px .12em,
    ember glyph, dark pill with a `--line-strong` ring), to that page, racket or app (`textHref(app, cat)` in
    `public/js/routes.js`).
  - The thread opens scrolled to the newest bubble. There is no reply box; the burner only receives.

### 7.2 Notification banner

On the phone route, a text that arrives shows as a banner:
- position: absolute, top under the strip, 10px side margins, radius 22px;
- background `rgba(22,20,19,.82)` with `blur(24px) saturate(1.2)`;
- a 40px portrait, the name, the time, and two lines of text.

It stays 4s and then slides up. Tapping it opens the thread. Only one banner shows at a time, and further texts only
bump the badge. Under reduced motion there is no slide.

### 7.3 Storage and delivery

Texts are **client-derived**: the server never decides which text arrives, it only remembers what the burner has seen
(`state.phone`, below).

- **Data**: `PHONE_TEXTS` in `shared/content.js`. Each entry is
  `{ id, from: 'ferro' | 'nico', when, text, app?, cat?, label? }`, where `when` is a small declarative trigger, `app`
  names the page or phone app its button opens (`ops`, `crew`, `fronts`, `market`, `ledger`, `recruits`, `msgs`,
  `wire`, `contacts`, `settings`) and `cat` a racket on Operations (`server/game/events.js` validates both):

  | `when` | True when |
  |---|---|
  | `'boot'` | The phone has booted. |
  | `'legacy'` | The phone has booted and `flags.phoneGrandfathered`. |
  | `'rank:N'` | `derived.rank.index ≥ N` |
  | `'crew:N'` | `state.crew.length ≥ N` |
  | `'heat:N'` | Heat ≥ N |
  | `'jail'` | `state.jail` is set |
  | `'legend'` | One text per Legend tier reached (`legend.<tier>`; tier N is `derived.rank.index ≥ 11 + N`, Kingpin is index 11) |
  | `'roxie'` | Roxie will talk business: `VICE_RESPECT` respect and the Nightlife racket not open yet (`formulas.roxieReady`) |

- **Storage** (`public/js/phonebook.js`), two copies merged both ways:
  - `rl.phone` in localStorage, keyed by boss name, keeping at most 8 names like `rl.hqSeen`:
    `{ booted: <ms>, got: { <id>: <ms> }, read: { <id>: 1 }, apps: { <appId>: 1 } }`. Private mode falls back to
    memory. It is read afresh for every change, so a second tab cannot write an old copy back, and the per-boss maps
    have no prototype (a boss may be called `__proto__`).
  - `state.phone = { booted, got, read }` on the server, sent with `POST /api/phone/sync` whenever this device knows
    something the server does not. Merging is a union: the earliest boot and arrival times win and read only grows.
- **Delivery**:
  - `store.js` runs `deliverTexts(view)` after every `setView`.
  - It stamps `got[id] = serverNow()` the first time a trigger is true. At most one rank text per rank, and boot texts
    get 1-second spacing.
  - The thread order is `got` time, then list order.
  - **unread** = got and not read, counted from the same list the threads show (a Legend text above the current tier
    is not listed, so it is not counted either).
  - Opening a thread marks its texts read once it has been on screen for 1.5s, or on leaving.
- **Legacy players**, the first time a grandfathered boss boots the phone:
  - every text whose trigger is already true is stamped **read**, so the history is there but there is no backlog;
  - the `legacy` text is the only unread one, and the boot texts are skipped.
- **Another device** picks up the server's record: no boot sequence, the same texts with the same times, read where
  they were read. A burner bought before the server kept this record (no `flags.burnerAt`, not grandfathered) and
  seen on a device with no record anywhere is taken as booted elsewhere: no boot, the history arrives read except the
  newest two texts. Only the unlock glow of each app (`apps`) stays per device.

### 7.4 The texts

The Consigliere (Matteo Ferro) writes formal and terse, with no contractions, and ends dry.

| id | when | Text | CTA |
|---|---|---|---|
| `boot.1` | boot | New number. Good. I have it, and nobody else needs to. | |
| `boot.2` | boot | This phone is how business finds you now: work, people, the market. Lose it and you lose all three. | |
| `crew.1` | boot (third) | A boss without a crew is a thief with ambitions. A Lookout keeps you out of handcuffs; a Dealer earns while you sleep. Pay them every hour. Unpaid crew have long memories. | Find recruits (`#/phone/recruits`) |
| `legacy` | legacy | Your uncle never trusted telephones. Neither do I. But the city moved on, so we move with it. The work, the people and the market call this number now. Keep it on you. | |
| `ledger.1` | crew:1 | The Ledger ranks every boss in this city by what their empire is worth: cash, crew, fronts, property. Today your name is somewhere near the bottom. I am an old man. Do not make me wait. | Open The Ledger (`#/ledger`) |
| `market.1` | heat:35 | You are getting warm. Two ways to cool a room: lay low and let the city forget you, or put a folded newspaper on the right desk at the precinct. Both are in the Black Market. | Open the Black Market (`#/market`) |
| `jail.1` | jail | They let you keep the phone? Good. A cell stops new jobs, not business. Collect what is finished, pay your people, and decide what your time is worth. | Open the Black Market (`#/market`) |
| `rank.1a` | rank:1 | Runner. They say your name on the corners now. People will call with real work: product and iron. It is all in Operations. Bring the right crew. | Open Operations (`#/ops`) |
| `rank.1b` | rank:1 | Dirty money is borrowed money. The police can take every dollar under your mattress. A laundromat is cheaper than a lawyer. Buy one, and wash. | Open Fronts (`#/fronts`) |
| `rank.2a` | rank:2 | Hustler. Some of the police already know your face, which means some of them can be bought. Officer Kowalski has three kids and two mortgages. I put his number in your Contacts. | Open Contacts (`#/phone/contacts`) |
| `rank.2b` | rank:2 | Protection, cards and loans: the rackets are open to you. Steadier money, fewer sirens. Some jobs now want a Muscle. Hire one before you need one. | Open Rackets (`#/ops/rackets`) |
| `roxie.1` | roxie | A woman called Roxie has been asking about you on Pell Avenue. The women there choose who keeps their corners safe, and you are big enough now to be asked. Go and hear her out. Politely. | Find Roxie (`#/ops/vice`) |
| `rank.3` | rank:3 | Associate. The families have started to notice. There are vaults in this city that open for the right Hacker. Look under Heists. | Open Heists (`#/ops/heists`) |
| `rank.4` | rank:4 | Soldier. Detective Calloway buys her own coffee. Mostly. For the right envelope, files get lost. Her number is in your Contacts. | Open Contacts (`#/phone/contacts`) |
| `rank.5` | rank:5 | Enforcer. People cross the street when they see you coming. Good. Make sure none of them cross you. | |
| `rank.6` | rank:6 | Capo. You have people who answer to you, and people who answer to them. Captain Dolan will take a meeting now. He is not cheap. Neither is a raid. | Open Contacts (`#/phone/contacts`) |
| `rank.7` | rank:7 | Underboss. Somewhere across town, Don Vescari is reading your name in the paper. Let him read. | |
| `rank.8` | rank:8 | Boss. Your uncle's chair. It fits you better than I expected. Judge Pike believes in second chances, especially paid ones. | Open Contacts (`#/phone/contacts`) |
| `rank.9` | rank:9 | Don. I have served two men with that title. One of them died in his bed. Be that one. | |
| `rank.10` | rank:10 | Godfather. Senator Crane asked after your health. Politely. That is how you know you matter. Her number is in your Contacts. | Open Contacts (`#/phone/contacts`) |
| `rank.11` | rank:11 | Kingpin. There is nobody left to climb past, only people climbing after you. Watch the stairs. | |
| `legend.<tier>` | legend (each tier) | Another line in The Ledger with your name on it. They will tell stories about you. Make sure they get the details wrong. | Open The Ledger (`#/ledger`) |

Nico "Two-Tone" Bellandi (optional, Black Market news). His voice is quick and salesy, with contractions.

| id | when | Text | CTA |
|---|---|---|---|
| `nico.1` | boot | Two-Tone. Burner's clean, prepaid, no name. First favor: a package needs to cross town tonight, no questions, cash when it lands. Look under Narcotics. | Open Narcotics (`#/ops/drugs`) |
| `nico.2` | rank:1 | Police scanner and some IDs that'll pass a squint. Fell off a truck. You're big enough to buy now. | Open the Black Market (`#/market`) |
| `nico.3` | rank:2 | Hidden vault, goes behind a bookcase. Cops never move the books. | Open the Black Market (`#/market`) |
| `nico.4` | rank:4 | Armored cars. Steel's cheaper than lawyers. Thursday. | Open the Black Market (`#/market`) |

Dialogue events stay **in person**, as they are today; texts never replace them. The outcome modal's "Promotion"
block also stays. The rank text adds what opened.

---

## 8. Tutorial (rewritten)

`shared/content.js` `TUTORIAL` becomes five steps. The crew, fronts and ledger lessons move into texts (section 7.4).

| # | focus | Text |
|---|---|---|
| 1 | | Your uncle left you his name, his enemies and his debts. I was his consigliere. Now, God help us both, I am yours. Sit. Listen. I only say things once. |
| 2 | `status-cash` | This is your stash. Dirty money, and not much of it. Every family in Port Carmine started with less. The ones that lasted learned to count. |
| 3 | `operations` | Start on the street. Lift some wallets, sell a few dime bags. Every job takes time and pays only when you collect it. Patience is cheaper than bail. |
| 4 | `status-heat` | Every job warms the room. The hotter you run, the likelier the handcuffs. Let it cool, and vary your work: the same job three times running is not a habit. It is a confession. |
| 5 | `phone` | And get yourself a burner. Two-Tone sells them over his counter: six hundred, cash, no questions. In this city the work, the people and the market all come through a phone. Until you have one, you are a rumor. |

- `operations` sits on the Ops tab (mobile) and the rail link (desktop); `phone` on the handset in your pocket
  (the dead one with the $600 ticket, at the end of the tab bar on phones and in the corner on a desk). The rail's
  Phone entry carries no focus key, so the spotlight frames the handset. `spotlight()` picks the first visible one.
- The tutorial runs before the phone exists, and the status bar is visible on every route the HUD shows, so
  `status-cash` and `status-heat` resolve.
- Players with `flags.tutorialDone` never see it again.
- The last button, "Let's get to work", ends on the Street racket of Operations (`#/ops/street`), where the lesson
  said to start. Skip leaves the player where they are.

New Hideout tips (`CONSIGLIERE_TIPS`, `when: 'nophone'`):
- "Two-Tone keeps burners behind the counter. Six hundred, cash. Until you have one, nobody calls you with work."
- "The street pays small, but it pays today. Sell, collect, sell again. The phone comes after the money."
- "Keep the heat down while you save. Bail costs more than a burner."

The `nocrew` and `nofront` tips are not shown before the phone.

---

## 9. Legacy migration (server, one time)

**Rule.** Any existing player who already has a crew member, a front, someone on the payroll, or rank ≥ 1 gets
`upgrades.burners = 1`. This happens **once**, so nobody who used to have the full game is locked out.

```js
// server/game/engine.js, normalizeState(s), after s.flags is filled in:
if (!s.flags.phoneChecked) {
  s.flags.phoneChecked = true;
  const legacy = s.crew.length > 0
    || Object.values(s.fronts).some((f) => f?.level > 0)
    || Object.values(s.payroll).some(Boolean)
    || rankForRespect(s.respect).index >= 1;
  if (legacy && (s.upgrades.burners || 0) < 1) { s.upgrades.burners = 1; s.flags.phoneGrandfathered = true; }
}
```

- **New players.** `createPlayerState` already runs `normalizeState` on an empty state, so the flag is set at
  creation and the check can never fire later for them. Also set `flags.phoneChecked: true` explicitly in the
  creation literal, as documentation.
- **Persistence.** It runs inside `mutate` (every action, and `GET /state` through `tick`), so the first request after
  deploy persists it.
- **The grant is free**: no log line and no Wire post. Empire value rises by `upgradeInvested('burners', 1)` = $600,
  which is negligible.
- **Players who already own burners** keep their level and are not flagged as grandfathered, so they get the normal
  boot texts.
- **Tests** (`test/engine.test.js`):
  1. A state with crew, a front, payroll or rank ≥ 1 (four cases) and burners 0 → burners 1, grandfathered, checked.
  2. A fresh `createPlayerState` → burners 0 and checked. After gaining crew or rank and normalizing again, burners
     is still 0.
  3. Legacy with burners 3 → still 3, not grandfathered.
  4. It is idempotent: normalizing twice changes nothing.
  5. `hasPhone` in `test/shared-formulas.test.js`.

`STATE_VERSION` stays 1. The flag is the version marker, so states written by older and newer code mix safely.

---

## 10. Server and shared changes (small)

- **`shared/formulas.js`**: `export const hasPhone = (state) => (state?.upgrades?.burners || 0) >= 1;`
- **`collectAll(state, now, rng, { cats } = {})`**: an optional filter. When `cats` is a non-empty array of category
  ids, only ready runs whose op is in those categories are collected, and "Nothing is ready to collect." is thrown when
  that subset is empty.
  - Route: `action('/ops/collect-all', engine.collectAll, (b) => ({ cats: Array.isArray(b.cats) ? b.cats.filter((c) => typeof c === 'string').slice(0, 6) : undefined }))`.
  - Callers: none today. While the Street and Jobs were separate, each collected only its own runs; now that
    Operations holds every racket, Operations and the Hideout send nothing (everything). The filter stays for old
    clients.
  - Tests: filtered and unfiltered collect, and an empty subset.
- No other server change. Buying a burner is the existing `/upgrades/buy`.

---

## 11. Accessibility and reduced motion

- **Landmarks.**
  - The home screen is a `<section aria-label="Home screen">`. Its pager is a group ("Home screen: swipe, or use
    the arrow keys, for the other page") of two labelled sections ("Apps, page 1 of 2", "Widgets, page 2 of 2"); the
    page dots are a group of buttons ("Page 2 of 2: Widgets", `aria-current` on the page on screen).
  - Every icon is a link named for what it opens ("Black Market", "Messages, 3 new", "Operations, 2 ready to
    collect: opens the page").
  - Widgets are links with an `aria-label` that says what they show ("On the clock: 2 of 3 slots, 1 ready to
    collect. Open Operations"; "Recruits: 3 looking for work").
  - The dock is a `<nav aria-label="Dock">` of real links.
  - The phone strip's clock and status glyphs are `aria-hidden`; on the home screen its way back is a link.
- **Headings.** Each app has exactly one `<h1>`: the app title. The view's own page-head text is removed from the
  markup in app frame mode, not just hidden.
- **Focus.**
  - Route changes keep today's behaviour (focus `#view`).
  - Opening an app focuses its `<h1>` (`tabindex="-1"`).
  - The back link is the first tab stop in the header.
  - On desktop, the device's scroller is reachable with the keyboard, because focusable children scroll into view.
  - `Esc` handling is in section 3.7.
- **Locked states.**
  - Locked tiles: "Contacts, locked until Hustler".
  - The locked handset: "Phone, locked: buy a burner for $600"; the rail entry: "Phone, locked: buy a burner".
  - The disabled buy button keeps `aria-disabled` and its price, and the goal bar is a `progressbar` with a label.
- **Badges** have `sr-only` text. New texts are announced politely: on the phone route by the banner, off it by the
  handset ("New text on your phone.").
- **Targets**: tiles 60px, dots 22px, back 44px, whole widgets, the whole handset (a 60px-wide slot on phones, reaching over the handset), and every chip
  ≥ 44px tall on coarse pointers, as now.
- **Contrast.** Labels on the wallpaper carry a dark text-shadow and sit over the darkest band. Widget text is on
  ≥ .58 glass over a near-black wallpaper, so everything stays ≥ 4.5:1.
- **Reduced motion** (`prefers-reduced-motion: reduce`):
  - no boot sequence, tile pop, unlock glow, banner slide, app open/close zoom or page slide; the home pages jump
    instead of sliding when a dot or an arrow key turns them;
  - the handset does not shake or jump when a text lands; its rim glows bright while the bubble is out, and the
    screen stops breathing;
  - live counters still change value but do not roll (as today).
- **Forced colours**: tiles, widgets and the dock get a 1px `CanvasText` border.

---

## 12. Implementation plan

This section records how the first version (the phone as the hub: three tabs, nine apps) was built, and the risks it
had to handle; most of them (container queries, morph keys, the hidden HUD, CSP, scroll resets) still apply to the
phone as it is. Section 13.2 lists the restructure on top of it. Where they disagree, 13.2 and sections 1–11 win.

### 12.1 Files

| File | Change |
|---|---|
| `shared/formulas.js` | `hasPhone(state)`. |
| `shared/content.js` | The `TUTORIAL` rewrite (section 8). `PHONE_TEXTS` (section 7.4). `nophone` tips. |
| `server/game/engine.js` | The legacy migration in `normalizeState`, `flags.phoneChecked` in `createPlayerState`, and the `collectAll({ cats })` filter. |
| `server/routes.js` | `collect-all` body → `{ cats }`. |
| `test/engine.test.js`, `test/shared-formulas.test.js`, `test/api.test.js` | Migration, `hasPhone`, and collect-all filter tests (section 9). |
| `scripts/build-icons.mjs` → `public/assets/icons.svg` / `icons.json` | Add `chat-bubble` and run `npm run build:icons`. |
| `public/index.html` | `<link rel="stylesheet" href="/css/phone.css">` after `screens.css`. |
| `public/css/phone.css` (new) | Everything in sections 3–7. |
| `public/css/app.css` | Tab bar becomes 3 columns (`.tabbar--3`). Remove `.subnav` styles (or leave them unused). |
| `public/css/screens.css` | Container-query conversion (Appendix A). |
| `public/js/shell.js` | `NAV` becomes Hideout / Phone / Street. Badge rules (section 2.5), the hero class, the padlock when locked, and the buzz. The `route-<name>` class on `.shell`. `--tb-h` measured like `--sb-h`. **Remove the sub-nav** (`renderSubnav`, the `#subnav` element, the `sub` arrays). A chip builder exported for the phone strip. Chip links updated. |
| `public/js/main.js` | `VIEWS = { hideout, street, phone, dossier }`. State-aware aliases (section 2.2), applied before `parseHash`. Scroll reset for the device scroller on desktop (section 12.2). Global `Esc` handler. |
| `public/js/views/phone.js` (new) | The phone view: the `APPS` table, `appUnlockRank`, the home screen (strip, the two pages of icons and widgets with their pager and dots, dock), the app frame (header, wallet, body, home indicator), locked previews, the No phone screen, the boot overlay, the notification banner, and the desktop stage and device. It delegates app bodies to the existing view modules (`render({ view, now, params, frame: 'phone' })`) and forwards their `enter`, `afterRender` and `actions`. |
| `public/js/views/messages.js` (new) | The thread list and the thread (section 7.1). |
| `public/js/views/ops.js` | `makeOps(scope)` exports `streetView` and `jobsView`. Scope filters the categories and runs, sets the collect-all `cats`, and drops the category tabs for Street. The burner banner on Street. `lastCat` defaults to the first unlocked non-street category. Links updated. |
| `public/js/views/market.js` | Payroll extracted to `payrollSection(v)` for Contacts. Drop the `min-width: 1101px` heat card layout (Appendix A). The page and the phone's Black Market app share `marketBody(v, now, { frame })`; `marketApp` is the app (13.4). |
| `public/js/views/crew.js`, `fronts.js`, `ledger.js`, `dossier.js`, `common.js`, `hideout.js` | `frame: 'phone'` (omit the page-head text in app mode), canonical links, the Settings panel extracted from `dossier.js`, Hideout changes before the burner (section 5). |
| `public/js/phonebook.js` | The burner's memory: the `rl.phone` record merged with `state.phone` (`POST /api/phone/sync`): `isBooted()`, `markBooted()`, `deliverTexts(view)`, `inbox()`, `unreadCount()`, `markRead(ids)`, `markAppSeen(id)`. |
| `public/js/live.js` | `paintHeat` sets `--hn`. `[data-clock]` ticks each minute. `onScreen` clips to the nearest `.device__screen` when inside one, and treats a hidden status bar (zero rect) as top 0. |
| `public/js/wallpaper.js` (new) | `wallpaperSVG()` (Appendix B.1), plus `installWallpaper()`, which sets `--ph-wall` once. |
| `public/js/views/phone-art.js` (new) | `burnerSVG()` (Appendix B.2). |
| `public/js/director.js` | No logic change. It still plays the tutorial first. Check that the `phone` and `street` focus targets exist on both layouts. |
| `docs/DESIGN.md` | Layout section: three sections, the phone hub, and a link to this file. Screens: Street and the phone apps. |

### 12.2 Risks and how to handle them

1. **Container queries.** This is the main risk. On desktop every app view renders inside a 390px screen, but its CSS
   responds to the **viewport** (1440px), so it would lay out as desktop.
   - Fix: the phone surface is a size container on both layouts (`.phone { container: screen / inline-size }` on
     mobile, `.device__screen` on desktop).
   - Every `@media (max-width: X)` rule with X ≥ 390 that styles a view living in the phone is converted to, or
     duplicated as, `@container screen (max-width: 759px)`. Inside the phone, every "narrow" rule applies.
   - `min-width` media rules that style phone views must be removed or neutralised. Today that is only
     `.view--market .heatcard`.
   - Rules shared with full-page views (Hideout, Street, Dossier) keep their `@media` **and** get a container copy.
   - Modals stay on `@media`.
   - The full table is Appendix A.
   - Verify by rendering each app at 1440×900 and 390×844 and diffing against the mobile layout.
2. **live.js counters in new containers.** live.js queries the whole document (`[data-live]`, `[data-cd]`,
   `[data-heat-gauge]`, `[data-goal]`, `[data-cost]`), so widgets, the wallet and the device need no registration. Two
   things are new:
   - `--hn` for the ring;
   - `[data-clock]`.

   `onScreen` (used only for the Hideout panel's "seen" mark) reads `#statusbar`. On the phone route on mobile that
   element is `display: none`, which returns a zero rect and is harmless, but clip to the device when inside one.
3. **morph keys.** Give stable `data-key`s:
   - `ph-strip`, `ph-chips`, `ph-home`, `ph-head-<app>`, `ph-body-<app>`;
   - `w-stash`, `w-heat`, `w-jobs`, `w-wire`;
   - `app-<id>` for tiles and dock items;
   - `bubble-<id>`;
   - `dev-screen`, `dev-stage`.

   Switching apps must replace the body (a new key), not morph Crew into Market. Keep the wallpaper out of the morph
   tree (a CSS variable, section 3.4). The burner art goes in a `data-pk` host, so morph skips its children as it does
   for portraits. The boot overlay is appended outside `#view`, so a 10-second refresh cannot wipe it mid-sequence.
4. **`--sb-h` when the HUD hides.** On the phone route on mobile, `watchStatusHeight` reports 0. Anything sticky that
   uses `--sb-h` (the sub-nav, being removed, and `scroll-margin-top` in screens.css) must tolerate 0. The phone's own
   sticky elements use `--ph-strip-h`. Add `--tb-h` measured the same way, because the home indicator and app padding
   depend on the real tab bar height.
5. **Removing the sub-nav.** Business and The Ledger sub-pages are gone (now apps). Delete `renderSubnav`, the
   `#subnav` element, its CSS and the `sub` arrays in `NAV`. `sectionOf()` maps `street` → Street, `phone` → Phone,
   `dossier` → none. DESIGN.md's sub-nav paragraph goes.
6. **Tutorial focus keys.**
   - `operations` is no longer on a tab: Street carries `street operations`, and the Jobs category strip keeps
     `operations`.
   - New keys `phone` and `street`. `spotlight()` filters `offsetParent !== null`. The tab bar is `position: fixed`,
     but its children have it as their offset parent, so they still count.
   - Run the new tutorial end to end at 390×844 and 1440×900.
7. **CSP.** `script-src 'self'`:
   - no inline scripts or `on*` handlers in phone markup (use `data-act`);
   - the boot overlay's Skip button is a delegated action;
   - inline `style="…"` attributes and CSSOM writes are allowed (`style-src 'unsafe-inline'`);
   - the wallpaper `data:` URL is allowed by `img-src 'self' data:`; `blob:` is **not**, so do not use object URLs.
8. **Scroll reset.** `main.js` calls `window.scrollTo(0, 0)` on page change. On desktop the app scrolls inside
   `.device__screen .phone`, so reset that element too when the app changes. Messages scrolls to the bottom instead.
9. **Deep links before the phone.** Aliases depend on `store.view`. Resolve after the first `/state`, and treat
   `!store.view` as "unknown, keep the phone route", because the phone view shows its loading state.
10. **Old bookmarks** like `#/ledger` → `#/phone/ledger` before the burner land on the No phone screen. That is
    intended.
11. **Performance on low-end phones.** `backdrop-filter` on 5 surfaces over a static background image is cheap. Do
    not animate the wallpaper. If profiling says otherwise, drop the blur to 12px on `(max-width: 380px)`.
12. **Event copy that names old places** ("open the Black Market", "check your crew") is still true: they are apps now.
    Grep `story.js` and `content.js` for "tab" or "Business" and reword if any remain.

### 12.3 Verification

- **Tests**: `npm test`, including the migration and collect-all tests.
- **Playwright**: a fresh player at 390×844, 360×640 and 1440×900:
  1. tutorial;
  2. Street ×3;
  3. the No phone screen while short, then affordable;
  4. buy, boot, skip;
  5. every app, then Esc and back;
  6. deep links (`#/crew/recruit` before and after the phone, `#/player/<id>`, `#/ops/drugs`, `#/business`);
  7. jail and offline chips on the phone route;
  8. sign out from Settings.
- **Every pass**: `scrollWidth === innerWidth`, zero console errors and zero failed requests.
- **A legacy fixture** (a state with crew and no burners) loads straight to an unlocked phone, plays the boot once,
  and shows exactly one unread text.

---

## 13. Decisions and deviations

### 13.1 The first version

1. **The HUD stays visible on the No phone screen** (mobile). The brief hides the HUD on the phone route. Before the
   burner there is no phone OS to carry the wallet line, and the only question on screen is cash against $600.
2. **The payroll became its own Contacts app** (Hustler), which the brief allowed. The Black Market keeps heat tools
   and equipment, and stays useful from Street Rat on.
3. **Fronts are locked until Runner** under the "lowest rank of its content" rule. **Jobs opens with the burner**: the
   phone's first errand ("Carry a Package for Two-Tone", Narcotics, rank 0, no crew, announced by Two-Tone's first
   text) gives the unlock something to do on day one, so the dock never leads with a padlock. The other rackets
   still open by rank inside the app. Before the burner, `#/ops` resolves to Street.
4. **The Wire is a 4×1 widget on the home grid**, not an icon: it shows the news and is the way into the app. The
   four grid apps (Fronts, Contacts, The Ledger, Settings) then fill one row exactly.
5. **The desktop device screen is a fixed 390px wide** (height fits the window), not a scaled-down page. App views
   therefore need container queries (Appendix A). This is the main implementation cost.
6. **Sheets opened in the phone stay in the handset on desktop** (the planner, crew sheets, the alerts an app
   raises). Outcomes and dialogue events stay page-level: they are the game talking, not the
   phone.
7. **Optional `cats` filter on collect-all**, so "Collect all" on Street and in Jobs only takes its own runs. The home
   widget still collects everything.
8. **The phone strip carries the HUD's chips** (offline, jail, laying low) while the HUD is hidden. Otherwise the
   offline strip and the jail state would vanish on the phone route.
9. **The wallpaper is a cached data-URL background**, not inline SVG, to keep around 1,000 nodes out of morph and
   repaint.
10. **Grandfathered players get one "legacy" text and the boot**, not the whole backlog of lessons and rank texts.
11. **Additions**:
    - a second, optional thread from Nico "Two-Tone" for Black Market news;
    - a Messages thread list;
    - a one-time unlock glow on newly opened apps.

### 13.2 The restructure: five sections, a smaller phone

The owner played the hub for a while, found the phone "a bit much", and asked for the earlier layout back: the
dramatic red pages and five sections, with a phone that keeps only recruits, messages, the news and the like. What
changed, and why:

1. **Five sections again: Hideout · Ops · Crew · Business · Ledger**, the same on the tab bar and the rail, with the
   sub-page bar for Business (Fronts · Black Market) and The Ledger (Rankings · The Wire). The Street is no longer a
   section of its own: it is the first racket on Operations again, and Pell Avenue closes its page. `#/street` →
   `#/ops/street`.
2. **The phone is not a tab.** It first sat in the status bar as a round button beside the Ledger chip; on desktop
   it also has a rail entry under the sections. A raised hero tab was too loud for something that now holds texts
   and recruits. The tab bar has no hero. (Since replaced by the handset in your pocket: 13.3.)
3. **Five apps: Messages, Recruits, The Wire, Contacts, Settings.** They are what a phone is for. Recruiting stays on
   the phone ("you call around on your burner"), so the Crew page's red **Find recruits** opened the Recruits app;
   the roster itself is a page. (Recruiting is a Crew tab again as well: 13.3.) The payroll stays in Contacts (envelopes are arranged by phone), and the Black Market
   shows a card that opens it. The Wire is both: a page under The Ledger and a phone app with its widget. Jobs, Crew,
   Black Market, Fronts and The Ledger left the phone and are pages again. (The Black Market came back as an app as
   well, and the home screen got shortcuts to the pages: 13.4.)
4. **The burner gates the business, not the pages.** Every page opens before the burner and says what it is waiting
   for: a savings banner, "Burner" on the phone rackets' tiles, "Get a burner first" on their jobs, "Burner first" on
   fronts and gear. The Black Market's Burner Phones card sells the burner itself, and the boot plays in the handset.
5. **New home widgets.** Stash and Heat are gone from the home screen (the status bar shows them on every page, and
   each app's wallet line while the phone is open); Recruits (4×2) and Messages (2×2) take their place. On the clock
   (2×2) no longer carries a Collect button: it opens the card at the top of Operations, where Collect lives.
6. **On the clock is the first thing on Operations**, under a compact hero and the slots strip, fully visible
   without scrolling at 390×844 and 360×740 while a job runs; a slim "Nothing on the clock — pick a job below" line
   holds its place when nothing does. A finished run's Collect is red. Running-job summaries elsewhere (the Hideout's
   panel, the phone's widget) lead to it.
7. **A way back.** The phone remembers the page it was opened over (`phoneReturn()`): the home screen's "◀ Hideout"
   in the status strip (13.4) and `Esc` return there, and the desktop hint names it.
8. **Old addresses and old texts keep working.** `aliasOf()` rewrites every retired phone hash to its page,
   `textHref()` turns a text's `app` and `cat` into a link, and `validateContent` in `server/game/events.js` checks
   both. `test/routes.test.js` pins the aliases, the nav, the phone's entry points and badge, the apps, the texts'
   links, the tutorial focus and the order of the Operations page.
9. **Blood Noir is back.** The neutral restyle that went with the hub is reversed (docs/DESIGN.md, "Palette"), keeping
   its legibility gains.

### 13.3 The phone in your pocket, and Recruit back on the Crew page

The owner: "The phone button is way too small. It looks like its not part of the game, but more like a settings
button as its just a tiny icon at the top right." And: "make it easier to find recruits. Like earlier, it was a tab
inside the crew. But still keep it on the phone as well."

1. **The handset in your pocket** (3.6) replaces the status-bar button: a lit burner sticking out of a pocket at the
   end of the tab bar on phones and in the bottom-right corner on a desk, with the unread count on its screen, a
   shake in time with the buzz sound and a bubble with the sender's face when a text lands, a dead handset with
   Two-Tone's $600 ticket before the burner, and "Put away" in its slot while the phone is out. The status bar's top
   row on phones is `brand stash clean pos music`.
2. **Crew: Roster | Recruit.** The Crew page has two tabs in the sub-page bar, like Business and The Ledger. The
   Recruit tab (`#/crew/recruit`) and the phone's Recruits app share one renderer (`recruitBody`); the tab counts the
   candidates. The big "Find recruits" card on the roster is gone. Before the burner the tab shows the existing
   burner banner. Links outside the phone lead to the tab, links inside it to the app (2.2).
3. `test/pocket.test.js` renders the handset (locked, unread, read, put away, the bubble) and both Crew tabs from
   real views; `test/routes.test.js` pins the recruit routes and aliases and the two doors.

### 13.4 Apps first, the Black Market back as an app, a smaller handset

The owner: "Only apps at the home screen, then swipe to see the widgets. I want the black market back as an app
again. Make it look like an actual phone UI. … Just hard to find some of the stuff like black market etc. Cause its
hidden in a tab inside another tab." And, of the handset: "make it a bit smaller, its not the most important thing in
the game."

1. **Two home pages** (3.2): page 1 is app icons only (shortcuts to Hideout, Operations, Fronts and The Ledger, then
   The Wire and Contacts), page 2 the four widgets. They slide on CSS scroll-snap (a swipe, a trackpad, a mouse drag,
   the dots, the arrow keys) over a dock that does not move. The page is remembered while the phone is out.
2. **The Black Market is an app again** (`#/phone/market`, dock 3) and stays the Business section's second tab
   (`#/market`). One renderer, `marketBody(v, now, { frame })`, draws both, so the app keeps the page's big cards
   (the heat card with Lay low and Grease, the gear with red Buy buttons). `#/phone/market` no longer aliases to
   `#/market`; texts that say "Open the Black Market" open the app.
3. **A real phone's look** (3.5, 3.7): a coloured tile per app, labels under every icon including the dock, page dots
   that are buttons, the status strip on every screen (frosted over an app), a home indicator on mobile too, and the
   shortcuts in the tab bar's red so they read as doors out of the phone. Crew has no shortcut (the fedora would show
   twice; Recruits is its door).
4. **A smaller handset** (3.6): on phones a 60px slot (was 76px) with a 44 × 82px handset reaching 30px over the tab
   bar (was 58 × 108px and 48px), 56px and 42 × 78px under 380px wide; on a desk 72 × 134px (was 84 × 158px) in a
   120px patch pocket. The five tabs get their room back and the content's bottom allowance shrinks with it.
5. **After review** (the critics' round): the "‹ Hideout" pill over the icons, which no phone has and which sat
   right above a Hideout icon, became the status strip's "◀ Hideout", where a phone shows the app you came from. The
   home now fits its screen (the widgets page scrolls inside itself on a short phone). The Black Market app's Lay
   low says "no new jobs", and with nothing to cool its heat card folds to one row. Recruits got a bone tile and the
   Black Market a red rim, so the dock's four stand apart. Closing an app lands it as its icon. The desk's handset
   shows 92px instead of 104px. Fixes: the pager is wired once per node (a poll no longer yanks a swipe or ends a
   drag), the focus after closing The Wire from its widget lands on the widget, the boot's skip key does nothing
   else, and the Messages widget's pill fits ("12").
5. `test/phone-home.test.js` renders both home pages, the dock, the dots and the Black Market app frame;
   `test/market-app.test.js` renders the app's heat card, gear and payroll link from real views;
   `test/pocket.test.js` pins the handset's sizes; `test/routes.test.js` pins `#/phone/market` and the two doors.

---

## Appendix A: Container-query conversion

Written for the first version, when every page rendered inside the handset. Today only the Recruits app (the Crew
page's candidate cards and banners), Contacts (the payroll rows) and The Wire render page components in the phone;
the container copies in `phone.css` cover them, and the rest of this table is history.

`screens.css` and `app.css` blocks whose selectors appear inside the phone. Shell, Hideout, title-screen, dialogue
and modal rules stay `@media`.

| Line (today) | Query | Selectors | Action |
|---|---|---|---|
| app.css 242 | `max-width: 759px` | `.btn--sm { --h: 44px }` | Add a container copy |
| app.css 495 | `max-width: 420px` | `.banner` wrap | Add a container copy |
| screens 161 | `max-width: 1100px` | `.grid-2` single column | Add a container copy |
| screens 162 | `max-width: 759px` | `.view, .grid-2, .col` gap | Add a container copy |
| screens 435 | `max-width: 759px` | `.run__eta` | Add a container copy |
| screens 467 | `max-width: 759px` | `.wire` rows | Add a container copy (the Hideout keeps `@media`) |
| screens 498 / 504 | `1023px` / `759px` | `.cats` scroller (Jobs only now) | **Removed**: the five tabs are a grid of stacked tiles (container copy in `phone.css`), no scroller |
| screens 546 | `max-width: 759px` | `.job` cards, `.page-head .slots` | Add a container copy (Street keeps `@media`) |
| screens 615 / 632 | `860px` / `400px` | Planner modal | Keep `@media` (modals are page-level) |
| screens 707 / 714 | `759px` / `420px` | `.member`, `.meter`, `.capacity`, `.member__actions` | **Convert** |
| screens 760 | `max-width: 759px` | `.front`, `.wash` | **Convert** |
| screens 788 | `min-width: 1101px` | `.view--market .heatcard` grid | **Remove** (the market is phone-only) |
| screens 830 | `max-width: 759px` | `.jailcard`, `.tool` | **Convert** |
| screens 871 | `max-width: 759px` | `.ledger-head`, `.lrow` | **Convert** |
| screens 963 / 976 | `max-width: 759px` | `.sound`, `.settings__actions` | Add a container copy (the Dossier keeps `@media`) |
| screens 979 / 984 | `1199px` / `860px` | `.file__inner` (player dossier) | Add a container copy (for `#/phone/ledger/<id>`) |

---

## Appendix B: Reference art

### B.1 `public/js/wallpaper.js`: rain on the glass

```js
// Rain on a window over Port Carmine at night: the city is out of focus behind the glass (soft silhouettes, window
// lights and street-light bokeh), the drops on the glass are sharp. Bone light, neutral charcoal, red only as the
// neon accents. Deterministic for a seed. Returns SVG markup sized by CSS (slice around the centre).
import { seeded } from './util.js';

const f = (n) => Number(n.toFixed(1));

function skyline(rnd, { w, base, minH, maxH, minW, maxW, fill, winA, winChance, redChance }) {
  let x = -30;
  let d = '';
  let wins = '';
  while (x < w + 30) {
    const bw = minW + rnd() * (maxW - minW);
    const bh = minH + rnd() ** 1.5 * (maxH - minH);
    const top = base - bh;
    const k = rnd();
    if (k < 0.18) {
      const s = Math.min(bw * 0.2, 9);
      d += `M${f(x)},${base}V${f(top + s * 2)}H${f(x + s)}V${f(top + s)}H${f(x + s * 2)}V${f(top)}H${f(x + bw - s * 2)}V${f(top + s)}H${f(x + bw - s)}V${f(top + s * 2)}H${f(x + bw)}V${base}Z`;
    } else if (k < 0.27) {
      const cx = x + bw / 2;
      d += `M${f(x)},${base}V${f(top + 12)}L${f(cx)},${f(top - 22)}L${f(x + bw)},${f(top + 12)}V${base}Z`;
    } else {
      d += `M${f(x)},${base}V${f(top)}H${f(x + bw)}V${base}Z`;
      if (rnd() < 0.3) { const ax = x + bw * (0.3 + rnd() * 0.4); d += `M${f(ax - 0.6)},${f(top)}V${f(top - 18)}H${f(ax + 0.6)}V${f(top)}Z`; }
    }
    const cols = Math.max(1, Math.floor((bw - 4) / 5.2));
    const rows = Math.max(1, Math.floor((bh - 10) / 7));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rnd() > winChance) continue;
        const red = rnd() < redChance;
        const a = (winA * (0.35 + rnd() * 0.65)).toFixed(2);
        wins += `<rect x="${f(x + 3 + c * 5.2)}" y="${f(top + 7 + r * 7)}" width="2.6" height="3.4" fill="${red ? '#ff3b4a' : '#f4eee6'}" fill-opacity="${a}"/>`;
      }
    }
    x += bw + (rnd() < 0.2 ? rnd() * 6 : 0);
  }
  return `<path d="${d}" fill="${fill}"/>${wins}`;
}

/** One drop on the glass: a lens that shows a little of the lit city (bright bottom), a dark rim, a sharp specular. */
function drop(x, y, r, rnd) {
  const ry = r * (1.05 + rnd() * 0.25);
  const rot = f((rnd() - 0.5) * 30);
  let s = `<g transform="translate(${f(x)} ${f(y)}) rotate(${rot})">`;
  if (r > 1.6) s += `<ellipse cx="0" cy="${f(ry * 0.35)}" rx="${f(r * 1.05)}" ry="${f(ry * 0.9)}" fill="#000" fill-opacity=".38"/>`;
  s += `<ellipse rx="${f(r)}" ry="${f(ry)}" fill="url(#wp-drop)"/>`;
  s += `<ellipse rx="${f(r)}" ry="${f(ry)}" fill="none" stroke="url(#wp-rim)" stroke-width="${f(Math.max(0.35, r * 0.16))}"/>`;
  if (r > 1) s += `<ellipse cx="${f(-r * 0.36)}" cy="${f(-ry * 0.42)}" rx="${f(r * 0.26)}" ry="${f(ry * 0.18)}" fill="#fff" fill-opacity="${(0.35 + rnd() * 0.3).toFixed(2)}" transform="rotate(-30 ${f(-r * 0.36)} ${f(-ry * 0.42)})"/>`;
  return `${s}</g>`;
}

export function wallpaperSVG({ w = 390, h = 844, seed = 1931, id = 'wp' } = {}) {
  const rnd = seeded(seed);
  const hz = Math.round(h * 0.66); // the street line, behind the dock
  const far = skyline(rnd, { w, base: hz, minH: 120, maxH: 300, minW: 18, maxW: 44, fill: '#131313', winA: 0.42, winChance: 0.14, redChance: 0.04 });
  const mid = skyline(rnd, { w, base: hz + 26, minH: 70, maxH: 210, minW: 26, maxW: 62, fill: '#0d0d0d', winA: 0.8, winChance: 0.11, redChance: 0.06 });
  const near = skyline(rnd, { w, base: hz + 70, minH: 30, maxH: 120, minW: 40, maxW: 90, fill: '#080808', winA: 0.85, winChance: 0.05, redChance: 0.1 });

  let bokeh = ''; // street-light and headlight bokeh, out of focus behind the glass
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w;
    const y = hz - 40 + rnd() * (h - hz + 10);
    const r = 5 + rnd() ** 1.8 * 24;
    const red = rnd() < 0.2;
    const c = red ? '#ff3b4a' : '#efe4d2';
    const a = red ? 0.08 + rnd() * 0.09 : 0.035 + rnd() * 0.07;
    bokeh += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${c}" fill-opacity="${a.toFixed(3)}" stroke="${c}" stroke-opacity="${(a * 1.6).toFixed(3)}" stroke-width="${f(r * 0.12)}"/>`;
  }
  let lamps = ''; // a column of warm street lamps along the avenue, receding
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    lamps += `<circle cx="${f(34 + t * 120)}" cy="${f(hz + 58 - t * 46)}" r="${f(13 - t * 9)}" fill="#f3e6cf" fill-opacity="${(0.16 - t * 0.08).toFixed(3)}"/>`;
  }
  let drops = ''; // rain: drops (power-law sizes), a few runs with beads along them
  for (let i = 0; i < 230; i++) drops += drop(rnd() * w, rnd() * h, 0.5 + rnd() ** 3.2 * 4.6, rnd);
  for (let i = 0; i < 9; i++) drops += drop(rnd() * w, rnd() * h, 4.5 + rnd() * 2.6, rnd);
  let runs = '';
  for (let i = 0; i < 9; i++) {
    const x0 = 14 + rnd() * (w - 28);
    const y0 = rnd() * h * 0.55;
    const len = 90 + rnd() * 260;
    let d = `M${f(x0)},${f(y0)}`;
    let x = x0;
    for (let k = 1; k <= 9; k++) { x += (rnd() - 0.5) * 5; d += `L${f(x)},${f(y0 + (len * k) / 9)}`; }
    const wdt = 1.1 + rnd() * 1.4;
    runs += `<path d="${d}" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="${f(wdt + 0.8)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    runs += `<path d="${d}" fill="none" stroke="#efe4d2" stroke-opacity=".09" stroke-width="${f(wdt)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    runs += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width=".45" transform="translate(-${f(wdt * 0.3)} 0)" stroke-linecap="round"/>`;
    runs += drop(x, y0 + len + 2, 2.4 + rnd() * 1.6, rnd);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="wallpaper" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#050505"/><stop offset=".42" stop-color="#0b0a0a"/>
      <stop offset=".66" stop-color="#1b1715"/><stop offset=".78" stop-color="#0d0b0b"/><stop offset="1" stop-color="#060606"/>
    </linearGradient>
    <radialGradient id="${id}-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#efe4d2" stop-opacity=".12"/><stop offset="1" stop-color="#efe4d2" stop-opacity="0"/></radialGradient>
    <radialGradient id="${id}-red" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#d4142a" stop-opacity=".22"/><stop offset="1" stop-color="#d4142a" stop-opacity="0"/></radialGradient>
    <radialGradient id="wp-drop" cx=".5" cy=".72" r=".6"><stop offset="0" stop-color="#efe4d2" stop-opacity=".2"/><stop offset=".55" stop-color="#efe4d2" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient>
    <linearGradient id="wp-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".6" stop-color="#efe4d2" stop-opacity=".08"/><stop offset="1" stop-color="#efe4d2" stop-opacity=".32"/></linearGradient>
    <radialGradient id="${id}-vig" cx=".5" cy=".46" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient>
    <linearGradient id="${id}-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".16" stop-color="#000" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>
    <filter id="${id}-b3" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.2"/></filter>
    <filter id="${id}-b2" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.3"/></filter>
    <filter id="${id}-b6" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>
    <filter id="${id}-b14" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#${id}-sky)"/>
  <ellipse cx="${f(w * 0.45)}" cy="${hz - 10}" rx="${f(w * 0.85)}" ry="150" fill="url(#${id}-glow)"/>
  <ellipse cx="${f(w * 0.9)}" cy="${hz + 10}" rx="110" ry="150" fill="url(#${id}-red)"/>
  <g filter="url(#${id}-b3)" opacity=".9">${far}</g>
  <g filter="url(#${id}-b2)">${mid}</g>
  <g filter="url(#${id}-b2)">${near}</g>
  <g filter="url(#${id}-b14)"><rect x="${f(w * 0.9)}" y="${hz - 40}" width="9" height="112" rx="4" fill="#ff3b4a" opacity=".55"/></g>
  <g filter="url(#${id}-b3)"><rect x="${f(w * 0.9 + 2)}" y="${hz - 34}" width="5" height="100" rx="2.5" fill="#ff5a66" opacity=".7"/></g>
  <g filter="url(#${id}-b6)">${lamps}${bokeh}</g>
  <rect width="${w}" height="${h}" fill="#000" fill-opacity=".18"/>
  <g>${runs}${drops}</g>
  <rect width="${w}" height="${h}" fill="url(#${id}-shade)"/>
  <rect width="${w}" height="${h}" fill="url(#${id}-vig)"/>
</svg>`;
}
```

A `data:` image needs the `xmlns` attribute, which is included above. Generate once and cache:
`installWallpaper()` sets `--ph-wall` and returns early on later calls.

### B.2 `public/js/views/phone-art.js`: the dead burner on Two-Tone's counter

```js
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

export function burnerSVG({ id = 'bn' } = {}) {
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
    <text x="15" y="28.5" font-family="Special Elite, Courier New, monospace" font-size="11.5" fill="#1d1712">$600</text>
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
```

The `$600` on the ticket must read the live price. Pass `upgradeCost('burners', 0)` in instead of the literal if the
price ever changes.
