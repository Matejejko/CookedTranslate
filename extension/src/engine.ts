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
  p: string; // part of speech, as kuromoji names it; "人名" for people's names, "副詞化" for the に of 非常に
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
    r: KANJI.test(s) && KANA.test(t.reading ?? "") ? toHiragana(t.reading!) : "",
    l,
    p: t.pos_detail_1 === "副詞化" ? "副詞化" : t.pos,
    num: t.pos_detail_1 === "数" || t.pos_detail_2 === "助数詞",
  };
}

// How people say these words. The tokenizer's list is from 2007 and knows written Japanese better (他 as た, 日本 as にっぽん).
const SAID: Record<string, string> = {
  日本: "にほん", 日本人: "にほんじん", 大勢: "おおぜい", 間: "あいだ", この間: "このあいだ", その間: "そのあいだ", 他: "ほか",
  金: "かね", 角: "かど", 奴: "やつ", 毛: "け", 正しく: "ただしく", 守り: "まもり", 台詞: "せりふ", 柵: "さく", 明後日: "あさって", 茄子: "なす",
  夜中: "よなか", 笑: "わら", 罰: "ばつ", 局: "きょく", 蓮: "はす", 琴: "こと", 分別: "ぶんべつ",
};

// Words that are read differently next to certain others: dictionary form, where (_ is the word itself), what to replace, by what.
const SAID_WHERE: [l: string, where: RegExp, from: string | RegExp, to: string][] = [
  ["何", /_[だでとなの]/, "なに", "なん"], // 何ですか, but 何を is なに
  ["風", /(な|いう)_/, "かぜ", "ふう"], // こんな風に
  ["後", /(^|[ただの、。])_/, /.+/, "あと"], // 食べた後, but 一年後 is ご
  ["米", /お_|(?<![日英])_[はがをのもで]/, /.+/, "こめ"], // rice; else the USA: 米軍, 日米の
  ["大分", /_(?![県市駅はがのにでとへ])/, /.+/, "だいぶ"], // 大分良くなった; else the city Ōita
  ["方", /[こそ]の_(?!が)/, "ほう", "かた"], // この方は先生です: a person
  ["描く", /_/, "えが", "か"],
  ["空く", /腹[がもは]?_/, "あ", "す"], // お腹空いた
  ["開く", /[がも]_(?!れ)/, "ひら", "あ"], // ドアが開いた, but 本を開いた
  ["被る", /(?<!(損害|被害|迷惑|影響|恩恵)を)_/, "こうむ", "かぶ"], // 帽子を被る
  ["辛い", /[食味麺鍋]|辛子|カレー|ラーメン|キムチ|ソース|スパイス/, "つら", "から"], // spicy; else painful
];

/** The tokens of one line -> its words. */
export const toWords = (tokens: Token[]): Word[] =>
  tokens.map((t, i) => {
    const w = toWord(t);
    // 森 is a name before さん or a first name, and a forest elsewhere.
    if (t.pos_detail_1 === "固有名詞" && [t, tokens[i - 1], tokens[i + 1]].filter((x) => x?.pos_detail_2 === "人名").length > 1) w.p = "人名";
    else if (t.pos_detail_1 !== "接尾") w.r = SAID[w.s] ?? w.r; // endings are fine: 三年間 is …かん
    const text = (some: Token[]) => some.map((x) => x.surface_form).join("");
    const line = `${text(tokens.slice(0, i))}_${text(tokens.slice(i + 1))}`;
    for (const [l, where, from, to] of SAID_WHERE) if (w.l === l && where.test(line)) w.r = w.r.replace(from, to);
    return w;
  });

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
  senses: string[][]; // each is a list of English words for the same thing
  n: number; // how many words of the line it covers: the tokenizer cuts 神回 in two
}

/** Which of the 256 dictionary files holds a word. build-words.mjs and the lookup must agree on it. */
export const wordShard = (key: string): number => toHiragana(key).codePointAt(0)! % 256;

// Common words that the ranking below gets wrong or can't find: what to look up first instead. Add to it when users report one.
const INSTEAD: Record<string, string> = {
  だれ: "誰", もの: "物", つく: "付く", に関する: "関する", を通じて: "通じて", 正しく: "正しい", 意外と: "意外",
  熱す: "熱する",
};

