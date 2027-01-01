// Isolated world: the subtitle overlay. It shows the sentence that is being said. Words above the learner's level get their
// reading above and their meaning below, pointing at such a word or clicking any explains it, and YouTube's English line shows
// on hover, on pause or always. The line rests low, goes up when YouTube shows its controls, and can be dragged. S says the sentence again, and
// the video can wait while the mouse rests on it. How it all looks is in ../look.css.
import jlpt from "../data/jlpt-kanji.json";
import {
  englishFor,
  furigana,
  isLoanword,
  jumpTo,
  kanjiLevels,
  linesAt,
  needsHelp,
  parseJson3,
  pressable,
  shortMeaning,
  toggleMark,
  trackAt,
  units,
  wholeEnglish,
  type Entry,
  type Learner,
  type Line,
  type Unit,
  videoAt,
  type Word,
  toHiragana,
} from "./engine";
import { button, DEFAULTS, el, setting, show } from "./form";

/** words come from the service worker, for all lines at once; units need the dictionary, so they come line by line. */
type JpLine = Line & { words?: Word[]; units?: Unit[]; asked?: boolean };

const levels = kanjiLevels(jlpt);
const jp = new Map<string, JpLine[]>(); // track, as trackAt names it -> Japanese caption lines
const en = new Map<string, Line[]>(); // track -> YouTube's English translation of it
const me: Learner = { level: 5, known: new Set(), unknown: new Set() };
const prefs = { ...DEFAULTS, place: 0 }; // the other settings, and how high the line was dragged: a share of the player's height
let loaded = false; // until stored marks arrive, saving would overwrite them with nothing
let answered = false; // the learner has told us their level
let version = 0; // bumped to redraw the Japanese line: words arrived, a mark or a setting changed

/** Takes over what is stored: at the start, and whenever the settings or any tab save, so tabs don't overwrite each other's marks. */
function apply(s: Record<string, unknown>): void {
  if (s.place === prefs.place && Object.keys(s).length === 1) return; // our own drag, already on screen: redrawing would close the word's window
  if (typeof s.level === "number") [me.level, answered] = [s.level, true];
  if (typeof s.english === "boolean") prefs.english = s.english;
  if (typeof s.meanings === "boolean") prefs.meanings = s.meanings;
  if (typeof s.scale === "number") prefs.scale = s.scale; // was "size" up to 0.1.1, when "normal" was larger
  if (typeof s.waits === "boolean") prefs.waits = s.waits;
  if (typeof s.place === "number") prefs.place = s.place;
  if (Array.isArray(s.known)) me.known = new Set(s.known);
  if (Array.isArray(s.unknown)) me.unknown = new Set(s.unknown);
  version++;
}

chrome.storage.local.get().then((s) => {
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
  chrome.storage.local.set({ known: [...me.known], unknown: [...me.unknown] });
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
  const auto = p.get("kind") === "asr"; // YouTube's translation of an automatic track says so too
  let lines: Line[];
  try {
    lines = parseJson3(body, auto);
  } catch {
    return; // not json3: nothing to show
  }
  if (!p.get("v") || !lines.length) return;
  const kind = !auto ? "" : body.includes("tOffsetMs") ? ", automatic, with word times" : ", automatic, without word times";
  console.info(`[CookedTranslate] captured ${p.get("tlang") ?? p.get("lang")} captions: ${lines.length} lines${kind}`);
  const track = trackAt(url);
  if (p.get("tlang") === "en") en.set(track, auto ? wholeEnglish(lines) : lines);
  else if (!p.has("tlang") && p.get("lang")?.startsWith("ja")) {
    if (!jp.has(track)) jp.set(track, lines); // plain rows for now; a later copy waits for its words, so the furigana don't flicker
    ask({ type: "cut", lines, auto }).then(
      (cut: JpLine[]) => {
        jp.set(track, cut);
        version++;
      },
      (err) => console.warn("[CookedTranslate] tokenizer failed:", err),
    );
  }
});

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

