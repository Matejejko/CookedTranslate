import { describe, expect, it } from "vitest";
import jlpt from "../data/jlpt-kanji.json";
import {
  canLookUp,
  englishFor,
  findEntries,
  furigana,
  japaneseTrack,
  inTwoRows,
  jumpTo,
  kanjiLevels,
  linesAt,
  needsHelp,
  parseJson3,
  pressable,
  reader,
  SAMPLES,
  sentences,
  shortMeaning,
  toggleMark,
  toHiragana,
  tokensOf,
  toWord,
  toWords,
  trackAt,
  units,
  videoAt,
  wholeEnglish,
  type Entry,
  type Learner,
  type Line,
  type Unit,
  type Word,
} from "../src/engine";

const word = (s: string, r: string, l = s, p = "名詞", num = false): Word => ({ s, r, l, p, num, aux: false });

describe("parseJson3", () => {
  it("joins segments, converts times, drops newline-only and segment-less events", () => {
    const json = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: "こんにちは" }, { utf8: "世界" }] },
        { tStartMs: 1500, dDurationMs: 10, segs: [{ utf8: "\n" }] }, // ASR line-break event
        { tStartMs: 2000 }, // window definition, no text
        { tStartMs: 61500, dDurationMs: 2000, segs: [{ utf8: "二行\n目" }] },
      ],
    });
    expect(parseJson3(json)).toEqual([
      { start: 0, end: 1.5, text: "こんにちは世界" },
      { start: 61.5, end: 63.5, text: "二行 目" },
    ]);
  });

  it("takes out characters that nobody sees, or they cut words in two", () => {
    const json = JSON.stringify({ events: [{ dDurationMs: 1000, segs: [{ utf8: "\u200b\u200b \u200b体育\u00ad" }, { utf8: "館\ufeff \u200b" }] }] });
    expect(parseJson3(json)).toEqual([{ start: 0, end: 1, text: "体育館" }]);
  });

  const captions = (...rows: [from: number, to: number, utf8: string][]) =>
    JSON.stringify({ events: rows.map(([from, to, utf8]) => ({ tStartMs: from * 1000, dDurationMs: (to - from) * 1000, segs: [{ utf8 }] })) });

  it("joins captions that start together: only one line shows at a time", () => {
    const json = captions([0, 2, "来るのだ！"], [0, 3, "行かない！"], [3, 4, "ぶつ"], [3, 4, "ぶつ"], [5, 9, "待て"], [5, 6, "はい"]);
    expect(parseJson3(json)).toEqual([{ start: 0, end: 3, text: "来るのだ！ 行かない！" }, { start: 3, end: 4, text: "ぶつ" }, { start: 5, end: 9, text: "待て はい" }]);
    expect(parseJson3(json, true)).toHaveLength(6); // automatic rows know the time of each letter, which a joined text wouldn't
  });

  it("makes one line of a sound that goes on, and leaves a creator's brackets alone", () => {
    const json = captions([0, 4, "[音楽]"], [4, 8, "[音楽]"], [10, 12, "[音楽]"], [12, 13, "[拍手]"]);
    expect(parseJson3(json, true)).toEqual([[0, 8, "[音楽]"], [10, 12, "[音楽]"], [12, 13, "[拍手]"]].map(([start, end, text]) => ({ start, end, text, sound: true })));
    expect(parseJson3(json)[0]).toEqual({ start: 0, end: 4, text: "[音楽]" });
  });

  // What YouTube sends for some videos: no word times, but two lines in a row, broken anywhere.
  const said = (...rows: [from: number, to: number, utf8: string][]) =>
    parseJson3(captions(...rows), true).map((l) => [l.start, l.end, l.text, ...(l.at ?? []).slice(-1)].map((x) => (typeof x === "number" ? Math.round(x * 100) / 100 : x)));
  it("gives each line of an automatic row a row of its own: the second starts when the row before goes", () => {
    expect(said([10, 16.5, "明日は山です。はい\n、ここは駅ですか"], [14, 20, "ら、明日は山です。\n今日はここです。で"], [18.5, 23, "も、ここは山です。\n駅は明日ここです。"], [22, 30, "はい。"])).toEqual([
      [10, 12.12, "明日は山です。はい", 11.6], [12.12, 14, "、ここは駅ですか", 13.52], // no row before: by its letters, each 0.2 s at most
      [14, 16.5, "ら、明日は山です。", 15.6], [16.5, 18.5, "今日はここです。で", 18.1],
      [18.5, 20, "も、ここは山です。", 19.83], [20, 22, "駅は明日ここです。", 21.6],
      [22, 30, "はい。", 25.67],
    ]);
    expect(said([0, 9, "ここは駅です。"], [2, 6, "はい\n駅です"], [5, 8, "山"]).map((l) => l.slice(0, 2))).toEqual([[0, 2], [2, 3.2], [3.2, 5], [5, 8]]); // the row before outlasts it, so that says nothing
  });
  it("knows when the last word before a pause starts: 3 s before its row goes", () => {
    expect(said([0, 7, "ここは駅です。はい。"], [9, 12, "山"])[0]).toEqual([0, 7, "ここは駅です。はい。", 4.05]); // not in the middle of 9 s
    expect(said([0, 3, "ここは駅です。明日は山です。".repeat(3)], [9, 12, "山"])[0]).toEqual([0, 5.46, expect.any(String), 5.33]); // a long text with one single time: 0.13 s a letter, and it stays until then
    expect(said([0, 3, "ここは駅です。明日は山です。"], [1.4, 4, "山"])[0]).toEqual([0, 1.4, "ここは駅です。明日は山です。", 1.3]);
    expect(said([0, 3, "ここは駅です。明日は山です。".repeat(9)], [4, 7, "山"])[0]![3]).toBeLessThan(4); // never into the next row
  });
  it("gives a sound in an automatic row its own line, and the 。 behind it to the sentence before", () => {
    expect(said([0, 5, "ここは駅です[音楽]。ま"], [3, 9, "はい。\n[音楽]"], [20, 21, "はい\n[音楽]"]).map((l) => l.slice(0, 3))).toEqual([
      [0, 3, "ここは駅です。[音楽]ま"], [3, 6.98, "はい。"], [6.98, 9, "[音楽]"], // it goes 2 s after it started
      [20, 20.26, "はい"], [20.26, 21, "[音楽]"], // not if that's before the row: what takes no time never shows
    ]);
  });
  it("leaves a creator's line breaks alone", () => {
    expect(parseJson3(captions([0, 4, "今日は\n駅です。"], [3, 8, "明日は\n山です。"]))).toEqual([{ start: 0, end: 4, text: "今日は 駅です。" }, { start: 3, end: 8, text: "明日は 山です。" }]);
  });

  it("returns no lines when there are no events", () => {
    expect(parseJson3("{}")).toEqual([]);
  });

  it("throws on an empty body, which is what a missing PO token looks like", () => {
    expect(() => parseJson3("")).toThrow();
  });
});

describe("linesAt", () => {
  const line = (start: number, end: number, text: string): Line => ({ start, end, text, ...(text.startsWith("[") && { sound: true }) });
  /** What stands there at these times, one after the other. */
  const at = (lines: Line[], ...times: number[]) => {
    let there: Line[] = [];
    return times.map((t) => (there = linesAt(lines, t, there)).map((l) => l.text).join(" "));
  };

  it("keeps a line for a second when the next one starts. The newest comes first", () => {
    expect(at([line(0, 4, "a"), line(4, 8, "b")], 3.9, 4, 4.9, 5, 8)).toEqual(["a", "b a", "b a", "b", ""]);
    expect(at([line(0, 4.2, "a"), line(4, 8, "b")], 3.9, 4.1, 5.1, 5.2)).toEqual(["a", "b a", "b a", "b"]); // automatic lines overlap a little
  });
  it("lets a line go before a pause, and doesn't bring it back", () => {
    expect(at([line(0, 4, "a"), line(4.5, 8, "b")], 3.9, 4, 4.5, 4.9)).toEqual(["a", "", "b", "b"]);
  });
  it("doesn't bring the line before back when a sentence is heard again", () => {
    expect(at([line(0, 4.3, "a"), line(4, 8, "b")], 3.9, 4.2, 6, 4, 4.2, 4.5)).toEqual(["a", "b a", "b", "b", "b", "b"]);
    expect(at([line(0, 6, "a"), line(2, 8, "b")], 7.5, 2)).toEqual(["b", "b a"]); // but someone who speaks at the same time
  });
  it("shows two captions at once until each one ends", () => {
    expect(at([line(0, 6, "a"), line(2, 8, "b")], 1, 2, 5.9, 6.9, 7)).toEqual(["a", "b a", "b a", "b a", "b"]);
    expect(at([line(0, 9, "a"), line(2, 4, "b")], 3, 4.5)).toEqual(["b a", "a"]); // b would have to change places with a
  });
  it("shows two at most", () => {
    expect(at([line(0, 9, "a"), line(1, 9, "b"), line(2, 9, "c")], 3)).toEqual(["c b"]);
    expect(at([line(0, 1, "a"), line(1, 1.5, "b"), line(1.5, 9, "c")], 0.5, 1.2, 1.7)).toEqual(["a", "b a", "c b"]);
    expect(at([line(0, 9, "a"), line(1, 3, "b"), line(3, 5, "c")], 0.5, 2, 3.5, 4.5)).toEqual(["a", "b a", "c a", "c a"]); // a is still said, b is over
  });
  it("keeps no sound: nobody reads music twice", () => {
    expect(at([line(0, 4, "[音楽]"), line(4, 8, "b"), line(8, 9, "[拍手]")], 3.9, 4.5, 8.5)).toEqual(["[音楽]", "b", "[拍手] b"]);
  });
});

