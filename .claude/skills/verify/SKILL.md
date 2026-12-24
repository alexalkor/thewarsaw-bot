---
name: verify
description: Use after changing the Warsaw events bot, to prove it works before and after the deploy.
---

# Verify a change as a user

Run `sh scripts/check.sh` first. Then:

1. `npm test` runs the Worker offline. A new behaviour gets a test from the incoming update to the reply.
2. Deploying the live Worker needs Alex's go-ahead. Afterwards `/health` answers `ok (<version>)` with the new version.
3. Ask Alex to pick a language and open both lists in @thewarsaweventsbot when a screen changed.
4. Show the test result and the `/health` output. Never write the Worker address into a file.