/** Lets the line be dragged up and down, by a word too: a click may wobble up to 5 px. */
function draggable(wrap: HTMLElement, box: HTMLElement): void {
  wrap.addEventListener("pointerdown", (down) => {
    if (down.button) return; // only the left one
    const from = box.clientHeight - wrap.offsetTop - wrap.offsetHeight;
    const done = new AbortController(), options = { capture: true, signal: done.signal };
    const dragged = () => wrap.hasPointerCapture(down.pointerId);
    // On the window: a quick hand leaves the line before those 5 px are over.
    window.addEventListener("pointermove", (e) => {
      const by = down.clientY - e.clientY;
      if (!dragged()) {
        if (Math.abs(by) < 5) return;
        wrap.setPointerCapture(down.pointerId); // so the click at the end goes to the line, not to the word
        box.classList.add("ct-held");
      }
      prefs.place = (from + by) / box.clientHeight;
      place(box);
    }, options);
    const end = () => {
      done.abort();
      if (dragged() && connected()) chrome.storage.local.set({ place: prefs.place });
    };
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", end, options);
  });
}

/**
 * With "Waits when I point" the video stops while the mouse rests on the line; only crossing it doesn't count. It starts
 * with the first real movement: Chrome also sends pointerenter when the line glides under a mouse that lies still.
 */
function waiting(wrap: HTMLElement): void {
  wrap.addEventListener("pointermove", () => {
    if (prefs.waits && !rest) rest = window.setTimeout(() => now && pause(now.video), 250);
  });
  wrap.addEventListener("pointerleave", () => {
    clearTimeout(rest);
    rest = 0;
    if (!picked && shown !== "level") playOn();
  });
}

/** Resting on a word opens its window, and the video plays on. It starts with a real movement, as above. */
function pointable(b: HTMLElement, u: Unit): void {
  b.addEventListener("pointermove", () => {
    if (b === picked) clearTimeout(away);
    if (kept || shown === "level" || b === picked || b === aimed) return; // the window of a click, or the first question, stays
    aimed = b;
    clearTimeout(aim);
    aim = window.setTimeout(() => explain(b, u, false), 200);
  });
  b.addEventListener("pointerdown", () => clearTimeout(aim)); // a drag
  b.addEventListener("pointerleave", () => {
    clearTimeout(aim);
    aimed = undefined;
    left();
  });
}

/** Off the word or its window: there's time to get from one to the other. */
function left(): void {
  clearTimeout(away);
  if (picked && !kept) away = window.setTimeout(unpick, 300);
}

const place = (box: HTMLElement) => box.style.setProperty("--place", `${prefs.place * 100}cqh`);

function makeOverlay() {
  const line = el("div", "ct-jp");
  line.lang = "ja"; // picks Japanese letter shapes, not Chinese ones, and a Japanese voice in screen readers
  const popup = el("div", "ct-pop");
  popup.hidden = true;
  popup.setAttribute("aria-live", "polite");
  popup.addEventListener("pointerenter", () => clearTimeout(away));
  popup.addEventListener("pointerleave", left);
  const english = el("div", "ct-en");
  const again = button("ct-again", () => replay(0), "↺");
  again.title = "Hear it again (S). One sentence back: A. One forward: D.";
  again.ariaLabel = "Hear it again";
  const wrap = el("div", "ct-wrap", line, english, again);
  const icon = el("summary", "", "火");
  icon.lang = "ja";
  icon.title = icon.ariaLabel = "CookedTranslate settings";
  const menu = el("details", "ct-menu", icon, el("div", "ct-panel", setting("level"), setting("english"), setting("meanings"), setting("scale"), setting("waits")));
  const box = el("div", "ct-look", wrap, popup, menu);
  box.id = "ct-box";
  draggable(wrap, box);
  waiting(wrap);
  new ResizeObserver(() => { // the text grows with the player
    for (const row of line.children) spread(row as HTMLElement);
    stand();
    translated = undefined; // more or less English fits now
  }).observe(box);
  // Keep clicks and keys inside the overlay away from YouTube's player (play/pause, fullscreen, shortcuts, double speed while the button is held).
  for (const type of ["click", "dblclick", "pointerdown", "mousedown", "keydown"]) box.addEventListener(type, (e) => e.stopPropagation());
  // Clicking a button leaves the focus on the player, so Space still pauses. Dragging the line selects no text.
  box.addEventListener("mousedown", (e) => {
    if ((e.target as Element).closest("button, summary, .ct-wrap")) e.preventDefault();
  });
  return { box, wrap, line, popup, english, menu };
}

