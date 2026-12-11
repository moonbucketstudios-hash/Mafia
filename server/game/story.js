// RED LEDGER — server-only story data: dialogue events (with their hidden odds and effects) and outcome lines.
// Never served to the browser (server/ is not static): the client only ever sees the sanitized event view
// (labels, hints, costs) and the outcome line the server picked. Characters, tutorial, tips and title quotes
// stay in shared/content.js. All event amounts are BASE amounts: cash and costs × rankScale(rankIndex),
// respect × eventRespectScale(rankIndex) (shared/formulas.js).
import { VICE_RESPECT } from '../../shared/data.js';

/*
Event definition schema (interpreted by server/game/events.js):
{
  id: string, npc: NPCS key | 'crew'   ('crew' = a random eligible crew member speaks; available as {crew} in text)
  weight: number (relative pick chance), minRank: number (rank index),
  cooldown?: minutes (a repeatable event cannot come back by chance until this long after it last appeared),
  when?: { heatMin?, heatMax?, respectMin?: respect points (e.g. VICE_RESPECT; ranks are minRank),
           role?: roleId (player must own an idle member of this role), minCrew?,
           lowLoyalty?: true (some member has loyalty < 30; that member becomes the {crew} target),
           cashMin?: base amount (× rankScale), front?: frontId (player owns that front),
           flag?: name | [names] (all of these story flags are set), noFlag?: name | [names] (none of them is set) }
  title: string, text: string        Tokens: {player} {crew} {city} {amount} (first option's cost, formatted)
  options: [{
    id: string, label: string, hint?: string (short consequence teaser shown under the button),
    cost?: base dollars (× rankScale), paid when chosen; option disabled if unaffordable,
    requires?: { role?: roleId }     option disabled unless the player has an idle member of that role,
    outcomes: [{ chance: 0..1 (weights, normalized), text: string,
                 effects?: { cash?: base $ (× rankScale, + or -), heat?: abs points,
                             respect?: base (× eventRespectScale, + or -),
                             loyalty?: all crew ±, crewLoyalty?: target ±, crewWageMult?: multiply target wage,
                             removeCrew?: true (target leaves), hurtCrew?: minutes (target unavailable),
                             jail?: seconds, layLow?: minutes,
                             buff?: { kind: 'payout', value: 0.5, cat?: categoryId, uses: 1, label: string }
                                    (lasts GAME.buffHours; all buffs on one job add up to at most GAME.maxBuffBonus;
                                     a buff without cat skips trivial jobs, see formulas.payoutBuffs),
                             news?: string (posted to The Wire; tokens allowed),
                             flag?: name | [names] (sets story flags, silently; a later event's when.flag /
                                    when.noFlag reads them, so a story can follow up on a choice),
                             joinCrew?: STORY_CREW key (that story member joins the crew: never via the recruit
                                    pool, never twice at once; see STORY_CREW below) } }],
    boost?: { role: roleId, per: 0.1 }   first outcome's chance +per for each idle member of role (max 0.95)
  }]
}

Writing notes (how the engine actually behaves; keep these in mind when adding events):
- rankScale = 2^rankIndex, capped at Kingpin (0 Street Rat, 1 Runner, 2 Hustler, 3 Associate, 4 Soldier,
  5 Enforcer, 6 Capo, 7 Underboss, 8 Boss, 9 Don, 10 Godfather, 11 Kingpin and every Legend tier: 2048).
  Size base costs to the event's minRank: one good job is worth roughly 150 base at rank 0, 800 at rank 2,
  3,000 at rank 5, 12,000 at rank 8, 20,000+ at rank 10.
- Respect is scaled by eventRespectScale = max(1, rankScale / 4): full base value up to Hustler, then 2, 4, 8 …
  up to 512 from Kingpin on. Dialogue respect seasons the climb; operations carry it.
- {amount} is the cost of the FIRST option that has a cost (or the first cash effect if none do), so the
  option the text quotes must come first among the costed options.
- Any {crew} token or crew-target effect makes the event need a crew member: the lowest-loyalty member for
  `lowLoyalty`, an idle member of `when.role`, otherwise a random idle one. Player and crew genders are
  unknown, so text never uses he/she for them.
- Story crew (a ROLES entry with `story: true`, e.g. Delia the Courtesan) are never anyone's {crew} target except in
  events whose `when.role` is their role; `when.role` + `lowLoyalty` looks only at that role. Their events name
  their NPC as speaker (npc: 'delia'), so text can say "she" and use her name.
- `requires` is not shown to the player while the option is enabled, so role-gated labels name the role.
- Every event keeps at least one free option without `requires`, so nobody is ever stuck.
- Buff labels are shown verbatim (no tokens). The first outcome is the one `boost` improves.
- Story flags live in state.storyFlags (server-only; the view never shows them). Every flag a condition reads must
  be set by some outcome (the validator checks), and a one-shot beat sets its own flag and lists it in noFlag.

Content rating: RED LEDGER is an adults-only (18+) game. Agreed lines for every writer:
- IN: blood and violence told noir-style, vividly and briefly (beatings, knee-cappings, hits, bodies in the harbor,
  a chalk outline); prostitution as one of the city's rackets, Nightlife (the Avenue, a cathouse, an escort ring, a madam,
  blackmail photographs of a judge or a councilman); burlesque; drugs and guns; adult language, with restraint.
- A woman in the trade who works with the player (Delia, Roxie, the women of Pell Avenue) chose the work and sets its
  terms: the player sells protection, rooms and connections, never her. No ownership words (yours, belongs, property,
  keep her), no "escape": she quits and leaves. Nobody in game text is called a pimp, the player least of all: on Pell
  Avenue they are the new name, the one the women picked (Roxie's word). The villains who do own and beat women (Sonny
  Galvan) are brutes and heavies; the job ids keep their old names (pimp_war), the way the racket's id stays 'vice'.
- OUT: sex acts on screen; nudity of any kind; sexual violence of any kind; anything involving minors (every worker and every
  character is an adult; nobody is ever described as young or girlish in a sexual way); trafficking or forced
  prostitution as something the player does (villains do it; the player can fight it, expose it, or blackmail the
  men behind it); slurs; lingering anatomical gore.
- Choices stay the player's: ruthless and decent both on the table, paid for in heat, respect, loyalty and money.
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

  // Roxie (Pell Avenue) is the way into the Vice racket. She only talks business with a boss who has VICE_RESPECT
  // (shared/data.js): her offer comes on the next collect once they do (engine.js firstMeeting), and whenever they go and
  // find her (engine.js visitRoxie) until they take it; by chance too, on a long cooldown. Taking it sets vice_open: the
  // engine opens the racket, puts the new name on The Wire and makes it a promotion (engine.js openVice). Saying no
  // leaves the door open. Once the avenue is open her visits (a tip, a favor, a warning) keep her the racket's contact.
  {
    id: 'roxie_offer', npc: 'roxie', weight: 4, minRank: 0, cooldown: 360, when: { respectMin: VICE_RESPECT, noFlag: 'vice_open' },
    title: 'Roxie Has a Word',
    text: `Roxie falls into step beside you under the Hotel Marlowe sign. "Fifteen years on this avenue, {player}. Old Sal kept the creeps off our corners till his heart quit. The women pick who's next, and we talked. Might be you."`,
    options: [
      { id: 'take', label: 'Shake on it', hint: 'Opens the Nightlife racket',
        outcomes: [{ chance: 1, text: `Roxie spits in her palm and shakes. "Our corners, our rates, your name. A cut, not a cent more." By midnight the whole avenue knows who to call.`, effects: { flag: 'vice_open', respect: 30 } }] },
      { id: 'no', label: 'Not my line of work', hint: 'She will be around',
        outcomes: [{ chance: 1, text: `Roxie laughs, the one they hear down at the docks. "Suit yourself, sugar. The avenue's open all night, and so's the offer. For a while."` }] }
    ]
  },
  {
    id: 'roxie_tip', npc: 'roxie', weight: 2, minRank: 0, cooldown: 360, when: { flag: 'vice_open' },
    title: 'A Tip from Roxie',
    text: `Roxie lights two cigarettes and hands you one. "The cannery paid its bonus tonight, {player}, and half the night shift is coming up the avenue with it. Put your people out early. It'll be a long, good night."`,
    options: [
      { id: 'early', label: 'Put your people out early', hint: 'Nightlife pays more', cost: 50,
        outcomes: [{ chance: 1, text: 'By ten the avenue is wall-to-wall payday. The women name their rates, your people keep the peace, and tonight the peace pays.', effects: { buff: { kind: 'payout', value: 0.5, cat: 'vice', uses: 1, label: `Roxie's tip` } } }] },
      { id: 'pass', label: 'Not tonight, Roxie',
        outcomes: [{ chance: 1, text: `"Your loss, sugar." She blows smoke at the Marlowe sign and laughs at something only she heard.` }] }
    ]
  },
  {
    id: 'roxie_fine', npc: 'roxie', weight: 2, minRank: 0, cooldown: 360, when: { flag: 'vice_open' },
    title: 'Night Court',
    text: `Roxie is on the night court steps with her shoes in her hand. "They fined Dot again, {player}. Loitering, on her own corner. {amount} or thirty days, and thirty days loses her the room. I'm asking a favor."`,
    options: [
      { id: 'pay', label: `Pay Dot's fine`, hint: 'The avenue remembers', cost: 150,
        outcomes: [{ chance: 1, text: 'You count it out to the clerk in small bills. Dot is out by midnight, and by one the whole avenue knows who paid. So does your crew.', effects: { respect: 8, loyalty: 3 } }] },
      { id: 'no', label: 'Dot knew the risks',
        outcomes: [{ chance: 1, text: `Roxie puts her shoes back on, one at a time. "Sure, sugar." She does not laugh, and the avenue hears about that too.`, effects: { respect: -3 } }] }
    ]
  },
  {
    id: 'roxie_warning', npc: 'roxie', weight: 2, minRank: 0, cooldown: 360, when: { flag: 'vice_open' },
    title: 'The Morals Squad Is Out',
    text: `Roxie catches your sleeve outside the Marlowe. "Sergeant Brandt's morals squad has two unmarked Fords on Fourth Street, {player}, writing down plates. Keep your people off the avenue till the bars close."`,
    options: [
      { id: 'dark', label: 'Keep everyone off the avenue', hint: 'Heat cools',
        outcomes: [{ chance: 1, text: 'The Fords sit on Fourth Street till two and write down nothing but milk trucks. Brandt goes home with an empty notebook.', effects: { heat: -10 } }] },
      { id: 'cover', label: 'Pay the women for the lost night', hint: 'Heat cools, respect', cost: 100,
        outcomes: [{ chance: 1, text: 'You pay the avenue to stay home. The Fords leave empty-handed, and the women talk about the boss who paid them for a night off.', effects: { heat: -12, respect: 6 } }] },
      { id: 'ignore', label: 'Business as usual', hint: 'Risky',
        outcomes: [
          { chance: 0.5, text: `Brandt's boys spend the night photographing a laundry van. Roxie shakes her head at you from across the street.` },
          { chance: 0.5, text: `Brandt writes down six plates, two of them your crew's. By morning your name is in a police report.`, effects: { heat: 10 } }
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
  },
  // ───────────── Vice & blood (adults only; see "Content rating" above) ─────────────
  // Odette Marchand's arc: lantern_house (offer) → odettes_book (her client book) → lantern_fire (the Vescaris strike).
  // Selling her out, or pushing her too hard at the first meeting, closes the arc. No madam partners with a boss who is
  // not in the trade: every beat needs Roxie's word (vice_open), as do the scenes about the player's own corners and house.
  {
    id: 'june_wants_out', npc: 'bartender', weight: 7, minRank: 2,
    title: 'The Woman in Booth Four',
    text: `Rosa nods at the back booth. "That's June. She works Pell Avenue for Sonny Galvan, and Galvan keeps her money and her papers in his safe, the son of a bitch. Split lip, bus schedule. She asked for you by name, {player}."`,
    options: [
      { id: 'ticket', label: 'Buy her a ticket and a fresh start', hint: 'The decent thing', cost: 200,
        outcomes: [{ chance: 1, text: 'June is on the morning bus with your money in her shoe. By sundown Pell Avenue knows whose name to say when a man gets rough.', effects: { respect: 15, loyalty: 5 } }] },
      { id: 'papers', label: 'Have your Muscle get her papers back', hint: 'Galvan pays', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: `Your muscle brings back June's papers, her money, and one of Galvan's front teeth in an envelope, as a receipt.`, effects: { respect: 20, heat: 8, loyalty: 5 } },
          { chance: 0.4, text: `Galvan's boys were waiting with a tire iron. Your muscle comes back with the papers and blood down one sleeve. June gets her bus; Galvan gets a grudge.`, effects: { respect: 12, heat: 12 } }
        ] },
      { id: 'trade', label: `Trade her ticket for Galvan's stash`, hint: 'Business is business',
        outcomes: [{ chance: 1, text: `June draws Galvan's apartment on a napkin, safe and all. Your crew empties it that night, and she is two hundred miles away before he counts the loss.`, effects: { cash: 300, respect: 5 } }] },
      { id: 'no', label: 'Not my problem',
        outcomes: [{ chance: 1, text: 'Rosa pours June another coffee and stops looking at you. Some doors in {city} close very quietly.', effects: { respect: -5 } }] }
    ]
  },
  {
    id: 'lantern_house', npc: 'madam', weight: 8, minRank: 3, when: { flag: 'vice_open', noFlag: ['madam_partner', 'madam_betrayed', 'madam_spurned'] },
    title: 'The Lantern House',
    text: `Odette Marchand receives you in a Saltmarket Street parlor that smells of lilies and money. "The women here out-earn the cannery, {player}, and no man raises a hand in my house twice. The Vescaris want a cut of my door. I would rather pay you."`,
    options: [
      { id: 'partner', label: 'Take twenty percent of the door', hint: 'Nightlife jobs pay more',
        outcomes: [{ chance: 1, text: 'She shakes your hand like a banker closing a loan. By the weekend every madam on Saltmarket Street knows whose name to drop.', effects: { flag: 'madam_partner', respect: 10, buff: { kind: 'payout', value: 0.5, cat: 'vice', uses: 3, label: 'The Lantern House' } } }] },
      { id: 'muscle', label: 'Send your Muscle to meet the bagmen', hint: 'Prove it, loudly', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'The Vescari bagmen leave her stoop spitting teeth. Odette sends over a case of champagne and writes your name in her book, in ink.', effects: { flag: 'madam_partner', respect: 20, heat: 8, buff: { kind: 'payout', value: 0.75, cat: 'vice', uses: 3, label: 'The Lantern House' } } },
          { chance: 0.4, text: 'Knives on the stairs. Your muscle wins, the carpet loses, and a neighbor calls the precinct. Odette shakes on it anyway: she likes a partner who bleeds.', effects: { flag: 'madam_partner', respect: 12, heat: 16 } }
        ] },
      { id: 'squeeze', label: 'Make it half the door', hint: 'Greed has a price',
        outcomes: [
          { chance: 0.35, text: '"Half," she repeats, with a smile like a door closing. She agrees, and she will remember it until one of you is dead.', effects: { flag: 'madam_partner', cash: 400, respect: 5 } },
          { chance: 0.65, text: 'Odette rings a small silver bell and has you shown out. By morning she is paying the Vescaris, and telling them how greedy you are.', effects: { flag: 'madam_spurned', respect: -8 } }
        ] },
      { id: 'pass', label: 'Not my kind of business',
        outcomes: [{ chance: 1, text: `"Everybody's business is my kind of business, eventually," she says, fitting a cigarette into a long holder. "Come back when you have learned that."` }] }
    ]
  },
  {
    id: 'room_fourteen', npc: 'crew', weight: 9, minRank: 3, when: { front: 'motel' },
    title: 'Room Fourteen',
    text: `{crew} calls from the Starlite's front desk at 3 a.m. "Christ, boss. Room fourteen. One of the women from Pell Avenue, on the carpet, not breathing. Blood on the radiator, a man's wristwatch in her fist. He paid cash and drove off."`,
    options: [
      { id: 'call', label: 'Call it in', hint: 'Clean hands, hot motel',
        outcomes: [{ chance: 1, text: 'The wristwatch leads Calloway to a shipping clerk with a temper and a record. The Starlite is taped off for days, and Pell Avenue remembers who called.', effects: { heat: 15, respect: 10, buff: { kind: 'payout', value: 0.5, cat: 'vice', uses: 2, label: 'The Avenue remembers' } } }] },
      { id: 'clean', label: 'Have your Muscle clean the room', hint: 'Quiet, and cold', requires: { role: 'muscle' },
        outcomes: [
          { chance: 0.7, text: 'The carpet goes out rolled and room fourteen rents again by noon. Nobody will ever ask about her, and {crew} cannot stop thinking about that.', effects: { crewLoyalty: -10 } },
          { chance: 0.3, text: 'A trucker in room twelve watched the carpet go into a trunk. Now he wants paying, and so does his lawyer.', effects: { cash: -800, heat: 12 } }
        ] },
      { id: 'frame', label: 'Plant the watch in a Vescari car', hint: 'Let a rival hang',
        outcomes: [
          { chance: 0.55, text: `A Vescari soldier is picked up with a dead woman's blood on a watch in his glovebox. He swears he never saw it. Nobody believes a Vescari.`, effects: { heat: -10, respect: 10, news: 'Vescari soldier charged in the Starlite motel killing. The Don calls it a frame. The Herald calls it Tuesday.' } },
          { chance: 0.45, text: `The Vescari soldier has an alibi: a precinct captain's poker game. Now Calloway wants to know who planted the watch, and she is making a list.`, effects: { heat: 20 } }
        ] },
      { id: 'hunt', label: 'Have your Wheelman find the car', hint: 'Settle it yourself', requires: { role: 'driver' },
        boost: { role: 'driver', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'Your wheelman has the plate by sunrise. The shipping clerk turns up on the rocks under the breakwater, and Pell Avenue knows who settled it.', effects: { respect: 25, heat: 10 } },
          { chance: 0.4, text: 'He crossed the state line before your wheelman found the car. All you have is a fake name in the register and a very bad feeling.', effects: { respect: 5 } }
        ] }
    ]
  },
  {
    id: 'pell_avenue_turf', npc: 'crew', weight: 8, minRank: 4, when: { role: 'muscle', flag: 'vice_open' },
    title: 'Turf on Pell Avenue',
    text: `{crew} comes back from Pell Avenue with split knuckles. "Sonny Galvan's boys moved onto our corners last night. Two of the women have black eyes and Galvan has their money. They want to know if we're coming, boss. So do I."`,
    options: [
      { id: 'war', label: 'Run Galvan off the Avenue', hint: 'Bats, tonight', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: `{crew} and the others walk Pell Avenue end to end with baseball bats. Three of Galvan's boys wake up in County General, and the women get their money back.`, effects: { respect: 25, heat: 15, buff: { kind: 'payout', value: 0.5, cat: 'vice', uses: 2, label: 'Pell Avenue' } } },
          { chance: 0.4, text: `Galvan's boys bring a straight razor to the bat fight. {crew} wins the street and loses a pint of blood doing it.`, effects: { respect: 15, heat: 15, hurtCrew: 60 } }
        ] },
      { id: 'border', label: 'Pay Galvan to keep to his side', hint: 'Peace, for now', cost: 500,
        outcomes: [{ chance: 1, text: 'Galvan takes the money and the north end of the Avenue. The women on his side still wear sunglasses at night, and everyone knows you saw.', effects: { respect: -10, heat: -5 } }] },
      { id: 'tip', label: `Tip Calloway about Galvan's stash`, hint: 'Let the law do it',
        outcomes: [
          { chance: 0.6, text: `The morals squad kicks in Galvan's door and finds a pistol, a bag and a warrant from two states over. He will be away for years.`, effects: { heat: -5, respect: 5 } },
          { chance: 0.4, text: 'Calloway sweeps up Galvan and half the Avenue with him, the women you look after included. You spend the weekend paying their bail.', effects: { cash: -500, heat: 8 } }
        ] }
    ]
  },
  {
    id: 'thursday_nights', npc: 'captain', weight: 7, minRank: 4, when: { flag: 'vice_open' },
    title: 'Thursday Nights',
    text: `Captain Dolan does not sit down. "The morals squad wants to raid your house on Saltmarket Street, and I could lose the paperwork. Thursdays on the house for me and three lieutenants: the bar, the back rooms, all of it." He has never paid for anything.`,
    options: [
      { id: 'tab', label: 'Put his Thursdays on your tab', hint: 'Pay the women, buy the cops', cost: 1200,
        outcomes: [{ chance: 1, text: 'You pay the women full rate out of your own pocket, and Dolan never sees a bill. The morals squad raids two of your rivals instead. The women notice who paid.', effects: { heat: -20, buff: { kind: 'payout', value: 0.75, cat: 'vice', uses: 3, label: `Dolan's Thursdays` } } }] },
      { id: 'camera', label: 'Pay his tab, and hide a camera', hint: 'Insurance', cost: 1200, requires: { role: 'lookout' },
        outcomes: [
          { chance: 0.65, text: 'Dolan gets his Thursday. You get eleven photographs of a precinct captain in his socks. From now on, he asks permission.', effects: { heat: -30, respect: 10 } },
          { chance: 0.35, text: 'Dolan finds the camera behind the mirror, puts his heel through it, and sends the morals squad through your door anyway, out of spite.', effects: { heat: 20, cash: -800 } }
        ] },
      { id: 'refuse', label: 'Nobody drinks free in my house', hint: 'Respect, and a raid',
        outcomes: [{ chance: 1, text: 'Two nights later the morals squad kicks in your door and takes the pianist and the liquor. The women make bail by breakfast and tell the street you said no.', effects: { heat: 15, respect: 15, cash: -600 } }] }
    ]
  },
  {
    id: 'garter_headliner', npc: 'rival', weight: 7, minRank: 4, when: { front: 'burlesque' },
    title: 'A Rose for the Headliner',
    text: `All week Don Vescari has sent Delphine, the Scarlet Garter's headliner, a single rose and an offer of double pay to dance across the river. Tonight's rose came addressed to you: "Everything in {city} has a price, {player}. Even feathers."`,
    options: [
      { id: 'match', label: 'Match his offer, and then some', hint: 'Keep the star', cost: 1500,
        outcomes: [{ chance: 1, text: 'Delphine stays, at a salary that makes the band jealous. The Garter sells out three nights running, and the Don eats his rose.', effects: { respect: 15, buff: { kind: 'payout', value: 0.5, cat: 'vice', uses: 3, label: 'Delphine headlines' } } }] },
      { id: 'choose', label: 'Let Delphine choose', hint: 'Trust her',
        outcomes: [
          { chance: 0.6, text: `Delphine reads the Don's card aloud from the stage and tears it up to a drumroll. The story reaches the Vescari club before the last set.`, effects: { respect: 25 } },
          { chance: 0.4, text: `Delphine takes the Don's money and a cab across the river. She sends a postcard: no hard feelings, just arithmetic.`, effects: { respect: -5 } }
        ] },
      { id: 'muscle', label: 'Have your Muscle return the roses', hint: 'Stems first', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.55, text: `Your muscle delivers a week of roses to the Vescari club, stems first, through the front window. The Don's florist will need a bigger van.`, effects: { respect: 20, heat: 12 } },
          { chance: 0.45, text: 'The Vescari doorman has a shotgun and no sense of humor. Your muscle comes home full of birdshot, and the Don laughs about it all week.', effects: { respect: 5, heat: 12 } }
        ] }
    ]
  },
  {
    id: 'odettes_book', npc: 'madam', weight: 10, minRank: 5, when: { flag: ['vice_open', 'madam_partner'], noFlag: 'odette_book' },
    title: `Odette's Little Book`,
    text: `Odette sets a red leather book between two glasses of cognac. "Twenty years of clients, {player}: two judges, a deputy commissioner, half the harbor board. A Vescari burglar came for it last night. He left without it, and without two fingers."`,
    options: [
      { id: 'keep', label: 'Keep it in your vault', hint: 'Heat cools',
        outcomes: [{ chance: 1, text: 'The book goes behind your bookcase. Within a week, three precinct captains find other neighborhoods to worry about.', effects: { flag: 'odette_book', heat: -25, respect: 10 } }] },
      { id: 'bill', label: 'Have your Bookkeeper bill the names', hint: 'Every page pays', requires: { role: 'accountant' },
        boost: { role: 'accountant', per: 0.1 },
        outcomes: [
          { chance: 0.7, text: `Your bookkeeper sends every name a tasteful invoice for "consulting." Every one of them pays, and none of them asks what for.`, effects: { flag: 'odette_book', cash: 3000, heat: 8 } },
          { chance: 0.3, text: 'One name, a harbor commissioner, takes his invoice to the Herald. He resigns by Friday, and you spend the week ducking photographers.', effects: { flag: 'odette_book', cash: 1000, heat: 20, news: 'A harbor commissioner resigns over an "extortion attempt" he will not describe. The waterfront bars whisper one name: {player}.' } }
        ] },
      { id: 'burn', label: 'Burn it in her fireplace', hint: 'Earn her trust',
        outcomes: [{ chance: 1, text: 'Twenty years of secrets go into the fire one page at a time. Odette watches every one of them burn, then pours you the good cognac.', effects: { flag: 'odette_book', respect: 15, buff: { kind: 'payout', value: 1, cat: 'vice', uses: 2, label: `Odette's trust` } } }] },
      { id: 'sell', label: 'Sell it to Don Vescari', hint: 'Big money, burned bridge',
        outcomes: [{ chance: 1, text: 'Vescari pays in gold coins and a single rose. Odette knows by sundown, and Saltmarket Street learns exactly what your handshake is worth.', effects: { flag: ['odette_book', 'madam_betrayed'], cash: 4000, respect: -20 } }] }
    ]
  },
  {
    id: 'harbor_returns', npc: 'fence', weight: 7, minRank: 5,
    title: 'What the Tide Brings',
    text: `Nico slaps the Herald on your table: a man in cement shoes, sitting up in the mud at low tide. "Third one this month, friend. The harbor gives back what you give it. My cousin has a butcher shop with a very large freezer. Interested?"`,
    options: [
      { id: 'freezer', label: `Pay for the butcher's freezer`, hint: 'Nothing floats again', cost: 1000,
        outcomes: [{ chance: 1, text: `Nico's cousin asks no questions and keeps excellent records of nothing at all. Whatever you lose from now on stays lost, even at low tide.`, effects: { heat: -20 } }] },
      { id: 'deeper', label: 'Tell the crew to row out farther', hint: 'Free, and hopeful',
        outcomes: [
          { chance: 0.5, text: 'Your crew rows past the breakwater with heavier cement. The tide keeps its secrets, for now.', effects: { heat: -5 } },
          { chance: 0.5, text: 'A trawler hauls up a man in cement shoes, wearing a necktie you once bought him. The Herald runs the picture next to the weather.', effects: { heat: 18, news: 'A trawler off Pier Eleven netted a man in cement shoes this morning. Police are "pursuing several leads." All of them run past {player}.' } }
        ] },
      { id: 'plant', label: 'Put a Vescari matchbook on the body', hint: 'Turn the tide',
        outcomes: [
          { chance: 0.6, text: `Detectives find a Vescari social-club matchbook in a dead man's pocket. For a week they haul in Vescari soldiers, and you get some peace.`, effects: { heat: -12, respect: 8 } },
          { chance: 0.4, text: 'The matchbook is from a Vescari club that burned down two years ago. Calloway laughs out loud, then stops laughing and opens a file.', effects: { heat: 12 } }
        ] }
    ]
  },
  {
    id: 'judge_photograph', npc: 'judge', weight: 7, minRank: 6,
    title: 'The Judge in the Doorway',
    text: `Judge Harlan Pike wants a meeting in a parked car, engine off. "One of your people photographed me leaving a certain house on Saltmarket Street at two in the morning, {player}. I want the negatives. I also want the lady's name."`,
    options: [
      { id: 'deal', label: 'Hand them over, keep her out of it', hint: 'A judge owes you',
        outcomes: [{ chance: 1, text: `Pike takes the envelope with a hand that is not quite steady. Within a month, three of your crew's cases die on technicalities he invents himself.`, effects: { heat: -25, respect: 10, flag: 'delia_protected' } }] },
      { id: 'squeeze', label: 'Keep the negatives. Name a price.', hint: 'Steady money, sharp risk',
        outcomes: [
          { chance: 0.65, text: 'Pike pays on the first of every month, in cash, folded into a church bulletin. He hates you with a purity you almost admire.', effects: { cash: 3000, heat: 5, flag: 'delia_protected' } },
          { chance: 0.35, text: 'Pike calls your bluff and the state attorney in the same afternoon. The negatives go into evidence, and your name onto a subpoena.', effects: { heat: 25, respect: 5, flag: 'delia_protected' } }
        ] },
      { id: 'name', label: 'Give him the negatives and her name', hint: 'Cold, and remembered',
        outcomes: [{ chance: 1, text: 'Pike thanks you warmly. Two days later she is picked up in a morals-squad sweep his court signed off on, and Saltmarket Street learns what your word is worth.', effects: { heat: -30, respect: -15, flag: 'delia_named' } }] },
      { id: 'herald', label: 'Sell the prints to Lena Price', hint: 'Front page',
        outcomes: [{ chance: 1, text: 'The Herald runs it above the fold: a Superior Court judge, a Saltmarket doorway, 2:04 a.m. Pike tells reporters he was visiting a sick friend.', effects: { cash: 2000, heat: 10, news: 'HERALD: Judge Harlan Pike photographed leaving a Saltmarket Street house at 2:04 a.m. "Visiting a sick friend," says the judge.' } }] }
    ]
  },
  // Delia Ashe's arc: judge_photograph ('deal' or 'squeeze' keeps her name out of it: delia_protected; 'name' gives
  // it to Pike: delia_named, and the arc never starts) → delia_offer (once) → while she works under your protection:
  // saltmarket_shakedown and delia_better_split (repeatable), delia_one_way when her loyalty runs low. She is an
  // adult who chose this work and sets her own terms; the player sells protection, never her. Treated badly she
  // leaves town on her own (STORY_CREW.delia). Nobody owns her, nobody holds her, and she never comes back.
  {
    id: 'delia_offer', npc: 'delia', weight: 30, minRank: 6, when: { flag: 'delia_protected', noFlag: ['delia_named', 'delia_met'] },
    title: 'The Lady from the Photograph',
    text: `A woman in a camel coat is waiting in your booth, gloves folded on the table. "Delia Ashe. You kept my name out of Pike's mouth, {player}. So: my clients, my rates, my rooms. You keep the morals squad off my door. I name the split."`,
    options: [
      { id: 'take', label: 'Shake on her terms', hint: 'Your protection, her terms',
        outcomes: [{ chance: 1, text: `She names the split and you shake on it. "Saturdays, in cash, counted twice. Nobody from your crew comes upstairs." She is already pulling on her gloves.`, effects: { flag: 'delia_met', joinCrew: 'delia', respect: 5 } }] },
      { id: 'ticket', label: 'Stake her a fresh start elsewhere', hint: 'She leaves town', cost: 400,
        outcomes: [{ chance: 1, text: `She counts it once and tucks it into her glove. "The coast, then. Nobody there knows Pike." She takes the night train, and Saltmarket Street hears who paid.`, effects: { flag: ['delia_met', 'delia_left'], respect: 8 } }] },
      { id: 'decline', label: 'Pay for her coffee and pass', hint: 'No deal',
        outcomes: [{ chance: 1, text: `"Then we're square." She pulls on her gloves one finger at a time and leaves without looking back. Saltmarket Street will find her another protector.`, effects: { flag: 'delia_met' } }] }
    ]
  },
  {
    id: 'saltmarket_shakedown', npc: 'delia', weight: 8, minRank: 6, cooldown: 360, when: { role: 'courtesan' },
    title: 'A Bad Night on Saltmarket',
    text: `Delia comes by at noon, still in last night's coat. "A morals-squad sergeant named Brandt kicked in my door at two this morning. He wants an envelope every Friday, or he books my regulars by name. Keeping his kind off my door was the deal, {player}."`,
    options: [
      { id: 'pay', label: 'Put Brandt on an envelope', hint: 'Her door stays shut', cost: 500,
        outcomes: [{ chance: 1, text: 'Brandt takes his envelope in a church parking lot and forgets Saltmarket Street exists. Delia hears about it before you get home.', effects: { crewLoyalty: 15, heat: -5 } }] },
      { id: 'muscle', label: 'Send your Muscle to see Brandt', hint: 'Loud, and personal', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'Your muscle meets Brandt in a stairwell and explains the neighborhood. He asks for a transfer to the harbor. Delia sends over a bottle of good rye.', effects: { crewLoyalty: 20, respect: 10, heat: 8 } },
          { chance: 0.4, text: 'Brandt goes down the stairs and comes back with six uniforms. Her door stays shut, but your name is in a police report now.', effects: { crewLoyalty: 10, heat: 18 } }
        ] },
      { id: 'shrug', label: 'Tell her to pay Brandt herself', hint: 'Her problem now',
        outcomes: [{ chance: 1, text: `"Myself," Delia repeats. She pays Brandt out of her own book that Friday, and she remembers whose name was on the deal.`, effects: { crewLoyalty: -25 } }] },
      { id: 'cut', label: 'Raise your cut to cover it', hint: 'Cash now',
        outcomes: [{ chance: 1, text: 'She pays the bigger cut on Saturday, to the dollar, without a word. That night she buys a railroad timetable and reads it twice.', effects: { cash: 400, crewLoyalty: -40 } }] }
    ]
  },
  {
    id: 'delia_better_split', npc: 'delia', weight: 7, minRank: 6, cooldown: 480, when: { role: 'courtesan' },
    title: 'A Better Split',
    text: `Delia lays her book on your desk, open to the month. "My regulars doubled since your name went on my door, {player}, and so did your end. I want a better split. I am asking once, and politely."`,
    options: [
      { id: 'raise', label: 'Give her the better split', hint: 'Her cut goes up',
        outcomes: [{ chance: 1, text: `She writes the new split in her book and turns it around for you to initial. "Pleasure doing business." She means it, mostly.`, effects: { crewWageMult: 1.15, crewLoyalty: 25 } }] },
      { id: 'bonus', label: 'A cash bonus instead', hint: 'One envelope, no promises', cost: 300,
        outcomes: [
          { chance: 0.6, text: `She weighs the envelope in her hand. "This time." The split stays where it is, and so does she.`, effects: { crewLoyalty: 10 } },
          { chance: 0.4, text: `"Money I already earned," she says, and puts it in her purse anyway. The split stays put. So does the chill.`, effects: { crewLoyalty: 3 } }
        ] },
      { id: 'refuse', label: 'Keep the split as it is', hint: 'She takes note',
        outcomes: [{ chance: 1, text: 'Delia closes her book without a word and goes back to Saltmarket Street. Her next payment arrives on time, counted, and very cold.', effects: { crewLoyalty: -20 } }] }
    ]
  },
  {
    id: 'delia_one_way', npc: 'delia', weight: 30, minRank: 6, when: { role: 'courtesan', lowLoyalty: true },
    title: 'A One-Way Ticket',
    text: `A one-way ticket to the coast lies on your desk next to Delia's gloves. "Bought it myself, {player}. I came to say it to your face: you stopped keeping your end. Give me a reason not to use it."`,
    options: [
      { id: 'square', label: 'Pay what you owe her, and then some', hint: 'Win her back', cost: 600,
        outcomes: [{ chance: 1, text: `You count out what you owe her, with interest. She tears the ticket in half, slowly. "One more chance, {player}. I won't buy another."`, effects: { crewLoyalty: 40 } }] },
      { id: 'split', label: 'Offer her a better split', hint: 'Her cut +20%',
        outcomes: [{ chance: 1, text: `She takes the better split, and the ticket too. "That one's for next time," she says, and goes back to work.`, effects: { crewWageMult: 1.2, crewLoyalty: 30 } }] },
      { id: 'go', label: 'Wish her luck and hold the door', hint: 'She leaves town',
        outcomes: [{ chance: 1, text: 'You hold the door. Delia takes her ticket, her book and her coat, and leaves on the morning express, square with nobody but herself.', effects: { removeCrew: true, news: 'A door on Saltmarket Street went dark this week: Delia Ashe left {city} on the morning express, on her own schedule. {player} held the door.' } }] }
    ]
  },
  {
    id: 'ferry_street', npc: 'consigliere', weight: 8, minRank: 6, when: { minCrew: 2 },
    title: 'Ferry Street Went Loud',
    text: `Ferro hangs up very gently. "Ferry Street went loud. A Vescari soldier is dead on the sidewalk, {crew} has a bullet in the shoulder, and there are eleven shell casings and a lot of blood between them. Police are four minutes out."`,
    options: [
      { id: 'doc', label: 'Get {crew} to Doc Amsel', hint: 'Save your soldier', cost: 800,
        outcomes: [{ chance: 1, text: 'Doc Amsel digs the bullet out on a pool table and stitches by flashlight. {crew} will live, and will never forget whose car came back.', effects: { hurtCrew: 90, crewLoyalty: 20, heat: 15 } }] },
      { id: 'scrub', label: 'Have your Muscle scrub the scene', hint: 'Bleach and a hose', requires: { role: 'muscle' },
        boost: { role: 'muscle', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'Bleach, a garden hose, eleven casings in the river. The police find a dead man on a clean sidewalk, and {crew} sweats out the bullet over a bottle of rye.', effects: { heat: 5, respect: 15, hurtCrew: 150 } },
          { chance: 0.4, text: 'A widow on the third floor watched the whole thing through her curtains, and she has excellent eyesight.', effects: { heat: 25, hurtCrew: 150 } }
        ] },
      { id: 'lawyer', label: 'Have your Lawyer build an alibi', hint: 'Paper over blood', requires: { role: 'lawyer' },
        outcomes: [{ chance: 1, text: 'By dawn {crew} spent the night at a christening in Little Palermo, with forty witnesses and a photo of the cake. The bullet hole is a hunting accident.', effects: { heat: 8, hurtCrew: 120, crewLoyalty: 10 } }] },
      { id: 'leave', label: 'Leave {crew} on the curb', hint: 'Cut your losses',
        outcomes: [{ chance: 1, text: 'A patrol car finds {crew} bleeding on the curb, and the hospital bed comes with a cop beside it. The rest of the crew saw who you did not go back for.', effects: { removeCrew: true, loyalty: -12, heat: -5 } }] }
    ]
  },
  {
    id: 'lantern_fire', npc: 'madam', weight: 12, minRank: 7, when: { flag: ['vice_open', 'madam_partner', 'odette_book'], noFlag: ['madam_betrayed', 'lantern_fire'] },
    title: 'The Lantern House Burns',
    text: `The Lantern House burned last night. Everyone got out. Odette stands on the sidewalk in black silk, with blood on her cuff that is not hers. "One of the Vescari torches was slow. He told me who sent him before he stopped talking. I want the rest."`,
    options: [
      { id: 'hit', label: 'Send your Triggerman to the Vescaris', hint: 'Blood for blood', requires: { role: 'triggerman' },
        boost: { role: 'triggerman', per: 0.1 },
        outcomes: [
          { chance: 0.6, text: 'By morning there are three chalk outlines outside the Vescari social club, a single rose on each. Odette sends no thanks. She does not need to.', effects: { flag: 'lantern_fire', respect: 40, heat: 25, news: 'Three Vescari soldiers found dead outside their social club, a rose on each. Saltmarket Street calls it a receipt from {player}.' } },
          { chance: 0.4, text: 'The Vescaris were waiting behind sandbags. Your triggerman drops two of them and limps home with a bullet in the thigh, and the war drags on.', effects: { flag: 'lantern_fire', respect: 20, heat: 25, cash: -3000 } }
        ] },
      { id: 'rebuild', label: 'Pay to rebuild the Lantern House', hint: 'Brick, steel, a shotgun', cost: 4000,
        outcomes: [{ chance: 1, text: 'New brick, a steel door and a doorman with a shotgun. The new Lantern House opens in a month and outearns the old one by Christmas.', effects: { flag: 'lantern_fire', respect: 15, buff: { kind: 'payout', value: 1, cat: 'vice', uses: 3, label: 'The new Lantern House' } } }] },
      { id: 'walk', label: 'This war is not mine', hint: 'She walks',
        outcomes: [{ chance: 1, text: `Odette looks at you for a long time. "Then I was paying the wrong damn family." She moves her house and her book uptown, and the Avenue hears why.`, effects: { flag: ['lantern_fire', 'madam_betrayed'], respect: -20 } }] }
    ]
  }
];

// Story crew: people who join only through their own dialogue (effect joinCrew: '<key>'), never through the recruit
// pool, and at most once at a time. Keyed by NPCS id: the member is named after the NPC and carries `npc: key`, so the
// client draws the NPC's portrait on the crew card. `role` must be a story role (ROLES[role].story). When loyalty
// runs out she leaves with her own Log line (walkout.log) and Wire item (walkout.wire); firing her logs `fired`.
// Tokens in these lines: {player} {city}. The arc's own events (see Delia Ashe above) set the flags that keep her
// from ever joining twice.
export const STORY_CREW = {
  delia: {
    role: 'courtesan', gender: 'f', seed: 1931, skill: 82, loyalty: 60,
    walkout: {
      log: 'Delia Ashe left on the morning express with one suitcase and her own book. Her note on your desk says: "You were paid to keep my door. You stopped."',
      wire: 'Delia Ashe closed her door on Saltmarket Street and left {city} on the morning express. Word is {player} stopped keeping up their end.'
    },
    fired: 'You ended the arrangement. Delia paid her last cut to the dollar, took her book and her coat, and works Saltmarket Street on her own terms again.'
  }
};

// Short flavor lines shown on the outcome screen. The server picks one at random from the op's own list (keyed by
// op id, optional), its category list and the 'all' list. Tokens: {op} (operation name), {payout} (formatted), {crew} (first name of someone on the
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
      'Not a single window broken. The threat did all the work.',
      'Nobody asked whose blood was on the cuffs when {crew} brought back {payout}. Nobody ever does.'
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
    ],
    // Vice runs from a street corner to a senator's address book, so the category's own lines stay general and
    // each job adds the lines that fit its setting.
    vice: [
      'Red lights, wet streets, open wallets. The cleanest dirty money in town: {payout}.',
      'Nightlife pays cash and never asks for a receipt. Tonight it paid {payout}.',
      'By sunrise the money had been counted twice, and nobody\'s name was anywhere near it: {payout}.'
    ],
    // Lines of their own for some jobs (on top of their category's).
    avenue: [
      'No bad johns on Pell Avenue tonight, and no cops with a hand out. The corner paid {payout}.',
      'The women on the Avenue paid their cut in small bills, and nobody went home with a black eye.',
      'A john got rough on the corner of Pell and Fifth. {crew} walked him into an alley and out of the habit.'
    ],
    burlesque_door: [
      'Feathers, fans and a full house. {crew} counted the cover twice and reported it once: {payout}.',
      'A sailor tried to climb onstage and left by the alley door, on his back. The cover paid {payout}.'
    ],
    cathouse: [
      'Every woman went home with her money, and so did you: {payout}.',
      'Champagne, cigar smoke and a piano nobody listened to. The door took {payout}.',
      'A man in a good suit tried to leave without paying. {crew} explained the rules on the stairs, briefly.',
      'The women set the rates, you kept the door, and the door took {payout}.'
    ],
    grand_party: [
      'A councilman left by the back stairs, a shipping heir by the fire escape. {payout}, discreetly.',
      'Nobody got rough tonight, because {crew} stood where every guest could see.',
      'Everybody got what they paid for, and the photographs stay in the safe. For now.'
    ],
    ivory_book: [
      'Three senators, a phone number that does not exist, and {payout} that never happened.',
      'The women earned a fortune tonight. The book earned more: {payout}.'
    ],
    kneecap: [
      'The deadbeat found the money the moment {crew} found his kneecap. The bookie sends {payout}.',
      'One swing, one scream, one envelope. Saltmarket Street suddenly remembered what it owes.',
      'He paid in full from a hospital bed: {payout}, and a cast that will itch until spring.'
    ],
    cement_shoes: [
      'Two bags of cement, one rowboat, forty feet of black water. The harbor keeps it; you keep {payout}.',
      'The carpet went over the side at 4 a.m. and stayed down. The other family paid {payout} in cash.',
      'As planned, {crew} rowed back alone. The gulls never even looked up.'
    ],
    corner_war: [
      'Eleven shots on Ferris Street, two men down in the gutter, and your dealer back on the corner by midnight.',
      'They ran when the first window broke. The corner is yours again, and so is {payout}.',
      'Afterward {crew} walked the block twice, slowly, so everyone could see. Business reopened at dawn.'
    ],
    pimp_war: [
      'He swung first. He will eat through a straw until spring, and his cash box paid {payout}.',
      'The women he used to hit watched {crew} walk him to the bus depot. His cash box stayed: {payout}.'
    ],
    blackmail_photos: [
      'The councilman looked at eight photographs for a long time, then voted the way you asked: {payout}.',
      'His wife never saw the pictures. His campaign fund paid for that: {payout}.'
    ],
    contract_hit: [
      'One shot through a motel pillow while the marshals watched the parking lot. The client paid {payout}.',
      'The witness never made it to the courthouse, and {crew} was home before the ice machine stopped.',
      'A chalk outline on a motel carpet, a grand jury with nothing to hear, and {payout} in a gym bag.'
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
      'A shopkeeper with a baseball bat cut things short. Partial take: {payout}.',
      'Somebody swung first, {crew} bled all over the back seat, and {payout} still made it home.'
    ],
    drugs: [
      'Half the product turned out to be baking soda. Someone is going to hear about that.',
      'One buyer got cold feet, then they all did. You moved what you could: {payout}.',
      'A rival crew opened up on the stash house. You dragged {payout} out through the glass and the blood.'
    ],
    arms: [
      'One crate was full of rusted junk, and the buyer noticed. Half price it is.',
      'The buyers haggled with their hands on their holsters. Bad manners, worse margins.',
      'A test shot ricocheted off the crates and a buyer went down bleeding. Everybody ran: {payout}.'
    ],
    rackets: [
      'They paid, but only part. Somebody has been telling them you are soft.',
      'The cards went cold and the table got suspicious. You cashed out early with {payout}.'
    ],
    heists: [
      'The vault timer was off by four minutes. You left with what fit in your arms.',
      'A silent alarm, a fast exit, and only half the bags made it to the car.',
      'A guard went for his holster. Now there is blood on the marble and only {payout} in the bags.'
    ],
    vice: [
      'A drunk alderman started a brawl and half the street came out to watch. You saved {payout}.',
      'Somebody tipped the morals squad and everybody ran. The women got out clean; most of the take did not.',
      'A customer pulled a knife on one of the women. {crew} broke his wrist, and the sirens came: {payout}.'
    ],
    kneecap: [
      'He saw the bat and dove out the window. {crew} got his wallet, and some of his blood: {payout}.'
    ],
    cement_shoes: [
      'The carpet came unrolled halfway to the breakwater. The other family paid only {payout} for the mess.'
    ],
    corner_war: [
      'They fired back. You held the corner, barely, with blood on the pavement and only {payout} to show.'
    ],
    pimp_war: [
      'He had a pistol in his sock. Nobody died, but it got loud, and you left with only {payout}.'
    ],
    contract_hit: [
      'A marshal heard the silencer and came out shooting. The witness is dead; the client pays only {payout}.'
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
      'The morals squad raided the back room: the cards, the cash and you, all in the same van.'
    ],
    heists: [
      'The silent alarm was not as silent as promised.',
      'A roadblock at the end of the getaway route. Somebody sold the plan.',
      'One shot, one guard down, a hundred cops on the block. The rest of the night is handcuffs.'
    ],
    vice: [
      'Plainclothes cops came from both ends of the block at once. Somebody drew them a map.',
      'The friendliest customer of the night had a badge in his sock.',
      'Flashbulbs, a police wagon at the curb, your name on the sheet. The women made bail before you did.'
    ],
    kneecap: [
      'He screamed loud enough to wake a patrol car. The cops found you still holding the bat.'
    ],
    cement_shoes: [
      'Harbor patrol had a spotlight, a bullhorn and a very good look at what was in the carpet.'
    ],
    corner_war: [
      'Shots fired, twelve patrol cars and a helicopter. Nobody holds a corner against the whole precinct.'
    ],
    contract_hit: [
      'The witness in room nine was a marshal in a bathrobe. The real one was two states away.'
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
    ],
    vice: [
      'The Feds carry out the guest books with the ledgers. Three congressmen will not sleep tonight.',
      'The Feds kick in every door on Saltmarket Street at dawn. They are mostly interested in yours.'
    ]
  },
  // The Getaway (docs/plays/chase.md): what the report says after a chase. escaped = GOT AWAY (three clean corners),
  // winged = a close call (two), boxed = caught running. {payout} is what you kept in your coat, {op} the job.
  escaped: {
    all: [
      'Three corners, three cruisers in the mirror, and not one of them made the last turn.',
      'You took the bridge with the lights off. Somewhere behind you a cruiser found the canal wall.',
      'Lost them under the overpass. Your coat pocket still holds {payout}.',
      'Black sedan, no plates, gone. Dispatch is still asking which way it turned.',
      'The sirens went left. You went right, and {payout} went with you.',
      'Through the market at fifty, out the far side clean. The cops are writing it up as "lost visual."'
    ]
  },
  winged: {
    all: [
      'Clear, but not clean. The crew walks; the money stays in the evidence room.',
      'A cruiser clipped your bumper on the last corner. Close enough to hear the radio, not to cuff you.',
      'You shook most of them. The one that stuck had your plate, so the judge still gets a word in.',
      'Out the far side with a cracked windshield and half a sentence. Call it a close one.'
    ]
  },
  boxed: {
    all: [
      'Two cruisers across the bridge, one behind. Hands on the wheel where they can see them.',
      'Dead end at the docks. They put you face down on the wet planks for running.',
      'Boxed in under the overpass. Running cost you more than "{op}" ever did.',
      'The desk sergeant does not like a boss who runs. Neither does the judge.',
      'You ran out of street before they ran out of cruisers. Extra paperwork, extra time.'
    ]
  }
};
