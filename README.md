# CookedTranslate

Japanese subtitles that level up with you. It's a Chrome extension for learning Japanese from YouTube. Only the words above your level get furigana and an in-context English meaning. When you mark a word as known, its help disappears.

**Status:** early dev build ([the plan](docs/PLAN.md), weeks 2–4). The overlay works: Japanese subtitles that start by themselves, furigana only on kanji above your level, dictionary meanings when you click a word, and YouTube's English on hover. There are no AI meanings yet and nothing to pay for.

## Try the dev build (5 minutes)
You need Chrome, Chromium or Brave, and Node.js 22.18 or newer.

1. Build it. Run `npm install` again after every pull, because the dependencies change:
   ```bash
   cd extension && npm install && npm run build
   ```
2. In the browser, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. If it's already loaded, click its reload icon instead, then refresh YouTube.
3. Play a Japanese YouTube video. The subtitles start by themselves within a few seconds and replace YouTube's own.
4. Try it:
   - Click a word. The video pauses and shows its reading and meanings. **I know this word** hides its furigana from now on (in every conjugation) and plays on; **Show its reading** brings it back.
   - Words with kanji above your level show furigana. The default level is "I know N5 kanji"; hover the subtitle for the level menu, above the line at the right.
   - Hover the subtitle, or pause, to see YouTube's English line.
   - The CC button (or `c`) switches it off and on. Picking another subtitle language switches it off too.

**Tell the Claude session:**
- Do the subtitles start by themselves, on a video with creator-made Japanese subtitles and on one with "Japanese (auto-generated)"? If not within 10 seconds, press F12, open **Console** and copy the line that starts with `[CookedTranslate] Japanese subtitles not started`.
- Open an English video right after a Japanese one. Are YouTube's captions on, although you didn't ask for them?
- Which words show a wrong meaning or reading? Send the word and its sentence.
- Does it keep working on the next video, in fullscreen, after seeking, and with CC off and on again?

## Repo
- `extension/`: the Chrome extension (TypeScript; `npm test`, `npm run check`, `npm run build`, `npm run e2e`)
- `docs/PLAN.md`: product, architecture, pricing and build order
- `OLD/`: the earlier Python audio-translation backend and prototypes, kept for reference

## Credits
- Meanings: this package uses the [JMdict/EDICT](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) dictionary files. These files are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). They come from the npm package [@johnmorrisdotca/jisho](https://www.npmjs.com/package/@johnmorrisdotca/jisho), and `extension/build-words.mjs` splits them into small files.
- JLPT kanji levels: [Jonathan Waller's JLPT Resources](http://www.tanos.co.uk/jlpt/), CC BY. Reformatted into `extension/data/jlpt-kanji.json`, one string of kanji per level.
- Japanese tokenizer: [@patdx/kuromoji](https://www.npmjs.com/package/@patdx/kuromoji) (Apache-2.0), a fork of kuromoji.js, with the IPADIC dictionary.
