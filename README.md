# CookedTranslate

Japanese subtitles that level up with you. It's a Chrome extension for learning Japanese from YouTube. Only the words above your level show their reading and an English meaning, without a click, while the video plays. When you mark a word as known, its help disappears.

**Status:** version 0.4.1. Version 0.4.0 runs on real YouTube; what came after it is checked on a fake YouTube page and waits for the same test. It gets refined before anyone else sees it, so the store, the testers and the paid part rest ([the plan](docs/PLAN.md)). The meanings come from an offline dictionary. There are no AI meanings yet and nothing to pay for.

## Try the dev build (5 minutes)
You need Chrome, Chromium or Brave, and Node.js 22.18 or newer.

1. Build it. Run `npm install` again after every pull, because the dependencies change:
   ```bash
   cd extension && npm install && npm run build
   ```
2. In the browser, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. If it's already loaded, click its reload icon instead, then refresh YouTube. To see the first start like a new user, remove it and load it again; that deletes your marks.
3. Play a Japanese YouTube video. The subtitles start by themselves within a few seconds and replace YouTube's own. The first time, they ask which kanji you can read.
4. Try it:
   - Words above your level show their reading above and a short meaning below, also words without kanji. An easier word shows only its reading, if it has a harder kanji.
   - Dots under a word mean you can press it. Point at it, and its dictionary entry opens above it while the video plays on. It closes when you leave the word, or when the line goes.
   - Click the word. The video pauses and its entry stays open. **I know this word** hides its help from now on (in every conjugation) and plays on. **Help me with this word** brings it back, and works on other words too. For a name, the window shows how it's read.
   - Each line is one sentence, or a part of a long one, and shows when it's said. The line before stays above it for a second, paler, so you can finish reading, and you can still click its words. In automatic subtitles, music, applause and laughter ([音楽], [拍手], [笑い]) get a line of their own, for 5 seconds at most.
   - Point at the subtitles, or pause, to see YouTube's English line.
   - `s` plays the sentence again, and so does ↺ next to the subtitles while you point at them. `a` goes one sentence back, `d` one forward.
   - The subtitles rest at the bottom and glide up while YouTube shows its controls. Drag them up or down, on a word or beside it. They stay there in every video.
   - 火 at the top right of the video opens the settings while YouTube shows its controls, in fullscreen too: your kanji level, the English line (when you point, or always), the meanings (show or hide), the text size, and the video (plays on, or waits when you point at the subtitles). The CookedTranslate icon at the top right of the browser opens the same settings. If you don't see it, it's behind the puzzle piece.
   - Esc or a click on the picture closes a window. In fullscreen, Chrome keeps Esc for itself.
   - The CC button (or `c`) switches it off and on. Picking another subtitle language switches it off too.

**Tell the Claude session** after 20 minutes of videos you'd watch anyway, some with creator-made subtitles and some with "Japanese (auto-generated)":
- Which words show a wrong reading or meaning? Send each one with its sentence. This matters most.
- Which words got help although you know them, and which didn't although you needed it? Which level did you choose?
- Does a line come too early or too late, or end at a strange place? Send the sentence, the video and the minute. Press F12 and open **Console** too: the line that starts with `[CookedTranslate] captured ja captions` says whether YouTube told us when each word is spoken.
- Is a word missing that you clearly heard? Send it with the video and the minute. Automatic subtitles leave words out, above all when two people speak at once. What YouTube didn't write down can't be shown.
- Is a line not in the middle, or a box too wide? Send a screenshot.
- Does the window that opens when you point at a word help, or is it in the way? It opens for every word with dots now.
- Does the line stay calm? When the next line comes, the one before glides up and nothing else should move. Can you finish reading it? A gap between two words is only right where two long meanings stand side by side.
- Subtitles that don't start within 10 seconds: press F12, open **Console** and copy the line that starts with `[CookedTranslate] Japanese subtitles not started`.
- Strange English? Send the video's subtitle files, as below.

**Save a video's subtitle files.** Claude can't open YouTube, so this is how it gets to see what YouTube sends. Play the video with its Japanese subtitles, press F12, open **Console** and paste this. Chrome may want you to type `allow pasting` first. It saves `captions.json`, which holds the Japanese and English subtitles of every video whose subtitles you saw in this tab, and those videos' ids.
```js
(async () => {
  performance.setResourceTimingBufferSize(9999);
  const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.includes("/api/timedtext"));
  if (!urls.length) return "Nothing yet: open another video, come back to this one, and paste it again.";
  const files = {};
  for (const url of urls) for (const english of [false, true]) {
    const u = new URL(url), p = u.searchParams;
    p.delete("tlang");
    if (english) p.set("tlang", "en");
    files[[p.get("v"), p.get("kind"), p.get("lang"), english && "to English"].filter(Boolean).join(" ")] ??= await (await fetch(u)).text();
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(files)]));
  a.download = "captions.json";
  a.click();
  return "Saved captions.json: " + Object.keys(files).join(", ");
})();
```

## Repo
- `extension/`: the Chrome extension (TypeScript; `npm test`, `npm run check`, `npm run build`, `npm run e2e`, `npm run zip`)
- `site/`: the privacy policy, for Cloudflare Pages
- `docs/PLAN.md`: product, architecture, pricing and build order
- `docs/STORE.md`: the way into the Chrome Web Store, with every text for its form
- `OLD/`: the earlier Python audio-translation backend and prototypes, kept for reference

## Credits
The licence texts are in [`extension/NOTICE.txt`](extension/NOTICE.txt), which is part of the package.
- Meanings: this package uses the [JMdict/EDICT](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) dictionary files. These files are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). They come from the npm package [@johnmorrisdotca/jisho](https://www.npmjs.com/package/@johnmorrisdotca/jisho), and `extension/build-words.mjs` splits them into small files.
- JLPT levels of words and kanji: [Jonathan Waller's JLPT Resources](http://www.tanos.co.uk/jlpt/), CC BY, with changes: `extension/data/jlpt-words.json` and `jlpt-kanji.json` say which.
- Japanese tokenizer: [@patdx/kuromoji](https://www.npmjs.com/package/@patdx/kuromoji) (Apache-2.0), a fork of kuromoji.js, with the IPADIC dictionary.

## Licence
This repo is not open source. Our own code has no licence, so all rights are reserved; the work of others keeps the licences above. What was published here before version 0.2.0 came under the Apache License 2.0, and copies of it stay under that licence.
