// RED LEDGER — static game data shared by the server (authoritative) and the browser (display/preview).
// Pure data only. Every number here is a balance knob; formulas that use them live in ./formulas.js.
// Money is in dollars (JS numbers, may grow very large). Times are in SECONDS unless the name says otherwise.

export const GAME = {
  name: 'RED LEDGER',
  tagline: 'Every empire starts with one dirty dollar.',
  city: 'Port Carmine',
  startCash: 300,
  offlineCapHours: 12, // passive income/wages only accrue this long after the player's last action
  recruitPoolSize: 4,
  recruitRefreshMinutes: 10,
  recruitRerollBase: 150, // × rankScale^0.8
  maxLog: 60,
  eventChanceOnCollect: 0.2, // chance to trigger a dialogue event when collecting an operation
  eventCooldownMinutes: 5,
  rankPayoutBonus: 0.1, // operation payouts × (1 + this)^rankIndex: +10% per rank, compounding (Legend ranks keep stacking)
  eventRespectMult: 0.25, // dialogue respect = base × max(1, rankScale × this) (see formulas.eventRespectScale)
  patternGraceRuns: 2, // repeats of the same operation before the cops notice a pattern
  patternStep: 0.12, // +12% risk per repeat beyond the grace runs
  patternDecayMinutes: 3, // one repeat "forgotten" every N minutes
  baseHeatDecayPerMin: 1.2,
  layLowMinutes: 10,
  layLowDecayMult: 3, // heat decay multiplier while laying low with no job still running
  riskFloor: 0.02, // absolute minimum bust chance
  riskFloorOfBase: 0.2, // bust chance never drops below 20% of the operation's base risk
  riskCap: 0.9,
  baseBotch: 0.06, // chance a job goes sideways (partial payout) when not busted
  botchFloor: 0.015,
  raidHeat: 90, // at or above this heat, starting an operation can trigger a federal raid
  raidChance: 0.2,
  raidSeize: 0.35,
  raidCleanSeize: 0.05, // share of CLEAN money a raid freezes (× (1 − protect)); fronts are most of a big empire
  raidJailSeconds: 300,
  baseSeize: 0.15, // share of the dirty stash seized on a bust, plus heatSeize × heat/100
  heatSeize: 0.15,
  crewArrestChance: 0.35,
  bustHeat: 10, // extra heat after being busted
  jailBaseSeconds: 20,
  jailPerOpSecond: 0.6,
  jailMaxSeconds: 1800,
  hireCrewScale: 0.06, // each crew member you already have makes the next hire 6% pricier
  wageMissedLoyaltyPerHour: 6,
  startLoyaltyMin: 55,
  startLoyaltyMax: 80,
  bonusLoyalty: 15, // loyalty gained from a cash bonus
  bonusWageHours: 8, // a bonus costs this many hours of the member's wage
  bribeHeatDrop: 30,
  // Payout buffs (from dialogue events): all buffs on one job add up to at most maxBuffBonus (+100%); a buff
  // lasts buffHours; buffs without a category skip jobs paying under buffMinPayShare of your best unlocked job.
  maxBuffBonus: 1,
  buffHours: 24,
  buffMinPayShare: 0.05,
  // The Ledger: empire value × (1 + crewScoreBonus × crew members on the books).
  crewScoreBonus: 0.02
};

// Heat bands. A player's heat is 0..100.
export const HEAT_LEVELS = [
  { id: 'cold', min: 0, label: 'Cold', desc: 'Nobody downtown knows your name.' },
  { id: 'warm', min: 25, label: 'Warm', desc: 'Beat cops are asking questions on your corners.' },
  { id: 'hot', min: 50, label: 'Hot', desc: 'A detective has opened a file with your name on it.' },
  { id: 'blazing', min: 75, label: 'Blazing', desc: 'Your photo is pinned to a corkboard at the precinct.' },
  { id: 'federal', min: 90, label: 'Federal', desc: 'The Feds are building a RICO case. Lay low, now.' }
];