describe("sentences", () => {
  // a tokenizer for the few words below: です ends a sentence, は is a particle, the rest are nouns
  const tokenize = (text: string) =>
    (text.match(/です|[は。「」\s]|[^です。は「」\s]+/g) ?? []).map((s) => ({
      surface_form: s, basic_form: s, pos: s === "です" ? "助動詞" : s === "は" ? "助詞" : "名詞", pos_detail_1: "一般", pos_detail_2: "*",
    }));
  const seen = (lines: Line[], auto: boolean) => sentences(lines, auto, tokenize).map((l) => [l.start, l.end, l.text]);
  /** An automatic caption file as YouTube sends it: rows of words with their times in ms, each shown for five seconds. */
  const file = (...rows: Record<string, number>[]) =>
    JSON.stringify({
      events: rows.map((row) => {
        const [from] = Object.values(row);
        return { tStartMs: from, dDurationMs: 5000, segs: Object.entries(row).map(([utf8, t]) => ({ utf8, ...(t !== from && { tOffsetMs: t - from! }) })) };
      }),
    });

  it("starts no line inside a katakana word that it cut into known ones", () => {
    const line = { start: 0, end: 20, text: "メニュー".repeat(10) }, unknown = (text: string) => [{ surface_form: text, basic_form: "*", pos: "名詞", pos_detail_1: "一般", pos_detail_2: "*" }];
    const cut = sentences([line], true, unknown, new Set(["メニュー"]));
    expect(cut.map((l) => [l.text, l.words.length])).toEqual([[line.text, 10]]);
  });
  it("shows each automatic sentence from its first word, wherever the rows break", () => {
    const rows = parseJson3(file({ 今日: 0, は: 300, 駅: 600, です: 1200, 明: 2500 }, { 日: 2700, "は ": 3000, 山: 3400, です: 4000 }), true);
    expect(rows.map((r) => [r.start, r.end])).toEqual([[0, 2.7], [2.7, 7.7]]); // the first row ends where the second begins
    expect(seen(rows, true)).toEqual([[0, 2.5, "今日は駅です"], [2.5, 9.2, "明日は 山です"]]);
  });
  it("ends an automatic line at a silence, and gives a sound its own, however many rows it has", () => {
    const rows = parseJson3(file({ 今日は: 0, 駅: 4000, です: 4400 }, { "[音楽]": 6000 }, { "[音楽]": 7000 }, { 山: 9000, です: 9300 }), true);
    expect(seen(rows, true)).toEqual([[0, 2.2, "今日は"], [4, 6, "駅です"], [6, 9, "[音楽]"], [9, 15.5, "山です"]]);
  });
  it("shows a long sound for 5 seconds only", () => {
    const rows = parseJson3(file({ 山です: 0 }, { "[音楽]": 5000 }, { "[音楽]": 9000 }, { "[音楽]": 14000 }, { 駅です: 30000 }), true);
    expect(seen(rows, true)).toEqual([[0, 5, "山です"], [5, 10, "[音楽]"], [30, 36.5, "駅です"]]);
  });
  it("shows no sound in the middle of a sentence, nor for less than a second", () => {
    const rows = parseJson3(file({ 今日は: 0 }, { "[拍手]": 800 }, { 駅です: 1800 }, { "[笑い]": 3000 }, { 山です: 3900 }), true);
    expect(seen(rows, true)).toEqual([[0, 3.9, "今日は駅です"], [3.9, 10.4, "山です"]]);
  });
  it("doesn't believe YouTube's made-up time: a word exactly 1 s before the next one comes 0.2 s before it", () => {
    const starts = (next: number) => seen(parseJson3(file({ 今日は: 0, 駅です: 300 }, { 明日: 5000, は: next, 山です: 6500 }), true), true).map(([start, , text]) => [start, text]);
    expect(starts(6000)).toEqual([[0, "今日は駅です"], [5.8, "明日は山です"]]);
    for (const next of [5990, 6010]) expect(starts(next)[1]).toEqual([5, "明日は山です"]);
    // a line stays for a second at least
    expect(seen(parseJson3(file({ 山です: 0 }, { 駅です: 1000, 今日は: 2300 }), true), true).map(([start]) => start)).toEqual([0, 1, 2.3]);
    // also alone in its row, and for two in a row; but not in a file without word times
    const rows = parseJson3(file({ 今日は: 0, 山: 3000 }, { 駅: 4000 }, { "[音楽]": 5000 }, { 明日: 6000, です: 6300 }), true);
    expect(rows.map((r) => [r.text, r.madeUp])).toEqual([["今日は山", [3]], ["駅", [4]], ["[音楽]", undefined], ["明日です", undefined]]);
    const row = parseJson3(file({ 今日は: 0 }, { 駅です: 1000 }, { 山です: 2000 }), true);
    expect(row.every((r) => !r.madeUp)).toBe(true);
  });
  it("keeps a particle with the line before, however long the speaker waits", () => {
    expect(seen(parseJson3(file({ 山: 0, は: 3000, 駅: 3500, です: 3800 }), true), true)).toEqual([[0, 3.5, "山は"], [3.5, 6.5, "駅です"]]);
  });
  it("splits a creator's caption by its letters: nobody knows when each word is said", () => {
    expect(seen([{ start: 10, end: 20, text: "今日は駅です。明日は山です。" }], false)).toEqual([[10, 15, "今日は駅です。"], [15, 21.5, "明日は山です。"]]);
    expect(seen([{ start: 0, end: 5, text: "駅です 「明日は山です」" }], false)).toEqual([[0, 1.364, "駅です"], [1.364, 6.5, "「明日は山です」"]]);
  });
  it("sorts the lines of two people who speak at once", () => {
    const lines = [{ start: 0, end: 8, text: "駅です。山です。" }, { start: 2, end: 6, text: "明日は駅です。" }];
    expect(seen(lines, false).map(([start, , text]) => [start, text])).toEqual([[0, "駅です。"], [2, "明日は駅です。"], [4, "山です。"]]);
  });
  it("shows no line for less than a second", () => {
    expect(seen([{ start: 0, end: 2, text: "駅です。明日は山です。" }], false)).toEqual([[0, 3.5, "駅です。明日は山です。"]]);
    expect(seen([{ start: 0, end: 2, text: "明日は山です。駅です。" }], false)).toEqual([[0, 3.5, "明日は山です。駅です。"]]);
  });
  it("leaves a line until the next one, but not for more than 1.5 s", () => {
    const lines = [[0, 2], [3, 4], [10, 11]].map(([start, end]) => ({ start: start!, end: end!, text: "駅です" }));
    expect(seen(lines, false).map(([, end]) => end)).toEqual([3, 5.5, 12.5]);
  });
  it("reads a long automatic text in pieces, without cutting a sentence there", () => {
    const text = "今日は大きい駅です".repeat(200), sizes: number[] = [], rows = [...text.matchAll(/.{1,13}/g)].map(({ 0: s }, i) => ({ start: i * 3, end: i * 3 + 3, text: s }));
    const lines = sentences(rows, true, (t) => (sizes.push(t.length), tokenize(t)));
    expect(Math.max(...sizes)).toBeLessThan(530); // kuromoji's time grows with the square of it
    expect(new Set(lines.map((l) => l.text))).toEqual(new Set(["今日は大きい駅です"]));
    expect(lines).toHaveLength(200);
  });
  it("knows when each sentence in an automatic line begins, and that a line can go on with one", () => {
    const rows = [{ start: 0, end: 1.2, text: "駅です" }, { start: 1.2, end: 13.2, text: "大きい駅は".repeat(6) + "山です" }, { start: 13.2, end: 15, text: "山" }];
    const lines = sentences(rows, true, tokenize);
    expect(lines.map((l) => [l.start, l.begins])).toEqual([[0, [0]], [1.2, [1.2]], [6.655, []], [13.2, [13.2]]]);
    expect(sentences([{ start: 0, end: 1.6, text: "駅です明日は山です" }], true, tokenize).map((l) => l.begins)).toEqual([[0, 0.533]]);
    expect(sentences(rows, false, tokenize).some((l) => l.begins)).toBe(false);
    const long = [...("大きい駅は".repeat(8) + "山です").repeat(20).matchAll(/.{1,13}/g)].map(({ 0: text }, i) => ({ start: i * 3, end: i * 3 + 3, text }));
    expect(sentences(long, true, tokenize).flatMap((l) => l.begins)).toHaveLength(20); // it's read in pieces, but no sentence begins there
  });
  it("keeps two English words apart that stood in two rows", () => {
    expect(seen([{ start: 0, end: 2, text: "今日はnew" }, { start: 2, end: 4, text: "york駅です" }], true)).toEqual([[0, 5.5, "今日はnew york駅です"]]);
  });
});

