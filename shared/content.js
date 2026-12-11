// RED LEDGER — client-safe narrative content: story characters, tutorial, Consigliere tips, title quotes.
// Served to the browser at /shared/content.js. Dialogue events and outcome lines (odds, effects) are
// server-only: see server/game/story.js.
import { LIVE } from './play/features.js';

// Story characters. `id` is what portraits.js draws via npcPortraitSVG(id).
export const NPCS = {
  consigliere: { name: 'Matteo Ferro', title: 'The Consigliere', blurb: `Your late uncle's right hand. Sixty-one, soft-spoken, round glasses. Never lost an argument, or a fight.` },
  detective: { name: 'Det. Ruth Calloway', title: 'Morals Squad, PCPD', blurb: 'Twenty years on the job and still buys her own coffee. Mostly.' },
  officer: { name: 'Officer Danny Kowalski', title: 'Beat Cop, 5th Precinct', blurb: 'Three kids, two mortgages, one blind eye.' },
  captain: { name: 'Capt. Frank Dolan', title: 'Precinct Captain', blurb: 'Runs the 5th like a business. His business.' },
  fed: { name: 'Special Agent Marcus Hale', title: 'FBI Organized Crime Task Force', blurb: 'Pressed suit, cheap sedan, long memory.' },
  fence: { name: 'Nico "Two-Tone" Bellandi', title: 'Fence & Supplier', blurb: 'Gold tooth, flat cap, toothpick. Can get you anything by Thursday. Anything.' },
  reporter: { name: 'Lena Price', title: 'Port Carmine Herald', blurb: 'Wants the front page. Will settle for your mugshot.' },
  rival: { name: 'Don Aurelio Vescari', title: 'Head of the Vescari Family', blurb: 'Old money, older grudges. Sends a single rose before he sends anything worse.' },
  mayor: { name: 'Mayor Charles Whitlock', title: 'Mayor of Port Carmine', blurb: 'Re-elected three times on a law-and-order ticket. Funny, that.' },
  senator: { name: 'Senator Evelyn Crane', title: 'State Senate', blurb: 'Chairs the committee that funds the task force. Her pearls cost more than the task force.' },
  bartender: { name: 'Rosa Delgado', title: 'Owner, The Last Call', blurb: 'Hears everything said over her bar. Repeats it, for a price.' },
  cousin: { name: 'Cousin Tony', title: 'Family. Unfortunately.', blurb: 'Every scheme is a sure thing. None of them ever are.' },
  judge: { name: 'Judge Harlan Pike', title: 'Superior Court', blurb: 'Believes in second chances. Especially paid ones.' },
  doctor: { name: 'Doc Amsel', title: 'Back-room Surgeon', blurb: `Lost his license in '09. Never lost a patient who paid.` },
  madam: { name: 'Odette Marchand', title: 'Madam of the Lantern House', blurb: 'Silver at the temples, never raises her voice. Keeps a ledger thicker than yours.' },
  roxie: { name: 'Roxie', title: 'Works Pell Avenue', blurb: 'Fifteen years on the Avenue, a laugh you can hear from the docks, and the last word in every argument.' },
  delia: { name: 'Delia Ashe', title: 'Works for Herself, Saltmarket Street', blurb: 'Thirty-two. Left a cannery town up the coast at nineteen with one suitcase. Keeps her own book, her own rooms and her own counsel.' }
};

// First-login walkthrough, spoken by the consigliere. `focus` names a UI area the client may highlight
// (status-cash | street | status-heat | phone | hideout | operations | crew | fronts | market | ledger | wire).
// A new boss has no phone yet: the walkthrough teaches the stash, Operations (the Street racket), heat and the burner
// (the handset in the pocket at the end of the tab bar). Crew, fronts and The Ledger are taught later by the Consigliere's texts.
export const TUTORIAL = [
  { npc: 'consigliere', text: 'Your uncle left you his name, his enemies and his debts. I was his consigliere. Now, God help us both, I am yours. Sit. Listen. I only say things once.' },
  { npc: 'consigliere', text: 'This is your stash. Dirty money, and not much of it. Every family in Port Carmine started with less. The ones that lasted learned to count.', focus: 'status-cash' },
  { npc: 'consigliere', text: 'Start on the street. Lift some wallets, sell a few dime bags. Every job takes time and pays only when you collect it. Patience is cheaper than bail.', focus: 'operations' },
  { npc: 'consigliere', text: 'Every job warms the room. The hotter you run, the likelier the handcuffs. Let it cool, and vary your work: the same job three times running is not a habit. It is a confession.', focus: 'status-heat' },
  { npc: 'consigliere', text: 'And get yourself a burner. Two-Tone sells them over his counter: six hundred, cash, no questions. In this city the work, the people and the market all come through a phone. Until you have one, you are a rumor.', focus: 'phone' }
];

