# CookedTranslate: notes for Claude sessions

A Chrome extension (MV3) for learning Japanese from YouTube: graded subtitles, where only the words above the learner's level get furigana and an in-context meaning. It's a paid product (freemium). **Read `docs/PLAN.md` first.** It covers the product, architecture, pricing, build order and the kill gates.

## Status
- Week 1 spike: **passed on real YouTube** for auto-generated JP captions (the player's json3 over XHR, plus the `tlang=en` copy). Manual captions are not yet confirmed.
- Overlay v1 is done: Japanese captions start by themselves, a click on a word shows its JMdict entry and lets you mark it known (saved per dictionary form), furigana by JLPT kanji level, YouTube's English on hover or pause, and CC as the off switch. It passes `npm run e2e`.
- **Not yet confirmed on real YouTube:** the auto-start. It relies on the player's undocumented functions. Waiting for the founder's test (README, "Tell the Claude session").
- Next (weeks 2–4): study mode (auto-pause, replay line), a first-run level picker, then the `/v1/me` ping once `worker/` exists.

## Layout
- `extension/`: TypeScript, bundled by esbuild into `extension/dist/` (gitignored), tested with vitest.
  - `src/page-hook.ts`: MAIN world. The only file allowed to touch YouTube internals: copies the player's captions, switches Japanese ones on, and sets `data-ct-off` on the player when the overlay must hide.
  - `src/engine.ts`: pure logic only (no DOM or chrome APIs), including which entry a click shows (`findEntries`). Everything in it gets a unit test.
  - `src/content.ts`: isolated world, the subtitle overlay and the word popup.
  - `src/background.ts`: service worker that hosts the tokenizer (`@patdx/kuromoji`) and the dictionary (JMdict).
  - `build-words.mjs`: part of the build. Splits JMdict (npm `@johnmorrisdotca/jisho`) into 256 files in `dist/dict/words`.
  - `test/engine.test.ts` (vitest), `test/lookup.mjs` (scores what clicks show), `test/e2e.cjs` (the real extension on a fake YouTube page).
  - `data/jlpt-kanji.json`: Waller's JLPT kanji lists (CC BY; the credit string inside must stay).
- `worker/`, `site/`: not started (weeks 4–8).
- `OLD/`: the abandoned Python audio pipeline and early prototypes. Reference only; don't build on it.

## Commands (run in `extension/`)
`npm install`, `npm test`, `npm run check` (tsc), `npm run build`, then `npm run e2e` (lookup score and browser check, about 40 s; it tests the build in `dist/`)

## Rules
- Never put API keys or secrets in the extension. The Gemini key lives only in Worker secrets.
- Everything from the page (postMessage data, caption text) is untrusted: parse it defensively and render it with `textContent`.
- The server must never receive video IDs or URLs. That's a privacy promise in the plan.
- Keep to the plan's current milestone. "Out of scope until users ask" means no.
- A word that shows the wrong meaning: add it to the list in `test/lookup.mjs` first, then fix the ranking or add it to `INSTEAD` in `engine.ts`.

## Before the first Chrome Web Store release
- Third-party notices in the package and on an about page: kuromoji (Apache-2.0), the IPADIC dictionary's licence, JMdict in the EDRDG's wording (README, Credits), and Waller's credit wherever levels are shown.
- At every release, update `@johnmorrisdotca/jisho`: the EDRDG's licence asks for regular dictionary updates.
- Drop "(dev)" from the manifest name and write the store listing's paywall disclosure.

## Limits of a cloud session
- The cloud container can't reach youtube.com. `npm run e2e` runs the real unpacked extension on a fake YouTube page in Playwright's Chromium. When real YouTube turns out to behave differently, teach the fake player in `test/e2e.cjs` to do the same, then fix the code. The founder runs the real-YouTube checks in Chrome.
