# CookedTranslate

Japanese subtitles that level up with you. It's a Chrome extension for learning Japanese from YouTube. Only the words above your level get furigana and an in-context English meaning. When you mark a word as known, its help disappears.

**Status:** early dev build ([the plan](docs/PLAN.md), weeks 2–4). The overlay works: Japanese subtitles with furigana only on kanji above your level, click a word to mark it, and YouTube's English on hover. There are no AI meanings yet and nothing to pay for.

## Try the dev build (5 minutes)
You need Chrome, Chromium or Brave, and Node.js 22 or newer.

1. Build it. Run `npm install` again after every pull, because the dependencies change:
   ```bash
   cd extension && npm install && npm run build
   ```
2. In the browser, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. If it's already loaded, click its reload icon instead, then refresh YouTube.
3. Open a Japanese YouTube video and turn on Japanese subtitles (the CC button, or press `c`). Our overlay replaces YouTube's subtitles.
4. Try it:
   - Words with kanji above your level show furigana. The default level is "I know N5 kanji".
   - Hover the subtitle, or pause, to see YouTube's English line. Hovering also shows the level menu above the line, at the right.
   - Click a word with furigana when you know it, and the reading disappears from now on (in every conjugation). Click a plain word with kanji to get its reading back.

**Tell the Claude session:**
- Does it work on a video with creator-made Japanese subtitles, and on one with "Japanese (auto-generated)"?
- Is any reading wrong? Send a screenshot.
- Does it keep working when you click through to the next video, in fullscreen, and after seeking?
- Anything annoying: position, size, lag.

## Repo
- `extension/`: the Chrome extension (TypeScript; `npm test`, `npm run check`, `npm run build`)
- `docs/PLAN.md`: product, architecture, pricing and build order
- `OLD/`: the earlier Python audio-translation backend and prototypes, kept for reference

## Credits
- JLPT kanji levels: [Jonathan Waller's JLPT Resources](http://www.tanos.co.uk/jlpt/), CC BY. Reformatted into `extension/data/jlpt-kanji.json`, one string of kanji per level.
- Japanese tokenizer: [@patdx/kuromoji](https://www.npmjs.com/package/@patdx/kuromoji) (Apache-2.0), a fork of kuromoji.js, with the IPADIC dictionary.