// Texts on the phone (docs/PHONE.md §7). Worked out by the client from the current state (the server only remembers
// which ones this boss's burner has received and read, state.phone): `when` says when a text arrives.
//   'boot'      the phone has booted (the first burner)        'legacy'   booted, and the boss was grandfathered
//   'rank:N'    rank index >= N                                 'crew:N'   N or more crew on the books
//   'heat:N'    heat >= N                                       'jail'     in a cell
//   'legend'    one text per Legend tier reached (id legend.<tier>)
//   'roxie'     Roxie will talk business: VICE_RESPECT and the Nightlife racket not open yet (formulas.roxieReady)
// `from` is a thread: 'ferro' (the Consigliere) or 'nico' (Two-Tone). `app` + `label` make a button that opens that
// place: a page (ops, crew, fronts, market, ledger; `cat` picks a racket on Operations) or a phone app (recruits,
// contacts, wire); public/js/routes.js textHref. A grandfathered boss gets the 'legacy' text and finds everything
// already true in the history, read. The texts of the play features (PLAY_TEXTS, below) join the list as each feature
// goes live.
const BASE_TEXTS = [
  { id: 'boot.1', from: 'ferro', when: 'boot', text: 'New number. Good. I have it, and nobody else needs to.' },
  { id: 'boot.2', from: 'ferro', when: 'boot', text: 'This phone is how business finds you now: work, people, the market. Lose it and you lose all three.' },
  { id: 'crew.1', from: 'ferro', when: 'boot', app: 'recruits', label: 'Find recruits', text: 'A boss without a crew is a thief with ambitions. A Lookout keeps you out of handcuffs; a Dealer earns while you sleep. Pay them every hour. Unpaid crew have long memories.' },
  { id: 'nico.1', from: 'nico', when: 'boot', app: 'ops', cat: 'drugs', label: 'Open Narcotics', text: 'Two-Tone. Burner\'s clean, prepaid, no name. First favor: a package needs to cross town tonight, no questions, cash when it lands. Look under Narcotics.' },
  { id: 'legacy', from: 'ferro', when: 'legacy', text: 'Your uncle never trusted telephones. Neither do I. But the city moved on, so we move with it. The work, the people and the market call this number now. Keep it on you.' },
  { id: 'ledger.1', from: 'ferro', when: 'crew:1', app: 'ledger', label: 'Open The Ledger', text: 'The Ledger ranks every boss in this city by what their empire is worth: cash, crew, fronts, property. Today your name is somewhere near the bottom. I am an old man. Do not make me wait.' },
  { id: 'market.1', from: 'ferro', when: 'heat:35', app: 'market', label: 'Open the Black Market', text: 'You are getting warm. Two ways to cool a room: lay low and let the city forget you, or put a folded newspaper on the right desk at the precinct. Both are in the Black Market.' },
  { id: 'jail.1', from: 'ferro', when: 'jail', app: 'market', label: 'Open the Black Market', text: 'They let you keep the phone? Good. A cell stops new jobs, not business. Collect what is finished, pay your people, and decide what your time is worth.' },
  { id: 'rank.1a', from: 'ferro', when: 'rank:1', app: 'ops', label: 'Open Operations', text: 'Runner. They say your name on the corners now. People will call with real work: product and iron. It is all in Operations. Bring the right crew.' },
  { id: 'rank.1b', from: 'ferro', when: 'rank:1', app: 'fronts', label: 'Open Fronts', text: 'Dirty money is borrowed money. The police can take every dollar under your mattress. A laundromat is cheaper than a lawyer. Buy one, and wash.' },
  { id: 'nico.2', from: 'nico', when: 'rank:1', app: 'market', label: 'Open the Black Market', text: 'Police scanner and some IDs that\'ll pass a squint. Fell off a truck. You\'re big enough to buy now.' },
  { id: 'rank.2a', from: 'ferro', when: 'rank:2', app: 'contacts', label: 'Open Contacts', text: 'Hustler. Some of the police already know your face, which means some of them can be bought. Officer Kowalski has three kids and two mortgages. I put his number in your Contacts.' },
  { id: 'rank.2b', from: 'ferro', when: 'rank:2', app: 'ops', cat: 'rackets', label: 'Open Rackets', text: 'Protection, cards and loans: the rackets are open to you. Steadier money, fewer sirens. Some jobs now want a Muscle. Hire one before you need one.' },
  { id: 'roxie.1', from: 'ferro', when: 'roxie', app: 'ops', cat: 'vice', label: 'Find Roxie', text: 'A woman called Roxie has been asking about you on Pell Avenue. The women there choose who keeps their corners safe, and you are big enough now to be asked. Go and hear her out. Politely.' },
  { id: 'nico.3', from: 'nico', when: 'rank:2', app: 'market', label: 'Open the Black Market', text: 'Hidden vault, goes behind a bookcase. Cops never move the books.' },
  { id: 'rank.3', from: 'ferro', when: 'rank:3', app: 'ops', cat: 'heists', label: 'Open Heists', text: 'Associate. The families have started to notice. There are vaults in this city that open for the right Hacker. Look under Heists.' },
  { id: 'rank.4', from: 'ferro', when: 'rank:4', app: 'contacts', label: 'Open Contacts', text: 'Soldier. Detective Calloway buys her own coffee. Mostly. For the right envelope, files get lost. Her number is in your Contacts.' },
  { id: 'nico.4', from: 'nico', when: 'rank:4', app: 'market', label: 'Open the Black Market', text: 'Armored cars. Steel\'s cheaper than lawyers. Thursday.' },
  { id: 'rank.5', from: 'ferro', when: 'rank:5', text: 'Enforcer. People cross the street when they see you coming. Good. Make sure none of them cross you.' },
  { id: 'rank.6', from: 'ferro', when: 'rank:6', app: 'contacts', label: 'Open Contacts', text: 'Capo. You have people who answer to you, and people who answer to them. Captain Dolan will take a meeting now. He is not cheap. Neither is a raid.' },
  { id: 'rank.7', from: 'ferro', when: 'rank:7', text: 'Underboss. Somewhere across town, Don Vescari is reading your name in the paper. Let him read.' },
  { id: 'rank.8', from: 'ferro', when: 'rank:8', app: 'contacts', label: 'Open Contacts', text: 'Boss. Your uncle\'s chair. It fits you better than I expected. Judge Pike believes in second chances, especially paid ones.' },
  { id: 'rank.9', from: 'ferro', when: 'rank:9', text: 'Don. I have served two men with that title. One of them died in his bed. Be that one.' },
  { id: 'rank.10', from: 'ferro', when: 'rank:10', app: 'contacts', label: 'Open Contacts', text: 'Godfather. Senator Crane asked after your health. Politely. That is how you know you matter. Her number is in your Contacts.' },
  { id: 'rank.11', from: 'ferro', when: 'rank:11', text: 'Kingpin. There is nobody left to climb past, only people climbing after you. Watch the stairs.' },
  { id: 'legend', from: 'ferro', when: 'legend', app: 'ledger', label: 'Open The Ledger', text: 'Another line in The Ledger with your name on it. They will tell stories about you. Make sure they get the details wrong.' }
];

