# CookedTranslate: notes for Claude sessions

A Chrome extension (MV3) for learning Japanese from YouTube: graded subtitles, where only the words above the learner's level get furigana and an in-context meaning. It's a paid product (freemium). **Read `docs/PLAN.md` first.** It covers the product, architecture, pricing, build order and the kill gates.

## Status
- Week 1 spike: **passed on real YouTube** for auto-generated JP captions (the player's json3 over XHR, plus the `tlang=en` copy). Manual captions are not yet confirmed.
- Overlay v0 is done: furigana by JLPT kanji level, click to mark a word known or unknown (saved per dictionary form), YouTube's English on hover or pause, YouTube's own captions hidden. It passes an end-to-end run of the real unpacked extension against a fake www.youtube.com. Waiting on the founder's real-YouTube feedback (README, "Tell the Claude session").
- Next (weeks 2–4): study mode (auto-pause, replay line), auto-enable JP captions so the learner doesn't press CC, a first-run level picker, then the `/v1/me` ping once `worker/` exists.

## Layout
- `extension/`: TypeScript, bundled by esbuild into `extension/dist/` (gitignored), tested with vitest.
  - `src/page-hook.ts`: MAIN world. The only file allowed to touch YouTube internals.
  - `src/engine.ts`: pure logic only (no DOM or chrome APIs). Everything in it gets a unit test.
  - `src/content.ts`: isolated world, the subtitle overlay.
  - `src/background.ts`: service worker that hosts the tokenizer (`@patdx/kuromoji`). The build copies its dictionary into `dist/dict`.
  - `data/jlpt-kanji.json`: Waller's JLPT kanji lists (CC BY; the credit string inside must stay).
- `worker/`, `site/`: not started (weeks 4–8).
- `OLD/`: the abandoned Python audio pipeline and early prototypes. Reference only; don't build on it.

## Commands (run in `extension/`)
`npm install`, `npm test`, `npm run check` (tsc), `npm run build`

## Rules
- Never put API keys or secrets in the extension. The Gemini key lives only in Worker secrets.
- Everything from the page (postMessage data, caption text) is untrusted: parse it defensively and render it with `textContent`.
- The server must never receive video IDs or URLs. That's a privacy promise in the plan.
- Keep to the plan's current milestone. "Out of scope until users ask" means no.

## Before the first Chrome Web Store release
- Third-party notices in the package and on an about page: kuromoji (Apache-2.0), the IPADIC dictionary's licence, and Waller's credit wherever levels are shown.
- Drop "(dev)" from the manifest name and write the store listing's paywall disclosure.

## Limits of a cloud session
- The cloud container can't reach youtube.com. Test YouTube-facing code against a local fake page: the real unpacked extension in Playwright's Chromium (`channel: "chromium"`, `--load-extension`), with `--host-resolver-rules` mapping www.youtube.com to a local HTTPS server (self-signed cert, `--ignore-certificate-errors`, `--no-proxy-server`). Serve test video as a blob URL, because a server without Range support makes it unseekable. The founder runs the real-YouTube checks in Chrome.
