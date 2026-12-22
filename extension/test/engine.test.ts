import { describe, expect, it } from "vitest";
import {
  currentLine,
  kanjiLevels,
  needsFurigana,
  parseJson3,
  rubyParts,
  toggleMark,
  toHiragana,
  toWord,
  type Learner,
} from "../src/engine";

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

  it("returns no lines when there are no events", () => {
    expect(parseJson3("{}")).toEqual([]);
  });

  it("throws on an empty body, which is what a missing PO token looks like", () => {
    expect(() => parseJson3("")).toThrow();
  });
});

describe("currentLine", () => {
  const lines = [
    { start: 0, end: 4, text: "a" },
    { start: 2, end: 6, text: "b" }, // overlaps a, like rolling auto-captions
    { start: 8, end: 9, text: "c" },
  ];
  it("picks the latest-starting line that covers t", () => {
    expect(currentLine(lines, 1)?.text).toBe("a");
    expect(currentLine(lines, 3)?.text).toBe("b");
    expect(currentLine(lines, 8)?.text).toBe("c");
  });
  it("returns nothing in a gap and at a line's end", () => {
    expect(currentLine(lines, 7)).toBeUndefined();
    expect(currentLine(lines, 9)).toBeUndefined();
  });
});

describe("toWord", () => {
  it("keeps a hiragana reading only for words with kanji", () => {
    expect(toWord({ surface_form: "行っ", basic_form: "行く", reading: "イッ" })).toEqual({ s: "行っ", r: "いっ", l: "行く" });
    expect(toWord({ surface_form: "を", basic_form: "を", reading: "ヲ" })).toEqual({ s: "を", r: "", l: "を" });
  });
  it("treats kuromoji's * and a missing reading as no value", () => {
    expect(toWord({ surface_form: "鬱陶", basic_form: "*", reading: "*" })).toEqual({ s: "鬱陶", r: "", l: "鬱陶" });
    expect(toWord({ surface_form: "鬱陶", basic_form: "*" })).toEqual({ s: "鬱陶", r: "", l: "鬱陶" });
  });
  it("converts katakana to hiragana and leaves ー alone", () => {
    expect(toHiragana("ビール")).toBe("びーる");
  });
});

describe("needsFurigana and toggleMark", () => {
  const levels = kanjiLevels({ N5: "日本人", N4: "勉", N3: "強", N2: "", N1: "" });
  const learner = (level: number): Learner => ({ level, known: new Set(), unknown: new Set() });
  const nihon = { s: "日本", r: "にほん", l: "日本" };
  const benkyou = { s: "勉強", r: "べんきょう", l: "勉強" };

  it("shows furigana when any kanji is above the learner's level", () => {
    expect(needsFurigana(nihon, learner(5), levels)).toBe(false);
    expect(needsFurigana(benkyou, learner(5), levels)).toBe(true); // 勉 is N4, 強 N3
    expect(needsFurigana(benkyou, learner(3), levels)).toBe(false);
    expect(needsFurigana(nihon, learner(6), levels)).toBe(true); // 6 = all furigana
  });
  it("treats kanji on no list as hardest, ignores 々 and words without kanji", () => {
    expect(needsFurigana({ s: "鬱", r: "うつ", l: "鬱" }, learner(1), levels)).toBe(true);
    expect(needsFurigana({ s: "人々", r: "ひとびと", l: "人々" }, learner(5), levels)).toBe(false);
    expect(needsFurigana({ s: "です", r: "", l: "です" }, learner(6), levels)).toBe(false);
  });
  it("lets the learner's marks win, and a click flips what is shown", () => {
    const me = learner(5);
    toggleMark(benkyou, me, levels); // was shown -> known
    expect(me.known.has("勉強")).toBe(true);
    expect(needsFurigana(benkyou, me, levels)).toBe(false);
    toggleMark(benkyou, me, levels); // hidden -> unknown
    expect(me.known.has("勉強")).toBe(false);
    expect(me.unknown.has("勉強")).toBe(true);
    expect(needsFurigana(benkyou, me, levels)).toBe(true);
    toggleMark(nihon, me, levels); // hidden by level -> unknown, so it shows
    expect(needsFurigana(nihon, me, levels)).toBe(true);
  });
});

describe("rubyParts", () => {
  it("puts the reading over the kanji only", () => {
    expect(rubyParts("行っ", "いっ")).toEqual(["", "行", "い", "っ"]);
    expect(rubyParts("お茶", "おちゃ")).toEqual(["お", "茶", "ちゃ", ""]);
    expect(rubyParts("日本語", "にほんご")).toEqual(["", "日本語", "にほんご", ""]);
    expect(rubyParts("ケーキ屋", "けーきや")).toEqual(["ケーキ", "屋", "や", ""]);
  });
  it("keeps kanji outside the basic plane whole", () => {
    expect(rubyParts("𠮟る", "しかる")).toEqual(["", "𠮟", "しか", "る"]);
  });
});