// Ranks by respect. After the last entry the ladder continues forever as "Legend I, II, III…" (see formulas.rankForRespect).
export const RANKS = [
  { title: 'Street Rat', respect: 0, icon: 'rat' },
  { title: 'Runner', respect: 60, icon: 'robber-hand' },
  { title: 'Hustler', respect: 250, icon: 'coinflip' },
  { title: 'Associate', respect: 800, icon: 'shaking-hands' },
  { title: 'Soldier', respect: 2200, icon: 'revolver' },
  { title: 'Enforcer', respect: 5500, icon: 'brass-knuckles' },
  { title: 'Capo', respect: 13000, icon: 'fedora' },
  { title: 'Underboss', respect: 30000, icon: 'cigar' },
  { title: 'Boss', respect: 70000, icon: 'chess-king' },
  { title: 'Don', respect: 160000, icon: 'gun-rose' },
  { title: 'Godfather', respect: 360000, icon: 'laurel-crown' },
  { title: 'Kingpin', respect: 800000, icon: 'throne-king' }
];
export const LEGEND = { title: 'Legend', icon: 'crowned-skull', growth: 1.5 }; // each Legend tier needs 1.5× the previous

// The Nightlife racket (id 'vice') opens on Roxie's word (server/game/story.js roxie_offer): she only talks business with a boss who has
// this much respect (250 = Hustler). Below it the racket stays locked and Pell Avenue shows the way there. Change it here.
export const VICE_RESPECT = 250;

// Operation categories, in menu order.
export const CATEGORIES = [
  { id: 'street', name: 'Street', icon: 'street-light', desc: 'Small, fast, sloppy money. Everyone starts here.' },
  { id: 'drugs', name: 'Narcotics', icon: 'powder', desc: 'The product moves itself. Getting caught with it does not.' },
  { id: 'arms', name: 'Arms', icon: 'revolver', desc: 'Iron for every crew in the city, and some outside it.' },
  { id: 'rackets', name: 'Rackets', icon: 'brass-knuckles', desc: 'Protection, cards, loans. Steady money and fewer sirens.' },
  { id: 'heists', name: 'Heists', icon: 'robber-mask', desc: 'Big scores, big heat. Bring a professional crew.' },
  // id 'vice' stays (saves, story flags, buffs, routes), shown to players as Nightlife: no player-facing text says "vice".
  { id: 'vice', name: 'Nightlife', icon: 'high-heel', desc: 'Red lights, burlesque and blackmail. Cash only, no receipts.' }
];

