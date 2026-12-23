# CookedTranslate

Japanese subtitles that level up with you. It's a Chrome extension for learning Japanese from YouTube. Only the words above your level show their reading and an English meaning, without a click, while the video plays. When you mark a word as known, its help disappears.

**Status:** version 0.1.2, meant as the first one in the Chrome Web Store ([how it gets there](docs/STORE.md)), for about 10 testers with the link. The meanings come from an offline dictionary. There are no AI meanings yet and nothing to pay for. What comes next is in [the plan](docs/PLAN.md).

## Try the dev build (5 minutes)
You need Chrome, Chromium or Brave, and Node.js 22.18 or newer.

1. Build it. Run `npm install` again after every pull, because the dependencies change:
   ```bash
   cd extension && npm install && npm run build
   ```
2. In the browser, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. If it's already loaded, click its reload icon instead, then refresh YouTube. To see the first start like a new user, remove it and load it again; that deletes your marks.
3. Play a Japanese YouTube video. The subtitles start by themselves within a few seconds and replace YouTube's own. The first time, they ask which kanji you can read.
4. Try it:
   - Words with kanji above your level show their reading above and a short meaning below.
   - Click a word. The video pauses and shows its dictionary entry. **I know this word** hides its help from now on (in every conjugation) and plays on. **Help me with this word** brings it back, and works on every other word too, also on words without kanji.
   - Point at the subtitles, or pause, to see YouTube's English line.
   - The subtitles rest at the bottom and glide up while YouTube shows its controls. Drag them up or down, on a word or beside it. They stay there in every video.
   - The CookedTranslate icon at the top right of the browser opens the settings: your kanji level, the English line (when you point, or always), the meanings (show or hide) and the text size. If you don't see the icon, it's behind the puzzle piece. In fullscreen, move the mouse: 火 at the top right of the video opens the same settings.
   - The CC button (or `c`) switches it off and on. Picking another subtitle language switches it off too.

**Tell the Claude session** (one video with "Japanese (auto-generated)" subtitles and one with creator-made ones, in the normal view and in fullscreen):
- Do the subtitles glide up when YouTube's controls show, and back down after? Do they cover any of YouTube's buttons, above all in fullscreen?
- Drag them, close the tab and open another video. Are they where you left them?
- In fullscreen: does 火 show at the top right, clear of everything of YouTube's? Change each of the four settings there. Do the subtitles follow at once?
- With the English line on "always": does anything cover it, or does something jump?
- Can you read the meanings while the video plays? Are there too many in a line, or too few?
- Which words show a wrong meaning or reading? Send the word and its sentence.
- Click the extension's reload icon while a YouTube tab is open. Does that tab ask you to refresh it?
- Subtitles that don't start within 10 seconds: press F12, open **Console** and copy the line that starts with `[CookedTranslate] Japanese subtitles not started`.

## Repo
- `extension/`: the Chrome extension (TypeScript; `npm test`, `npm run check`, `npm run build`, `npm run e2e`, `npm run zip`)
- `site/`: the privacy policy, for Cloudflare Pages
- `docs/PLAN.md`: product, architecture, pricing and build order
- `docs/STORE.md`: the way into the Chrome Web Store, with every text for its form
- `OLD/`: the earlier Python audio-translation backend and prototypes, kept for reference

## Credits
The licence texts are in [`extension/NOTICE.txt`](extension/NOTICE.txt), which is part of the package.
- Meanings: this package uses the [JMdict/EDICT](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) dictionary files. These files are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). They come from the npm package [@johnmorrisdotca/jisho](https://www.npmjs.com/package/@johnmorrisdotca/jisho), and `extension/build-words.mjs` splits them into small files.
- JLPT kanji levels: [Jonathan Waller's JLPT Resources](http://www.tanos.co.uk/jlpt/), CC BY. Reformatted into `extension/data/jlpt-kanji.json`, one string of kanji per level.
- Japanese tokenizer: [@patdx/kuromoji](https://www.npmjs.com/package/@patdx/kuromoji) (Apache-2.0), a fork of kuromoji.js, with the IPADIC dictionary.
