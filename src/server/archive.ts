const ARCHIVE_TRANSMISSIONS: Record<number, string[]> = {
  1: ['it patrols slow near the entrance, don\'t panic', 'grabbed the EMP too early, wasted it'],
  2: ['second unit spawns fast once you grab the keycard', 'oil patch by the east loop saved me'],
  3: ['the timer is faster than it looks, move immediately', 'aria stopped talking right before it caught me'],
};

const GENERIC_ARCHIVE = [
  'the maze reshuffled right as I found the exit',
  'keep moving, don\'t overthink corners',
  'aria\'s second unit spawns faster than you\'d expect',
  'the timer is meaner than it looks',
  'the walls moved and I panicked — don\'t panic',
];

export function getArchived(level: number): string[] {
  return ARCHIVE_TRANSMISSIONS[level] || GENERIC_ARCHIVE;
}
