# CookedTranslate: notes for Claude sessions

A Chrome extension (MV3) for learning Japanese from YouTube: graded subtitles, where only the words above the learner's level show their reading and an English meaning. It's a paid product (freemium). **Read `docs/PLAN.md` first.** It covers the product, architecture, pricing, build order and the kill gates.

## Status
- **Runs on real YouTube, tried by the founder:** every version up to 0.3.1 ("the S and D work great"). The subtitles start by themselves with automatic and with creator-made Japanese captions, English videos are left alone, the line glides and can be dragged, the settings work, and two sentences in one line are gone. New in 0.3.0: one sentence at a time (automatic rows are joined and cut anew, a creator's caption with two sentences is split), S, A, D and ↺ to hear a sentence again, the setting "Video: Waits when I point" (off at first), soft windows that Esc or a click beside closes, and 火 in the normal view too. New in 0.3.1: [音楽], [拍手] and [笑い] show again in automatic captions, because the founder wants them, and what an audit of the whole project found.
- **Version 0.3.4 is built, not yet tried on real YouTube.** Some of YouTube's automatic files have no word times. Their lines come with the first word now, not up to 2 s late, and each automatic line shows the English of its own sentence, not the neighbour's. From 0.3.3 and 0.3.2, nothing heard yet: the English under automatic captions is whole sentences, the same one under each of its lines, and only what's longer than two rows on screen is cut; clips and `/@name/live` pages start, several Japanese subtitles by one creator are told apart, a sound ends after 5 seconds, お預け means "on hold". It passes `npm run e2e`, also from the unpacked ZIP.
- **Resting, by the founder's decision (December 2026): refine first.** No store, no 10 learners, no prices, no `worker/` and no AI meanings until they say so. The way into the store is written down in `docs/STORE.md`.
- Next: two more `captions.json` from the founder (README, "Save a video's subtitle files"), one of a video with automatic captions and one with a creator's. All that's known about times and pairs comes from one video, EDj3pYhlTzo, and it was repaired with that one. Judge 40 random lines of each, without knowing which version they're from. If YouTube cuts up the English of a creator's captions too, they get `wholeEnglish` as well. Then the wrong words from real videos.

## Layout
- `extension/`: TypeScript, bundled by esbuild into `extension/dist/` (gitignored), tested with vitest.
  - `src/page-hook.ts`: MAIN world. The only file allowed to touch YouTube internals: copies the player's captions, switches Japanese ones on, and notes on the player which video it looked at (`data-ct-video`), when the overlay must hide (`data-ct-off`) and which track is on (`data-ct-track`).
  - `src/engine.ts`: pure logic only (no DOM or chrome APIs), and the word tables. In the order of use: `videoAt` (the video at this address), `trackAt` (which of its subtitles a file is), `parseJson3` (with the time of each letter in automatic captions: from the word times, or from what `lineByLine` knows about YouTube's rows; and sounds like [音楽] marked), `sentences` (where each line starts and ends, and when its sentences begin), `tokensOf` (closes a line break inside a word), `toWords` (readings), `findEntries` (which entry fits), `units` (joins cut-up words), `shortMeaning` (the text under a word), `needsHelp` (who sees what). And `wholeEnglish` (sentences from the pieces YouTube sends), `englishFor` (which of them belong to a line: `pairs` puts automatic sentences side by side in their order, creators' captions go by time; and `inTwoRows` how much of one fits), `jumpTo` (S, A, D). Every rule gets a unit test or a sentence.
  - `src/content.ts`: isolated world, the subtitle overlay and its popup (word, level question, refresh notice), where the line stands, dragging it, the video that waits, and the keys. The line's height never depends on what it shows.
  - `src/form.ts`: the settings as buttons, used three times: in the window behind the toolbar icon (`settings.html`, `src/settings.ts`), behind 火 in the player, and as the question at the first start. Each click saves one value to `chrome.storage.local` under the setting's name, and `apply()` in `content.ts` takes it over in every open tab.
  - `look.css`: the look of the overlay (`manifest.json` puts it on youtube.com), the settings window and the help page. The colours are those of Shiori's dark theme, the founder's other extension. Orange (#f97316) means "your choice" or "press here", nothing else; the readings are one shade lighter to stay legible.
  - `src/background.ts`: service worker that hosts the tokenizer (`@patdx/kuromoji`) and the dictionary (JMdict), cuts a video's captions into sentences, and opens `about.html` after installing.
  - `build-words.mjs`: part of the build. Splits JMdict (npm `@johnmorrisdotca/jisho`) into 256 files in `dist/dict/words`, each entry with its main reading first and its JLPT level.
  - `test/engine.test.ts` (vitest), `test/lookup.mjs` (scores the entries and meanings, compares the readings with the JLPT lists, and checks every line of `test/sentences.txt` and `test/cuts.txt`), `test/e2e.cjs` (the real extension on the fake YouTube page of `test/fake-youtube.cjs`).
  - `data/jlpt-words.json`, `data/jlpt-kanji.json`: Waller's JLPT lists (CC BY; the credit strings inside must stay).
  - `about.html` (how to use it, privacy, credits; opens after installing and from the settings) and `NOTICE.txt` (licences of bundled work). Both are part of the package.
  - `store-images.cjs`: draws `icons/*.png` and the pictures in `docs/store/`. Run it when the overlay looks different.
- `site/privacy.html`: the privacy policy the store links to. `worker/` and the landing page: not started.
- `OLD/`: the abandoned Python audio pipeline and early prototypes. Reference only; don't build on it.

## Commands (run in `extension/`)
- `npm install`, `npm test`, `npm run check` (tsc), `npm run build`, then `npm run e2e` (word scores and browser check, about a minute; it tests the build in `dist/`)
- `npm run zip`: a fresh build, packed as `cookedtranslate.zip` for the store. Unpack it somewhere and run `EXTENSION=<that folder> node test/e2e.cjs`: a file missing in the ZIP shows up there.
- `node test/e2e.cjs <folder>` also saves screenshots.

## Rules
- Never put API keys or secrets in the extension. The Gemini key lives only in Worker secrets.
- Everything from the page (postMessage data, caption text) is untrusted: parse it defensively and render it with `textContent`.
- The server must never receive video IDs or URLs. That's a privacy promise in the plan.
- Before the extension saves or sends anything new, `site/privacy.html`, `about.html` and the privacy answers in `docs/STORE.md` change.
- Keep to the plan's current milestone. "Out of scope until users ask" means no.
- **A wrong word:** add its sentence to `test/sentences.txt` first (`sentence word(reading)=meaning`, `_` is a line break). Then fix it in a table in `engine.ts`; each has a comment on how its rows work:
  - wrong meaning → `USUAL`, at most 20 letters. The key is the word, or `word|reading` with the entry's main reading if two entries are written alike.
  - wrong reading → `SAID` (always), `SAID_WHERE` (only next to certain words), `OWN` (昨日車で: a word, not an ending), `STEM` (高そう), `NAMES` (people: reading, no meaning)
  - another word that is written the same → `MISTAKEN`; the wrong entry → `INSTEAD`, or the ranking in `findEntries`
  - joined by chance → `CHANCE`; a set phrase cut up → `PHRASES`
  - Every row needs a sentence that fails without it: take the row out once and look. Half of them had none until that was tried.
  - These tables are written by hand and nobody fluent has checked them yet, so a tester with good Japanese overrules them.
- **A line that ends at a wrong place:** add its text to `test/cuts.txt` first, with a | where lines should end. Then fix it in `engine.ts`: `newSentence` (a sentence ends here), `leans` (this can't start a line), `place` (where a long automatic sentence goes on). Here too, every rule needs a row that fails without it.
- **How often is it wrong?** Count random helped words in real captions nobody has looked at, and judge them without knowing which version said what. Your own example sentences hide the mistakes: they said 1% when it was 6%. So does an answer key made the way the code works: it had the same six lines wrong. Read by eye. YouTube makes other mistakes than films, so use real captions: YODAS (`espnet/yodas` on Hugging Face: `ja000` by creators, `ja100` automatic). They're for counting only, never commit or ship them. The last count is in `docs/PLAN.md`.

## At every store release
The steps are at the end of `docs/STORE.md`. The dictionary update in there isn't optional: the EDRDG's licence asks for regular ones. New bundled code or data needs its licence in `NOTICE.txt`. Once something costs money, the store description has to say so.

## Limits of a cloud session
- YouTube shows the cloud container a captcha instead of a video; only `youtube.com/oembed` answers (title and channel). `npm run e2e` runs the real unpacked extension on a fake YouTube page in Playwright's Chromium. When real YouTube turns out to behave differently, teach the fake player in `test/fake-youtube.cjs` to do the same, then fix the code. The founder runs the real-YouTube checks in Chrome.
- Playwright's Chromium has no translator, but real Chrome runs here: unpack `google-chrome-stable_current_amd64.deb` from dl.google.com in the scratch folder, and start it with Playwright's `executablePath` and `ignoreDefaultArgs: ["--disable-component-update", "--disable-background-networking"]`. If translating fails with "Other generic failures", the server's processor has AMX and Chrome uses it without permission: `LD_PRELOAD` a small library that calls `arch_prctl(ARCH_REQ_XCOMP_PERM, 18)`.
