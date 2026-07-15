# ESCAPE PROTOCOL — Devvit Web port

A full rebuild of the standalone `escape-protocol-full-game.html` prototype as a
native **Reddit Devvit Web** interactive post: a Phaser 3 client running in a
Devvit webview, talking to a Hono + Redis server that Devvit hosts for you.
All 50 sublevels, the maze generator, chaser AI (patrol → full pathfinding →
live maze reshuffling), items (EMP / adrenaline / oil patches / keycard),
lockdown timer, story beats, and the Final Transmissions death-log are intact.

Built for **[Reddit's Games with a Hook Hackathon](https://redditgameswithahook.devpost.com/)**
(Devvit Web + Phaser, deadline Jul 15, 2026 @ 6:00pm PDT).

## Project structure

```
escape-protocol-devvit/
├── devvit.json              # App manifest: post entry, server entry, permissions, menu action
├── package.json             # Build/dev/deploy scripts
├── tsconfig.json            # Base TS config
├── tsconfig.server.json     # Type-checking config for src/server
├── src/
│   ├── client/               # Everything that runs in the Devvit webview
│   │   ├── index.html        # Ported UI shell (title/story/death/win/end/game screens)
│   │   ├── vite.config.ts
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── main.ts       # Screen flow, Phaser bootstrap, mobile controls
│   │       ├── api.ts         # fetch() wrappers around the server's /api routes
│   │       ├── hud.ts         # DOM helpers for the in-game HUD/toast/proximity flash
│   │       ├── state.ts       # Holds the active Phaser scene (for the mobile d-pad/EMP button)
│   │       ├── style.css      # Ported CSS (CRT scanlines, panels, HUD, d-pad)
│   │       └── game/
│   │           ├── rng.ts     # Deterministic seeded RNG (mulberry32 + string hash)
│   │           ├── maze.ts    # Recursive-backtracker maze gen + BFS pathfinding
│   │           ├── levels.ts  # 50-sublevel config (3 hand-authored + procedural 4–50)
│   │           └── GameScene.ts  # Phaser scene: movement, chasers, items, shuffling, win/lose
│   └── server/                # Devvit-hosted Node server (no infra to run yourself)
│       ├── index.ts           # Hono routes: /api/init, /api/transmissions/:level,
│       │                      #   /api/progress, /api/transmit, /internal/menu/create-post
│       ├── redisKeys.ts       # Central Redis key naming
│       └── archive.ts         # Hand-authored flavor "Final Transmissions"
└── src/shared/types.ts        # Request/response types shared by client + server
```

## Setup

```bash
cd escape-protocol-devvit
npm install
npm run login          # opens a browser to authorize the Devvit CLI against your Reddit account
```

Open `devvit.json` and change `"name"` to a unique, unused app name (0–16 chars,
lowercase/numbers/hyphens) before your first upload — Devvit app names are
globally unique across Reddit.

## Local iteration

```bash
npm run dev
```

This builds the client (Vite) and server (esbuild → CJS) and runs
`devvit playtest`, which live-updates an install on a test subreddit as you
save files. The first time, you'll need to:

1. Create/pick a private test subreddit you moderate.
2. In that subreddit, use the subreddit's **⋯** menu → **Create Escape Protocol
   post** (this is the menu action wired up in `devvit.json` →
   `src/server/index.ts`'s `/internal/menu/create-post` route) to spawn a post
   that renders this app.

## Deploying for real

```bash
npm run build
devvit upload      # or: npm run deploy
```

Then install the app on your subreddit from the Devvit developer portal and
use the same "Create Escape Protocol post" menu action there.

## Architecture notes: why a server exists at all

The original file was an honest single-file **prototype** — its own comments
say the daily seed, Final Transmissions, the collective difficulty counter,
and level-unlock progress are "simulated locally... in the real Devvit build
[they're] backed by Redis + the subreddit's actual comment thread." This port
*is* that real build:

| Concern | Original prototype | This Devvit port |
|---|---|---|
| Daily maze seed | `new Date().toDateString()` on the client — different per player's local clock/timezone | `GET /api/init` returns `${subredditId}-${YYYY-MM-DD}` (UTC) computed server-side from Devvit's request `context` — identical for the whole subreddit until the next UTC day |
| Level-unlock progress | In-memory JS variable, reset on every page reload | Redis hash `ep:{postId}:user:{userId}` (`unlocked`, `escapes`), read on load via `/api/init`, written via `/api/progress` |
| Final Transmissions | Hand-authored array + a local-only `sessionTransmissions` object that vanished on reload | Hand-authored array kept verbatim (`src/server/archive.ts`) **plus** a Redis sorted set (`ep:{postId}:level:{n}:transmissions`) of real messages from real players of the subreddit, fetched via `/api/transmissions/:level` and written via `/api/transmit` |
| Collective ARIA difficulty | Mentioned in a comment, never wired up | `ep:{postId}:deaths:total` / `ep:{postId}:level:{n}:deaths` counters are tracked and returned from `/api/init` (`subredditDeaths`) — the hook is there if you want to feed it into level flavor text or difficulty later |
| Spawning a game post | N/A (open the HTML file) | Subreddit menu action → `reddit.submitPost(...)` on the server |

Everything else — maze generation, BFS chaser AI, item placement, live maze
reshuffling, the lockdown countdown, EMP mechanics — is a straight TypeScript
port of the original functions, unchanged in behavior. `src/client/src/game/`
mirrors the original `<script>` block's maze/RNG/level code almost line for
line so the ported logic is easy to diff against the source file.

## Browser-tech → Devvit-native adaptations (and one real limitation)

- **CDN script tags removed.** The original loaded Phaser from `cdnjs` and
  fonts from Google Fonts via `<link>`. Devvit Web apps must declare any
  external domain they fetch from, and unauthenticated third-party CDN calls
  from inside a Reddit-hosted webview are something you want to avoid if you
  don't need it. Phaser is now an npm dependency bundled by Vite, and fonts
  fall back to the system monospace/sans-serif stack — visually equivalent
  (still a mono/display pairing) with zero network permissions required. If
  you want the exact JetBrains Mono / Chakra Petch look, add
  `"permissions": {"http": {"domains": ["fonts.googleapis.com", "fonts.gstatic.com"]}}`
  to `devvit.json` and reinstate the `<link>` tags in `index.html`.
- **`localStorage`/`sessionStorage` were never used by the original** (it
  says so in its own comments), so there was nothing to migrate off of there —
  Devvit webviews don't support browser storage APIs at all, and this port
  never touches them; all persistence goes through the Redis-backed server.
- **No true limitation found.** Every mechanic in the original — movement,
  chaser pathfinding, item pickups, live maze reshuffling, the lockdown timer,
  mobile d-pad/EMP button, the CRT/vignette/proximity-flash visual layer — is
  plain Phaser/DOM/CSS and runs identically inside a Devvit webview. The only
  real platform difference is *where state lives* (server + Redis instead of
  page-lifetime JS variables), which is what the table above covers.

## Server bootstrap & known Devvit gotchas

`src/server/index.ts` uses the confirmed-working Devvit Web + Hono pattern:

```ts
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';

serve({ fetch: app.fetch, createServer, port: getServerPort() });
```

Two things worth knowing if you fork this or hit odd errors:

1. **Menu-action responses must be HTTP 200.** `/internal/menu/create-post`
   returns a `{ showToast, navigateTo }` body that Reddit's own menu-action
   handler reads — but it only appears to apply that directive on a 200
   response. Returning a 400/500 status here doesn't surface an error toast at
   all, it just silently does nothing, which looks identical to the button
   being broken. Every branch of that route (success and failure) returns 200.
2. **Redis calls stay to plain, confirmed shapes.** `zRange(key, start, stop)`
   is called with no options object (ascending by score, oldest first — code
   reverses/slices in JS for "newest first"), and there's no
   `zRemRangeByRank` call; trimming old entries reads the overflow and removes
   it with individual `zRem` calls instead. If your installed `@devvit/redis`
   types expose a richer `zRange` options object or `zRemRangeByRank`, those
   are safe, optional optimizations — not required for correctness.

Everything else in this project — the client, the game logic, the build
pipeline — is plain TypeScript/Phaser/Vite with no platform-churn risk.

## Submitting to Reddit's Games with a Hook Hackathon

**Deadline: Jul 15, 2026 @ 6:00pm PDT.** Submission happens on the
[Devpost page](https://redditgameswithahook.devpost.com/) — via **My
projects → Submit** once you've joined the hackathon there.

### What Devpost requires

- [ ] **App listing** — a link to this app's page on
      [developer.reddit.com](https://developer.reddit.com). You get this after
      `npm run deploy` (or `devvit upload` + publishing the app from the
      Devvit developer portal).
- [ ] **Demo post** — a link to your subreddit and a public post running the
      game (use the "Create Escape Protocol post" menu action from the
      subreddit's **⋯** menu once the app is installed there). Judging is
      based on interacting with this link, so make sure the post is public
      and the flow (title → story → game → win/death → transmissions) is
      self-explanatory without extra context.
- [ ] *(Optional)* Developer Platform feedback survey, for a shot at the
      Feedback Award — separate from the two required links above.

### Draft write-up (paste into Devpost's submission form, edit freely)

**Inspiration**
> ESCAPE PROTOCOL started as a standalone HTML/JS prototype — a Phaser-style
> escape-the-maze game with a rogue AI ("ARIA") that patrols, hunts, and
> reshuffles the maze around you. Porting it natively into a Reddit post
> turned a single-player toy into something a whole subreddit shares: one
> daily maze seed for everyone, a collective death counter, and real
> "Final Transmissions" left by other players who died in the same spot.

**What it does**
> A 50-level maze-escape game running as an interactive Reddit post. Every
> subreddit gets its own daily-seeded maze (same layout for everyone until
> the next UTC day), a rogue AI that patrols and then actively hunts you,
> pickups (EMP / adrenaline / oil patches / keycard), and a live-reshuffling
> maze on later levels. Progress (levels unlocked, total escapes) is saved
> per-player via Redis; deaths and player-submitted "Final Transmissions"
> (last words on the death screen) are shared across the whole subreddit.

**How we built it**
> Phaser 3 for the game client, running inside a Devvit Web webview; a Hono +
> Redis server (hosted by Devvit) for daily-seed generation, per-user
> progress, and the subreddit-wide death/transmission counters. Client and
> server share a single `src/shared/types.ts` contract.

**Challenges we ran into**
> Devvit Web's server bootstrap and Redis method shapes have shifted across
> `@devvit/web` releases faster than the docs/training data available, so a
> chunk of the build time went into confirming, against a known-working
> sibling project, the exact `serve({ fetch, createServer, port })` bootstrap
> and plain `zRange`/`zRem` Redis shapes — and discovering that Reddit's menu
> action handler only reads a `showToast` response body on an HTTP 200 (a
> non-2xx silently drops the toast with no visible error at all).

**What's next**
> Feeding the subreddit's collective death count back into difficulty/flavor
> text, and a real leaderboard for fastest full-50-level clears.

Replace any of the above with your own voice before submitting — Devpost
explicitly penalizes submissions that read as obviously AI-generated
("AI Slop" is called out in the judging criteria), so treat this as a
starting draft, not final copy.
