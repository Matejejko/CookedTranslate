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

/** One token of a caption line. */
export interface Word {
  s: string; // surface, as written in the line
  r: string; // reading in hiragana; "" when the surface has no kanji
  l: string; // dictionary form: marks are kept per dictionary form, so 行っ and 行きます share one
}

const KANJI = /\p{Script=Han}/u;

export const toHiragana = (s: string): string =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** kuromoji token -> Word. Its "*" means "no value". */
export function toWord(t: { surface_form: string; basic_form: string; reading?: string }): Word {
  const r = KANJI.test(t.surface_form) && t.reading && t.reading !== "*" ? toHiragana(t.reading) : "";
  return { s: t.surface_form, r, l: t.basic_form && t.basic_form !== "*" ? t.basic_form : t.surface_form };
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
  if (!w.r || me.known.has(w.l)) return false;
  if (me.unknown.has(w.l)) return true;
  // Kanji on no JLPT list count as level 0 (hardest). 々 only repeats the kanji before it.
  return [...w.s].some((c) => c !== "々" && KANJI.test(c) && (levels.get(c) ?? 0) < me.level);
}

/** Clicking a word flips what the learner sees: furigana shown -> known; hidden -> unknown. */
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
