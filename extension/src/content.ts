// Isolated world: the subtitle overlay. The Japanese line gets furigana only on
// kanji above the learner's level; YouTube's English line shows on hover or pause.
import jlpt from "../data/jlpt-kanji.json";
import {
  currentLine,
  kanjiLevels,
  needsFurigana,
  parseJson3,
  rubyParts,
  toggleMark,
  type Learner,
  type Line,
  type Word,
} from "./engine";

type JpLine = Line & { words?: Word[] };

const levels = kanjiLevels(jlpt);
const jp = new Map<string, JpLine[]>(); // video id -> Japanese caption lines
const en = new Map<string, Line[]>(); // video id -> YouTube's English translation
const me: Learner = { level: 5, known: new Set(), unknown: new Set() };
let loaded = false; // until stored marks arrive, saving would overwrite them with nothing
let version = 0; // bumped to force a re-render: words arrived, a mark or the level changed

chrome.storage.local.get(["level", "known", "unknown"]).then((s) => {
  if (typeof s.level === "number") me.level = s.level;
  if (Array.isArray(s.known)) me.known = new Set(s.known);
  if (Array.isArray(s.unknown)) me.unknown = new Set(s.unknown);
  loaded = true;
  version++;
});

function save(): void {
  version++;
  if (loaded) chrome.storage.local.set({ level: me.level, known: [...me.known], unknown: [...me.unknown] });
}

// Caption files copied by page-hook. Page messages are untrusted: parse them, render with textContent only.
window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window || e.data?.source !== "cookedtranslate") return;
  const { url, body } = e.data;
  if (typeof url !== "string" || typeof body !== "string") return;
  const p = new URL(url, location.href).searchParams;
  const v = p.get("v");
  let lines: Line[];
  try {
    lines = parseJson3(body);
  } catch {
    return; // empty (missing PO token) or not json3: nothing to show
  }
  if (!v || !lines.length) return;
  console.info(`[CookedTranslate] captured ${p.get("tlang") ?? p.get("lang")} captions: ${lines.length} lines`);
  if (p.get("tlang") === "en") en.set(v, lines);
  else if (!p.has("tlang") && p.get("lang")?.startsWith("ja")) {
    jp.set(v, lines);
    tokenize(lines);
  }
});

async function tokenize(lines: JpLine[]): Promise<void> {
  const res = await chrome.runtime.sendMessage({ type: "tokenize", lines: lines.map((l) => l.text) });
  if (!res?.ok) return console.warn("[CookedTranslate] tokenizer failed:", res?.error);
  lines.forEach((l, i) => (l.words = res.words[i]));
  version++;
}

const style = document.createElement("style");
style.textContent = `
#ct-box { position: absolute; left: 5%; right: 5%; bottom: 14%; z-index: 60; text-align: center; pointer-events: none;
  font-family: "Noto Sans JP", "Hiragino Sans", "Yu Gothic", Meiryo, sans-serif; }
#ct-box .ct-jp, #ct-box .ct-en, #ct-box .ct-level { pointer-events: auto; }
#ct-box .ct-jp { display: inline-block; padding: 2px 14px; border-radius: 6px; background: rgba(8, 8, 8, 0.78);
  color: #fff; font-size: clamp(18px, 2.4vw, 42px); line-height: 2; }
#ct-box .ct-jp:empty, #ct-box .ct-en:empty { display: none; }
#ct-box rt { font-size: 0.5em; color: #ffd54f; }
#ct-box .ct-word { all: unset; cursor: pointer; border-radius: 3px; }
#ct-box .ct-word:hover { background: rgba(255, 255, 255, 0.15); }
#ct-box .ct-word:focus-visible { outline: 2px solid #ffd54f; }
#ct-box .ct-en { width: fit-content; margin: 4px auto 0; padding: 2px 10px; border-radius: 4px;
  background: rgba(8, 8, 8, 0.65); color: #e8e8e8; font-size: clamp(13px, 1.4vw, 24px); visibility: hidden; }
#ct-box:hover .ct-en, #ct-box.ct-paused .ct-en { visibility: visible; }
#ct-box .ct-level { position: absolute; right: 0; bottom: 100%; margin-bottom: 4px; font-size: 12px; opacity: 0; }
#ct-box:hover .ct-level, #ct-box .ct-level:focus { opacity: 1; }
#movie_player.ct-on .ytp-caption-window-container { display: none !important; }
`;
document.documentElement.append(style);

let box: HTMLDivElement | undefined;
let shown = "";

function makeBox(): HTMLDivElement {
  const b = document.createElement("div");
  b.id = "ct-box";
  const level = document.createElement("select");
  level.className = "ct-level";
  level.setAttribute("aria-label", "Your JLPT kanji level: furigana appears on harder kanji");
  level.title = jlpt.credit;
  for (const [value, label] of [
    [6, "All furigana"],
    [5, "I know N5 kanji"],
    [4, "I know N4 kanji"],
    [3, "I know N3 kanji"],
    [2, "I know N2 kanji"],
    [1, "I know N1 kanji"],
  ] as const) {
    level.add(new Option(label, String(value)));
  }
  level.addEventListener("change", () => {
    me.level = Number(level.value);
    save();
  });
  const jpEl = document.createElement("div");
  jpEl.className = "ct-jp";
  const enEl = document.createElement("div");
  enEl.className = "ct-en";
  b.append(level, jpEl, enEl);
  // Keep clicks and keys inside the overlay away from YouTube's player (play/pause, shortcuts).
  b.addEventListener("click", (e) => e.stopPropagation());
  b.addEventListener("keydown", (e) => e.stopPropagation());
  return b;
}

function lineNodes(line: JpLine): Node[] {
  if (!line.words) return [document.createTextNode(line.text)]; // until the tokenizer answers
  return line.words.map((w) => {
    if (!w.r) return document.createTextNode(w.s);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ct-word";
    if (needsFurigana(w, me, levels)) {
      const [pre, base, rt, post] = rubyParts(w.s, w.r);
      const ruby = document.createElement("ruby");
      const rtEl = document.createElement("rt");
      rtEl.textContent = rt;
      ruby.append(base, rtEl);
      b.append(pre, ruby, post);
      b.title = "Click: I know this word";
    } else {
      b.textContent = w.s;
      b.title = "Click: show the reading";
    }
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus on the player, so Space still pauses
    b.addEventListener("click", () => {
      toggleMark(w, me, levels);
      save();
    });
    return b;
  });
}

function frame(): void {
  requestAnimationFrame(frame);
  const v = new URLSearchParams(location.search).get("v");
  const player = document.getElementById("movie_player");
  const video = player?.querySelector("video");
  const lines = v ? jp.get(v) : undefined;
  player?.classList.toggle("ct-on", !!lines); // hide YouTube's own captions while ours show
  if (!v || !player || !video || !lines) {
    if (box) box.hidden = true;
    return;
  }
  const t = video.currentTime;
  const line = currentLine(lines, t);
  const enLine = currentLine(en.get(v) ?? [], t);
  const key = `${v}|${line?.start}|${enLine?.start}|${video.paused}|${version}`;
  if (key === shown && box?.isConnected) return;
  shown = key;
  if (!box?.isConnected) player.append((box = makeBox()));
  box.hidden = false;
  box.classList.toggle("ct-paused", video.paused);
  box.querySelector<HTMLSelectElement>(".ct-level")!.value = String(me.level);
  box.querySelector(".ct-jp")!.replaceChildren(...(line ? lineNodes(line) : []));
  box.querySelector(".ct-en")!.textContent = enLine?.text ?? "";
}
requestAnimationFrame(frame);
