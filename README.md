<div align="center">

<img src="extension/icons/128.png" width="112" alt="">

# CookedTranslate

**Japanese subtitles that level up with you: a Chrome extension for learning Japanese from YouTube.**

Only the words above your level show their reading and an English meaning,<br>
without a click, while the video plays. Mark a word as known, and its help disappears.

![Status: in development](https://img.shields.io/badge/status-in_development-f97316)
![Chrome 120+](https://img.shields.io/badge/Chrome-120%2B-e0483e)
![Levels: JLPT N5 to N1](https://img.shields.io/badge/levels-JLPT_N5_to_N1-7a5aa6)
![No tracking](https://img.shields.io/badge/tracking-none-2f9e6e)
[![Licence: all rights reserved](https://img.shields.io/badge/licence-all_rights_reserved-4b5578)](#licence)

[What it does](#-what-it-does) · [Try it](#-try-the-dev-build-5-minutes) · [Using it](#-using-it) · [Privacy](#-privacy) · [Report a mistake](#-tell-the-claude-session) · [Repo](#-repo)

<br>

<img src="docs/store/1-hard-words.png" alt="A Japanese subtitle over a ramen stall at night. Only the hard words show their reading above and their meaning below: middle of the night, best, regret">

<sub>The real subtitles, on a drawn scene.</sub>

</div>

## ✨ What it does

- 🔥 **Helps only where you need it.** Words above your level show their reading above and a short meaning below.
  An easier word with a harder kanji shows only its reading.
- 📈 **Levels up with you.** Mark a word as known, and its help is gone in every video and every conjugation.
- 📖 **A dictionary behind every word with dots.** Point at one to see its entry while the video plays on, or click it to
  pause. The dictionary is part of the extension.
- 💬 **One sentence at a time.** Automatic subtitles are joined and cut into sentences, or parts of long ones. The line
  before stays above for a second, paler, so you can finish reading.
- 🔁 **Hear it again.** One key repeats the sentence, others go one back or one forward.
- 🇬🇧 **English when you want it.** Point at the subtitles, or pause, to see YouTube's English line.
- 🔒 **Collects nothing.** No account, no server, no tracking.

<table>
<tr>
<th width="64%">Click a word</th>
<th>Your settings</th>
</tr>
<tr>
<td valign="top">
<img src="docs/store/2-click-a-word.png" alt="The word 後悔 is clicked. A window shows its reading, its meanings regret, repentance, remorse, and the button I know this word">
<br><sub><b>I know this word</b> hides its help from now on.</sub>
</td>
<td valign="top">
<img src="docs/store/settings.png" alt="The settings: which kanji you can read, from none yet to N1, the English line, the meanings, the text size, and whether the video waits">
<br><sub>Behind 火 on the video, and behind the toolbar icon.</sub>
</td>
</tr>
</table>

<img src="docs/store/3-levels.png" alt="The same subtitle at three levels: at N5 four words have help, at N3 only one, at N1 none">
<p align="center"><sub>The same line at three levels. The better you get, the less you see.</sub></p>

> [!NOTE]
> **Status: version 0.5.1.** Version 0.5.0 runs on real YouTube, this one still has to be tried there. It gets refined further, so the store, the testers and the paid
> part rest ([the plan](docs/PLAN.md)). The meanings come from an offline dictionary. There are no AI meanings yet and
> nothing to pay for.

## 🚀 Try the dev build (5 minutes)

You need Chrome, Chromium or Brave, and Node.js 22.18 or newer.

1. **Build it:**
   ```bash
   cd extension && npm install && npm run build
   ```
2. **Load it:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the
   `extension/` folder.
3. **Play a Japanese YouTube video.** The subtitles start by themselves within a few seconds and replace YouTube's own.
   The first time, they ask which kanji you can read.

> [!IMPORTANT]
> **After every pull,** run the command from step 1 again, because the dependencies change. Then click the extension's
> reload icon in `chrome://extensions` and refresh YouTube.

> [!TIP]
> To see the first start like a new user, remove the extension and load it again. That deletes your marks.

## 🎮 Using it

| Do this | And this happens |
|---|---|
| 🔎 **Point at a word** with dots under it | Its dictionary entry opens above it, and the video plays on. It closes when you leave the word, or when the line goes. For a name, it shows how it's read, and often if it's a place or a person |
| 🖱️ **Click the word** | The video pauses, and the entry stays open |
| ✅ **I know this word** | Hides its help from now on, and plays on. The dots stay |
| 🆘 **Help me with this word** | Brings the help back, and works on other words too |
| 👉 **Point at the subtitles**, or pause | Shows YouTube's English line |
| <kbd>S</kbd> or ↺ next to the subtitles | Plays the sentence again |
| <kbd>A</kbd> / <kbd>D</kbd> | One sentence back / forward |
| ↕️ **Drag the subtitles** | They stay there in every video. At the bottom, they glide up while YouTube shows its controls |
| <kbd>Esc</kbd>, or a click on the picture | Closes a window. In fullscreen, Chrome keeps <kbd>Esc</kbd> for itself |
| <kbd>C</kbd> or the CC button | Switches it off and on. Picking another subtitle language switches it off too |

**⚙️ Settings:** 火 stands at the top right of the video while YouTube shows its controls, in fullscreen too. There you
choose your kanji level, the English line (when you point, or always), the meanings (show or hide), the text size, and
the video (plays on, or waits when you point at the subtitles). The CookedTranslate icon at the top right of the browser
opens the same settings. If you don't see it, it's behind the puzzle piece.

**🎵 Sounds:** in automatic subtitles, music, applause and laughter ([音楽], [拍手], [笑い]) get a line of their own, for
5 seconds at most.

## 🔒 Privacy

Your settings, the place of the subtitles and the words you mark stay in your browser. The extension runs only on
youtube.com, and the only thing it asks for over the network is the English line, from YouTube itself.
The whole [privacy policy](site/privacy.html).

## 🐞 Tell the Claude session

After 20 minutes of videos you'd watch anyway, some with creator-made subtitles and some with "Japanese (auto-generated)".

<details>
<summary><b>What to look for</b></summary>

- Which words show a wrong reading or meaning? Send each one with its sentence. This matters most.
- Which words got help although you know them, and which didn't although you needed it? Which level did you choose?
- Does a line come too early or too late, or end at a strange place? Send the sentence, the video and the minute. Press F12 and open **Console** too: the line that starts with `[CookedTranslate] captured ja captions` says whether YouTube told us when each word is spoken.
- Is a word missing that you clearly heard? Send it with the video and the minute. Automatic subtitles leave words out, above all when two people speak at once. What YouTube didn't write down can't be shown.
- Is a line not in the middle, or a box too wide? Send a screenshot.
- Does the window that opens when you point at a word help, or is it in the way?
- Does the line stay calm? When the next line comes, the one before glides up and nothing else should move. Can you finish reading it? A gap between two words is only right where two long meanings stand side by side.
- Subtitles that don't start within 10 seconds: press F12, open **Console** and copy the line that starts with `[CookedTranslate] Japanese subtitles not started`.
- Strange English? Send the video's subtitle files, as below.

</details>

<details>
<summary><b>Save a video's subtitle files</b></summary>

Claude can't open YouTube, so this is how it gets to see what YouTube sends. Play the video with its Japanese subtitles, press F12, open **Console** and paste this. Chrome may want you to type `allow pasting` first. It saves `captions.json`, which holds the Japanese and English subtitles of every video whose subtitles you saw in this tab, and those videos' ids.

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

</details>

## 📁 Repo

| Where | What |
|---|---|
| `extension/` | The Chrome extension, in TypeScript: `npm test`, `npm run check`, `npm run build`, `npm run e2e`, `npm run zip` |
| `site/` | The privacy policy, for Cloudflare Pages |
| [`docs/PLAN.md`](docs/PLAN.md) | Product, architecture, pricing and build order |
| [`docs/STORE.md`](docs/STORE.md) | The way into the Chrome Web Store, with every text for its form |
| `docs/store/` | The pictures above, drawn by `extension/store-images.cjs` |
| `OLD/` | The earlier Python audio-translation backend and prototypes, kept for reference |

## 🙏 Credits
The licence texts are in [`extension/NOTICE.txt`](extension/NOTICE.txt), which is part of the package.
- Meanings: this package uses the [JMdict/EDICT](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) dictionary files. These files are the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), and are used in conformance with the Group's [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). They come from the npm package [@johnmorrisdotca/jisho](https://www.npmjs.com/package/@johnmorrisdotca/jisho), and `extension/build-words.mjs` splits them into small files.
- JLPT levels of words and kanji: [Jonathan Waller's JLPT Resources](http://www.tanos.co.uk/jlpt/), CC BY, with changes: `extension/data/jlpt-words.json` and `jlpt-kanji.json` say which.
- Loanwords that JMdict doesn't have: [UniDic](https://clrd.ninjal.ac.jp/unidic/) by the National Institute for Japanese Language and Linguistics (BSD), with changes: `extension/data/loanwords.txt` says which.
- Japanese tokenizer: [@patdx/kuromoji](https://www.npmjs.com/package/@patdx/kuromoji) (Apache-2.0), a fork of kuromoji.js, with the IPADIC dictionary.

## Licence
This repo is not open source. Our own code has no licence, so all rights are reserved; the work of others keeps the licences above. What was published here before version 0.2.0 came under the Apache License 2.0, and copies of it stay under that licence.
