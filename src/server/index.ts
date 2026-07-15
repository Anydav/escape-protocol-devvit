/**
 * ESCAPE PROTOCOL — Devvit Web server
 * ------------------------------------------------------------------
 * Hono app, served via @hono/node-server's serve(), with devvit's own
 * createServer passed in as the server factory and getServerPort() for
 * the port — the confirmed official Devvit Web + Hono bootstrap pattern.
 *
 * Redis calls stick to plain, confirmed shapes: zRange(key, start, stop)
 * with no options object, and no zRemRangeByRank — trimming is done by
 * reading the overflow and removing it with zRem.
 *
 * Routes never throw / 500 just because postId or userId is missing (e.g.
 * a logged-out preview render) — they fall back to safe defaults instead.
 *
 * The /internal/menu/create-post route always responds with HTTP 200
 * regardless of success/failure — Reddit's menu-action handler reads the
 * showToast/navigateTo directive from the body, and appears to only do so
 * on a 200 status. A non-2xx here silently drops the toast with no error
 * shown at all, which was the original bug.
 */
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { context, createServer, getServerPort, redis, reddit } from '@devvit/web/server';
import type {
  InitResponse,
  ProgressUpdateRequest,
  ProgressUpdateResponse,
  TransmissionsResponse,
  TransmissionEntry,
  TransmitRequest,
} from '../shared/types';
import { MAX_LEVEL } from '../shared/types';
import { keys, todayUTC } from './redisKeys';
import { getArchived } from './archive';

const app = new Hono();

// Resolve "who is asking" for the current request. Falls back to the Reddit
// username, and finally to 'anonymous', if context.userId isn't populated.
async function currentUser(): Promise<{ id: string; name: string }> {
  const { userId } = context;
  let username: string | null = null;
  try {
    username = (await reddit.getCurrentUsername()) ?? null;
  } catch {
    username = null;
  }
  const name = username ?? userId ?? 'anonymous';
  const id = userId ?? username ?? 'anonymous';
  return { id, name };
}

// ---------------------------------------------------------------------------
// GET /api/init — bootstraps the title screen: today's maze seed (shared by
// the whole subreddit, regenerates every 24h) + this player's saved progress.
// Falls back to safe defaults instead of erroring when there's no postId
// (e.g. a logged-out preview render outside a real post).
// ---------------------------------------------------------------------------
app.get('/api/init', async (c) => {
  try {
    const { postId, subredditId } = context;
    const { id: userId, name: username } = await currentUser();

    let highestUnlocked = 1;
    let escapeCount = 0;
    let subredditDeaths = 0;

    if (postId) {
      const progress = await redis.hGetAll(keys.userProgress(postId, userId));
      highestUnlocked = Number(progress?.unlocked ?? '1') || 1;
      escapeCount = Number(progress?.escapes ?? '0') || 0;
      const deathsRaw = await redis.get(keys.subredditDeaths(postId));
      subredditDeaths = Number(deathsRaw ?? '0') || 0;
    }

    const body: InitResponse = {
      seed: `${subredditId ?? 'sub'}-${todayUTC()}`,
      highestUnlocked,
      escapeCount,
      maxLevel: MAX_LEVEL,
      subredditDeaths,
      username,
    };
    return c.json(body);
  } catch (err) {
    console.error('GET /api/init failed', err);
    return c.json({ error: 'init_failed' }, 500);
  }
});

// ---------------------------------------------------------------------------
// GET /api/transmissions/:level — "Final Transmissions" archive shown on the
// death screen: hand-authored flavor lines + real messages left by other
// players of this subreddit on this same post.
// ---------------------------------------------------------------------------
app.get('/api/transmissions/:level', async (c) => {
  try {
    const { postId } = context;
    const level = Math.max(1, Math.min(MAX_LEVEL, Number(c.req.param('level')) || 1));
    const archived = getArchived(level);

    let community: TransmissionEntry[] = [];
    if (postId) {
      const key = keys.levelTransmissions(postId, level);
      // Plain ascending range by score (score = ms timestamp) — oldest first.
      // Reverse in JS to get newest first, then take the top 20.
      const raw = await redis.zRange(key, 0, -1);
      community = (raw ?? [])
        .map((entry) => {
          try {
            return JSON.parse(entry.member) as TransmissionEntry;
          } catch {
            return null;
          }
        })
        .filter((x): x is TransmissionEntry => !!x)
        .reverse()
        .slice(0, 20);
    }

    const body: TransmissionsResponse = { archived, community };
    return c.json(body);
  } catch (err) {
    console.error('GET /api/transmissions failed', err);
    return c.json({ error: 'transmissions_failed' }, 500);
  }
});

