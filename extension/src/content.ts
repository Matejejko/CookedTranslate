// Isolated world: the subtitle overlay. Words above the learner's level get their reading above and their meaning
// below, a click on a word explains it, and YouTube's English line shows on hover or pause.
import jlpt from "../data/jlpt-kanji.json";
import {
  canLookUp,
  currentLine,
  furigana,
  kanjiLevels,
  needsHelp,
  parseJson3,
  SAMPLES,
  shortMeaning,
  toggleMark,
  units,
  type Entry,
  type Learner,
  type Line,
  type Unit,
  type Word,
} from "./engine";

/** words come from the tokenizer, for all lines at once; units need the dictionary, so they come line by line. */
type JpLine = Line & { words?: Word[]; units?: Unit[]; asked?: boolean };

const levels = kanjiLevels(jlpt);
const jp = new Map<string, JpLine[]>(); // video id -> Japanese caption lines
const en = new Map<string, Line[]>(); // video id -> YouTube's English translation
const me: Learner = { level: 5, known: new Set(), unknown: new Set() };
let loaded = false; // until stored marks arrive, saving would overwrite them with nothing
let answered = false; // the learner has told us their level
let version = 0; // bumped to redraw the Japanese line: words arrived, a mark or the level changed

/** Takes over what is stored: at the start, and whenever any tab saves, so tabs don't overwrite each other's marks. */
function apply(s: Record<string, unknown>): void {
  if (typeof s.level === "number") [me.level, answered] = [s.level, true];
  if (Array.isArray(s.known)) me.known = new Set(s.known);
  if (Array.isArray(s.unknown)) me.unknown = new Set(s.unknown);
  version++;
}

chrome.storage.local.get(["level", "known", "unknown"]).then((s) => {
  apply(s);
  loaded = true;
});
chrome.storage.local.onChanged.addListener((changes) =>
  apply(Object.fromEntries(Object.entries(changes).map(([key, c]) => [key, c.newValue]))),
);

/** False once Chrome has updated or reloaded the extension: this page then still runs the old one, cut off from everything. */
const connected = (): boolean => !!chrome.runtime?.id;

function save(): void {
  version++;
  if (!loaded || !connected()) return;
  chrome.storage.local.set({ ...(answered && { level: me.level }), known: [...me.known], unknown: [...me.unknown] });
}

function setLevel(level: number): void {
  me.level = level;
  answered = true;
  save();
}

/** Asks the service worker. */
async function ask(message: object): Promise<any> {
  const res = await chrome.runtime.sendMessage(message);
  if (!res?.ok) throw new Error(res?.error ?? "no answer");
  return res.result;
}

// Caption files copied by page-hook. Page messages are untrusted: parse them, and put them on the page as text only.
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
    return; // not json3: nothing to show
  }
  if (!v || !lines.length) return;
  console.info(`[CookedTranslate] captured ${p.get("tlang") ?? p.get("lang")} captions: ${lines.length} lines`);
  if (p.get("tlang") === "en") en.set(v, lines);
  else if (!p.has("tlang") && p.get("lang")?.startsWith("ja")) {
    addWords(v, lines).catch((err) => console.warn("[CookedTranslate] tokenizer failed:", err));
  }
});

async function addWords(v: string, lines: JpLine[]): Promise<void> {
  if (!jp.has(v)) jp.set(v, lines); // plain text for now; a later copy waits for its words, so the furigana don't flicker
  const words: Word[][] = await ask({ type: "tokenize", lines: lines.map((l) => l.text) });
  lines.forEach((l, i) => (l.words = words[i]));
  jp.set(v, lines);
  version++;
}

/** Fetches what a line's words mean. Called for the line on screen and the next one, so meanings don't pop in late. */
function look(line: JpLine | undefined): void {
  if (!line?.words || line.asked || !connected()) return;
  line.asked = true;
  ask({ type: "lookup", words: line.words }).then(
    (found: Entry[][]) => (line.units = units(line.words!, found)),
    (err) => {
      line.asked = false; // tried again the next time it's drawn
      console.warn("[CookedTranslate] dictionary failed:", err);
    },
  );
}

