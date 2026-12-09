// RED LEDGER — narrative content: story characters, dialogue events, outcome lines, tutorial.
// Pure data. The server engine interprets EVENTS (see docs/CONTRACT.md §Events); the browser renders NPCS,
// TUTORIAL and the text it receives. All amounts in events are BASE amounts that the engine multiplies by
// rankScale(rankIndex) so they stay meaningful at every level.

// Story characters. `id` is what portraits.js draws via npcPortraitSVG(id).
export const NPCS = {
  consigliere: { name: 'Matteo Ferro', title: 'The Consigliere', blurb: 'Your late uncle\'s right hand. Sixty-one, soft-spoken, never lost an argument or a fight.' },
  detective: { name: 'Det. Ruth Calloway', title: 'Vice Squad, PCPD', blurb: 'Twenty years on the job and still buys her own coffee. Mostly.' },
  officer: { name: 'Officer Danny Kowalski', title: 'Beat Cop, 5th Precinct', blurb: 'Three kids, two mortgages, one blind eye.' },
  captain: { name: 'Capt. Frank Dolan', title: 'Precinct Captain', blurb: 'Runs the 5th like a business. His business.' },
  fed: { name: 'Special Agent Marcus Hale', title: 'FBI Organized Crime Task Force', blurb: 'Pressed suit, cheap sedan, long memory.' },
  fence: { name: 'Nico "Two-Tone" Bellandi', title: 'Fence & Supplier', blurb: 'Can get you anything by Thursday. Anything.' },
  reporter: { name: 'Lena Price', title: 'Port Carmine Herald', blurb: 'Wants a Pulitzer. Will settle for your mugshot.' },
  rival: { name: 'Don Aurelio Vescari', title: 'Head of the Vescari Family', blurb: 'Old money, older grudges. Considers the whole city his.' },
  mayor: { name: 'Mayor Charles Whitlock', title: 'Mayor of Port Carmine', blurb: 'Re-elected three times on a law-and-order ticket. Funny, that.' },
  senator: { name: 'Senator Evelyn Crane', title: 'State Senate', blurb: 'Chairs the committee that funds the task force. Has expensive taste.' },
  bartender: { name: 'Rosa Delgado', title: 'Owner, The Velvet Room', blurb: 'Hears everything. Repeats it for a price.' },
  cousin: { name: 'Cousin Tony', title: 'Family. Unfortunately.', blurb: 'Every scheme is a sure thing. None of them ever are.' },
  judge: { name: 'Judge Harlan Pike', title: 'Superior Court', blurb: 'Believes in second chances. Especially paid ones.' },
  doctor: { name: 'Doc Amsel', title: 'Back-room Surgeon', blurb: 'Lost his license in \'09. Never lost a patient who paid.' }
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
*/
export const EVENTS = [
  {
    id: 'friendly_visit', npc: 'detective', weight: 10, minRank: 0, when: { heatMin: 20 },
    title: 'A Friendly Visit',
    text: 'Detective Calloway leans on the hood of your car, lighting a cigarette she has no intention of finishing. "Lot of money moving through this neighborhood, {player}. Be a shame if somebody downtown took an interest."',
    options: [
      { id: 'pay', label: 'Slip her an envelope', hint: 'Heat drops', cost: 400,
        outcomes: [{ chance: 1, text: 'The envelope disappears into her coat. "Drive safe." The heat cools.', effects: { heat: -15 } }] },
      { id: 'dumb', label: '"I run a laundromat, detective."', hint: 'Risky',
        outcomes: [
          { chance: 0.5, text: 'She almost smiles. "Sure you do." She walks off, but she will remember the joke.', effects: { heat: 5 } },
          { chance: 0.5, text: 'She takes down your plate number. Slowly. Out loud.', effects: { heat: 12 } }
        ] },
      { id: 'threaten', label: 'Have your muscle walk her to her car', hint: 'Needs Muscle', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.05 },
        outcomes: [
          { chance: 0.5, text: 'She gets the message and stops coming around. The street notices.', effects: { heat: -8, respect: 15 } },
          { chance: 0.5, text: 'Threatening a cop. Bold. By evening there is an unmarked car outside your hideout.', effects: { heat: 25 } }
        ] }
    ]
  },
  {
    id: 'hot_product', npc: 'fence', weight: 8, minRank: 1,
    title: 'Too Good to Pass Up',
    text: '"Truckload of product fell off a truck, if you follow me." Nico grins, gold tooth catching the streetlight. "Half price, cash only, today only. Your next deal pays double. Interested?"',
    options: [
      { id: 'buy', label: 'Buy the load', hint: 'Next narcotics job pays +60%', cost: 600,
        outcomes: [{ chance: 1, text: 'The crates go into your back room. Your dealers are going to have a good night.', effects: { buff: { kind: 'payout', value: 0.6, cat: 'drugs', uses: 1, label: 'Discount product' } } }] },
      { id: 'haggle', label: 'Haggle him down', hint: 'Coin flip',
        outcomes: [
          { chance: 0.5, text: '"You\'re killing me." He takes your offer anyway.', effects: { cash: -350, buff: { kind: 'payout', value: 0.6, cat: 'drugs', uses: 1, label: 'Discount product' } } },
          { chance: 0.5, text: 'Nico shrugs and sells it to the Vescaris instead. That stings.', effects: { respect: -5 } }
        ] },
      { id: 'pass', label: 'Pass', outcomes: [{ chance: 1, text: '"Your loss, friend." He tips an imaginary hat.' }] }
    ]
  }
];

