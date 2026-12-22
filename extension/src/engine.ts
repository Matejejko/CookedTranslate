// Pure logic: no DOM, no chrome APIs, so everything here is unit-tested.

export interface Line {
  start: number; // seconds
  end: number;
  text: string;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: { utf8?: string }[];
}

/** YouTube json3 captions -> lines. Drops empty and newline-only events. Throws on non-JSON. */
export function parseJson3(json: string): Line[] {
  const events: Json3Event[] = JSON.parse(json).events ?? [];
  const lines: Line[] = [];
  for (const ev of events) {
    const text = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\n/g, " ").trim();
    if (!text) continue;
    const start = (ev.tStartMs ?? 0) / 1000;
    lines.push({ start, end: start + (ev.dDurationMs ?? 0) / 1000, text });
  }
  return lines;
}

/** The line on screen at time t: the latest-starting line that covers t (auto-caption lines overlap). */
export function currentLine<T extends Line>(lines: T[], t: number): T | undefined {
  let hit: T | undefined;
  for (const l of lines) if (l.start <= t && t < l.end && (!hit || l.start >= hit.start)) hit = l;
  return hit;
}

interface CaptionTrack {
  languageCode?: string;
  kind?: string; // "asr" = auto-generated
  vssId?: string;
}

/** The caption track to switch on: only when Japanese is the language spoken, and creator-made before auto-generated. */
export function japaneseTrack(playerResponse: any): CaptionTrack | undefined {
  const c = playerResponse?.captions?.playerCaptionsTracklistRenderer;
  const tracks: CaptionTrack[] = c?.captionTracks ?? [];
  // Auto-dubbed videos have an auto-generated track per dub, so the original audio ("ja.4") decides first.
  const spoken: string =
    c?.audioTracks?.[c.defaultAudioTrackIndex ?? 0]?.audioTrackId ??
    tracks.find((t) => t.kind === "asr")?.languageCode ??
    (KANA.test(playerResponse?.videoDetails?.title ?? "") ? "ja" : "");
  if (!spoken.startsWith("ja")) return undefined;
  const ja = tracks.filter((t) => t.languageCode?.startsWith("ja"));
  return ja.find((t) => t.kind !== "asr") ?? ja[0];
}

/** One token of a caption line. */
export interface Word {
  s: string; // surface, as written in the line
  r: string; // reading in hiragana; "" when the surface has no kanji
  l: string; // dictionary form: marks are kept per dictionary form, so 行っ and 行きます share one
  p: string; // part of speech, as kuromoji names it
  num: boolean; // number or counter: read one by one (一人 as いち + にん, not ひとり), so its reading isn't shown
}

const KANJI = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

export const toHiragana = (s: string): string =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

interface Token {
  surface_form: string;
  basic_form: string;
  reading?: string;
  pos: string;
  pos_detail_1: string;
  pos_detail_2: string;
}

/** kuromoji token -> Word. Its "*" means "no value". */
export function toWord(t: Token): Word {
  const s = t.surface_form;
  const l = t.basic_form && t.basic_form !== "*" ? t.basic_form : s;
  return {
    s,
    r: KANJI.test(s) && t.reading && t.reading !== "*" ? toHiragana(t.reading) : "",
    l,
    p: t.pos,
    num: t.pos_detail_1 === "数" || t.pos_detail_2 === "助数詞",
  };
}

/**
 * Worth a click: anything with kanji (に対して too, a particle to kuromoji), and kana words other than particles,
 * auxiliaries and symbols. A lone kana (ん, の) is grammar whatever kuromoji calls it.
 */
export const canLookUp = (w: Word): boolean =>
  KANJI.test(w.l) || (KANA.test(w.l) && w.l.length > 1 && !["助詞", "助動詞", "記号"].includes(w.p));