// Common words whose usual meaning isn't the dictionary's first one (肉: "flesh"), or has only a long text there. This is
// shown first instead. At most 20 letters. Add to it when users report a word.
export const USUAL: Record<string, string> = {
  凄い: "amazing", すごい: "amazing", 酷い: "terrible", ひどい: "terrible", 美味しい: "delicious", 美味い: "delicious", 旨い: "delicious",
  為: "for, because of", ため: "for, because of", 間: "between, during", 後: "after, later", 先: "ahead, first", 周り: "around", 他: "other",
  別: "another, separate", 問題: "problem", 心: "heart, mind", 言葉: "word, language", 相手: "other party", 敵: "enemy", 連中: "those guys",
  大丈夫: "all right", 無理: "impossible", 早い: "early, quick", 大変: "difficult, very", 楽: "easy, comfortable", 平気: "fine, not bothered",
  最低: "worst, lowest", 失礼: "rude", 不思議: "strange, mysterious", 微妙: "subtle, so-so", 変態: "pervert", 懐かしい: "nostalgic",
  苦手: "bad at", 得意: "good at", 正直: "honestly", 結構: "quite", 全く: "completely", 相当: "considerable", 実は: "actually",
  必ず: "without fail", 急に: "suddenly", 突然: "suddenly", 一緒: "together", 改めて: "again", 何とか: "somehow", 一旦: "once, for now", 今度: "next time",
  今更: "too late now", 御: "(polite prefix)", 下さる: "please", 肉: "meat", 土産: "souvenir, gift", 携帯: "mobile phone", 弾: "bullet",
  核: "core, nucleus", 曲: "song, tune", 商品: "product, goods", 特典: "bonus", 会場: "venue", 上司: "boss", 主人: "husband, master",
  監督: "director", 風邪: "a cold", 格好: "look, appearance", 調子: "condition", 余裕: "room to spare", 役割: "role", 予算: "budget",
  年金: "pension", 課題: "issue, task", 責任: "responsibility", 苦労: "hardship", 被害: "damage", 感動: "being moved",
  緊張: "tension, nerves", 納得: "being convinced", 楽しみ: "joy, anticipation", 差別: "discrimination", 指示: "instructions",
  評価: "evaluation", 解決: "solution", 対応: "handling, response", 実施: "carrying out", 中止: "cancellation", 採用: "adoption, hiring",
  勤務: "work, duty", 訪問: "visit", 運転: "driving", 治療: "treatment", 回復: "recovery", 整形: "plastic surgery", 保管: "storage",
  通信: "communication", 共有: "sharing", 設定: "setting", 更新: "update, renewal", 検索: "search", 登録: "signing up", 限定: "limited",
  企画: "plan, project", 公開: "making public", 披露: "showing", 登場: "appearance", 応援: "support", 大会: "tournament",
  勝負: "contest", 攻略: "strategy", 課金: "paying in a game", 了解: "understood, OK", ご覧: "please look", 撮影: "filming",
  再生: "playback", 配信: "streaming", 投稿: "post", 実況: "live commentary", 撮る: "to photograph, film", 描く: "to draw",
  焼く: "to grill, bake", 渡す: "to hand over", 差し上げる: "to give", 任せる: "to leave to someone", 合う: "to fit, match",
  出る: "to come out, leave", 空く: "to be empty, free", 休む: "to rest, be absent", 迷う: "to be undecided", 倒す: "to defeat",
  超える: "to exceed", 曲がる: "to bend, turn", 込める: "to put into", 過ごす: "to spend time", 浴びる: "to bathe in",
  頑張る: "to do one's best", 盛り上がる: "to get excited", 視聴: "watching, viewing", よろしくお願いします: "please, thank you",
  皆さん: "everyone", 誰も: "nobody, everyone", この方: "this person / way", 彼女: "she, girlfriend", 付き合う: "to date, accompany",
  力: "power, strength", 欲しい: "to want", 違う: "to differ, be wrong", 許す: "to forgive, allow", 戦う: "to fight",
  切れる: "to run out, break", 組む: "to team up, assemble", 優れる: "to be excellent", 訴える: "to appeal, to sue", 荒れる: "to get rough",
  眠れる: "to be able to sleep", 伸ばす: "to stretch, extend", 濃い: "strong, thick, dark", 熱: "heat, fever", 全身: "whole body",
  気配: "sign, presence", 桜: "cherry blossom", 屋台: "food stall", 生地: "dough, fabric", 回復薬: "healing medicine", お笑い: "comedy",
  制作: "making, production", 提出: "handing in", 搭載: "equipped with", 上位: "higher rank, top", 性能: "performance",
  向上: "improvement", 音質: "sound quality", 投げ銭: "tip, donation", 罰ゲーム: "penalty, forfeit", 方: "side, way, direction",
  当たる: "to hit, be correct", 自分: "oneself, myself", 優しい: "kind, gentle", 前髪: "bangs, fringe", 両替: "money exchange",
  現地: "local, on site", 料理: "cooking, dish", 犯人: "culprit", 無口: "not talkative", 憧れる: "to admire, long for",
  合宿: "training camp", 成績: "grades, results", 給食: "school lunch", 焦る: "to panic, rush", 叶える: "to make come true",
  分かれる: "to be divided", 流行: "trend, fashion", 呼ぶ: "to call, invite", 溜まる: "to pile up", 片付ける: "to tidy up",
  餌: "animal food, bait", 飼い主: "pet owner", 巻き込む: "to drag into", 収める: "to put in, achieve", 声優: "voice actor", 漫画: "manga, comic",
  舞台裏: "behind the scenes", 載る: "to appear in print", 衣: "clothes, batter", 汁: "soup, juice", 具材: "ingredients",
  当選者: "winner, elected", 仕掛ける: "to set up, launch", 炎上: "fire, online outrage", 貯金: "savings", 売り上げ: "sales",
  取引先: "business partner", 打ち合わせ: "meeting", 履歴書: "résumé, CV", 頃: "time, around", 懲役: "prison sentence",
  判決: "verdict, ruling", 議論: "discussion, debate", 数字: "number, digit",
};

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
  // run of tokens with an entry wins. One that ends in a particle, た or だ is a coincidence: 来+た isn't "all right".
  const runs: [text: string, said: string, n: number][] = [];
  for (let j = Math.min(i + 4, words.length - 1); j > i; j--) {
    const last = words[j]!;
    const head = words.slice(i, j).map((w) => w.s).join("");
    const nobody = last.s === "も" && /^(誰|何|何度|何回|一度|一人)$/.test(head); // the exception: 誰も, 何度も
    if ((last.p === "助詞" && !nobody) || last.p === "記号" || /^(た|だ|だろ|だっ)$/.test(last.s)) continue;
    const said = words.slice(i, j + 1).map((w) => w.r || toHiragana(w.s)).join("");
    // As a verb before as a noun: 気を付け+て is from 気を付ける, not the command "attention!", and 説明+し isn't 説明し.
    // 寝+ず isn't 寝ぬ, an old word.
    const forms = last.p !== "動詞" ? [last.s, last.l === "ぬ" ? last.s : last.l] : last.l === "する" ? [last.l] : [last.l, last.s];
    for (const form of forms) runs.push([head + form, said, j - i + 1]);
  }
  const plain = l.replace(/([えけげせてねべめれ])る$/, (_, e: string) => PLAIN[e]!);

  // One pass over the file, keeping only the rows of the texts we may ask for.
  const texts = [INSTEAD[l] ?? l, l, s, plain, ...runs.map(([text]) => text)];
  const near = new Map<string, string[][]>(texts.map((key) => [toHiragana(key), []]));
  for (const row of rows) {
    const cells = row.split("\t");
    for (const key of new Set([cells[0]!, ...(cells[1] ?? "").split("|")].map(toHiragana))) near.get(key)?.push(cells);
  }

  const find = (key: string, said: string, n = 1): Entry[] => {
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
        100 * +(toHiragana(reading) === said) + // 奴 as やつ isn't the old word やつこ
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
        const entry = { id, w, r: reading, senses: senses.map((x) => x.split("¦").slice(1)), n };
        hits.set(id, { score, exact, common, inKana, entry });
      }
    }
    return [...hits.values()]
      .sort((a, b) => b.score - a.score)
      .filter((h) =>
        n > 1
          ? h.exact && (h.inKana || h.entry.w === key) // spelled as it normally is: し+てい isn't 指定
          : h.exact || h.common || h.inKana, // ヤバ isn't 矢場, a rare word that only sounds the same
      )
      .filter((h, place) => place === 0 || h.common) // rare alternatives are clutter
      .map((h) => h.entry);
  };

  const run = runs.map(([text, said, n]) => find(text, said, n)).find((found) => found.length) ?? [];
  const own = INSTEAD[l] ? find(INSTEAD[l], r || toHiragana(s)) : [];
  own.push(...find(l, l === "来る" ? "くる" : r || toHiragana(l))); // 来る is the one verb whose kanji changes its reading
  if (!own.length) own.push(...find(plain, r));
  // kuromoji calls 推し a form of 推す, but it's also a noun with its own entry.
  const noun = s !== l && s.length > 1 ? find(s, r).filter((e) => toHiragana(e.r) === r) : [];
  const all = [...run, ...own, ...noun];
  const shown = all.filter((e, n) => all.findIndex((x) => x.id === e.id) === n).slice(0, 3);

  const best = shown[0], usual = best && USUAL[best.w || best.r];
  if (usual) best.senses = [[usual], ...best.senses.filter((meanings) => meanings.join() !== usual)];
  return shown;
}

