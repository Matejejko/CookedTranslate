import { describe, expect, it } from "vitest";
import jlpt from "../data/jlpt-kanji.json";
import {
  canLookUp,
  currentLine,
  findEntries,
  furigana,
  japaneseTrack,
  kanjiLevels,
  needsHelp,
  parseJson3,
  SAMPLES,
  shortMeaning,
  toggleMark,
  toHiragana,
  toWord,
  toWords,
  units,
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
  it("takes 森 for a name only next to さん or another name", () => {
    const names = (...tokens: string[]) => line(...tokens).filter((w) => w.p === "人名").map((w) => w.s);
    const mori = "森 モリ 固有名詞 人名";
    expect(names(mori, "さん サン 接尾 人名")).toEqual(["森"]);
    expect(names(mori, "健一 ケンイチ 固有名詞 人名")).toEqual(["森", "健一"]);
    expect(names(mori, "の ノ")).toEqual([]);
    expect(readings("蓮 レン 固有名詞 人名", "くん クン 接尾 人名")).toEqual(["れん"]); // not はす, a lotus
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
  const look = (...words: Word[]) => findEntries(rows, words, 0).map((e) => `${e.w}【${e.r}】${e.senses[0]!.join("; ")}`);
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

  const under = (w: Word) => shortMeaning(read(w)[0]!);
  it("shows the first meaning, without notes in brackets, and a short one if there is one", () => {
    expect(under(word("洗濯", "せんたく"))).toBe("washing");
    expect(under(word("結論", "けつろん"))).toBe("conclusion");
    expect(under(word("全然", "ぜんぜん"))).toBe("not at all"); // a note in front belongs to the meaning
    expect(under(word("達", "たち"))).toBe("pluralizing suffix"); // a semicolon in brackets
    expect(under(word("蜜柑", "みかん"))).toBe("mandarin"); // brackets in brackets
    expect(under(word("無職", "むしょく"))).toBe("unemployed"); // "without an occupation" is too long
  });
  it("puts the usual meaning first where the dictionary doesn't", () => {
    expect(read(word("肉", "にく"))[0]!.entries[0]!.senses).toEqual([["meat"], ["flesh"], ["flesh (of a fruit)", "pulp"]]);
  });
  it("prefers the word that is read like that: 奴 as やつ isn't やつこ, a slave", () => {
    expect(under(word("奴", "やつ"))).toBe("fellow");
  });
  it("shows nothing for people's names and for words that aren't in the dictionary", () => {
    expect(under(word("森", "もり"))).toBe("forest");
    expect(under(word("森", "もり", "森", "人名"))).toBe("");
    expect(under(word("鬱陶", "うっとう"))).toBe("");
  });
});

describe("needsHelp and toggleMark", () => {
  const levels = kanjiLevels({ N5: "日本人", N4: "勉", N3: "強", N2: "", N1: "" });
  const learner = (level: number): Learner => ({ level, known: new Set(), unknown: new Set() });
  const nihon = word("日本", "にほん");
  const benkyou = word("勉強", "べんきょう");

  it("helps when any kanji is above the learner's level", () => {
    expect(needsHelp(nihon, learner(5), levels)).toBe(false);
    expect(needsHelp(benkyou, learner(5), levels)).toBe(true); // 勉 is N4, 強 N3
    expect(needsHelp(benkyou, learner(3), levels)).toBe(false);
    expect(needsHelp(nihon, learner(6), levels)).toBe(true); // 6 = reads no kanji yet
  });
  it("asks new learners with kanji that are on the list of their level", () => {
    const real = kanjiLevels(jlpt);
    for (const [level, kanji] of Object.entries(SAMPLES)) expect([...kanji].map((k) => real.get(k)), kanji).toEqual([+level, +level, +level]);
  });
  it("treats kanji on no list as hardest, ignores 々 and words without kanji", () => {
    expect(needsHelp(word("鬱", "うつ"), learner(1), levels)).toBe(true);
    expect(needsHelp(word("人々", "ひとびと"), learner(5), levels)).toBe(false);
    expect(needsHelp(word("です", ""), learner(6), levels)).toBe(false);
  });
  it("leaves numbers and counters alone, because their reading would often be wrong", () => {
    expect(needsHelp(word("一", "いち", "一", "名詞", true), learner(6), levels)).toBe(false);
  });
  it("lets the learner's marks win, and a click flips what is shown", () => {
    const me = learner(5);
    toggleMark(benkyou, me, levels); // was shown -> known
    expect(me.known.has("勉強")).toBe(true);
    expect(needsHelp(benkyou, me, levels)).toBe(false);
    toggleMark(benkyou, me, levels); // hidden -> unknown
    expect(me.known.has("勉強")).toBe(false);
    expect(me.unknown.has("勉強")).toBe(true);
    expect(needsHelp(benkyou, me, levels)).toBe(true);
    for (const easy of [nihon, word("ちょっと", "")]) {
      toggleMark(easy, me, levels); // easy, so without help -> unknown, so it gets some
      expect(needsHelp(easy, me, levels)).toBe(true);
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