// Sizes are in cqw (1% of the player's width), so the text scales with the player, not the browser window.
const style = document.createElement("style");
style.textContent = `
#ct-box { position: absolute; left: 0; right: 0; bottom: max(18%, 112px); z-index: 60; container-type: inline-size;
  display: flex; justify-content: center; pointer-events: none;
  font-family: "Noto Sans JP", "Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic", Meiryo, sans-serif; }
#ct-box[hidden] { display: none; }
#ct-box .ct-wrap { position: relative; max-width: 90%; pointer-events: auto; }
#ct-box .ct-jp { padding: 0 14px; border-radius: 6px; background: rgba(8, 8, 8, 0.78); color: #fff;
  --m: max(12px, 0.44em); /* size of the meanings */
  font-size: clamp(18px, 2.2cqw, 42px); line-height: calc(1.8em + var(--m) * 1.3); text-align: center; } /* always room for both */
#ct-box .ct-jp:empty, #ct-box .ct-en:empty { display: none; }
#ct-box rt { font-size: 0.5em; line-height: 1; color: #ffd54f; }
#ct-box .ct-word { all: unset; cursor: pointer; border-radius: 3px; }
#ct-box .ct-word:hover { background: rgba(255, 255, 255, 0.15); }
#ct-box .ct-word.ct-picked { background: rgba(255, 213, 79, 0.35); }
#ct-box .ct-help { display: inline-flex; flex-direction: column; align-items: center; }
#ct-box .ct-mean { box-sizing: border-box; height: 1.3em; margin-top: -1.3em; max-width: 11em; padding: 0 0.3em; color: #b9d7ea;
  font-size: var(--m); line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#ct-box .ct-keep { white-space: nowrap; }
/* The next three hang off the Japanese line without taking up space, so they can't move it. */
#ct-box .ct-en { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); width: max-content; max-width: 90cqw;
  box-sizing: border-box; padding: 2px 10px; border-radius: 4px; background: rgba(8, 8, 8, 0.65); color: #e8e8e8;
  font-size: clamp(13px, 1.4cqw, 26px); line-height: 1.4; text-align: center; visibility: hidden; }
#ct-box .ct-wrap:hover .ct-en, #ct-box.ct-paused .ct-en { visibility: visible; }
#ct-box .ct-level { position: absolute; right: 0; bottom: 100%; font-size: 12px; opacity: 0; }
#ct-box .ct-wrap:hover .ct-level, #ct-box .ct-level:focus { opacity: 1; }
#ct-box .ct-wrap:has(.ct-pop:not([hidden])) .ct-level { visibility: hidden; } /* or it peeks out from under the popup */
#ct-box .ct-pop { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); z-index: 1; box-sizing: border-box;
  width: max-content; max-width: min(90cqw, 30em); max-height: min(30cqw, 50vh); overflow-y: auto; overscroll-behavior: contain;
  margin-bottom: 6px; padding: 10px 14px; border-radius: 8px; background: #1c1c1e; color: #f1f1f1;
  font-size: clamp(13px, 1.3cqw, 20px); line-height: 1.45; text-align: left; }
#ct-box .ct-pop > b { font-size: 1.3em; }
#ct-box .ct-pop ol { margin: 2px 0 0; padding: 0 0 0 1.5em; list-style: decimal; }
#ct-box .ct-also { margin-top: 4px; color: #bdbdbd; }
#ct-box .ct-foot { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 8px; }
#ct-box .ct-mark { all: unset; cursor: pointer; padding: 3px 12px; border-radius: 99px; background: #ffd54f; color: #111; font-weight: 600; }
#ct-box .ct-answers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 8px; }
#ct-box .ct-answer { all: unset; cursor: pointer; padding: 4px 12px; border-radius: 6px; background: #3a3a3c; text-align: center; }
#ct-box .ct-answer:hover { background: #ffd54f; color: #111; }
#ct-box .ct-answer span { display: block; font-size: 1.35em; }
#ct-box .ct-credit { margin-left: auto; color: #aaa; font-size: 0.85em; }
#ct-box :focus-visible { outline: 2px solid #ffd54f; outline-offset: 2px; }
#movie_player.ct-on .ytp-caption-window-container { display: none !important; }
`;
document.documentElement.append(style);