/**
 * A meaning may hang over the words next to its own. Where two would touch, or one would leave the box, their words move apart.
 * Where the text needs two rows, the box becomes as narrow as they are. In one row the letters stand in the middle: where a wide
 * meaning, or the empty half of 。 or 「, makes one end emptier, the other side gets as much air.
 * shortcut: not in two rows, where a wide meaning still moves its row a bit. Worth it if someone notices.
 */
function spread(line: HTMLElement): void {
  const text = line.firstElementChild!, means = [...line.querySelectorAll<HTMLElement>(".ct-mean")], words = means.map((m) => m.parentElement!);
  line.style.width = line.style.padding = "";
  for (const w of words) w.style.margin = "";
  const at = (e: Element) => e.getBoundingClientRect(), side = parseFloat(getComputedStyle(line).paddingLeft);
  // Measured from the text in the word's row, not from the box: that one also grows with the English line.
  const row = (w: Element) => [...text.getClientRects()].find((r) => r.top >= at(w).top && r.bottom <= at(w).bottom) ?? at(line);
  const beside = (i: number) => !!words[i - 1] && !!words[i] && Math.abs(at(words[i - 1]!).top - at(words[i]!).top) < 9; // in the same row
  means.forEach((m, i) => {
    const from = beside(i) ? at(means[i - 1]!).right : row(words[i]!).left - side;
    words[i]!.style.marginLeft = `${Math.max(0, from - at(m).left)}px`;
  });
  means.forEach((m, i) => {
    if (!beside(i + 1)) words[i]!.style.marginRight = `${Math.max(0, at(m).right - row(words[i]!).right - side)}px`;
  });
  const rows = [...text.getClientRects()], tops = new Set(rows.map((r) => Math.round(r.bottom)));
  if (tops.size > 1) line.style.width = `${Math.ceil(Math.max(...rows.map((r) => r.right - r.left))) + 1 + 2 * side}px`;
  else {
    const half = parseFloat(getComputedStyle(line).fontSize) / 2, said = text.textContent!, first = words[0], last = words.at(-1);
    let left = /^[「『（【〈《]/.test(said) ? half : 0, right = /[。、，．」』）】〉》]$/.test(said) ? half : 0; // the empty space at each end
    if (first && said.startsWith(first.textContent!)) left += parseFloat(first.style.marginLeft);
    if (last && said.endsWith(last.textContent!)) right += parseFloat(last.style.marginRight) || 0;
    const room = Math.max(0, 0.9 * ui!.box.clientWidth - at(text).width - 2 * side - 1); // another row would be worse
    line.style[right > left ? "paddingLeft" : "paddingRight"] = `${side + Math.min(Math.abs(right - left), room)}px`;
  }
}

const pen = document.createElement("canvas").getContext("2d")!; // measures the English, also while nobody sees it

/** Do two rows on screen hold this English? The first can end early, because the next word is too long for it. The 90% and the 28 px are in look.css. */
function fits(text: string): boolean {
  const { font, fontSize } = getComputedStyle(ui!.english);
  pen.font = font;
  return pen.measureText(text).width < 2 * (0.9 * ui!.box.clientWidth - 28) - 5 * parseFloat(fontSize);
}

