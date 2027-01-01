// Pure logic: no DOM, no chrome APIs, so everything here is unit-tested.

export interface Line {
  start: number; // seconds
  end: number;
  text: string;
  at?: number[]; // when each letter is said, spaces not counted. Only automatic captions know it.
  begins?: number[]; // when each sentence that starts in this line does, in automatic captions
  madeUp?: number[]; // times in it that YouTube made up
  sound?: true; // [音楽] or [拍手] in automatic captions: it has a row of its own, and nobody says it
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: { utf8?: string; tOffsetMs?: number }[]; // in automatic captions one per word, with its time
}

const letters = (s: string): number => s.replace(/\s/g, "").length;

/**
 * The id of the video at this address. A link to a live stream, or to its recording later, is /live/ID. Clips and a channel's
 * /@name/live don't say it: there it's the one the player has.
 * shortcut: straight from a video to a clip, a line of that video can stay for half a second; hide it if anyone notices.
 */
export const videoAt = ({ search, pathname }: { search: string; pathname: string }, playing?: string | null): string | undefined =>
  new URLSearchParams(search).get("v") ?? pathname.match(/^\/live\/([^/]+)/)?.[1] ?? (/^\/clip\/|.\/live\/?$/.test(pathname) ? playing : null) ?? undefined;

/** Which track a caption file belongs to, from its address. A video can have several in Japanese: automatic ones, and by its creator. */
export const trackAt = (address: string): string => {
  const p = new URL(address, "https://www.youtube.com").searchParams;
  return ["v", "lang", "kind", "name"].map((key) => p.get(key) ?? "").join(" ");
};

/** When each letter is said, in a text that starts and ends then. A letter takes 0.2 s at most: what's left is a pause. */
function spread(text: string, from: number, to: number, most = 0.2): number[] {
  const n = letters(text), each = Math.min(most, Math.max(0, to - from) / n);
  return Array.from({ length: n }, (_, j) => from + j * each);
}

const SOUND = /^\[[^\]]*\]$/;

/**
 * Some automatic captions have no word times, and two lines in a row, broken anywhere: "…今日なん\nですけど…". Each line gets a
 * row of its own. YouTube does say when the second one starts: that's when the row before goes. And if nobody speaks, a row
 * goes 3 s after its last word started, or 2 s after [音楽] did.
 */
function lineByLine(row: Line, i: number, rows: Line[]): Line[] {
  const { start, end } = row, next = rows[i + 1]?.start ?? Infinity, pause = end < next;
  if (row.at || SOUND.test(row.text)) return [row];
  const text = row.text.replace(/(\[[^\]]*\])([。、]+)/g, "$2$1"); // 着きます[音楽]。
  const [a = "", b = ""] = text.split(/\n(.*)/s), sound = pause && SOUND.test(b), known = sound ? end - 2.02 : rows[i - 1]?.end ?? 0;
  const said = pause ? Math.min(next, Math.max(end - (sound ? 2 : 2.5), start + 0.13 * letters(text))) : next; // at least 0.13 s a letter: a long text can have one single time
  const second = !b ? said : known > start && known < said ? known : start + ((said - start) * letters(a)) / letters(text);
  const last = { ...row, start: b ? second : start, end: Math.max(end, said), text: b || a };
  return [...(b ? [{ ...row, start, end: second, text: a, at: spread(a, start, second) }] : []), { ...last, at: spread(last.text, last.start, said, pause ? Infinity : 0.2) }];
}

/**
 * After a pause, YouTube often doesn't know when a word starts, and then says exactly 1000 ms before the next one. Compared
 * with the sound of 8 videos, nobody speaks there yet: the voice comes with that next word, or even later.
 */
const isMadeUp = (word: { from: number }, i: number, all: { from: number }[]): boolean =>
  !!all[i + 1] && all[i + 1]!.from - word.from === 1000;

/**
 * YouTube json3 captions -> lines. Drops empty and newline-only events. Throws on non-JSON.
 * Automatic rows roll up: one still shows while the next is spoken, so here it ends there. Music that lasts comes as many rows.
 */
export function parseJson3(json: string, auto = false): Line[] {
  const events: Json3Event[] = JSON.parse(json).events ?? [];
  // Styled captions are padded with characters that nobody sees, and one inside a word would cut it in two.
  const words = events.map((ev) => (ev.segs ?? []).map((s) => ({ text: String(s.utf8 ?? "").replace(/[\u00ad\u200b\u200e\u200f\u2060\ufeff]/g, ""), from: (ev.tStartMs ?? 0) + (s.tOffsetMs ?? 0) })));
  const said = auto && events.some((ev) => ev.segs?.some((s) => s.tOffsetMs)) ? words.flat().filter((w) => w.text.trim()) : [];
  const unsure = new Set(said.filter(isMadeUp));
  const rows = events.map((ev, n): Line => {
    const segs = words[n]!.map((w) => ({ ...w, from: w.from / 1000 })), madeUp = segs.flatMap((s, i) => (unsure.has(words[n]![i]!) ? s.from : []));
    const start = (ev.tStartMs ?? 0) / 1000, end = start + (ev.dDurationMs ?? 0) / 1000;
    const at = segs.some((s) => s.from > start) && segs.flatMap(({ text, from }, i) => spread(text, from, segs[i + 1]?.from ?? end));
    return { start, end, text: segs.map((s) => s.text).join("").trim(), ...(at && { at }), ...(madeUp.length && { madeUp }) };
  }).filter((row) => row.text);
  const lines: Line[] = [];
  for (const row of auto ? rows.flatMap(lineByLine) : rows) {
    const { start, end } = row, text = row.text.replace(/\n/g, " "), before = lines.at(-1);
    if (auto && before) before.end = Math.min(before.end, start);
    if (auto && SOUND.test(text)) {
      if (before?.sound && before.text === text && start - before.end < 1.5) before.end = end;
      else lines.push({ start, end, text, sound: true });
    } else if (!auto && before?.start === start) { // two speakers at once, in two captions
      if (before.text !== text) before.text += ` ${text}`;
      before.end = Math.max(before.end, end);
    } else lines.push({ ...row, text });
  }
  return lines;
}

/**
 * The lines on screen at time t, the newest first and two at most: what's said now, and for a second more the line that stood
 * there when it began. Else a short line goes before anyone has read it, and a line that starts too early hides the last word
 * before it. A jump doesn't bring back the line before, only one that's still said: automatic lines overlap by up to 0.3 s.
 */
export function linesAt<T extends Line>(lines: T[], t: number, there: T[]): T[] {
  const line = lines.filter((l) => l.start <= t && t < l.end).at(-1);
  if (!line) return [];
  const old = lines.slice(0, lines.indexOf(line)).filter((l) => l.end - t > (there.includes(l) && !l.sound ? -1 : 0.5)).sort((a, b) => a.end - b.end).at(-1);
  return old ? [line, old] : [line];
}

/** The space behind a sentence, but not behind "Mr.", nor in "The card is... yeah." */
const SENTENCE_END = /(?<=[.!?…]["”')]*)(?<!\b(?:Mrs?|Ms|Dr|vs)\.)(?!(?<=\.\.|…)\s+[a-z])\s+/;

/**
 * YouTube's English for automatic captions -> whole sentences, with the time of each letter. It's good English, but it comes
 * in pieces that break anywhere: "what I usually ride", ".  Well", ", compared to this [music]".
 */
export function wholeEnglish(rows: Line[]): Line[] {
  const at: number[] = [];
  let all = "", n = 0;
  rows.forEach((row) => {
    const text = row.text.replace(/\[[^\]_]*\]/g, (sound) => "\0".repeat(letters(sound))); // [__] stays: a word that YouTube blanks
    text.replace(/\s/g, "").split("").forEach((c, j) => {
      if (c === "\0") return;
      const mark = /[.,!?…;:)]/.test(c) && at.length; // can come much later than its word, but nobody says it
      at.push(mark ? at.at(-1)! : row.at?.[j] ?? row.start);
    });
    all += ` ${text.replaceAll("\0", " ")}`;
  });
  const said = all.replace(/\s+(?=[.,!?…;:)])/g, "").replace(/\s+/g, " ").trim().split(SENTENCE_END).filter(Boolean).map((text) => {
    const times = at.slice(n, (n += letters(text)));
    return { start: times[0]!, end: times.at(-1)!, text, at: times };
  });
  return [...rows.filter((row) => row.sound), ...said.flatMap((e) => inTwoRows(e, (text) => text.length <= 500))]; // for English without full stops
}

/** A sentence that needs more than two rows goes on in the next part: near its middle, and best where a new clause starts. */
export function inTwoRows(e: Line, fits: (text: string) => boolean): Line[] {
  const words = e.text.split(" ");
  if (!e.at || words.length < 2 || fits(e.text)) return [e];
  let best = 1, top = -Infinity, before = 0; // letters
  words.slice(0, -1).forEach((word, i) => {
    before += word.length + 1;
    const comma = /[,;:—]$/.test(word), link = /^(and|but|so|or|because|since|which|when|while|if|though|although)$/i.test(words[i + 1]!);
    const score = (comma ? 4 : 0) + (comma && link ? 2 : 0) - 16 * Math.abs(before / e.text.length - 0.5);
    if (score > top) [best, top] = [i + 1, score];
  });
  const n = letters(words.slice(0, best).join(""));
  return [{ words: words.slice(0, best), at: e.at.slice(0, n) }, { words: words.slice(best), at: e.at.slice(n) }]
    .flatMap(({ words, at }) => inTwoRows({ start: at[0]!, end: at.at(-1)!, text: words.join(" "), at }, fits));
}

/**
 * The English sentences of each Japanese one, from when they start. YouTube translates each by itself, so both lists run in the
 * same order, but an English one often starts too early. A pair costs the seconds between its two starts, a sentence that stays
 * alone costs 3. Such an English one goes to the Japanese before it, and a Japanese one gets the English before it.
 */
function pairs(jp: number[], en: Line[]): Line[][] {
  const alone = 3, cost = Array.from({ length: jp.length + 1 }, (_, i) => Array.from({ length: en.length + 1 }, (_, j) => alone * (i + j)));
  const pair = (i: number, j: number) => cost[i - 1]![j - 1]! + Math.abs(jp[i - 1]! - en[j - 1]!.start);
  for (let i = 1; i <= jp.length; i++) for (let j = 1; j <= en.length; j++) cost[i]![j] = Math.min(pair(i, j), cost[i - 1]![j]! + alone, cost[i]![j - 1]! + alone);
  const out: Line[][] = jp.map(() => []);
  for (let i = jp.length, j = en.length; i && j; ) {
    if (cost[i]![j] === pair(i, j)) out[--i]!.push(en[--j]!);
    else if (cost[i]![j] === cost[i]![j - 1]! + alone) out[i - 1]!.push(en[--j]!);
    else out[--i]!.push(en[j - 1]!);
  }
  return out;
}

/**
 * The English for one of the Japanese lines: in automatic captions that of each sentence in it, and under a creator's captions,
 * which are translated one by one, all that's said meanwhile. Has such a caption as many sentences as there are Japanese lines
 * meanwhile, then each line gets its own. Else English goes to the line that is said in the middle of it and to those it fills
 * more than half of, and a line without any shows what it shares most time with. If all of it needs more than two rows, what it
 * shares least time with is left out. [Music] only ever belongs to [音楽].
 */
export function englishFor(line: Line, lines: Line[], english: Line[], fits = (_text: string) => true): string {
  const shared = (e: Line, l = line) => (e.sound === l.sound ? Math.min(e.end, l.end) - Math.max(e.start, l.start) : 0); // seconds
  let says = [english.filter((e) => shared(e) > 0)];
  if (line.begins) {
    const near = (l: Line) => !l.sound && Math.abs(l.start - line.start) < 60;
    const jp = lines.filter(near).flatMap((l) => l.begins ?? []).slice(0, 300); // a video has about 30. A broken file can have thousands, and pairs() takes its time squared.
    // the sentences that begin in the line, and the one that goes on from the line before
    const inside = pairs(jp, english.filter(near)).filter((_, i) => line.begins!.includes(jp[i]!) || (jp[i]! < line.start && !(jp[i + 1]! <= line.start)));
    const told = new Set<Line>(); // two of them can have the same English
    if (inside.length) says = inside.map((es) => es.filter((e) => !told.has(e) && told.add(e)));
  }
  const own = says.flatMap((es) => {
    const all = es.flatMap((e) => inTwoRows(e, fits)).sort((a, b) => a.start - b.start);
    const hit = all.flatMap((e) => {
      const parts = lines.filter((l) => shared(e, l) > 0), texts = e.text.split(SENTENCE_END), middle = (e.start + e.end) / 2;
      if (texts.length > 1 && texts.length === parts.length) return { ...e, text: texts[parts.indexOf(line)]! };
      return (line.start <= middle && middle < line.end) || shared(e) > (line.end - line.start) / 2 ? e : [];
    });
    return hit.length ? hit : all.sort((a, b) => shared(b) - shared(a)).slice(0, 1);
  });
  const text = () => own.map((e) => e.text).join(" ");
  while (own.length > 1 && !fits(text())) own.splice(own.indexOf(own.reduce((a, b) => (shared(b) < shared(a) ? b : a))), 1);
  return text();
}

/** Where to go to hear the sentence at time t again (0), the one before it (-1) or the next (1). In a pause or music it's the last one said. */
export function jumpTo(lines: Line[], t: number, by: number): number | undefined {
  const starts = [...new Set(lines.filter((l) => !l.sound).map((l) => l.start))]; // two captions can start together
  return starts[Math.max(0, starts.filter((s) => s <= t).length - 1 + by)];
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
  l: string; // dictionary form: marks are kept per dictionary form, so 行っ and 行きます share one. In a unit: see markOf
  p: string; // part of speech, as kuromoji names it; "人名" for people's names, "名" for what may be one, "副詞化" for the に of 非常に
  num: boolean; // number or counter: read one by one (一人 as いち + にん, not ひとり), so its reading isn't shown
  aux: boolean; // a name, an ending or a helper verb (食べて+いる): no word to learn if it's in kana
  name?: string; // what kind of name it probably is: "a place name"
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
  pos_detail_3?: string;
  conjugated_form?: string;
  part?: boolean; // it goes on from the token before it: ビュー in パノラミックビュー
}

/**
 * The tokens of a caption line. Some creators' line breaks, spaces by now, cut a word in two (判 明): such a gap goes
 * if a word with kanji closes it and the line gets fewer words, or no more and kana follow (思 って). 今日 本を stays.
 */
export function tokensOf(line: string, tokenize: (text: string) => Token[]): Token[] {
  let tokens = tokenize(line);
  for (const { index: at } of [...line.matchAll(/(?<=[\p{Script=Han}ぁ-んー]) (?=[\p{Script=Han}ぁ-ん])/gu)].reverse()) {
    const closed = line.slice(0, at) + line.slice(at + 1), joined = tokenize(closed);
    let end = 0;
    const word = joined.find((t) => (end += t.surface_form.length) > at)!.surface_form;
    if (end - word.length < at && KANJI.test(word) && joined.length < tokens.length - (KANJI.test(closed[at]!) ? 1 : 0)) [line, tokens] = [closed, joined];
  }
  return tokens;
}

/** 1つ -> １つ, "one": both dictionaries know these words only with a wide digit, and YouTube writes the others. Not in 21つ. */
const wide = (s: string): string => s.replace(/(?<![\d０-９][.,]?)[1-9](?=つ)/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

/**
 * パノラミックビュー -> パノラミック, ビュー: the fewest known words that make up a katakana word nobody knows as a whole. They have
 * 3 letters at least, and one of them 4: of those with only 3 each, a quarter was nonsense (プリン+ストン for Princeton).
 */
function pieces(s: string, known: Set<string>): string[] {
  if (/([ァ-ヶ])\1\1/.test(s)) return [s]; // ウフフフフッ
  const best: (string[] | undefined)[] = [[]]; // the pieces of its first 0, 1, 2… letters
  for (let to = 3; to <= s.length; to++) {
    for (let from = Math.max(0, to - 25); from <= to - 3; from++) {
      const before = best[from], word = s.slice(from, to);
      if (before && before.length + 1 < (best[to]?.length ?? Infinity) && known.has(word)) best[to] = [...before, word];
    }
  }
  return best[s.length]?.some((word) => word.length > 3) ? best[s.length]! : [s];
}

/** ぐ, だ, ぐ, だ -> ぐだぐだ: the longest known word that starts with a letter of hiragana the tokenizer can't place. */
function join(tokens: Token[], known: Set<string>): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let word = tokens[i]!;
    if (word.basic_form === "*" && /^[ぁ-ん]$/.test(word.surface_form)) {
      let s = word.surface_form;
      for (let j = i + 1; j < tokens.length && s.length < 12; j++) {
        s += tokens[j]!.surface_form;
        if (known.has(s)) [word, i] = [{ ...word, surface_form: s }, j];
      }
    }
    out.push(word);
  }
  return out;
}

/**
 * The tokenizer, with help where it can't read. It loses the letters behind two emoji: 🇯🇵日本の旅 is 🇯🇵の旅 to it. So it gets a ・
 * for everything that JavaScript counts as two letters, emoji and rare kanji, and a wide digit in 1つ, and its tokens get the
 * line's own letters back. Katakana that it doesn't know is one token to it, however long, often with a ー or ・ that isn't
 * part of the word. It's cut into words here.
 * known: all words in kana that the dictionary has.
 */
export const reader = (tokenize: (text: string) => Token[], known = new Set<string>()) => (text: string): Token[] => {
  const all = [...text], plain = wide(all.map((c) => (c.length > 1 ? "・" : c)).join(""));
  let at = 0;
  const tokens = tokenize(plain).flatMap((t) => {
    const s = all.slice(at, (at += t.surface_form.length)).join("");
    if (t.basic_form === "*" && /^[ァ-ヶー・]+$/.test(s)) {
      const words = s.split(/(^[ー・]+|・+$)/).filter(Boolean).flatMap((word) => pieces(word, known));
      return words.map((word, i) => (i ? { ...t, surface_form: word, part: true } : { ...t, surface_form: word }));
    }
    return s === t.surface_form ? t : { ...t, surface_form: s, basic_form: t.surface_form.includes("・") ? s : t.basic_form };
  });
  return join(tokens, known);
};

// Without 組織, a company or a group: about half of those are something else.
const NAME_KINDS: Record<string, string> = { 姓: "a family name", 名: "a first name", 人名: "a person's name", 地域: "a place name" };

/** What kind of name token i is. The ending behind it knows better than the name itself: さん and 氏 follow people, 市 and 県 places. */
function nameKind({ pos_detail_1, pos_detail_2, pos_detail_3 = "", basic_form, surface_form }: Token, next?: Token): string | undefined {
  if (pos_detail_1 !== "固有名詞" || basic_form === "*" || surface_form.length < 2) return; // "*": a guess. And one kanji is often half a name
  const ending = next?.pos_detail_1 === "接尾" && next.pos_detail_2 !== pos_detail_2 ? NAME_KINDS[next.pos_detail_2] : undefined;
  return ending ?? NAME_KINDS[pos_detail_3] ?? NAME_KINDS[pos_detail_2];
}

/** kuromoji token -> Word. Its "*" means "no value". */
export function toWord(t: Token): Word {
  const s = t.surface_form;
  const l = t.basic_form && t.basic_form !== "*" ? t.basic_form : s;
  return {
    s,
    r: (KANJI.test(s) || /^[1-9１-９]つ/.test(s)) && KANA.test(t.reading ?? "") ? toHiragana(t.reading!) : "",
    l,
    p: t.pos_detail_1 === "副詞化" ? "副詞化" : s === "そう" && t.pos_detail_2 === "助動詞語幹" ? (t.pos_detail_1 === "接尾" ? "高そう" : "高いそう") : t.pos,
    num: t.pos_detail_1 === "数" || t.pos_detail_2 === "助数詞",
    aux: ["固有名詞", "接尾", "非自立"].includes(t.pos_detail_1),
  };
}

// How people say these words, where neither the tokenizer nor the dictionary's first reading has it right.
const SAID: Record<string, string> = {
  日本: "にほん", 大勢: "おおぜい", 間: "あいだ", 他: "ほか",
  金: "かね", 角: "かど", 奴: "やつ", 毛: "け", 正しく: "ただしく", 守り: "まもり", 柵: "さく",
  夜中: "よなか", 笑: "わら", 罰: "ばつ", 局: "きょく", 琴: "こと", 分別: "ぶんべつ", 出口: "でぐち", 若し: "もし",
  木綿: "もめん", 語: "ご", 章: "しょう", 正: "せい", 所為: "せい", 等: "など", 仮名: "かな", 上下: "じょうげ", 和英: "わえい", 悪: "あく",
  貴女: "あなた", 戦: "いくさ", 長: "おさ", 雄: "おす", 疎か: "おろそか", 館: "やかた", 甲: "こう", 獣: "けもの", 行: "ぎょう", 正義: "せいぎ",
  露: "つゆ", 出来物: "できもの", 鋸: "のこぎり", 美: "び", 隙: "すき", 梁: "はり", 明朝: "みょうちょう", 面子: "めんつ", 花道: "はなみち",
  床板: "ゆかいた", 数行: "すうぎょう", 港町: "みなとまち", 片端: "かたはし", 上方: "じょうほう", 柄: "がら", 天日: "てんぴ", 性根: "しょうね",
  干物: "ひもの", 強者: "きょうしゃ", 間中: "あいだじゅう", 城内: "じょうない", 空地: "あきち", 馬上: "ばじょう", 村中: "むらじゅう",
  島中: "しまじゅう", 家中: "いえじゅう", その後: "そのご", その他: "そのた", 灯: "ひ", 真中: "まんなか", 兄妹: "きょうだい",
  出ろ: "でろ", 何分: "なんぷん", 来ら: "こら", 熱そ: "あつそ", 餃子: "ぎょうざ", 未だ: "いまだ", 幅広: "はばひろ",
  集っ: "つどっ", 女: "おんな", 三分: "さんぷん", 三位: "さんい", 百歳: "ひゃくさい",
  顏: "かお", 火傷: "やけど", 金星: "きんせい", 物心: "ものごころ", お家: "おうち", 肋骨: "ろっこつ", 傍: "そば", 値: "あたい", 我: "われ", 一玉: "ひとたま", 河原: "かわら", 北館: "きたかん", 西館: "にしかん", 増毛: "ぞうもう", 完治: "かんち", 何人: "なんにん", 達: "たち", 潜り: "もぐり", 端: "はし",
};

// What stands before 方 when it's a person: チャンネル登録してない方は, 初めての方も. Elsewhere it's a side: 右の方に, 悪い方に.
const WHO =
  "(た|[たてい]る|ない|ある|たい|される|する|なる|れる|[とっ]て?いう|って|詳しい|[欲ほ]しい|[苦上下]手な|好きな|得意な|くださる|下さる|必要な|(不安|心配)な|(希望|初めて|お持ち|ご存[知じ]|お考え|多く|大半|[全す]べて|全て|一般|他|ほか|以外|" +
  "海外|国外|外国人?|地元|メンバー|[頭腰]痛|住民|身内|家族|スタッフ|ファン|お店|視聴者|リスナー|デザイナー|[者師員]|[作専門政]家|[学先校]生|[男女]性|高齢|年配|年寄り|一人暮らし)の)";
