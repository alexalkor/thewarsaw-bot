# Warsaw Events Bot

A Telegram bot (`@thewarsaweventsbot`, channel `@thewarsawevents`) that sends a
weekly list of Warsaw weekend events in 6 languages: Russian (source),
English, Polish, Belarusian, Ukrainian and German.

The bot is a Cloudflare Worker: [`cloudflare-worker/`](cloudflare-worker/README.md).
Project notes and rules for contributors are in [`CLAUDE.md`](CLAUDE.md).

## Repository layout

```
.
├── CLAUDE.md                # how the project works + rules (read first)
├── wrangler.toml            # Worker config (name, entry point, KV binding), no secrets
├── package.json             # pins wrangler; dev / deploy / tail / test scripts
├── LICENSE                  # MIT
├── cloudflare-worker/
│   ├── worker.js            # the Worker source (what gets deployed)
│   └── README.md            # how the Worker works, its endpoints and security
├── tools/weekly.mjs         # weekly validate / publish / status script (Node, no deps)
├── tests/worker.test.mjs    # offline Worker tests (`npm test`)
├── .claude/skills/warsaw-events-update/SKILL.md   # the weekly collect -> publish steps
└── data/
    ├── weekly/              # one file per weekend and list: the record (see its README)
    ├── events.json          # backup of the the-warsaw list (written by the Worker)
    └── picks.json           # backup of the top-picks list
```

## Weekly update

A scheduled cloud task runs on Fridays. It reads the weekend article through
the-warsaw.pl's public WordPress API, writes `data/weekly/<saturday>.json`,
translates it into 5 languages, posts it to the Worker and verifies it, then
does the same for the top-picks list. Details:
[`.claude/skills/warsaw-events-update/SKILL.md`](.claude/skills/warsaw-events-update/SKILL.md).

## Running the Worker

Secrets are never stored in this repo. They are set in the Cloudflare
dashboard (Settings → Variables and Secrets, as secrets) or with
`npx wrangler secret put <NAME>`. See
[`cloudflare-worker/README.md`](cloudflare-worker/README.md).

```bash
npm install          # installs the pinned wrangler
npm test             # offline tests: no network, no live bot
npm run dev          # local dev server
npm run deploy       # deploys to Cloudflare: this updates the LIVE bot
```

## License

[MIT](LICENSE)
