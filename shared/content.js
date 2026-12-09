// RED LEDGER — narrative content: story characters, dialogue events, outcome lines, tutorial.
// Pure data. The server engine interprets EVENTS (see docs/CONTRACT.md §Events); the browser renders NPCS,
// TUTORIAL and the text it receives. All amounts in events are BASE amounts that the engine multiplies by
// rankScale(rankIndex) so they stay meaningful at every level.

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
  doctor: { name: 'Doc Amsel', title: 'Back-room Surgeon', blurb: `Lost his license in '09. Never lost a patient who paid.` }
};

/*
Event definition schema (interpreted by server/game/events.js):
{
  id: string, npc: NPCS key | 'crew'   ('crew' = a random eligible crew member speaks; available as {crew} in text)
  weight: number (relative pick chance), minRank: number (rank index),
  when?: { heatMin?, heatMax?, role?: roleId (player must own an idle member of this role), minCrew?,
           lowLoyalty?: true (some member has loyalty < 30; that member becomes the {crew} target),
           cashMin?: base amount (× rankScale) }
  title: string, text: string        Tokens: {player} {crew} {city} {amount} (first option's cost, formatted)
  options: [{
    id: string, label: string, hint?: string (short consequence teaser shown under the button),
    cost?: base dollars (× rankScale), paid when chosen; option disabled if unaffordable,
    requires?: { role?: roleId }     option disabled unless the player has an idle member of that role,
    outcomes: [{ chance: 0..1 (weights, normalized), text: string,
                 effects?: { cash?: base $ (× rankScale, + or -), heat?: abs points, respect?: base (× rankScale),
                             loyalty?: all crew ±, crewLoyalty?: target ±, crewWageMult?: multiply target wage,
                             removeCrew?: true (target leaves), hurtCrew?: minutes (target unavailable),
                             jail?: seconds, layLow?: minutes,
                             buff?: { kind: 'payout', value: 0.5, cat?: categoryId, uses: 1, label: string },
                             news?: string (posted to The Wire; tokens allowed) } }],
    boost?: { role: roleId, per: 0.1 }   first outcome's chance +per for each idle member of role (max 0.95)
  }]
}

Writing notes (how the engine actually behaves; keep these in mind when adding events):
- rankScale = 2^rankIndex (0 Street Rat, 1 Runner, 2 Hustler, 3 Associate, 4 Soldier, 5 Enforcer, 6 Capo,
  7 Underboss, 8 Boss, 9 Don, 10 Godfather, 11 Kingpin). Size base costs to the event's minRank: one good job
  is worth roughly 150 base at rank 0, 800 at rank 2, 3,000 at rank 5, 12,000 at rank 8, 20,000+ at rank 10.
- {amount} is the cost of the FIRST option that has a cost (or the first cash effect if none do), so the
  option the text quotes must come first among the costed options.
- Any {crew} token or crew-target effect makes the event need a crew member: the lowest-loyalty member for
  `lowLoyalty`, an idle member of `when.role`, otherwise a random idle one. Player and crew genders are
  unknown, so text never uses he/she for them.
- `requires` is not shown to the player while the option is enabled, so role-gated labels name the role.
- Every event keeps at least one free option without `requires`, so nobody is ever stuck.
- Buff labels are shown verbatim (no tokens). The first outcome is the one `boost` improves.
*/
export const EVENTS = [
  // ───────────── Street Rat (0) ─────────────
  {
    id: 'friendly_visit', npc: 'detective', weight: 10, minRank: 0, when: { heatMin: 25 },
    title: 'A Friendly Visit',
    text: 'Detective Calloway leans on the hood of your car and lights a cigarette she has no intention of finishing. "Lot of money moving through this neighborhood, {player}. Be a shame if somebody downtown took an interest."',
    options: [
      { id: 'pay', label: 'Slip her an envelope', hint: 'Heat cools', cost: 400,
        outcomes: [{ chance: 1, text: 'The envelope vanishes into her trench coat with a "Drive safe." Somewhere downtown, a file gets a little thinner.', effects: { heat: -15 } }] },
      { id: 'bluff', label: '"I run a laundromat, Detective."', hint: 'Bluff it out',
        outcomes: [
          { chance: 0.5, text: 'She almost smiles, flicks the cigarette into the gutter and walks. The corner kids saw you stare down a cop.', effects: { respect: 5 } },
          { chance: 0.5, text: 'She writes down your plate number: slowly, and out loud.', effects: { heat: 12 } }
        ] },
      { id: 'muscle', label: 'Have your Muscle walk her to her car', hint: 'Bold, could backfire', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.55, text: 'She gets the message and finds another neighborhood to haunt. The street noticed.', effects: { heat: -8, respect: 12 } },
          { chance: 0.45, text: 'Leaning on a cop is bold. By sundown an unmarked car is idling across from your door.', effects: { heat: 20 } }
        ] }
    ]
  },
  {
    id: 'corner_toll', npc: 'officer', weight: 9, minRank: 0,
    title: 'The Corner Toll',
    text: `Officer Kowalski strolls up while you are counting small bills. He doesn't reach for his cuffs. He reaches for his notebook, opens it, and waits. "Three kids, {player}. Braces don't pay for themselves."`,
    options: [
      { id: 'pay', label: 'Fold a bill into his notebook', hint: 'Heat cools', cost: 150,
        outcomes: [{ chance: 1, text: 'He closes the notebook like a hymnal and swears he never saw you. He means it, until next week.', effects: { heat: -10 } }] },
      { id: 'weekly', label: 'Put him on a weekly envelope', hint: 'Street jobs pay double', cost: 350,
        outcomes: [{ chance: 1, text: 'Every Friday, an envelope. In return your corners go quiet on his radio, and your street work breathes easier.', effects: { heat: -5, buff: { kind: 'payout', value: 1, cat: 'street', uses: 3, label: `Kowalski's blind eye` } } }] },
      { id: 'refuse', label: 'Tell him to walk his beat', hint: 'Respect, and heat',
        outcomes: [
          { chance: 0.5, text: 'He writes you a ticket for loitering, then another one for attitude. The kids on the corner loved every second.', effects: { heat: 6, respect: 5 } },
          { chance: 0.5, text: '"Your call," he says, and walks off whistling. By morning a cruiser is parked on your best corner.', effects: { heat: 12, respect: 5 } }
        ] }
    ]
  },
  {
    id: 'last_call', npc: 'bartender', weight: 8, minRank: 0,
    title: 'Last Call Confessions',
    text: `Rosa Delgado polishes a glass that was clean ten minutes ago. "A man drank too much in booth four last night and told the whole room where he keeps things. Information isn't whiskey, {player}. It doesn't get better with age."`,
    options: [
      { id: 'buy', label: 'Pay for the whisper', hint: 'Next job pays more', cost: 150,
        outcomes: [{ chance: 1, text: 'She slides a cocktail napkin across the bar: an address, a time, a door that will be unlocked. Your next job pays a lot better.', effects: { buff: { kind: 'payout', value: 0.75, uses: 1, label: `Rosa's whisper` } } }] },
      { id: 'round', label: 'Buy the whole room a round', hint: 'Make friends', cost: 60,
        outcomes: [{ chance: 1, text: 'Nobody tells you anything useful, but by closing time fifty people know your name and like the sound of it.', effects: { respect: 8 } }] },
      { id: 'ask', label: 'Ask what she has heard about you', hint: 'Free, maybe useful',
        outcomes: [
          { chance: 0.6, text: '"Calloway was in here asking about you." You change your routes for a few days, and it helps.', effects: { heat: -5 } },
          { chance: 0.4, text: '"Nothing about you yet," she says, with a smile that is neither entirely true nor entirely free.' }
        ] }
    ]
  },
  {
    id: 'cousin_handbags', npc: 'cousin', weight: 7, minRank: 0,
    title: 'Cousin Tony Has a Sure Thing',
    text: 'Cousin Tony bursts in wearing a shirt that should be illegal. "Two hundred designer handbags, {player}. Real leather, practically. I need {amount} for the truck and we triple it by Sunday. Family, right?"',
    options: [
      { id: 'back', label: 'Back the scheme', hint: 'Gamble', cost: 200,
        outcomes: [
          { chance: 0.35, text: 'Against all reason, the bags sell. Tony hands you a fat envelope and a look that says he will never let you forget it.', effects: { cash: 650 } },
          { chance: 0.45, text: `The bags are vinyl, the buyer was the seller's brother-in-law, and your money is gone. Tony calls it a learning experience.` },
          { chance: 0.2, text: 'The truck was stolen from a man who reported it. Tony gave the police your name as a character reference.', effects: { heat: 12 } }
        ] },
      { id: 'books', label: 'Have your Bookkeeper read the paperwork', hint: 'Find the real money', requires: { role: 'accountant' },
        outcomes: [{ chance: 1, text: 'Your bookkeeper laughs at the paperwork for a full minute, then finds the one real asset in it: the truck. It sells for parts.', effects: { cash: 250 } }] },
      { id: 'lunch', label: 'Give him lunch money and a hug', hint: 'Keeps the peace', cost: 50,
        outcomes: [{ chance: 1, text: 'Tony kisses both your cheeks and leaves whistling. The crew finds it hilarious, and morale improves.', effects: { loyalty: 4 } }] },
      { id: 'out', label: 'Throw him out',
        outcomes: [{ chance: 1, text: 'You toss Tony out by his terrible collar. Somewhere across town, your aunt is already dialing.', effects: { respect: 3 } }] }
    ]
  },
  {
    id: 'walkout', npc: 'crew', weight: 25, minRank: 0, when: { lowLoyalty: true },
    title: 'One Reason to Stay',
    text: '{crew} drops the keys on your table and does not sit down. "I run your errands, I take your heat, and I get paid in promises. Give me one good reason to stay."',
    options: [
      { id: 'cash', label: 'Put cash on the table', hint: 'Buys loyalty back', cost: 250,
        outcomes: [{ chance: 1, text: '{crew} counts it twice, slowly, and pockets it with a nod. The keys go back on the hook.', effects: { crewLoyalty: 35 } }] },
      { id: 'cut', label: 'Offer a bigger cut', hint: 'Wage +25% for good',
        outcomes: [{ chance: 1, text: 'You shake on it, and {crew} holds your hand a beat too long. In this business, that is a contract.', effects: { crewWageMult: 1.25, crewLoyalty: 25 } }] },
      { id: 'speech', label: 'Remind them what family means', hint: 'Words are cheap',
        outcomes: [
          { chance: 0.45, text: 'Something you said lands. {crew} stares at the floor for a long moment, then picks the keys back up.', effects: { crewLoyalty: 15 } },
          { chance: 0.55, text: '{crew} has heard that speech before, from better liars. The door closes softly, which is worse than a slam.', effects: { removeCrew: true } }
        ] },
      { id: 'door', label: 'Hold the door open', hint: 'Let them walk',
        outcomes: [{ chance: 1, text: '{crew} walks out into the rain without looking back. The rest of the crew saw that you do not beg.', effects: { removeCrew: true, respect: 5, loyalty: -3 } }] }
    ]
  },

  // ───────────── Runner (1) ─────────────
  {
    id: 'kitchen_table', npc: 'doctor', weight: 7, minRank: 1, when: { minCrew: 1 },
    title: 'Kitchen-Table Surgery',
    text: `Doc Amsel scrubs up at the kitchen sink while {crew} sits very still on the oilcloth, pressing a towel that used to be white. "Somebody's knife, somebody's alley. I can do this properly, or I can do it fast."`,
    options: [
      { id: 'proper', label: 'Do it properly', hint: 'Quick recovery', cost: 300,
        outcomes: [{ chance: 1, text: 'Thirty neat stitches and the good antibiotics. {crew} is back on the street in no time, and will not forget who paid.', effects: { hurtCrew: 20, crewLoyalty: 12 } }] },
      { id: 'fast', label: 'Do it fast and cheap', hint: 'Gamble on stitches', cost: 100,
        outcomes: [
          { chance: 0.6, text: 'Fast, ugly, and it holds. {crew} will be sore for a while.', effects: { hurtCrew: 45 } },
          { chance: 0.4, text: 'The stitches pop on the stairs. Back on the table, twice the time, and {crew} remembers who chose cheap.', effects: { hurtCrew: 120, crewLoyalty: -10 } }
        ] },
      { id: 'tough', label: 'Rum, a towel and a pep talk', hint: 'Free, slow, resented',
        outcomes: [{ chance: 1, text: 'A bottle of rum, a dish towel and a pep talk. {crew} survives the night, barely, and is useless for hours.', effects: { hurtCrew: 180, crewLoyalty: -15 } }] }
    ]
  },
  {
    id: 'raise_request', npc: 'crew', weight: 8, minRank: 1, when: { minCrew: 2 },
    title: 'A Word About Money',
    text: `{crew} is waiting in your doorway, hat in hand, which is never a good sign. "Boss, I've been carrying this crew and everybody knows it. I want what I'm worth."`,
    options: [
      { id: 'raise', label: 'Give the raise', hint: 'Wage +20% for good',
        outcomes: [{ chance: 1, text: 'You shake on it. {crew} walks out two inches taller and twenty percent more expensive.', effects: { crewWageMult: 1.2, crewLoyalty: 25 } }] },
      { id: 'bonus', label: 'A one-time bonus, no raise', hint: 'Cash, not wages', cost: 150,
        outcomes: [
          { chance: 0.7, text: '{crew} takes the envelope and the point: bonuses are earned, not owed.', effects: { crewLoyalty: 20 } },
          { chance: 0.3, text: '{crew} takes the money. The look says this conversation is not over.', effects: { crewLoyalty: 8 } }
        ] },
      { id: 'earn', label: '"Earn it first."', hint: 'Free, risky',
        outcomes: [
          { chance: 0.35, text: '"Fair enough." {crew} nods and goes back to work, hungrier than before.', effects: { crewLoyalty: 5 } },
          { chance: 0.4, text: '{crew} says nothing at all. That silence is going to cost you later.', effects: { crewLoyalty: -10 } },
          { chance: 0.25, text: '"Sure, boss." {crew} says it in the tone people use right before they start talking to detectives.', effects: { crewLoyalty: -20 } }
        ] }
    ]
  },

  // ───────────── Hustler (2) ─────────────
  {
    id: 'hot_product', npc: 'fence', weight: 8, minRank: 2,
    title: 'Fell Off a Truck',
    text: '"A whole load of product fell off a truck, if you follow me." Nico grins, and the gold tooth catches the streetlight. "Half price, cash only, today only. Your next narcotics deal pays double. Interested?"',
    options: [
      { id: 'buy', label: 'Buy the load', hint: 'Next drug job ×2', cost: 500,
        outcomes: [{ chance: 1, text: 'The crates go into your back room under a tarp. Your dealers are going to have a very good night.', effects: { buff: { kind: 'payout', value: 1, cat: 'drugs', uses: 1, label: 'Discount product' } } }] },
      { id: 'haggle', label: 'Haggle him down', hint: 'Dealers help', boost: { role: 'dealer', per: 0.1 },
        outcomes: [
          { chance: 0.5, text: `"You're killing me." He takes your offer anyway, and the crates are yours for a song.`, effects: { cash: -250, buff: { kind: 'payout', value: 1, cat: 'drugs', uses: 1, label: 'Discount product' } } },
          { chance: 0.5, text: 'Nico shrugs and sells it to the Vescaris instead. Now the competition is having the good night.', effects: { respect: -5 } }
        ] },
      { id: 'snitch', label: 'Sell Nico out to Calloway', hint: 'Heat drops, name suffers',
        outcomes: [{ chance: 1, text: 'Calloway picks Nico up within the hour and owes you one. Nico will be out by Friday, and he will work out who called.', effects: { heat: -15, respect: -10 } }] },
      { id: 'pass', label: 'Pass',
        outcomes: [{ chance: 1, text: '"Your loss, friend." He tips an imaginary hat and is gone before you finish shrugging.' }] }
    ]
  },
  {
    id: 'vescari_tax', npc: 'rival', weight: 7, minRank: 2, when: { cashMin: 800 },
    title: 'The Vescari Tax',
    text: `Two of Don Vescari's men fill your doorway like a bad forecast. The taller one hands you a cream envelope: a single rose and a number, {amount}. "This neighborhood has always paid the Don. He sees no reason for that to change."`,
    options: [
      { id: 'pay', label: 'Pay the tribute', hint: 'Peace, for a price', cost: 800,
        outcomes: [{ chance: 1, text: 'The money goes into a Vescari pocket and the rose goes into your trash. The cops leave the block alone for a while, but the neighborhood saw you pay.', effects: { heat: -8, respect: -8 } }] },
      { id: 'half', label: 'Pay half, with a smile', hint: 'Coin flip', cost: 400,
        outcomes: [
          { chance: 0.5, text: 'The tall one shrugs: the Don is a patient man. He is not, but today he will be.' },
          { chance: 0.5, text: 'The Don does not haggle. His men take the half, then empty your register on the way out for the insult.', effects: { cash: -600, respect: -5 } }
        ] },
      { id: 'refuse', label: 'Send the rose back', hint: 'Defiance has a price',
        outcomes: [
          { chance: 0.5, text: `Vescari's men leave without a word. By nightfall the whole street knows you told the Don no.`, effects: { respect: 20, heat: 5 } },
          { chance: 0.5, text: 'That night your back room catches fire; somebody brought gasoline and a grudge. The street still respects the answer.', effects: { cash: -1200, respect: 5, heat: 5 } }
        ] },
      { id: 'muscle', label: 'Let your Muscle answer for you', hint: 'Loud, respected', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.55, text: `Your muscle sends the Don's men home holding their hats and what is left of their dignity. Word gets around fast.`, effects: { respect: 30, heat: 10 } },
          { chance: 0.45, text: 'A brawl on the sidewalk, a broken window, sirens. Nobody wins, but everybody gets noticed.', effects: { respect: 10, heat: 18 } }
        ] }
    ]
  },
  {
    id: 'front_page', npc: 'reporter', weight: 7, minRank: 2,
    title: 'Front Page',
    text: 'Lena Price falls into step beside you on the sidewalk, notebook open, a photographer two paces behind. "The Herald is running a piece on who really runs the {city} waterfront, {player}. Care to comment, or should I just print what the cops told me?"',
    options: [
      { id: 'quote', label: 'Give her a quote', hint: 'Fame cuts both ways',
        outcomes: [
          { chance: 0.5, text: 'You give her a line so good they print it in bold. The street loves it, and so does the precinct.', effects: { respect: 15, heat: 10, news: '{player} to the Herald: "I am a small businessperson." {city} laughed, nervously.' } },
          { chance: 0.5, text: 'Page six, below the fold: "Local entrepreneur denies everything." Your crew pins it to the wall anyway.', effects: { respect: 8, heat: 5 } }
        ] },
      { id: 'spike', label: 'Pay the editor to spike it', hint: 'Story dies', cost: 600,
        outcomes: [{ chance: 1, text: 'The story runs as a recipe for clam chowder. Lena Price mails you a postcard: "I am patient."', effects: { heat: -10 } }] },
      { id: 'rival', label: 'Feed her the Vescaris instead', hint: 'Rival takes the heat',
        outcomes: [
          { chance: 0.6, text: 'Your tip makes the front page. The Vescaris spend a week ducking cameras, and you spend it working.', effects: { heat: -12, respect: 6, news: `HERALD EXCLUSIVE: Inside the Vescari family's waterfront rackets. The source? "A concerned local businessperson."` } },
          { chance: 0.4, text: 'Lena checks your story, finds your fingerprints all over it, and adds a paragraph about you.', effects: { heat: 8, respect: -5 } }
        ] },
      { id: 'books', label: 'Let your Bookkeeper show her the books', hint: 'Bore her to tears', requires: { role: 'accountant' },
        outcomes: [{ chance: 1, text: 'Six hours of spreadsheets later, Lena Price leaves convinced you are the dullest legitimate business in {city}. The story dies of natural causes.', effects: { heat: -15, respect: 4 } }] }
    ]
  },
  {
    id: 'uncles_book', npc: 'consigliere', weight: 6, minRank: 2,
    title: `Your Uncle's Little Black Book`,
    text: 'Ferro sets a worn black notebook on the table. "Your uncle lent money to half the shopkeepers on Saltmarket Street. They stopped paying the day of his funeral. They assume you are too young to remember. Are you?"',
    options: [
      { id: 'collect', label: 'Send your Muscle to collect tonight', hint: 'Fast cash, loud', requires: { role: 'muscle' },
        outcomes: [
          { chance: 0.75, text: 'Your muscle makes the rounds before midnight. Every debt is paid in full, with interest and an apology.', effects: { cash: 700, heat: 8 } },
          { chance: 0.25, text: 'Most of them pay, but one calls the police and then the Herald. You still come out ahead.', effects: { cash: 450, heat: 16 } }
        ] },
      { id: 'polite', label: 'Make the rounds yourself, politely', hint: 'Rackets pay more',
        outcomes: [{ chance: 1, text: 'An espresso here, a handshake there. The shopkeepers remember the family, and your rackets will run smoother for it.', effects: { buff: { kind: 'payout', value: 0.5, cat: 'rackets', uses: 3, label: `Uncle's old book` } } }] },
      { id: 'burn', label: 'Burn the book', hint: 'Win the street',
        outcomes: [{ chance: 1, text: 'The notebook goes into the stove, and by morning the whole street knows the new boss forgave the old debts. Gratitude is a kind of protection too.', effects: { respect: 15, heat: -5 } }] }
    ]
  },
  {
    id: 'rat_in_walls', npc: 'consigliere', weight: 25, minRank: 2, when: { lowLoyalty: true },
    title: 'A Rat in the Walls',
    text: `Ferro closes the door before he speaks, which is how you know it is bad. "{crew} was seen getting out of Detective Calloway's car on Dock Street. Twice. In my experience, the third time is a subpoena."`,
    options: [
      { id: 'buy', label: 'Pay for a change of heart', hint: 'Expensive trust', cost: 400,
        outcomes: [{ chance: 1, text: 'An envelope, a long talk and a longer silence. {crew} swears it was nothing, and either way it stops.', effects: { crewLoyalty: 40 } }] },
      { id: 'feed', label: 'Feed the rat a false story', hint: 'Turn it around',
        outcomes: [
          { chance: 0.55, text: `The police raid an empty warehouse on your rat's tip. Calloway looks foolish, your file looks thin, and {crew} looks very nervous.`, effects: { heat: -20, respect: 8 } },
          { chance: 0.45, text: 'Calloway smells the setup. {crew} vanishes into protective custody, and your name goes into the file in capital letters.', effects: { heat: 15, removeCrew: true } }
        ] },
      { id: 'cut', label: 'Put the rat on a bus', hint: 'Clean break',
        outcomes: [{ chance: 1, text: 'Ferro handles it with the calm of a man folding laundry. {crew} leaves on the morning bus with a one-way ticket and some excellent advice.', effects: { removeCrew: true, loyalty: 5 } }] },
      { id: 'example', label: 'Have your Muscle make an example', hint: 'Fear works. Loudly.', requires: { role: 'muscle' },
        outcomes: [{ chance: 1, text: 'Your muscle walks {crew} to the end of the pier and explains things at length. Nobody else will be chatting with detectives for a while.', effects: { removeCrew: true, loyalty: 10, respect: 12, heat: 8 } }] }
    ]
  },

  // ───────────── Associate (3) ─────────────
  {
    id: 'new_recipe', npc: 'crew', weight: 8, minRank: 3, when: { role: 'cook' },
    title: 'The Chemist Has a Theory',
    text: '{crew} has drawn something complicated on the back of a takeout menu. "Better glassware, cleaner reagents, and the product sells itself at twice the price. I need {amount} and a little faith."',
    options: [
      { id: 'fund', label: 'Fund the new recipe', hint: 'Drug jobs pay more', cost: 900,
        outcomes: [
          { chance: 0.75, text: 'The new batch comes out so pure the buyers get suspicious. Then they get in line.', effects: { crewLoyalty: 10, buff: { kind: 'payout', value: 0.75, cat: 'drugs', uses: 2, label: 'The new recipe' } } },
          { chance: 0.25, text: 'Something hisses, then something pops. The fire department asks a lot of questions about your "candle business," and {crew} is off the line for an hour.', effects: { hurtCrew: 60, heat: 12 } }
        ] },
      { id: 'cheap', label: 'Fund it on a shoestring', hint: 'Cheaper, riskier', cost: 400,
        outcomes: [
          { chance: 0.5, text: 'Secondhand glassware, but it works. The batch is good, not great.', effects: { buff: { kind: 'payout', value: 0.4, cat: 'drugs', uses: 2, label: 'Shoestring recipe' } } },
          { chance: 0.5, text: 'The cheap glassware cracks halfway through. {crew} saves the lab, but not the batch, and not the mood.', effects: { crewLoyalty: -5 } }
        ] },
      { id: 'no', label: 'Stick to the old recipe', hint: 'Chemist sulks',
        outcomes: [{ chance: 1, text: '{crew} folds up the menu and mutters something about mediocrity. The sulking lasts a week.', effects: { crewLoyalty: -8 } }] }
    ]
  },
  {
    id: 'pier_nine', npc: 'fence', weight: 7, minRank: 3,
    title: 'The Pier Nine Miscount',
    text: `"Customs miscounted a container on Pier Nine," Nico says around his toothpick. "Thirty crates the government doesn't know it owns. I have the manifest. You have money. See how this works?"`,
    options: [
      { id: 'buy', label: 'Buy the manifest', hint: 'Arms deals pay more', cost: 1000,
        outcomes: [{ chance: 1, text: 'The crates move to your warehouse under a tarp marked MACHINE PARTS. Your next arms deals are pure margin.', effects: { buff: { kind: 'payout', value: 0.75, cat: 'arms', uses: 2, label: 'Pier Nine crates' } } }] },
      { id: 'gunrunner', label: 'Send your Gunrunner to look first', hint: 'Free, if it works', requires: { role: 'gunrunner' },
        boost: { role: 'gunrunner', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'Your gunrunner checks the crates, then drives off with the best six before Nico has finished his sales pitch.', effects: { respect: 8, buff: { kind: 'payout', value: 1, cat: 'arms', uses: 1, label: 'Lifted crates' } } },
          { chance: 0.4, text: 'A customs officer is doing a recount when your gunrunner arrives. Nobody is arrested, but everybody is photographed.', effects: { heat: 12 } }
        ] },
      { id: 'pass', label: 'Not today, Nico',
        outcomes: [{ chance: 1, text: '"Thursday, then." Nico has said that word to everyone in {city}, and somehow it still works.' }] }
    ]
  },
  {
    id: 'wants_a_name', npc: 'detective', weight: 14, minRank: 3, when: { heatMin: 50, minCrew: 1 },
    title: 'Calloway Wants a Name',
    text: `Detective Calloway drops a photograph on your table: you, a parking garage, a duffel bag. "My captain wants an arrest this month, {player}. Give me a name and this picture gets lost. Don't, and I start with yours."`,
    options: [
      { id: 'crew', label: 'Give her {crew}', hint: 'Sacrifice a soldier',
        outcomes: [{ chance: 1, text: 'Calloway pockets the photograph, and {crew} is picked up by morning. The rest of the crew starts counting the exits.', effects: { removeCrew: true, heat: -30, loyalty: -12 } }] },
      { id: 'rival', label: 'Give her a Vescari runner', hint: 'Let the rival pay',
        outcomes: [
          { chance: 0.6, text: 'The Vescaris lose a runner and never work out why, and Calloway gets her arrest. Everybody wins, except the runner.', effects: { heat: -20 } },
          { chance: 0.4, text: 'The runner bargains his way out by talking about you instead. Calloway thanks you for the double helping.', effects: { heat: 10 } }
        ] },
      { id: 'buy', label: 'Buy the photograph', hint: 'Heat drops', cost: 1000,
        outcomes: [{ chance: 1, text: 'The photograph burns in your ashtray. Calloway kept the negative, of course.', effects: { heat: -25 } }] },
      { id: 'dare', label: 'Tell her to start with you', hint: 'Respect, and heat',
        outcomes: [{ chance: 1, text: '"Have it your way." She leaves the photograph on the table: a gift and a threat, which with Calloway are the same thing.', effects: { respect: 12, heat: 15 } }] }
    ]
  },
  {
    id: 'gray_sedan', npc: 'fed', weight: 20, minRank: 3, when: { heatMin: 75 },
    title: 'The Gray Sedan',
    text: 'A gray sedan has been parked across from your door for three days. The man inside drinks coffee from a thermos and does not pretend to read the paper. Special Agent Hale wants you to know he is there.',
    options: [
      { id: 'dark', label: 'Go dark and lay low', hint: 'No jobs, heat falls',
        outcomes: [{ chance: 1, text: 'You pull the shutters, cancel everything and play a lot of solitaire. On the fourth morning the sedan is gone.', effects: { layLow: 15, heat: -15 } }] },
      { id: 'coffee', label: 'Bring him a fresh coffee', hint: 'Pure nerve',
        outcomes: [
          { chance: 0.45, text: 'Hale takes the cup, raises it to you, and drives away. Your crew tells the story for a month.', effects: { respect: 15, heat: -5 } },
          { chance: 0.55, text: 'Hale photographs you handing him the cup. "Thanks for the file."', effects: { heat: 10 } }
        ] },
      { id: 'lawyer', label: 'Have your Lawyer cry harassment', hint: 'Paper beats a badge', requires: { role: 'lawyer' },
        outcomes: [{ chance: 1, text: 'Your lawyer files forty pages about civil liberties. The sedan is reassigned to a parking lot in another state.', effects: { heat: -25 } }] },
      { id: 'bribe', label: 'Try to buy a federal agent', hint: 'All or nothing', cost: 1200,
        outcomes: [
          { chance: 0.4, text: 'It turns out Hale has a boss, and the boss has a boat payment. The surveillance ends, and so does the whole investigation.', effects: { heat: -50 } },
          { chance: 0.6, text: 'Hale does not take envelopes; he takes evidence. You spend a long afternoon explaining yourself downtown.', effects: { heat: 10, jail: 180 } }
        ] }
    ]
  },

  // ───────────── Soldier (4) ─────────────
  {
    id: 'cab_fare', npc: 'crew', weight: 7, minRank: 4, when: { role: 'driver' },
    title: 'A Fare Worth Remembering',
    text: `{crew} has been moonlighting in a borrowed cab. Last night's fare: a very drunk security consultant who would not stop talking about vault timers and shift changes. "I wrote it all down, boss. Every word. What's it worth to you?"`,
    options: [
      { id: 'pay', label: 'Pay for the notes', hint: 'Heists pay more', cost: 400,
        outcomes: [{ chance: 1, text: 'Three pages of shaky handwriting, all of it gold. {crew} grins all the way to the bank you are about to rob.', effects: { crewLoyalty: 10, buff: { kind: 'payout', value: 0.5, cat: 'heists', uses: 2, label: 'Cab-ride intel' } } }] },
      { id: 'take', label: 'Take the notes. Crew work is crew work.', hint: 'Free, but cold',
        outcomes: [{ chance: 1, text: '{crew} hands over the notebook without a word. The silence costs more than the notes would have.', effects: { crewLoyalty: -15, buff: { kind: 'payout', value: 0.5, cat: 'heists', uses: 2, label: 'Cab-ride intel' } } }] },
      { id: 'hacker', label: 'Have your Hacker check the timers', hint: 'Verified, and better', requires: { role: 'hacker' },
        outcomes: [{ chance: 1, text: `Your hacker checks the timers against the alarm company's own logs, and every word holds up. {crew} gets a cut of the profits.`, effects: { crewLoyalty: 8, buff: { kind: 'payout', value: 0.8, cat: 'heists', uses: 2, label: 'Verified vault intel' } } }] }
    ]
  },
  {
    id: 'payphone_warning', npc: 'captain', weight: 20, minRank: 4, when: { heatMin: 75 },
    title: 'A Call from a Payphone',
    text: `Captain Dolan never calls from his own phone. "There's a warrant on my desk with your address on it, {player}. Executes at dawn. Now, paperwork goes missing all the time in a busy precinct. But missing paperwork is expensive."`,
    options: [
      { id: 'pay', label: 'Pay him to lose it', hint: 'Big heat drop', cost: 1500,
        outcomes: [{ chance: 1, text: 'The warrant slips behind a filing cabinet, where it will be found again in about forty years.', effects: { heat: -35 } }] },
      { id: 'move', label: 'Have your Wheelman clear the place out', hint: 'Gone by dawn', requires: { role: 'driver' },
        outcomes: [{ chance: 1, text: 'Your wheelman moves everything that matters across the river in two trips. At dawn the police kick in the door of an empty room and a mop.', effects: { layLow: 10, heat: -20 } }] },
      { id: 'lawyer', label: 'Have your Lawyer challenge the warrant', hint: 'Find the typo', requires: { role: 'lawyer' },
        outcomes: [{ chance: 1, text: '"Wrong apartment number," says your lawyer, holding up the warrant like a winning ticket. The judge agrees, grudgingly.', effects: { heat: -25 } }] },
      { id: 'pray', label: 'Sit tight and hope he is bluffing', hint: 'Free, dangerous',
        outcomes: [
          { chance: 0.5, text: 'Nobody comes; maybe Dolan was bluffing, maybe the judge went golfing. You do not sleep either way.', effects: { heat: -5 } },
          { chance: 0.5, text: 'They come at dawn, exactly as promised, and they leave with your cash in evidence bags. Dolan did warn you.', effects: { jail: 240, cash: -800, heat: -10 } }
        ] }
    ]
  },
  {
    id: 'cousin_horse', npc: 'cousin', weight: 6, minRank: 4,
    title: 'Cousin Tony Bought a Horse',
    text: 'Cousin Tony is on the phone, breathing hard. "Her name is Midnight Ledger, she runs like the devil owes her money, and the race is fixed, {player}. Fixed! I need {amount} to get you in. When have I ever been wrong?" You could make a list.',
    options: [
      { id: 'bet', label: 'Put money on the horse', hint: 'Long odds', cost: 1500,
        outcomes: [
          { chance: 0.3, text: 'Midnight Ledger wins by a nose at thirty to one. Tony cries while you count.', effects: { cash: 5000, respect: 10, news: 'Long shot Midnight Ledger takes the Carmine Stakes at thirty to one. The stewards are "reviewing the tape." Word is {player} cashed big.' } },
          { chance: 0.5, text: 'Midnight Ledger runs like the devil, all right: in the wrong direction. Tony blames the jockey, the weather and the moon.' },
          { chance: 0.2, text: 'The race was fixed, all right, by the Vescaris, and somebody tipped off the stewards. Your name is on a betting slip in an evidence bag.', effects: { heat: 15 } }
        ] },
      { id: 'books', label: 'Have your Bookkeeper lay off the bets', hint: 'Win either way', requires: { role: 'accountant' },
        outcomes: [{ chance: 1, text: `Your bookkeeper spreads Tony's bets across six bookies so the family profits whichever horse wins. Tony will never understand how.`, effects: { cash: 900 } }] },
      { id: 'hang', label: 'Hang up on Tony',
        outcomes: [{ chance: 1, text: 'The phone rings for an hour and you let it. Your aunt calls next.' }] }
    ]
  },

  // ───────────── Enforcer (5) ─────────────
  {
    id: 'charity_gala', npc: 'mayor', weight: 7, minRank: 5,
    title: `The Mayor's Charity Gala`,
    text: `An embossed invitation: Mayor Charles Whitlock requests the pleasure of your company at the Children's Hospital Gala. Black tie. Suggested donation, {amount}. Half the police brass in {city} will be there, drinking champagne they did not pay for.`,
    options: [
      { id: 'donate', label: 'Make the suggested donation', hint: 'Heat cools', cost: 800,
        outcomes: [{ chance: 1, text: 'A polite check, a polite photograph with the Mayor. Two captains shake your hand and do not wipe it afterward.', effects: { heat: -10, respect: 8 } }] },
      { id: 'big', label: 'Write the biggest check in the room', hint: 'Heat falls, name rises', cost: 3000,
        outcomes: [{ chance: 1, text: 'The Mayor calls you a pillar of the community into a microphone, and three detectives in the front row have to applaud.', effects: { heat: -25, respect: 20, news: `{player} wrote the largest check at the Mayor's charity gala. The Mayor called it "civic leadership." Several detectives called it something else.` } }] },
      { id: 'books', label: 'Send your Bookkeeper to work the room', hint: 'Contracts change hands', cost: 1000, requires: { role: 'accountant' },
        outcomes: [{ chance: 1, text: 'Your bookkeeper spends the evening beside the city comptroller. By dessert, two city contracts have quietly changed hands.', effects: { heat: -5, buff: { kind: 'payout', value: 0.75, cat: 'rackets', uses: 2, label: 'City contracts' } } }] },
      { id: 'skip', label: 'Skip it',
        outcomes: [{ chance: 1, text: 'The Sunday paper shows every important person in {city} in black tie. You are not one of them.', effects: { respect: -10 } }] }
    ]
  },
  {
    id: 'precinct_files', npc: 'crew', weight: 7, minRank: 5, when: { role: 'hacker' },
    title: 'Inside the Precinct',
    text: `{crew} turns the laptop around. On the screen: the 5th Precinct's case files, all of them, including a thick folder with your name on the tab. "I can edit, delete or sell. Your call, boss. Quickly, please."`,
    options: [
      { id: 'wipe', label: 'Wipe your file', hint: 'Heat drops', boost: { role: 'hacker', per: 0.05 },
        outcomes: [
          { chance: 0.8, text: '{crew} deletes three years of police work in three keystrokes. Somewhere downtown, a detective stares at an empty folder.', effects: { heat: -30, crewLoyalty: 5 } },
          { chance: 0.2, text: 'The file deletes, then the backup restores half of it. Still, it is a much thinner folder now.', effects: { heat: -10 } }
        ] },
      { id: 'frame', label: `Swap in a Vescari lieutenant's name`, hint: 'Rival takes the heat',
        outcomes: [{ chance: 1, text: `Your file gets a new name on the tab. The precinct will be busy kicking in the wrong family's doors for a while.`, effects: { heat: -20, respect: 10 } }] },
      { id: 'sell', label: 'Sell the informant list to Nico', hint: 'Big money, big heat',
        outcomes: [{ chance: 1, text: 'Nico pays handsomely for the names of everyone in {city} who talks to the police, and several of them suddenly retire to the country. The precinct is furious.', effects: { cash: 2000, heat: 15 } }] }
    ]
  },

  // ───────────── Capo (6) ─────────────
  {
    id: 'olive_branch', npc: 'rival', weight: 7, minRank: 6,
    title: 'An Olive Branch',
    text: 'Don Vescari does not stand when you enter his social club. He pours two glasses of wine and slides one across the table. "{city} is big enough for two families, {player}. For now. North of the river is mine, south is yours, the docks we share. Drink."',
    options: [
      { id: 'accept', label: 'Drink, and shake on it', hint: 'Truce, steadier money',
        outcomes: [{ chance: 1, text: 'The handshake is dry and firm. For a while your crews stop tripping over each other, and business is good.', effects: { heat: -10, respect: -8, buff: { kind: 'payout', value: 0.3, uses: 3, label: 'Vescari truce' }, news: 'Don Vescari and {player} were seen sharing a bottle of wine. {city} exhales, for now.' } }] },
      { id: 'docks', label: 'Demand the docks as well', hint: 'Triggermen help', boost: { role: 'triggerman', per: 0.15 },
        outcomes: [
          { chance: 0.4, text: `Vescari studies your face for a long time, then laughs: you have your uncle's nerve. The docks are yours.`, effects: { respect: 25, buff: { kind: 'payout', value: 0.5, uses: 3, label: 'The docks' } } },
          { chance: 0.6, text: 'The wine goes untouched. By midnight there are fistfights on three piers and sirens on all of them.', effects: { heat: 15, respect: 5 } }
        ] },
      { id: 'refuse', label: 'Leave the wine untouched', hint: 'Respect, and enemies',
        outcomes: [{ chance: 1, text: 'You walk out without a word. By morning every crew in {city} knows you turned the Don down at his own table.', effects: { respect: 15, heat: 10, news: `{player} walked out on Don Vescari's peace offer. The bookmakers are taking bets on how long that lasts.` } }] }
    ]
  },
  {
    id: 'agents_offer', npc: 'fed', weight: 25, minRank: 6, when: { heatMin: 90 },
    title: `The Agent's Offer`,
    text: `Special Agent Hale slides into your booth uninvited and sets a tape recorder on the table without switching it on. "I don't want you, {player}. I want Vescari. Give me something a grand jury can use, and the Bureau forgets your address."`,
    options: [
      { id: 'deal', label: 'Give Hale the Vescari ledgers', hint: 'Heat vanishes. Mostly.',
        outcomes: [
          { chance: 0.7, text: 'Hale gets his grand jury, Vescari gets subpoenas, and the gray sedans park somewhere else. You sleep, though not well.', effects: { heat: -45, respect: -10 } },
          { chance: 0.3, text: 'It works, but your crew hears about it. Nobody likes working for someone who talks to the FBI, even when it pays.', effects: { heat: -45, respect: -20, loyalty: -15 } }
        ] },
      { id: 'deny', label: '"Vescari? Never heard of him."', hint: 'Respect, no relief',
        outcomes: [{ chance: 1, text: `"Then I'll see you in court." Hale leaves the recorder behind, and it was on the whole time.`, effects: { respect: 20, heat: 5 } }] },
      { id: 'lawyer', label: 'Let your Lawyer do the talking', hint: 'Talk, say nothing', requires: { role: 'lawyer' },
        outcomes: [{ chance: 1, text: 'Your lawyer talks for fifteen minutes and says nothing quotable. Hale leaves with a headache and a blank tape.', effects: { heat: -20 } }] },
      { id: 'vanish', label: 'Disappear for a while', hint: 'Lay low',
        outcomes: [{ chance: 1, text: 'You take a long, unscheduled vacation. Hale keeps the sedan warm, but there is nothing left to watch.', effects: { layLow: 20, heat: -20 } }] }
    ]
  },

  // ───────────── Underboss (7) ─────────────
  {
    id: 'pikes_docket', npc: 'judge', weight: 7, minRank: 7, when: { minCrew: 1 },
    title: `Judge Pike's Docket`,
    text: `{crew} was picked up on an old warrant and is out on bail, and the case has landed on Judge Harlan Pike's docket. Pike invites you to lunch. He orders for both of you and lets the silence explain the rest.`,
    options: [
      { id: 'pay', label: `Contribute to the judge's campaign`, hint: 'Case dismissed', cost: 3000,
        outcomes: [{ chance: 1, text: 'The case is dismissed on a "procedural irregularity." {crew} walks out of court free, and loyal for life.', effects: { crewLoyalty: 25, loyalty: 5, heat: -10 } }] },
      { id: 'lawyer', label: 'Fight it with your Lawyer', hint: 'Lawyers help', requires: { role: 'lawyer' },
        boost: { role: 'lawyer', per: 0.1 },
        outcomes: [
          { chance: 0.65, text: `Your lawyer turns the arresting officer's testimony into confetti, and the verdict is not guilty. Pike looks almost disappointed.`, effects: { crewLoyalty: 15, respect: 10 } },
          { chance: 0.35, text: 'The jury is out for twenty minutes. {crew} takes a plea and a long ride upstate, and you take the lesson.', effects: { removeCrew: true, heat: 5 } }
        ] },
      { id: 'fall', label: 'Let the case run its course', hint: 'Cheap, and remembered',
        outcomes: [{ chance: 1, text: '{crew} does the time without once saying your name. The rest of the crew noticed you never lifted a finger.', effects: { removeCrew: true, heat: -15, loyalty: -10 } }] }
    ]
  },

  // ───────────── Boss (8) ─────────────
  {
    id: 'docks_war', npc: 'rival', weight: 8, minRank: 8,
    title: 'Blood on the Docks',
    text: `One of your trucks burns on the waterfront, a single rose tucked under its wiper blade. Don Vescari's message is not subtle: the city is his, and he is done sharing. Every crew in {city} is waiting to see what you do next.`,
    options: [
      { id: 'hit', label: 'Send your Triggerman to answer', hint: 'War, on your terms', requires: { role: 'triggerman' },
        boost: { role: 'triggerman', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'Three Vescari warehouses go dark in one night, and not one of your people is touched. The street is saying a new name now.', effects: { respect: 50, heat: 20, news: 'The Vescari family lost three warehouses and a great deal of face overnight. On the docks they are saying one name: {player}.' } },
          { chance: 0.4, text: `It turns into a week of burned cars and broken windows. You win on points, {crew} ends up on Doc Amsel's table, and the damages are eye-watering.`, effects: { respect: 20, heat: 25, cash: -3000, hurtCrew: 90 } }
        ] },
      { id: 'hacker', label: 'Have your Hacker empty his accounts', hint: 'Hit his wallet', requires: { role: 'hacker' },
        outcomes: [
          { chance: 0.7, text: 'A Vescari offshore account quietly empties into four of yours. The Don will spend years trying to prove it.', effects: { cash: 4000, respect: 15, heat: 8 } },
          { chance: 0.3, text: `The bank's fraud desk freezes everything, including the trail back to you. The Don knows, and so do the Feds.`, effects: { heat: 20, respect: 5 } }
        ] },
      { id: 'fortify', label: 'Fortify and wait him out', hint: 'Lay low, hold firm',
        outcomes: [{ chance: 1, text: 'You turn the hideout into a fortress and sleep in shifts. Vescari burns through his patience and his money, and your crew comes out of it closer.', effects: { layLow: 20, heat: -15, loyalty: 8 } }] },
      { id: 'pay', label: 'Buy the peace', hint: 'Swallow your pride', cost: 5000,
        outcomes: [{ chance: 1, text: 'A briefcase changes hands in a church parking lot and the war ends. The street remembers who paid whom.', effects: { respect: -25, heat: -10 } }] }
    ]
  },

  // ───────────── Don (9) ─────────────
  {
    id: 'crane_committee', npc: 'senator', weight: 7, minRank: 9,
    title: `The Senator's Committee`,
    text: 'Senator Evelyn Crane receives you in a hotel suite above the harbor, pearls catching the lamplight. "The task force budget comes before my committee on Thursday. I could starve it, {player}. Campaigns are so expensive these days. You understand."',
    options: [
      { id: 'fund', label: 'Fund her re-election', hint: 'Task force starves', cost: 5000,
        outcomes: [{ chance: 1, text: 'The task force loses half its budget to "fiscal responsibility." Agent Hale is reassigned to a field office in a very small town.', effects: { heat: -40, respect: 15 } }] },
      { id: 'leverage', label: 'Have your Hacker find her secrets', hint: 'Leverage, or scandal', requires: { role: 'hacker' },
        boost: { role: 'hacker', per: 0.1 },
        outcomes: [
          { chance: 0.55, text: 'Your hacker finds the second set of books. Crane reads the printout, smiles a very thin smile, and votes the way you tell her to.', effects: { heat: -40, respect: 30 } },
          { chance: 0.45, text: 'Crane sees it coming and calls a press conference first: a crusade against organized crime, starring you.', effects: { heat: 25, news: 'Senator Crane declared war on organized crime this morning. Asked for a name, she offered one: {player}.' } }
        ] },
      { id: 'decline', label: 'Politics bores me', hint: 'Keep your money',
        outcomes: [{ chance: 1, text: 'Crane smiles the smile of someone who just learned your price is zero. The task force gets its money.', effects: { heat: 8 } }] }
    ]
  },

  // ───────────── Godfather (10) ─────────────
  {
    id: 'four_more_years', npc: 'mayor', weight: 7, minRank: 10,
    title: 'Four More Years',
    text: 'Mayor Whitlock is down nine points in the polls and up to his neck in debt. He receives you beneath an oil portrait of himself. "Law and order has been very good to both of us, {player}. I would hate for the next mayor to actually mean it."',
    options: [
      { id: 'bankroll', label: 'Bankroll the campaign', hint: 'City contracts flow', cost: 15000,
        outcomes: [{ chance: 1, text: 'Whitlock wins by a whisker. Permits, contracts and pension funds start flowing through your rackets like water downhill.', effects: { heat: -15, buff: { kind: 'payout', value: 0.5, cat: 'rackets', uses: 3, label: 'City Hall contracts' }, news: 'Mayor Whitlock wins a fourth term on a late surge. His largest donors prefer to remain anonymous.' } }] },
      { id: 'challenger', label: 'Back the reform candidate', hint: 'Long shot', cost: 6000,
        outcomes: [
          { chance: 0.35, text: 'The upset of the decade. The new mayor owes you everything and knows it.', effects: { respect: 40, buff: { kind: 'payout', value: 1, cat: 'rackets', uses: 2, label: 'Reform contracts' }, news: 'Upset in {city}: the reform candidate takes City Hall. Insiders say the reform was financed by {player}.' } },
          { chance: 0.65, text: 'Whitlock wins anyway, and he remembers who backed the other horse. Building inspectors visit every one of your fronts.', effects: { heat: 20, respect: -10 } }
        ] },
      { id: 'flowers', label: 'Send flowers to both campaigns', hint: 'Stay neutral',
        outcomes: [{ chance: 1, text: 'Both campaigns accept the flowers. Neither one sends a thank-you note.' }] }
    ]
  },

  // ───────────── Kingpin (11) ─────────────
  {
    id: 'the_book', npc: 'reporter', weight: 7, minRank: 11,
    title: 'The Red Ledger',
    text: 'Lena Price has a book deal. The galley proof lands on your desk with a note clipped to the cover: "Thought you should read it first." The title, in blood-red letters: THE RED LEDGER. The subtitle: The Rise of {player}.',
    options: [
      { id: 'buy', label: 'Buy the publishing house', hint: 'Kill it quietly', cost: 25000,
        outcomes: [{ chance: 1, text: 'A holding company that does not exist buys the publisher, and THE RED LEDGER is postponed indefinitely. Lena is offered a corner office and declines it.', effects: { heat: -20, respect: 10 } }] },
      { id: 'interview', label: 'Give her an exclusive interview', hint: 'Legend, with heat',
        outcomes: [{ chance: 1, text: 'You talk for six hours and admit to nothing. The book sells a million copies, and every cop in the state reads it on the train.', effects: { respect: 50, heat: 25, news: 'THE RED LEDGER tops the bestseller lists. Its subject, {player}, gave one interview and has not been charged with anything. Yet.' } }] },
      { id: 'rewrite', label: 'Have your Hacker rewrite the manuscript', hint: 'Edit history', requires: { role: 'hacker' },
        outcomes: [{ chance: 1, text: 'Overnight, chapters four through eleven become a heartwarming story about a family-run laundromat. The book flops beautifully.', effects: { heat: -15, respect: 15 } }] }
    ]
  }
];