// Short flavor lines shown on the outcome screen. Picked at random by the server per category+outcome.
// Tokens: {op} {payout} {crew}
export const OUTCOME_LINES = {
  success: {
    street: ['Clean in, clean out. Nobody saw a thing.'],
    drugs: ['The product moved and the money came back counted.'],
    arms: ['Every crate delivered, every buyer paid.'],
    rackets: ['They paid, they smiled, they said thank you.'],
    heists: ['By the time the alarms went off, you were three miles away.']
  },
  botched: {
    all: ['Something went sideways. You got out, but only with part of the take.']
  },
  busted: {
    all: ['Red and blue lights fill the alley. Hands where they can see them.']
  },
  raid: {
    all: ['The Feds kick in the door at dawn. Boxes of evidence leave your hideout one by one.']
  }
};

// First-login walkthrough, spoken by the consigliere. `focus` names a UI area the client may highlight
// (hideout | operations | crew | fronts | market | ledger | wire | status-heat | status-cash).
export const TUTORIAL = [
  { npc: 'consigliere', text: 'Your uncle left you nothing but his name and a debt. I was his consigliere. Now, God help me, I am yours.' },
  { npc: 'consigliere', text: 'Every family in Port Carmine started where you are standing: a dirty alley and a few hundred dollars.', focus: 'status-cash' },
  { npc: 'consigliere', text: 'Start small. Lift some wallets, sell a few dime bags. Operations take time; collect when they finish.', focus: 'operations' },
  { npc: 'consigliere', text: 'Every job raises your heat. The hotter you are, the likelier the cuffs. Let it cool. Vary your work. Patterns get people caught.', focus: 'status-heat' },
  { npc: 'consigliere', text: 'When you have the money, hire a crew. Lookouts keep you out of jail, dealers earn while you sleep. Pay them, or they stop being loyal.', focus: 'crew' },
  { npc: 'consigliere', text: 'Buy a front and wash your money. The police can seize dirty cash. Clean money, they cannot touch.', focus: 'fronts' },
  { npc: 'consigliere', text: 'The Ledger lists every boss in this city by what their empire is worth. Today you are not on it. Change that.', focus: 'ledger' }
];

// One-line advice from the Consigliere, shown on the Hideout. Optional `when` hints the client may use to pick
// relevant tips: 'heat' (heat ≥ 50), 'jail', 'nocrew', 'nofront', 'richstash' (stash > clean × 3), 'any'.
export const CONSIGLIERE_TIPS = [
  { when: 'heat', text: 'You are hot. Lay low, or pay someone to forget your name.' },
  { when: 'nofront', text: 'Dirty money is borrowed money. Buy a front and wash it.' },
  { when: 'any', text: 'A man who does the same job three times in a row is asking to be caught.' }
];

// Noir lines for the title screen.
export const TITLE_QUOTES = [
  'In Port Carmine, everybody owes somebody.',
  'The city never sleeps. It just waits for you to blink.'
];
