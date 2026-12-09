// Name and nickname generator for NPC crew. Port Carmine is a port city: every neighborhood came off a
// different boat. Names are fictional combinations; famous real (and famous fictional) gangster names are
// deliberately left out.
import { pick } from './rng.js';

// Heritage groups keep first and last names plausible together. A minority of names mix groups (as real
// families do).
export const HERITAGES = {
  italian: {
    m: ['Salvatore', 'Vincenzo', 'Dominic', 'Enzo', 'Luca', 'Rocco', 'Angelo', 'Gianni', 'Paolo', 'Franco', 'Sergio', 'Aldo', 'Tommaso', 'Nunzio', 'Raffaele', 'Corrado', 'Ettore', 'Massimo'],
    f: ['Gina', 'Rosaria', 'Teresa', 'Lucia', 'Francesca', 'Carla', 'Donatella', 'Giulia', 'Serafina', 'Antonella', 'Marisa', 'Ornella'],
    last: ['Moretti', 'Ricci', 'Esposito', 'Marchetti', 'Lombardi', 'Caruso', 'Ferrante', 'Bianchi', 'Santoro', 'DeLuca', 'Fiore', 'Pellegrino', 'Testa', 'Vitale', 'Mancuso', 'Orsini', 'Barone', 'Cardone', 'Rinaldi', 'Zanetti', 'Amato', 'Benedetto']
  },
  irish: {
    m: ['Declan', 'Seamus', 'Patrick', 'Brendan', 'Liam', 'Callum', 'Finn', 'Desmond', 'Cormac', 'Ronan', 'Kieran', 'Eamon'],
    f: ['Siobhan', 'Maeve', 'Aoife', 'Niamh', 'Brigid', 'Colleen', 'Orla', 'Fiona', 'Deirdre'],
    last: ['Doyle', 'Gallagher', 'Byrne', 'Flanagan', 'Kavanagh', 'Quinn', 'Brennan', 'Donnelly', 'Keane', 'Rafferty', 'Mulroney', "O'Rourke", 'McCann', 'Fitzgerald', 'Callahan', 'Hennessy']
  },
  jewish: {
    m: ['Avi', 'Saul', 'Isaac', 'Eli', 'Mordecai', 'Benny', 'Hershel', 'Leo', 'Sol', 'Nathan', 'Reuben', 'Mendel'],
    f: ['Esther', 'Miriam', 'Hannah', 'Rivka', 'Leah', 'Shira', 'Naomi', 'Yael', 'Bella'],
    last: ['Feldman', 'Kaplan', 'Rosen', 'Abramowitz', 'Weiss', 'Goldberg', 'Mandelbaum', 'Shapiro', 'Katz', 'Levin', 'Brodsky', 'Adler', 'Horowitz', 'Silverstein', 'Friedman']
  },
  polish: {
    m: ['Tadeusz', 'Kazimierz', 'Jerzy', 'Stan', 'Wojtek', 'Marek', 'Bogdan', 'Pawel', 'Zbigniew', 'Lech'],
    f: ['Agnieszka', 'Kasia', 'Halina', 'Zofia', 'Marta', 'Jadwiga', 'Ewa', 'Danuta'],
    last: ['Nowak', 'Wozniak', 'Kaminski', 'Zielinski', 'Mazur', 'Grabowski', 'Jablonski', 'Sobczak', 'Pawlak', 'Krawczyk', 'Wisniewski', 'Kowalczyk']
  },
  puertoRican: {
    m: ['Hector', 'Luis', 'Javier', 'Rafael', 'Angel', 'Edwin', 'Ramon', 'José', 'Wilfredo', 'Nelson'],
    f: ['Marisol', 'Yesenia', 'Carmen', 'Lourdes', 'Ivelisse', 'Nilda', 'Beatriz', 'Migdalia'],
    last: ['Rivera', 'Colón', 'Figueroa', 'Santiago', 'Velázquez', 'Ortiz', 'Rosario', 'Cruz', 'Pagán', 'Quiñones', 'Serrano', 'Acevedo']
  },
  mexican: {
    m: ['Alejandro', 'Mateo', 'Diego', 'Emilio', 'Rodrigo', 'Arturo', 'Ernesto', 'Ignacio', 'Octavio', 'Ruben', 'Lorenzo'],
    f: ['Guadalupe', 'Ximena', 'Paloma', 'Esperanza', 'Valeria', 'Itzel', 'Dolores', 'Luz', 'Renata'],
    last: ['Hernández', 'Morales', 'Castañeda', 'Ibarra', 'Navarro', 'Salazar', 'Mendoza', 'Villarreal', 'Zamora', 'Treviño', 'Cárdenas', 'Robles']
  },
  russian: {
    m: ['Dmitri', 'Yuri', 'Anatoly', 'Grigori', 'Viktor', 'Sergei', 'Pavel', 'Oleg', 'Boris', 'Arkady', 'Lev'],
    f: ['Anya', 'Katya', 'Svetlana', 'Irina', 'Oksana', 'Natasha', 'Ludmila', 'Vera'],
    last: ['Volkov', 'Petrov', 'Sokolov', 'Morozov', 'Orlov', 'Belov', 'Zaitsev', 'Kuznetsov', 'Lebedev', 'Gromov', 'Abramov', 'Yermakov']
  },
  chinese: {
    m: ['Wei', 'Jun', 'Kai', 'Ming', 'Feng', 'Tao', 'Hao', 'Jian', 'Liang', 'Bo'],
    f: ['Mei', 'Lian', 'Xiu', 'Ling', 'Yan', 'Jing', 'Hua', 'Fang'],
    last: ['Chen', 'Wong', 'Lau', 'Cheung', 'Zhao', 'Leung', 'Tang', 'Huang', 'Lin', 'Kwan', 'Fong', 'Yip']
  },
  blackAmerican: {
    m: ['Darnell', 'Terrence', 'Andre', 'Malik', 'Jerome', 'Reggie', 'Cornelius', 'Isaiah', 'Otis', 'Tyrell', 'Lamont', 'Clarence', 'Booker', 'Calvin'],
    f: ['Keisha', 'Tamika', 'Latoya', 'Imani', 'Nia', 'Denise', 'Yolanda', 'Ebony', 'Shanice', 'Loretta', 'Odessa'],
    last: ['Washington', 'Jefferson', 'Coleman', 'Freeman', 'Bradford', 'Whitaker', 'Simmons', 'Haynes', 'Bell', 'Brooks', 'Pryor', 'Banks', 'Gaines', 'Merriweather']
  },
  greek: {
    m: ['Nikos', 'Stavros', 'Kostas', 'Dimitrios', 'Yannis', 'Spiros', 'Takis', 'Christos', 'Theo', 'Vasilis'],
    f: ['Eleni', 'Despina', 'Katerina', 'Sofia', 'Ioanna', 'Xanthe', 'Daphne', 'Thalia'],
    last: ['Papadakis', 'Kouris', 'Antonopoulos', 'Mavros', 'Karras', 'Dimitriou', 'Galanis', 'Stathopoulos', 'Vlachos', 'Economou']
  }
};