// The Release 1 play texts (docs/plays/README.md), written once here so no feature package edits this file. Each one
// waits for its `feature` (a kind id in shared/play/features.js LIVE): until that feature ships the text is not in
// PHONE_TEXTS at all, so no boss hears about a move the game cannot make yet, and the server does not accept its id.
// When it ships, every boss its `when` already holds for gets it on the next look at the phone.
export const PLAY_TEXTS = [
  { id: 'nico.squeeze', feature: 'squeeze', from: 'nico', when: 'rank:1', text: 'A fence always keeps a little more in his sock. Next time you collect, lean on him. Let go before he snaps.' },
  { id: 'nico.wheel', feature: 'chase', from: 'nico', when: 'rank:2', app: 'recruits', label: 'Find recruits', text: 'Next time the sirens come, have a Wheelman behind the wheel. Crew, Recruit.' },
  { id: 'jail.call', feature: 'yard', from: 'ferro', when: 'jail', app: 'ops', label: 'Make your call', text: 'They give you one call. Make it to me. Dial from memory; the guards do not lend paper.' }
];

/** The phone's texts with the play texts of the live features (`live`: a LIVE-shaped map, for tests). */
export function phoneTexts(live = LIVE) {
  return [...BASE_TEXTS, ...PLAY_TEXTS.filter((t) => live?.[t.feature] === true)];
}
export const PHONE_TEXTS = phoneTexts();

