# CookedTranslate: notes for Claude sessions

A Chrome extension (MV3) for learning Japanese from YouTube: graded subtitles, where only the words above the learner's level show their reading and an English meaning. It's a paid product (freemium). **Read `docs/PLAN.md` first.** It covers the product, architecture, pricing, build order and the kill gates.

## Status
- **Confirmed on real YouTube by the founder:** the subtitles start by themselves with automatic and with creator-made Japanese captions, English videos are left alone, reading and meaning show on the hard words, and the settings behind the toolbar icon work (0.1.1).
- **Version 0.1.2 is built, not yet tried on real YouTube:** the line rests low, glides up when YouTube shows its controls and can be dragged; 火 opens the settings in fullscreen; new look. All at the founder's request. It passes `npm run e2e`, also from the unpacked ZIP. The heights of YouTube's controls come from its stylesheet.
- **Not yet in the Chrome Web Store.** The founder does that with `docs/STORE.md`: "Unlisted" first, for 10 learners with the link.
- Next: fix what the founder and the 10 learners report. Then `worker/` with the AI meanings and the `/v1/me` ping. Study mode (auto-pause, replay) only if the testers ask for it.

## Layout
- `extension/`: TypeScript, bundled by esbuild into `extension/dist/` (gitignored), tested with vitest.
  - `src/page-hook.ts`: MAIN world. The only file allowed to touch YouTube internals: copies the player's captions, switches Japanese ones on, and sets `data-ct-off` on the player when the overlay must hide.
  - `src/engine.ts`: pure logic only (no DOM or chrome APIs): which entry fits a word (`findEntries`), joining cut-up words (`units`), the text under a word (`shortMeaning`), who gets help (`needsHelp`). Everything in it gets a unit test.
  - `src/content.ts`: isolated world, the subtitle overlay and its popup (word, level question, refresh notice), where the line stands, and dragging it. The line's height never depends on what it shows.
  - `src/form.ts`: the settings as buttons, used three times: in the window behind the toolbar icon (`settings.html`, `src/settings.ts`), behind 火 in fullscreen, and as the question at the first start. Each click saves one value to `chrome.storage.local` under the setting's name, and `apply()` in `content.ts` takes it over in every open tab.
  - `look.css`: the look of the overlay (`manifest.json` puts it on youtube.com), the settings window and the help page. The colours are those of Shiori's dark theme, the founder's other extension. Orange (#f97316) means "your choice" or "press here", nothing else; the readings are one shade lighter to stay legible.
  - `src/background.ts`: service worker that hosts the tokenizer (`@patdx/kuromoji`) and the dictionary (JMdict), and opens `about.html` after installing.
  - `build-words.mjs`: part of the build. Splits JMdict (npm `@johnmorrisdotca/jisho`) into 256 files in `dist/dict/words`.
  - `test/engine.test.ts` (vitest), `test/lookup.mjs` (scores the entries and meanings), `test/e2e.cjs` (the real extension on the fake YouTube page of `test/fake-youtube.cjs`).
  - `data/jlpt-kanji.json`: Waller's JLPT kanji lists (CC BY; the credit string inside must stay).
  - `about.html` (how to use it, privacy, credits; opens after installing and from the settings) and `NOTICE.txt` (licences of bundled work). Both are part of the package.
  - `store-images.cjs`: draws `icons/*.png` and the pictures in `docs/store/`. Run it when the overlay looks different.
- `site/privacy.html`: the privacy policy the store links to. `worker/` and the landing page: not started.
- `OLD/`: the abandoned Python audio pipeline and early prototypes. Reference only; don't build on it.

## Commands (run in `extension/`)
- `npm install`, `npm test`, `npm run check` (tsc), `npm run build`, then `npm run e2e` (word scores and browser check, about 40 s; it tests the build in `dist/`)
- `npm run zip`: a fresh build, packed as `cookedtranslate.zip` for the store. Unpack it somewhere and run `EXTENSION=<that folder> node test/e2e.cjs`: a file missing in the ZIP shows up there.
- `node test/e2e.cjs <folder>` also saves screenshots.

## Rules
- Never put API keys or secrets in the extension. The Gemini key lives only in Worker secrets.
- Everything from the page (postMessage data, caption text) is untrusted: parse it defensively and render it with `textContent`.
- The server must never receive video IDs or URLs. That's a privacy promise in the plan.
- Before the extension saves or sends anything new, `site/privacy.html`, `about.html` and the privacy answers in `docs/STORE.md` change.
- Keep to the plan's current milestone. "Out of scope until users ask" means no.
- A wrong word: add its sentence to the list in `test/lookup.mjs` first. Then fix it in `engine.ts`: wrong meaning → `USUAL`, wrong reading → `SAID` (always) or `SAID_WHERE` (only next to certain words), wrong entry → the ranking or `INSTEAD`. These tables are written by hand and nobody fluent has checked them yet, so a tester with good Japanese overrules them.

## At every store release
The steps are at the end of `docs/STORE.md`. The dictionary update in there isn't optional: the EDRDG's licence asks for regular ones. New bundled code or data needs its licence in `NOTICE.txt`. Once something costs money, the store description has to say so.

## Limits of a cloud session
- The cloud container can't reach youtube.com. `npm run e2e` runs the real unpacked extension on a fake YouTube page in Playwright's Chromium. When real YouTube turns out to behave differently, teach the fake player in `test/fake-youtube.cjs` to do the same, then fix the code. The founder runs the real-YouTube checks in Chrome.
