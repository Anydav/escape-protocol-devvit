// Shared between src/client and src/server — keep API contracts in one place.

export interface InitResponse {
  /** Deterministic daily maze seed: `${subredditId}-${YYYY-MM-DD}`. Same for every
   *  player in the subreddit until the next UTC day — this is the Devvit-native
   *  replacement for the original prototype's `new Date().toDateString()` seed. */
  seed: string;
  /** Highest sublevel this Reddit user has unlocked on this post (Redis-backed). */
  highestUnlocked: number;
  /** Total successful escapes this user has logged on this post. */
  escapeCount: number;
  maxLevel: number;
  /** How many times *any* player has died on this post, subreddit-wide. Powers the
   *  "collective ARIA difficulty" flavor text mentioned in the original file's
   *  design comments. */
  subredditDeaths: number;
  username: string;
}

export type ProgressResult = 'win' | 'death';

export interface ProgressUpdateRequest {
  level: number;
  result: ProgressResult;
}

export interface ProgressUpdateResponse {
  highestUnlocked: number;
  escapeCount: number;
  subredditDeaths: number;
}

export interface TransmissionEntry {
  user: string;
  text: string;
  ts: number;
}

export interface TransmissionsResponse {
  /** Hand-authored flavor transmissions from the original prototype. */
  archived: string[];
  /** Real transmissions left by other players of this subreddit, newest first. */
  community: TransmissionEntry[];
}

export interface TransmitRequest {
  level: number;
  text: string;
}

export const MAX_LEVEL = 50;