// Street names that suit anybody.
export const NICKNAMES = [
  'Knuckles', 'Smokes', 'Slick', 'Ace', 'Socks', 'Two-Bits', 'Ghost', 'Whisper', 'Tiny', 'Moose', 'Rabbit', 'Cricket',
  'Sparrow', 'Matchstick', 'Pockets', 'Nickels', 'Dimes', 'Brass', 'Velvet', 'Silk', 'Razor', 'Needles', 'Splinter',
  'Sticks', 'Ratchet', 'Monk', 'Preacher', 'Deacon', 'Doc', 'Professor', 'Shades', 'Hush', 'Sneakers', 'Jinx',
  'Clover', 'Domino', 'Dice', 'Snake Eyes', 'Cherry', 'Pepper', 'Sugar', 'Midnight', 'Cinders', 'Ashes', 'Patches',
  'Bones', 'Spider', 'Weasel', 'Bulldog', 'Crowbar', 'Wrench', 'Hammer', 'Keys', 'Static', 'Echo', 'Saint',
  'Sleepy', 'Twitch', 'Biscuit', 'Peanut', 'Meatball', 'Gravy', 'Payday', 'Quarters', 'Sixpence', 'Hacksaw',
  'Lockjaw', 'Glass Jaw', 'Four Eyes', 'Mumbles', 'Chatter', 'Sunday', 'Cufflinks', 'Pinstripe', 'Tuesday',
  'Vinegar', 'Fog', 'Crow', 'Magpie', 'Jackknife', 'Pennywhistle', 'Thimble', 'Corkscrew', 'Rook', 'Bishop'
];

// Street names that grow out of the job.
export const ROLE_NICKNAMES = {
  lookout: ['Hawk', 'Periscope', 'Owl', 'Radar', 'Eyeball', 'Sentry'],
  dealer: ['Candy', 'Corner', 'Sweets', 'Nickel Bag', 'Pharmacy', 'Two-for-One'],
  muscle: ['Brick', 'Anvil', 'Tank', 'Fridge', 'Sledge', 'Boulder'],
  driver: ['Wheels', 'Gears', 'Clutch', 'Redline', 'Skid', 'Turbo'],
  gunrunner: ['Crates', 'Caliber', 'Trunk', 'Holster', 'Powder', 'Cargo'],
  cook: ['Bunsen', 'Beaker', 'Chef', 'Kettle', 'Fumes', 'Burner'],
  accountant: ['Abacus', 'Pencil', 'Decimal', 'Ledger', 'Comma', 'Receipt'],
  lawyer: ['Counselor', 'Objection', 'Fine Print', 'Loophole', 'Briefcase', 'Habeas'],
  hacker: ['Glitch', 'Pixel', 'Modem', 'Backdoor', 'Cipher', 'Byte'],
  triggerman: ['Quiet', 'Ten Paces', 'Last Call', 'Steady', 'Closer', 'Requiem']
};

const HERITAGE_LIST = Object.values(HERITAGES);
export const MALE_FIRST = HERITAGE_LIST.flatMap((h) => h.m);
export const FEMALE_FIRST = HERITAGE_LIST.flatMap((h) => h.f);
export const SURNAMES = HERITAGE_LIST.flatMap((h) => h.last);

/**
 * @param {() => number} rng
 * @param {'m'|'f'} gender
 * @param {string} [role] ROLES id, used for job-flavored nicknames
 * @param {{ nickChance?: number }} [opts]
 * @returns {{ name: string, nick: string | null }}
 */
export function generateName(rng, gender, role, { nickChance = 0.6 } = {}) {
  const family = pick(rng, HERITAGE_LIST);
  // One in five crew members has a first name from another neighborhood.
  const firstFrom = rng() < 0.2 ? pick(rng, HERITAGE_LIST) : family;
  const first = pick(rng, gender === 'f' ? firstFrom.f : firstFrom.m);
  const last = pick(rng, family.last);
  let nick = null;
  if (rng() < nickChance) {
    const roleNicks = ROLE_NICKNAMES[role];
    nick = roleNicks && rng() < 0.35 ? pick(rng, roleNicks) : pick(rng, NICKNAMES);
  }
  return { name: `${first} ${last}`, nick };
}