// Words that are read differently next to certain others: dictionary form, where (_ is the word itself), what to replace, by what.
// PURE, here and below, keeps a table out of the scripts that don't use it.
const SAID_WHERE: [l: string, where: RegExp, from: string | RegExp, to: string][] = /* @__PURE__ */ (() => [
  ["称える", /_/, "とな", "たた"], // praise. となえる is 唱える.
  ["何", /_[だでとなのて]/, "なに", "なん"], // 何ですか, but 何を is なに
  ["風", /(な|いう|同じ)\s?_/, "かぜ", "ふう"], // こんな風に
  ["後", /(^|[ぁ-ん、。\s…])_/, /.+/, "あと"], // 食べた後, but 一年後 is ご
  ["今", /_(?!シーズン|クール|大会|作|期|学期|世紀|年度|場所|国会|[春夏秋冬季節])/, "こん", "いま"], // 今東京にいます, but 今シーズン
  ["米", /お_|(?<![日英対訪在欧])_([ぁ-ん、。一粒農作粉油袋]|$)/, /.+/, "こめ"], // rice; else the USA: 米軍, 日米の
  ["土", /_(?![日・曜)）])/, "ど", "つち"], // earth; else Saturday
  ["市場", /(魚|朝|朝の|近くの|地元の|港の|町の|街の)_|_[にでへを](行|買|着|来|歩|食|向か|やって)/, "しじょう", "いちば"], // with stalls; else the economy
  ["下", /(条件|制度|法律?|支配|監督|指導|影響|状況|環境|名|合意|契約|政権|保護|管理|方針|協力|前提|旗|両親|先生|師匠)の_/, "した", "もと"], // under a rule or a person
  ["下", /_[だかをがはも]/, "もと", "した"], // この下だ
  ["出", /の_/, "しゅつ", "で"], // 貴族の出
  ["表", /(?<!この|その|[下上左右次]の)_(へ|に(い[るたなま]|出|立|は|現|飛|止|停|車|誰|\s?出)|で(待|遊|立|眠|話|会|寝|騒)|の(顔|世界|通り|道|ドア|入り?口)|か裏|が出|から攻|[とも]?裏)|裏[とかも]_/, "ひょう", "おもて"], // the outside; else a table
  ["実", /_(を言|の(息子|娘|子|兄|弟|姉|妹|父|母|親|家族))/, "み", "じつ"], // the truth; else a fruit
  ["今日", /_では(?!な|あり|ござ)/, /.+/, "こんにち"], // nowadays
  ["一目", /_(?!置|瞭)/, /.+/, "ひとめ"],
  ["一家", /_/, /.+/, "いっか"], // かずや, a name, to the tokenizer
  ["中", /(部屋|学校|会社|店|クラス|顔|頭|服|庭|(?<![カかヶヵ])国|村|島|明日|今年|[1１][日年]|アメリカ|日本|あ?辺り|あたり)_/, "ちゅう", "じゅう"], // all over; else "in the middle of"
  ["中", /(..)\1_は/, "ちゅう", "なか"], // 外はカリカリ中はふわふわ
  ["十分", /_(くらい|ぐらい|ほど|程|間|後|前|以内|おき|ごと|かか|待|歩|休|煮|焼|茹|で着)/, /.+/, "じゅっぷん"], // ten minutes; else "enough"
  ["物", /[ァ-ヶー]_/, "ぶつ", "もの"], // アクション物
  ["柄", /(包丁|ナイフ|傘|刀|斧|鎌|ほうき|スコップ|フライパン)の_/, /.+/, "え"], // a handle; else a pattern
  ["百", /_合/, /.+/, "ゆ"], // 百合, a lily
  ["間", /ぬ_|束の_/, "あいだ", "ま"], // 知らぬ間に
  ["間", /もの_/, "かん", "あいだ"], // 何年もの間
  ["味", /(?<!人間|人情|真実|現実|新鮮|具体)_/, /^み$/, "あじ"], // チョコ味
  ["沢山", /(?<![具子盛り])_/, "だく", "たく"],
  ["大分", /_(?![県市駅はがのにでとへ間・]|行き|発(?!生)|空港)/, /.+/, "だいぶ"], // 大分良くなった; else the city Ōita
  ["方", /[こそあ]の_(?!が)/, "ほう", "かた"], // この方は先生です: a person
  ["方", /(いろんな|(様々|さまざま|色々|いろいろ)な)_/, "ほう", "かた"],
  ["方", new RegExp(`(?<=${WHO})_(は|も|から|と|の|なら|、|向け)|(?<=${WHO})(?<!(の|が)(する|いる|来る|くる|見える))_に`), "ほう", "かた"],
  ["方", /_が(おら|おり|いらっしゃ|い(ます|た|て|れば|る))|_も(おら|おり|いらっしゃ)/, "ほう", "かた"], // 知ってる方がいたら
  ["方", /[うくぐすつぬぶむる]_は/, "ほう", "かた"], // 気になる方は
  ["方", /(ある|[てい]る|たい)_で(?!き)|(て(い|くれ|くださ|下さ)?る|(くださっ|いただい|くれ)た)_\s*$/, "ほう", "かた"], // この動画を見ている方
  ["方", /(?<!より.*)(外国人|お客(さん|様)|視聴者|リスナー|スタッフ|ファン|労働者)の_が(?!.{0,6}(多|少|い[いっ]|良|よ[いかさ]|強|上|高|楽|大|好))/, "ほう", "かた"], // else a comparison
  ["来る", /_(?![\d０-９一二三四五六七八九十])/, "きたる", "くる"], // 来る途中, but 来る五月
  ["日", /(?<![\d０-９一二三四五六七八九十百何数])_([ぁ-ん、。\s]|$)/, /にち|び/, "ひ"],
  ["病", /_に(伏|倒|かか|冒|侵|苦)/, "びょう", "やまい"],
  ["仏", /_([ぁ-ん、。]|$)/, /.+/, "ほとけ"], // Buddha; else France: 仏大統領
  ["振り", /[年月日間]_/, "ふ", "ぶ"], // 十年振り
  ["行", /[\d０-９一二三四五六七八九十何]_/, "こう", "ぎょう"], // 3行目
  ["均", /(100|１００|百)_/, /.+/, "きん"], // 100均
  ["月", /[\d０-９]_/, "つき", "がつ"], // 5月
  ["半月", /_(切|型|形|板|状|を描)/, /.+/, "はんげつ"], // a half-moon; else half a month
  ["的", /(^|[ぁ-ん])_[をにがは]/, "てき", "まと"], // 的に当てる, but 積極的に
  ["額", /(私|俺|僕|彼女?|あなた|君|人|猿|子|母|父|男|女)の_|_に(?!な|達|し|上|のぼ|も|相|応|よ|入|飾|収)|_の(上|汗|傷|しわ|シワ|皺|熱|真ん中)|_を(拭|出|押|こす|付け|撃|合わせ)|_が(うず|痛|広)/, "がく", "ひたい"], // a forehead; else an amount
  ["兄", /_/, /^けい$/, "あに"],
  ["水", /[ぁ-ん、。]_/, "すい", "みず"],
  ["描く", /_(?!れ)/, "えが", "か"],
  ["空く", /(腹|なか|道路?|電車|車内|店内)[がもは]?\s?_/, "あ", "す"], // お腹空いた
  ["次", /(?<![\da-z０-９一二三四五六七八九十])_[ぁ-ん、]/i, "じ", "つぎ"], // ひとまず次の電車, but n次の
  ["開く", /(?<!(を|花|差|シュート|[展宴会]|会議|ページ|パーティー?|傘|心)[^。、]{0,12})(_(?!れ|[ますうき始続]|.{0,4}閉)|[がもは]\s?_(?!れ|.{0,4}閉))/, "ひら", "あ"], // ドアが開いた, but 本を開いた
  ["被る", /(?<!(損害|被害|迷惑|影響|恩恵)を)_/, "こうむ", "かぶ"], // 帽子を被る
  ["抱く", /([感心念意疑問夢望恨憧安満味待怒思想象志情見妬]|憎しみ|恨み|あこがれ|憧れ|思い|想い|疑い)を_/, /^だ/, "いだ"], // a feeling; else a person
  ["抱く", /(?<!([感心念意疑問夢望恨憧安満味待怒思想象志情見妬]|憎しみ|恨み|あこがれ|憧れ|思い|想い|疑い)を)_/, "いだ", "だ"],
  ["脅かす", /(?<!(平和|安全|命|生活|地位|存在|健康|社会|立場|権利)を)_(ない|て|た|な|そう)/, "おびやか", "おどか"], // to startle; else to threaten
  ["捻る", /_/, "ねじ", "ひね"],
  ["汚す", /[名誉面顔聖]を_/, "よご", "けが"],
  ["甘い", /_/, "うま", "あま"],
  ["辛い", /\p{Script=Han}(?<![少辛])[いきしちみりえけげせてねべめれ]_|[見出]_/u, "つら", "づら"], // 使い辛い: hard to use
  ["辛い", /倍_|[食味麺鍋舌水]|料理|辛子|カレー|ラーメン|キムチ|ソース|スープ|スパイス/, "つら", "から"], // spicy; else painful
  ["温い", /_/, "ぬく", "ぬる"],
  ["過ぎる", /_/, "よぎ", "すぎ"],
  ["破れる", /_/, /^われ/, "やぶれ"],
  ["帰す", /(?<![無泡]に)_/, "き", "かえ"],
  ["蒸す", /_/, "ふか", "む"],
  ["弄る", /_/, "いじく", "いじ"],
  ["鶏", /_の?(もも|むね|胸|皮|がら|ガラ|ささみ|から|唐)/, /.+/, "とり"],
  ["美味", /_(すぎ|過ぎ)/, /.+/, "うま"],
  ["堪える", /に_/, /^こ[らた]/, "た"],
  ["懐く", /_/, "いだ", "なつ"],
  ["手強い", /_/, "てづよ", "てごわ"],
  ["格好よい", /_/, /^かっこう/, "かっこ"],
  ["留まる", /(?<![目耳心]に)_/, /^とま/, "とどま"], // to stay; else 目に留まる
  ["弾く", /_(?![出返飛入])/, /^はじき/, "ひき"], // to play the piano; else to flick
  ["主", /(の|[うウ][pｐPＰ])_/, /.+/, "ぬし"], // the owner of something; else the Lord. 主な and 主に are words of their own
  ["主", /(?<!の|[うウ][pｐPＰ])_/, /.+/, "しゅ"],
  ["業", /(なせる|神の|至難の)\s?_/, /.+/, "わざ"],
  ["訳", /_[がもの]?\s?(わか|分か|判)/, "やく", "わけ"], // 訳わかんない
  ["場", /枚_/, "じょう", "ば"], // cards on the table
  ["金", /_[、・と]?銀|銀[、・と]?_/, "かね", "きん"],
  ["種", /(この|その|ある|様々な|さまざまな|多様な|異なる|多くの|全ての|すべての|あらゆる|唯一の|別の|他の|新しい|新たな|絶滅した|既知の|地球上の|どの|各|[\d０-９一二三四五六七八九十百千万])_(?!を[まく植取飛蒔]|が[入残実])|_として|_の(存続|保存|絶滅|多様|違い|起源|特徴|特性|進化|数|間)/, "たね", "しゅ"], // a species; else a seed
  ["家", /さん_/, /.+/, "ち"], // 田中さん家
  ["星", /[ァ-ヶー号]_/, /.+/, "せい"], // クリプトン星
  ["聖", /_[ァ-ヶ]/, /.+/, "せい"], // 聖ニコラス
  ["等", /(貴様|お前|[あこそ]いつ|[奴俺僕我]|子供|あなた|彼女?)_/, /.+/, "ら"], // お前等
  ["空", /(?<![いなのたる]\s?)_(だ|で[すし]|に(し|な[っりるれ]))|_の(スーツケース|状態|とき|時|くせ|[箱瓶缶皿席袋棺器]|ビン|ボトル|カップ|コップ|グラス|部屋|ベッド|財布|バッグ|容器|まま)/, "そら", "から"], // empty; else the sky
  ["側", /(^|[\sがはも])_[にをで]|(?<!どちら|どっち|そちら|両方|他方|反対|向こう)の_(に(い[たなてるま]|居)|から離|を離)/, "がわ", "そば"], // close by; else a side
  ["臭い", /_(は|も|を|に|とか|だけ)|[なのいたる]\s?_(が|で|だ|$)/, "くさ", "にお"], // a smell; else smelly
  ["生", /_(を|は|への|と死)|死と_/, "なま", "せい"], // life; else raw
  ["術", /[るくすむぶうつぐ]_/, "じゅつ", "すべ"], // 知る術がない
  ["人気", /_の[な無]い/, /.+/, "ひとけ"], // no sign of people
  ["縁", /(な|(?<!と|か)の)\s?_/, "えん", "ふち"], // the rim of a cup; else fate
  ["痕", /噛み_/, /.+/, "あと"],
  ["如何", /_(です|でし|でしょ|かな|か?[？?]|$)/, /.+/, "いかが"],
  ["何時", /今は?\s?_/, "いつ", "なんじ"],
  ["三重", /_(?!県|の海)/, "みえ", "さんじゅう"], // triple; else the prefecture
  ["問", /_\s?[\d０-９一二三四五六七八九十]/, /.+/, "もん"], // 問3
  ["付", /(?<![日月\d０-９])_/, "づけ", "つき"], // フード付; else 5日付
  ["辛い", /(わさび|スパイス|カレー|キムチ|唐辛子|ソース|ラーメン|激辛|旨|うま|味|倍)[^。、]{0,8}_さ|_さ(を(増|足|調|加|取り|抑)|が(増|広|選|効)|控え|レベル|と[うコ旨甘]|は(控|マイルド))/, "つら", "から"], // hot food
  ["解く", /(?<!(紐|ひも|ヒモ|帯|結び目|縄|ロープ|荷物?|鎖|髪|ネクタイ)を\s?)_/, "ほど", "と"], // to solve; else to untie
])();

// Names, and words in no dictionary, that the tokenizer cuts up or reads wrong: 文在寅 isn't "sentence", "the country" and
// "tiger", and 李 isn't a plum. They get their reading, but no meaning. Longer ones first.
const NAMES =
  "文むん在じぇ寅いん 李い在じぇ明みょん 尹ゆん錫そん悦にょる 朴ぱく槿く恵ね 金きむ正じょん恩うん 習しゅう近平きんぺい 羽生はぶ善治よしはる 羽生はにゅう結ゆ弦づる 大谷おおたに翔しょう平へい 髙たか橋はし海人かいと 高橋たかはし海人かいと " +
  "首しゅ里り 髙たか橋はし 魔ま理沙りさ 錬れん金石きんせき 錬れん金きん 紫しょ耀う 李り 尹ゆん 朴ぱく 神宮寺じんぐうじ 本田ほんだ 羽生はにゅう 大谷おおたに 菅すが 髙たか 﨑さき 太郎たろう 霊夢れいむ 郎ろう 奈な";

// Written the same, but another word: as it stands in the line, where (_ is the word itself), its dictionary form and its
// reading here. The first that fits counts. "助詞" is for what's no word at all: それで in それでいい.
const MISTAKEN: [s: string, where: RegExp, l: string, r: string, p?: string][] = /* @__PURE__ */ (() => [
  ["行っ", /(?<![道先上前端橋]|通り)を\s?([^\sをにへて。、]{0,5}[^\sをにへて。、んい]で|[何毎][度回日年]も?|(実際|同時|[^\s]的|頻繁|密か|既|すで)に)?\s?_/, "行う", "おこなっ"], // 実験を行った
  ["行っ", /_(た|て(い?る|い?た|きた))\s?(\p{Script=Han}{0,4}(研究|実験|調査|検査|演説|手術|治療|試合|分析|工事|作業|行為|講演|会見|結果|取材|授業|練習|取引|捜査|測定|試験|例)|テスト|イベント|ライブ|オンライン)/u, "行う", "おこなっ"],
  ["行っ", /[がはで]\s?_て(い?る|い?た|いま)(こと|の[はがをも])/, "行う", "おこなっ"], // 私が行っているのは
  ["通り", /を\s?_/, "通る", "とおり"], // 駅を通り: a verb, not "as"
  ["わか", /_ん/, "わかる", ""],
  ["かも", /[ぁ-ん]_/, "かも", "", "助詞"], // no duck
  ["主", /_には/, "主に", "おも", "副詞"],
  ["行っ", /_/, "行く", "いっ"], // 行ったことある？
  ["通っ", /(筋|火|意見|話|案|電気|風|熱|審査|面接|試験|[^\s]名)[がはでの]?\s?_|を\s?_/, "通る", "とおっ"], // 筋が通ってる; else 学校に通ってる
  ["入れ", /(?<!を[^。、]{0,12})([にへもはば]|から|^|[\s\-‐])_(ない(?!で)|なかった|ません|ば|と言|よ?($|[\s！!。]))/, "入る", "はいれ"], // 中に入れない, but 水を入れ
  ["降り", /_(て|た|なさい|ない|なかった|ろ|よう|られ|れ)/, "降りる", "おり"], // 車を降りて; 雨が降って has another form
  ["降り", /[雨雪雹霜灰]([がはも、][^。、を]{0,8})?\s?_|(?<!を\s?)_そう/, "降る", "ふり"], // 雨が降りました
  ["愛し", /_(?![いきくさの])/, "愛する", "あいし"], // 愛してる, not 愛しい
  ["来さ", /_せ/, "来る", "こさ"],
  ["来そ", /_う/, "来る", "きそ"],
  ["追って", /_/, "追う", "おって"], // hardly ever "later on"
  ["来たそ", /_う/, "来る", "きたそ"], // 来たそうだ
  ["立て", /(^|[\s。、！])_/, "立つ", "たて"],
  ["分っ", /_/, "分る", "わかっ"],
  ["拘っ", /_/, "拘る", "こだわっ"],
  ["長けれ", /_ば/, "長い", "ながけれ", "形容詞"],

  // 止めて！ and 仕事を止めた are やめる, 車を止めて is とめる.
  ...([["止め", "やめ", "(て|た|なさい|ま(し|す)|な$)"], ["止めろ", "やめろ", ""], ["止めよ", "やめよ", "う(?!と)"], ["止める", "やめる", "(ん[だで]|のよ|べき)"]] as const).map(
    ([s, r, after]): [string, RegExp, string, string] => [s, RegExp(`((^|(?<!を)[\\s、。！!「"\\-―…]|もう|(?<![車機船血]|バス|エンジン)は|[のと]は?|こと[はを]|(の|真似|マネ|まね|冗談|話|喧嘩|けんか|ケンカ|仕事|タバコ|煙草|たばこ|酒|作業)を)\\s?_)${after}`), "止める", r],
  ),
  ["引けよ", /_/, "引く", "ひけよ"],
  ["引け", /_/, "引く", "ひけ"],
  ["果たして", /を\s?_/, "果たす", "はたして"],
  ["入ろう", /_/, "入る", "はいろう"],
  ["見え", /_/, "見える", "みえ"],
  ["見てくれ", /_/, "見る", "みてくれ"],
  ["つまら", /_[んぬ]/, "つまらない", ""],
  ["くし", /失_/, "くす", ""],
  ["まっ", /停_/, "まる", ""],
  ["いるか", /_/, "いる", ""], // 誰かいるか？ isn't about dolphins
  ["知れ", /かも\s?_/, "かもしれない", "しれ"],
  ["いただき", /(?<![てで])_/, "いただく", ""], // ご覧いただきありがとう isn't about a summit
  ["ちなみ", /_/, "ちなみに", ""],
  ["時に", /[うたるのて]\s?_/, "時", "ときに", "名詞"], // っていう時に: "when", not "sometimes"
  ...["弾ける", "弾け"].map((s): [string, RegExp, string, string] => [s, /(ピアノ|ギター|ベース|ウクレレ|バイオリン|曲|うま|上手)[^。、]*_|_(?![たて])/, "弾く", s.replace("弾", "ひ")]), // to be able to play; else to burst
  ["並べて", /_/, "並べる", "ならべて"],
  ["変", /_われ(る|ない|ます|ば|た)/, "変わる", "か"],
  ["われる", /変_/, "われる", "", "助動詞"],
  ["おける", /_/, "おける", "", "助動詞"], // 覚えておける: no karaoke
  ["あまた", /じゃ_/, "また", "", "助詞"], // じゃあまたね
  ["じゃー", /_/, "じゃあ", "", "助詞"], // no thermos
  ["よーく", /_/, "よく", ""],
  ...["うまく", "上手く"].map((s): [string, RegExp, string, string, string] => [s, /_(?!な[いか])/, s, s === "うまく" ? "" : "うまく", "副詞"]), // うまく描けた; else not tasty
  ["まして", /[てでりきしちみいけせれめえげべ]_/, "ます", "", "助動詞"], // 開いてまして
  ["ます", /_/, "ます", "", "助動詞"], // no measuring cup
  ["まし", /_[たて]/, "ます", "", "助動詞"],
  ["あり", /_/, "ある", ""], // no ant
  ["あん", /_(?![をがはこま])/, "ある", ""], // 関係あんの
  ["こい", /[てで]_/, "くる", ""], // ついてこい
  ["おり", /_\s?ま[すしせ]/, "おる", ""],
  ["わか", /_れ/, "分かれる", ""],
  ["ちょ", /_/, "ちょっと", "", "副詞"], // ちょ、待って
  ["どーも", /_/, "どうも", "", "副詞"],
  ["い", /[ちじ]ゃ_\s?ま[すしせ]/, "い", "", "助詞"], // 食べちゃ+い+ます
  ["春の", /_/, "春", "はるの", "名詞"],
  ["平野", /(?<!\p{Script=Han}|広い)_(?!部|地|[がはに]\s?(広|ひろ))/u, "平野", "ひらの", "人名"], // else 関東平野, a plain
  ["込み", /[しけきりえせめれげべぜちみ]_/, "込む", "こみ", "名詞"], // 流し込み; else 税金込み, "included"
  ["等", /われ_/, "等", "ら", "助詞"],

  ["それで", /_(いい|よい|良|十分|大丈夫|OK|構わ|かまわ)/, "それで", "", "助詞"],
  ["向い", /_て/, "向く", "むい"], // not 向う: 右を向いて, あなたに向いてる
  ["ところが", /(いう|[のなるいどん]\s?|た)_/, "ところが", "", "助詞"], // 面倒なところが: the tiresome part, not "however"
  ["ないし", /て_/, "ないし", "", "助詞"],
  ["くるん", /て_/, "くるん", "", "助詞"],
  ["しま", /_\s?[いうっすせしー]/, "しまう", "", "助詞"],
  ["さい", /ご_/, "さい", "", "助詞"],
  ["だし", /(?<![をいきしちりみびぎ])_(?![をがはの\p{Script=Han}])/u, "だし", "", "助詞"], // 雨だし: no broth
  ["てこ", /_[とな]/, "てこ", "", "助詞"], // てことは
  ["つい", /に\s_て/, "つい", "", "助詞"], // について
  ["えっ", /_て/, "えっ", "", "助詞"],
  ["そっ", /_(?!か)/, "そっ", "", "助詞"], // そっから; else そっか
  ["とか", /_(?!な[いかき])/, "とか", "", "助詞"],
  ["とかし", /(?<![をにでくと]\s?)_/, "とかし", "", "助詞"], // 食べたりとかして
  ["やら", /_\s?(な[いきくけ]|[ずせれ])/, "やる", ""], // これやらなきゃ
  ["はい", /(?<!を\s?)_で/, "はい", "", "感動詞"], // はいでは; but 皮をはいで is 剥ぐ
  ["す", /ー_/, "す", "", "助詞"], // いただきまーす
  ["し", /_ー/, "し", "", "助詞"], // しーっかり
  ["例え", /_(だ(?!と)|です)/, "例え", "たとえ", "名詞"], // いい例えだ
  ["耀く", /紫_ん/, "耀く", "うく", "人名"], // 紫耀くん
  ["例え", /_(?![はがもをにでとの方話だ])[^。、]{1,12}[てでと]も/, "たとえ", "たとえ", "副詞"], // 例え失敗しても: even if
  ["かって", /(なん|何)で\s?_/, "かって", "", "助詞"], // なんでかっていうと
  ["かっ", /(なん|何)で\s?_て(?![きくもるあ]|い(?!う))/, "かっ", "", "助詞"],
  ["我", /_(?=\p{Script=Han}|[ァ-ヶ])/u, "我が", "わが", "連体詞"], // 我チーム, but 我は
  ["はね", /_(?![たてる]|な[いか])/, "はね", "", "助詞"], // これはね
  // Pieces of something else: はいでは, やればいいんです, 住んでたんです, といいね.
  ...("んじゃ はいで ばいいん いいよっ くださ くらい あさん うう うぅ うし たん とう でん てい すか いね とい らん ちん").split(" ").map((s): [string, RegExp, string, string, string] => [s, /_/, s, "", "助詞"]),
  ...NAMES.split(" ").flatMap((name) =>
    [...name.matchAll(/([^ぁ-ん]+)([ぁ-ん]+)/g)].map(([, s, r], i, parts): [string, RegExp, string, string, string] => {
      const text = (some: string[][]) => some.map((x) => x[1]).join("");
      return [s!, new RegExp(`${text(parts.slice(0, i))}_${text(parts.slice(i + 1))}`), s!, r!, "人名"];
    }),
  ),
])();

const readings = (list: string): Record<string, string> => Object.fromEntries(list.split(" ").map((x) => [x[0], x.slice(1)]));
// One-kanji words that the tokenizer takes for an ending when they follow a word like 昨日 or みんな: 昨日車で is くるま, not …しゃ.
const OWN = /* @__PURE__ */ readings(
  "車くるま 家いえ 店みせ 人ひと 雨あめ 風かぜ 波なみ 水みず 酒さけ 薬くすり 魚さかな 犬いぬ 虫むし 馬うま 体からだ 顔かお 口くち 手て 声こえ 歌うた 話はなし 物もの " +
    "色いろ 形かたち 力ちから 心こころ 国くに 街まち 道みち 山やま 川かわ 島しま 橋はし 坂さか 池いけ 林はやし 城しろ 外そと 上うえ 下した 次つぎ 日ひ 時とき 光ひかり " +
    "星ほし 石いし 草くさ 粉こな 油あぶら 皮かわ 骨ほね 紙かみ 箱はこ 袋ふくろ 玉たま 船ふね 神かみ 墓はか 罪つみ 君きみ 金かね 器うつわ",
);
// Adjectives that it takes for a noun or an ending before すぎ and そう: これ高そう is たか, not …だか.
const STEM = /* @__PURE__ */ readings(
  "高たか 強つよ 弱よわ 長なが 短みじか 速はや 苦にが 旨うま 良よ 悪わる 寒さむ 熱あつ 重おも 軽かる 近ちか 痛いた 古ふる 薄うす 堅かた 臭くさ 尊とうと 賢かしこ 酷ひど 幼おさな",
);

// The sound of these changes behind some numbers: 1本 is いっぽん, 3本 さんぼん, 10分 じゅっぷん.
const COUNTED: Record<string, [sound: string, after1: string, after3: string]> = {
  本: ["ほ", "ぽ", "ぼ"], 匹: ["ひ", "ぴ", "び"], 杯: ["は", "ぱ", "ば"], 分: ["ふ", "ぷ", "ぷ"], 分間: ["ふ", "ぷ", "ぷ"], 発: ["は", "ぱ", "ぱ"], 泊: ["は", "ぱ", "ぱ"],
};

/** How a word is read behind a number in digits. In kanji, the dictionary knows it: 一本. */
function counted(number: string, { s, r }: Word): string {
  if (/^人組?$/.test(s)) return /(^|\D)[12]$/.test(number) ? r.replace("にん", "り") : r; // ひとり
  if (/^日間?$/.test(s)) return /(^|\D)([2-9]|10|[12]4|20)$/.test(number) ? r.replace("にち", "か") : r; // ふつか
  const [sound, after1, after3] = COUNTED[s] ?? [];
  if (!sound) return r;
  if (/([168]|[1-9]00?)$/.test(number) || (/^分/.test(s) && /4$/.test(number))) return r.replace(sound, after1!);
  return /(3|000)$/.test(number) ? r.replace(sound, after3!) : r;
}

const told = ({ s, l }: Word): boolean => s in SAID || SAID_WHERE.some(([word]) => word === l);