// Crew roles. Hire/wage are level-1 baselines; formulas.js scales them by level, skill and crew size.
// effects are per member and scale with that member's quality q (≈0.6–1.0 at level 1, growing with level):
//   risk / time / botch / arrest: multiplicative  (factor = 1 + value × q, never below 0.5 per member)
//   payout / respect:              additive        (+value × q)
// Keys inside risk/payout/time/botch are a category id or 'all'.
// passive (only while the member is idle, i.e. not on a job and not jailed), per hour at level 1:
//   dirty: dirty cash earned on the street, launder: dirty → clean capacity, heatDecay: heat points per MINUTE
export const ROLES = {
  lookout: {
    name: 'Lookout', icon: 'binoculars', rank: 0, hire: 250, wage: 8,
    desc: 'Eyes on every corner. Lowers the bust risk of any job.',
    effects: { risk: { all: -0.16 } },
    passive: { heatDecay: 0.08 }
  },
  dealer: {
    name: 'Dealer', icon: 'powder-bag', rank: 0, hire: 400, wage: 12,
    desc: 'Moves product hand to hand. Earns dirty cash while idle; needed for narcotics.',
    effects: { payout: { drugs: 0.12, street: 0.05 } },
    passive: { dirty: 70 }
  },
  muscle: {
    name: 'Muscle', plural: 'Muscle', icon: 'fist', rank: 1, hire: 650, wage: 14,
    desc: 'Breaks fingers, not promises. Needed for rackets, nightlife and heists; keeps jobs from going sideways.',
    effects: { payout: { rackets: 0.12, heists: 0.08, vice: 0.08, street: 0.05 }, botch: { all: -0.3 } }
  },
  driver: {
    name: 'Wheelman', plural: 'Wheelmen', icon: 'steering-wheel', rank: 2, hire: 1000, wage: 18,
    desc: 'Fast car, faster exit. Shortens jobs and gets the crew out before the cuffs come out.',
    effects: { time: { all: -0.12 }, risk: { all: -0.06 }, arrest: { all: -0.25 } }
  },
  gunrunner: {
    name: 'Gunrunner', icon: 'ammo-box', rank: 2, hire: 1400, wage: 22,
    desc: 'Knows every crate on the waterfront. Needed for arms deals; sells iron on the side while idle.',
    effects: { payout: { arms: 0.16 } },
    passive: { dirty: 150 }
  },
  cook: {
    name: 'Cook', icon: 'round-bottom-flask', rank: 3, hire: 3000, wage: 40,
    desc: 'Chemistry degree, no future. Needed to manufacture product; boosts narcotics payouts.',
    effects: { payout: { drugs: 0.2 } }
  },
  accountant: {
    name: 'Bookkeeper', icon: 'black-book', rank: 3, hire: 4500, wage: 50,
    desc: 'Cooks the books. Launders dirty cash while idle and hides money from seizures.',
    effects: { payout: { rackets: 0.06, vice: 0.06 } },
    passive: { launder: 2500, seize: -0.08 }
  },
  lawyer: {
    name: 'Lawyer', icon: 'scales', rank: 4, hire: 9000, wage: 90, onRetainer: true,
    desc: 'On retainer, never on the street. Cuts jail time, seizures and arrests; cools your heat.',
    effects: {},
    passive: { heatDecay: 0.5, jail: -0.18, seize: -0.08, arrest: -0.15 }
  },
  hacker: {
    name: 'Hacker', icon: 'laptop', rank: 5, hire: 15000, wage: 130,
    desc: 'Cameras go dark, alarms go quiet. Needed for vault jobs; lowers heist risk.',
    effects: { risk: { heists: -0.15, all: -0.04 }, payout: { heists: 0.1 } }
  },
  triggerman: {
    name: 'Triggerman', plural: 'Triggermen', icon: 'crosshair', rank: 6, hire: 30000, wage: 250,
    desc: 'A professional. Big payouts on heavy jobs, and the whole city hears about it.',
    effects: { payout: { heists: 0.15, rackets: 0.15, arms: 0.08 }, botch: { all: -0.4 }, respect: { all: 0.25 } }
  },
  // Story-only (story: true): nobody is recruited into this role. One person joins it through her own dialogue arc
  // (server/game/story.js STORY_CREW). A story member never works jobs, is never trained, keeps her own rooms (no
  // bed in your hideout), and only her own dialogues ever single her out. `status` is her chip on the crew card,
  // `offJobs` finishes the job planner's refusal ("<first name> …"). hire is unused (never recruited).
  courtesan: {
    name: 'Courtesan', plural: 'Courtesans', icon: 'pearl-necklace', rank: 6, hire: 30000, wage: 2000, story: true,
    status: 'Her own hours', offJobs: 'works for herself, never on your jobs',
    desc: 'Works for herself under your protection: her clients, her rates, her rooms. Her book pays you a cut every hour.',
    effects: {},
    passive: { dirty: 9000 }
  }
};
export const ROLE_ORDER = ['lookout', 'dealer', 'muscle', 'driver', 'gunrunner', 'cook', 'accountant', 'lawyer', 'hacker', 'triggerman', 'courtesan'];
/** Roles the recruit pool can offer (story-only roles never come up for hire). */
export const HIRE_ROLES = ROLE_ORDER.filter((r) => !ROLES[r].story);

