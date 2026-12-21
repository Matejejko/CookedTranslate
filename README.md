# CookedTranslate

Japanese subtitles that level up with you. It's a Chrome extension for learning Japanese from YouTube. Only the words above your level get furigana and an in-context English meaning. When you mark a word as known, its help disappears.

**Status:** early. This is week 1 of [the plan](docs/PLAN.md): checking that caption capture works on real YouTube. There's nothing usable yet.

## Try the spike (5 minutes)
You need Chrome and Node.js 22 or newer.

1. Build it:
   ```bash
   cd extension && npm install && npm run build
   ```
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder.
3. Open a Japanese YouTube video and turn on Japanese subtitles (the CC button, or press `c`).
4. A green box at the top left lists what was captured. Do this on two videos: one with creator-made Japanese subtitles, and one with "Japanese (auto-generated)".

**Good result:**
- Lines like `original v=… lang=ja kind=asr fmt=json3 via=xhr: 312 lines` and `EN(tlang=en) …: 305 lines`.
- The DOM fallback count goes up while the video plays.

**Bad result:** `EMPTY body`, `not json3`, or nothing captured after the subtitles are on.

Either way, copy the box text, or the `[CookedTranslate spike]` lines from the DevTools console, back into the Claude session.

## Repo
- `extension/`: the Chrome extension (TypeScript; `npm test`, `npm run check`, `npm run build`)
- `docs/PLAN.md`: product, architecture, pricing and build order
- `OLD/`: the earlier Python audio-translation backend and prototypes, kept for reference
