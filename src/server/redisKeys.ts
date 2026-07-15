// Centralized Redis key builders so every route agrees on the namespace shape.
// Everything is scoped under the postId, so a fresh "Create Escape Protocol post"
// gets its own clean set of progress/transmission/death counters.

export const keys = {
  userProgress: (postId: string, userId: string) => `ep:${postId}:user:${userId}`,
  levelTransmissions: (postId: string, level: number) => `ep:${postId}:level:${level}:transmissions`,
  levelDeaths: (postId: string, level: number) => `ep:${postId}:level:${level}:deaths`,
  subredditDeaths: (postId: string) => `ep:${postId}:deaths:total`,
};

export function todayUTC(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD, UTC
}