describe("englishFor", () => {
  const line = (start: number, end: number, text = "") => ({ start, end, text });
  it("shares out the sentences of a caption that was split", () => {
    const lines = [line(0, 4), line(4, 10)];
    expect(lines.map((l) => englishFor(l, lines, [line(0, 10, "It's a station. Tomorrow it's a mountain.")]))).toEqual(["It's a station.", "Tomorrow it's a mountain."]);
    expect(lines.map((l) => englishFor(l, lines, [line(0, 10, "A station, tomorrow a mountain.")]))).toEqual(["A station, tomorrow a mountain.", "A station, tomorrow a mountain."]);
  });
  it("gives each row of an automatic translation to the line it's said in", () => {
    const lines = [line(0, 4), line(4, 9), line(9, 10), line(20, 25)], english = [line(0, 3, "a"), line(3, 6, "b"), line(6, 8, "c"), line(8.4, 9.8, "d")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["a", "b c", "d", ""]);
    expect(englishFor(line(2.8, 3.4), lines, english)).toBe("b"); // too short for any: the one it shares most time with
  });
  it("starts the English of a line in the middle of a row where its sentence does", () => {
    const lines = [line(0.4, 2.4), line(2.4, 6.2), line(6.2, 14)], english = [line(0.4, 3.2, "Hello. Today we're"), line(3.2, 6.4, "in front of it"), line(6.4, 9, "Pretty")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["Hello.", "Today we're in front of it", "Pretty"]);
  });
  it("puts a long sentence under each of its lines, also behind a short one", () => {
    const lines = [line(0, 4), line(4, 8), line(8, 9)], english = [line(0, 0.5, "Yes."), line(0.5, 8, "It's a station."), line(8, 8.6, "Right?")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["Yes. It's a station.", "It's a station.", "Right?"]);
    expect(englishFor(line(7.5, 9), lines, english)).toBe("Right?"); // the end of the sentence before fills less than half of it
    expect(lines.map((l) => englishFor(l, lines.slice(0, 2), [line(0, 8, "Mr. Tanaka's here.")]))).toEqual(["Mr. Tanaka's here.", "Mr. Tanaka's here.", ""]);
  });
  it("shows only a line's own part of a sentence that needs more than two rows", () => {
    const lines = [line(0, 1), line(1, 2.2)], english = wholeEnglish([{ ...line(0, 2.2, "I'd like to go, but I can't."), at: Array.from({ length: 22 }, (_, i) => i / 10) }]);
    expect(lines.map((l) => englishFor(l, lines, english, (t) => t.length < 20))).toEqual(["I'd like to go,", "but I can't."]);
    expect(lines.map((l) => englishFor(l, lines, english, () => true))).toEqual(["I'd like to go, but I can't.", "I'd like to go, but I can't."]);
    const pause = [...Array.from({ length: 12 }, (_, i) => i / 10), ...Array.from({ length: 10 }, (_, i) => 8 + i / 10)]; // before "but"
    expect(englishFor(line(2, 5), [line(2, 5)], wholeEnglish([{ ...line(0, 9, "I'd like to go, but I can't."), at: pause }]), (t) => t.length < 20)).toBe("I'd like to go,"); // the nearer one
  });
  it("leaves out what a line shares least time with, if all of it needs more than two rows", () => {
    const english = [line(0, 0.5, "Yes."), line(1, 6, "It's a station."), line(7, 9, "Really?")];
    expect([30, 25, 20, 5].map((most) => englishFor(line(0, 10), [line(0, 10)], english, (t) => t.length < most))).toEqual([
      "Yes. It's a station. Really?", "It's a station. Really?", "It's a station.", "It's a station.",
    ]);
  });
  // Automatic captions: every sentence is translated by itself, but the English one often starts and ends too early.
  const auto = (start: number, end: number, ...begins: number[]) => ({ start, end, text: "", begins });
  it("pairs automatic sentences in order: the last line of one doesn't show the next one's English", () => {
    const lines = [auto(0, 3, 0), auto(3, 5), auto(5, 8, 5), auto(8, 11, 8)], english = [line(0, 2.8, "One."), line(3, 5.2, "Two."), line(5.4, 11, "Three.")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["One.", "One.", "Two.", "Three."]);
    expect(lines.map((l) => englishFor({ ...l, begins: undefined }, lines, english))).toEqual(["One.", "Two.", "Three.", "Three."]); // by time alone
    expect(lines.map((l) => englishFor(l, lines, [line(0, 2, "One."), line(3, 5, "Two."), line(5.5, 8, "Three.")]))).toEqual(["One.", "One.", "Two.", "Three."]); // over 2 s too early
    expect(englishFor(lines[2]!, lines.slice(0, 3), [line(0, 2.8, "One."), line(4.7, 4.85, "Two."), { ...line(4.9, 8, "[Music]"), sound: true }])).toBe("Two."); // nobody says that
  });
  it("shows the English of every sentence in a line, and each only once", () => {
    const lines = [auto(0, 3, 0, 0.6), auto(3, 6, 3, 5), auto(6, 9, 6)], english = [line(0, 0.2, "Yes."), line(0.4, 2, "One."), line(3, 5.8, "Two."), line(6, 8, "Three.")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["Yes. One.", "Two.", "Three."]);
  });
  it("gives a sentence that became two in English the one that's said meanwhile", () => {
    const lines = [auto(0, 4, 0), auto(4, 8), auto(8, 9, 8)], english = [line(0, 3.8, "One."), line(4.4, 7, "And a half."), line(7.5, 9, "Two.")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["One.", "And a half.", "Two."]);
  });
  it("gives a sentence without its own English the one before, and falls back on the time", () => {
    const lines = [auto(0, 3, 0), auto(3, 6, 3), auto(6, 9, 6)], english = [line(0, 2, "One, and one more."), line(6.5, 9, "Two.")];
    expect(lines.map((l) => englishFor(l, lines, english))).toEqual(["One, and one more.", "One, and one more.", "Two."]);
    expect(englishFor(lines[1]!, [...lines.slice(0, 2), auto(20, 22, 20)], [line(0, 2.8, "One."), line(17, 19, "Two."), line(20, 21, "Three.")])).toBe("One."); // 14 s apart is no pair
    expect(englishFor(auto(4, 6), [auto(4, 6)], [line(3, 5, "Somebody talks for hours.")])).toBe("Somebody talks for hours."); // no sentence starts nearby
    expect(englishFor(lines[0]!, lines, [])).toBe("");
  });
  it("takes no time in a broken file, where thousands of sentences start at once", () => {
    const lines = Array.from({ length: 5000 }, () => auto(0, 1, 0)), began = performance.now();
    expect(englishFor(lines[0]!, lines, Array.from({ length: 5000 }, () => line(0, 1, "One.")))).toContain("One.");
    expect(performance.now() - began).toBeLessThan(500);
  });
  it("puts [Music] under [音楽], and no sentence there", () => {
    const music = { ...line(4, 9), sound: true as const }, lines = [line(0, 4), music, line(9, 12)];
    expect(lines.map((l) => englishFor(l, lines, [line(0, 5, "Hello."), { ...line(5, 8.5, "[Music]"), sound: true }, line(8.5, 12, "Bye.")]))).toEqual(["Hello.", "[Music]", "Bye."]);
    expect(lines.map((l) => englishFor(l, lines, [line(0, 12, "Hello. Bye.")]))).toEqual(["Hello.", "", "Bye."]);
    expect(englishFor(lines[0]!, lines, [{ ...line(3, 8, "[Music]"), sound: true }])).toBe("");
  });
});

describe("wholeEnglish", () => {
  /** A row as parseJson3 gives it, where each letter takes 0.1 s. */
  const row = (start: number, text: string): Line => ({ start, end: start + 3, text, at: Array.from({ length: text.replace(/\s/g, "").length }, (_, i) => start + i / 10) });
  const texts = (...rows: Line[]) => wholeEnglish(rows).map((e) => e.text);
  const times = (...rows: Line[]) => wholeEnglish(rows).map((e) => [e.start, e.end].map((t) => Math.round(t * 10) / 10));

  it("makes whole sentences of pieces that break anywhere", () => {
    expect(texts(row(0, "Good morning.  Today I'm walking"), row(4, "to the new station"), row(8, ".  Well"), row(10, ", it's not far!"))).toEqual([
      "Good morning.", "Today I'm walking to the new station.", "Well, it's not far!",
    ]);
  });
  it("gives each the time from its first to its last word, not to a full stop that comes later", () => {
    expect(times(row(0, "Good morning. I'm walking"), row(4, "to the station"), row(30, "."), row(32, "Fine."))).toEqual([[0, 1], [1.2, 5.1], [32, 32.3]]);
    expect(times(row(3, "...so I'm back."), row(9, "[music] Fine."))).toEqual([[3, 4.1], [9.7, 10]]);
  });
  it("leaves out the sounds inside a sentence, and keeps those with a row of their own", () => {
    expect(texts(row(0, "We can go"), row(2, "[music].  Right, let's"), row(4, "[Applause and cheering] go."))).toEqual(["We can go.", "Right, let's go."]);
    expect(texts({ ...row(0, "[Music]"), sound: true }, row(5, "Hello."))).toEqual(["[Music]", "Hello."]);
    expect(texts(row(0, "You"), row(2, "[ __ ]!"))).toEqual(["You [ __ ]!"]); // YouTube blanks rude words, and the Japanese shows that too
  });
  it("knows a full stop that ends no sentence", () => {
    expect(texts(row(0, "Mr. Tanaka runs 3.5 km. \"Stop!\" he says..."), row(5, "Really? yes."))).toEqual(["Mr. Tanaka runs 3.5 km.", "\"Stop!\"", "he says...", "Really?", "yes."]);
    expect(texts(row(0, "The card is..."), row(3, "yeah. Not good… you know. I see... I do."))).toEqual(["The card is... yeah.", "Not good… you know.", "I see...", "I do."]); // カードがうん。
  });
  it("also cuts English without any full stop, and loses nothing", () => {
    const words = Array.from({ length: 400 }, (_, i) => `w${i}`).join(" "), out = texts(row(0, words));
    expect(out.join(" ")).toBe(words);
    expect(Math.max(...out.map((t) => t.length))).toBeLessThanOrEqual(500);
    expect(Math.min(...out.map((t) => t.length))).toBeGreaterThan(240);
  });
  it("has nothing to do without English", () => expect(texts()).toEqual([]));
});

describe("inTwoRows", () => {
  const long = (text: string) => ({ start: 0, end: 100, text, at: Array.from(text.replace(/\s/g, ""), (_, i) => i / 10) });
  const parts = (text: string) => inTwoRows(long(text), (t) => t.length <= 130).map((e) => e.text);

  it("lets a sentence go on in the next part, near its middle and where a new clause starts", () => {
    for (const expected of [
      ["There are still many places I want to see with this car and my dog, and I also want to get used to the narrow roads,", "so today, on this fine and sunny day, I thought I'd take you along to the sea."],
      ["When the weather is as fine as today,", "you should really leave your house early in the morning and take the first train to the sea with a big lunch."], // a comma, though far from the middle
      ["I wanted to buy a small white house near the sea,", "but the one that I liked best was sold on the very same day, to a man who has never even set foot in the garden."], // but, though another comma is nearer
      ["Yes, but the house that I liked best was sold on the very same day to a man who", "has never even once set foot in the wild garden behind it and who lives abroad."], // never right behind the first word
    ]) expect(parts(expected.join(" "))).toEqual(expected);
  });
  it("gives each part its own time", () => {
    expect(inTwoRows(long("One, two."), (t) => t.length < 5)).toEqual([
      { start: 0, end: 0.3, text: "One,", at: [0, 0.1, 0.2, 0.3] }, { start: 0.4, end: 0.7, text: "two.", at: [0.4, 0.5, 0.6, 0.7] },
    ]);
  });
  it("leaves alone what fits, a single endless word, and a creator's caption, which has no word times", () => {
    expect(parts("It fits.")).toEqual(["It fits."]);
    expect(parts("w".repeat(200))).toEqual(["w".repeat(200)]);
    expect(inTwoRows({ start: 0, end: 9, text: "One, two." }, () => false)).toHaveLength(1);
  });
});

describe("jumpTo", () => {
  const lines = [0, 5, 5, 9].map((start) => ({ start, end: start + 3, text: "" }));
  it("finds the start of this sentence, the one before and the next", () => {
    expect([0, -1, 1].map((by) => jumpTo(lines, 6, by))).toEqual([5, 0, 9]);
    expect(jumpTo(lines, 4, 0)).toBe(0); // in a pause: the last one said
    expect(jumpTo(lines, 1, -1)).toBe(0);
    expect(jumpTo(lines, 10, 1)).toBeUndefined();
  });
  it("skips sounds: in music, S says the last sentence again", () => {
    const music = { start: 13, end: 20, text: "[音楽]", sound: true as const }, all = [...lines, music, { start: 20, end: 22, text: "" }];
    expect([0, -1, 1].map((by) => jumpTo(all, 15, by))).toEqual([9, 5, 20]);
    expect(jumpTo([music], 15, 0)).toBeUndefined();
  });
});

describe("videoAt", () => {
  const at = (path: string, playing?: string | null) => videoAt(new URL(path, "https://www.youtube.com"), playing);
  it("knows the addresses of a video, also of a live stream's recording", () => {
    expect(["/watch?v=abc&t=9", "/live/abc?si=x", "/", "/@someone/live", "/shorts/abc"].map((x) => at(x))).toEqual(["abc", "abc", undefined, undefined, undefined]);
  });
  it("asks the player where the address doesn't say it", () => {
    expect(["/clip/Ugkx1", "/@someone/live", "/channel/UC1/live/", "/watch?v=abc"].map((x) => at(x, "played"))).toEqual(["played", "played", "played", "abc"]);
    expect(["/", "/live", "/@someone", "/shorts/abc", "/results?search_query=x"].map((x) => at(x, "played"))).toEqual([undefined, undefined, undefined, undefined, undefined]); // the miniplayer plays on there
    expect(at("/clip/Ugkx1", null)).toBeUndefined();
  });
});

