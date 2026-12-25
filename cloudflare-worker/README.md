# Cloudflare Worker: Warsaw Events Bot

`worker.js` is the live bot. Telegram sends every update to the Worker's
`/webhook` address (the full address is in the Cloudflare dashboard and is
deliberately not written in this public repo).

## What a Worker is, in plain terms

A Worker is a small piece of JavaScript that Cloudflare runs on demand. There
is no server to keep running.

- **Webhook, not polling.** The Worker only runs while it handles a request,
  so Telegram calls `/webhook` whenever something happens.
- **Workers KV instead of a database.** `env.EVENTS_KV` holds the current
  lists (`current_event`, `current_picks`) and each user's language
  (`lang:<chat_id>`).
- **Background work.** Slow work, like the GitHub backup, runs with
  `ctx.waitUntil(...)` so users get their reply first.

## Settings (Cloudflare dashboard → the Worker → Settings → Variables and Secrets)

| Name | Kind | What it is |
|---|---|---|
| `BOT_TOKEN` | secret | Telegram bot token |
| `WEBHOOK_SECRET` | secret | key for the admin endpoints (`X-Secret` header) |
| `GITHUB_PAT` | secret | fine-grained GitHub token: Contents read/write on **this repo only** (for the backup files) |
| `ADMIN_USER_ID` | secret | the admin's Telegram user ID (get it with `/myid`) |
| `TG_WEBHOOK_SECRET` | secret, optional | the secret Telegram signs updates with; if unset it is derived from `BOT_TOKEN` |
| `CHANNEL_USERNAME` | variable, optional | source channel, default `thewarsawevents` |
| `MYMEMORY_EMAIL` | variable, optional | contact email for MyMemory's higher free translation quota |

Nothing secret goes in `worker.js`, `wrangler.toml` or any other file here.

## Security

- **Telegram updates are signed.** Telegram sends the header
  `X-Telegram-Bot-Api-Secret-Token` with every update. `/webhook` refuses
  anything without the right value (HTTP 403), so nobody can post fake
  updates, such as a fake admin message that replaces the week's list.
- **Turning the signature on (once, after a deploy or a new bot token):** the
  admin sends `/securewebhook` to the bot in a private chat. The Worker
  re-registers its own `/webhook` with Telegram, including the secret, and
  replies "🔒 Webhook secured". This command is the only update accepted
  without the signature, and only from `ADMIN_USER_ID`. Even if faked, all it
  can do is register this same Worker with the correct secret.
- **Admin endpoints need `X-Secret`:** `POST /events`, `POST /translate`,
  `GET /debug`, `POST /admin/secure-webhook`.
- **Only the published list is readable by other websites** (`GET /events`
  sends `Access-Control-Allow-Origin: *`; nothing else does).

## Endpoints

- `POST /webhook`: Telegram updates (signed).
- `POST /events` `{feed?, text, date_range?, mode}`: replace a list (`X-Secret`).
- `POST /translate` `{feed?, lang, text}`: add one language (`X-Secret`).
- `GET /events?feed=warsaw|picks`: the current list (public).
- `GET /debug`: counts per list and which settings are present (`X-Secret`).
- `POST /admin/secure-webhook`: same as `/securewebhook` (`X-Secret`).
- `GET /health`: `ok (<version>)`.

Two lists ("feeds"): `warsaw` (the-warsaw.pl article, channel posts, admin
posts) and `picks` (top picks from open sources). Calls without `feed` mean
`warsaw`. Each has its own KV key and GitHub backup file (`data/events.json`,
`data/picks.json`). The backup re-reads the file and retries when GitHub
reports a conflict, so overlapping saves don't lose translations.

## Checking what's live (read-only)

- `GET /health` shows the deployed version.
- Telegram's view: open `https://api.telegram.org/bot<TOKEN>/getWebhookInfo`
  in your own browser, with the bot token in place of `<TOKEN>`. Never paste
  the token into a chat or a file.

## Deploying

Any deploy replaces the live bot, so it needs the owner's go-ahead first.
**Merging to `main` deploys by itself** (Cloudflare Workers Builds), so get the
go-ahead before merging. A manual deploy is only needed if that build fails.
From the repo root: `npm install`, then `npm run deploy` (wrangler). Secrets
set in the dashboard are kept. Earlier versions stay in Cloudflare's
deployment history for a one-click rollback (dashboard → the Worker →
Deployments). After a deploy, check `/health` and send `/securewebhook` if
the webhook was ever registered without the secret.

## Tests

`npm test` runs offline tests with fake KV, Telegram and GitHub: no network,
no live bot. They include checks that unsigned updates and admin calls
without `X-Secret` are refused.