// The two people who text you, by thread id. `npc` is the portrait (NPCS).
export const PHONE_CONTACTS = {
  ferro: { npc: 'consigliere' },
  nico: { npc: 'fence' }
};

// One-line advice from the Consigliere, shown on the Hideout. Optional `when` hints the client may use to pick
// relevant tips: 'nophone' (no burner yet), 'heat' (heat ≥ 50), 'jail', 'nocrew', 'nofront', 'richstash'
// (stash > clean × 3), 'any'. Before the burner only 'nophone', 'heat' and 'jail' tips are shown.
export const CONSIGLIERE_TIPS = [
  // no phone yet
  { when: 'nophone', text: 'Two-Tone keeps burners behind the counter. Six hundred, cash. Until you have one, nobody calls you with work.' },
  { when: 'nophone', text: 'The street pays small, but it pays today. Sell, collect, sell again. The phone comes after the money.' },
  { when: 'nophone', text: 'Keep the heat down while you save. Bail costs more than a burner.' },
  // heat ≥ 50
  { when: 'heat', text: 'You are hot. Lay low, or pay someone at the precinct to forget your name.' },
  { when: 'heat', text: 'Laying low triples how fast the city forgets you, once every crew is home. No new jobs while you do it. Patience is a weapon too.' },
  { when: 'heat', text: 'Greasing the precinct knocks thirty points off your heat. The price climbs with the heat, so do not wait.' },
  { when: 'heat', text: 'At Federal heat, any job you start can bring the Bureau through your door at dawn. Cool off before you get greedy.' },
  { when: 'heat', text: 'Heat makes everything worse: the odds, the seizures, the sentences. Fix the heat and everything else gets cheaper.' },
  { when: 'heat', text: 'A lawyer on retainer cools you down even while you sleep. When you run this hot, that is not a luxury.' },
  // in jail
  { when: 'jail', text: 'Bail gets cheaper the longer you sit. Decide what your time is worth, then pay or wait.' },
  { when: 'jail', text: 'A cell stops new jobs, not business. Collect what has finished, pay your crew, buy a front. A boss works from anywhere.' },
  { when: 'jail', text: 'Fake IDs make booking slow and sentences short. Remember that when you get out.' },
  { when: 'jail', text: 'A lawyer on retainer shortens every sentence. The best friend money can buy.' },
  // no crew yet
  { when: 'nocrew', text: 'A boss without a crew is just a thief. Hire a Lookout first: every job you bring one on gets safer.' },
  { when: 'nocrew', text: 'Dealers sell on the corner while they are idle. Hire one and your stash grows while you sleep.' },
  { when: 'nocrew', text: 'New faces come looking for work every ten minutes. If you dislike this lot, pay to ask around.' },
  // no front yet
  { when: 'nofront', text: 'Dirty money is borrowed money. Buy a front and wash it.' },
  { when: 'nofront', text: 'A laundromat washes more than shirts. Every front turns dirty cash into clean money, every hour.' },
  { when: 'nofront', text: 'Fronts pay clean money around the clock, even while you sleep. A legitimate business is the best alibi.' },
  // stash much bigger than clean money
  { when: 'richstash', text: 'Too much cash under the mattress. One bust and the police walk off with up to thirty cents of every dirty dollar. Wash it.' },
  { when: 'richstash', text: 'Seizures only touch dirty money. Upgrade your fronts, hire a Bookkeeper, and let the police find nothing but receipts.' },
  { when: 'richstash', text: 'A Hidden Vault keeps part of your stash out of the evidence bags. Behind the bookcase beats under the mattress.' },
  { when: 'richstash', text: 'An idle Bookkeeper launders money every hour and makes seizures smaller. The quietest kind of muscle.' },
  // anytime
  { when: 'any', text: 'Run the same job three times in a row and the police start setting their watches by you. Mix it up.' },
  { when: 'any', text: 'Patterns fade. Every few minutes the police forget one of your repeats, and burner phones blunt the rest.' },
  { when: 'any', text: 'Bring a Lookout on any job with a spare seat. Eyes on the corner are cheaper than bail.' },
  { when: 'any', text: 'A Wheelman makes every job shorter and gets the crew home before the cuffs come out.' },
  { when: 'any', text: 'Unpaid wages eat loyalty. Disloyal crew walk out, or worse, start talking to detectives.' },
  { when: 'any', text: 'A cash bonus buys loyalty back. Cheaper than a replacement, much cheaper than a rat.' },
  { when: 'any', text: 'Crew learn on the job and level up, or you can pay to train them. Better crew earn more, and cost more.' },
  { when: 'any', text: 'A Dealer on a job is not a Dealer on a corner. Idle crew earn; busy crew work. Plan accordingly.' },
  { when: 'any', text: 'Every rank you climb adds to every payout. Respect is just money that has not arrived yet.' },
  { when: 'any', text: 'Every second hideout level opens another operation slot. More rooms, more jobs at once.' },
  { when: 'any', text: 'Your hideout decides how many crew can sleep under your roof. Upgrade it before you go recruiting.' },
  { when: 'any', text: 'Cops, captains, judges, senators: the payroll costs you every hour, but it lowers your risk and cools your heat.' },
  { when: 'any', text: 'The Ledger counts everything you own: cash, crew, fronts and property. A bribe is gone the moment you pay it.' },
  { when: 'any', text: 'Every soldier on your books makes the whole empire weigh more on The Ledger. A boss is measured by the men and women who answer to them.' },
  { when: 'any', text: 'Your empire keeps earning for twelve hours after you leave the table. After that, the city stops waiting.' },
  { when: 'any', text: 'Lawyers never work jobs. They sit on retainer and make every bust hurt less.' },
  { when: 'any', text: 'Vault jobs need a Hacker. Triggermen make heavy jobs pay, and make the whole city talk.' },
  { when: 'any', text: 'When you spend, the dirty stash goes first. Clean money only moves when the stash runs dry.' },
  { when: 'any', text: 'A Police Scanner hears the dispatch before the cruiser turns the corner. Every level lowers your risk.' },
  { when: 'any', text: 'Armored cars mean fewer arrests and faster jobs. Steel is cheaper than lawyers.' },
  { when: 'any', text: 'When someone comes to you with a proposition, read the hints. Some doors only open with the right crew member standing behind you.' },
  { when: 'any', text: 'The Wire tells you who is rising and who just got raided. Read it. Your rivals do.' },
  { when: 'any', text: 'The ranks do not stop at Kingpin. Legends are made, and then made again.' },
  { when: 'any', text: 'Nightlife is quiet money until it is not. Muscle on the door and a Bookkeeper on the books make every house pay better.' },
  { when: 'any', text: 'In the Nightlife racket the women set the rates and you keep the door. A boss who forgets that ends up in the harbor, or in the Herald.' },
  { when: 'any', text: 'Pell Avenue picks its own protection, and Roxie does the picking. She talks business with nobody small, and she remembers every promise.' },
  { when: 'any', text: 'Blood buys respect faster than money does, and the heat comes with it. Break legs when you must, not because you can.' },
  { when: 'any', text: 'A body in the harbor comes back with the tide. Plan for the morning before you plan for the night.' },
  { when: 'heat', text: 'A shooting makes the evening news; a skimmed door never does. When you are this hot, run the quiet rackets.' }
];

// Noir lines for the title screen.
export const TITLE_QUOTES = [
  'In Port Carmine, everybody owes somebody.',
  'The city never sleeps. It just waits for you to blink.',
  'In this town, the books are always kept in red.',
  'Loyalty is bought by the hour and repaid in silence.',
  'Everybody has a price. The trick is paying it before the other family does.',
  'The rain washes the streets. Only a good front washes the money.',
  'Nobody gets out clean. The smart ones get out rich.',
  'A whisper in the right ear beats a gun in the wrong hand.',
  'Trust is a loan. Collect it with interest.',
  'The cops have a file on you. Make sure it is a boring one.',
  'Respect is earned in years and lost in an afternoon.',
  'Every king was a street rat once. Most of them still are.',
  'The night is long, the stash is short, and somebody is always watching.',
  'Heat rises. So can you, if you are careful.',
  'Nobody remembers their first dirty dollar. The police do.',
  'The harbor lights in Port Carmine are red for a reason.',
  'Every sin in this city has a price list. Somebody has to keep the books.',
  'Blood washes out of concrete. It never washes out of a reputation.',
  'The red lights on Saltmarket Street never go out. Neither do the debts.'
];