describe("trackAt", () => {
  it("tells the tracks of a video apart, whatever else is in the address", () => {
    const made = trackAt("/api/timedtext?v=abc&lang=ja"), auto = trackAt("https://www.youtube.com/api/timedtext?v=abc&kind=asr&lang=ja&pot=x&fmt=json3");
    expect(new Set([made, auto, trackAt("/api/timedtext?v=abc&lang=ja&name=kana"), trackAt("/api/timedtext?v=xyz&lang=ja"), trackAt("/api/timedtext?v=abc&lang=ja-JP")]).size).toBe(5);
    expect(trackAt("/api/timedtext?lang=ja&kind=&name=&v=abc&tlang=en")).toBe(made); // its English belongs to it
    expect(made.startsWith("abc ")).toBe(true);
    expect(trackAt("")).not.toContain("abc"); // captions are off
  });
});

describe("japaneseTrack", () => {
  const made = { languageCode: "ja", vssId: ".ja" };
  const auto = { languageCode: "ja", kind: "asr", vssId: "a.ja" };
  const english = { languageCode: "en", kind: "asr", vssId: "a.en" };
  const video = (captionTracks: object[], rest = {}, title = "") => ({
    videoDetails: { title },
    captions: { playerCaptionsTracklistRenderer: { captionTracks, ...rest } },
  });

  it("prefers creator-made subtitles over auto-generated ones", () => {
    expect(japaneseTrack(video([auto, made]))).toBe(made);
    expect(japaneseTrack(video([auto]))).toBe(auto);
  });
  it("leaves videos in another language alone, even with Japanese subtitles", () => {
    expect(japaneseTrack(video([made, english]))).toBeUndefined();
  });
  it("goes by the original audio when a video is auto-dubbed (it has an auto-generated track per dub)", () => {
    const audio = (i: number) => ({ audioTracks: [{ audioTrackId: "en.4" }, { audioTrackId: "ja.4" }], defaultAudioTrackIndex: i });
    expect(japaneseTrack(video([auto, english], audio(0)))).toBeUndefined();
    expect(japaneseTrack(video([english, auto], audio(1)))).toBe(auto);
  });
  it("without auto-generated subtitles, goes by kana in the title", () => {
    expect(japaneseTrack(video([made], {}, "朝のルーティン"))).toBe(made);
    expect(japaneseTrack(video([made], {}, "Morning routine"))).toBeUndefined();
  });
  it("copes with a video that has no captions", () => {
    expect(japaneseTrack(video([], {}, "ライブ"))).toBeUndefined();
    expect(japaneseTrack({})).toBeUndefined();
    expect(japaneseTrack(undefined)).toBeUndefined();
  });
});

describe("tokensOf", () => {
  // a tokenizer that knows a few words, the longest first, and takes every other letter for a word of its own
  const words = ["判明", "思っ", "今日", "本", "一方", "でも", "お前"];
  const tokenize = (text: string) => {
    const tokens = [];
    while (text) {
      const s = words.find((w) => text.startsWith(w)) ?? text[0]!;
      tokens.push({ surface_form: s, basic_form: s, pos: "名詞", pos_detail_1: "一般", pos_detail_2: "*" });
      text = text.slice(s.length);
    }
    return tokens;
  };
  const cut = (line: string) => tokensOf(line, tokenize).map((t) => t.surface_form).join("|");

  it("closes a line break inside a word", () => {
    expect(cut("判 明")).toBe("判明");
    expect(cut("思 って")).toBe("思っ|て");
    expect(cut("本が判 明、思 っ")).toBe("本|が|判明|、|思っ");
  });
  it("leaves the others: between two words, inside a word in kana, next to other letters", () => {
    expect(cut("今日 本を")).toBe("今日| |本|を");
    expect(cut("で も")).toBe("で| |も");
    expect(cut("判A 明")).toBe("判|A| |明");
    expect(cut("判明")).toBe("判明");
    expect(cut("今日 お前と")).toBe("今日| |お前|と");
    expect(cut("今日 ")).toBe("今日| ");
  });
});

