# Warsaw Events Bot: read me first

## What this is
A Telegram bot (`@thewarsaweventsbot`, public channel `@thewarsawevents`) that
sends a weekly list of Warsaw weekend events in 6 languages: Russian (source
language), English, Polish, Belarusian, Ukrainian, German. Alex (owner) is
not a developer: explain things in plain language, don't assume git/hosting
knowledge, and confirm before any action that touches the live, user-facing
bot.

## The pipeline, end to end
1. **Source text** (Russian) for the week's events comes from `@thewarsawevents`
   (a channel post, auto-ingested), a message from the admin, or the weekly
   cloud task.
2. **Weekly cloud task** (Fridays): collects the the-warsaw.pl list from its
   public WordPress API (`www.the-warsaw.pl/wp-json/wp/v2/posts`, picking the
   article by weekend dates), publishes it, then builds and publishes the top
   picks. Repo side: the `warsaw-events-update` skill
   (`.claude/skills/warsaw-events-update/SKILL.md`), `tools/weekly.mjs` and one
   file per weekend in `data/weekly/`. The cloud environment's network proxy
   adds the Worker's `X-Secret` header; `WORKER_URL` is an environment
   variable. Never put the secret or the Worker address in a task prompt or
   a file.
3. **Storage**: each list and its translations live in Workers KV, backed up
   to `data/events.json` / `data/picks.json` via the GitHub API.
4. **Translation**: the weekly task posts all 5 translations; MyMemory (free)
   is only a fallback, called on demand and cached.
5. **Delivery**: after choosing a language the user sees "📋 The-Warsaw weekend
   list" (feed `warsaw`) below "⭐ Top picks this weekend" (feed `picks`). Alex's
   rule for both lists: a press never scrolls the reader past the start. So each
   list is one message with up to 10 events, and ◀️ ▶️ buttons rewrite that same
   message (a bot cannot set the scroll position itself).

## The live system: the Cloudflare Worker
`cloudflare-worker/worker.js` is the live bot (`/health` shows the version).
Its address is in the Cloudflare dashboard and deliberately not written in
this public repo. Settings, security and endpoints:
`cloudflare-worker/README.md`.

Security in short: Telegram signs every update and `/webhook` refuses
unsigned ones; admin endpoints and `/debug` need `X-Secret`. After a deploy
or a new bot token, the admin sends `/securewebhook` to the bot once.

## Where things live
- `cloudflare-worker/`: `worker.js` + its README.
- `wrangler.toml`, `package.json`: deploy config and the pinned `wrangler`.
  The KV namespace id is the real one, so `npm run deploy` overwrites the
  LIVE Worker and needs an explicit go-ahead (rule 3).
- `.claude/skills/warsaw-events-update/`, `tools/weekly.mjs`, `data/weekly/`:
  the weekly collect → publish flow.
- `data/events.json`, `data/picks.json`: backups the Worker writes.
- `tests/worker.test.mjs`: offline tests (`npm test`).

## Rules for every session
1. This repo is **public**. Never commit a token, API key, webhook secret,
   Worker address, email address, phone number or anyone's personal data:
   not in code, docs, config, test data or commit messages. Secrets are
   Cloudflare secrets (`wrangler secret put`, or the dashboard).
2. Commits use Alex's GitHub noreply address, never a personal email.
3. A change that could affect real users right now (deploying over the live
   Worker, setWebhook, clearing KV or the backups, changing the bot token)
   needs an explicit go-ahead first, even if something similar was approved
   before.
4. Event descriptions in `data/weekly/` are short paraphrases, never copied
   article text.
5. Keep this file and `cloudflare-worker/README.md` in sync with reality.

## Known limits
- `tools/weekly.mjs` re-runs itself with `NODE_USE_ENV_PROXY=1`: Node's fetch
  ignores HTTPS_PROXY otherwise, and only the proxy adds `X-Secret` (without
  it every call gets 401).
- the-warsaw.pl pages sit behind a Cloudflare bot check; only the WordPress
  API answers cloud machines. If the API gets the same check, the collect step
  must stop and report (never work around it).
- The GitHub token the Worker uses for backups has an expiry date; when
  backups stop, it needs renewing (Contents read/write, this repo only).

## Git: merge automatically (Alex's rule for all repos)
**Merging to `main` deploys the live bot**: Cloudflare Workers Builds builds
every push to `main` (checked 2026-12-25). So a change to `cloudflare-worker/`
or `wrangler.toml` needs Alex's go-ahead before the merge, not after it.
When a change is finished and its checks pass, push it and merge it into
`main` without asking, then tell Alex what was merged. Ask first only when the
change would affect something live right away: deploying, changing passwords,
tokens or secrets, deleting data, or changing scheduled tasks.

## Checks and safety
- Run `sh scripts/check.sh` before every push (CI runs the same file). Fix the cause of a failure; never skip a check or retry it into green, because a green that means nothing hides real breakage.
- Once per clone: `git config core.hooksPath .githooks`, so a failing check stops the push. It switches off `.git/hooks`, so copy any hooks found there into `.githooks` first.
- To try the change as a user would, follow `.claude/skills/verify/SKILL.md`.
- Principles: `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/SECURITY.md`; review rules: `REVIEW.md`.