// Operations. time in seconds, pay = [min, max] before bonuses, risk = base bust chance (0..1),
// heat = heat added on start, crew = required roles {role: count}, support = optional extra crew slots (any role
// except lawyers), cost = cash paid up front (product, gear, bribes), violent = the job draws blood (the
// operation report spatters its stamp on a clean job; every job whose Wire kind is 'blood' is violent).
export const OPS = [
  // STREET
  { id: 'pickpocket', cat: 'street', name: 'Lift Some Wallets', icon: 'robber-hand', rank: 0, cost: 0, time: 8, pay: [15, 45], respect: 2, heat: 1, risk: 0.03, crew: {}, support: 1,
    desc: 'Crowded tram, loose pockets. Easy money if your hands are quick.' },
  { id: 'dime_bags', cat: 'street', name: 'Sell Dime Bags', icon: 'hemp', rank: 0, cost: 40, time: 20, pay: [110, 170], respect: 4, heat: 2, risk: 0.05, crew: {}, support: 1,
    desc: 'A backpack of weed and a park bench by the river.' },
  { id: 'boost_car', cat: 'street', name: 'Boost a Car', icon: 'car-key', rank: 1, cost: 0, time: 45, pay: [350, 600], respect: 8, heat: 5, risk: 0.08, crew: {}, support: 2,
    desc: 'Uptown sedans, chop shop on 9th. Twenty minutes and it never existed.' },
  { id: 'liquor_store', cat: 'street', name: 'Stick Up a Liquor Store', icon: 'revolver', rank: 2, cost: 0, time: 60, pay: [700, 1100], respect: 12, heat: 9, risk: 0.1, crew: { muscle: 1 }, support: 2,
    desc: 'Masks on, register open, nobody plays hero.' },
  { id: 'kneecap', cat: 'street', name: `Break a Deadbeat's Legs`, icon: 'broken-bone', rank: 2, cost: 0, time: 75, pay: [950, 1250], respect: 15, heat: 10, risk: 0.09, crew: { muscle: 1 }, support: 2, violent: true,
    desc: 'A Saltmarket bookie pays a third of whatever you collect. The deadbeat stopped answering his door, so your Muscle brings a bat.' },

  // NARCOTICS
  // The phone's first errand: open from the day the burner boots, so the Jobs app never opens empty.
  { id: 'package', cat: 'drugs', name: 'Carry a Package for Two-Tone', icon: 'cardboard-box-closed', rank: 0, cost: 0, time: 40, pay: [230, 330], respect: 5, heat: 3, risk: 0.05, crew: {}, support: 1,
    desc: 'Two-Tone texts an address. A shoebox taped shut, two buses across town, and you never once look inside.' },
  { id: 'corner', cat: 'drugs', name: 'Work a Corner', icon: 'hemp', rank: 1, cost: 300, time: 60, pay: [650, 900], respect: 10, heat: 5, risk: 0.06, crew: { dealer: 1 }, support: 2,
    desc: 'Claim a corner on the Southside and keep the line moving.' },
  { id: 'club_pills', cat: 'drugs', name: 'Push Pills at the Club', icon: 'medicine-pills', rank: 2, cost: 1200, time: 120, pay: [2600, 3600], respect: 20, heat: 7, risk: 0.08, crew: { dealer: 1 }, support: 2,
    desc: 'Velvet ropes, loud music, and a bathroom stall that does more business than the bar.' },
  { id: 'cook_batch', cat: 'drugs', name: 'Cook a Batch', icon: 'bubbling-flask', rank: 3, cost: 5000, time: 300, pay: [13000, 17000], respect: 45, heat: 10, risk: 0.09, crew: { cook: 1 }, support: 2,
    desc: 'A farmhouse lab, blacked-out windows, and a chemist who does not ask questions.' },
  { id: 'move_kilo', cat: 'drugs', name: 'Move a Kilo', icon: 'powder-bag', rank: 4, cost: 20000, time: 600, pay: [48000, 60000], respect: 90, heat: 14, risk: 0.1, crew: { dealer: 2, driver: 1 }, support: 2,
    desc: 'Break it down, step on it, and spread it across three neighborhoods by morning.' },
  { id: 'corner_war', cat: 'drugs', name: 'Take Back the Corners', icon: 'gunshot', rank: 5, cost: 20000, time: 840, pay: [60000, 74000], respect: 140, heat: 20, risk: 0.12, crew: { muscle: 2, dealer: 1 }, support: 2, violent: true,
    desc: 'A rival crew shot one of your dealers on Ferris Street and set up shop on his corner. Tonight the corner changes hands again, loudly.' },
  { id: 'coast_run', cat: 'drugs', name: 'Run the Coast', icon: 'speed-boat', rank: 6, cost: 120000, time: 1800, pay: [280000, 350000], respect: 260, heat: 20, risk: 0.12, crew: { driver: 1, muscle: 2, dealer: 1 }, support: 3,
    desc: 'Go-fast boats, no lights, a beach drop at 3 a.m. The Coast Guard is the only thing faster.' },
  { id: 'cartel_shipment', cat: 'drugs', name: 'Cartel Shipment', icon: 'cargo-ship', rank: 8, cost: 1200000, time: 7200, pay: [2800000, 3400000], respect: 900, heat: 28, risk: 0.13, crew: { driver: 2, muscle: 3, dealer: 2 }, support: 3,
    desc: 'A container ship, a crooked customs officer, and a partner who does not accept apologies.' },

  // ARMS
  { id: 'fence_pistols', cat: 'arms', name: 'Fence Stolen Pistols', icon: 'pistol-gun', rank: 1, cost: 500, time: 90, pay: [1000, 1350], respect: 12, heat: 6, risk: 0.07, crew: {}, support: 2,
    desc: 'A trunk full of serial-filed pistols and buyers who do not haggle.' },
  { id: 'arm_crew', cat: 'arms', name: 'Arm a Street Crew', icon: 'uzi', rank: 3, cost: 4000, time: 240, pay: [8500, 11000], respect: 35, heat: 9, risk: 0.08, crew: { gunrunner: 1 }, support: 2,
    desc: 'The kids on Delancey want to feel dangerous. Sell them the feeling.' },
  { id: 'biker_deal', cat: 'arms', name: 'Deal with the Bikers', icon: 'ak47', rank: 4, cost: 15000, time: 480, pay: [33000, 42000], respect: 70, heat: 12, risk: 0.09, crew: { gunrunner: 1, muscle: 1 }, support: 2,
    desc: 'Rifles for cash at a roadhouse off Route 9. Keep one hand near your own.' },
  { id: 'army_depot', cat: 'arms', name: 'Hit an Army Depot', icon: 'wooden-crate', rank: 6, cost: 60000, time: 1500, pay: [150000, 190000], respect: 220, heat: 22, risk: 0.13, crew: { gunrunner: 1, muscle: 2, driver: 1 }, support: 3,
    desc: 'A bribed quartermaster, a missing inventory sheet, and a truck that was never there.' },
  { id: 'revolution', cat: 'arms', name: 'Arm a Revolution', icon: 'cargo-crane', rank: 9, cost: 3000000, time: 10800, pay: [7000000, 8600000], respect: 1800, heat: 30, risk: 0.14, crew: { gunrunner: 2, driver: 2, triggerman: 1, muscle: 2 }, support: 3,
    desc: 'Forty containers to a country with a new flag every year. Payment in gold.' },

  // RACKETS
  { id: 'protection', cat: 'rackets', name: 'Shake Down a Shop', icon: 'brass-knuckles', rank: 2, cost: 0, time: 120, pay: [1400, 1900], respect: 18, heat: 6, risk: 0.06, crew: { muscle: 1 }, support: 2,
    desc: 'Nice windows. Be a shame if something happened to them. Every week.' },
  { id: 'card_game', cat: 'rackets', name: 'Run a Card Game', icon: 'poker-hand', rank: 3, cost: 2500, time: 300, pay: [6500, 8500], respect: 30, heat: 5, risk: 0.05, crew: { muscle: 1 }, support: 2,
    desc: 'A back room, a green table, and the house always wins.' },
  { id: 'loan_shark', cat: 'rackets', name: 'Loan Shark', icon: 'pay-money', rank: 4, cost: 10000, time: 600, pay: [22000, 28000], respect: 60, heat: 7, risk: 0.06, crew: { muscle: 1, accountant: 1 }, support: 2,
    desc: 'Twenty points a week, compounded with a baseball bat.' },
  { id: 'cement_shoes', cat: 'rackets', name: 'Cement Shoes at Pier Eleven', icon: 'cement-shoes', rank: 4, cost: 3000, time: 480, pay: [17000, 21000], respect: 70, heat: 11, risk: 0.08, crew: { muscle: 1, driver: 1 }, support: 2, violent: true,
    desc: 'Another family has a problem rolled up in a carpet. You have a rowboat, two bags of cement and a night watchman who sleeps through anything.' },
  { id: 'fix_fight', cat: 'rackets', name: 'Fix a Prize Fight', icon: 'boxing-glove', rank: 5, cost: 40000, time: 1200, pay: [95000, 120000], respect: 140, heat: 10, risk: 0.08, crew: { muscle: 2 }, support: 2,
    desc: 'The champ goes down in the fourth. The odds were forty to one.' },
  { id: 'dock_union', cat: 'rackets', name: 'Squeeze the Dock Union', icon: 'harbor-dock', rank: 7, cost: 250000, time: 3600, pay: [600000, 720000], respect: 500, heat: 15, risk: 0.09, crew: { muscle: 3, triggerman: 1 }, support: 3,
    desc: 'Every crate that lands in Port Carmine pays a toll. Now the toll pays you.' },
  { id: 'city_hall', cat: 'rackets', name: 'Own City Hall', icon: 'greek-temple', rank: 10, cost: 8000000, time: 14400, pay: [19000000, 23000000], respect: 4000, heat: 20, risk: 0.1, crew: { accountant: 2, triggerman: 2, muscle: 3 }, support: 3,
    desc: 'Zoning boards, contracts, pensions. Legal theft is still theft, just with better paperwork.' },

  // HEISTS
  { id: 'jewelry', cat: 'heists', name: 'Smash a Jewelry Store', icon: 'diamond-ring', rank: 3, cost: 1500, time: 180, pay: [5000, 9500], respect: 40, heat: 16, risk: 0.12, crew: { muscle: 1, driver: 1 }, support: 2,
    desc: 'Ninety seconds inside. Not ninety-one.' },
  { id: 'armored_truck', cat: 'heists', name: 'Hit an Armored Truck', icon: 'truck', rank: 5, cost: 20000, time: 900, pay: [60000, 95000], respect: 150, heat: 24, risk: 0.14, crew: { muscle: 2, driver: 1 }, support: 2,
    desc: 'The route changes every Tuesday. Your inside man does not.' },
  { id: 'bank_vault', cat: 'heists', name: 'Crack a Bank Vault', icon: 'strongbox', rank: 6, cost: 100000, time: 2700, pay: [300000, 450000], respect: 380, heat: 30, risk: 0.15, crew: { hacker: 1, muscle: 2, driver: 1 }, support: 3,
    desc: 'First National on Carmine Ave. The vault is old. The alarm is new. Bring someone who can fix that.' },
  { id: 'contract_hit', cat: 'heists', name: 'Fill a Contract', icon: 'silenced', rank: 7, cost: 120000, time: 2400, pay: [360000, 450000], respect: 360, heat: 30, risk: 0.14, crew: { triggerman: 1, hacker: 1, driver: 1 }, support: 3, violent: true,
    desc: 'A grand-jury witness in a motel off Route 9, two marshals in the next room, and a client who pays on the obituary.' },
  { id: 'casino_job', cat: 'heists', name: 'Rob the Casino', icon: 'slot-machine', rank: 8, cost: 600000, time: 7200, pay: [1800000, 2600000], respect: 1200, heat: 35, risk: 0.16, crew: { hacker: 2, triggerman: 1, driver: 1, muscle: 2 }, support: 3,
    desc: 'The Golden Mile counting room on fight night. Eleven cameras, three guards, one chance.' },
  { id: 'federal_reserve', cat: 'heists', name: 'The Federal Reserve', icon: 'gold-stack', rank: 11, cost: 25000000, time: 21600, pay: [70000000, 100000000], respect: 9000, heat: 50, risk: 0.18, crew: { hacker: 3, triggerman: 2, driver: 2, muscle: 4 }, support: 3,
    desc: 'The job they make movies about. Nobody has ever pulled it off. Nobody had your crew.' },

  // VICE. Content line: every worker in this trade is an adult who sets their own rates. Exploitation exists only as
  // something villains do (the player can fight it, expose it or blackmail it), never as a job the player runs.
  { id: 'avenue', cat: 'vice', name: 'Watch Pell Avenue', icon: 'high-heel', rank: 1, cost: 0, time: 75, pay: [550, 800], respect: 10, heat: 4, risk: 0.06, crew: { lookout: 1 }, support: 2,
    desc: 'The women on Pell Avenue pay a cut to keep bad johns and worse cops off their corner. Your Lookout keeps the peace.' },
  { id: 'burlesque_door', cat: 'vice', name: 'Skim the Burlesque Door', icon: 'theater-curtains', rank: 2, cost: 400, time: 150, pay: [2300, 3000], respect: 22, heat: 6, risk: 0.07, crew: { muscle: 1 }, support: 2,
    desc: 'Feathers onstage, sailors at the bar, and your Muscle on the door of the Paradise Lounge, counting the cover twice and reporting it once.' },
  { id: 'cathouse', cat: 'vice', name: 'Run a Cathouse Night', icon: 'lipstick', rank: 3, cost: 3000, time: 360, pay: [11500, 14500], respect: 40, heat: 9, risk: 0.08, crew: { muscle: 1, lookout: 1 }, support: 2,
    desc: 'A brownstone on Saltmarket Street, a stocked bar and a piano player who never looks up. The women set the rates; the house keeps the door.' },
  { id: 'pimp_war', cat: 'vice', name: 'Run Off a Brute', icon: 'spiked-bat', rank: 4, cost: 4000, time: 420, pay: [21000, 26000], respect: 62, heat: 15, risk: 0.09, crew: { muscle: 2 }, support: 2, violent: true,
    desc: 'A Southside brute puts his hands on the women who work for him. They came to you. Your crew goes to see him, and his cash box.' },
  { id: 'blackmail_photos', cat: 'vice', name: `The Councilman's Photographs`, icon: 'photo-camera', rank: 5, cost: 15000, time: 900, pay: [55000, 72000], respect: 110, heat: 12, risk: 0.1, crew: { lookout: 1, driver: 1 }, support: 2,
    desc: 'Room 512, a camera behind the mirror, and a councilman who thinks nobody knows about his Tuesdays. Now somebody does.' },
  { id: 'grand_party', cat: 'vice', name: 'High-Roller Night at the Grand', icon: 'champagne-cork', rank: 7, cost: 200000, time: 3000, pay: [470000, 590000], respect: 400, heat: 14, risk: 0.09, crew: { driver: 1, muscle: 2, accountant: 1 }, support: 3,
    desc: 'The penthouse floor of the Carmine Grand, champagne by the crate, the best-paid escorts in the state and a guest list that could sink City Hall.' },
  { id: 'ivory_book', cat: 'vice', name: 'The Ivory Book', icon: 'heart-key', rank: 9, cost: 2500000, time: 9000, pay: [5500000, 6700000], respect: 1350, heat: 18, risk: 0.11, crew: { accountant: 2, hacker: 1, driver: 2, muscle: 2 }, support: 3,
    desc: 'An escort service with no phone number, no address and three senators on the client list. The women earn a fortune. The list earns you more.' }
];