/** An element with children. Strings become text, never HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...children);
  return e;
}

function button(className: string, onClick: (b: HTMLButtonElement) => void, ...children: (Node | string)[]) {
  const b = el("button", className, ...children);
  b.type = "button";
  b.addEventListener("click", () => onClick(b));
  return b;
}

function makeOverlay() {
  const level = el("select", "ct-level");
  level.setAttribute("aria-label", "Your JLPT kanji level: words with harder kanji get their reading and meaning");
  level.title = jlpt.credit;
  for (const [value, label] of [
    [6, "I can't read kanji yet"],
    [5, "I know N5 kanji"],
    [4, "I know N4 kanji"],
    [3, "I know N3 kanji"],
    [2, "I know N2 kanji"],
    [1, "I know N1 kanji"],
  ] as const) {
    level.add(new Option(label, String(value)));
  }
  level.addEventListener("change", () => {
    setLevel(Number(level.value));
    level.blur(); // or Space would open the menu again instead of pausing the video
    document.getElementById("movie_player")?.focus();
  });
  const line = el("div", "ct-jp");
  line.lang = "ja"; // picks Japanese letter shapes, not Chinese ones, and a Japanese voice in screen readers
  const popup = el("div", "ct-pop");
  popup.hidden = true;
  popup.setAttribute("aria-live", "polite");
  const english = el("div", "ct-en");
  const box = el("div", "", el("div", "ct-wrap", level, line, popup, english));
  box.id = "ct-box";
  // Keep clicks and keys inside the overlay away from YouTube's player (play/pause, fullscreen, shortcuts).
  for (const type of ["click", "dblclick", "mousedown", "keydown"]) box.addEventListener(type, (e) => e.stopPropagation());
  // Clicking a button leaves the focus on the player, so Space still pauses.
  box.addEventListener("mousedown", (e) => {
    if ((e.target as Element).closest("button")) e.preventDefault();
  });
  return { box, level, line, popup, english };
}

let ui: ReturnType<typeof makeOverlay> | undefined;
let drawn = ""; // which line is on screen, with which version of the words and marks
let shown = ""; // what the popup shows: "word", "level", "refresh" or nothing
let picked: { button: HTMLElement; line: JpLine } | undefined; // the word whose popup is open
let resume = false; // we paused the video for a popup, so we also start it again
let stopped = false; // …for the level question, which does it only once

/** The word as written. When the learner needs help: the reading over its kanji, and the meaning under it. */
function spelled(u: Unit): (Node | string)[] {
  if (!needsHelp(u, me, levels)) return [u.s];
  // In 目を覚ます, a learner may know 目 but not 覚.
  const hard = (s: string, r: string) => r && (me.unknown.has(u.l) || needsHelp({ ...u, s, r, l: s }, me, levels));
  const text = furigana(u.s, u.r).map(([s, r]) => (hard(s, r) ? el("ruby", "", s, el("rt", "", r)) : s));
  const meaning = el("span", "ct-mean", shortMeaning(u));
  meaning.lang = "en";
  return [el("span", "", ...text), meaning];
}

function lineNodes(line: JpLine): (Node | string)[] {
  if (!line.units) return [line.text]; // until the dictionary answers
  const nodes: (Node | string)[] = [];
  for (const u of line.units) {
    const before = nodes.at(-1);
    if (canLookUp(u)) {
      const parts = spelled(u);
      nodes.push(button(parts.length > 1 ? "ct-word ct-help" : "ct-word", (b) => explain(b, line, u), ...parts));
    } else if (before instanceof HTMLElement && /^[、。，．…！？!?」』）)]/.test(u.s)) {
      nodes.splice(-1, 1, el("span", "ct-keep", before, u.s)); // or a new row could start with 。
    } else nodes.push(u.s);
  }
  return nodes;
}

function openPopup(what: string, ...nodes: (Node | string)[]): void {
  shown = what;
  ui!.popup.replaceChildren(...nodes);
  ui!.popup.hidden = !what;
}

function closePopup(): void {
  picked?.button.classList.remove("ct-picked");
  picked = undefined;
  if (ui) openPopup("");
}

function pause(video: HTMLVideoElement): void {
  if (video.paused) return;
  video.pause();
  resume = true;
}