/** The tokens of one line -> its words. */
export const toWords = (tokens: Token[]): Word[] =>
  tokens.map((t, i) => {
    const w = toWord(t), before = tokens[i - 1], name = nameKind(t, tokens[i + 1]);
    if (name) w.name = name;
    // 森 is a name before さん or a first name, and a forest elsewhere.
    if (t.pos_detail_1 === "固有名詞" && !/^[達笑]$/.test(w.s) && [t, before, tokens[i + 1]].filter((x) => x?.pos_detail_2 === "人名").length > 1) w.p = "人名";
    else if (before?.pos_detail_2 === "人名" && KANJI.test(before.surface_form) && /^[里花恋人樹衣依子偉喜実利介志夢峰桜也蔵史斗紗心士臣香音]$/.test(w.s)) Object.assign(w, { p: "人名", r: "", aux: true }); // 朱瑛+里, 中島健+人: nobody knows how it's read
    else if ((t.pos_detail_3 === "名" || (t.pos_detail_3 === "姓" && /^\p{Script=Han}{2,}$/u.test(w.s))) && !SAID[w.s] && !INSTEAD[w.s]) w.p = "名"; // 山本 isn't "foot of a mountain", but スマート is "smart"
    else if (t.pos_detail_1 !== "接尾") w.r = SAID[w.s] ?? w.r; // endings are fine: 三年間 is …かん
    else if (w.s === "家" && (before?.pos_detail_2 === "人名" || /^[ァ-ヶー]+$/.test(before?.surface_form ?? ""))) w.r = "け"; // 山田家
    else if (before && (/動詞|副詞可能|代名詞/.test([before.pos, before.pos_detail_1, before.pos_detail_2].join()) || /^(本当|ほんと|マジ|普通|自分|いくら|かなり|誰か|毎日|朝|[春夏秋冬]|週間|時間|[日時分年匹]|[^\p{L}\p{N}]+)$/u.test(before.surface_form)))
      w.r = OWN[w.s] ?? w.r;
    else if (/[ぁ-ん]$/.test(before?.surface_form ?? "") && /^[手物者道馬時]$/.test(w.s)) w.r = OWN[w.s] ?? "もの";
    // No eye in 3人目, 2つ目 and 3着目.
    if (w.s === "目" ? t.pos_detail_1 === "接尾" || before?.surface_form === "つ" : before?.pos_detail_1 === "数" && /^.目$/.test(w.s)) w.num = true;
    if (w.s === "第" && tokens[i + 1]?.pos_detail_1 === "数") w.num = true;
    // 明治通り is a street, 予定通り is "as planned".
    if (w.s === "通り" && before && (before.pos_detail_1 === "固有名詞" || /([橋目堀堤浜駅番]|中央|海岸|公園|さくら)$/.test(before.surface_form))) w.l = "大通り";
    if (STEM[w.s] && /^(すぎ|過ぎ|そう)/.test(tokens[i + 1]?.surface_form ?? "")) Object.assign(w, { r: STEM[w.s], l: w.s + "い", aux: false });
    // うわっ！ and さらっと are no forms of 植わる and 攫う: a verb's っ stands before て, た and the like (もらっとく, すっ飛ばす).
    if (w.p === "動詞" && /^[ぁ-ん]+っ$/.test(w.s) && !/^([たてちつ]|と.|\p{Script=Han})/u.test(tokens.slice(i + 1).find((x) => x.surface_form.trim())?.surface_form ?? "")) w.p = "助詞";
    const text = (some: Token[]) => some.map((x) => x.surface_form).join("");
    const line = `${text(tokens.slice(0, i))}_${text(tokens.slice(i + 1))}`;
    for (const [l, where, from, to] of SAID_WHERE) if (w.l === l && where.test(line)) w.r = w.r.replace(from, to);
    // A lone ね, ふ or え is a sound, not 寝る, 振る or 得る, unless it goes on like a verb (ね+た) or belongs to the kanji before (落着+く).
    const next = tokens[i + 1]?.surface_form ?? "";
    if (/^(動詞|形容詞)$/.test(w.p) && /^[ぁ-ん]$/.test(w.s) && !/^[すいくみでてれせ]る$/.test(w.l) && !/^([たてずよろ]|な[いかく]|ま[すしせ]|られ|ちゃ|さ?せ|さ)/.test(next) && !PHRASES.has(w.s + next) && !(w.s === "く" && KANJI.test(before?.surface_form.at(-1) ?? ""))) w.p = "助詞";
    const [, , l, r, p = "動詞"] = MISTAKEN.find(([s, where]) => w.s === s && where.test(line)) ?? [];
    if (l !== undefined) Object.assign(w, { l, r, p, aux: p === "人名" });
    // Not a word to learn by itself. And who marks なら hasn't marked every だ.
    if (isGrammar(w)) Object.assign(w, { aux: true, l: /^(だ|です|べし)$/.test(w.l) ? w.s : w.l });
    return w;
  });

const sign = (t: Token): boolean => !/[\p{L}\p{N}]/u.test(t.surface_form) || t.surface_form === "笑"; // a mark, a space or （笑）

/** Whether token i belongs to what's before it, so that no line can start with it. */
const leans = (k: Token[], i: number): boolean => {
  const { surface_form: s, pos, pos_detail_1 } = k[i]!;
  return (
    k[i]!.part || sign(k[i]!) || /^(助詞|助動詞)$/.test(pos) || /^(非自立|接尾)$/.test(pos_detail_1) ||
    /^([ーっんぁぃぅぇぉゃゅょッンァィゥェォャュョ]|けれ?ども?$|[がで]$|とすれば$|通り$)/.test(s) ||
    /^([てで]\|(いただ|頂)け|(と|って)\|(言|い[うっいえ]|思|呼)|かも\|[し知]れ)/.test(`${k[i - 1]?.surface_form}|${s}`)
  );
};

const POLITE = /\|(です|ます|まし\|た|でし\|た|ませ(\|ん)?|でしょ(\|う)?|ましょ\|う|ください|下さい|なさい|ごめんなさい|すいません|ありがとう|こん(にち|ばん)は|じゃん)$/;

/** Whether a new sentence starts at token i. Automatic captions have no 。, and many creators leave it out. */
function newSentence(k: Token[], i: number, pause: boolean): boolean {
  const next = k[i]!, text = (from: number, to: number) => k.slice(Math.max(0, from), to).map((t) => t.surface_form).join("|");
  let j = i; // where the sentence before ends, without the marks and spaces behind it
  while (j && sign(k[j - 1]!)) j--;
  const marks = text(j, i);
  if (!j || sign(next)) return false;
  if (/。\s*$/.test(marks)) return true;
  // なりますで、…, なりますでも、… and なりますなので、…: where nobody writes commas, these start the next sentence. But いますの で is ので.
  const starts = /^(でも?|じゃあ?|な\|ので|だ\|から)(\||$)/.test(text(i, i + 2)) && k[j - 1]!.surface_form !== "の";
  if (leans(k, i) && !starts) return false; // 「行きます。」と言った
  if (/[。！？!?]/.test(marks)) return true;

  let a = j - 1; // its last word, without ね, よ, か…
  while (/終助詞/.test(k[a]?.pos_detail_1 ?? "")) a--;
  const last = k[a], before = k.slice(0, a).filter((t) => !sign(t)).at(-1), tail = text(a + 1, j);
  if (!last) return false;
  // 今日はですね and 開くとですね are no sentences yet, nor is いいね in いいねボタン.
  if (last.surface_form === "です" && /^ね/.test(tail) && before && (marks.startsWith("、") || before.pos_detail_1 === "副詞可能" ||
    /^(助詞|接続詞|連体詞|副詞)$/.test(before.pos) || (/動詞/.test(before.pos) && !/^(ない|たい)$/.test(before.basic_form)))) return false;
  if (last.surface_form === "いい" && tail === "ね" && next.pos === "名詞") return false;
  if (POLITE.test("|" + text(a - 1, a + 1))) return true;
  // 行く and 高い also stand before a noun (行く人), so they need a clearer sign. And these join two halves: 歩くあるいは走る.
  if (!/動詞|形容詞/.test(last.pos) || !/^(基本形|命令)/.test(last.conjugated_form ?? "")) return false;
  if (/^(あるいは|もしくは|または|かつ|ところ[がで]|どころか|よう|じゃ\|(ない(?!\|と)|なく|ね).*)(\||$)/.test(text(i, i + 3))) return false;
  return pause || /^(でも|じゃあ)$/.test(next.surface_form) || /^(接続詞|感動詞|フィラー)$/.test(next.pos) || (tail !== "" && (tail !== "か" || last.surface_form === "う")); // not 行くか どうか
}

const LONG = 28; // letters: about a row on screen, and 4 seconds of speech

/**
 * Captions -> lines with one sentence each, so nobody reads what only comes later. Creators' captions are split where a
 * sentence ends. Automatic ones break wherever a row is full, also inside words: their rows are joined first, and a long
 * sentence goes on in the next line. A sound is a line of its own, but not in the middle of a sentence or for less than a second.
 */
