# FairTable deploy checklist

Static site, no build command, output root is this folder.

## GitHub
Create public repo `fairtable-cognizant` under Cryptdon80, upload this folder contents at repo root, keep LICENSE visible.

## Vercel
Import repo, framework Other, build command empty, output directory `.` (root). Verify production URL loads, sample deal completes, no deal path works, missing terms blocks, mobile menu opens, deal sheet approve/reject works.

## Verify after deploy
- `/` hero and sample deal
- `/agent-manifest.json`, `/fairtable.network.json`, `/creator.network.json`, `/links.json` and `/.well-known/agent-manifest.json` return JSON with CORS `*`
- Conformance panel shows local checks, peer consent dialog blocks the creator peer call until approved, zero key sample deal works
- `/llms.txt` returns text with CORS `*`
- `/logo.svg`, `/styles.css`, `/app.js`, `/core.js`, `/home.js`, `/menu.js` return 200
- No console errors, no horizontal overflow at 390px

## Honest status
Local artifacts and local checks are not official conformance. Official checker PASS on the live URL, exact official schema and runtime checks, a separate creator peer site and a wired BYOK provider are still required before any conformance claim. Demo video needs DoN real voice.