/** A dictionary entry as the popup shows it. */
export interface Entry {
  id: string; // JMdict's entry number, in base 36
  w: string; // how it's written; "" when that's normally in kana
  r: string; // its main reading
  senses: string[];
}

/** Which of the 256 dictionary files holds a word. build-words.mjs and the lookup must agree on it. */
export const wordShard = (key: string): number => toHiragana(key).codePointAt(0)! % 256;

// Common words that the ranking below gets wrong or can't find: what to look up first instead. Add to it when users report one.
const INSTEAD: Record<string, string> = { だれ: "誰", もの: "物", つく: "付く", に関する: "関する", を通じて: "通じて" };

/** The dictionary files a click on this word needs: one or two. */
export const shardsFor = ({ s, l }: Word): number[] => [...new Set([INSTEAD[l] ?? l, l, s].map(wordShard))];

// 行ける -> 行く: most can-do forms have no entry of their own.
const PLAIN: Record<string, string> = { え: "う", け: "く", げ: "ぐ", せ: "す", て: "つ", ね: "ぬ", べ: "ぶ", め: "む", れ: "る" };

/**
 * What word i of a line most likely means: at most 3 entries, best first.
 * A row is `reading \t form|form \t flags \t sense…` and a sense is `marks¦gloss¦gloss`. The flags used here: a leading
 * g, i, k or s = verb, C = common, U = usually written in kana, a tag with an i after the ~ = on a list of 10,000 basic
 * words, #id = the entry (one row per reading, the main one first).
 * The rules and weights were tuned on test/lookup.mjs: change them only with its results in view.
 */
export function findEntries(rows: string[], words: Word[], i: number): Entry[] {
  const { s, r, l, p } = words[i]!;

  // The tokenizer's word list is from 2007 and cuts up newer words and set phrases (神+回, 一+人, なら+ない), so the longest
  // run of tokens with an entry wins. One that ends in a particle or past tense is a coincidence: 来+た isn't "all right".
  const runs: [text: string, said: string][] = [];
  for (let j = Math.min(i + 4, words.length - 1); j > i; j--) {
    const last = words[j]!;
    if (last.p === "助詞" || last.p === "記号" || last.s === "た" || last.s === "だ") continue;
    const head = words.slice(i, j).map((w) => w.s).join("");
    const said = words.slice(i, j + 1).map((w) => w.r || toHiragana(w.s)).join("");
    runs.push([head + last.s, said], [head + last.l, said]);
  }
  const plain = l.replace(/([えけげせてねべめれ])る$/, (_, e: string) => PLAIN[e]!);

  // One pass over the file, keeping only the rows of the texts we may ask for.
  const texts = [INSTEAD[l] ?? l, l, s, plain, ...runs.map(([text]) => text)];
  const near = new Map<string, string[][]>(texts.map((key) => [toHiragana(key), []]));
  for (const row of rows) {
    const cells = row.split("\t");
    for (const key of new Set([cells[0]!, ...(cells[1] ?? "").split("|")].map(toHiragana))) near.get(key)?.push(cells);
  }

  const find = (key: string, said: string, isRun = false): Entry[] => {
    const hits = new Map<string, { score: number; exact: boolean; common: boolean; inKana: boolean; entry: Entry }>();
    for (const [reading = "", written = "", flags = "", ...senses] of near.get(toHiragana(key))!) {
      const id = flags.split("#")[1] ?? "";
      const forms = written ? written.split("|") : [];
      const common = /^[a-z]*C/.test(flags);
      const inKana = !forms.length || /^[a-z]*C?U/.test(flags);
      const exact = reading === key || forms.includes(key);
      let same = 0; // kana that agree with how the word is read in this sentence
      while (same < said.length && toHiragana(reading)[same] === said[same]) same++;
      const score =
        1000 * same +
        250 * +(p === "動詞" ? /^[giks]/ : /^(?![gik])/).test(flags) +
        200 * +exact +
        40 * +common +
        20 * +/~[a-z]*i/.test(flags) +
        70 * +(inKana !== KANJI.test(key)) +
        18 * senses.length;
      const hit = hits.get(id);
      if (hit) {
        hit.score = Math.max(hit.score, score);
        hit.exact ||= exact;
      } else {
        const w = forms.includes(key) ? key : inKana ? "" : forms[0]!;
        const entry = { id, w, r: reading, senses: senses.map((x) => x.split("¦").slice(1).join("; ")) };
        hits.set(id, { score, exact, common, inKana, entry });
      }
    }
    return [...hits.values()]
      .sort((a, b) => b.score - a.score)
      .filter((h) =>
        isRun
          ? h.exact && (h.inKana || h.entry.w === key) // spelled as it normally is: し+てい isn't 指定
          : h.exact || h.common || h.inKana, // ヤバ isn't 矢場, a rare word that only sounds the same
      )
      .filter((h, n) => n === 0 || h.common) // rare alternatives are clutter
      .map((h) => h.entry);
  };

  const run = runs.map(([text, said]) => find(text, said, true)).find((found) => found.length) ?? [];
  const own = INSTEAD[l] ? find(INSTEAD[l], r || toHiragana(s)) : [];
  own.push(...find(l, l === "来る" ? "くる" : r || toHiragana(l))); // 来る is the one verb whose kanji changes its reading
  if (!own.length) own.push(...find(plain, r));
  // kuromoji calls 推し a form of 推す, but it's also a noun with its own entry.
  const noun = s !== l && s.length > 1 ? find(s, r).filter((e) => toHiragana(e.r) === r) : [];
  const all = [...run, ...own, ...noun];
  return all.filter((e, n) => all.findIndex((x) => x.id === e.id) === n).slice(0, 3);
}