/** A word as the learner sees it: one token, or several that the dictionary knows as one word. */
export interface Unit extends Word {
  entries: Entry[]; // what a click shows, best first
}

/**
 * Joins what the tokenizer cut up (洗濯+物), so that a word has one meaning and one mark. found: the entries of each word.
 * Only words with kanji: joined kana is often a coincidence (しまっ+たら isn't "darn it!").
 */
export function units(words: Word[], found: Entry[][]): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < words.length; ) {
    const word = words[i]!, entries = found[i] ?? [], best = entries[0];
    const tokens = words.slice(i, i + (best?.n ?? 1)), last = tokens.at(-1)!;
    const s = tokens.map((w) => w.s).join("");
    if (!best || tokens.length === 1 || !KANJI.test(s)) {
      out.push({ ...word, entries });
      i++;
      continue;
    }
    // The dictionary knows how the whole is read (一人 is ひとり, 間が抜ける is まがぬける); only the ending can differ here
    // (間が抜けた). The tokenizer knows the two words whose kanji changes its reading (来る: 来た; 良い: 良かった).
    let same = 0;
    while (same < s.length && s[same] === best.w[same]) same++;
    const r = /^(来る|良い)$/.test(last.l)
      ? tokens.map((w) => w.r || w.s).join("")
      : best.r.slice(0, best.r.length - best.w.length + same) + s.slice(same);
    out.push({ s, r: toHiragana(r), l: s.slice(0, -last.s.length) + last.l, p: word.p, num: false, entries });
    i += tokens.length;
  }
  return out;
}

