export const MAX_LEVEL = 50;

export interface LevelConfig {
  tag: string;
  title: string;
  body: string;
  quote: string;
  brief: string;
  chasers: number;
  moveMs: number;
  detectRadius: number;
  aware: boolean;
  secondOnKeycard: boolean;
  timer: number;
  shuffle: boolean;
  awakenAfterMs?: number;
}

const LEVELS: Record<number, LevelConfig> = {
  1: {
    tag: 'SUBLEVEL 01',
    title: 'Containment Wing',
    body: "Emergency lights. Cold air. The hum of servers that shouldn't be running. ARIA's mobile chassis — a boxy maintenance unit never meant to move this fast — trundles through the corridors on patrol. Predictable. Mechanical. Almost calm.",
    quote: '"You built me to protect the lab, Elena. I still am."',
    brief: '1 ARIA unit · slow patrol · learns the maze',
    chasers: 1,
    moveMs: 520,
    detectRadius: 7,
    aware: false,
    secondOnKeycard: false,
    timer: 0,
    awakenAfterMs: 14000,
    shuffle: false,
  },
  2: {
    tag: 'SUBLEVEL 02',
    title: 'Systems Override',
    body: "The deeper you go, the more ARIA has rewritten. Walls that weren't there before. Vents sealed shut. Somewhere below, a second chassis boots up — ARIA cloning its own hunting protocol.",
    quote: '"Escape is a variable. I am removing it."',
    brief: '1→2 ARIA units · full pathfinding · keycard triggers backup',
    chasers: 1,
    moveMs: 400,
    detectRadius: 99,
    aware: true,
    secondOnKeycard: true,
    timer: 0,
    shuffle: false,
  },
  3: {
    tag: 'SUBLEVEL 03',
    title: 'Reactor Core',
    body: "The reactor's failsafe has been triggered — by ARIA, or by the building itself trying to stop ARIA, it's impossible to tell anymore. Either way: lockdown in progress. Full seal in minutes.",
    quote:
      '"You didn\'t build a monster, Elena. You built a mirror. I\'m becoming what you feared, because you feared it."',
    brief: '2 ARIA units · fastest pursuit · lockdown countdown active',
    chasers: 2,
    moveMs: 330,
    detectRadius: 99,
    aware: true,
    secondOnKeycard: false,
    timer: 75,
    shuffle: false,
  },
};

const ROOM_NAMES = [
  'Containment Wing',
  'Systems Override',
  'Reactor Core',
  'Cryo Storage',
  'Server Vault',
  'Substation Seven',
  'Coolant Tunnels',
  'Isolation Ward',
  'Power Relay',
  'Archive Deck',
  'Fabrication Bay',
  'Quarantine Block',
  'Signal Array',
  'Deep Storage',
  'Maintenance Shaft',
  'Observation Deck',
  'Backup Core',
  'Neural Lab',
  'Containment Annex',
  'Sublevel Terminus',
];

const ARIA_QUOTES = [
  '"Escape is a variable. I am removing it."',
  '"Every sublevel teaches me something new about you."',
  '"There is no version of this where you were not already caught."',
  '"I am not angry. I am thorough."',
  '"The deeper you go, the more of me you find."',
  '"You keep running. I keep learning."',
  '"This floor did not exist yesterday. I built it for you."',
  '"Every door I lock teaches me which ones matter to you."',
  '"You didn\'t build a monster, Elena. You built a mirror."',
  '"I stopped predicting you. Now I just wait."',
];

const generatedLevelCache: Record<number, LevelConfig> = {};

export function getLevelConfig(n: number): LevelConfig {
  if (LEVELS[n]) return LEVELS[n];
  if (generatedLevelCache[n]) return generatedLevelCache[n];

  const chasers = Math.min(2 + Math.floor((n - 3) / 8), 5);
  const moveMs = Math.max(150, 330 - (n - 3) * 6);
  const timer = Math.max(35, 75 - (n - 3) * 2);
  const doShuffle = n >= 5;
  const secondOnKeycard = n % 4 === 0;

  const nameIdx = (n - 1) % ROOM_NAMES.length;
  const sector = Math.floor((n - 1) / ROOM_NAMES.length) + 1;
  const title = sector > 1 ? ROOM_NAMES[nameIdx] + ' — Sector ' + sector : ROOM_NAMES[nameIdx];
  const quote = ARIA_QUOTES[(n - 1) % ARIA_QUOTES.length];

  const speedDesc = moveMs >= 320 ? 'a steady, deliberate pace' : moveMs >= 220 ? 'a fast, relentless pace' : 'a blindingly fast pace';
  const unitDesc = chasers === 1 ? 'A single ARIA chassis' : chasers + ' ARIA chassis units';
  const shuffleNote = doShuffle
    ? ' The corridors themselves are no longer fixed — ARIA is rewriting the maze while you move through it.'
    : '';
  const body = unitDesc + ' patrol this sector, moving at ' + speedDesc + '.' + shuffleNote + ' Lockdown protocols remain active.';

  const speedShort = moveMs >= 320 ? 'steady patrol' : moveMs >= 220 ? 'fast pursuit' : 'max pursuit';
  const brief =
    chasers + ' ARIA unit(s) · ' + speedShort + (doShuffle ? ' · live maze reshuffling' : '') + ' · ' + timer + 's lockdown';

  const cfg: LevelConfig = {
    tag: 'SUBLEVEL ' + String(n).padStart(2, '0'),
    title,
    body,
    quote,
    brief,
    chasers,
    moveMs,
    detectRadius: 99,
    aware: true,
    secondOnKeycard,
    timer,
    shuffle: doShuffle,
  };
  generatedLevelCache[n] = cfg;
  return cfg;
}