// Short flavor lines shown on the outcome screen. The server picks one at random from the op's category list
// plus the 'all' list. Tokens: {op} (operation name), {payout} (formatted), {crew} (first name of someone on the
// job, "you" when nobody went, "your crew" on raids). Keep {crew} mid-sentence with past-tense verbs so "you"
// reads correctly, and never use {payout} in busted/raid lines (it is $0).
export const OUTCOME_LINES = {
  success: {
    street: [
      'Clean in, clean out. Nobody saw a thing.',
      'In and out before anyone looked up. {payout} richer, nobody the wiser.',
      'Not a siren in the city, just the sweet sound of {payout} being counted.',
      'Quick, quiet, profitable. The way your uncle used to like it.',
      'A cop walked right past and tipped his cap. Some nights the city loves you back.',
      'Small money spends the same as big money. And all of it is yours.',
      'Gone before the first witness finished blinking.',
      'The rain covered your tracks and the crowd covered the rest.',
      '{payout} in small bills. Every empire is built out of small bills.'
    ],
    drugs: [
      'The product moved, and the money came back counted.',
      'Every bag was gone before midnight, and {crew} counted the take twice just to enjoy it.',
      'The customers came back for more, the way they always do. {payout} in the bag.',
      'Supply met demand somewhere no cop was looking. Economics, really.',
      'No wrong buyers, no loose mouths. {payout}, as clean as dirty money gets.',
      'The line stretched around the block and nobody in it was a cop. A good night.',
      'Weighed, sold, gone. All that is left is {payout} and the smell of the river.',
      'Business was brisk, and {crew} came back with nothing to hide but the money.',
      'The product is gone, the money is here, and the cops are watching the wrong corner.'
    ],
    arms: [
      'Every crate delivered, every buyer paid.',
      'Iron in, cash out. Not one round fired, which is the whole trick.',
      'The buyers checked every barrel, and every barrel was perfect. So was the payment.',
      'A handshake on a dark loading dock, and {payout} nobody will ever trace.',
      'The guns went one way, the money went the other, and you never touched either.',
      'Nobody asked where the crates came from, or where they were going. {payout}, no questions.',
      'The deal went down so smooth that even the buyers looked nervous.',
      'Somewhere a quartermaster is recounting his inventory. Good luck to him.',
      'The crates were gone before the tide turned. The harbor keeps its secrets, and yours.'
    ],
    rackets: [
      'They paid, they smiled, they said thank you.',
      'Nobody raised a voice; nobody had to. {payout} changed hands politely.',
      'The envelope was thick and the handshake was nervous. Just right.',
      'The house won, as the house always does. And the house is you.',
      'All {crew} had to do was crack a few knuckles, just for the sound of it.',
      'Steady money, quiet money, the kind no detective gets excited about.',
      'Paid in full, on time, with an apology for the inconvenience. Respect looks like this.',
      'Fear is a business model, and tonight it was a very good one: {payout}.',
      'Not a single window broken. The threat did all the work.'
    ],
    heists: [
      'By the time the alarms went off, you were three miles away.',
      'In and out in the time it takes to say "nobody move." {payout} in the trunk.',
      'The plan held: every minute, every door, every getaway turn. Textbook.',
      'The cameras saw nothing and the guards saw less. The vault just watched you leave.',
      'The alarms stayed asleep, the guards stayed bored, and {crew} walked out carrying {payout}.',
      'Sirens screamed toward the scene while you drove away under the speed limit.',
      'Detectives will talk about this one in bars for years, with grudging respect.',
      'Not a fingerprint, not a witness, not a scratch. Just a very empty safe.',
      'The crew split up, changed cars twice, and met at the hideout with every dollar.'
    ]
  },
  botched: {
    all: [
      'Something went sideways. You got out, but only with part of the take.',
      'Wrong door, wrong time, wrong witness. You salvaged {payout} and your freedom.',
      'Halfway through, a dog started barking. The other half of the money stayed behind.',
      'It fell apart at the worst moment, but {crew} still got away with {payout}.',
      'Not a disaster, not a success. {payout} and a story nobody tells at dinner.',
      'The plan met reality, and reality won on points. You walked off with what you could carry.',
      'Someone panicked, someone dropped a bag, and everyone ran. {payout} survived the trip.',
      'Half a job, half the money, and a lot of heat for the trouble.',
      'A siren two streets over spooked everyone. You left with {payout} and wet shoes.'
    ],
    street: [
      'The mark turned around at exactly the wrong moment. You still walked with {payout}.',
      'A shopkeeper with a baseball bat cut things short. Partial take: {payout}.'
    ],
    drugs: [
      'Half the product turned out to be baking soda. Someone is going to hear about that.',
      'One buyer got cold feet, then they all did. You moved what you could: {payout}.'
    ],
    arms: [
      'One crate was full of rusted junk, and the buyer noticed. Half price it is.',
      'The buyers haggled with their hands on their holsters. Bad manners, worse margins.'
    ],
    rackets: [
      'They paid, but only part. Somebody has been telling them you are soft.',
      'The cards went cold and the table got suspicious. You cashed out early with {payout}.'
    ],
    heists: [
      'The vault timer was off by four minutes. You left with what fit in your arms.',
      'A silent alarm, a fast exit, and only half the bags made it to the car.'
    ]
  },
  busted: {
    all: [
      'Red and blue lights fill the alley. Hands where they can see them.',
      'Somebody talked. The cuffs were waiting before you even arrived.',
      'A spotlight, a bullhorn and the longest walk of your life.',
      'The police had the place wired for a week. They just waited for you to show up.',
      'Face down on wet pavement, listening to your rights. Not your finest hour.',
      'An unmarked car, a familiar badge, and a ride downtown you will not enjoy.',
      'Booked, printed and photographed. At least the mugshot came out well.',
      'The precinct has a bed with your name on it tonight. It is not a nice bed.',
      'They knew the time, the place and the plan. Somebody is going to answer for that.'
    ],
    street: [
      'Your customer flashed a badge instead of cash. Of all the people in the city.',
      'A beat cop with something to prove chased you down three blocks, and won.'
    ],
    drugs: [
      `The narcotics squad was parked on the corner in a plumber's van. Sloppy, sloppy.`,
      'The buyer was wearing a wire under the tracksuit.'
    ],
    arms: [
      'Federal agents were waiting at the loading dock, and they had not come to buy.',
      'The serial numbers were not filed deep enough. Neither was your alibi.'
    ],
    rackets: [
      'The shopkeeper finally found a spine and a detective. Bad combination.',
      'Vice raided the back room: the cards, the cash and you, all in the same van.'
    ],
    heists: [
      'The silent alarm was not as silent as promised.',
      'A roadblock at the end of the getaway route. Somebody sold the plan.'
    ]
  },
  raid: {
    all: [
      'The Feds kick in the door at dawn. Boxes of evidence leave your hideout one by one.',
      'A battering ram, a dozen agents and a warrant with your name spelled right.',
      'Federal agents swarm the hideout before your coffee is cold. They know exactly where the money is.',
      'Helicopters at dawn. Somebody wanted this on the evening news.',
      'The Bureau brought a battering ram, a camera crew and a very long warrant.',
      'Every drawer emptied, every floorboard lifted. The Feds are thorough when they are angry.',
      'You heard the vans before you saw them. By then it was far too late.',
      'Your crew spends the morning face down on the carpet while the Feds carry out the furniture.',
      'Federal heat means federal visitors. They took the cash and left you the furniture.'
    ]
  }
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
  { when: 'heat', text: 'Laying low triples how fast the city forgets you. No new jobs while you do it. Patience is a weapon too.' },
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
  { when: 'any', text: 'Your empire keeps earning for twelve hours after you leave the table. After that, the city stops waiting.' },
  { when: 'any', text: 'Lawyers never work jobs. They sit on retainer and make every bust hurt less.' },
  { when: 'any', text: 'Vault jobs need a Hacker. Triggermen make heavy jobs pay, and make the whole city talk.' },
  { when: 'any', text: 'When you spend, the dirty stash goes first. Clean money only moves when the stash runs dry.' },
  { when: 'any', text: 'A Police Scanner hears the dispatch before the cruiser turns the corner. Every level lowers your risk.' },
  { when: 'any', text: 'Armored cars mean fewer arrests and faster jobs. Steel is cheaper than lawyers.' },
  { when: 'any', text: 'When someone comes to you with a proposition, read the hints. Some doors only open with the right crew member standing behind you.' },
  { when: 'any', text: 'The Wire tells you who is rising and who just got raided. Read it. Your rivals do.' },
  { when: 'any', text: 'The ranks do not stop at Kingpin. Legends are made, and then made again.' }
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
  'Every empire starts with one dirty dollar. Most end with one, too.',
  'The harbor lights in Port Carmine are red for a reason.'
];