// ---------------------------------------------------------------------------
// POST /api/progress — called on win (unlocks next sublevel, bumps escape
// count) or on death (bumps the subreddit's collective death counter).
// ---------------------------------------------------------------------------
app.post('/api/progress', async (c) => {
  try {
    const { postId } = context;
    const payload = await c.req.json<ProgressUpdateRequest>();
    const level = Math.max(1, Math.min(MAX_LEVEL, Number(payload.level) || 1));

    if (!postId) {
      const body: ProgressUpdateResponse = { highestUnlocked: 1, escapeCount: 0, subredditDeaths: 0 };
      return c.json(body);
    }

    const { id: userId } = await currentUser();
    const progressKey = keys.userProgress(postId, userId);
    const existing = await redis.hGetAll(progressKey);
    let highestUnlocked = Number(existing?.unlocked ?? '1') || 1;
    let escapeCount = Number(existing?.escapes ?? '0') || 0;

    if (payload.result === 'win') {
      highestUnlocked = Math.max(highestUnlocked, Math.min(level + 1, MAX_LEVEL));
      escapeCount += 1;
      await redis.hSet(progressKey, {
        unlocked: String(highestUnlocked),
        escapes: String(escapeCount),
      });
    } else {
      await redis.incrBy(keys.levelDeaths(postId, level), 1);
      await redis.incrBy(keys.subredditDeaths(postId), 1);
    }

    const subredditDeaths = Number((await redis.get(keys.subredditDeaths(postId))) ?? '0') || 0;
    const body: ProgressUpdateResponse = { highestUnlocked, escapeCount, subredditDeaths };
    return c.json(body);
  } catch (err) {
    console.error('POST /api/progress failed', err);
    return c.json({ error: 'progress_failed' }, 500);
  }
});

// ---------------------------------------------------------------------------
// POST /api/transmit — separate from /api/progress on purpose: leaving a
// Final Transmission on the death screen shouldn't re-increment the death
// counter if the player pauses to type before retrying.
// ---------------------------------------------------------------------------
app.post('/api/transmit', async (c) => {
  try {
    const { postId } = context;
    const payload = await c.req.json<TransmitRequest>();
    const level = Math.max(1, Math.min(MAX_LEVEL, Number(payload.level) || 1));
    const text = (payload.text ?? '').trim().slice(0, 90);

    if (!text || !postId) {
      return c.json({ ok: false });
    }

    const { name: username } = await currentUser();
    const entry: TransmissionEntry = { user: username, text, ts: Date.now() };
    const txKey = keys.levelTransmissions(postId, level);
    await redis.zAdd(txKey, { member: JSON.stringify(entry), score: entry.ts });

    // Keep only the most recent 50 transmissions per level per post. No
    // zRemRangeByRank here (unconfirmed on this @devvit/web release) — instead
    // read the full ascending (oldest-first) range and zRem anything beyond
    // the cap directly.
    const all = await redis.zRange(txKey, 0, -1);
    if (all.length > 50) {
      const stale = all.slice(0, all.length - 50);
      await Promise.all(stale.map((entry) => redis.zRem(txKey, [entry.member])));
    }

    return c.json({ ok: true });
  } catch (err) {
    console.error('POST /api/transmit failed', err);
    return c.json({ error: 'transmit_failed' }, 500);
  }
});

// ---------------------------------------------------------------------------
// Menu action: "Create Escape Protocol post" (moderator-only, subreddit menu).
// Wired up via devvit.json -> menu.items[0].endpoint.
// ---------------------------------------------------------------------------
// NOTE: this response is read by Devvit's own menu-action handler, not by our
// client code — it only seems to apply the showToast/navigateTo directive on
// an HTTP 200. Returning 400/500 here silently drops the toast (this was the
// "create post refuses to work, no error at all" bug), so every branch below
// returns 200 regardless of success/failure.
app.post('/internal/menu/create-post', async (c) => {
  try {
    const { subredditName } = context;
    if (!subredditName) {
      return c.json({ showToast: 'Could not determine the current subreddit.' });
    }
    // IMPORTANT: submitPost() creates a plain post with no custom rendering
    // attached at all — it looked like it "worked" (title/author were right)
    // but nothing ever showed because Reddit didn't know to attach our
    // splash/game entrypoints. submitCustomPost() + entry: 'default' is what
    // actually wires this post to the entrypoints registered in devvit.json.
    const post = await reddit.submitCustomPost({
      subredditName,
      title: 'ESCAPE PROTOCOL — daily ARIA containment breach',
      entry: 'default',
    });
    return c.json({ showToast: 'Post created!', navigateTo: `https://www.reddit.com${post.permalink}` });
  } catch (err) {
    console.error('create-post menu action failed', err);
    return c.json({ showToast: 'Failed to create post.' });
  }
});

app.get('/api/health', (c) => c.json({ ok: true }));

// ---------------------------------------------------------------------------
// BOOTSTRAP — confirmed official pattern: @hono/node-server's serve() takes
// devvit's own createServer as its server factory, with the port resolved
// by devvit's getServerPort(). No manual getRequestListener gluing needed.
// ---------------------------------------------------------------------------
serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});