describe("reader", () => {
  const known = new Set(["ダンス", "プリン", "ストン", "カメラ", "メニュー", "パノラミック", "ビュー", "ハード", "ディス", "クランプ", "ハードディスク", "ランプ"]);
  /** The text goes to the tokenizer as `asked`. It gives these tokens: "surface dictionary-form", or no form if it doesn't know the word. */
  const read = (text: string, ...tokens: string[]) => {
    let asked = "";
    const got = reader((x) => {
      asked = x;
      return tokens.map((t) => ({ surface_form: t.split(" ")[0]!, basic_form: t.split(" ")[1] ?? "*", pos: "名詞", pos_detail_1: "一般", pos_detail_2: "*" }));
    }, known)(text);
    return [asked, ...got.map((t) => `${t.surface_form}${t.basic_form === "*" ? "" : ` ${t.basic_form}`}${t.part ? " +" : ""}`)];
  };
  it("reads 1つ as １つ, and gives the line its own digit back", () => {
    expect(read("1つと2つ目", "１つ １つ", "と と", "２つ目 ２つ目")).toEqual(["１つと２つ目", "1つ １つ", "と と", "2つ目 ２つ目"]);
  });
  it("leaves other numbers alone", () => {
    for (const text of ["21つ", "0.1つ", "２1つ", "1人", "つ1"]) expect(read(text)).toEqual([text]);
  });
  it("cuts unknown katakana into the fewest known words", () => {
    expect(read("パノラミックビュー", "パノラミックビュー")).toEqual(["パノラミックビュー", "パノラミック", "ビュー +"]);
    expect(read("カメラメニューダンス", "カメラメニューダンス").slice(1)).toEqual(["カメラ", "メニュー +", "ダンス +"]);
    expect(read("ハードディスクランプ", "ハードディスクランプ").slice(1)).toEqual(["ハードディスク", "ランプ +"]); // not ハード, ディス, クランプ
  });
  it("leaves katakana whole if the tokenizer or the dictionary knows it, if a part is unknown, or if chance could be at work", () => {
    expect(read("ダンスメニュー", "ダンスメニュー ダンスメニュー").slice(1)).toEqual(["ダンスメニュー ダンスメニュー"]);
    for (const text of ["パノラミック", "ダンスホホホ", "プリンストン", "メニューフフフ"]) expect(read(text, text).slice(1)).toEqual([text]);
    known.add("フフフ");
    expect(read("メニューフフフ", "メニューフフフ").slice(1)).toEqual(["メニューフフフ"]); // laughter
  });
  it("takes off a ー or ・ that isn't part of the word", () => {
    expect(read("ーカメラ・", "ーカメラ・").slice(1)).toEqual(["ー", "カメラ +", "・ +"]);
    expect(read("ーーー", "ーーー").slice(1)).toEqual(["ーーー"]);
    expect(read("カメラ・ダンス", "カメラ・ダンス").slice(1)).toEqual(["カメラ・ダンス"]); // often a name
  });
  it("reads ・ for emoji, also next to a 1つ", () => {
    expect(read("🎉1つ", "・ ・", "１つ １つ")).toEqual(["・１つ", "🎉 🎉", "1つ １つ"]);
  });
  it("puts a hiragana word together that the tokenizer can't place, but only where it starts and ends with a token", () => {
    for (const word of ["ぐだぐだ", "ぐだぐだに", "らぐだ"]) known.add(word);
    const form = (s: string) => `${s} ${s}`;
    expect(read("ぐだぐだだ", "ぐ", form("だ"), "ぐ", form("だ"), form("だ")).slice(1)).toEqual(["ぐだぐだ", "だ だ"]);
    expect(read("ぐだぐだに", "ぐ", form("だ"), "ぐ", form("だ"), form("に")).slice(1)).toEqual(["ぐだぐだに"]); // the longest
    expect(read("ぐだぐだい", "ぐ", form("だ"), "ぐ", form("だい")).slice(1)).toEqual(["ぐ", "だ だ", "ぐ", "だい だい"]);
    expect(read("らぐだ", form("ら"), "ぐ", form("だ")).slice(1)).toEqual(["ら ら", "ぐ", "だ だ"]); // ら is known: it's what it is
  });
  it("takes no time for a text that is all katakana", () => {
    const long = "メニュー".repeat(5000), t = Date.now();
    expect(read(long, long).length).toBe(5001);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe("toWord", () => {
  const token = (surface_form: string, basic_form: string, reading?: string, pos = "名詞", pos_detail_1 = "一般", pos_detail_2 = "*") =>
    toWord({ surface_form, basic_form, reading, pos, pos_detail_1, pos_detail_2 });

  it("keeps a hiragana reading only for words with kanji", () => {
    expect(token("行っ", "行く", "イッ", "動詞")).toEqual(word("行っ", "いっ", "行く", "動詞"));
    expect(token("を", "を", "ヲ", "助詞")).toEqual(word("を", "", "を", "助詞"));
  });
  it("treats kuromoji's * and a missing reading as no value", () => {
    expect(token("鬱陶", "*", "*")).toEqual(word("鬱陶", ""));
    expect(token("鬱陶", "*")).toEqual(word("鬱陶", ""));
  });
  it("reads 1つ, although it has no kanji", () => {
    expect(token("1つ", "１つ", "ヒトツ").r).toBe("ひとつ");
    expect(token("あつ", "あつ", "アツ").r).toBe("");
  });
  it("flags numbers and counters", () => {
    expect(token("一", "一", "イチ", "名詞", "数").num).toBe(true);
    expect(token("人", "人", "ニン", "名詞", "接尾", "助数詞").num).toBe(true);
    expect(token("人", "人", "ヒト").num).toBe(false);
  });
  it("flags names, endings and helper verbs", () => {
    expect(token("いる", "いる", "イル", "動詞", "非自立").aux).toBe(true); // 食べている
    expect(token("さくら", "さくら", "サクラ", "名詞", "固有名詞", "人名").aux).toBe(true);
    expect(token("いる", "いる", "イル", "動詞", "自立").aux).toBe(false); // ここにいる
  });
  it("converts katakana to hiragana and leaves ー alone", () => {
    expect(toHiragana("ビール")).toBe("びーる");
  });
});

describe("toWords", () => {
  // "surface reading detail detail" for each token of a line, as kuromoji gives them
  const line = (...tokens: string[]) =>
    toWords(tokens.map((x) => {
      const [surface_form = "", reading, pos_detail_1 = "一般", pos_detail_2 = "*"] = x.split(" ");
      return { surface_form, basic_form: surface_form, reading, pos: "名詞", pos_detail_1, pos_detail_2 };
    }));
  const readings = (...tokens: string[]) => line(...tokens).map((w) => w.r).filter(Boolean);

  it("reads everyday words as people say them, but leaves endings alone", () => {
    expect(readings("日本 ニッポン", "の ノ", "他 タ", "の ノ", "間 マ")).toEqual(["にほん", "ほか", "あいだ"]);
    expect(readings("三 サン 数", "年 ネン 接尾 助数詞", "間 カン 接尾")).toEqual(["さん", "ねん", "かん"]);
  });
  it("sees a word where the tokenizer sees an ending", () => {
    expect(readings("昨日 キノウ 副詞可能", "車 シャ 接尾", "で デ")).toEqual(["きのう", "くるま"]);
    expect(readings("使う ツカウ", "物 ブツ 接尾")).toEqual(["つかう", "もの"]);
    expect(readings("使う ツカウ", "時間 ジカン 接尾")).toEqual(["つかう", "じかん"]);
    expect(readings("山田 ヤマダ 固有名詞 人名", "家 カ 接尾")).toEqual(["やまだ", "け"]);
    expect(readings("外国 ガイコク", "車 シャ 接尾")).toEqual(["がいこく", "しゃ"]); // here it is one
  });
  it("knows the stem of an adjective before すぎ and そう", () => {
    expect(line("これ コレ 代名詞", "高 ダカ 接尾", "そう ソウ 接尾")[1]).toMatchObject({ s: "高", r: "たか", l: "高い", aux: false });
    expect(line("残 ザン", "高 ダカ 接尾", "が ガ")[1]).toMatchObject({ r: "だか", l: "高" });
  });
  it("sees no eye in 3人目, 2つ目 and 3着目", () => {
    const counts = (...tokens: string[]) => line(...tokens).at(-1)!.num;
    expect(counts("3 * 数", "人 ニン 接尾 助数詞", "目 メ 接尾")).toBe(true);
    expect(counts("2 * 数", "つ ツ", "目 メ")).toBe(true);
    expect(counts("3 * 数", "着目 チャクモク")).toBe(true);
    expect(counts("右 ミギ", "目 メ")).toBe(false);
    expect(line("第 ダイ", "3 * 数")[0]!.num).toBe(true); // 第3回: nothing to explain either
  });
  it("lets the words around it decide", () => {
    expect(readings("何 ナニ", "です デス")).toEqual(["なん"]);
    expect(readings("何 ナニ", "を ヲ")).toEqual(["なに"]);
    expect(readings("こんな コンナ", "風 カゼ", "に ニ")).toEqual(["ふう"]);
    expect(readings("風 カゼ", "が ガ")).toEqual(["かぜ"]);
    expect(readings("お オ", "米 ベイ")).toEqual(["こめ"]);
    expect(readings("米 ベイ", "が ガ")).toEqual(["こめ"]);
    expect(readings("日 ニチ", "米 ベイ", "の ノ")).toEqual(["にち", "べい"]);
    expect(readings("た タ", "後 ノチ")).toEqual(["あと"]);
    expect(readings("年 ネン", "後 ゴ")).toEqual(["ねん", "ご"]);
    expect(readings("お腹 オナカ", "が ガ", "空く アク")).toEqual(["おなか", "すく"]);
    expect(readings("席 セキ", "が ガ", "空く アク")).toEqual(["せき", "あく"]);
    expect(readings("カレー カレー", "は ハ", "辛い ツライ")).toEqual(["からい"]);
    expect(readings("別れ ワカレ", "は ハ", "辛い ツライ")).toEqual(["わかれ", "つらい"]);
  });
  it("tells words apart that look the same: 行った is いった or おこなった", () => {
    // before, "surface reading dictionary-form" as the tokenizer has it, after
    const at = (before: string, token: string, after: string) => {
      const [surface_form = "", reading, basic_form = ""] = token.split(" ");
      const rest = (s: string) => ({ surface_form: s, basic_form: s, pos: "助詞", pos_detail_1: "*", pos_detail_2: "*" });
      const { l, r } = toWords([rest(before), { surface_form, reading, basic_form, pos: "動詞", pos_detail_1: "自立", pos_detail_2: "*" }, rest(after)])[1]!;
      return `${l} ${r}`;
    };
    expect(at("森へ", "行っ オコナッ 行う", "た")).toBe("行く いっ");
    expect(at("薬を取りに", "行っ オコナッ 行う", "た")).toBe("行く いっ");
    expect(at("調査を", "行っ イッ 行く", "た")).toBe("行う おこなっ");
    expect(at("調査を実際に", "行っ イッ 行く", "た")).toBe("行う おこなっ");
    expect(at("雨が", "降り オリ 降りる", "ました")).toBe("降る ふり");
    expect(at("電車を", "降り オリ 降りる", "ました")).toBe("降りる おり");
    expect(at("", "止め トメ 止める", "て！")).toBe("止める やめ");
    expect(at("会うのを", "止め トメ 止める", "て")).toBe("止める やめ");
    expect(at("車を", "止め トメ 止める", "て！")).toBe("止める とめ");
  });
  it("reads the names that the tokenizer cuts up, and takes nothing in them for a word", () => {
    const shown = (...tokens: string[]) => line(...tokens).map((w) => `${w.s} ${w.r} ${w.p}`);
    expect(shown("文 ブン", "在 ザイ", "寅 トラ")).toEqual(["文 むん 人名", "在 じぇ 人名", "寅 いん 人名"]);
    expect(shown("文 ブン", "を ヲ")[0]).toBe("文 ぶん 名詞");
    expect(shown("羽生 ハブ", "善治 ヨシハル")[0]).toBe("羽生 はぶ 人名");
    expect(shown("羽生 ハブ", "選手 センシュ")[0]).toBe("羽生 はにゅう 人名");
    const ken = "健 ケン 固有名詞 人名";
    expect(shown("中島 ナカジマ 固有名詞 人名", ken, "人 ジン 接尾").at(-1)).toBe("人  人名");
    expect(shown("中国 チュウゴク 固有名詞 地域", "人 ジン 接尾").at(-1)).toBe("人 じん 名詞");
    expect(shown("ひろし ヒロシ 固有名詞 人名", "夢 ユメ").at(-1)).toBe("夢 ゆめ 名詞"); // no name ends like this after kana
  });
  it("takes 森 for a name only next to さん or another name", () => {
    const names = (...tokens: string[]) => line(...tokens).filter((w) => w.p === "人名").map((w) => w.s);
    const mori = "森 モリ 固有名詞 人名";
    expect(names(mori, "さん サン 接尾 人名")).toEqual(["森"]);
    expect(names(mori, "健一 ケンイチ 固有名詞 人名")).toEqual(["森", "健一"]);
    expect(names(mori, "の ノ")).toEqual([]);
    expect(readings("蓮 レン 固有名詞 人名", "くん クン 接尾 人名")).toEqual(["れん"]); // not はす, a lotus
    expect(readings("王 オウ 固有名詞 人名", "達 イタル 固有名詞 人名")).toEqual(["おう", "たち"]);
  });
});

describe("the kind of a name", () => {
  const kind = (...tokens: string[]) =>
    toWords(tokens.map((x) => {
      const [surface_form = "", pos_detail_1 = "", pos_detail_2 = "*", pos_detail_3 = "*", basic_form = surface_form] = x.split(" ");
      return { surface_form, basic_form, reading: "*", pos: "名詞", pos_detail_1, pos_detail_2, pos_detail_3 };
    }))[0]!.name;
  it("comes from the tokenizer", () => {
    expect(kind("田中 固有名詞 人名 姓")).toBe("a family name");
    expect(kind("裕子 固有名詞 人名 名")).toBe("a first name");
    expect(kind("清浦 固有名詞 人名 一般")).toBe("a person's name");
    expect(kind("新宿 固有名詞 地域 一般")).toBe("a place name");
  });
  it("is corrected by the ending behind it", () => {
    expect(kind("竈門 固有名詞 地域 一般", "さん 接尾 人名")).toBe("a person's name");
    expect(kind("村山 固有名詞 人名 姓", "市 接尾 地域")).toBe("a place name");
    expect(kind("田中 固有名詞 人名 姓", "さん 接尾 人名")).toBe("a family name");
    expect(kind("田中 固有名詞 人名 姓", "中 接尾 副詞可能")).toBe("a family name");
  });
  it("stays unsaid where it would be a guess", () => {
    expect(kind("絶対 一般")).toBeUndefined(); // no name
    expect(kind("浜頓別 固有名詞 組織")).toBeUndefined();
    expect(kind("進 固有名詞 人名 名")).toBeUndefined(); // half of 進次郎
    expect(kind("ブーバー 固有名詞 地域 一般 *")).toBeUndefined(); // unknown to the tokenizer
  });
});

describe("pressable", () => {
  const entry = { id: "1", w: "", r: "", n: 1, senses: [["x"]] } as unknown as Entry;
  const can = (s: string, entries: Entry[] = [], name?: string) => pressable({ ...word(s, ""), entries, ...(name && { name }) });
  it("needs something to say", () => {
    expect(can("ちょっと", [entry])).toBe(true);
    expect(can("でどこ")).toBe(false);
    expect(can("ひろし", [], "a first name")).toBe(true);
    expect(can("ジョン")).toBe(true); // maybe a name
    expect(can("颯太")).toBe(true);
    expect(can("は", [entry])).toBe(false); // grammar
    expect([pressable({ ...word("だけ", "", "だけ", "助詞"), entries: [entry] }), pressable({ ...word("なけれ", "", "なけれ", "助動詞"), entries: [] })]).toEqual([true, false]);
  });
  it("is never a whole sentence", () => {
    expect(can("びてますねまこれはしょうがないですねここがねちょっと")).toBe(false);
    expect(can("ザリーディングエフィシェントディープラーニング")).toBe(false);
    expect(can("ステップワゴンスパーダハイブリッド")).toBe(true);
  });
});

describe("canLookUp", () => {
  it("takes content words and anything with kanji, but not grammar in kana, symbols or Latin text", () => {
    const yes = [word("行っ", "いっ", "行く", "動詞"), word("ちょっと", "", "ちょっと", "副詞"), word("し", "", "する", "動詞")];
    yes.push(word("に対して", "にたいして", "に対して", "助詞"), word("お", "", "お", "接頭詞")); // お+土産
    yes.push(word("だけ", "", "だけ", "助詞"), word("でしょ", "", "です", "助動詞")); // grammar that says something
    const no = [word("は", "", "は", "助詞"), word("ます", "", "ます", "助動詞"), word("。", "", "。", "記号"), word("ん", ""), word("YouTube", "")];
    no.push(word("おおお", "", "おおう", "動詞")); // a shout, not 覆う
    expect(yes.filter((w) => !canLookUp(w))).toEqual([]);
    expect(no.filter(canLookUp)).toEqual([]);
  });
});

describe("findEntries", () => {
  // Real rows of the dictionary, with fewer senses.
  const rows = [
    "きたる\t来る|来たる\tg#y3ty\t¦next¦forthcoming\t¦to come¦to arrive",
    "くる\t来る\tkC~ni16#x688\t¦to come (spatially or temporally)¦to approach\tuk¦to come back",
    "きた\t来た\t#1pjy6\t¦all right¦let's do this!",
    "いく\t行く|往く\tgC~i#xu8y\t¦to go¦to move (towards)",
    "ゆく\t行く|往く\tgC~i#xu8y\t¦to go¦to move (towards)",
    "いく\t幾\tC~i#q5bi\t¦some¦several\t¦many\t¦how many\t¦very",
    "うすめる\t薄める\tiC~mi34#vmi4#2\t¦to dilute¦to water down¦to thin",
    "うすめ\t薄め|薄目\tn#108cy\t¦thinnish¦somewhat thin¦weakish",
    "まち\t待ち\tC~n14#z60y\t¦waiting¦waiting time",
    "ひとり\t一人|１人|独り\tC~nis02#xs5y\t¦one person\t¦being alone",
    "いち\t一|１|壱|弌\tC~mi33#ovo6\t¦one¦1",
    "した\t舌\tC~ni11#tq82\t¦tongue",
    "してい\t指定\tsC~ni03#s2qe\t¦designation¦specification",
    "する\t為る\tsCU~i#osvm\tuk¦to do¦to carry out",
    "やば\t矢場\t#11plw\t¦archery range",
    "いまだに\t未だに\t#wqck\t¦still¦even now",
    "ヤバい\t\taC~s#lpig\tcol¦dangerous¦risky",
    "だれ\t誰\tC~ni13#ud8e\t¦who",
    "だれ\t垂れ|垂\tCU~ms38#tdrg\tuk¦sauce (esp. soy or mirin-based dipping sauce)",
    "どう\t如何\tCU~i#lmha\tuk¦how¦in what way",
    "どう\t堂\tC~n18#v5mw\t¦temple¦shrine\t¦hall\t¦company\tarch¦front room",
    "にほん\t日本\tC~ms25#xx86\t¦Japan",
    "にっぽん\t日本\tC~ms25#xx86\t¦Japan",
    "ひとつ\t一つ|１つ\tC~ni01#ovp0#5\t¦one\t¦for one thing",
    "もうひとつ\tもう一つ|もう１つ\tC#g00d\t¦another¦one more",
    "ギュッと\t\tU#1h2a\ton-mim¦tightly¦firmly",
    "ネット\t\tC~g#n377\t¦net",
    "バンジー\t\t#u:バンジー\t¦bungee",
    "スーパー\t\tC~ig#mv2u\tabbr¦supermarket\t¦super",
  ];
  const look = (...words: Word[]) => findEntries(rows, words, 0).map((e) => `${e.w}【${e.r}】${e.senses[0]!.join("; ")}`);
  const shi = word("し", "", "する", "動詞");
  const te = word("て", "", "て", "助詞");

  it("finds 1つ, and what it's part of, under the wide digit", () => {
    const one = word("1つ", "ひとつ", "１つ");
    expect(look(one)).toEqual(["１つ【ひとつ】one"]);
    expect(look(word("もう", "", "もう", "副詞"), one)[0]).toBe("もう１つ【もうひとつ】another; one more");
  });
  it("finds a sound without its と, but no other word that ends in ト", () => {
    expect(look(word("ギュッ", ""))).toEqual(["【ギュッと】tightly; firmly"]);
    expect(look(word("ネッ", ""))).toEqual([]);
  });
  it("finds a loanword only in katakana", () => {
    expect(look(word("バンジー", ""))).toEqual(["【バンジー】bungee"]);
    expect(look(word("ばんじー", ""))).toEqual([]);
  });
  it("knows that スーパーアリーナ is no supermarket", () => {
    expect(look(word("スーパー", ""), word("アリーナ", ""))).toEqual(["【スーパー】super"]);
    expect(look(word("スーパー", ""), word("で", "", "で", "助詞"))).toEqual(["【スーパー】supermarket"]);
  });
  it("finds a conjugated verb by its dictionary form, and 来る although its kanji changes reading", () => {
    expect(look(word("行っ", "いっ", "行く", "動詞"))).toEqual(["行く【いく】to go; to move (towards)"]);
    expect(look(word("来", "き", "来る", "動詞"))[0]).toBe("来る【くる】to come (spatially or temporally); to approach");
  });
  it("finds the plain verb of a can-do form", () => {
    expect(look(word("行ける", "いける", "行ける", "動詞"))[0]).toMatch(/^行く【いく】/);
  });
  it("tells verbs from other words that sound the same", () => {
    expect(look(word("いく", "", "いく", "動詞"))[0]).toMatch(/^行く/);
    expect(look(word("いく", "", "いく", "接頭詞"))[0]).toMatch(/^幾/);
  });
  it("puts the everyday word first when a kana word could be several", () => {
    expect(look(word("どう", "", "どう", "副詞"))[0]).toBe("【どう】how; in what way"); // not a temple
    expect(look(word("だれ", ""))[0]).toBe("誰【だれ】who"); // not a sauce
  });
  it("adds the noun when the tokenizer takes it for a verb, and puts it first where only a noun can stand", () => {
    const usume = word("薄め", "うすめ", "薄める", "動詞"), verb = "薄める【うすめる】to dilute; to water down; to thin", noun = "薄め【うすめ】thinnish; somewhat thin; weakish";
    expect(look(usume, te)).toEqual([verb, noun]);
    expect(look(usume, word("が", "", "が", "助詞"))).toEqual([noun, verb]);
    expect(look(usume, word("に", "", "に", "助詞"))).toEqual([noun, verb]);
  });
  it("finds a polite form without its お, if it has no entry of its own", () => {
    expect(look(word("お待ち", "おまち"))).toEqual(["待ち【まち】waiting; waiting time"]);
  });
  it("puts a word back together that the tokenizer cut up", () => {
    const one = word("一", "いち", "一", "名詞", true);
    expect(look(one, word("人", "にん", "人", "名詞", true))).toEqual(["一人【ひとり】one person, alone", "一【いち】one; 1"]);
    expect(look(word("ヤバ", ""), word("い", "", "いる", "動詞"))).toEqual(["【ヤバい】dangerous; risky"]);
  });
  it("doesn't mistake grammar for a word that only sounds the same", () => {
    expect(look(shi, word("た", "", "た", "助動詞"))).toEqual(["【する】to do; to carry out"]); // not 舌
    expect(look(shi, te, word("い", "", "いる", "動詞"))).toEqual(["【する】to do; to carry out"]); // not 指定
    expect(look(word("来", "き", "来る", "動詞"), word("た", "", "た", "助動詞"))[0]).toMatch(/^来る/); // not "all right"
    expect(look(word("ヤバ", ""), word("かっ", "", "かう", "動詞"))).toEqual([]); // not 矢場
    expect(look(word("やば", ""))).toEqual([]); // spelled the same, but too short to be sure of a rare word
    expect(look(word("いまだに", ""))).toEqual(["未だに【いまだに】still; even now"]);
  });
  it("joins only what belongs together", () => {
    const first = (row: string, words: Word[], i = 0) => findEntries([row], words, i)[0]?.w;
    const machigai = "まちがいない\t間違いない\taC#170c0\t¦certain", are = word("あり", "", "ある", "動詞"), mase = word("ませ", "", "ます", "助動詞"), nn = word("ん", "", "ん", "助動詞");
    expect(first(machigai, [word("間違い", "まちがい"), are, mase, nn])).toBe("間違いない");
    const kou = "こういう\tこう言う\tCU#lixs\tuk¦such", such = (say: string, next: string) => first(kou, [word("こう", "", "こう", "副詞"), word(say, "", "言う", "動詞"), word(next, "")]);
    expect([such("言う", "事"), such("言う", "人"), such("言っ", "た")]).toEqual(["こう言う", undefined, undefined]); // the others are "to say this"
    const family = "いえのひと\t家の人\t#1owam\t¦one's family", no = word("の", "", "の", "助詞");
    expect(first(family, [word("家", "いえ"), no, word("人", "ひと")])).toBe("家の人");
    expect(first(family, [word("家", "け"), no, word("人", "ひと")])).toBeUndefined(); // ドレイク家の人
    const sunny = "ひあたり\t日あたり\tC#ybnw\t¦exposure to the sun", day = [word("1", "", "1", "名詞", true), word("日", "にち", "日", "名詞", true), word("あたり", "")];
    expect(first(sunny, day, 1)).toBeUndefined(); // 1日あたり is "per day"
  });
  it("reads the word's JLPT level behind the entry's number, 0 if it's on no list", () => {
    const levels = (row: string) => findEntries([row], [word("輸入", "ゆにゅう")], 0).map((e) => e.level);
    expect(levels("ゆにゅう\t輸入\tsC~ni02#yfoe#4\t¦import")).toEqual([4]);
    expect(levels("ゆにゅう\t輸入\tsC~ni02#yfoe\t¦import")).toEqual([0]);
  });
  it("shows the entry's main reading, not the one the tokenizer guessed", () => {
    expect(look(word("日本", "にっぽん"))).toEqual(["日本【にほん】Japan"]);
  });
});

describe("units and shortMeaning", () => {
  // Real rows of the dictionary, some with fewer senses.
  const rows = [
    "せんたくもの\t洗濯物\tC~s#ttbg\t¦laundry¦the washing",
    "せんたく\t洗濯\tsC~ni09#ttac\t¦washing¦laundry",
    "めをさます\t目を覚ます|目をさます\tg#wwkg\t¦to wake up\t¦to sober up¦to come to one's senses¦to become enlightened",
    "め\t目|眼\tC~ni16#yeca\t¦eye¦eyeball",
    "ひとり\t一人|１人|独り\tC~nis02#xs5y\t¦one person\t¦being alone",
    "いち\t一|１|壱|弌\tC~mi33#ovo6\t¦one¦1",
    "ときあかし\t説き明かし|説明し\ts#1kd1u\t¦explanation¦exposition",
    "せつめい\t説明\tsC~ni02#tpss\t¦explanation¦exposition¦description",
    "するべき\t\tC~s#1cgtw\t¦should do¦ought to do",
    "する\t為る\tsCU~i#osvm\tuk¦to do¦to carry out",
    "ぜんぜん\t全然\tC~ni16#twv8\t¦(not) at all¦(not) in the slightest\t¦wholly¦entirely¦completely",
    "けつろん\t結論\tsC~ni02#qwdo\t¦conclusion (of an argument, discussion, study, etc.)\tlogic¦conclusion",
    "たち\t達\tCU~i#ucrg\tuk¦pluralizing suffix (esp. for people and animals; formerly honorific)",
    "みかん\t蜜柑\tCU~i#wrbu\tuk¦mandarin (esp. the satsuma mandarin (Citrus unshiu))¦mandarin orange¦tangerine",
    "むしょく\t無職\tC~ni04#wspa\t¦without an occupation¦unemployed¦jobless",
    "もり\t森|杜\tC~ni02#t7ay\t¦forest\t¦shrine grove",
    "きをつける\t気をつける|気を付ける\tiC~is#y4dy\t¦to be careful¦to pay attention¦to take care",
    "きをつけ\t気をつけ|気を付け\t#q6sk\t¦(stand to) attention!\t¦standing at attention",
    "ちょうしがいい\t調子がいい|調子が良い\ta#1k69y\t¦in good condition¦in fine shape¦in form",
    "もってくる\t持ってくる|持って来る\tkC~js#s77i\t¦to bring (something)¦to take along¦to fetch",
    "にく\t肉\tC~ni05#vd9c\t¦flesh\t¦meat\t¦flesh (of a fruit)¦pulp",
    "やつ\t奴\tCU~ni20#uzgo\tuk¦fellow¦guy¦chap\tcol,uk¦thing¦object\t¦he¦she¦him",
    "やつこ\t臣|奴\t#1brem\tarch¦slave\t¦retainer¦servant\t¦captive\thum¦I¦me",
    "しょうが\t生姜|生薑\tCU~i#syxo\tuk¦ginger (Zingiber officinale)",
    "しょうがない\tしょうが無い|仕様がない\taCU~s#lvrs#2\tuk¦there's no (other) way¦(something) can't be helped",
    "もしかすると\t若しかすると\tCU~s#1y4l#2\tuk¦perhaps¦maybe",
    "すると\t\tC~i#h4cc#4\t¦and¦(and) then",
    "しまった\t\tC~s#h1x8#3\t¦darn it!¦oops!",
    "しまう\t仕舞う\tgCU~i#rprb#4\tuk¦to finish¦to stop",
    "いりぐち\t入り口|入口\tC~ni05#xxb8#5\t¦entrance¦entry¦gate",
    "いりくち\t入り口|入口\tC~ni05#xxb8#5\t¦entrance¦entry¦gate",
    "かみがた\t上方\t#xvho\t¦Kyoto and vicinity (esp. during Edo period)¦Kyoto-Osaka region¦Kansai region",
    "はさみ\t鋏|剪刀\tCU~i#xqd8#3\tuk¦scissors¦shears¦clippers\tuk¦hole punch",
    "ほしつ\t保湿\ts#18j6q\t¦moisturizing¦maintenance of humidity",
    "ひとめ\t人目|人眼\tC~ni18#xvq0#1\t¦attention¦(public) notice¦public eye",
    "めつぶし\t目潰し|目つぶし\t#12r9g\t¦sand, ash, etc., thrown in the eyes to blind someone",
    "ばんにん\t万人\tC~n07#nk1\t¦all people¦everybody",
    "にっちゅう\t日中\tC~n03#nk2\t¦daytime¦during the day",
    "みつめ\t三つ目\t#1pjpx\t¦three-eyed being",
    "みやげ\t土産\tC~ni06#nk3#4\t¦present¦souvenir",
    "おみやげ\tお土産\tC~s#nk4#4\t¦local specialty or souvenir bought as a gift while travelling¦present",
    "しかた\t仕方\tC~i#nk5#4\t¦way¦method",
    "しかたがない\t仕方がない\taC~mi41#rz9o\t¦there's no (other) way\t¦cannot be helped",
    "ひげ\t髭|鬚\tCU~i#nk6#3\tuk¦moustache¦beard",
    "ひげ\t卑下\tsC~n08#nk7\t¦self-abasement",
    "がく\t額\tC~ni03#pvpo#3\t¦framed picture¦(picture) frame\t¦amount (esp. of money)¦sum",
    "ひたい\t額\tC~i#pvpy#3\t¦forehead¦brow",
    "なんら\t何ら\tC~n13#nk9\t¦(not) in any way¦(not) whatever",
    "まつ\t待つ\tgC~i#nk8#5\t¦to wait",
  ];
  const read = (...words: Word[]) => units(words, words.map((w, i) => (canLookUp(w) ? findEntries(rows, words, i) : [])));
  const drawn = (...words: Word[]) => read(...words).map((u) => u.s + (u.r && `(${u.r})`));
  const wo = word("を", "", "を", "助詞");

  it("makes one word of what the tokenizer cut up, with the dictionary's reading", () => {
    expect(drawn(word("洗濯", "せんたく"), word("物", "ぶつ"), wo)).toEqual(["洗濯物(せんたくもの)", "を"]);
    const [alone] = read(word("一", "いち", "一", "名詞", true), word("人", "にん", "人", "名詞", true));
    expect(alone).toMatchObject({ s: "一人", r: "ひとり", l: "一人", num: false });
  });
  it("fits the dictionary's reading to a conjugated word, and marks it by its dictionary form", () => {
    const words = [word("目", "まなこ"), wo, word("覚まし", "さまし", "覚ます", "動詞"), word("た", "", "た", "助動詞")];
    expect(drawn(...words)).toEqual(["目を覚まし(めをさまし)", "た"]);
    expect(read(...words)[0]!.l).toBe("目を覚ます");
  });
  it("reads a word as the dictionary does, not with the tokenizer's rare reading", () => {
    expect(drawn(word("入り口", "いりくち"))).toEqual(["入り口(いりぐち)"]);
    expect(drawn(word("鋏", ""))).toEqual(["鋏(はさみ)"]); // the tokenizer has none
    expect(drawn(word("上方", "じょうほう"))).toEqual(["上方(じょうほう)"]); // corrected by hand: what people say wins over both
    expect(drawn({ ...word("入り口", "いりくち"), aux: true })).toEqual(["入り口(いりくち)"]); // a name or an ending
  });
  it("finds 保湿 in 保+湿し, but not 人目 in 3人目", () => {
    expect(drawn(word("保", "ほ"), word("湿し", "しめし", "湿す", "動詞"))).toEqual(["保湿し(ほしつし)"]);
    expect(drawn(word("人", "にん", "人", "名詞", true), word("目", "め", "目", "名詞", true))).toEqual(["人(にん)", "目(め)"]);
    expect(drawn(word("人", "ひと"), word("目", "め"))).toEqual(["人目(ひとめ)"]);
  });
  it("counts with numbers instead of finding words in them", () => {
    const n = (s: string) => word(s, "", s, "名詞", true);
    expect(drawn(n("100"), n("万"), n("人"))).toEqual(["100", "万", "人"]); // not 万人, everybody
    expect(drawn(n("1"), n("日"), word("中", ""))).toEqual(["1", "日", "中"]); // not 日中, daytime
    expect(drawn(word("三つ", ""), n("目"))).toEqual(["三つ", "目"]); // not "three-eyed"
    expect(drawn(n("万"), n("人"))).toEqual(["万人(ばんにん)"]);
  });
  it("lets a word begin with a polite お", () => {
    expect(drawn(word("お", "", "お", "接頭詞"), word("土産", "みやげ"), wo)).toEqual(["お土産(おみやげ)", "を"]);
  });
  it("leaves the reading to the tokenizer where the kanji changes it", () => {
    const ga = word("が", "", "が", "助詞"), te = word("て", "", "て", "助詞");
    expect(drawn(word("調子", "ちょうし"), ga, word("良く", "よく", "良い", "形容詞"))).toEqual(["調子が良く(ちょうしがよく)"]);
    expect(drawn(word("持っ", "もっ", "持つ", "動詞"), te, word("来", "き", "来る", "動詞"))).toEqual(["持って来(もってき)"]);
  });
  it("takes a conjugated verb for the verb, not for a noun that looks like it", () => {
    const [careful] = read(word("気", "き"), wo, word("付け", "つけ", "付ける", "動詞"), word("て", "", "て", "助詞"));
    expect(careful).toMatchObject({ l: "気を付ける", entries: [{ senses: [["to be careful", "to pay attention", "to take care"]] }] });
  });
  it("leaves kana words apart, and a noun with する too", () => {
    expect(drawn(word("する", "", "する", "動詞"), word("べき", "", "べし", "助動詞"))).toEqual(["する", "べき"]);
    expect(drawn(word("説明", "せつめい"), word("し", "", "する", "動詞"))).toEqual(["説明(せつめい)", "し"]);
  });
  it("joins set phrases in kana, also conjugated ones, and forgets what their pieces mean", () => {
    const shouga = word("しょうが", ""), suru = word("する", "", "する", "動詞"), to = word("と", "", "と", "助詞");
    const [helpless] = read(shouga, word("なかっ", "", "ない", "助動詞"), word("た", "", "た", "助動詞"));
    expect(helpless).toMatchObject({ s: "しょうがなかっ", r: "", l: "しょうがない", entries: [{ r: "しょうがない", level: 2 }] });
    expect(helpless!.entries).toHaveLength(1); // no ginger
    expect(drawn(word("もしか", "", "もしか", "副詞"), suru, to)).toEqual(["もしかすると"]);
    expect(drawn(suru, to)).toEqual(["する", "と"]); // "when you do it" isn't "and then"
    const [nothing] = read(word("しかた", ""), word("が", "", "が", "助詞"), word("ない", "", "ない", "形容詞"));
    expect(shortMeaning(nothing!)).toBe("it can't be helped"); // normally written with kanji, but it can't be anything else
    expect(shortMeaning(read(word("ひ", "", "ひる", "動詞"), word("げ", ""))[0]!)).toBe("moustache"); // not 卑下: that one needs its kanji
  });

  const under = (w: Word) => shortMeaning(read(w)[0]!);
  it("shows the first meaning, without notes in brackets, and a short one if there is one", () => {
    expect(under(word("洗濯", "せんたく"))).toBe("washing");
    expect(under(word("結論", "けつろん"))).toBe("conclusion");
    expect(under(word("何ら", "なんら"))).toBe("not in any way"); // a note in front belongs to the meaning
    expect(shortMeaning({ ...word("達", "たち"), entries: [{ id: "1", w: "達", r: "たち", senses: [["pluralizing suffix (esp. for people; formerly polite)"]], n: 1, level: 0 }] })).toBe("pluralizing suffix"); // a semicolon in brackets
    expect(under(word("蜜柑", "みかん"))).toBe("mandarin"); // brackets in brackets
    expect(under(word("無職", "むしょく"))).toBe("unemployed"); // "without an occupation" is too long
    expect(under(word("目潰し", "めつぶし"))).toBe("sand, ash, etc., thrown in …"); // no short one: only its start
  });
  it("says what one can do, but not in a command: 待てない, 待て！", () => {
    const mateba = (after: string) => shortMeaning(read(word("待て", "まて", "待てる", "動詞"), word(after, "", after, "助動詞"))[0]!);
    expect([mateba("ない"), mateba("ます"), mateba("！"), mateba("よ")]).toEqual(["can wait", "can wait", "to wait", "to wait"]);
    expect(under(word("待てる", "まてる", "待てる", "動詞"))).toBe("can wait");
  });
  it("shows no meaning for a name, unless it's a word on the lists or the name itself in English", () => {
    expect([under({ ...word("洗濯", "せんたく"), p: "名" }), under({ ...word("鋏", ""), p: "名" })]).toEqual(["", "scissors"]);
    const named = (sense: string) => shortMeaning({ ...word("山口", "やまぐち"), p: "名", name: "a family name", entries: [{ id: "1", w: "山口", r: "やまぐち", senses: [[sense]], n: 1, level: 0 }] });
    expect([named("Yamaguchi (city, prefecture)"), named("Japanese laurel"), named("foot of a mountain")]).toEqual(["Yamaguchi", "", ""]);
  });
  it("keeps one mark for a verb and for what one can do, and another for what it means behind て", () => {
    const rows = ["たべる\t食べる\tiC~nis01#1\t¦to eat", "たべられる\t食べられる\tiC~s#2\t¦to be able to eat", "のむ\t飲む\tgC~nis01#3\t¦to drink", "のめる\t飲める\tiC~s#4\t¦to be able to drink",
      "かせぐ\t稼ぐ\tgC~nis01#5\t¦to earn", "みる\t見る\tiC~nis01#6\t¦to see", "みえる\t見える\tiC~nis01#7\t¦can see¦to look", "きこえる\t聞こえる\tiC~nis01#9\t¦can hear",
      "いえる\t言える\tiC~s#10\t¦to be possible to say¦to be able to say", "もらえる\t\tiCU~s#11\t¦to be able to receive", "いただける\t\tiCU~s#13\t¦to be able to receive", "くださる\t下さる\tgC~s#12\t¦to give", "うれる\t売れる\tiC~nis01#8\t¦to sell (well)"];
    const mark = (...w: Word[]) => units(w, w.map((x, i) => (canLookUp(x) ? findEntries(rows, w, i) : []))).at(-1)!.l;
    const verb = (s: string, l = s) => word(s, "", l, "動詞"), te = word("て", "", "て", "助詞");
    expect([mark(verb("稼げる")), mark(verb("飲める")), mark(verb("食べ", "食べる"), { ...verb("られる"), aux: true })]).toEqual(["稼ぐ", "飲む", "食べる"]);
    expect([mark(verb("言える")), mark(verb("言っ", "言う"), te, verb("もらえる"))]).toEqual(["言う", "てもらう"]);
    expect([mark(verb("いただける")), mark(verb("書い", "書く"), te, verb("いただける"))]).toEqual(["いただく", "ていただく"]);
    expect(["稼ぐ", "見える", "聞こえる", "売れる"].map((l) => mark(verb(l)))).toEqual(["稼ぐ", "見える", "聞こえる", "売れる"]); // the last three are words of their own
    expect([mark(verb("みる")), mark(verb("飲ん", "飲む"), word("で", "", "で", "助詞"), { ...verb("みる"), aux: true })]).toEqual(["みる", "てみる"]);
    expect([mark(verb("下さい", "下さる")), mark(verb("待っ", "待つ"), te, verb("下さい", "下さる")), mark(verb("待っ", "待つ"), te, verb("下さっ", "下さる"))]).toEqual(["下さる", "下さる", "て下さる"]); // "please" is one word
  });
  it("puts the usual meaning first where the dictionary doesn't", () => {
    expect(read(word("肉", "にく"))[0]!.entries[0]!.senses).toEqual([["meat, flesh"], ["flesh (of a fruit)", "pulp"]]);
    expect([under(word("額", "がく")), under(word("額", "ひたい"))]).toEqual(["amount", "forehead"]); // the reading counts
  });
  it("prefers the word that is read like that: 奴 as やつ isn't やつこ, a slave", () => {
    expect(under(word("奴", "やつ"))).toBe("guy; thing, one");
  });
  it("shows what しまっ means, not the しまった of しまったら", () => {
    expect(shortMeaning(read(word("しまっ", "", "しまう", "動詞"), word("たら", "", "た", "助動詞"))[0]!)).toBe("to finish");
  });
  it("says what grammar means where it stands, and finds that word, not another one with this sound", () => {
    const rows = ["なんか\t\tC~s#lmxo#1\t¦something like ...¦things like ...", "なんか\t何か\tC~nis03#pgvi#5\t¦something¦some¦any", "なにか\t何か\tC~nis03#pgvi#5\t¦something¦some¦any",
      "なんか\t軟化\tsC~ni21#vb44\t¦softening\t¦softening (of attitude)¦mollification\tfinc¦weakening (of the market)\t¦blanching"];
    const at = (...w: Word[]) => findEntries(rows, w, w.length - 1).map((e) => [e.w, e.senses[0]!.join()]);
    expect(at(word("お茶", "おちゃ"), word("なんか", "", "なんか", "助詞"))).toEqual([["", "something like"]]);
    expect(at(word("これ", ""), word("より", "", "より", "助詞"))).toEqual([["", "than; from"]]); // no entry at all
    expect(at(word("書い", "かい", "書く", "動詞"), word("て", "", "て", "助詞"), { ...word("ある", "", "ある", "動詞"), aux: true })).toEqual([["", "to have been done"]]);
  });
  it("shows nothing for people's names and for words that aren't in the dictionary", () => {
    expect(under(word("森", "もり"))).toBe("forest, woods");
    expect(under(word("森", "もり", "森", "人名"))).toBe("");
    expect(under(word("鬱陶", "うっとう"))).toBe("");
  });
});

describe("needsHelp and toggleMark", () => {
  const levels = kanjiLevels({ N5: "日本人食", N4: "勉", N3: "強役", N2: "", N1: "" });
  const learner = (level: number): Learner => ({ level, known: new Set(), unknown: new Set() });
  /** A word as the learner meets it; level: on the JLPT word lists, 0 = on none; as: how many dictionary words it could be. */
  const unit = (w: Word, level = 0, as = 1): Unit => ({
    ...w,
    entries: Array.from({ length: as }, (_, n) => ({ id: `${n}`, w: w.s, r: w.r || w.s, senses: [["meaning"]], n: 1, level })),
  });
  const help = (u: Unit) => [6, 5, 4, 3, 2, 1].map((level) => needsHelp(u, learner(level), levels) || "-").join(" "); // from "None yet" to N1
  const nihon = unit(word("日本", "にほん"));

  it("goes by the word's level: harder than the learner's gets reading and meaning, easier only what they can't read", () => {
    expect(help(unit(word("勉強", "べんきょう"), 5))).toBe("both reading reading - - -"); // N5, but 勉 is N4 and 強 N3
    expect(help(unit(word("役人", "やくにん"), 2))).toBe("both both both both - -"); // N2, though 役 is N3
    expect(help(unit(word("食う", "くう"), 3))).toBe("both both both - - -"); // N3, though 食 is N5
  });
  it("leaves grammar to the pointer, so だけ and かもしれない never fill the line by themselves", () => {
    const tokens = ["これ", "だけ", "かも", "しれ", "ない"].map((s) => ({ surface_form: s, basic_form: s, pos: s === "これ" ? "名詞" : "助詞", pos_detail_1: "一般", pos_detail_2: "*" }));
    const words = toWords(tokens as Parameters<typeof toWords>[0]);
    expect(words.map((w) => w.aux)).toEqual([false, true, true, false, true]);
    const kamo = units(words, words.map((_, i) => (i === 2 ? [{ id: "k", w: "", r: "かもしれない", senses: [["might"]], n: 3, level: 0 }] : [])))[2]!;
    expect([kamo.s, help(kamo)]).toEqual(["かもしれない", "- - - - - -"]);
  });
  it("tells なら from every other だ, so marking one doesn't mark all", () => {
    const [nara] = toWords([{ surface_form: "なら", basic_form: "だ", pos: "助動詞", pos_detail_1: "*", pos_detail_2: "*" }] as Parameters<typeof toWords>[0]);
    expect(nara!.l).toBe("なら");
  });
  it("goes by the kanji for a word on no list", () => {
    expect(help(nihon)).toBe("both - - - - -");
    expect(help(unit(word("勉強", "べんきょう")))).toBe("both both both - - -");
    expect(help(unit(word("鬱", "うつ")))).toBe("both both both both both both"); // on no list of kanji either
    expect(help(unit(word("人々", "ひとびと")))).toBe("both - - - - -"); // 々 only repeats 人
  });
  it("explains a word in kana if it's long enough and can only be that word", () => {
    expect(help(unit(word("くしゃみ", ""), 2))).toBe("both both both both - -");
    expect(help(unit(word("めっちゃ", "")))).toBe("both both both both both both");
    expect(help(unit(word("くしゃみ", ""), 2, 2))).toBe("- - - - - -"); // it could be two words
    expect(help(unit(word("くし", ""), 2))).toBe("- - - - - -"); // short: too many words look the same
    expect(help(unit(word("わたし", ""), 5))).toBe("- - - - - -"); // N5: whoever reads no kanji yet still knows it
    expect(help(unit(word("トラック", ""), 3))).toBe("- - - - - -"); // English anyway
    expect(help(unit({ ...word("しまい", "", "しまう", "動詞"), aux: true }, 3))).toBe("- - - - - -"); // a helper verb: 食べてしまい
    expect(help({ ...word("ほげほげ", ""), entries: [] })).toBe("- - - - - -");
  });
  it("counts a found run of words only for a set phrase", () => {
    const entries = [{ id: "1", w: "", r: "よくなる", senses: [["to improve"]], n: 2, level: 1 }, ...unit(word("よくよく", ""), 4).entries];
    expect(help({ ...word("よくよく", ""), entries })).toBe("both both - - - -"); // its own entry is N4
    expect(help({ ...word("しょうがない", ""), entries: entries.slice(0, 1) })).toBe("both both both both both -");
  });
  it("asks new learners with kanji that are on the list of their level", () => {
    const real = kanjiLevels(jlpt);
    for (const [level, kanji] of Object.entries(SAMPLES)) expect([...kanji].map((k) => real.get(k)), kanji).toEqual([+level, +level, +level]);
  });
  it("leaves numbers and counters alone, because their reading would often be wrong", () => {
    expect(help(unit(word("一", "いち", "一", "名詞", true)))).toBe("- - - - - -");
  });
  it("lets the learner's marks win, and a click flips what is shown", () => {
    const me = learner(5), shown = (u: Unit) => needsHelp(u, me, levels);
    for (const u of [unit(word("勉強", "べんきょう"), 4), unit(word("勉強会", "べんきょうかい"), 5)]) { // reading and meaning; only the reading
      expect(shown(u)).not.toBe("");
      toggleMark(u, me, levels);
      expect([shown(u), me.known.has(u.l)]).toEqual(["", true]);
      toggleMark(u, me, levels);
      expect([shown(u), me.known.has(u.l), me.unknown.has(u.l)]).toEqual(["both", false, true]);
    }
    for (const easy of [nihon, unit(word("ちょっと", ""), 5)]) {
      toggleMark(easy, me, levels); // no help so far -> unknown, so it gets some
      expect(shown(easy)).toBe("both");
    }
  });
});

describe("furigana", () => {
  const over = (s: string, r: string) => furigana(s, r).map(([text, reading]) => text + (reading && `(${reading})`)).join(" ");

  it("puts each reading over its kanji only", () => {
    expect(over("行っ", "いっ")).toBe("行(い) っ");
    expect(over("お茶", "おちゃ")).toBe("お 茶(ちゃ)");
    expect(over("人々", "ひとびと")).toBe("人々(ひとびと)");
    expect(over("ケーキ屋", "けーきや")).toBe("ケーキ 屋(や)");
    expect(over("目を覚まし", "めをさまし")).toBe("目(め) を 覚(さ) まし");
    expect(over("𠮟る", "しかる")).toBe("𠮟(しか) る"); // a kanji of two UTF-16 units
  });
  it("puts it over the whole word when it can't tell, and nowhere without a reading", () => {
    expect(over("一ヶ月", "いっかげつ")).toBe("一ヶ月(いっかげつ)");
    expect(over("ちょっと", "")).toBe("ちょっと");
  });
});