export function sentences(lines: Line[], auto: boolean, tokenize: (text: string) => Token[], known?: Set<string>): (Line & { words: Word[] })[] {
  type Part = [from: number, to: number]; // of the tokens
  const out: (Line & { words: Word[] })[] = [];
  let text = "", at: number[] = [], within = false; // whether the text starts within a sentence
  const madeUp = new Set(lines.flatMap((l) => l.madeUp ?? []));
  tokenize = reader(tokenize, known);

  /** Cuts what was read so far. With more to come, the last sentence waits for its rest. */
  const cut = (end: number, more: boolean) => {
    const k = auto ? tokenize(text) : tokensOf(text, tokenize), pos = [0]; // how many letters are before each token
    for (const t of k) pos.push(pos.at(-1)! + letters(t.surface_form));
    const time = (i: number) => at[pos[i]!] ?? end, size = ([from, to]: Part) => pos[to]! - pos[from]!;
    const pause = (i: number) => (auto ? time(i) - at[pos[i]! - 1]! : 0);

    let parts: Part[] = [], from = 0, silent = false;
    for (let i = 1; i <= k.length; i++) {
      silent ||= pause(i) > 1.5; // ends the line, but a particle or an ending after it still belongs there
      if (i < k.length && !(silent && !leans(k, i)) && !newSentence(k, i, pause(i) > 0.6)) continue;
      silent = false;
      let to = i;
      while (i < k.length && to - 1 > from && /^[「『（(【［[〈《“]$/.test(k[to - 1]!.surface_form)) to--; // these open the next one
      parts.push([from, to]);
      from = to;
    }

    /** How well a long sentence can go on in the next line from token i: near the middle, and at a pause or between two clauses. */
    const place = (part: Part, i: number) => {
      const before = k[i - 1]!, next = k[i]!, filler = /^(接続詞|感動詞|フィラー)$/;
      if (leans(k, i)) return -9;
      let good = -6 * Math.abs(size([part[0], i]) / size(part) - 0.5);
      if (pause(i) > 0.6) good += 5;
      if (filler.test(next.pos)) good += 2;
      if (/^(する|なる|ある|いる|できる|ない)$/.test(next.basic_form)) good -= 3; // 確認する
      if (before.pos_detail_1 === "接続助詞") good += 4; // て, けど, ので
      else if (before.pos_detail_1 === "係助詞") good += 2; // は, も
      else if (before.surface_form === "の" || /^(連体詞|接頭詞)$/.test(before.pos) || filler.test(before.pos)) good -= 3; // この, お, まあ
      else if (before.pos === "副詞" || (/^(名詞|接頭詞)$/.test(next.pos) && /^(名詞|動詞|形容詞|助動詞)$/.test(before.pos))) good -= 2; // 関する原則
      return good;
    };
    const halves = (part: Part): Part[] => {
      if (size(part) <= LONG) return [part];
      let best = -5, i = 0;
      for (let x = part[0] + 1; x < part[1]; x++) if (place(part, x) > best) [best, i] = [place(part, x), x];
      return i ? [...halves([part[0], i]), ...halves([i, part[1]])] : [part];
    };
    const starts = parts.map(([from]) => from).filter((i) => i || !within);
    if (auto) parts = parts.flatMap(halves);

    // What would be on screen for less than a second goes with the next one, or at the end with the one before.
    const long: Part[] = [];
    for (const [from, to] of parts) {
      const last = long.at(-1);
      if (last && (time(from) - time(last[0]) < 1 || (to === k.length && end - time(from) < 1))) last[1] = to;
      else long.push([from, to]);
    }
    const rest = more && long.length > 1 ? long.pop()![0] : k.length, ms = (i: number) => Math.round(time(i) * 1000) / 1000;
    for (const [from, to] of long) {
      const words = toWords(k.slice(from, to).filter((t, i, all) => t.surface_form.trim() || (i > 0 && i < all.length - 1)));
      // Cut by YouTube's times, which show best where a clause ends, but on screen just before the voice, and for a second at least.
      const late = madeUp.has(time(from)) ? Math.min(0.8, Math.max(0, time(to) - time(from) - 1)) : 0;
      const line = { start: Math.round((time(from) + late) * 1000) / 1000, end: to < k.length ? at[pos[to]! - 1]! + 0.3 : end, text: words.map((w) => w.s).join(""), words };
      out.push(auto ? { ...line, begins: starts.filter((i) => from <= i && i < to).map(ms) } : line);
    }
    [text, at, within] = [k.slice(rest).map((t) => t.surface_form).join(""), at.slice(pos[rest]), rest < k.length && !starts.includes(rest)];
  };

  const spoken = lines.filter((l) => !l.sound);
  spoken.forEach((line, i) => {
    const n = letters(line.text), next = spoken[i + 1];
    if (/[a-z0-9]$/i.test(text) && /^[a-z0-9]/i.test(line.text)) text += " ";
    text += line.text;
    at = at.concat(line.at ?? Array.from({ length: n }, (_, j) => line.start + ((line.end - line.start) * j) / n));
    if (!auto || !next || next.start - at.at(-1)! > 1.5) cut(line.end, false);
    else if (text.length > 500) cut(line.end, true); // the tokenizer's time grows with the square of the length
  });
  for (const l of lines) if (l.sound && l.end - l.start >= 1 && !out.some((o) => o.start < l.start && l.end < o.end)) out.push({ ...l, words: toWords(tokenize(l.text)) });
  out.sort((a, b) => a.start - b.start); // two speakers' captions can overlap
  // A line stays until the next one, for 1.5 s at most. Without that its box would vanish for a moment. But [音楽] needn't
  // stay for a whole song.
  out.forEach((line, i) => {
    line.end = Math.max(line.end, Math.min(line.end + 1.5, out[i + 1]?.start ?? Infinity));
    if (line.sound) line.end = Math.min(line.end, line.start + 5);
  });
  return out;
}

/**
 * Worth a click: anything with kanji (に対して too, a particle to kuromoji), and kana words other than symbols and most
 * particles and auxiliaries: see GRAMMAR. A lone kana (ん, の) is grammar whatever kuromoji calls it, but a polite お may begin a word: お+土産.
 * And おおおっ！ is a shout, not 覆う.
 */
export const canLookUp = (w: Word): boolean =>
  !/^(.)\1\1/u.test(w.s) &&
  (KANJI.test(w.l) || (KANA.test(w.l) && w.l.length > 1 && !["助詞", "助動詞", "記号"].includes(w.p)) || (w.p === "接頭詞" && /^[おご]$/.test(w.s)) || isGrammar(w));

/** A dictionary entry as the popup shows it. */
export interface Entry {
  id: string; // JMdict's entry number, in base 36
  w: string; // how it's written; "" when that's normally in kana
  r: string; // its main reading
  senses: string[][]; // each is a list of English words for the same thing
  n: number; // how many words of the line it covers: the tokenizer cuts 神回 in two
  level: number; // on the JLPT word lists: 5 is N5 (easiest) … 1 is N1; 0 = on none
  can?: boolean; // the line has its can-do form: 会える, from 会う
}

/** Not from JMdict, but from UniDic's loanwords: see build-words.mjs. */
export const isLoanword = (id: string): boolean => id.startsWith("u:");

/** Which of the 256 dictionary files holds a word. build-words.mjs and the lookup must agree on it. */
export const wordShard = (key: string): number => toHiragana(key).codePointAt(0)! % 256;

// Grammar that says something: だけ is "only". は, が, です, ます and the endings of verbs stay plain. An empty text is for what only
// begins a set phrase: なければ+ならない.
export const GRAMMAR: Record<string, string> = {
  から: "from; because", まで: "until; up to, to", だけ: "only, just", けど: "but, although", けども: "but, although", けれど: "but, although",
  けれども: "but, although", ので: "because, so", のに: "even though, despite", ながら: "while; although", くらい: "about; to the extent",
  ぐらい: "about; to the extent", ほど: "about; so much that", しか: "only, nothing but", ばかり: "only; just did", ばっかり: "only; just did",
  ばっか: "only; just did", でも: "even; or something", とか: "or, and so on, like", として: "as", にとって: "for, to", について: "about", につき: "about; per",
  によって: "by; depending on", により: "by; depending on", による: "by; depending on", において: "in, at, on", における: "in, at, on",
  にかけて: "over, until", にあたって: "when doing", にわたって: "over, throughout", にわたり: "over, throughout", という: "called; that",
  っていう: "called; that", ていう: "called; that", とかいう: "called, some", といった: "such as", など: "and so on, etc.", なんて: "things like; such",
  なんか: "something like", かも: "might, maybe", より: "than; from", ずつ: "each, at a time", さえ: "even", すら: "even", こそ: "especially, indeed",
  だって: "even; they say; but", のみ: "only", とともに: "together with", にて: "at, in", をもって: "with, by", かしら: "I wonder", かな: "I wonder", かなあ: "I wonder",
  っけ: "..., was it?", もん: "because, you see", ものの: "although", だの: "and so on, and", やら: "and so on, and", なり: "in one's way; or", つつ: "while",
  なら: "if; as for", べき: "should", べく: "in order to", らしい: "seems; typical of", らしく: "seems; typical of", らしかっ: "seems; typical of",
  だろ: "right?, probably", でしょ: "right?, probably", たい: "to want to", たく: "to want to", たかっ: "to want to", なきゃ: "must; if not",
  なけれ: "", なく: "", ない: "", か: "", ざる: "",
};
const isGrammar = ({ s, p }: Word): boolean => /^助/.test(p) && s in GRAMMAR;

// Words that mean something else behind て, and そう behind 高 (高そう) and 高い (高いそう).
const BEHIND: Record<string, string> = /* @__PURE__ */ Object.fromEntries(
  ([
    ["みる 見る", "to try"], ["おく 置く とく どく", "to do in advance"], ["しまう ちゃう じゃう ちまう", "to end up, to finish"], ["くれる くださる 下さる", "to do for me"],
    ["もらう 貰う いただく 頂く", "to have someone do"], ["もらえる 貰える", "can have someone do"], ["いただける 頂ける", "could you; can get"], ["あげる 上げる", "to do for someone"], ["やる", "to do, do for others"], ["いく 行く ゆく てく", "to go; to go on"], ["てる でる とる どる", "to be ...-ing"],
    ["くる 来る", "to come; to start to"], ["ある", "to have been done"], ["いる おる いらっしゃる", "to be; to be ...-ing"], ["ほしい 欲しい", "to want you to"],
    ["から", "after, since"], ["高そう", "looks, seems"], ["高いそう", "they say, I hear"],
  ] as const).flatMap(([words, meaning]) => words.split(" ").map((w) => [w, meaning])),
);

/** The word before i. A word in kana can go on behind a line break: 支えて + くれる. But 行って + 見る can be "to see". */
const wordBefore = (words: Word[], i: number): string | undefined =>
  (/^[ぁ-ん]/.test(words[i]!.s) ? words.slice(0, i).reverse().find((w) => w.s.trim()) : words[i - 1])?.s;

const behind = (words: Word[], i: number): string | undefined => {
  const { l, aux } = words[i]!, before = wordBefore(words, i);
  return (aux && /^[てでとどちじ]/.test(l)) || (aux && /[てで]$/.test(before ?? "")) || before === "て" ? BEHIND[l] : undefined;
};

// Behind a number, many words only count: 2本 is no book, 3つ目 no eye.
const COUNTERS: Record<string, string> = {
  本: "counter for long things, films", 目: "the ...th", 着: "...th place; counter for suits", 発: "counter for shots and hits", 弾: "part, round",
  体: "counter for figures, bodies", 番手: "the ...th in line", 足: "pairs of shoes or socks", 元: "yuan", 円: "yen", 行: "line, row", 部: "part; copies",
  年間: "for ... years", 食: "meals", 連: "... in a row", 回分: "enough for ... times", 秒間: "seconds", 寸: "about 3 cm", ぺん: "times",
};

/** What word i means where it stands, if that's not what the dictionary has for the word alone. */
function meansHere(words: Word[], i: number): string | undefined {
  const { s, l, p, num } = words[i]!, before = words[i - 1]?.s ?? "", next = words[i + 1]?.s ?? "";
  if (/^高/.test(p)) {
    // The tokenizer also says 高い of the そう in はい、そうです and いけそう, and 高 of the one in あれそうなの.
    if (/^([こそあど]れ|はい|です|ます)?$|\P{L}$/u.test(before)) return "so, like that; right";
    return BEHIND[/[うくぐすつぬぶむるいただ]$/.test(before) ? p : "高そう"];
  }
  if (/^(ください|下さい)$/.test(s) && !/^ま[しす]/.test(next)) return "please";
  if (s === "ところ" && /^(だっ|でし)$/.test(next) && /[うくぐすつぬぶむる]$/.test(before) && !/^(いる|てる|でる|ある|([こそど]う|と)いう|違う|思う|見える|できる)$/.test(words[i - 1]!.l)) return "about to, nearly"; // 死ぬところだった
  if (/^[付つ]ける$/.test(l) && words.slice(0, i).map((w) => w.s).join("").trimEnd().endsWith("お気を")) return "to be careful";
  if (s === "なり" && isGrammar(words[i]!) && /[うくぐすつぬぶむる]$/.test(before)) return "as soon as; or";
  if (s === "もん" && /んな$/.test(before)) return "thing"; // こんなもんじゃない
  if (s === "あの" && (!next || /^(これ|それ|あれ|ここ|そこ|私|僕|俺|今|今日)$/.test(next) || !/^(名詞|形容詞|接頭詞|連体詞)$/.test(words[i + 1]!.p))) return "um, you know"; // あのね
  if (s === "中" && /^(明日|今年)$/.test(before)) return "by the end of";
  if (/^(後|あと)$/.test(s) && !before && next === "、") return "also; after";
  if (s === "せっかく" && /^(だ|な|です|でし|だから|なら|なん)$/.test(next)) return "since we're at it";
  if (l === "うる" && /[きしりえ]$/.test(wordBefore(words, i) ?? "")) return "can, be possible"; // なりうる isn't "to sell"
  return behind(words, i) ?? (num ? COUNTERS[s] : isGrammar(words[i]!) ? GRAMMAR[s] : undefined);
}

// Common words that the ranking below gets wrong or can't find: what to look up first instead, for the word as it stands in
// the line or for its dictionary form. Add to it when users report one.
const INSTEAD: Record<string, string> = {
  だれ: "誰", たたえる: "称える", もの: "物", つく: "付く", に関する: "関する", を通じて: "通じて", 意外と: "意外",
  熱す: "熱する", 反す: "反する", 没す: "没する", 発す: "発する", ラン: "ラン", しかして: "もしかして", なんか: "何か", ママ: "お母さん", 出ろ: "出る", なれる: "なる",
  今一: "今一", 小鹿: "小鹿", 東口: "東口", 西口: "西口", 白子: "白子", 本丸: "本丸", // the tokenizer says they're family names
  すごく: "すごく", 凄く: "凄く", 推し: "推し", 突き当たり: "突き当たり", 効きめ: "効き目", 集っ: "集う", 均: "百均", 染む: "染みる", 熱そ: "熱い",
  本当は: "本当", 何らかの: "何らか", きょう: "今日", きのう: "昨日", いつか: "何時か", はか: "墓", くま: "熊", やむ: "止む", さい: "際", わし: "儂",
  とかす: "溶かす", 危うく: "危うく", あやうく: "危うく", 憎まれる: "憎む", にくまれる: "憎む", おおわれる: "覆う", 休まれる: "休む", ひく: "引く", さく: "咲く", とじる: "閉じる", へる: "減る", ばん: "番",
};

// Common words whose usual meaning isn't the dictionary's first one (肉: "flesh"), or has only a long text there. This is
// shown first instead. At most 20 letters. 額|がく means 額 only where it's read がく. Add to it when users report a word.
export const USUAL: Record<string, string> = {
  凄い: "amazing, really", すごい: "amazing, really", 酷い: "terrible", ひどい: "terrible", 美味しい: "delicious, good", 美味い: "delicious", 旨い: "delicious",
  為: "for, because of", ため: "for, because of", "日|にち": "day", 摘発: "crackdown", 汗を流す: "to sweat; wash off", 間: "between; while", 後: "after, later", 先: "ahead, first; tip", 周り: "around", 他: "other, else",
  別: "another, separate", 問題: "problem, issue", 心: "heart, mind", 言葉: "word, language", 相手: "the other person", 敵: "enemy", 連中: "those guys",
  大丈夫: "all right, okay", 無理: "impossible; too much", 早い: "early, quick", 大変: "difficult, very", 楽: "easy, comfortable", 平気: "fine, not bothered",
  最低: "worst; at least", 失礼: "rude; excuse me", 不思議: "strange, mysterious", 微妙: "subtle, so-so", 変態: "pervert", 懐かしい: "nostalgic",
  苦手: "bad at; to dislike", 得意: "good at", 正直: "honestly", 結構: "quite; fine, enough", 全く: "completely", 相当: "considerable", 実は: "actually",
  必ず: "surely, always", 急に: "suddenly", 突然: "suddenly", 一緒: "together", 改めて: "again", 何とか: "somehow, manage to", 一旦: "once, for now", 今度: "next time; this time",
  今更: "too late now", 御: "(polite prefix)", 下さる: "to give, do for me", 肉: "meat, flesh", 土産: "souvenir, gift", 携帯: "mobile phone", 弾: "bullet",
  核: "nuclear; core", 曲: "song, tune", 商品: "product, goods", 特典: "bonus", 会場: "venue", 上司: "boss", 主人: "husband, master",
  監督: "director, coach", 風邪: "a cold", 格好: "look, appearance", 調子: "condition", 余裕: "room to spare; easy", 役割: "role", 予算: "budget",
  年金: "pension", 課題: "challenge, task", 責任: "responsibility", 苦労: "hardship, trouble", 被害: "damage", 感動: "being moved",
  緊張: "nervous, tension", 納得: "being convinced", 楽しみ: "fun, looking forward", 差別: "discrimination", 指示: "instructions",
  評価: "evaluation, rating", 解決: "solution", 対応: "handling, response", 実施: "carrying out", 中止: "cancellation", 採用: "adoption, hiring",
  勤務: "work, duty", 訪問: "visit", 運転: "driving", 治療: "treatment", 回復: "recovery", 整形: "plastic surgery", 保管: "storage",
  通信: "communication", 共有: "sharing", 設定: "setting", 更新: "update, renewal", 検索: "search", 登録: "registration", 限定: "limited",
  企画: "plan, project", 公開: "making public", 披露: "showing", 登場: "appearance, entrance", 応援: "cheering, support", 大会: "tournament, contest",
  勝負: "game, match", 攻略: "beating; strategy", 課金: "paying in a game", 了解: "understood, OK", ご覧: "see, look at", 撮影: "filming, photography",
  再生: "playback, rebirth", 配信: "streaming", 投稿: "post", 実況: "live commentary", 撮る: "to photograph, film", 描く: "to draw, paint",
  焼く: "to burn, bake, grill", 渡す: "to give, hand over", 差し上げる: "to give", 任せる: "to leave to someone", 合う: "to fit, match",
  出る: "to come out, leave", 空く: "to be empty, free", 休む: "to rest, be absent", 迷う: "to hesitate, be lost", 倒す: "to beat, knock down",
  超える: "to exceed, go beyond", 曲がる: "to bend, turn", 込める: "to put into, load", 過ごす: "to spend time", 浴びる: "to bathe in",
  頑張る: "to do one's best", 盛り上がる: "to get excited", 視聴: "watching, viewing", よろしくお願いします: "please, thank you", よろしくお願いいたします: "please, thank you", 宜しくお願いします: "please, thank you", 宜しくお願い致します: "please, thank you",
  皆さん: "everyone", 誰も: "nobody, everyone", この方: "this person / way", 彼女: "she, girlfriend", 付き合う: "to date, accompany",
  力: "power, strength", 欲しい: "to want", 違う: "to differ; no, wrong", 許す: "to forgive, allow", 戦う: "to fight",
  切れる: "to run out, be cut", 組む: "to team up, assemble", 優れる: "to be excellent", 訴える: "to appeal, to sue", 荒れる: "to get rough",
  眠れる: "to be able to sleep", 伸ばす: "to stretch, extend", 濃い: "strong, thick, dark", 熱: "heat, fever", 全身: "whole body",
  気配: "sign, presence", 桜: "cherry blossom", 屋台: "food stall", 生地: "dough, fabric", 回復薬: "healing medicine", お笑い: "comedy",
  制作: "making, production", 提出: "handing in", 搭載: "equipped with", 上位: "higher rank, top", 性能: "performance",
  向上: "improvement", 音質: "sound quality", 投げ銭: "tip, donation", 罰ゲーム: "penalty, forfeit",
  当たる: "to hit, be correct", 自分: "oneself; one's own", 優しい: "kind, gentle, nice", 前髪: "bangs, fringe", 両替: "money exchange",
  現地: "local, on site", 料理: "cooking, dish", 犯人: "culprit, criminal", 無口: "not talkative", 憧れる: "to admire, long for",
  合宿: "training camp", 成績: "grades, results", 給食: "school lunch", 焦る: "to panic, rush", 叶える: "to make come true",
  分かれる: "to split up", 流行: "trend, epidemic", 呼ぶ: "to call, invite", 溜まる: "to pile up", 片付ける: "to clean up, tidy",
  餌: "animal food, bait", 飼い主: "pet owner", 巻き込む: "to involve, drag in", 収める: "to put in, achieve", 声優: "voice actor", 漫画: "manga, comic",
  舞台裏: "behind the scenes", 載る: "to appear in print", 衣: "clothes, batter", 汁: "soup, juice", 具材: "ingredients",
  当選者: "winner, elected", 仕掛ける: "to set up, launch", 炎上: "fire, online outrage", 貯金: "savings", 売り上げ: "sales",
  取引先: "business partner", 打ち合わせ: "meeting", 履歴書: "résumé, CV", 頃: "around; when", 懲役: "prison sentence",
  判決: "verdict, ruling", 議論: "discussion, debate", 数字: "number, digit",
  あまり: "not very, too much", 余り: "not much, remainder", 一杯: "full, a lot, a cup", よく: "often; well",
  しばらく: "for a while", 暫く: "for a while", しっかり: "firmly, properly", すっかり: "completely", ちゃんと: "properly",
  どんどん: "more and more", ずっと: "all the time, by far", 決して: "never", 到底: "not possibly", 一向: "not at all", 一向に: "not at all", まさか: "no way, surely not",
  どうして: "why, how", だって: "because, but, even", なんとも: "nothing, quite", 何とも: "nothing, quite",
  ただ: "only, just, free", 只: "only, just, free", 唯: "only, just, free", どうやら: "it seems, somehow", 如何: "how", 大方: "mostly, probably",
  万一: "just in case", 万が一: "just in case", 一番: "the most, number one", 一方: "on the other hand", 他方: "on the other hand",
  一時: "for a while, once", 一見: "seemingly", 一面: "all over; one side", 一気: "in one go", 途端: "as soon as", 前: "before, ago; front", 無い: "not there, none",
  おかげ: "thanks to", お陰: "thanks to", お蔭: "thanks to", せい: "because of, fault", 所為: "because of, fault",
  くださる: "to give, do for me", ちょうだい: "please give me", 頂戴: "please give me", おいで: "come here", いらっしゃい: "welcome, come in",
  ごちそうさま: "thanks for the meal", しょうがない: "it can't be helped", 仕方がない: "it can't be helped", 仕方ない: "it can't be helped", すまない: "sorry", 済まない: "sorry", 承知: "understood, consent",
  あいつ: "that guy", そいつ: "that guy", こいつ: "this guy, this one", やばい: "crazy, bad, awesome",
  うまい: "good, delicious", めちゃくちゃ: "super; a mess", 滅茶苦茶: "super, messed up", 無茶苦茶: "super, messed up",
  嫌: "dislike, don't want", 元気: "fine, healthy", 丈夫: "strong, durable", 遅い: "late; slow", 険しい: "steep, severe", 卑しい: "vulgar, greedy",
  緩やか: "gentle, gradual", 不良: "bad, delinquent", 本格: "genuine, serious",
  背: "back, height", 横: "side, beside", 脇: "side, armpit", "額|がく": "amount", 仏: "Buddha",
  "中|じゅう": "all over, throughout", "中|ちゅう": "during; within", "様|よう": "way, manner, like", 振り: "pretence, swing", 気味: "a touch of, feeling",
  万: "ten thousand", 級: "class, level", 課: "section, department", 計: "total, plan", 句: "phrase, verse",
  式: "ceremony, formula", 性: "-ness; sex, gender", 巻: "volume, roll",
  牛: "cow, beef", 豆: "beans", 蕎麦: "soba noodles", 麻: "hemp, linen", 藁: "straw", 冠: "crown", 頂: "summit, top", 頂点: "top, peak",
  火口: "crater", 衛星: "satellite", 首都: "capital city", 縁側: "veranda, porch", 日の丸: "Japanese flag", 急行: "express train", 見晴らし: "view",
  お嬢さん: "young lady, daughter", 年寄り: "elderly person", 年寄: "elderly person", 博士: "doctor, professor", 兵隊: "soldier",
  婿: "son-in-law, groom", 横綱: "sumo grand champion", 司会: "host, presenter", 極楽: "paradise", 禅: "Zen", 還暦: "60th birthday",
  故障: "breakdown", 注意: "caution, attention", 工夫: "clever idea, trick", 素質: "talent, potential", 催促: "urging, demand", 万歳: "hurray; both arms up",
  見舞い: "visiting the sick", 家出: "running away", 片言: "broken language", 遭難: "accident, being lost", 行政: "government",
  司法: "justice system", 取材: "reporting, interview", 創刊: "first issue", 手当て: "treatment, care", 手当: "treatment, allowance",
  定着: "taking root", 付属: "attached, included", 後の祭り: "too late now", 後の祭: "too late now", 見せ物: "show, spectacle", 見世物: "show, spectacle",
  ドキドキ: "heart pounding", こだわり: "attention to detail", ゆとり: "room to spare", まとめ: "summary",
  差す: "to shine, to hold up", 吸う: "to breathe in, smoke", 鳴く: "to bark, meow, chirp", 受ける: "to receive, to take", 行う: "to do, to hold",
  起こす: "to wake up, to cause", 起す: "to wake up, to cause", 過ぎる: "to pass; too much", 寄る: "to stop by, approach",
  いじめる: "to bully, to tease", 苛める: "to bully, to tease", 明ける: "to dawn, begin, end", 預ける: "to leave, to entrust", 伺う: "to ask, to visit",
  通じる: "to get through", 通ずる: "to get through", 解く: "to solve, to untie", 納める: "to pay, to supply", 斬る: "to cut down, to slay",
  接する: "to deal with, touch", 揃える: "to collect, line up", 伝わる: "to get across", 突く: "to poke, to thrust", 延びる: "to be prolonged",
  話しかける: "to talk to someone", 話し掛ける: "to talk to someone", まとまる: "to come together", 纏まる: "to come together",
  まとめる: "to sum up, gather", 纏める: "to collect, sum up", 湧く: "to gush, to well up", さらう: "to kidnap, snatch", いじる: "to play with, touch", 弄る: "to fiddle with",
  絡む: "to be involved", こだわる: "to be picky about", 悟る: "to realize", 取り組む: "to work on, tackle", 設ける: "to set up",
  はまる: "to be hooked on, fit", いけない: "no good, must", すごく: "very, really", 凄く: "very, really", 最後: "last, end", 逆: "opposite, reverse",
  順番: "turn, order", 行列: "line, queue; matrix", 地元: "local, hometown", 味方: "ally, friend", 無事: "safe and sound", 遅刻: "being late",
  事件: "case, incident", 現場: "the scene, on site", 捜査: "investigation", 逃走: "escape, running away", 浸水: "flooding", 用: "for use, business",
  "日|ひ": "day, sun", "様|さま": "Mr., Ms.", その人: "that person", 半額: "half price", 紅葉: "autumn leaves", お参り: "visit to a shrine",
  昔ながら: "as in the old days", 推し: "one's favorite", 初見: "first time seeing", 案件: "sponsored job, case", 撮れ高: "usable footage",
  配信者: "streamer", 実況者: "live commentator", 登録者: "subscriber", 登録者数: "subscriber count", 経験値: "experience points",
  神引き: "incredible luck", 新曲: "new song", あっさり: "light, easily", 味変: "change of flavor", 替え玉: "extra noodles", 照り: "shine, glaze",
  肉汁: "meat juices", もも肉: "thigh meat", 手羽先: "chicken wing", 角煮: "braised pork belly", 青魚: "blue-backed fish", 水気: "water, moisture",
  余熱: "residual heat", 部長: "department head", 洋服: "clothes", 留守中: "while away", 何もかも: "everything", 高校生: "high school student",
  女子高生: "high school girl", ほっと: "with relief", 帰国: "returning home", 重視: "valuing highly", 語学: "language study", 持ち物: "belongings",
  抱える: "to hold, to carry", 背負う: "to carry on the back", 一本: "one", 直後: "right after", 決勝: "the final",
  入学式: "entrance ceremony", 受験: "taking an exam", 連れてくる: "to bring along",
  下地: "base, foundation", 系: "type, system", 丈: "length, height", 魔王: "demon king", 数: "number, several", 前後: "before/after, around",
  日本代表: "Japan national team", 采配: "command, direction", 体幹: "core of the body", 有給: "paid leave", 最終回: "final episode",
  伏線回収: "foreshadowing payoff", 作画崩壊: "badly drawn art", 遠距離恋愛: "long-distance love", 人間不信: "distrust of people",
  滑りやすい: "slippery", たまらない: "unbearable, so good", えぐい: "insane, harsh", ふわふわ: "soft, fluffy", 爆死: "failing badly",
  迫る: "to approach, press", 認める: "to admit, recognize", 鍛える: "to train, to forge", 診てもらう: "to see a doctor", 捌く: "to fillet, to handle",
  振る: "to wave, to shake", 頂きます: "to eat, to receive", 向き合う: "to face", 甘える: "to cling, rely on", 心に刺さる: "to hit home",
  外れる: "to come off, to miss", しつける: "to train, discipline", ついてる: "attached, lucky", 塗り替える: "to repaint; to beat",
  振り回す: "to swing, manipulate", 折り返す: "to turn back, reply", 垂らす: "to hang, to drip", 減らす: "to reduce", 切符を切る: "to issue a ticket",
  恐れ入ります: "excuse me, thank you", 不安定: "unstable", 無茶: "reckless, absurd", 適当: "suitable, sloppy", 惜しい: "so close, a pity",
  "済み|ずみ": "already done", 審判: "referee, judge", 鼻水: "runny nose", 大物: "big one, big shot", 科目: "school subject", 法: "law, method",
  公式: "official, formula", 修学旅行: "school trip", 未来: "future", 幼い頃: "early childhood", 会計: "the bill, accounting", 素材: "material, ingredient",
  克服: "overcoming", 家電量販店: "electronics store", 内見: "apartment viewing", 物件: "property", 敷金: "security deposit", 礼金: "key money",
  傷: "wound, scar, scratch", 都内: "inside Tokyo", 海外: "overseas, abroad", 三日坊主: "gives up quickly", 階建て: "-story building",
  年ぶり: "after … years", 百均: "100-yen shop", 突き当たり: "end of the street", 気になる: "to be curious about", 思い切って: "boldly", なかなか: "quite, not easily",
  とりあえず: "for now, first", くだらない: "stupid, trivial", かっこいい: "cool", 格好いい: "cool", かわいそう: "poor thing, pitiful", だいたい: "mostly, about", 一つ目: "first", "１つ目": "first", 玉: "ball, coin", 号車: "car number", 次会: "after-party", 滅私奉公: "selfless devotion",
  向かう: "to head for, to face", 代わる: "to replace", 自己責任: "at your own risk", 慰謝料: "compensation", 発覚: "being found out", お持ち帰り: "takeout", お手伝い: "help", お土産: "souvenir, gift", お花: "flower", お見舞い: "visiting the sick",
  お預け: "on hold; entrusting", お休み: "good night, day off", お疲れ: "good work, tired", お付き合い: "company, dating", お安い: "cheap, easy",
  お伺い: "visit, question", お迎え: "pick-up, welcome", ご機嫌: "mood, good mood", お勤め: "job, duty", お邪魔: "visiting, bothering",
  お粥: "rice porridge", 粥: "rice porridge",
  離乳食: "baby food", 両立: "managing both", 送り迎え: "drop-off and pick-up", 謎: "mystery", 体積: "volume", 瀕する: "to be on the verge",
  投下: "dropping", 夕食: "dinner", ぐちゃぐちゃ: "messy, soggy", 鬼: "demon, ogre", 合計: "total", "人前|ひとまえ": "in front of others",
  "脅かす|おどかす": "to startle, threaten", "脅かす|おびやかす": "to threaten",
  コンセント: "power outlet", キャリア: "career", セックス: "sex", ダイヤ: "diamond, timetable", ジャンパー: "jacket",
  戻る: "to return, go back", 見える: "can see; to look", 知らない: "don't know, unknown", 点: "point, dot", "面|めん": "side, aspect, face", 以上: "or more; that's all",
  離れる: "to leave, be apart", いつでも: "any time, always", 何時でも: "any time", 欠く: "to lack", 縄張り: "territory, turf", 旦那様: "master, husband", 移民: "immigrant",
  お祝い: "celebration", 強盗: "robbery, robber", 見張り: "lookout, guard", 奴: "guy; thing, one", 奴ら: "they, those guys", 奴等: "they, those guys", あいつら: "they, those guys",
  こいつら: "these guys", 赴任: "taking up a new post", 実行: "carrying out", 培養: "culture, growing", 好き: "to like, favorite",
  大好き: "to love, favorite", 関係: "relationship", 状況: "situation", 覚える: "to remember, learn", 一人: "one person, alone", 二人: "two people, both",
  呼ばれる: "to be called", "気|き": "mind, feeling", 一部: "a part, some", お話し: "talk, story", お話: "talk, story", もたらす: "to bring about", 都市: "city",
  本物: "real thing, genuine", 残念: "too bad, a pity", 映像: "video, footage", に対して: "toward, against", に対し: "toward, against", お願い: "please, request",
  "方|かた": "person, way of", "方|ほう": "side; rather", "元|もと": "origin, former", すると: "and then", 限り: "limit; as long as", 関する: "about, concerning",
  "通り|とおり": "as, way; street", 取引: "deal, transaction", 取り引き: "deal, transaction", 実現: "making it happen", 兄弟: "siblings, brothers",
  向こう: "over there, beyond", 注目: "attention", "年|とし": "year, age", 設計: "design", 任務: "mission, duty", 無視: "ignoring", 作戦: "operation, strategy",
  邪魔: "in the way, bother", 罪: "crime, sin", 撃たれる: "to be shot", ご存知: "to know, polite", ご存じ: "to know, polite", おかしい: "strange; funny",
  おかしな: "strange, funny", 領域: "area, territory", 隣: "next to, neighbor", 始まり: "beginning", 裏: "back, behind", 聞ける: "can hear, can ask", 地獄: "hell",
  乗せる: "put on; give a ride", 本気: "serious, for real", いずれ: "sooner or later", 製品: "product", 共感: "empathy, sympathy",
  無駄: "useless, waste", 国家: "nation, state", 出て行く: "to leave, go out", 出ていく: "to leave, go out", 提供: "providing", 上手い: "good, skillful",
  そうね: "yes; let me see", 我が: "my, our", 我: "I, me, oneself", 議員: "politician, member", もはや: "no longer, already", 直面: "facing", 捉える: "to capture, grasp",
  とらえる: "to capture, grasp", 刺す: "to stab, sting", それだけ: "only that, that much", ところが: "but, however", わずか: "only, slight", 迎える: "to welcome, meet",
  関心: "interest", 対象: "target, subject", 伴う: "to go with, involve", 出身: "comes from", それ以上: "more than that", 明るい: "bright, cheerful",
  大勢: "many people", 我慢: "patience, enduring", "地|ち": "ground, place", 障害: "obstacle, disability", 生じる: "to arise, occur", 分ける: "to divide, share",
  やっぱり: "after all", やはり: "after all, still", やっぱ: "after all", 互い: "each other", 互いに: "each other", 変わらない: "to stay the same", 手助け: "help",
  観る: "to watch, see", 備える: "to prepare, equip", 貴様: "you, said rudely", 広い: "wide, spacious", 持てる: "can have, can hold", 部隊: "unit, troops",
  麻薬: "drugs, narcotics", 聞かせる: "to tell, let hear", 防ぐ: "to prevent", 暮らし: "life, living", 優秀: "excellent", "機|き": "machine, plane",
  本当は: "actually, in truth", あの人: "that person, he/she", 報酬: "reward, pay", 破る: "to break, tear", 間違いない: "certainly, no doubt",
  間違いなく: "certainly, no doubt", 手にする: "to hold, obtain", 登る: "to climb", 極めて: "extremely", 加わる: "to join, be added", それほど: "so much, that much",
  業界: "industry, business", いただける: "could you; can get", 頂ける: "could you; can get", そのうち: "sometime soon", その内: "sometime soon", 図: "figure, diagram",
  局: "office, station", 別れる: "to part, break up", 責める: "to blame", 思いやり: "kindness, compassion", 通う: "to commute, go to", そりゃ: "that, well",
  憶える: "to remember", 仕業: "someone's doing", 見つけ出す: "to find, locate", 満たす: "to fill, satisfy", 振り返る: "to look back", やって来る: "to come, arrive",
  静かに: "quietly", 幸い: "luckily, good luck", 伝言: "message", 観客: "audience", その中: "among them, in it", 落ち着ける: "can relax, calm down",
  設置: "setup, installation", 魅力的: "attractive", 退屈: "boring", 挙げる: "to raise, give", 諸君: "gentlemen, everyone", 生む: "to bear, to create",
  複数: "several, multiple", 乗り越える: "to overcome", 側面: "side, aspect", 至る: "to lead to, reach", いたる: "to lead to, reach", 直す: "to fix, correct",
  時計: "clock, watch", 政策: "policy", 性格: "personality", 取れる: "to come off, can get", "留まる|とどまる": "to stay, remain", 要請: "request", 選ばれる: "to be chosen",
  勝手に: "unasked; by itself", 潰す: "to crush", つぶす: "to crush", "時|じ": "o'clock", 厄介: "troublesome", 探る: "to search, probe",
  銀河: "galaxy, Milky Way", きっかけ: "trigger, opportunity", 呼び出す: "to call, summon", 賭ける: "to bet", 職場: "workplace", 大した: "great, a big deal",
  たいした: "great, a big deal", 救助: "rescue", 今のところ: "for now, so far", ある種: "a kind of, certain", 議会: "parliament, congress", 応用: "application",
  突き止める: "to find out, locate", 下げる: "to lower, bring down", 避難: "evacuation", 正体: "true identity", 流す: "to let flow, play", 甘い: "sweet, naive",
  掛かる: "to take, hang", 可能にする: "to make possible", 処置: "treatment, measure", 有効: "effective, valid", 習う: "to learn", 覆われ: "to be covered",
  対策: "measures, solution", 天国: "heaven", 要因: "factor", 取り入れる: "to adopt, take in", 覚悟: "resolve, readiness", 言うとおり: "as you say", 言う通り: "as you say",
  掛ける: "to hang, put on", 恋しい: "to miss, long for", 合衆国: "the United States", 番: "number, turn", 艦隊: "fleet", 何なん: "what is it?", 何なの: "what is it?",
  兵: "soldier, troops", 論文: "paper, thesis", 満ちる: "to be full", 相談: "consulting, advice", 捧げる: "to offer, devote", わざわざ: "taking the trouble",
  神聖: "holy, sacred", 順調: "going well", 範囲: "range, extent", 爆破: "blowing up", 信仰: "faith", 何と: "what, how!", ものすごい: "incredible, huge",
  物凄い: "incredible, huge", もの凄い: "incredible, huge", 表示: "display", 高度: "advanced; altitude", 寄付: "donation", 見解: "view, opinion",
  よろしく: "please, kind regards", 祝福: "blessing", 優先: "priority", 事はない: "no need to; never", ことは無い: "no need to; never",
  事は無い: "no need to; never", 世間: "the world, society", 喧嘩: "fight, quarrel", 闘う: "to fight", 叩く: "to hit, knock", たたく: "to hit, knock",
  当たり前: "obvious, of course", 腹: "belly, stomach", 周辺: "surroundings, around", 従来: "conventional, so far", もらえる: "can get", 貰える: "can get", なので: "so, because",
  付き: "with, including", 車両: "vehicle, train car", 本人: "that very person", 語: "word, language", 必死: "desperate", 放つ: "to release, shoot", うんざり: "fed up, sick of",
  隊: "unit, corps", 合意: "agreement", 兵器: "weapon", "島|とう": "island", 分解: "taking apart", 心から: "from the heart", おばさん: "aunt, lady", 案: "plan, idea",
  一員: "a member", 何らかの: "some kind of", 余計: "unnecessary, extra", 以下: "or less, below", まとも: "proper, decent", 始末: "dealing with",
  争う: "to fight, compete", 背後: "behind", 飼う: "to keep as a pet", 鳴る: "to ring, sound", 身近: "close, familiar", 以降: "since, from then on",
  関与: "involvement", 不明: "unknown, unclear", 熱心: "eager, passionate", 基盤: "foundation, base", 脳内: "in the brain", 大いに: "greatly, very much", 年間: "a year, per year",
  行き: "going to, bound for", 高価: "expensive", 裸: "naked", 権限: "authority", どうしても: "no matter what", 冷静: "calm, cool", 機関: "agency; engine",
  とんでもない: "outrageous, no way!", 普段: "usually", 援護: "cover, support", 欲しがる: "to want", 発揮: "showing, displaying", 不快: "unpleasant",
  用事: "errand, business", 非: "non-, un-", 無: "nothing, without", はるか: "far, by far", 遥かに: "far, by far", "等|とう": "etc., and so on", 外側: "outside",
  "共|ども": "rude plural", 中毒: "addiction, poisoning", いい子: "good child", 分かんない: "don't know", 分からん: "don't know", 台無しにする: "to ruin", 願い: "wish, request",
  保安官: "sheriff", 姿勢: "attitude, posture", 文章: "writing, sentence", その場: "there, on the spot", 役に立たない: "useless", 主義: "-ism, principle", 役目: "role, duty",
  独り: "alone", 恩恵: "benefit, favor", 時に: "sometimes", 主要: "main, major", ある時: "one time, once", 吐く: "to vomit, exhale", 欠ける: "to lack, be chipped",
  端: "edge, end", なんとか: "somehow, manage to", 女子: "girl, woman", 凶器: "weapon", 郡: "county", もう一人: "another person", もう１人: "one more person", 快適: "comfortable",
  伏せる: "to lie down, duck", 見知らぬ: "strange, unknown", 長官: "director, secretary", 動揺: "being shaken, upset", 争い: "conflict, fight", 当初: "at first",
  空腹: "hunger", やる気: "motivation", 久しぶり: "after a long time", 主な: "main", "主|おも": "main", 過ち: "mistake", 製: "made in, made of", 良くする: "to improve",
  振動: "vibration", 拘束: "restraint, detention", 代償: "price, cost", 警戒: "caution, alert", ごらん: "look, try", 人殺し: "murderer, murder",
  お客様: "customer, guest", 気持ち悪い: "gross, feel sick", 勢い: "force, momentum", そっくり: "exactly like", 照らす: "to light up", 真夜中: "middle of the night",
  口にする: "to say; to eat", 疑い: "doubt, suspicion", 独自: "own, unique", 再現: "recreating", よく言う: "to often say", 刻む: "to carve, cut",
  手順: "procedure, steps", 何でもない: "it's nothing", 浮気: "cheating, affair", 自慢: "bragging, pride", 優勝: "winning, victory", "薬|やく": "medicine, drug",
  負う: "to bear, owe", 何と言う: "what to say or call", 撤退: "withdrawal", つらい: "hard, painful", 宣伝: "promotion, publicity", 公: "public", 一切: "all; not at all",
  沿う: "to go along, follow", 揃う: "to gather, match", 経る: "to go through", 鑑識: "forensics", 盲目: "blind", 開放: "opening up",
  雇われ: "to be hired", 告発: "accusation", よこす: "to hand over, send", "流|りゅう": "style, school", 融合: "fusion", 修正: "correction, fix",
  幼い: "young, childish", 革新: "innovation", 商売: "business", 阻止: "preventing, stopping", 鼓動: "heartbeat", "所|しょ": "place, office",
  認知: "cognition, awareness", 棒: "stick, pole", 勝手: "selfish, one's way", 積極的: "active, eager", 尽くす: "to do one's best", 墜落: "crash", 操縦: "piloting",
  こりゃ: "this is", 経路: "route", 公表: "making public", 合図: "signal", 比較的: "relatively", 身元: "identity", 運: "luck", この辺: "around here", この辺り: "around here",
  悲惨: "terrible, tragic", "値|あたい": "value", "値|ち": "value", 遡る: "to go back in time", さかのぼる: "to go back in time", 面会: "visit, meeting",
  こっそり: "secretly", いきなり: "suddenly", 洗練: "refined", 着替える: "to change clothes", 何事: "what, anything", 犯: "criminal, offender", 発作: "attack, fit",
  許し: "forgiveness", 付き合い: "relationship, dating", どれ位: "how much, how long", どの位: "how much, how long", 見込み: "prospect, chance",
  冷酷: "cruel, heartless", 尾行: "tailing, following", 大嫌い: "to hate", 規律: "discipline", 不気味: "creepy", 無力: "powerless", 容赦: "mercy, forgiveness", 道のり: "way, distance",
  採取: "collecting", 抑圧: "oppression", 明かす: "to reveal", お帰り: "welcome home", 切り替える: "to switch", 仕事場: "workplace", 隊員: "team member", 前向き: "positive",
  せっかく: "after all the effort", 合成: "synthesis", 報われる: "to be rewarded", 偽: "fake, false", 二度: "twice, two times", 独特: "unique, peculiar",
  次々: "one after another", 礼: "thanks, bow", 健康的: "healthy", 有能: "capable", 中退: "dropping out", ううん: "no; um", 係: "person in charge",
  身につける: "to learn, wear", "産|さん": "from, made in", 投与: "giving medicine", 試練: "trial, ordeal", 航海: "voyage", いかなる: "any, whatever", 期限: "deadline",
  この先: "ahead, from now on", こなす: "to handle, manage", 向いている: "to face, be suited", "傍|そば": "side, nearby", 目を見る: "to look in the eyes",
  "その方|そのほう": "that way", 一匹: "one animal", 参る: "to go, come; give up", 刃: "blade, edge", "物|ぶつ": "thing, goods", 婦人: "lady, woman", やり取り: "exchange",
  枠組み: "framework", 資本: "capital", 体制: "system, structure", 眺め: "view", 置き換える: "to replace", 古く: "old, long ago", 本番: "the real thing",
  親愛: "dear, affection", 災害: "disaster", 旦那: "husband, master", 公正: "fair, fairness", 此奴: "this guy", 売人: "dealer", 埋め込む: "to embed",
  解除: "cancel, release", 休ませる: "to let rest", 大金: "a lot of money", 発する: "to give off, emit", ぴったり: "perfectly, exactly", 控える: "to refrain from",
  是非: "definitely, please", 民族: "ethnic group", あんなに: "so much, that much", 想定: "assumption", 投入: "putting in, adding", 生きていく: "to live on", 恵み: "blessing",
  界: "world of, community", 手伝い: "help, helper", 連行: "taking away", いよいよ: "at last, finally", 化け物: "monster", 同期: "same class; in sync",
  歳: "years old, age", 手を握る: "to hold hands", すっごい: "very, super", 審査: "screening, review", 繊細: "delicate, sensitive", たっぷり: "plenty, a lot",
  強み: "strength, advantage", 上空: "up in the sky", 切除: "surgical removal", 知らず: "not knowing", じっくり: "carefully, slowly",
  無駄にする: "to waste", 努める: "to try hard", 障壁: "barrier", 重なる: "to overlap, pile up", 盗聴: "wiretapping", あの娘: "that girl", 筋: "line, plot, muscle",
  身分: "identity, status", 地方: "region, countryside", 通用: "to work, be valid", 装う: "to pretend, dress up", 知事: "governor", お返し: "return, payback",
  勲章: "medal", でないと: "otherwise, unless", でなければ: "otherwise, unless", 危うい: "dangerous, risky", 危うく: "almost, nearly", "主|しゅ": "the Lord; main",
  "主|ぬし": "owner, master", 幻想: "illusion, fantasy", 刻印: "mark, engraving", 手間: "effort, trouble", 活躍: "active role", 年分: "years' worth", 偽物: "fake",
  木々: "trees", 穴を開ける: "to make a hole", 専念: "focusing on", 雷: "thunder, lightning", 一定: "fixed, constant", 愛人: "mistress, lover", 共同体: "community",
  就く: "to take a job", 堂々: "dignified, boldly", 笑える: "can laugh; funny", 見覚え: "recognition", 菌: "germ, bacteria", 予感: "hunch, feeling",
  弟子: "disciple, pupil", そっと: "gently, quietly", 交際: "dating, association", 曰く: "says, according to", 理屈: "reason, logic", "表|おもて": "front, outside",
  感心: "being impressed", 黒幕: "mastermind", 爺さん: "old man, grandpa", 元に戻す: "to put back", 自分らしい: "like oneself",
  善意: "good will", 足止め: "being stuck", 見合う: "to match, be worth", 日常的: "everyday, daily", 配列: "sequence, array", 普及: "spread, popularity",
  比喩: "metaphor", 紀元前: "BC", 細工: "workmanship, trick", そう言われる: "to be told so", 素直: "honest, obedient", 出頭: "turning oneself in", 頭脳: "brain, brains",
  通訳: "interpreter", あくまで: "to the end, strictly", 合流: "joining, meeting up", 大人しい: "quiet, well-behaved", 営業: "sales, business",
  進学: "further education", お嬢: "young lady", 果たして: "really, I wonder", よっぽど: "a lot, really", 傾く: "to lean, tilt", しろと言う: "to tell to do",
  経緯: "how it came about", 火災: "fire", 間隔: "interval, gap", 格闘: "fight, struggle", "品|ひん": "item, goods", 給う: "please do", 工作: "crafts; secret work",
  罪のない: "innocent", 推進: "promoting, driving", "水|すい": "water; Wednesday", 仕様: "specification", 旋回: "turning, circling", 声をかける: "to call out to",
  志願: "volunteering", ご両親: "your parents", 代理: "substitute, proxy", 稼げる: "can earn", 買収: "buyout, bribery", 駆り立てる: "to drive, urge on",
  "帯|たい": "zone, band", 都合: "convenience", "上|じょう": "on; in terms of", "家|け": "family, house of", "家|か": "-ist, expert", "種|しゅ": "species, kind",
  "星|せい": "planet, star", "術|すべ": "way, means", "空|から": "empty", 顏: "face", ひとつ目: "first", "生|せい": "life", "側|そば": "close by, next to",
  "人気|ひとけ": "sign of people",
  "笑|わらい": "laughter, LOL", 笑: "laughter, LOL", 拍手: "applause", 実際: "actual, in fact", 確認: "checking, confirming", 完全: "complete, perfect",
  "人|じん": "-ian, -ese; person", 連れて行く: "to take along", 部分: "part", 様子: "how it looks, state", 移動: "moving, movement", 装置: "device",
  姿: "figure, appearance", 生徒: "student, pupil", 行われる: "to be held, done", 代わり: "instead, substitute", 選択肢: "option, choice", "風|ふう": "way, manner; like",
  限る: "to limit, restrict", 奪う: "to take away, steal", 全: "all, whole", 従う: "to obey, follow", 向ける: "to turn, point at", 今すぐ: "right now",
  部下: "subordinate, staff", 信用: "trust", 出来事: "event, happening", 土地: "land", 上がる: "to rise, go up", 同様: "same, similar", 解放: "release, freeing",
  その通り: "that's right", 混乱: "confusion, chaos", 確か: "certain; if I recall", 扱う: "to handle, treat", 他人: "others, stranger", 共通: "common, shared",
  直接: "direct, directly", 際: "when, occasion", 嫌い: "to dislike, hate", 途中: "on the way, midway", 通る: "to pass through", 事になる: "to end up, come to",
  作り出す: "to create, produce", 警備: "guarding, security", 支配: "rule, control", 日々: "days, every day",
  仕組み: "how it works, system", 接触: "contact", "辛い|つらい": "painful, hard", 同様に: "likewise, similarly", 脚: "leg", "通り|どおり": "according to, as",
  抱く: "to hold, hug", 合わせる: "to match, combine", 程: "extent, about", 違いない: "surely, no doubt", そのもの: "itself", 成果: "result, outcome",
  思い: "feeling, thought", 傷つける: "to hurt, wound", 追跡: "chase, tracking", 導く: "to lead, guide", 表す: "to show, represent", 全員: "everyone",
  連絡: "contact, message", 考え: "idea, thought", 取り戻す: "to get back", 何でも: "anything, everything", 基本的: "basic, fundamental", 豊か: "rich, abundant", 特徴: "feature, trait",
  ちょっとした: "slight, small", "分|ぶん": "part, amount", 全然: "not at all, totally", 回線: "line, connection", 練り直す: "to rework", 指導教官: "instructor, advisor",
  焼き付ける: "to burn in", 身に付ける: "to learn, wear", 読み流す: "to skim", 収穫: "harvest, gain", 一羽: "one bird", "企み|たくらみ": "plot, scheme", 停止: "stopping",
  操作: "operating, control", 把握: "grasp, understanding", 概念: "concept, idea", 恐れ: "fear, risk", 化する: "to turn into, -ize", 抜ける: "to come out, leave",
  取り上げる: "to take up, seize", 夫人: "Mrs., wife", 構成: "structure, makeup", "民|たみ": "the people", "富|とみ": "wealth", 低下: "decline, drop",
  離す: "to let go, separate", 立てる: "to set up, make", 殺し: "killing, murder", 生かす: "make use; keep alive", 活かす: "to make use of", 切断: "cutting off",
  群れ: "flock, herd, crowd", 対立: "conflict, opposition", 爪: "nail, claw", 訳じゃない: "it doesn't mean that",
  余地: "room, scope", 演じる: "to act, play", 代表: "representative", 気にかける: "to care about", 手配: "arranging; wanted", 変身: "transformation",
  固定: "fixing in place", 突っ込む: "crash into, stick in", 売れる: "to sell, be popular", 生息: "living, inhabiting", 結末: "ending, outcome", 好み: "taste, preference",
  抜き: "without", いい人: "good person", 照明: "lighting", 緊急: "urgent, emergency", 見張る: "to watch, guard", 運営: "running, management",
  目を向ける: "to look at, turn to", 作用: "action, effect", 無くなる: "to run out, be gone", 一連: "a series of", 耳を傾ける: "to listen to", 変革: "change, reform",
  発射: "launch, firing", 見方: "view, way of seeing", 効く: "to work, have effect", 同士: "fellow, each other", 越える: "to cross, exceed", 体内: "inside the body",
  性質: "nature, property", 占める: "to occupy, make up", 被験者: "test subject", 入手: "getting, obtaining", 見出す: "to find, discover", 働き: "work, function",
  突き刺す: "to stab, pierce", 無意味: "meaningless", 生存: "survival", 区画: "section, block", 回収: "collecting, recovery", 整理: "sorting, organizing",
  作動: "operating, working", 着ける: "to wear, put on", いい感じ: "nice, looking good", 哀れ: "pitiful, poor", 手を出す: "to lay hands on", 遠慮: "holding back",
  復帰: "return, comeback", 処分: "disposal, punishment", 驚異的: "amazing, phenomenal", 殺る: "to kill", 多すぎる: "to be too many", 多過ぎる: "to be too many",
  決意: "resolve, decision", どうにか: "somehow", 要点: "main point", 流される: "to be swept away", "小|しょう": "small", 仲: "relationship",
  定める: "to set, decide", 派: "group, faction", 手短: "brief", 腐敗: "decay, corruption", 集合: "gathering; set", 何日: "date; how many days", 物理: "physics",
  この手: "this kind of", 勢力: "power, influence", 予備: "reserve, spare", 機密: "secret, classified", 心当たり: "idea, clue", 申し出: "offer",
  "術|じゅつ": "art, technique", 傲慢: "arrogant", 一人一人: "each one", 肥満: "obesity", 注意深い: "careful", 暴く: "to expose", "証|あかし": "proof, sign",
  放出: "release, emission", 再発: "relapse, recurrence", 専用: "for exclusive use", 経過: "passing, progress", 堕落: "corruption, decline", 交代: "change, shift",
  合格: "passing a test", 後にする: "to leave; do later", 分断: "division", 一応: "in case; sort of", どうでも良い: "doesn't matter", どうでもいい: "doesn't matter",
  発信: "sending out", 貧困層: "the poor", 事前: "in advance, prior", 見当: "guess, idea", とてつもない: "extraordinary, huge", 家を出る: "to leave home",
  追い込む: "to corner, drive in", 害: "harm", 往復: "round trip", 一時停止: "pause", "副|ふく": "vice-, assistant", 生き抜く: "to survive", "観|かん": "view of",
  知人: "acquaintance", 仕切る: "to run, manage", 一環: "a part of", やりとり: "exchange", 真っ先: "the very first", 練る: "to work out, polish", 見極める: "to find out, judge",
  赦す: "to forgive", いい加減にする: "to cut it out", 挙動: "behavior", 軌跡: "track, path", 受け止める: "to take, accept", 組み立て: "assembly",
  仮想: "virtual", 送り出す: "to send out", 回り: "around", 評決: "verdict", 留める: "to fasten, keep", 凶: "evil, bad luck",
  "人|ひと": "person, people", 必要: "needed, necessary", 分かる: "to know, understand", 分る: "to know, understand", 解る: "to know, understand",
  判る: "to know, understand", 方法: "way, method", 最初: "first, beginning", 起きる: "to happen, wake up", つまり: "in other words", 起こる: "to happen",
  探す: "to look for", 得る: "to get, gain", 助ける: "to help, save", 帰る: "to go home, return", 全部: "all, everything", 頼む: "to ask for, to order", 本当: "really; true",
  準備: "preparation", 出す: "to take out, put out", 望む: "to want, wish for", "下|した": "under, below", かなり: "quite, pretty", そういう: "that kind of",
  乗る: "to get on, ride", 救う: "to save", 時代: "era, age", 進む: "to move forward", 進める: "to go ahead with", あらゆる: "every, all kinds of",
  異なる: "to be different", 今夜: "tonight", 以外: "except, other than", 病気: "sick, illness", 楽しい: "fun", 間違う: "to be wrong", まるで: "just like, as if",
  薬: "medicine, drug", 機会: "chance, opportunity", 思い出す: "to remember, recall", 似る: "to be like, resemble", 助け: "help", こういう: "this kind of", 種類: "kind, type",
  それでも: "even so, still", 件: "matter, case", 企業: "company", もう一度: "once more, again", 残り: "the rest", 疑問: "question, doubt", 量: "amount",
  賢い: "smart, wise", 父さん: "dad", 関係ない: "nothing to do with", 色: "color", 育つ: "to grow up", 旅: "trip, journey", 願う: "to hope, wish",
  検査: "test, inspection", 位置: "position", 集中: "focusing", 降りる: "to get off, go down", 改善: "improvement", 同僚: "colleague", 現代: "modern times",
  気にする: "to care, worry", 付ける: "to put on, attach", 下がる: "to go down, back off", 反対: "opposite, against", 笑い: "laughter, laugh", 専門家: "expert",
  殴る: "to hit, punch", やっと: "finally", 大: "big, large", 驚くべき: "amazing", 建築: "architecture", 狂う: "to go crazy", 必要ない: "not needed", 雇う: "to hire",
  遺体: "dead body", 回る: "to go around, turn", 内部: "inside", その他: "others, the rest", 授業: "class, lesson", 誘拐: "kidnapping", 満足: "satisfied, content",
  流れる: "to flow", 権力: "power", 目の前: "in front of you", 軍隊: "army, military", 出発: "departure, leaving", 細菌: "bacteria", 立派: "splendid, great",
  帰ってくる: "to come back", 生き物: "living creature", 足りない: "not enough, lacking", どんなに: "no matter how", 述べる: "to state, say", 夢中: "obsessed, absorbed",
  援助: "aid, help", 世の中: "the world, society", 英国: "Britain, UK", 孤独: "loneliness", 傷つく: "to get hurt", 非難: "blame, criticism", 構築: "building",
  そろそろ: "about time, soon", 近所: "neighborhood", 現状: "current situation", およそ: "about, roughly", 大半: "most, majority", 光栄: "honor", 作家: "writer, author",
  悪化: "getting worse", 案内: "showing around", 噂: "rumor", 保存: "saving, storing", 綺麗: "beautiful, clean", 解明: "clarifying, solving",
  除く: "to except, remove", 世界的: "global, worldwide", 味: "taste, flavor", 糞: "shit, damn", 値する: "to be worth, deserve", 禁止: "ban, prohibited",
  贈り物: "gift, present", 結婚式: "wedding", 活用: "making use of", 通す: "to let through", 伝え: "telling, message", 戦士: "warrior", かかわらず: "despite, regardless",
  やがて: "eventually, soon", 中央: "center, middle", 休暇: "vacation, holiday", 辞める: "to quit, resign", 逃がす: "to let go, set free", 不足: "lack, shortage",
  応答: "response, reply", 賛成: "agreement, in favor", ふざける: "to joke, mess around", 倉庫: "warehouse, storage", じっと: "still, motionless",
  結合: "bond, combination", 無限: "infinite", 載せる: "to put on, publish", 構わない: "doesn't matter, fine", 前進: "moving forward", 促す: "to encourage, urge",
  晩: "night, evening", 殆ど: "almost, mostly", 誤る: "to be wrong", 設立: "founding", 海岸: "coast, beach", 必ずしも: "not necessarily", 修復: "repair, restoration",
  試験: "test, exam", 司令官: "commander", その上: "on top of that", 職業: "profession, job", 握る: "to hold, grip", 特性: "trait, property",
  操る: "to control, handle", 放す: "to let go", 未知: "unknown", 溢れる: "to overflow, be full", あふれる: "to overflow, be full", 誇りに思う: "to be proud of",
  専門: "specialty", 怯える: "to be scared", 他者: "others", 目立つ: "to stand out", 視覚: "vision, sight", ありがたい: "thankful, grateful", 交流: "interaction, contact",
  馬鹿げる: "to be ridiculous", 生まれ: "born, birth", 班: "team, squad", 起動: "starting, activating", 儀式: "ritual, ceremony", 接近: "approaching",
  最適: "best, most suitable", 襲撃: "attack, raid", 手を貸す: "to lend a hand, help", "土|つち": "soil, dirt, earth", 人間関係: "relationships",
  降ろす: "to lower, drop off", 下ろす: "to put down; grate", 共同: "joint, shared", 地点: "point, spot", もしかしたら: "maybe, perhaps", 紛争: "conflict",
  多数: "many, large number", 小僧: "kid, boy", 活性化: "activation", 排出: "emission, discharge", 組み合わせる: "to combine", 不可欠: "essential", 救われる: "to be saved",
  潜入: "going undercover", 提示: "presenting, offering", 上る: "to go up, climb", 変換: "conversion, change", 組み込む: "to build in, insert", 円: "circle, yen",
  奥: "the back, inside", 隣人: "neighbor", 笑い声: "laughter", 送信: "sending", 回答: "answer, reply", 直ちに: "immediately", 出産: "giving birth", 歴史上: "in history",
  軍人: "soldier", できるだけ: "as much as possible", 助けになる: "to help", さようなら: "goodbye", 融資: "loan", 履く: "to wear, put on", 出席: "attending", 劇場: "theater",
  進行: "progress", 片方: "one of two, one side", ともかく: "anyway", 像: "statue, image", 出現: "appearing", 患う: "to suffer from", 人材: "talented people",
  回避: "avoiding", 玄関: "front door, entrance", 探求: "exploring, search", 貼る: "to stick, put up", 強制: "forcing, compulsion", ばあちゃん: "grandma",
  経歴: "background, career", 仲良く: "getting along well", 製作: "production, making", 頼み: "favor, request", たまたま: "by chance, happen to",
  押さえる: "to hold down", 連続: "in a row, series", 思い浮かべる: "to think of, imagine", 警報: "alarm, warning", 決心: "decision", 治る: "to heal, get better",
  住人: "resident", ネット上: "online", 衣装: "costume", 惹かれる: "to be attracted to", この前: "recently, last time", 欠陥: "flaw, defect", 探し出す: "to find, track down",
  彫刻: "sculpture", 無意識: "unconscious", 数人: "a few people", 種族: "species, race", 預かる: "to keep, look after", 道徳的: "moral", 形作る: "to shape, form",
  予言: "prophecy, prediction", 拒絶: "rejection, refusal", 事柄: "thing, matter", 邪悪: "evil", 百万: "one million", 風景: "landscape, scenery",
  必要性: "need, necessity", 忠実: "loyal, faithful", 刺激的: "exciting", に従って: "according to", 裏切り者: "traitor", 最終: "final, last", 言い換える: "to say another way",
  高齢者: "elderly person", 推定: "estimate", 遺産: "legacy, inheritance", 安価: "cheap", お別れ: "goodbye", 単独: "alone, solo", 容疑: "suspicion, charge",
  実在: "real existence", いわば: "so to speak", 結びつく: "to be connected", とどまる: "to stay, remain", 留まる: "to stay, remain", 版: "version, edition",
  気の毒: "poor thing, sorry", 強烈: "intense, strong", 行ってくる: "to go, I'm off", 関わり: "connection, relation", 死人: "dead person", 感知: "sensing, detection",
  不能: "unable, impossible", 地下室: "basement, cellar", 蘇る: "to come back to life", 廊下: "hallway, corridor", 反乱: "rebellion", 色んな: "many kinds of",
  謙虚: "humble, modest", 下手: "bad at, poor", 見出し: "headline", 無数: "countless", 乾燥: "dry, drying", 南極: "Antarctica", 両者: "both", "向う|むかう": "to head for, to face",
  魅了: "to fascinate", 復元: "reconstruction", 住宅: "housing, house", 見直す: "to review, rethink", 足りる: "to be enough", めっちゃ: "really, super", 変異: "mutation",
  灰色: "gray", 続き: "the rest, sequel", 伝達: "communication", 詰まる: "to be clogged, full", 持ち上げる: "to lift up", 服役: "serving time in jail",
  港: "port, harbor", 再構築: "rebuilding", 陰謀: "conspiracy, plot", きつい: "tight, tough", 空中: "in the air", 青年: "young man", 字: "letter, handwriting",
  出番: "one's turn, cue", 我が家: "our home", かぶる: "to wear; to overlap", 欠点: "flaw, fault", 返る: "to come back", 天: "heaven, sky", 尽きる: "to run out",
  解雇: "firing, dismissal", 疑問に思う: "to wonder", 活発: "active, lively", はっきり言う: "to speak clearly", 黙示録: "the Apocalypse", 新人: "newcomer, rookie",
  発行: "issue, publication", 暴動: "riot", 前提: "premise, assumption", 正当: "just, legitimate", 存続: "survival", 付近: "vicinity, near", 景色: "view, scenery",
  妨げる: "to prevent, disturb", 出来るだけ: "as much as possible", だいぶ: "quite a lot", 持ち出す: "to bring up, remove", 再度: "again", でかい: "big, huge", 群衆: "crowd",
  征服: "conquest", 上回る: "to exceed, surpass", 絞る: "to narrow, squeeze", 諜報: "intelligence, spying", 弱点: "weakness", 用心: "caution, care",
  遮断: "cutting off, block", 危険性: "risk, danger", 暴露: "exposing, revelation", 帰り: "way home, return", 決定的: "decisive, critical",
  乗っ取る: "to hijack, take over", 寛大: "generous, tolerant", 繊維: "fiber", みなす: "to consider, regard", 見なす: "to consider, regard",
  電話をかける: "to make a phone call", 老化: "aging", とりわけ: "especially", 別れ: "goodbye, breakup", 行なう: "to do, to hold", 一枚: "one sheet",
  空想: "fantasy, daydream", 整える: "to arrange, prepare", まさしく: "exactly", 視線: "gaze, eyes", 主任: "chief, head", 服装: "clothes, dress",
  器具: "tool, instrument", 台無し: "ruined", 幅広い: "wide, broad", 損なう: "to harm, damage", 急激: "rapid, sudden", 原動力: "driving force", 生き続ける: "to live on",
  食い止める: "to stop, hold back", 個性: "personality", 慌てる: "to panic, rush", 階: "floor", 身の回り: "around you", 原子力: "nuclear power", もう一回: "once more, again",
  注入: "injection", 落書き: "graffiti, doodle", 派手: "flashy, showy", 説明がつく: "to be explained", 腰: "lower back, waist", 救い: "salvation, help",
  仕掛け: "trick, device, trap", 天体: "heavenly body", 論争: "controversy, debate", 瞳: "eyes, pupil", 思想: "idea, ideology", 出くわす: "to come across",
  事実上: "virtually, in effect", 見通し: "outlook, prospect", 迎えに行く: "to go to pick up", 育む: "to nurture, foster", バカげる: "to be ridiculous",
  ばかげる: "to be ridiculous", 工作員: "agent, spy", 洞察: "insight", 杖: "stick, cane, wand", 保全: "conservation", 生き返る: "to come back to life", 衝撃的: "shocking",
  記念: "marking an occasion", 固まる: "to harden, freeze", 押し入る: "to break in", 分割: "division, splitting", 声明: "statement", 皆殺し: "massacre, kill all",
  おとなしい: "quiet, well-behaved", 進路: "course, path", 変人: "weirdo, eccentric", 部署: "department, post", 神経細胞: "nerve cell, neuron", 正当化: "justification",
  終る: "to finish, end", 救世主: "savior, messiah", 中佐: "commander", 昇る: "to rise", 規定: "rule, regulation", 手足: "arms and legs", くっつく: "to stick to",
  収容: "housing, holding", 説得力: "persuasiveness", 言うまでもない: "needless to say", 流出: "leak, spill", 支配者: "ruler", 用途: "use, purpose", 民間人: "civilian",
  差し出す: "to hold out, offer", 保護区: "reserve, sanctuary", 解体: "dismantling", 告訴: "charge, accusation", 一つ一つ: "one by one, each", 必須: "essential",
  試作品: "prototype", 手を伸ばす: "to reach out", 投げかける: "to raise, throw at", 歩道: "sidewalk", 魔法使い: "wizard, magician", 軽減: "reduction, relief",
  読み取る: "to read", 先端: "tip, leading edge", 他のもの: "something else", 押し付ける: "to impose, push onto", 長寿: "long life, longevity", 溝: "groove, gap, ditch",
  交差点: "intersection", 幹部: "executive, leader", 運用: "operation, use", 模索: "searching for a way", 奥深い: "deep, profound", 小便: "piss, urine",
  創造力: "creativity", さらなる: "further", 同等: "equal, equivalent", 諸島: "islands", 辺り: "around, area", 借り: "debt, owing", 統制: "control",
  相手にする: "to deal with", 同志: "comrade", 礼儀正しい: "polite", 別名: "alias, other name", 住居: "home, dwelling", 稼働: "running, operation", 馬車: "carriage",
  有力: "powerful, leading", 全滅: "wiped out", 設計図: "blueprint, plan", 推理: "deduction, reasoning", 肉体的: "physical", 念のため: "just in case",
  若干: "a bit, some", 過酷: "harsh, severe", 小切手: "check, cheque", 難題: "difficult problem", 浄化: "purification", 店員: "shop clerk", 最小限: "minimal, minimum",
  博士号: "PhD, doctorate", 授かる: "to be given", 画期的: "groundbreaking", 火をつける: "to light, ignite", 独身: "single, unmarried", 最優先: "top priority",
  荒らす: "to damage, raid", 映す: "to show, reflect", 悩ます: "to trouble, bother", 危険を冒す: "to take a risk", 遭う: "to meet with, suffer", 忍耐: "patience",
  上着: "jacket, coat", 閉まる: "to close", 叫び: "scream, cry", 闘争: "struggle, fight", 和らげる: "to ease, relieve", 裏口: "back door", 役立てる: "to make use of",
  発つ: "to leave, depart", 麻酔: "anesthesia", 階層: "layer, level, class", 苦悩: "suffering, anguish", 薬品: "drug, chemical", 任意: "voluntary, any",
  創り出す: "to create", 引っかかる: "to get stuck, caught", 近隣: "neighborhood", 救急: "emergency", 協働: "working together", 木材: "wood, lumber",
  結婚生活: "married life", 済みません: "I'm sorry, excuse me", 日中: "daytime; Japan-China", 思い込み: "assumption, bias", 演劇: "theater, drama", 要は: "basically, in short",
  増大: "increase", 力を貸す: "to help", 同胞: "brothers, countrymen", 重荷: "burden", 管: "tube, pipe", 宿: "inn, lodging", 有意義: "meaningful", 代替: "alternative",
  好意: "kindness, favor", 呼び起こす: "to evoke, wake up", 駆けつける: "to rush over", 結束: "solidarity, unity", 行使: "exercising, using", 怒鳴る: "to yell, shout",
  見過ごす: "to overlook, miss", 興味ない: "not interested", 実力: "real ability", 上級: "senior, advanced", 娯楽: "entertainment", 草原: "grassland, meadow",
  看板: "sign, signboard", 裏切り: "betrayal", 接点: "connection, contact", 気づき: "awareness, noticing", 採る: "to take, adopt", 勝る: "to be better than",
  伐採: "logging, cutting", 類似: "similarity", 残骸: "wreckage, remains", 金融: "financial, finance", 留守: "not at home, away", 塞ぐ: "to block, cover",
  滑る: "to slip, slide", 冒す: "to risk", 供述: "statement", でたらめ: "nonsense, random", 欠かせない: "essential, vital", 煙草: "cigarette, tobacco",
  タバコ: "cigarette, tobacco", 介護: "care, nursing", 元に戻る: "to go back to normal", 立ち直る: "to recover", 要す: "to take, need", 要する: "to take, need",
  全米: "all of the US", 衰える: "to decline, weaken", 取りかかる: "to start on", 足る: "to be enough", 優雅: "graceful, elegant", 潜在的: "potential", 近道: "shortcut",
  記入: "filling in", 居住: "living, residence", 裏側: "the back, other side", 逃亡者: "fugitive", 並み: "as good as, average", 反抗: "resistance, defiance",
  大麻: "marijuana", 反する: "to go against", 定期的: "regular", 聡明: "intelligent, bright", 管理人: "janitor, caretaker", 貸し: "a favor owed, loan", 要望: "request",
  不可解: "mysterious", 過激: "radical, extreme", 思い浮かぶ: "to come to mind", 攻撃的: "aggressive", 補助: "assistance, aid", 放射能: "radiation",
  辿り着く: "to reach, arrive", 背を向ける: "to turn one's back", 代理人: "agent, deputy", 走らせる: "to make run, drive", 説く: "to preach, explain", 弦: "string",
  控えめ: "modest, moderate", 変容: "transformation", 思い起こす: "to remember, recall", 譲る: "to give up, yield", 無償: "free of charge", 樽: "barrel",
  拳銃: "handgun", 匹敵: "being equal to", 生まれつき: "born with, by nature", 紙幣: "bill, paper money", 窒息: "choking, suffocation", "都|みやこ": "capital, city",
  着せる: "to dress, put on", 投じる: "to put in, invest", 気楽: "easy, carefree", 時として: "sometimes", 卑劣: "dirty, despicable", 響き: "sound, echo",
  肥料: "fertilizer", 媒介: "carrying, mediation", 有権者: "voter", 天然: "natural", 乱暴: "rough, violent", もったいない: "a waste", 不適切: "inappropriate",
  実態: "reality, true state", 脆弱: "vulnerable, fragile", ろくでなし: "good-for-nothing", 腹を立てる: "to get angry", この結果: "as a result", 感じ取る: "to sense",
  髭: "beard, moustache", うろつく: "to hang around", 手入れ: "care, upkeep", 気まずい: "awkward", 陰: "shadow, behind", 宿る: "to dwell, live in",
  募る: "to recruit; to grow", 観衆: "audience, crowd", 大都市: "big city", 住まい: "home, dwelling", 引力: "gravity, attraction", 輝き: "shine, glow",
  先入観: "prejudice, bias", 確証: "proof, confirmation", 策略: "trick, scheme", 拉致: "abduction", 着目: "focusing on", 監房: "prison cell",
  復興: "recovery, rebuilding", 指図: "orders, instructions", 更なり: "further", もしかすると: "maybe, perhaps", 先導: "leading the way", 上等: "good, excellent",
  吐き出す: "to spit out", 死骸: "carcass, dead body", 浸透: "spreading, soaking", 熱意: "enthusiasm, passion", 勘: "instinct, intuition", 寸前: "on the verge of",
  不法: "illegal", 海兵: "marine", 背く: "to disobey", 緩和: "easing, relief", 思い通り: "as one wants", 小人: "dwarf, tiny person", 海馬: "hippocampus",
  仲間たち: "friends, companions", し過ぎる: "to do too much", 豪華: "luxurious, fancy", 際立つ: "to stand out", おびえる: "to be scared", 密告: "tip-off, informing",
  方式: "method, system", 差し込む: "to plug in; shine in", ご案内: "guiding, information", 労力: "effort", 諜報員: "secret agent", 発火: "catching fire",
  見下ろす: "to look down at", 退役軍人: "veteran", 偉い: "great, important", 生き生き: "lively, vivid", 上院: "the Senate", 短剣: "dagger", 牧場: "ranch, farm",
  溶け込む: "to blend in", 到来: "arrival", 顕著: "remarkable, notable", 失恋: "heartbreak", 病原菌: "germ, pathogen", 貧乏: "poor", 極度: "extreme",
  無秩序: "chaos, disorder", 取っておく: "to keep, save", 在住: "living in", 感想: "thoughts, impression", 負傷者: "wounded person", 司る: "to govern, control",
  持続: "lasting, continuing", "品|しな": "item, goods", 道に迷う: "to get lost", 悲鳴: "scream", 粉: "powder, flour", 痕: "mark, trace", 乗り切る: "to get through",
  打ち勝つ: "to overcome", 映画館: "movie theater", 薬剤: "drug, medicine", 近代: "modern times", 病室: "hospital room", 化粧: "makeup", 陸上: "athletics; on land",
  幸せにする: "to make happy", 環境に優しい: "eco-friendly", 暴走: "going out of control", 疾病: "disease", 無理やり: "by force", 成す: "to make, form",
  縫う: "to sew, stitch", 記念日: "anniversary", 不潔: "dirty, filthy", 締める: "to tighten, fasten", それ程: "that much", お菓子: "sweets, candy", 生後: "since birth",
  負け: "losing, defeat", 育成: "training, raising", 有毒: "toxic, poisonous", 生意気: "cheeky", 作曲: "composing music", 出身地: "birthplace", 惹きつける: "to attract",
  転移: "spreading; transfer", 結果的に: "as a result", 敵対: "hostility", ちっぽけ: "tiny", 使い道: "use, way to use", 愛らしい: "adorable, lovely", 中核: "core",
  二階: "upstairs, 2nd floor", 引き取る: "to take in, collect", 未熟: "immature, unripe", 或いは: "or", 装飾: "decoration", 保健: "health", 切望: "longing, craving",
  ごまかす: "to cheat, cover up", 誤魔化す: "to cheat, cover up", 早急: "quick, urgent", 関連付ける: "to associate, link", 難解: "difficult, obscure",
  本格的: "authentic, serious", 尺度: "scale, measure", 血まみれ: "bloody", 取って来る: "to go and get", 主催: "hosting", 手を引く: "to back out", 弁護人: "defense lawyer",
  目を通す: "to look over", 知らす: "to inform", 見学: "tour, visit", 目新しい: "new, novel", アル中: "alcoholic", 失明: "going blind", 身に着ける: "to wear, learn",
  偽る: "to lie, pretend", 体型: "body shape", 医薬品: "medicines, drugs", 向かい: "across, opposite", 変貌: "transformation", 組合: "union",
  解き明かす: "to solve, figure out", 四角: "square", しょっちゅう: "all the time", 演習: "exercise, drill", 中でも: "especially", 生き残り: "survivor, survival",
  崩す: "to break, upset", 作業員: "worker", 斬新: "new, novel", 感銘を受ける: "to be impressed", 心理: "psychology", 閲覧: "viewing, browsing", 彫像: "statue",
  炉: "furnace, reactor", 切り刻む: "to cut into pieces", のんびり: "relaxed, leisurely", 強固: "strong, robust", 就任: "taking office", 生理: "period, physiology",
  片づける: "to clean up, tidy", 銃撃戦: "gunfight", 楽しませる: "to entertain", 義理: "in-law, duty", 店舗: "store, shop", 仕留める: "to kill, bring down",
  横軸: "horizontal axis", 耳を貸す: "to listen to", 大して: "not very, not much", 乏しい: "scarce, poor", 又は: "or", 取って代わる: "to replace", 不倫: "affair, adultery",
  食生活: "diet, eating habits", 増強: "strengthening", 一団: "group, bunch", 収容所: "camp, prison camp", 全般: "in general, overall", 百年: "a hundred years",
  奏者: "player, musician", 目印: "mark, landmark", 加工: "processing", 辺: "area, edge", 潜在意識: "the subconscious", やり過ぎる: "to go too far",
  上層部: "top management", 慣習: "custom, practice", 不確か: "uncertain", 洗浄: "cleaning, washing", 大切な人: "loved one", 就職: "getting a job", 指名: "nomination",
  記念碑: "monument, memorial", 栄誉: "honor", 推し進める: "to push forward", 書き込む: "to write in", "刑|けい": "sentence, penalty", 荒廃: "devastation, ruin",
  皆無: "none at all", 所在: "whereabouts", 取り憑かれる: "possessed; obsessed", 憂鬱: "depressed, gloomy", 傷口: "wound", 変に: "strangely", 次々に: "one after another",
  行き詰まる: "to get stuck", 話題になる: "to be talked about", 寮: "dormitory", 発電機: "generator", 見習う: "to learn from, copy", 底辺: "bottom, base", 運河: "canal",
  超音波: "ultrasound", 絶つ: "to cut off", 管理者: "administrator", 照射: "irradiation, light", 学期: "semester, term", 点数: "score", 犠牲を払う: "to make sacrifices",
  出向く: "to go to", 危害: "harm", 内蔵: "built-in", 窮地: "tight spot", 手柄: "credit, achievement", 詮索: "prying", 夕飯: "dinner, supper",
  突起: "bump, projection", 見舞われる: "to be hit by, suffer", 指針: "guideline, compass", 手始め: "start", 保安: "security", 迄: "until", 関係を持つ: "to have relations",
  良さ: "good quality, beauty", 母国語: "native language", 金銭的: "financial", 通称: "nickname, known as", 講演者: "speaker", くっつける: "to put together",
  適任: "right for the job", 図形: "shape, figure", 課長: "section chief", 理念: "principle, ideal", 共生: "living together", 災難: "disaster, trouble",
  成り行き: "course of events", 高すぎる: "too high, expensive", 再起動: "restart, reboot", 魅惑的: "fascinating", 子守: "babysitting", 潜伏: "hiding, lurking",
  徹底: "thoroughness", 浸かる: "to soak in", 急ぎ: "urgent, hurry", 発現: "expression", 頭がおかしい: "crazy", 泉: "fountain, spring", 対等: "equal", ついて行く: "to follow",
  目を見張る: "to be amazed", 創設: "founding", 鎮痛剤: "painkiller", 点滅: "flashing, blinking", 乗船: "boarding a ship", 継ぐ: "to inherit, succeed", 沼地: "swamp, marsh",
  希少: "rare", 僧侶: "monk, priest", 縫合: "stitches, suture", ペテン師: "crook, fraud", じっと見る: "to stare", 回復力: "resilience", 偏る: "to be biased, uneven",
  売上: "sales, revenue", 務め: "duty, job", 鍋: "pot; hot pot", 老いる: "to grow old", 巡回: "patrol, rounds", 往々: "often", 育ち: "growing up, raised",
  生まれながら: "by birth, born", 開示: "disclosure", 異論: "objection", 外傷: "injury, trauma", 嫁: "wife, bride", なおさら: "even more", 浮かび上がる: "to emerge, appear",
  当事者: "party involved", 吸引: "suction", 根性: "guts, spirit", 毒物: "poison", 抗争: "gang war, feud", 局面: "phase, stage", 岸: "shore, bank",
  夕べ: "last night, evening", 分配: "distribution", 撒く: "to scatter, spread", 反発: "backlash, repelling", 概ね: "mostly, largely", 粘菌: "slime mold",
  栄える: "to flourish", 清掃員: "cleaner, janitor", 無駄になる: "to be wasted", 平行: "parallel", 体現: "embodiment", 搭乗: "boarding", 骨組み: "frame, structure",
  傷を負う: "to be wounded", 保管庫: "vault, storage", 包装: "wrapping", 屈辱: "humiliation", 保留: "on hold", 十年: "ten years, decade", 解決方法: "solution",
  サボる: "to skip, slack off", 免許証: "driver's license", 隠蔽: "covering up", 投薬: "medication", 不一致: "mismatch", 教義: "doctrine", この様に: "in this way",
  藻類: "algae", 特質: "characteristic", 野蛮人: "savage, barbarian", ご協力: "help, cooperation", 剥がす: "to peel off", やれやれ: "oh dear, good grief", 色彩: "color",
  山積み: "pile", たとえる: "to compare to", 気晴らし: "distraction, break", 大流行: "big outbreak, craze", 飯: "food, meal", 派閥: "faction", 総統: "leader, führer",
  架空: "fictional, imaginary", 論議: "debate", 支部: "branch, field office", 盗聴器: "bug, wiretap", 今の時代: "this day and age", 飛躍的: "dramatic, huge",
  食える: "can eat", 阻む: "to prevent, block", よみがえる: "to come back to life", 立ち入り禁止: "off-limits", 傾ける: "to tilt, lean", 深み: "depth", 丸ごと: "whole",
  牽引: "towing, pulling", 秘密裏: "in secret", 線維: "fiber", 苦境: "difficult situation", 償い: "making amends", 止む: "to stop", 祝い: "celebration, gift",
  食材: "ingredient, food", 崇高: "noble, sublime", 救援: "rescue, relief", 高齢: "old age", 頭蓋: "skull", 研究開発: "R&D", 突き出す: "to stick out",
  恐れがある: "to be at risk of", 縮める: "to shorten, reduce", 作りだす: "to create", 創りだす: "to create", いちいち: "every single time", 主体: "main part, subject",
  掴まる: "to hold on to", 揺らぐ: "to waver, wobble", お嬢様: "young lady, miss", 宝庫: "treasure trove", 年配: "elderly, older", 亡霊: "ghost",
  転覆: "capsizing, overthrow", 損ねる: "to harm, miss", 封じ込める: "to contain, lock in", 移転: "transfer, moving", 電線: "power line, wire",
  早まる: "to come sooner, rush", 下らない: "stupid, trivial", 気持ちいい: "feeling good, nice", 気持ち良い: "feeling good, nice", 嬢: "Miss", 家中: "all over the house",
  浸る: "to be immersed in", 芽生える: "to sprout, grow", 下水: "sewage", 原始: "primitive", ご苦労: "thanks for the work", 堕ちる: "to fall, sink",
  開拓: "opening up, frontier", 四方: "on all sides, square", 生い立ち: "background, youth", 行って来る: "to go, I'm off", 相続: "inheritance", 当分: "for a while",
  甦る: "to come back to life", 農村: "farm village, rural", なにしろ: "after all, because", 何しろ: "after all, because", 束縛: "restraint, tie",
  取り替える: "to replace, exchange", 大当たり: "jackpot, big hit", 常時: "constantly, always", 目線: "eye level, viewpoint", 同調: "going along, tuning",
  弾道: "trajectory", 小道具: "prop, gadget", 王者: "champion, king", 地味: "plain, modest", 一端: "a part, one end", 降りかかる: "to happen to", 跳ぶ: "to jump",
  三日: "three days, the 3rd", 品種: "variety, breed", 垂れる: "to hang, drip", 枝分かれ: "branching", 人事: "human resources", 声をあげる: "to speak up",
  ひっくり返る: "to flip over", 実験台: "guinea pig, test", 線引き: "drawing a line", 分かつ: "to share, divide", ごちそう: "feast, treat", ご馳走: "feast, treat",
  見送る: "to see off, pass up", 粉砕: "smashing", 忘れ物: "something forgotten", 上流: "upstream, upper part", 荒っぽい: "rough", 障がい: "disability",
  絞り込む: "to narrow down", 質素: "simple, frugal", 寝返る: "to switch sides", もっぱら: "mostly, only", 戦力: "force, useful person", 大小: "large and small",
  ある限り: "as long as there is", 手を入れる: "to put one's hand in", 個室: "private room, stall", 亭主: "husband", 無名: "unknown, nameless",
  すっきり: "refreshed, clear", むかつく: "to be annoyed; sick", 素性: "identity, background", 剥ぐ: "to strip off", 客席: "audience seats", 中流: "middle class",
  要件: "requirement", 点滴: "IV drip", 密: "close, dense", おごり: "treat, my treat", 合同: "joint, combined", 替わる: "to be replaced", 行き過ぎる: "to go too far",
  染色: "staining, dyeing", 弱: "weak, a little under", 橋渡し: "building a bridge", 引っかける: "to trick, hook", 引っ掛ける: "to trick, hook", 上書き: "overwriting",
  化ける: "to change form", 単体: "on its own, single", 乗り換える: "to switch, transfer", 悔やむ: "to regret", 本体: "main body", 芯: "core", 並列: "parallel",
  頭文字: "initials", 草の根: "grassroots", 切り上げる: "to finish, round up", 配当: "dividend", 歩み寄る: "to meet halfway", 機嫌: "mood", 例え: "metaphor, example",
  学年: "school year, grade", 言い始める: "to start saying", 見ず知らず: "complete stranger", 専務: "executive director", 陥落: "fall, collapse", 悟り: "enlightenment",
  うねり: "swell, wave", 満喫: "enjoying fully", 書面: "in writing, document", 対極: "the opposite", 受け身: "passive", 福音: "gospel", 幕開け: "beginning, dawn",
  折り合い: "terms, compromise", のしかかる: "to weigh on", "情|じょう": "compassion, feelings", 活性: "active, activity", 肉食: "meat-eating", 小数: "decimal",
  何れ: "sooner or later", 刷り込む: "to imprint", 商用: "commercial use", 助長: "encouraging, fueling", 身体検査: "body search, checkup", 明細: "detailed statement",
  現す: "to show, appear", 後始末: "cleaning up after", 撮す: "to photograph", 髪を切る: "to cut hair", 揺らぎ: "fluctuation", ゆらぎ: "fluctuation", 一覧: "list",
  桁: "digit", 拍子: "beat, rhythm", 何物: "nothing, what", 傷付く: "to get hurt", 鎮める: "to calm, soothe", 国会: "parliament, the Diet", 結び: "knot, ending",
  遺伝子組み換え: "genetically modified", 市販: "sold in stores", 白紙: "blank paper", 取り合う: "to fight for, deal", 先立つ: "to precede", 他界: "death, passing away",
  早める: "to move up, speed up", 頭取: "bank president", 居留地: "reservation", 統括: "control, supervision", 飛び出る: "to jump out", 凄腕: "great skill, ace",
  何でも無い: "it's nothing", 新聞紙: "newspaper", 抜け道: "loophole, back road", 一次: "primary, first", 首を突っ込む: "to stick one's nose", 定数: "constant",
  宿す: "to carry, harbor", 首席: "top of the class", 張り付く: "to stick to", 戦火: "fires of war", 用を足す: "to use the toilet", 廻る: "to go around, turn",
  中西部: "the Midwest", 臨界: "critical", ゆがむ: "to be distorted", 歪む: "to be distorted", 過失: "fault, mistake", 相対: "relative", 不細工: "ugly, clumsy",
  "帯|おび": "belt, band", 手を取り合う: "to work together", 絶縁: "insulation; cut ties", 堪能: "enjoying fully", 取り押さえる: "to subdue", 区切る: "to divide, mark off",
  儀礼: "ritual, courtesy", 痛手: "heavy blow", 棄てる: "to throw away", 出直す: "to come back later", 困窮: "hardship, poverty", 呈す: "to show, present",
  傷む: "to be damaged, spoil", 損する: "to lose out", 発熱: "fever", 制する: "to control, rule", 読み解く: "to decipher", 冷淡: "cold, indifferent",
  拝む: "to worship, see", 定期: "regular", 酸性: "acidic", 花開く: "to blossom, flourish", 大雑把: "rough, sloppy", 書き残す: "to write down, leave",
  つぶやき: "mutter, tweet", 化身: "incarnation, avatar", 勿体ない: "a waste", 差し伸べる: "to hold out, offer", 水揚げ: "catch of fish", 道を開く: "to pave the way",
  人工物: "man-made object", 生みの親: "creator, real parent", 中華: "Chinese, China", 腐食: "corrosion", 無差別: "indiscriminate", 外来: "outpatient, foreign",
  海草: "seaweed", 割り込み: "cutting in line", 火力: "heat; firepower", 脱落: "dropping out", 雄鶏: "rooster", 薬物中毒: "drug addiction", 終止符: "end, full stop",
  下宿: "boarding house", なすりつける: "to pin on, rub", 締め: "end, closing", 非武装: "unarmed", 構文: "syntax", 触感: "feel, texture", 装具: "gear, brace",
  敬遠: "keeping away from", 道中: "on the way", 鍛錬: "training", 抑え込む: "to suppress, hold", 声がする: "to hear a voice", ぐっと: "a lot, suddenly",
  応急処置: "first aid", 萎縮: "atrophy, shrinking", 担任: "homeroom teacher", 調べる: "to check, look up", 伝える: "to tell, convey", に対する: "toward, against",
  使える: "can use", 変: "strange, weird", 野郎: "bastard, guy", 黙る: "to be quiet, shut up", 捜査官: "investigator, agent", 当然: "of course, natural",
  返す: "to give back, return", 信じられない: "unbelievable", うまくいく: "to go well, work out", 上手くいく: "to go well, work out", 上手く行く: "to go well, work out",
  うまく行く: "to go well, work out", 困難: "difficult, hardship", 確信: "being sure", 永遠: "forever, eternal", 望み: "wish, hope", 予想: "expectation, guess",
  厳しい: "strict, harsh, tough", ほんの: "just a, only", 知らせる: "to let know, inform", 演奏: "playing music", 維持: "keeping, maintaining", 真: "true, real",
  安心: "relief, feeling safe", 侵入: "break-in, invasion", 怖がる: "to be scared", 一致: "match, agreement", 故郷: "hometown, home", 痛い: "painful, hurts; ouch",
  番組: "TV show, program", 手に入る: "to get, obtain", 応じる: "to respond, accept", 果たす: "to fulfill", 講演: "talk, lecture", 無実: "innocent",
  不幸: "unhappy, misfortune", 追い出す: "to kick out, expel", 掴む: "to grab, grasp", つかむ: "to grab, grasp", 高める: "to raise, increase",
  獲得: "winning, acquiring", 抜け出す: "to escape, slip out", 有罪: "guilty", 関わらず: "despite", 連邦: "federal, federation", どうせ: "anyway, after all",
  当てる: "to guess, hit, apply", 資産: "assets, property", 不十分: "not enough", 人気: "popular, popularity", お腹: "stomach, belly", 経営: "running a business",
  ずいぶん: "quite a lot, very", 結びつける: "to connect, link", 数値: "number, value", 排除: "removal, exclusion", 承認: "approval", 重ねる: "to layer, pile up",
  検証: "testing, verifying", 業者: "contractor, dealer", 細かい: "detailed, fine", 列: "line, row", 妨害: "interfering, jamming", 民: "the people",
  放棄: "giving up", 担う: "to bear, play a role", 根拠: "basis, reason", 気はない: "don't intend to", 永久: "forever, permanent", お尻: "butt, bottom",
  尻: "butt, bottom", 帰って来る: "to come back", 再会: "reunion", 生体: "living body, bio-", 騒ぎ: "commotion, fuss", 隠れ家: "hideout", 構想: "vision, plan",
  先程: "earlier, a while ago", 遺伝: "genetics, heredity", 相応しい: "suitable, worthy", ふさわしい: "suitable, worthy", 特有: "unique, typical of",
  固有: "unique, inherent", 消滅: "disappearing", 時代遅れ: "outdated, obsolete", 栽培: "growing, cultivation", できる限り: "as much as possible",
  出来る限り: "as much as possible", 送金: "sending money", 時速: "speed per hour", 上下: "up and down", 同然: "as good as", 償う: "to make up for, pay",
  入学: "starting school", 巻く: "to wrap, roll up", 引き渡す: "to hand over", 詐欺師: "con artist, fraud", 手下: "henchman", 改造: "modification", 立証: "proving",
  箇所: "place, part", 越す: "to move, go over", 考案: "inventing, devising", 屋敷: "mansion", "代|だい": "age group, era; fee", 出所: "source; leaving jail",
  おまけ: "bonus, extra", 出演: "appearing on a show", 懸命: "as hard as one can", 手に負えない: "out of control", ご飯: "meal, rice", 大騒ぎ: "big fuss, uproar",
  意味がない: "pointless", 囚われる: "to be trapped", 食堂: "cafeteria, diner", 揺れる: "to shake, sway", 没収: "confiscation", 長ける: "to be good at",
  膨らむ: "to swell, expand", 業務: "work, operations", 物資: "supplies, goods", 当たり: "per; hit", 遂行: "carrying out", さっぱり: "fresh; not at all",
  相変わらず: "as usual, still", 失せる: "to go away, vanish", 無礼: "rude, rudeness", 除外: "excluding", 解消: "resolving, ending", 行き着く: "to end up",
  残虐: "cruel, brutal", 著しい: "significant, marked", 好ましい: "good, desirable", 破綻: "failure, bankruptcy", 棟: "building, wing", 偽装: "disguise, faking",
  切り裂く: "to slash, rip", 具合が悪い: "sick, unwell", 規範: "norm, standard", 執着: "obsession", 受け入れ: "accepting", 沖: "off the coast", 意地悪: "mean, nasty",
  無防備: "unprotected, exposed", 責任を負う: "to be responsible", 詰める: "to pack, stuff into", 適合: "matching, fitting", 言うことを聞く: "to listen, obey",
  夫妻: "Mr. and Mrs., couple", 死滅: "dying out", 交信: "radio contact", 不審: "suspicious", 並外れる: "to be extraordinary", "台|だい": "car, machine; stand",
  阻害: "blocking, inhibiting", 役員: "executive, director", 絶好: "perfect, best", 学会: "academic conference", 依存症: "addiction", 押し寄せる: "to surge, rush in",
  飛び立つ: "to fly off, take off", 無傷: "unhurt, intact", 口論: "argument, quarrel", 性交: "sex", 収益: "revenue, profit", 展望: "outlook, vision",
  実質的: "in practice, actual", 今さら: "too late now", くたばる: "to drop dead, die", 書き物: "writing", "被る|かぶる": "to wear; to overlap", 潰れる: "to be crushed, fail",
  瞬く: "to blink", 凌ぐ: "to survive, endure", 馴染む: "to fit in, get used", 唸る: "to growl, groan", ズバリ: "exactly, frankly", かもしれない: "might, maybe",
  くだらん: "stupid, trivial", おっさん: "old man, guy", 物心: "awareness as a child", 良く: "well, often", あんまり: "not very, not much",
  お連れ: "bringing along", 撮れる: "can photograph", 子達: "kids", 走行: "driving, running", 口径: "caliber, diameter", 治療薬: "drug, cure",
  高額: "large sum, expensive", お任せ: "leaving it to you", 発光: "giving off light", 逆戻り: "going back", ビビる: "to get scared", 坊主: "monk; kid, boy",
  戸惑う: "to be confused", 対価: "price, payment", 頭がいい: "smart", 頭が良い: "smart", 頭のいい: "smart", 頭の良い: "smart", 罪人: "sinner, criminal",
  見届ける: "to see to the end", 多額: "large sum of money", ちなむ: "to be named after", てっきり: "mistakenly sure", まあまあ: "so-so; well, well", 語りかける: "to talk to",
  四角形: "square, rectangle", 掘削: "drilling, digging", 留守電: "voicemail", 盛大: "big, grand", 謎めく: "to be mysterious", 呼気: "breath", 会見: "press conference",
  超人: "superhuman", 言い争う: "to argue, quarrel", 立ち上がり: "standing up; start", 肯定的: "positive", 博士課程: "PhD course", 役に立てる: "can be of help",
  称える: "to praise, honor", 交戦: "combat", 補佐: "assistant, aide", 試作: "prototype", 資質: "qualities, talent", 編成: "forming, organizing",
  人里: "where people live", 適正: "proper, right", 染まる: "to be stained, dyed", 同感: "agreeing, same view", 自首: "turning oneself in", 可愛らしい: "cute, lovely",
  お世話になる: "to be looked after", 汚名: "bad name, stigma", 勧誘: "recruiting, inviting", 手頃: "affordable, handy",
  迎え入れる: "to welcome in", 不具合: "malfunction, glitch", 団長: "commander, leader", 景観: "landscape, scenery", 赴く: "to go to, head for", 居心地: "comfort, feel",
  居住地: "settlement, home", 探究: "exploring, inquiry", 触発: "inspiring, sparking", 痛めつける: "to hurt, torment", 正当性: "legitimacy", 新興: "emerging, rising",
  推進力: "driving force", 埋め合わせ: "making up for it", 逮捕歴: "arrest record", 先延ばし: "putting off", 担ぐ: "to carry, shoulder", 不正行為: "cheating, misconduct",
  気違い: "madman, crazy", 集計: "counting up", 思いやる: "to care about", 自慰: "masturbation", 巫女: "shrine maiden", 検診: "medical checkup", ぐっすり: "sound asleep",
  不健全: "unhealthy", "直に|じきに": "soon", 傷付ける: "to hurt, injure", ましてや: "let alone", 可決: "passing a law", 超能力: "psychic power", 人脈: "connections",
  教養: "education, culture", 突き動かす: "to drive, stir", 非常識: "absurd, thoughtless", 跳ねる: "to jump, bounce", 断絶: "break, disconnection",
  瀕死: "dying, near death", 待ち遠しい: "can't wait for", 降り立つ: "to land, step down", 畏敬の念: "awe", 待ち合わせ: "meeting up", 模擬: "mock, simulated",
  史上最高: "best ever, all-time", 不変: "unchanging", 天才的: "genius, brilliant", 車体: "car body", 主催者: "organizer, host", 奪い取る: "to take by force",
  相乗り: "sharing a ride", 事情聴取: "questioning", 並行: "parallel", 市街地: "city area", 荷台: "truck bed", 客人: "guest", 捉え方: "way of seeing",
  体験談: "personal story", 独り言: "talking to oneself", 極限: "extreme, limit", 一大事: "serious matter", 石版: "stone tablet", 宿泊: "staying overnight",
  出撃: "going into battle", 能力者: "person with powers", 体を動かす: "to move, exercise", 検視: "autopsy, inquest", 裂け目: "crack, split", 腸内: "in the gut",
  氷河期: "ice age", 余命: "time left to live", 豪邸: "mansion", 突き飛ばす: "to push away, shove", 聞き入れる: "to listen to, grant", 外れ: "edge; miss",
  如何なる: "any, whatever", 堆積: "sediment, deposit", 免責: "no liability", ほんま: "really; truth", 歪める: "to distort", 照準器: "gunsight", 一丸: "as one",
  取り決め: "arrangement", 怪我人: "injured person", 接種: "vaccination", 極小: "tiny", 切り替え: "switching", 内包: "containing", 終盤: "final stage", 好調: "going well",
  足手まとい: "burden, dead weight", 遵守: "obeying, complying", 引き留める: "to keep from leaving", 坑道: "mine tunnel", 緊密: "close, tight", 近親者: "close relative",
  見聞き: "seeing and hearing", 不合格: "failing a test", お世話: "care, help", 物の見方: "way of seeing things", 国営: "state-run", 勤め: "work, job", 降水量: "rainfall",
  同時代: "the same era", 布団: "bedding, futon", 二極化: "polarization", 桟橋: "pier", 思い立つ: "to decide to do", 誘い込む: "to lure in", 一人きり: "all alone",
  下僕: "servant", やりがい: "worth doing", 差し金: "someone's scheme", 断然: "by far", 気道: "airway", 電話中: "on the phone", ことごとく: "every single one",
  間際: "just before", 部員: "club member", ここだけの話: "between you and me", 外人: "foreigner", ほとんどの人: "most people", 殆どの人: "most people", 常識的: "sensible",
  銃器: "firearms", 盗掘: "looting, illegal dig", 夕日: "setting sun", 船尾: "back of a ship", 冥界: "underworld", 専門性: "expertise", 弁償: "paying for damage",
  斬首: "beheading", 短所: "weak point", 席巻: "sweeping over", 追っかけ: "groupie, big fan", 線虫: "roundworm", 滅多: "rarely; reckless", 逃亡中: "on the run",
  偏向: "bias; deflection", 巻物: "scroll", 見違える: "to not recognize", 救急隊員: "paramedic", 超自然: "supernatural", 新聞配達: "delivering papers",
  危惧: "fear, concern", 投棄: "dumping", 掛け金: "latch; payment", 波打つ: "to wave, undulate", 殺める: "to kill, harm", 通報者: "caller, informant",
  無理はない: "no wonder", 下劣: "vile, low", 依存性: "addictive", 体感: "feeling, experience", 破局: "breakup; collapse", 眩しい: "dazzling, bright",
  過敏: "oversensitive", 渡航: "travel abroad", 食えない: "can't eat; shrewd", 電子化: "digitizing", 手がある: "there's a way", 踏み入れる: "to step into",
  占う: "to tell fortunes", 同業者: "colleague, peer", 思い上がる: "to be arrogant", 目撃情報: "sighting", 失敬: "excuse me, rude", 妖怪: "demon, monster",
  自問自答: "asking oneself", 仇: "enemy; revenge", 壮観: "spectacular sight", 通説: "common belief", 聞き取る: "to catch, hear", 公女: "princess, lady",
  世間知らず: "naive", 女々しい: "like a sissy", 証券: "securities, stock", 騎馬: "cavalry, riding", 展示室: "gallery", 官邸: "leader's residence", 新設: "newly built",
  聞き覚え: "sounding familiar", 人でなし: "monster, brute", 略す: "to shorten", 獄中: "in prison", 救世: "saving the world", 部局: "department, agency",
  流れ者: "drifter", 確執: "feud", 仰向け: "on one's back", 上級生: "older student", 数個: "a few", 招待客: "guest", 笑い話: "funny story, joke", 介在: "coming between",
  意義深い: "meaningful", 近親: "close relative", 奮い立つ: "to be roused", 目安: "guide, rule of thumb", 報奨: "reward, incentive", 末裔: "descendant, heir",
  刻々: "moment by moment", 脱退: "leaving a group", 発売: "going on sale", "和|わ": "harmony, Japanese", "編|へん": "part, edition", めちゃめちゃ: "super; a mess",
  鉢: "flowerpot, bowl", "具|ぐ": "ingredients, filling", "縁|えん": "fate, connection", "院|いん": "clinic, institution", 講師: "lecturer, instructor",
  "正|せい": "correct, positive", "付|つき": "included, with", 見どころ: "highlight", 本編: "the main part", 食らう: "to take a hit, eat", 喰らう: "to take a hit, eat",
  まったり: "relaxing, laid-back", 進出: "advancing into", "石|せき": "stone", 速攻: "right away, fast", 開幕: "opening, start", よっしゃ: "yes!, all right!",
  煽る: "to stir up, provoke", 協議: "talks, discussion", "杯|はい": "cup", 音頭: "folk dance song", "上げ|あげ": "raising, rise", 煮込む: "to stew, simmer",
  遊びに行く: "to go play, visit", 盤: "board, disc", "林|はやし": "woods, grove", 窯: "kiln, oven", 恒例: "the usual, annual", 兼ねる: "to serve as both",
  切ない: "sad, heartrending", 景品: "prize, freebie", "回し|まわし": "turning, rotation", "丼|どんぶり": "rice bowl dish", "下り|くだり": "downhill, descent",
  凝る: "to be stiff, be into", "掛け|かけ": "hanging, putting on", 執事: "butler", まろやか: "mild, mellow", 歴代: "successive, all-time",
  首脳: "leader, top official", 臨む: "to face, deal with", 解す: "to loosen, untangle", ほぐす: "to loosen, untangle",
  させて頂く: "to humbly do",
  菜の花: "canola flowers", 野沢菜: "leafy greens, pickle", "問|もん": "question",
  廃人: "human wreck",
  藩: "feudal domain", 師走: "December", 順位: "ranking, order", 迫力: "power, intensity", 福袋: "lucky bag", 舐める: "to lick, disrespect",
  なめる: "to lick, disrespect", 気軽に: "casually, freely", 構え: "stance, posture", しっとり: "moist, gentle", 後日: "later, another day", 趣旨: "aim, gist",
  考察: "analysis, study", 雑魚: "small fish; weakling", 退社: "leaving work/company", 種目: "event, category", まくる: "to do a lot; roll up",
  宜しく: "please, kind regards", 落ち: "punch line; a fall", 本音: "true feelings", 唐辛子: "chili pepper", 参拝: "visiting a shrine", 端末: "device, terminal",
  猫背: "hunched back, slouch", 現物: "the actual item", 発送: "shipping, sending", 唐揚げ: "fried chicken", おにぎり: "rice ball",
  何とかなる: "to work out somehow", ちょこちょこ: "now and then", 出品: "listing for sale", 吸い込む: "to suck in, inhale", 堤防: "embankment, levee",
  仕込み: "preparation, prep", "項|こう": "clause; math term", 騒動: "commotion, scandal", 気を使う: "to be considerate", 気を遣う: "to be considerate",
  貫く: "to pierce, stick to", 段差: "step, height gap", 自作: "homemade, self-made", しつこい: "persistent, pushy", "事|ごと": "thing, matter",
  発表会: "recital, showcase", 収まる: "to fit; to calm down", 芸人: "comedian, performer", 印象に残る: "to stick in the mind", 枯らす: "to let wither, kill",
  "上がり|あがり": "rise; just after",
  割と: "fairly, rather", 割に: "considering; rather", すんなり: "smoothly, easily", 打ち出す: "to present; to print", ただいま: "I'm home; just now", 脚光: "limelight",
  代物: "thing, stuff", 坊: "boy; monk", 管理: "management, control", 調達: "procuring, raising", 完: "complete; the end",
  三分: "three minutes", 百歳: "a hundred years old",
  うまく: "well, skillfully", 上手く: "well, skillfully", なるべく: "as much as possible", 在り方: "the way it should be", あり方: "the way it should be",
  半月: "half month/half-moon",
  汚す: "to soil; to disgrace", 甲: "shell; back of hand", 兄妹: "brother and sister", こちらこそ: "likewise, same here", おやつ: "snack",
  何といっても: "above all, no doubt", 済む: "to finish; to get by", 連: "group", ぐりぐり: "rubbing, grinding", もりもり: "heartily, lots",
  長期に渡る: "to last a long time", 世界が広がる: "one's world widens",
  オーバー: "over", マスター: "master", ホーリー: "holy", スケール: "scale", ロード: "road; load", キュッと: "tightly", きゅっと: "tightly",
  ない: "there is no, not", よう: "like; so that; seems", 見る: "to see, look, watch", まあ: "well", まぁ: "well", まー: "well", 感じ: "feeling; like",
  ああ: "ah!, yes", こう: "like this", そう: "so, like that; right", こちら: "here; this", こっち: "here, this way", 時: "when; time", せる: "to make, to let",
  させる: "to make do, let do", れる: "(passive: is done)", られる: "(passive); can", ちゃう: "to end up, to finish", くれる: "to give me", こんな: "like this, such",
  あんな: "like that, such", ご: "(polite prefix)", お: "(polite prefix)", わけ: "reason, case", "訳|わけ": "reason, case", 付く: "to stick, to be on",
  上: "top; on, above", ええ: "yes; um", えー: "um; huh?", えっと: "um, let me see", えーと: "um, let me see", えと: "um, let me see", 置く: "to put, to leave",
  "回|かい": "time(s); round", 多い: "many, a lot of", "人|にん": "people", もらう: "to get, receive", 貰う: "to get, receive", 頂く: "to receive; to eat",
  いただく: "to receive; to eat", うん: "yeah, yes", ふう: "way, manner; like", ぜひ: "definitely, please", まま: "as it is, unchanged", 第: "No. ..., the ...th",
  "個|こ": "pieces", はぁ: "huh?; sigh", はあ: "huh?; sigh", 教える: "to teach; to tell", 簡単: "easy, simple", うーん: "hmm, well",
  さらに: "even more; also", 多分: "maybe, probably", たぶん: "maybe, probably", 上げる: "to raise; to give", そのまま: "as it is, unchanged",
 そうですね: "right; let me see", 特に: "especially", やつ: "guy; thing, one", すぐ: "right away, soon", すぐに: "right away, soon",
  後ろ: "behind, back", いわゆる: "so-called", どの: "which; how much", どれ: "which; how much", 広告: "ad, advertisement",
  会: "meeting, club, party", 残る: "to remain, be left", 生きる: "to live, be alive", "位|い": "...th place, rank", ある: "to be, to have",
  "度|ど": "degree; time(s)", 増える: "to increase, grow", ころ: "around; when", 店: "store, shop", お店: "store, shop",
 始まる: "to start, begin", 始める: "to start, begin", まいる: "to go, come", テレビ: "TV", 存在: "existence, being",
  少ない: "few, little", 求める: "to seek, ask for", っぽい: "-ish, like", "話|わ": "episode", 影響: "influence, effect", なくなる: "to run out, be gone",
  "部|ぶ": "part; club, section", にくい: "hard to ...", づらい: "hard to ...", よる: "to depend on, due to", "位|くらい": "about; rank", 約: "about",
  参加: "taking part, joining", いらっしゃる: "to be, come, go", 伸びる: "to stretch, grow", もう: "already; now; more", 小さな: "small, little",
  小さい: "small, little", 言う: "to say, tell; call", 云う: "to say, tell; call", 結局: "in the end", ねえ: "hey; right?", ねぇ: "hey; right?", 街: "city, town",
  しかも: "and also, moreover", おいしい: "delicious, good", 用意: "preparation", 達: "(plural ending)", たち: "(plural ending)", 現在: "now, the present",
  統一: "unifying, uniform", 写真: "photo, picture", 別に: "not really", じゃ: "well then", じゃあ: "well then", では: "well then", 大体: "mostly, about", さて: "well, now",
  番目: "number ..., -th", 文字: "letter, character", アメリカ: "America, USA", いくつ: "how many; some", 程度: "degree; about", 公務員: "civil servant",
  近い: "near, close", 購入: "buying, purchase", 期待: "expectation, hope", 早速: "right away", 倍: "times; double", 素晴らしい: "wonderful, great",
  すばらしい: "wonderful, great", ほとんど: "almost, mostly", 引用: "quote, citation", "組|くみ": "group, class, pair", 自由: "freedom, free", センター: "center",
  "名|めい": "people", 枚: "sheets", "匹|ひき": "animals", なんだか: "somehow, kind of",
  香り: "scent, smell", 感覚: "sense, feeling", 価値: "value, worth", 米国: "the United States", "米|べい": "the US", キロ: "km, kg", 成長: "growth, growing",
  膝: "knee; lap", 判断: "judgment, decision", "前|ぜん": "former, pre-", つもり: "intention, plan to", 仲間: "friend, teammate",
  意外: "surprising", 意外と: "surprisingly", 追加: "addition, adding", ネット: "the internet, net", 使い方: "how to use", 作り方: "how to make", 書き方: "how to write",
  やり方: "way, how to do", 食べ方: "how to eat", 行き方: "how to get there", 言い方: "way of saying", 読み方: "how to read", 安全: "safe, safety", シート: "sheet; seat",
  小屋: "hut, cabin", 号: "number, issue", ちょうど: "just, exactly", 処理: "processing, handling", 危険: "danger, dangerous",
  そっち: "there, that way", 素敵: "lovely, wonderful", すてき: "lovely, wonderful", 幸せ: "happiness, happy", しあわせ: "happiness, happy",
  バイク: "motorcycle, bike", 降る: "to fall, to rain", 日間: "days", がる: "to seem to want/feel", ハイ: "high; yes", 仕方: "way, how to",
  こうして: "like this", きり: "only, just", 入力: "input, typing", いかにも: "indeed; just like", 追う: "to chase, follow", ソフト: "software; soft", うわ: "whoa, wow",
  団体: "group, organization", 作成: "making, creating", なんとなく: "somehow, sort of", 枯れる: "to wither, die", よろしい: "good, all right", その間: "meanwhile",
  申す: "to say, be called", 映る: "to appear, be shown", 見た目: "looks, appearance", ごと: "every, each", 協力: "cooperation, help",
  抑える: "to hold down, limit", あの子: "that kid, she, he", ぶり: "first time in ...", 安定: "stability, stable", 指定: "specifying, choosing",
  ナビ: "navigation, GPS", 検討: "considering, review", 張る: "to stretch, put up", 太い: "thick, fat", 一瞬: "a moment, an instant", 埋める: "to bury, fill in",
  "割|わり": "tenths, x10 percent", 完成: "completion, finished", 試合: "match, game", ビート: "beat", 運動: "exercise; movement", 年代: "decade, the ...s",
  挨拶: "greeting, saying hi", 聴く: "to listen", 聞く: "to hear, listen, ask", 訊く: "to ask", 具体的: "concrete, specific", ある意味: "in a way",
  いろんな: "many kinds of", ゴミ: "garbage, trash", ごみ: "garbage, trash", あっち: "over there, that way", そば: "soba; near, beside", 上手: "good at, skillful",
  継続: "continuing", 喜ぶ: "to be happy, glad", 取得: "getting, obtaining", 移す: "to move, transfer", 取り組み: "effort, initiative", 生成: "generating",
  様々: "various, different", さまざま: "various, different", バレる: "to be found out", ばれる: "to be found out", 明らか: "clear, obvious", 返事: "reply, answer",
  出来上がる: "to be done, finished", いざ: "now, when it counts", 制限: "restriction, limit", 耐える: "to endure, bear", 消す: "to erase, turn off",
  かね: "I wonder; right?", 育てる: "to raise, grow", 失敗: "failure, mistake", 参照: "see, reference", 旅行: "trip, travel", お客さん: "customer, guest",
  客: "customer, guest", 削る: "to shave, cut down", マニア: "geek, enthusiast", メリット: "advantage, benefit",
 家庭: "home, family", 音声: "voice, audio", 思わず: "without thinking", 一気に: "all at once",
  周囲: "surroundings, around", 神父: "priest, Father", 配置: "placement, layout", あえて: "dare to, on purpose", ちっちゃい: "tiny, little",
  会長: "president, chair", よし: "all right, okay", 話題: "topic", 確定: "being decided", アニメ: "anime, cartoon", クラブ: "club", 儲かる: "to make money",
  とも: "both, all", 否定: "denial, denying", 含む: "to include, contain", 気にしない: "to not care/worry", お知らせ: "notice, news", 手に入れる: "to get, obtain",
  配布: "handing out", タイ: "Thailand; sea bream", 積む: "to pile up, load", 複雑: "complicated", 幅: "width, range", キャンセル: "cancel", 数学: "math",
  装備: "equipment, gear", やっつける: "to beat, take out", 戦い: "battle, fight", 多少: "some, a little", それと: "and also", 枠: "frame, slot",
  負荷: "load, strain", 売却: "selling off", 激しい: "intense, violent", サイン: "sign, autograph", 確実: "certain, sure",
  追いかける: "to chase, run after", 募集: "recruiting, call for", 割る: "to break, divide", 異様: "strange, bizarre", イギリス: "the UK, Britain",
  構う: "to mind, care", かまう: "to mind, care", ハーイ: "yes; hi", はーい: "yes; hi", 叫ぶ: "to scream, shout", だからこそ: "that's exactly why",
 ママ: "mom", お母さん: "mother, mom", お父さん: "father, dad", 母: "mother, mom", 父: "father, dad", ひたすら: "just, nothing but",
  何かと: "in various ways", 要するに: "in short, basically", 想い: "feelings, thoughts", バカ: "idiot, stupid", ばか: "idiot, stupid", 馬鹿: "idiot, stupid",
  センス: "taste, sense", ずーっと: "all along, forever", チャレンジ: "challenge, trying", ハンドル: "steering wheel", "戦|せん": "match, battle",
  ますます: "more and more", 掲載: "publishing, posting", 休憩: "break, rest", 見事: "splendid, superb", テンション: "energy, excitement", どく: "to move aside",
  損: "loss, losing out", 言及: "mention", 使い: "using; errand", 適用: "applying", 稼ぐ: "to earn, make money", 太る: "to gain weight", 確率: "probability, odds",
  ホーム: "home; platform", 周年: "-th anniversary", 仮に: "supposing, even if", 同意: "agreement, consent", がち: "tending to", パス: "pass",
  先頭: "the front, lead", 検知: "detecting", 住民: "resident", 特定: "specific, certain", 沈む: "to sink, set",
  たまに: "sometimes", それなら: "then, in that case", 反省: "regret, reflection", 貴重: "precious, valuable", チンピラ: "thug, punk", 覚醒: "awakening",
  料金: "fee, price", 余る: "to be left over", お楽しみ: "fun; look forward to", 賞: "prize, award", スタイル: "style; figure", 発動: "activation", 下る: "to go down",
  ロック: "rock; lock", 正確: "accurate, exact", 指標: "indicator, index", 跡: "mark, trace", 居なくなる: "to be gone, vanish", いなくなる: "to be gone, vanish",
  大幅: "large, substantial", ちょっと: "a little; hey, wait", 考える: "to think, consider", 状態: "state, condition", 話: "talk, story",
  何か: "something, anything", 形: "shape, form", だから: "so, that's why", 時間: "time, hour", 終わる: "to end, be over", まだ: "still; not yet", あっ: "ah, oh",
  切る: "to cut; to turn off", ほか: "other, else", 家: "house, home", 子: "child, kid", 子供: "child, kid", 子ども: "child, kid", 高い: "high; expensive",
  下: "under, below; down", 足: "foot, leg", さあ: "come on; well now", さぁ: "come on; well now", 木: "tree, wood", 仕事: "work, job", お仕事: "work, job",
  続ける: "to continue, keep on", 続く: "to continue, last", 難しい: "difficult, hard", 選ぶ: "to choose, pick", 会う: "to meet, see", 場所: "place, spot",
  たくさん: "a lot, many", 悪い: "bad; sorry, wrong", 絶対: "definitely, never", 話す: "to talk, speak, tell", 面白い: "interesting, funny",
  おもしろい: "interesting, funny", 理由: "reason, why", 道: "road, way", 普通: "normal, usually", どっち: "which one; either", 動き: "movement, motion",
  こんにちは: "hello, hi", 嬉しい: "happy, glad", うれしい: "happy, glad", 昔: "long ago, old days", 先生: "teacher; doctor", 最近: "recently, lately",
  寝る: "to sleep, go to bed", 多く: "many, much, a lot", 近く: "near, nearby", 誰か: "someone, anyone", もう一つ: "another, one more", 確かに: "certainly, true",
  どうも: "thanks; hello", いかが: "how, how about", 生活: "life, living", 不安: "worry, anxiety", サイト: "site, website", 駅: "train station", どちら: "which; where",
  可愛い: "cute, pretty", かわいい: "cute, pretty", 女: "woman, female", 男: "man, male", 前回: "last time", 海: "sea, ocean", 予定: "plan, schedule",
  作品: "work, work of art", 通常: "normal, usual", 全体: "whole, entire", 技: "technique, skill", 話をする: "to talk", 星: "star, planet", おそらく: "probably, perhaps",
  恐らく: "probably, perhaps", 次に: "next, then", 気づく: "to notice, realize", 気付く: "to notice, realize", 気がつく: "to notice, realize",
  気が付く: "to notice, realize", 届く: "to arrive, reach", 娘: "daughter, girl", 塗る: "to paint, put on", 胸: "chest, heart", 段階: "stage, step",
  痩せる: "to lose weight", やせる: "to lose weight", 大学: "university, college", 船: "ship, boat", 消える: "to disappear, go out", 狙う: "to aim at, target",
  食事: "meal, eating", 才: "years old; talent", 遠い: "far, distant", 信じる: "to believe, trust", やさしい: "kind, gentle; easy", 販売: "selling, sale",
  外す: "to take off, remove", つながる: "to connect, lead to", 繋がる: "to connect, lead to", ヶ月: "months", か月: "months", カ月: "months", ヵ月: "months",
  秋: "autumn, fall", 感謝: "thanks, gratitude", 人形: "doll, puppet", プロ: "professional, pro", 森: "forest, woods", 細い: "thin, narrow",
  メーカー: "maker, manufacturer", 予約: "reservation, booking", 怖い: "scary, afraid", こわい: "scary, afraid", 首: "neck, head", 政権: "administration",
  語る: "to tell, talk about", みたい: "like, seems", どうぞ: "please, go ahead", 看護婦: "nurse", 看護師: "nurse", 怒る: "to get angry, mad",
  一般: "general, ordinary", 発言: "remark, statement", 軍: "army, military", 遅く: "late; slow", 草: "grass; lol", 反応: "reaction, response",
  事実: "fact, truth", 事故: "accident, crash", 間違い: "mistake, wrong", 個人: "individual, personal", 便利: "convenient, handy", 資料: "materials, documents",
  珍しい: "rare, unusual", 気に入る: "to like", 笑う: "to laugh, smile", 気分: "feeling, mood", 詳しい: "detailed; know well", くわしい: "detailed; know well",
  聞こえる: "can hear; to sound", 絵: "picture, painting", 集まる: "to gather, meet", 狭い: "narrow, small", せまい: "narrow, small", 着く: "to arrive",
  魂: "soul, spirit", お前ら: "you guys, you", 要求: "demand, request", 能力: "ability, power", メール: "email, text", 速い: "fast, quick", 証拠: "evidence, proof",
  もう少し: "a little more", 感情: "emotion, feeling", 閉じる: "to close, shut", 現れる: "to appear, show up", 差: "difference, gap", 温める: "to warm, heat up",
  電話: "phone, phone call", お電話: "phone, phone call", はじめ: "beginning, first", 始め: "beginning, first", 初め: "beginning, first", ライブ: "live, concert",
  となり: "next to, neighbor", 寂しい: "lonely; to miss", さびしい: "lonely; to miss", 喋る: "to talk, speak", しゃべる: "to talk, speak", 戻す: "to put back, return",
  一言: "a word, short remark", 戦闘: "battle, combat", 皿: "plate, dish", お皿: "plate, dish", もうすぐ: "soon, almost", これ以上: "any more, further",
  庭: "garden, yard", 落ち着く: "to calm down, relax", 電気: "electricity; light", デモ: "protest; demo", 親父: "dad, old man", 地下: "underground",
  報道: "news report, press", プレゼント: "present, gift", 倒れる: "to fall, collapse", トイレ: "toilet, bathroom", 恥ずかしい: "embarrassing, shy",
  偶然: "coincidence, chance", うそ: "lie; no way!", 嘘: "lie; no way!", おしゃれ: "stylish, fashionable", お洒落: "stylish, fashionable", 日常: "everyday life",
  遊ぶ: "to play, have fun", 遊び: "play, fun", 亡くなる: "to die, pass away", 借りる: "to borrow, rent", 隙間: "gap, opening", 衝撃: "shock, impact",
  手術: "surgery, operation", ビル: "building", 民間: "private, civilian", チャンス: "chance, opportunity", 水分: "water, moisture", 運命: "fate, destiny",
  うるさい: "noisy; shut up!", 石: "stone, rock", その代わり: "instead, in exchange", 壊す: "to break, destroy", 割れる: "to break, crack", 髪型: "hairstyle, haircut",
  自信: "confidence", 助かる: "to be saved; thanks", あのー: "um", クローラー: "crawler", もっと: "more", 今日: "today", 昨日: "yesterday",
  だろう: "probably; right?", なければいけません: "must, to have to", なければなりません: "must, to have to", なければいけない: "must, to have to", なくてはならない: "must, to have to",
  なければならない: "must, to have to", なくちゃいけない: "must, to have to", なきゃならない: "must, to have to", なきゃいけない: "must, to have to", でしょう: "probably; right?",
  ないといけない: "must, to have to", なくてはいけない: "must, to have to", なくちゃ: "must; if not", さん: "Mr., Ms.", ちゃん: "dear, little ...",
  かもしれません: "might, maybe",
  もん: "because, you see", なんか: "something; sort of",
  "君|くん": "young Mr.", いつか: "someday",
  まじ: "really, seriously",
  "酉|とり": "bird; the Rooster",
  移る: "to move; be infected", 三男: "third son", 発表者: "presenter, speaker", 歪み: "distortion", "歪み|ゆがみ": "distortion", なんで: "why?; because",
  いらっしゃいませ: "welcome!", かけら: "fragment, piece",
  かも知れません: "might, maybe", かも知れない: "might, maybe",
  ないといけません: "must, to have to",
  ライター: "writer; lighter", ラップ: "rap; plastic wrap", ボルト: "bolt; volt", キャッシュ: "cash; cache", タレント: "TV personality",
  スープ: "soup", くろ: "black", ファー: "fur", "橋|きょう": "bridge", ドラッグ: "drag; drug", パートナー: "partner", 先生方: "teachers", コーン: "corn; cone",
  マイク: "microphone", コマ: "frame, piece; top", 打ち込む: "to type in; be into", サビ: "chorus; rust", "所|ところ": "place; point, moment", 鹿毛: "bay horse",
  欠かす: "to do without, miss", 向く: "to face; to suit", "上野|こうずけ": "Ueno", "仏|ふつ": "France", "振り|ぶり": "first time in ...", "向う|むこう": "over there, beyond",
  西側: "west side; the West", 議長: "chairperson", 半角: "half-width", ラス: "last, last place", リーチ: "one to win; reach",
  ピッチ: "pitch, pace", 推移: "trend, change", 断面: "cross-section", かける: "to pour, put on", つける: "to put on, turn on",
  一玉: "one head, one ball", 一丁: "one serving, block", こと: "thing, fact", ラン: "run", 堤: "embankment",
  存じる: "to know; to think", 整形手術: "cosmetic surgery", 段: "step, level", 持つ: "to have, hold", 海堡: "sea fort", すごーい: "amazing, really",
};

// Set phrases that the tokenizer always cuts up. Only these may end in a particle or in た, and only these are joined when
// they're in kana: anywhere else, a match is mostly a coincidence (する+と isn't "and then", 来+た isn't "all right").
const PHRASES = /* @__PURE__ */ new Set(
  /* @__PURE__ */ ("誰も 誰か 誰でも 何も 何か 何でも 何度も 何回も 一度も 一度に 一人も 少しも 強いて 何気に 割と 割に 出来るだけ いつ どこか いつでも いつまでも そのうち そういえば できれば " +
    "もしかすると もしかしたら しょうがない いけない とんでもない たまに だらしない すまない うまくいく しかたがない しかたない 思い切って 日当たり しつけ かかわらず まあまあ おやつ ひげ じゃんけん あらすじ " +
    "すぐに ずらっと あちらこちら こちらこそ ございます おはようございます ありがとうございます おめでとうございます おかげさまで おいでになる " +
    "ざるをえない これまで それまで なんとかして 何とかして こういった ああいった ぴんぽいんと すごーい とびこ お陰様で いらっしゃいませ かけら かな かなあ かなぁ かもしれない かもしれません だろう でしょう なければならない なければなりません なければいけない なければいけません なきゃいけない なきゃならない " +
    "なくてはならない なくてはいけない なくちゃいけない ないといけない ないといけません なくちゃ えっと すげえ すげぇ すげー ぶっちゃけ そっか さらに いなくなる さもないと どんだけ " +
    "いってらっしゃい かしこまりました 煌びやか 何時でも 向こう どうでもいい 何と言っても 何といっても あいつら こいつら そう言えば くだらん おつまみ").split(" "),
);

// Runs of words that have an entry, but hardly ever mean it: 変わっている is "has changed", not "to be unusual".
const CHANCE = /^(変わってい?る|見てくれ|付いてい?る|年半|彼の|(わ|我)が夫|物がある|気[づ付]かれ|行けません|来るべき|朝起き|彼の[娘女子]|行ってきまし|この上|一分|か[しあえの]|なくなる)$/;

/** お待ち -> 待ち, for the few polite forms that are one word to the tokenizer and none to the dictionary. */
const plainly = (l: string): string => l.replace(/^[おご](?=\p{Script=Han})/u, "");

/** The dictionary files a click on this word needs: one or two. */
export const shardsFor = ({ s, l }: Word): number[] => [...new Set([INSTEAD[s] ?? INSTEAD[l] ?? l, l, s, plainly(l)].map(wordShard))];

// What follows a verb and no noun: 水入れて, 普段着ない.
const GOES_ON = /^(て.*|た([いくらり].*)?|な[いかくけ].*|ま[すしせ])$/;

// 行ける -> 行く: most can-do forms have no entry of their own.
const PLAIN: Record<string, string> = { え: "う", け: "く", げ: "ぐ", せ: "す", て: "つ", ね: "ぬ", べ: "ぶ", め: "む", れ: "る" };
const plain = (l: string): string => l.replace(/([えけげせてねべめれ])る$/, (_, e: string) => PLAIN[e]!);

/**
 * What word i of a line most likely means: at most 3 entries, best first.
 * A row is `reading \t form|form \t flags \t sense…` and a sense is `marks¦gloss¦gloss`. The flags used here: a leading
 * g, i, k or s = verb, C = common, U = usually written in kana, a tag with an i after the ~ = on a list of 10,000 basic
 * words, #id = the entry (one row per reading, the main one first), #5 behind it = its JLPT level.
 * The rules and weights were tuned on test/lookup.mjs: change them only with its results in view.
 */
export function findEntries(rows: string[], words: Word[], i: number): Entry[] {
  words = words.map((w) => ({ ...w, s: wide(w.s) }));
  const { s, r, l, p } = words[i]!, grammar = isGrammar(words[i]!), here = meansHere(words, i), instead = grammar ? undefined : (INSTEAD[s] ?? INSTEAD[l]);

  // 会える is in no dictionary. It's 会う, "can meet", unless it's a command: 待て！, 洗えよ
  const able = (j: number) => words[j]!.s === words[j]!.l || /^([なまたてちずんぬ]|そう)/.test(words[j + 1]?.s ?? "");

  // The tokenizer's word list is from 2007 and cuts up newer words and set phrases (神+回, 一+人, なら+ない), so the longest
  // run of tokens with an entry wins.
  const runs: [text: string, said: string, n: number, verb?: boolean, can?: boolean][] = [];
  for (let j = Math.min(i + 4, words.length - 1); j > i && s + r !== "家け"; j--) { // ドレイク家+の+人 isn't 家の人 (one's family)
    const last = words[j]!;
    const head = words.slice(i, j).map((w) => w.s).join("");
    if (s + r === "辛から" && last.s === "さ") continue; // the dictionary has 辛さ only as つらさ, pain
    const loose = last.p === "助詞" || last.p === "記号" || /^(たら?|だ|だろ|だっ|で)$/.test(last.s) || (last.s === "う" && /[ぁ-ん]$/.test(head)); // 頼もう is "let's ask", not "excuse me"
    if (loose && last.s !== "々" && !PHRASES.has(head + last.s)) continue;
    // この手 is "this kind of" only in この手の, and こう言う is "such" only in こう言う事 and the like: else it's "to say this".
    if (/^[こそ](の手_(?!の)|う言う_(?!事|こと|物|もの|時|とき|風|訳|わけ|場合|意味|問題|関係|奴|やつ))/.test(`${head + last.s}_${words[j + 1]?.s ?? ""}`)) continue;
    // 3人目 isn't 人目 (attention), 三つ目 isn't "three-eyed", 100万人 isn't 万人 (everybody), 1日中 isn't 日中 (daytime).
    if (last.s === "目" ? words[i]!.num || /^[三四]つ$/.test(head) : words[i - 1]?.num && (last.num || last.s === "中" || (words[i]!.num && /^(頃|ごろ|あたり|当た?り)$/.test(last.s)))) continue;
    const said = words.slice(i, j + 1).map((w) => w.r || toHiragana(w.s)).join("");
    // 時間がある時 isn't "once". 午後一時 is neither 午後一, "first thing in the afternoon", nor 一時, "for a while".
    if ((head + last.s === "午後一" && words[j + 1]?.num && words[j + 1]!.s !== "番") || (head + last.s === "ある時" && /^[がのも]$/.test(words[i - 1]?.s ?? "")) || (head + last.s === "一時" && /^(午[前後]|深夜)$/.test(words[i - 1]?.s ?? ""))) continue;
    // As a verb before as a noun: 気を付け is from 気を付ける, not the command "attention!", and 説明+し isn't 説明し. Never as a noun
    // if the verb goes on: 水入れ+て isn't 水入れ, a water vessel. 寝+ず isn't 寝ぬ, an old word. 保+湿し is 保湿 and し.
    const goesOn = !/^([おご]\p{Script=Han}.*|声かけ|パッと見|ぱっと見|.*[さゃ]い)$/u.test(head + last.s) && GOES_ON.test(words[j + 1]?.s ?? "");
    const forms = last.p !== "動詞" ? [last.s, last.l === "ぬ" ? last.s : last.l] : last.l === "する" || goesOn ? [last.l] : [last.l, last.s];
    if (last.p === "動詞" && KANJI.test(head) && /^\p{Script=Han}し$/u.test(last.s)) forms.push(last.s[0]!);

    // こう言って isn't こう言う in the sense of "such": in another form, it has to be a verb.
    for (const form of new Set(forms)) if (![form, last.s].some((x) => CHANCE.test(head + x))) runs.push([head + form, said, j - i + 1, last.p === "動詞" && last.s !== last.l && form !== last.s && form !== last.s[0]]);
    if (last.p === "動詞" && KANJI.test(head) && last.l !== "てる" && !(last.l === "れる" && /[わかがさたなばまら]$/.test(head)) && !(last.l === "せる" && /^(使わ|言わ|戦わ|漂わ|引か|切ら|悩ま)$/.test(head)) && plain(last.l) !== last.l) runs.push([head + plain(last.l), said, j - i + 1, true, able(j)]); // 解り+合える. But 刺さ+れる is from 刺す, not 刺さる, and 使わ+せる from 使う, not 使わす
    const no = (head + last.s).match(/^(.+)ありません$/); // 間違い+あり+ませ+ん
    if (no) runs.push([`${no[1]}ない`, said, j - i + 1]);
  }

  // One pass over the file, keeping only the rows of the texts we may ask for.
  const texts = [instead ?? l, l, s, plain(l), plainly(l), `${l}と`, ...runs.map(([text]) => text)];
  const near = new Map<string, string[][]>(texts.map((key) => [toHiragana(key), []]));
  const keys = [...near.keys()];
  for (const row of rows) {
    const names = toHiragana(row.slice(0, row.indexOf("\t", row.indexOf("\t") + 1)));
    if (!keys.some((key) => names.includes(key))) continue; // splitting them all takes twice as long
    const cells = row.split("\t");
    for (const key of new Set([cells[0]!, ...(cells[1] ?? "").split("|")].map(toHiragana))) near.get(key)?.push(cells);
  }

  const find = (key: string, said: string, n = 1, verb = false, can = false): Entry[] => {
    const hits = new Map<string, { score: number; exact: boolean; common: boolean; inKana: boolean; entry: Entry }>();
    for (const [reading = "", written = "", flags = "", ...senses] of near.get(toHiragana(key))!) {
      if (verb && !/^[giks]/.test(flags)) continue;
      const [, id = "", level = 0] = flags.split("#");
      const forms = written ? written.split("|") : [];
      const common = /^[a-z]*C/.test(flags);
      const inKana = !forms.length || /^[a-z]*C?U/.test(flags);
      const exact = reading === key || forms.includes(key);
      if (isLoanword(id) && !exact) continue; // バンジー is "bungee", but ばんじー isn't
      let same = 0; // kana that agree with how the word is read in this sentence
      while (same < said.length && toHiragana(reading)[same] === said[same]) same++;
      const score =
        5000 * +(grammar && !forms.length && reading === key) + // かも isn't 鴨, a duck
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
        if (forms.includes(key)) hit.entry.w = key; // 野バラ is on the row of another reading than 野ばら
      } else {
        const w = forms.includes(key) ? key : inKana ? "" : forms[0]!;
        const entry = { id, w, r: reading, senses: senses.map((x) => x.split("¦").slice(1)), n, level: +level, can };
        hits.set(id, { score, exact, common, inKana, entry });
      }
    }
    return [...hits.values()]
      .sort((a, b) => b.score - a.score)
      .filter((h) =>
        n > 1
          ? h.exact && (h.inKana || h.entry.w === key || (PHRASES.has(key) && hits.size === 1)) // spelled as it normally is: し+てい isn't 指定
          : h.common || h.inKana || (h.exact && (KANJI.test(key) || key.length > 3 || h.entry.level)), // ヤバ isn't 矢場, a rare word that only sounds the same
      )
      .filter((h, place) => place === 0 || h.common) // rare alternatives are clutter
      .map((h) => h.entry);
  };

  const run = runs.map((run) => find(...run)).find((found) => found.length) ?? [];
  // 減らせる is "can reduce", but 輝かせる "to light up": only the す-verbs that learners learn are more than a way to say "make".
  for (const e of run) if (!e.level && words[i + e.n - 1]!.l === "せる") e.can = false;
  const own = instead ? find(instead, r || toHiragana(s)) : [];
  own.push(...find(l, l === "来る" ? "くる" : r || toHiragana(l))); // 来る is the one verb whose kanji changes its reading
  if (!own.length) own.push(...find(plain(l), r, 1, false, able(i)));
  if (!own.length && plainly(l) !== l) own.push(...find(plainly(l), r.slice(1)));
  if (!own.length && l.endsWith("ッ")) own.push(...find(`${l}と`, `${toHiragana(l)}と`).filter((e) => e.r.endsWith("と"))); // ギュッ is in there as ギュッと. But ネッ isn't ネット
  // kuromoji calls 推し a form of 推す, but it's also a noun with its own entry, and only a noun can stand before が and 通り.
  // 薄めに is one too, but not 薄めて.
  const noun = s !== l && p !== "名詞" && s.length > 1 ? find(s, r).filter((e) => toHiragana(e.r) === r) : [];
  if (grammar) own.splice(here ? 1 : 0);
  const all = /.[がをのはも]$|め(に|で|だ|です)$|.通り$/.test(s.at(-1) + (words[i + 1]?.s ?? "")) ? [...run, ...noun, ...own] : [...run, ...own, ...noun];
  const shown = all.filter((e, n) => all.findIndex((x) => x.id === e.id) === n).slice(0, 3);
  if (here && !shown.some((e) => e.n === 1)) shown.push({ id: "", w: "", r: s, senses: [[here]], n: 1, level: 0 });

  // The first entry counts, or the first for this token alone: see main().
  for (const best of new Set([shown[0], shown.find((e) => e.n === 1)])) {
    const usual = best && ((best.n === 1 && here) || (instead && best.n === 1 && USUAL[s]) || (USUAL[`${best.w}|${best.r}`] ?? USUAL[best.w || best.r]));
    if (usual) best.senses = [[usual], ...best.senses.filter((meanings) => !meanings.every((m) => m === usual || usual.split(/[,;] /).includes(m)))];
  }
  const [best] = shown, next = words[i + (best?.n ?? 1)]?.s;
  if (best && s === "何" && /^[もか]$/.test(next ?? "")) // 何年も is "many years", 何人か "several people"
    best.senses[0] = best.senses[0]!.map((m) => m.replace(/^.*; /, "").replace("how many", next === "も" ? "many" : "several"));
  if (best?.n === 1 && s === "何" && /^[十百千万億倍]/.test(next ?? "")) best.senses = [["many; how many"], ...best.senses]; // 九億何千万, 何倍も
  if (best && s === "スーパー" && /^[ァ-ヶ]/.test(next ?? "")) best.senses = [["super"], ...best.senses.filter((m) => m.join() !== "super")]; // スーパーアリーナ is no supermarket
  return shown;
}

/** A word as the learner sees it: one token, or several that the dictionary knows as one word. */
export interface Unit extends Word {
  entries: Entry[]; // what a click shows, best first
}

/** The entry that counts. Kana words stay apart unless they're a set phrase, so しまっ+て has its own meaning, not a run's. */
const main = ({ s, entries }: Unit): Entry | undefined => (KANJI.test(s) ? undefined : entries.find((e) => e.n === 1)) ?? entries[0];

/**
 * How an entry's main reading sounds in the form the word has here. Only the ending can differ: 間が抜けた, from 間が抜ける.
 */
function readingIn(s: string, { w, r }: Entry): string {
  s = wide(s);
  let same = 0;
  while (same < s.length && s[same] === w[same]) same++;
  return toHiragana(r.slice(0, r.length - w.length + same) + s.slice(same));
}

/**
 * The name a mark is kept under. Who knows a verb knows that it can be done (稼げる and 食べられる -> 稼ぐ, 食べる), but not what it
 * means behind て (みる). 見える and 聞こえる are verbs of their own.
 */
function markOf(l: string, best?: Entry): string {
  if (!best || !(best.can || best.senses[0]!.some((m) => /^(can|could|to be able to) /.test(m))) || /(見|聞こ)える$/.test(l)) return l;
  return l.endsWith("られる") ? l.replace(/られる$/, "る") : plain(l);
}

/**
 * Joins what the tokenizer cut up (洗濯+物, しょうが+ない), so that a word has one meaning and one mark, and reads each word
 * as the dictionary does: the tokenizer often picks a rare reading (割る as われる, 入り口 as いりくち).
 * found: the entries of each word.
 */
export function units(words: Word[], found: Entry[][]): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < words.length; ) {
    const word = words[i]!, entries = found[i] ?? [], best = entries[0];
    const tokens = words.slice(i, i + (best?.n ?? 1)), last = tokens.at(-1)!;
    const s = tokens.map((w) => w.s).join("");
    const inKanji = KANJI.test(s);
    // The tokenizer knows better how names, endings and numbers are read, and the two words whose kanji changes its reading
    // (来る: 来た; 良い: 良かった, 気持ちいい: 気持ちよく).
    const changing = /^来れ?る$|来る$|[良よ]い$/.test(last.l);
    if (!best || tokens.length === 1 || !(inKanji || PHRASES.has(toHiragana(best.r)))) {
      const number = /[\d０-９]$/.test(words[i - 1]?.s ?? "") ? words.slice(0, i).map((w) => w.s).join("").normalize("NFKC") : "";
      const usual = best?.w === word.l && inKanji && !word.aux && !word.num && !changing && !told(word);
      out.push({ ...word, r: usual ? readingIn(s, best!) : counted(number, word), l: (behind(words, i) && !/^(ください|下さい)$/.test(s) ? "て" : "") + markOf(word.l, main({ ...word, entries })), entries: word.s === "か" && !entries.some((e) => e.n === 1) ? [] : entries }); // か + り isn't かり
      i++;
      continue;
    }
    const stem = best.r.replace(/([いよ]い|くる|これる)$/, "");
    const r = changing && stem !== best.r ? toHiragana(stem + (last.r || last.s)) : readingIn(s, best);
    const l = markOf(s.slice(0, -last.s.length) + last.l, best);
    out.push({ s, r: inKanji ? (SAID[s] ?? r) : "", l, p: "名詞", num: false, aux: isGrammar(word), entries: inKanji ? entries : entries.filter((e) => e.n > 1) });
    i += tokens.length;
  }
  return out;
}