// Fronts: legitimate businesses. Bought with cash, level 1 on purchase, upgradable forever.
// income = clean money per hour at level 1, launder = dirty→clean capacity per hour at level 1.
// news (optional) = the Wire post when someone buys it ({name} = the buyer); without one, fronts from rank 5 up get a
// generic ribbon-cutting post.
// Fronts are the idle backbone and the laundering tool; operations stay the main income for an active boss.
export const FRONTS = [
  { id: 'laundromat', name: 'Laundromat', icon: 'washing-machine', rank: 1, cost: 3000, income: 122, launder: 1500,
    desc: 'Suds & Sons. Coin machines that somehow take in hundreds a day.' },
  { id: 'pizzeria', name: 'Pizzeria', icon: 'full-pizza', rank: 2, cost: 12000, income: 455, launder: 4000,
    desc: 'Best slice in Little Palermo. The back room is for family only.' },
  { id: 'car_wash', name: 'Car Wash', icon: 'city-car', rank: 3, cost: 40000, income: 1470, launder: 12000,
    desc: 'Every car comes out clean. So does the money.' },
  { id: 'motel', name: 'Motor Lodge', icon: 'bed', rank: 3, cost: 65000, income: 2300, launder: 17000,
    news: '{name} bought the Starlite Motor Lodge on Route 9. Rooms by the hour, questions by appointment.',
    desc: 'The Starlite. Rooms by the hour, cash at the desk, and a night clerk who never looks up.' },
  { id: 'pawn_shop', name: 'Pawn Shop', icon: 'pocket-watch', rank: 4, cost: 110000, income: 3850, launder: 30000,
    desc: 'Nobody asks where the watches come from. Nobody asks where they go.' },
  { id: 'burlesque', name: 'Burlesque Club', icon: 'female-legs', rank: 4, cost: 180000, income: 6100, launder: 47000,
    news: 'The Scarlet Garter reopens under new management: {name}. Feathers onstage, a cop at every table, nobody paying.',
    desc: 'The Scarlet Garter. Feathers and fans out front; in the back, the fastest counting in town.' },
  { id: 'jazz_club', name: 'Jazz Club', icon: 'saxophone', rank: 5, cost: 350000, income: 11200, launder: 90000,
    desc: 'The Velvet Room. Smoke, brass, and a cover charge that pays the band twice.' },
  { id: 'construction', name: 'Construction Co.', icon: 'crane', rank: 6, cost: 1200000, income: 35000, launder: 300000,
    desc: 'City contracts, concrete foundations, and things buried in them.' },
  { id: 'shipping', name: 'Shipping Line', icon: 'cargo-ship', rank: 7, cost: 4500000, income: 126000, launder: 1000000,
    desc: 'Twelve freighters, and only nine of them carry what the manifest says.' },
  { id: 'hotel', name: 'Grand Hotel', icon: 'hanging-sign', rank: 8, cost: 15000000, income: 402500, launder: 3200000,
    desc: 'The Carmine Grand. Senators sleep here. So do their secrets.' },
  { id: 'casino', name: 'Casino', icon: 'rolling-dice-cup', rank: 9, cost: 60000000, income: 1540000, launder: 12000000,
    desc: 'The Golden Mile. The house always wins, and you are the house.' },
  { id: 'private_bank', name: 'Private Bank', icon: 'bank', rank: 10, cost: 250000000, income: 5950000, launder: 50000000,
    desc: 'Offshore accounts, numbered vaults, and a board of directors who owe you everything.' },
  { id: 'media', name: 'Media Empire', icon: 'newspaper', rank: 11, cost: 1000000000, income: 22750000, launder: 180000000, heatDecay: 3,
    desc: 'You own the Herald now. The headlines say whatever you want them to say.' }
];
export const FRONT_SCALING = { incomeGrowth: 1.25, upgradeBase: 1.2, upgradeGrowth: 1.6 }; // +25% output per level

