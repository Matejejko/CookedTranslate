# CookedTranslate: notes for Claude sessions

A Chrome extension (MV3) for learning Japanese from YouTube: graded subtitles, where only the words above the learner's level get furigana and an in-context meaning. It's a paid product (freemium). **Read `docs/PLAN.md` first.** It covers the product, architecture, pricing, build order and the kill gates.

## Status
- Week 1 (setup and spike): the code is done. Waiting on the founder to run the spike on real YouTube (README, "Try the spike") and report what the debug box shows.
- Next, depending on the spike result: build the overlay on the captured json3 (weeks 2–4 of the plan), or switch to the DOM fallback.

## Layout
- `extension/`: TypeScript, bundled by esbuild into `extension/dist/` (gitignored), tested with vitest.
  - `src/page-hook.ts`: MAIN world. The only file allowed to touch YouTube internals.
  - `src/engine.ts`: pure logic only (no DOM or chrome APIs). Everything in it gets a unit test.
  - `src/content.ts`: isolated-world UI (currently the spike's debug box).
- `worker/`, `site/`: not started (weeks 4–8).
- `OLD/`: the abandoned Python audio pipeline and early prototypes. Reference only; don't build on it.

## Commands (run in `extension/`)
`npm install`, `npm test`, `npm run check` (tsc), `npm run build`

## Rules
- Never put API keys or secrets in the extension. The Gemini key lives only in Worker secrets.
- Everything from the page (postMessage data, caption text) is untrusted: parse it defensively and render it with `textContent`.
- The server must never receive video IDs or URLs. That's a privacy promise in the plan.
- Keep to the plan's current milestone. "Out of scope until users ask" means no.

## Limits of a cloud session
- The cloud container can't reach youtube.com. Test YouTube-facing code against a local fake page (Playwright plus a stub `/api/timedtext`). The founder runs the real-YouTube checks in Chrome.