/** kanji -> JLPT level: 5 is N5 (easiest) … 1 is N1. */
export type KanjiLevels = Map<string, number>;

export function kanjiLevels(lists: Record<string, string>): KanjiLevels {
  const levels: KanjiLevels = new Map();
  for (const n of [5, 4, 3, 2, 1]) for (const k of lists[`N${n}`] ?? "") levels.set(k, n);
  return levels;
}

/** level: the learner reads kanji of JLPT N{level} and easier; 6 means "show all furigana". */
export interface Learner {
  level: number;
  known: Set<string>;
  unknown: Set<string>;
}

/** Furigana when the word has a kanji above the learner's level; the learner's own marks win. */
export function needsFurigana(w: Word, me: Learner, levels: KanjiLevels): boolean {
  if (!w.r || w.num || me.known.has(w.l)) return false;
  if (me.unknown.has(w.l)) return true;
  // Kanji on no JLPT list count as level 0 (hardest). 々 only repeats the kanji before it.
  return [...w.s].some((c) => c !== "々" && KANJI.test(c) && (levels.get(c) ?? 0) < me.level);
}

/** Flips what the learner sees of a word: furigana shown -> known; hidden -> unknown. */
export function toggleMark(w: Word, me: Learner, levels: KanjiLevels): void {
  const shown = needsFurigana(w, me, levels);
  me.known.delete(w.l);
  me.unknown.delete(w.l);
  (shown ? me.known : me.unknown).add(w.l);
}

/** Puts the reading over the kanji only: (行っ, いっ) -> ["", "行", "い", "っ"]. */
export function rubyParts(s: string, r: string): [pre: string, base: string, rt: string, post: string] {
  const same = (a: string | undefined, b: string | undefined) => a !== undefined && toHiragana(a) === b;
  let a = 0;
  while (a < s.length && same(s[a], r[a])) a++;
  let b = 0;
  while (b < s.length - a && b < r.length - a && same(s[s.length - 1 - b], r[r.length - 1 - b])) b++;
  return [s.slice(0, a), s.slice(a, s.length - b), r.slice(a, r.length - b), s.slice(s.length - b)];
}
