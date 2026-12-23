# FairTable deploy checklist

Static site, no build command, output root is this folder.

## GitHub
Create public repo `fairtable-cognizant` under Cryptdon80, upload this folder contents at repo root, keep LICENSE visible.

## Vercel
Import repo, framework Other, build command empty, output directory `.` (root). Verify production URL loads, sample deal completes, no deal path works, missing terms blocks, mobile menu opens, deal sheet approve/reject works.

## Verify after deploy
- `/` hero and sample deal
- `/agent-manifest.json` returns JSON with CORS `*`
- `/llms.txt` returns text with CORS `*`
- `/logo.svg`, `/styles.css`, `/app.js`, `/core.js`, `/home.js`, `/menu.js` return 200
- No console errors, no horizontal overflow at 390px

## Honest status
Deployed prototype is not Open Agentic Web conformant yet. Official manifest schema, network file, runtime, BYOK, creator peer site, consent flow and conformance PASS still required before any conformance claim. Demo video needs DoN real voice.