/**
 * What stands under a hard word: its first meaning of at most 20 letters. Notes behind a meaning are left out. Those in
 * front belong to it ("(dead) body", "(not) at all"), so they go only if it's too long otherwise ("(husked grains of) rice").
 * Nothing for people's names: 森さん isn't "forest".
 */
export function shortMeaning({ s, p, entries }: Unit): string {
  // Kana words aren't joined, so the しまっ of しまったら shows its own meaning, not "darn it!".
  const best = (KANJI.test(s) ? undefined : entries.find((e) => e.n === 1)) ?? entries[0];
  if (p === "人名" || !best) return "";
  const meanings = best.senses[0]!.map((m) => m.replace(/ \((?:[^()]|\([^()]*\))*\)/g, ""));
  const inFront = /^\(([^()]*)\) /;
  return meanings.map((m) => m.replace(inFront, "$1 ")).find((m) => m.length <= 20) ?? meanings[0]!.replace(inFront, "");
}

/** kanji -> JLPT level: 5 is N5 (easiest) … 1 is N1. */
export type KanjiLevels = Map<string, number>;

export function kanjiLevels(lists: Record<string, string>): KanjiLevels {
  const levels: KanjiLevels = new Map();
  for (const n of [5, 4, 3, 2, 1]) for (const k of lists[`N${n}`] ?? "") levels.set(k, n);
  return levels;
}

/** Kanji of each level, for asking learners what they can read. */
export const SAMPLES: Record<number, string> = { 5: "雨友休", 4: "妹旅漢", 3: "猫忙怒", 2: "湿濃複", 1: "慎憧嘆" };

/** level: the learner reads kanji of JLPT N{level} and easier; 6 means none yet. */
export interface Learner {
  level: number;
  known: Set<string>;
  unknown: Set<string>;
}

/** Reading and meaning for words with a kanji above the learner's level; the learner's own marks win. */
export function needsHelp(w: Word, me: Learner, levels: KanjiLevels): boolean {
  if (me.known.has(w.l)) return false;
  if (me.unknown.has(w.l)) return true;
  // shortcut: goes by kanji, so 人気 counts as easy. Go by a word list with levels when learners ask for help with such words.
  // Kanji on no JLPT list count as level 0 (hardest). 々 only repeats the kanji before it.
  return !!w.r && !w.num && [...w.s].some((c) => c !== "々" && KANJI.test(c) && (levels.get(c) ?? 0) < me.level);
}

/** Flips what the learner sees of a word: help shown -> known; hidden -> unknown. */
export function toggleMark(w: Word, me: Learner, levels: KanjiLevels): void {
  const shown = needsHelp(w, me, levels);
  me.known.delete(w.l);
  me.unknown.delete(w.l);
  (shown ? me.known : me.unknown).add(w.l);
}

/** Which reading goes over which kanji: (目を覚まし, めをさまし) -> 目 め, を, 覚 さ, まし. */
export function furigana(s: string, r: string): [text: string, reading: string][] {
  const pieces = s.match(/[\p{Script=Hiragana}\p{Script=Katakana}ー]+|[^\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu) ?? [];
  const fit = r.match(new RegExp(`^${pieces.map((p) => (KANA.test(p) ? `(${toHiragana(p)})` : "(.+?)")).join("")}$`));
  return fit ? pieces.map((p, i) => [p, KANA.test(p) ? "" : fit[i + 1]!]) : [[s, r]];
}