let ui: ReturnType<typeof makeOverlay> | undefined;
let now: { video: HTMLVideoElement; lines: JpLine[] } | undefined; // what plays, as long as our line shows
let there: JpLine[] = []; // the lines on screen
let drawn = ""; // …with which version of the words and marks
let translated: Line[] | undefined; // the English its translation was taken from
let shown = ""; // what the popup shows: "word", "level", "refresh" or nothing
let picked: HTMLElement | undefined; // the word whose popup is open
let kept = false; // …by a click, so it stays until the video plays on
let aimed: HTMLElement | undefined; // the word under the mouse
let aim = 0; // the timer that opens its window
let away = 0; // …and the one that closes it
let resume = false; // we paused the video, for a popup or a resting mouse, so we also start it again
let rest = 0; // the timer that pauses it, set once while the mouse is on the line
let stopped = false; // …for the level question, which does it only once

/** The word as written, with dots under it: it can be pressed. When the learner needs help: the reading over its kanji, and the meaning under it if the word is new, too. */
function spelled(u: Unit): (Node | string)[] {
  const help = needsHelp(u, me, levels);
  if (!help) return [el("span", "ct-dots", u.s)];
  // In 目を覚ます, a learner may know 目 but not 覚.
  const hard = (s: string, r: string) => r && (me.unknown.has(u.l) || needsHelp({ ...u, s, r, l: s }, me, levels));
  const text = furigana(u.s, u.r).map(([s, r]) => (hard(s, r) ? el("ruby", "", s, el("rt", "", r)) : s));
  const word = el("span", "ct-dots", ...text), means = help === "both" && prefs.meanings && shortMeaning(u);
  if (!means) return [word];
  const meaning = el("span", "ct-mean", means);
  meaning.lang = "en";
  return [word, meaning];
}

