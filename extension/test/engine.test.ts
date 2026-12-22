import { describe, expect, it } from "vitest";
import {
  canLookUp,
  currentLine,
  findEntries,
  japaneseTrack,
  kanjiLevels,
  needsFurigana,
  parseJson3,
  rubyParts,
  toggleMark,
  toHiragana,
  toWord,
  type Learner,
  type Word,
} from "../src/engine";

const word = (s: string, r: string, l = s, p = "名詞", num = false): Word => ({ s, r, l, p, num });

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
  it("flags numbers and counters", () => {
    expect(token("一", "一", "イチ", "名詞", "数").num).toBe(true);
    expect(token("人", "人", "ニン", "名詞", "接尾", "助数詞").num).toBe(true);
    expect(token("人", "人", "ヒト").num).toBe(false);
  });
  it("converts katakana to hiragana and leaves ー alone", () => {
    expect(toHiragana("ビール")).toBe("びーる");
  });
});

describe("canLookUp", () => {
  it("takes content words and anything with kanji, but not grammar in kana, symbols or Latin text", () => {
    const yes = [word("行っ", "いっ", "行く", "動詞"), word("ちょっと", "", "ちょっと", "副詞"), word("し", "", "する", "動詞")];
    yes.push(word("に対して", "にたいして", "に対して", "助詞"));
    const no = [word("は", "", "は", "助詞"), word("ない", "", "ない", "助動詞"), word("。", "", "。", "記号"), word("ん", ""), word("YouTube", "")];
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
    "おす\t推す\tgC~n21#tdxa\t¦to recommend\tsl¦to be a fan of",
    "おし\t推し\t#1ms0e\tcol¦being a fan of",
    "ひとり\t一人|１人|独り\tC~nis02#xs5y\t¦one person\t¦being alone",
    "いち\t一|１|壱|弌\tC~mi33#ovo6\t¦one¦1",
    "した\t舌\tC~ni11#tq82\t¦tongue",
    "してい\t指定\tsC~ni03#s2qe\t¦designation¦specification",
    "する\t為る\tsCU~i#osvm\tuk¦to do¦to carry out",
    "やば\t矢場\t#11plw\t¦archery range",
    "ヤバい\t\taC~s#lpig\tcol¦dangerous¦risky",
    "だれ\t誰\tC~ni13#ud8e\t¦who",
    "だれ\t垂れ|垂\tCU~ms38#tdrg\tuk¦sauce (esp. soy or mirin-based dipping sauce)",
    "どう\t如何\tCU~i#lmha\tuk¦how¦in what way",
    "どう\t堂\tC~n18#v5mw\t¦temple¦shrine\t¦hall\t¦company\tarch¦front room",
    "にほん\t日本\tC~ms25#xx86\t¦Japan",
    "にっぽん\t日本\tC~ms25#xx86\t¦Japan",
  ];
  const look = (...words: Word[]) => findEntries(rows, words, 0).map((e) => `${e.w}【${e.r}】${e.senses[0]}`);
  const shi = word("し", "", "する", "動詞");
  const te = word("て", "", "て", "助詞");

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
  it("adds the noun when the tokenizer takes it for a verb", () => {
    expect(look(word("推し", "おし", "推す", "動詞"))).toEqual(["推す【おす】to recommend", "推し【おし】being a fan of"]);
  });
  it("puts a word back together that the tokenizer cut up", () => {
    const one = word("一", "いち", "一", "名詞", true);
    expect(look(one, word("人", "にん", "人", "名詞", true))).toEqual(["一人【ひとり】one person", "一【いち】one; 1"]);
    expect(look(word("ヤバ", ""), word("い", "", "いる", "動詞"))).toEqual(["【ヤバい】dangerous; risky"]);
  });
  it("doesn't mistake grammar for a word that only sounds the same", () => {
    expect(look(shi, word("た", "", "た", "助動詞"))).toEqual(["【する】to do; to carry out"]); // not 舌
    expect(look(shi, te, word("い", "", "いる", "動詞"))).toEqual(["【する】to do; to carry out"]); // not 指定
    expect(look(word("来", "き", "来る", "動詞"), word("た", "", "た", "助動詞"))[0]).toMatch(/^来る/); // not "all right"
    expect(look(word("ヤバ", ""), word("かっ", "", "かう", "動詞"))).toEqual([]); // not 矢場
  });
  it("shows the entry's main reading, not the one the tokenizer guessed", () => {
    expect(look(word("日本", "にっぽん"))).toEqual(["日本【にほん】Japan"]);
  });
});

describe("needsFurigana and toggleMark", () => {
  const levels = kanjiLevels({ N5: "日本人", N4: "勉", N3: "強", N2: "", N1: "" });
  const learner = (level: number): Learner => ({ level, known: new Set(), unknown: new Set() });
  const nihon = word("日本", "にほん");
  const benkyou = word("勉強", "べんきょう");

  it("shows furigana when any kanji is above the learner's level", () => {
    expect(needsFurigana(nihon, learner(5), levels)).toBe(false);
    expect(needsFurigana(benkyou, learner(5), levels)).toBe(true); // 勉 is N4, 強 N3
    expect(needsFurigana(benkyou, learner(3), levels)).toBe(false);
    expect(needsFurigana(nihon, learner(6), levels)).toBe(true); // 6 = all furigana
  });
  it("treats kanji on no list as hardest, ignores 々 and words without kanji", () => {
    expect(needsFurigana(word("鬱", "うつ"), learner(1), levels)).toBe(true);
    expect(needsFurigana(word("人々", "ひとびと"), learner(5), levels)).toBe(false);
    expect(needsFurigana(word("です", ""), learner(6), levels)).toBe(false);
  });
  it("shows no reading on numbers and counters, because it would often be wrong", () => {
    expect(needsFurigana(word("一", "いち", "一", "名詞", true), learner(6), levels)).toBe(false);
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