// The hideout sets crew capacity and how many operations can run at once. Levels are unlimited.
export const HIDEOUT = {
  names: ['Back Alley', 'Basement Room', 'Chop Garage', 'Warehouse', 'Social Club', 'Penthouse', 'Mansion', 'Compound', 'Island Estate'],
  icons: ['street-light', 'steel-door', 'car-key', 'warehouse', 'tavern-sign', 'modern-city', 'family-house', 'guarded-tower', 'locked-fortress'],
  baseCrew: 3, crewPerLevel: 3,
  baseCost: 1500, costGrowth: 2.3
};

// One-off equipment, bought in levels up to max.
export const UPGRADES = {
  burners: { name: 'Burner Phones', icon: 'smartphone', rank: 0, max: 5, cost: 600, growth: 2.6,
    desc: 'Fresh numbers every week. Cops need longer to spot your patterns.', effect: { pattern: -0.15 } },
  scanner: { name: 'Police Scanner', icon: 'walkie-talkie', rank: 1, max: 5, cost: 1200, growth: 2.7,
    desc: 'Hear the dispatch before the cruiser turns the corner.', effect: { risk: -0.05 } },
  fake_ids: { name: 'Fake IDs', icon: 'passport', rank: 1, max: 5, cost: 2000, growth: 2.7,
    desc: 'Three names, three birthdays. Booking takes longer, and sentences get shorter.', effect: { jail: -0.1 } },
  vault: { name: 'Hidden Vault', icon: 'combination-lock', rank: 2, max: 5, cost: 4000, growth: 2.8,
    desc: 'Behind the bookcase, under the floor. Protects part of your stash from seizures.', effect: { protect: 0.1 } },
  armored: { name: 'Armored Cars', icon: 'jeep', rank: 4, max: 5, cost: 25000, growth: 2.8,
    desc: 'Bulletproof glass, reinforced doors. Fewer arrests and faster jobs.', effect: { arrest: -0.12, time: -0.04 } }
};