function lineNodes(line: JpLine): (Node | string)[] {
  if (!line.units) return [line.text]; // until the dictionary answers
  const nodes: (Node | string)[] = [];
  for (const u of line.units) {
    const before = nodes.at(-1);
    if (pressable(u)) {
      const parts = spelled(u), word = button(parts.length > 1 ? "ct-word ct-help" : "ct-word", (b) => explain(b, u, true), ...parts);
      pointable(word, u);
      nodes.push(word);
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
  stand();
}

/** Puts the window right above the line, over its word, but always inside the player. */
function stand(): void {
  if (!ui || ui.popup.hidden) return;
  const old = ui.line.children.length > 1 && !ui.line.lastElementChild!.contains(picked ?? null) ? (ui.line.firstElementChild as HTMLElement).offsetHeight : 0;
  const middle = (e: Element) => e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2;
  const room = (ui.box.clientWidth - ui.popup.offsetWidth) / 2 - 12, by = picked ? middle(picked) - middle(ui.box) : 0;
  ui.popup.style.cssText = `left: ${Math.max(-room, Math.min(room, by))}px; margin-bottom: ${old + 6}px`;
}

function closePopup(): void {
  clearTimeout(aim);
  clearTimeout(away);
  picked?.classList.remove("ct-picked");
  picked = undefined;
  kept = false;
  if (ui) openPopup("");
}

/** Closes the word's window. The video plays on if we had stopped it. */
function unpick(): void {
  closePopup();
  if (!prefs.waits || !ui!.wrap.matches(":hover")) playOn(); // or it waits until the mouse leaves the line
}

function pause(video: HTMLVideoElement): void {
  if (video.paused) return;
  video.pause();
  resume = true;
}

const play = (video: HTMLVideoElement) => void video.play().catch(() => {}); // it rejects if something pauses it again at once

function playOn(): void {
  if (now && resume) play(now.video);
}

/** Closes the word's window or the settings. Was one of them opened by a click? */
function close(): boolean {
  const open = kept || !!ui?.menu.open;
  if (ui) ui.menu.open = false;
  if (picked) unpick();
  return open;
}

/** Plays the sentence again (0), the one before it (-1) or the next one (1). */
function replay(by: number): void {
  const to = now && jumpTo(now.lines, now.video.currentTime, by);
  if (to === undefined) return;
  clearTimeout(rest); // it isn't set anew before the mouse has left the line
  now!.video.currentTime = to;
  play(now!.video);
}

// shortcut: in a 360° video these keys also turn the picture, and there ours win. Make them a setting if someone minds.
const JUMPS: Record<string, number> = { a: -1, s: 0, d: 1 };
window.addEventListener("keydown", (e) => {
  const at = e.composedPath()[0], by = JUMPS[e.key?.toLowerCase()]; // Chrome's autofill sends events without a key
  if (!now || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (at instanceof HTMLElement && (at.isContentEditable || at.matches("input, textarea, select"))) return; // a comment, the search
  if (by !== undefined) replay(by);
  else if (e.key !== "Escape" || !close()) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

// A click on the picture beside an open window only closes it: YouTube would pause or play as well.
let beside = false;
for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
  window.addEventListener(type, (e) => {
    if (!(e.target instanceof Element && e.target.matches("#movie_player, #movie_player video, #movie_player .html5-video-container"))) return;
    if (type === "pointerdown") beside = close();
    if (beside) e.stopPropagation();
  }, true);
}

/** Shows what a word means. A click also pauses, and keeps the window open. */
function explain(b: HTMLElement, u: Unit, click: boolean): void {
  if (!now) return;
  closePopup();
  if (click) pause(now.video);
  [picked, kept] = [b, click];
  b.classList.add("ct-picked");
  openPopup("word", ...wordNodes(u));
}

function wordNodes(u: Unit): Node[] {
  const title = (w: string, r: string) => {
    const b = el("b", "", w || r, ...(w && r ? [" ", el("span", "ct-read", r)] : []));
    b.lang = "ja";
    return b;
  };
  const also = (e: Entry) => el("div", "ct-also", title(e.w, e.r), " ", e.senses[0]?.join("; ") ?? "");

  const [best, ...others] = u.entries;
  const foot = el("div", "ct-foot");
  const meaning = shortMeaning(u);
  if (!u.num && (u.r || (meaning && prefs.meanings))) { // only when it changes something: a kana word has just a meaning to show
    const mark = () => {
      toggleMark(u, me, levels);
      save();
      close();
    };
    foot.append(button("ct-mark", mark, needsHelp(u, me, levels) ? "I know this word" : "Help me with this word"));
  }
  const loan = !!best && isLoanword(best.id), credit = el("a", "ct-credit", loan ? "UniDic" : "JMdict");
  credit.href = loan ? "https://clrd.ninjal.ac.jp/unidic/" : "https://www.edrdg.org/edrdg/licence.html";
  credit.target = "_blank";
  credit.rel = "noopener";
  credit.title = loan ? "The English word it comes from, by UniDic, © NINJAL" : "Meanings from JMdict, © EDRDG, used under its licence";
  foot.append(credit);

  if (!best || !meaning) { // a name: what we know is how it's read. If it's a word too, the kind of name is wrong too often to say
    const what = best ? "Probably a name. As a word:" : u.name ? `Probably ${u.name}.` : "Not in the dictionary. Maybe a name?";
    return [title(u.s, u.r), el("div", "", what), ...u.entries.map(also), foot];
  }
  // The title reads a word as it's read above it: その後 is そのご there, and そのあと to the dictionary. But アメリカじん keeps its katakana.
  const other = best.w === u.s && !u.num && u.r && u.r !== toHiragana(best.r);
  return [title(best.w, other ? u.r : best.r), el("ol", "", ...best.senses.map((s) => el("li", "", s.join("; ")))), ...others.map(also), foot];
}

/** The one question at the first start. */
const levelNodes = (): Node[] => [
  setting("level"),
  el("div", "ct-note", "Pick the hardest group you know. Harder words get help. That's only a start: point at a word you know and press “I know this word”. Change your level later with 火 at the top right of the video."),
];

function frame(): void {
  requestAnimationFrame(frame);
  const player = document.getElementById("movie_player");
  const video = player?.querySelector("video");
  // Twice a second, page-hook notes which video it looked at, and which track is on; as long as we don't have that one, another
  // of this video will do. It sets data-ct-off while captions are off or in another language. Ads count here too: until
  // page-hook looks again, the first line would flash.
  const seen = player?.getAttribute("data-ct-video"), v = videoAt(location, seen) ?? "";
  const off = !player || seen !== v || player.matches("[data-ct-off], .ad-showing");
  const track = off ? undefined : [player.getAttribute("data-ct-track")!, ...jp.keys()].find((x) => jp.has(x) && x.startsWith(`${v} `));
  const lines = track && jp.get(track);
  player?.classList.toggle("ct-on", !!lines); // hide YouTube's own captions while ours show
  now = video && lines ? { video, lines } : undefined;
  if (!player || !video || !lines) {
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

  // YouTube marks the player while its controls are hidden. The line goes up when they show, and stays up while it's in
  // use, also between two lines. Dropped by hand (ct-held), it stays where it is until they hide.
  const idle = player.classList.contains("ytp-autohide");
  const used = (e: Element) => e.matches(":hover, :focus-within");
  ui.box.classList.toggle("ct-up", !idle || (ui.box.matches(".ct-up:not(.ct-held)") && (!ui.line.hasChildNodes() || used(ui.box))));
  if (idle && !ui.box.matches(":active")) ui.box.classList.remove("ct-held");
  if (idle && !used(ui.menu)) ui.menu.open = false;

  const t = video.currentTime;
  const [line, old] = (there = linesAt(lines, t, there));
  const only = `${track}|${line?.start}|${version}|${!!line?.units}|`, key = `${only}${old?.start}|${!!old?.units}`;
  if (key !== drawn || en.get(track) !== translated) { // it can come later than the line
    translated = en.get(track);
    ui.box.style.setProperty("--z", String(prefs.scale));
    ui.english.textContent = line ? englishFor(line, lines, translated ?? [], fits) : "";
  }
  if (key !== drawn) {
    const was = (l?: Line) => drawn.startsWith(`${track}|${l?.start}|`); // the newest one until now
    const another = !was(line), rises = old && was(old); // or it's the same one again, with its meanings
    if (!old && drawn.startsWith(only)) { // just the old one goes: someone may be clicking on the other
      ui.line.firstChild!.remove();
    } else ui.line.replaceChildren(...[old, line].flatMap((l) => (l ? el("div", "ct-row", el("span", l.end > t ? "" : "ct-old", ...lineNodes(l))) : [])));
    drawn = key;
    ui.box.classList.toggle("ct-english", prefs.english);
    ui.box.classList.toggle("ct-bare", !prefs.meanings);
    place(ui.box);
    for (const row of ui.line.children) spread(row as HTMLElement);
    if (another) ui.line.lastElementChild?.firstElementChild!.animate({ opacity: [0, 1] }, 100);
    if (rises && !matchMedia("(prefers-reduced-motion: reduce)").matches) ui.line.firstElementChild!.animate({ translate: ["-50% 100%", "-50%"] }, 150); // from where it was
    show({ ...prefs, ...(answered && { level: me.level }) });
    look(line);
    look(old); // new here after a jump
    look(lines.find((l) => l.start > (line?.start ?? t)));
  }
  ui.line.querySelector(".ct-row > span")?.classList.toggle("ct-old", !!old && t >= old.end); // two speakers at once are both bright
  if (picked && ((kept && !video.paused) || !picked.isConnected)) closePopup(); // not connected: redrawn, for another line, setting or mark
  if (!picked) {
    const want = !line ? "" : !connected() ? "refresh" : loaded && !answered && line.units ? "level" : "";
    if (want === "level" && !stopped) {
      stopped = true;
      pause(video);
    }
    if (want !== shown) {
      if (shown === "level" && answered) playOn();
      openPopup(want, ...(want === "level" ? levelNodes() : want ? ["Refresh the page to get the readings and meanings back."] : []));
    }
  }
}
requestAnimationFrame(frame);