/**
 * What stands under a hard word: its first meaning of at most 20 letters, or the start of a longer one. Notes behind a meaning
 * are left out. Those in front belong to it ("(dead) body", "(not) at all"), so they go only if it's too long otherwise
 * ("(husked grains of) rice").
 * Nothing for people's names: 森さん isn't "forest", and 哲 isn't "sage" (but 桜, on the lists, is mostly a cherry tree, and 山口 "Yamaguchi").
 */
export function shortMeaning(u: Unit): string {
  const best = main(u);
  if (!best || u.p === "人名" || (u.p === "名" && !best.level && !(u.name === NAME_KINDS.姓 && /^\p{Lu}\S*( [\p{Lu}(].*)?$/u.test(best.senses[0]![0]!)))) return "";
  const meanings = best.senses[0]!.map((m) => m.replace(/ \((?:[^()]|\([^()]*\))*\)/g, "")).map((m) => (best.can ? m.replace(/^to /, "can ") : m));
  const inFront = /^\(([^()]*)\) /;
  return meanings.map((m) => m.replace(inFront, "$1 ")).find((m) => m.length <= 20) ?? meanings[0]!.replace(inFront, "").replace(/^(?=.{31})(.{1,28}) .*/, "$1 …");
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

/**
 * What the learner gets to see of a word. The learner's own marks win. Then the word's JLPT level decides: words above the
 * learner's get their reading and meaning, the others only the reading of kanji that come later. The kanji decide for words
 * on no list; kanji on no list count as level 0 (hardest), and 々 only repeats the one before it.
 */
export function needsHelp(u: Unit, me: Learner, levels: KanjiLevels): "" | "reading" | "both" {
  if (me.known.has(u.l)) return "";
  if (me.unknown.has(u.l)) return "both";
  if (u.num) return "";
  const level = main(u)?.level ?? 0;
  if (!KANJI.test(u.s)) {
    // In kana, many words look the same: only longer ones count, and only if the dictionary knows just one that fits.
    // shortcut: no help for katakana words, most of them are English. Give them some when learners ask.
    const sure = !u.aux && u.s.length > 2 && !/^[\p{Script=Katakana}ー]+$/u.test(u.s) && u.entries.filter((e) => e.n === main(u)!.n).length === 1;
    return sure && level < Math.min(me.level, 5) ? "both" : ""; // whoever reads no kanji yet still knows これ
  }
  if (!u.r) return "";
  const later = [...u.s].some((c) => c !== "々" && KANJI.test(c) && (levels.get(c) ?? 0) < me.level);
  return (level ? level < me.level : later) ? "both" : later ? "reading" : "";
}

/**
 * Gets dots and a window: only what the window can say something about. Hiragana that's in no dictionary is a piece of something
 * (でどこ), not a name. And 20 letters that nobody knows are no word, whatever the tokenizer makes of them one day.
 */
export const pressable = (u: Unit): boolean => canLookUp(u) && (u.entries.length > 0 || !!u.name || (u.s.length <= 20 && /[^ぁ-んー]/.test(u.s)));

/** Flips what the learner sees of a word: help shown -> known; hidden -> unknown. */
export function toggleMark(u: Unit, me: Learner, levels: KanjiLevels): void {
  const shown = needsHelp(u, me, levels);
  me.known.delete(u.l);
  me.unknown.delete(u.l);
  (shown ? me.known : me.unknown).add(u.l);
}

/** Which reading goes over which kanji: (目を覚まし, めをさまし) -> 目 め, を, 覚 さ, まし. */
export function furigana(s: string, r: string): [text: string, reading: string][] {
  const pieces = s.match(/[\p{Script=Hiragana}\p{Script=Katakana}ー]+|[^\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu) ?? [];
  const fit = r.match(new RegExp(`^${pieces.map((p) => (KANA.test(p) ? `(${toHiragana(p)})` : "(.+?)")).join("")}$`));
  return fit ? pieces.map((p, i) => [p, KANA.test(p) ? "" : fit[i + 1]!]) : [[s, r]];
}