// People on the payroll: an up-front bribe plus hourly upkeep. Can be dropped any time (the bribe is not refunded).
export const PAYROLL = {
  beat_cop: { name: 'Beat Cop', icon: 'police-officer-head', npc: 'officer', rank: 2, upfront: 1500, upkeep: 60,
    desc: 'Officer Kowalski looks the other way on your corners.', effect: { risk: -0.05, heatDecay: 0.3 } },
  detective: { name: 'Detective', icon: 'sherlock-holmes', npc: 'detective', rank: 4, upfront: 15000, upkeep: 500,
    desc: 'Files get lost. Witnesses get confused. Evidence gets mislabeled.', effect: { risk: -0.07, heatDecay: 0.5 } },
  captain: { name: 'Precinct Captain', icon: 'police-badge', npc: 'captain', rank: 6, upfront: 150000, upkeep: 4000,
    desc: 'Captain Dolan decides which doors get kicked in, and which do not.', effect: { risk: -0.08, heatDecay: 1, seize: -0.15 } },
  judge: { name: 'Judge', icon: 'banging-gavel', npc: 'judge', rank: 8, upfront: 1500000, upkeep: 30000,
    desc: 'Judge Pike believes in second chances. Especially paid ones.', effect: { jail: -0.4, arrest: -0.3 } },
  senator: { name: 'Senator', icon: 'greek-temple', npc: 'senator', rank: 10, upfront: 15000000, upkeep: 250000,
    desc: 'Task forces get defunded. Investigations get reassigned.', effect: { risk: -0.1, heatDecay: 2, seize: -0.25 } }
};
