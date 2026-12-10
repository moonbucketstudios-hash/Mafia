// RED LEDGER — client-safe narrative content: story characters, tutorial, Consigliere tips, title quotes.
// Served to the browser at /shared/content.js. Dialogue events and outcome lines (odds, effects) are
// server-only: see server/game/story.js.

// Story characters. `id` is what portraits.js draws via npcPortraitSVG(id).
export const NPCS = {
  consigliere: { name: 'Matteo Ferro', title: 'The Consigliere', blurb: `Your late uncle's right hand. Sixty-one, soft-spoken, round glasses. Never lost an argument, or a fight.` },
  detective: { name: 'Det. Ruth Calloway', title: 'Vice Squad, PCPD', blurb: 'Twenty years on the job and still buys her own coffee. Mostly.' },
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
  roxie: { name: 'Roxie', title: 'Works Pell Avenue', blurb: 'Fifteen years on the Avenue, a laugh you can hear from the docks, and the last word in every argument.' }
};

// First-login walkthrough, spoken by the consigliere. `focus` names a UI area the client may highlight
// (hideout | operations | crew | fronts | market | ledger | wire | status-heat | status-cash).
export const TUTORIAL = [
  { npc: 'consigliere', text: 'Your uncle left you his name, his enemies and his debts. I was his consigliere. Now, God help us both, I am yours. Sit. Listen. I only say things once.' },
  { npc: 'consigliere', text: 'This is your stash. Dirty money, and not much of it. Every family in Port Carmine started with less. The ones that lasted learned to count.', focus: 'status-cash' },
  { npc: 'consigliere', text: 'Start small. Lift some wallets, sell a few dime bags. Every job takes time and pays only when you collect it. Patience is cheaper than bail.', focus: 'operations' },
  { npc: 'consigliere', text: 'Every job warms the room. The hotter you run, the likelier the handcuffs. Let it cool, and vary your work: the same job three times running is not a habit. It is a confession.', focus: 'status-heat' },
  { npc: 'consigliere', text: 'When you can afford loyalty, buy some. Lookouts keep you out of handcuffs; dealers earn while you sleep. Pay them every hour. Unpaid crew have long memories.', focus: 'crew' },
  { npc: 'consigliere', text: 'Buy a front and wash your money. The police can seize every dirty dollar in your mattress. Clean money in a business ledger? That belongs to a respectable citizen.', focus: 'fronts' },
  { npc: 'consigliere', text: 'The Ledger ranks every boss in this city by what their empire is worth. Today your name is somewhere near the bottom. I am an old man. Do not make me wait.', focus: 'ledger' }
];

// One-line advice from the Consigliere, shown on the Hideout. Optional `when` hints the client may use to pick
// relevant tips: 'heat' (heat ≥ 50), 'jail', 'nocrew', 'nofront', 'richstash' (stash > clean × 3), 'any'.
export const CONSIGLIERE_TIPS = [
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
  { when: 'any', text: 'Vice is quiet money until it is not. Muscle on the door and a Bookkeeper on the books make every house pay better.' },
  { when: 'any', text: 'In the vice trade the women set the rates and you keep the door. A boss who forgets that ends up in the harbor, or in the Herald.' },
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