/** A click on a word: pause, and show what it means. */
function explain(b: HTMLElement, line: JpLine, u: Unit): void {
  const video = b.closest("#movie_player")?.querySelector("video");
  if (!video) return;
  closePopup();
  pause(video);
  picked = { button: b, line };
  b.classList.add("ct-picked");
  openPopup("word", ...wordNodes(u, video));
}

function wordNodes(u: Unit, video: HTMLVideoElement): Node[] {
  const name = (text: string) => {
    const b = el("b", "", text);
    b.lang = "ja";
    return b;
  };
  const title = (e: Entry) => name(e.w ? `${e.w}【${e.r}】` : e.r);

  const [best, ...others] = u.entries;
  const foot = el("div", "ct-foot");
  if (!u.num && (u.r || best)) {
    const mark = () => {
      toggleMark(u, me, levels);
      save();
      closePopup();
      if (resume) video.play();
    };
    foot.append(button("ct-mark", mark, needsHelp(u, me, levels) ? "I know this word" : "Help me with this word"));
  }
  const credit = el("a", "ct-credit", "JMdict");
  credit.href = "https://www.edrdg.org/edrdg/licence.html";
  credit.target = "_blank";
  credit.rel = "noopener";
  credit.title = "Meanings from JMdict, © EDRDG, used under its licence";
  foot.append(credit);

  if (!best) return [name(u.l), el("div", "", "Not in the dictionary. Maybe a name?"), foot];
  return [
    title(best),
    el("ol", "", ...best.senses.map((s) => el("li", "", s.join("; ")))),
    ...others.map((e) => el("div", "ct-also", title(e), " ", e.senses[0]?.join("; ") ?? "")),
    foot,
  ];
}

/** The one question at the first start. */
function levelNodes(video: HTMLVideoElement): Node[] {
  const answers = [6, 5, 4, 3, 2, 1].map((level) => {
    const answer = () => {
      setLevel(level);
      closePopup();
      if (resume) video.play();
    };
    const kanji = el("span", "", SAMPLES[level] ?? "あいう");
    kanji.lang = "ja";
    return button("ct-answer", answer, SAMPLES[level] ? `N${level}` : "None yet", kanji);
  });
  const list = el("div", "ct-answers", ...answers);
  list.title = jlpt.credit;
  return [
    el("b", "", "Which kanji can you read?"),
    el("div", "", "Pick the hardest group you know. Words with harder kanji then show their reading and meaning. To change it later, point at the subtitles."),
    list,
  ];
}

function frame(): void {
  requestAnimationFrame(frame);
  const v = new URLSearchParams(location.search).get("v");
  const player = document.getElementById("movie_player");
  const video = player?.querySelector("video");
  // page-hook sets data-ct-off while captions are off or in another language, or an ad is playing.
  const lines = v && !player?.hasAttribute("data-ct-off") ? jp.get(v) : undefined;
  player?.classList.toggle("ct-on", !!lines); // hide YouTube's own captions while ours show
  if (!v || !player || !video || !lines) {
    if (ui) ui.box.hidden = true;
    return;
  }
  if (!ui?.box.isConnected) {
    ui = makeOverlay();
    player.append(ui.box);
    drawn = shown = "";
  }
  ui.box.hidden = false;
  ui.box.classList.toggle("ct-paused", video.paused);
  if (!video.paused) resume = false;

  const t = video.currentTime;
  const line = currentLine(lines, t);
  if (picked && (!video.paused || picked.line !== line)) closePopup();
  const key = `${v}|${line?.start}|${version}|${!!line?.units}`;
  if (key !== drawn) {
    drawn = key;
    ui.line.replaceChildren(...(line ? lineNodes(line) : []));
    ui.level.value = String(me.level);
    look(line);
    look(lines.find((l) => l.start > (line?.start ?? t)));
  }
  if (!picked) {
    const want = !line ? "" : !connected() ? "refresh" : loaded && !answered && line.units ? "level" : "";
    if (want === "level" && !stopped) {
      stopped = true;
      pause(video);
    }
    if (want !== shown) {
      openPopup(want, ...(want === "level" ? levelNodes(video) : want ? ["Refresh the page to get the readings and meanings back."] : []));
    }
  }
  const english = currentLine(en.get(v) ?? [], t)?.text ?? "";
  if (ui.english.textContent !== english) ui.english.textContent = english;
}
requestAnimationFrame(frame);
