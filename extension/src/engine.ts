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
  aux: boolean; // a name, an ending or a helper verb (食べて+いる): no word to learn if it's in kana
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
  半月: "はんつき", 出ろ: "でろ", 弾: "たま", 何分: "なんぷん", 来ら: "こら", 熱そ: "あつそ", 餃子: "ぎょうざ", 未だ: "いまだ", 幅広: "はばひろ",
  集っ: "つどっ", 女: "おんな", 彼の: "かれの", 一分: "いっぷん", 二分: "にふん", 三分: "さんぷん", 三位: "さんい", 百歳: "ひゃくさい",
};

// Words that are read differently next to certain others: dictionary form, where (_ is the word itself), what to replace, by what.
const SAID_WHERE: [l: string, where: RegExp, from: string | RegExp, to: string][] = [
  ["何", /_[だでとなのて]/, "なに", "なん"], // 何ですか, but 何を is なに
  ["風", /(な|いう)_/, "かぜ", "ふう"], // こんな風に
  ["後", /(^|[ぁ-ん、。])_/, /.+/, "あと"], // 食べた後, but 一年後 is ご
  ["今", /_(?!シーズン|クール|大会|作|期|学期|世紀|年度|場所|国会|[春夏秋冬季節])/, "こん", "いま"], // 今東京にいます, but 今シーズン
  ["米", /お_|(?<![日英対訪在欧])_([ぁ-ん、。一粒農作粉油袋]|$)/, /.+/, "こめ"], // rice; else the USA: 米軍, 日米の
  ["土", /_(?![日・曜)）])/, "ど", "つち"], // earth; else Saturday
  ["市場", /(魚|朝|朝の|近くの|地元の|港の|町の|街の)_|_[にでへを](行|買|着|来|歩|食|向か|やって)/, "しじょう", "いちば"], // with stalls; else the economy
  ["下", /(条件|制度|法律?|支配|監督|指導|影響|状況|環境|名|合意|契約|政権|保護|管理|方針|協力|前提|旗|両親|先生|師匠)の_/, "した", "もと"], // under a rule or a person
  ["出", /の_/, "しゅつ", "で"], // 貴族の出
  ["表", /_(へ|に[出立現飛]|で[待遊]|の(顔|世界|通り|道))|裏と_|_[とも]裏/, "ひょう", "おもて"], // the outside; else a table
  ["実", /_(を言|の(息子|娘|子|兄|弟|姉|妹|父|母|親|家族))/, "み", "じつ"], // the truth; else a fruit
  ["今日", /_では(?!な|あり|ござ)/, /.+/, "こんにち"], // nowadays
  ["一目", /_(?!置|瞭)/, /.+/, "ひとめ"],
  ["一家", /_/, /.+/, "いっか"], // かずや, a name, to the tokenizer
  ["中", /(部屋|学校|会社|店|クラス|顔|頭|服|庭|国|村|島|明日|今年|[1１][日年])_/, "ちゅう", "じゅう"], // all over; else "in the middle of"
  ["中", /(..)\1_は/, "ちゅう", "なか"], // 外はカリカリ中はふわふわ
  ["十分", /_(くらい|ぐらい|ほど|程|間|後|前|以内|おき|ごと|かか|待|歩|休|煮|焼|茹|で着)/, /.+/, "じゅっぷん"], // ten minutes; else "enough"
  ["物", /[ァ-ヶー]_/, "ぶつ", "もの"], // アクション物
  ["柄", /(包丁|ナイフ|傘|刀|斧|鎌|ほうき|スコップ|フライパン)の_/, /.+/, "え"], // a handle; else a pattern
  ["高", /_(すぎ|過ぎ)/, "だか", "たか"],
  ["百", /_合/, /.+/, "ゆ"],
  ["合", /百_/, /.+/, "り"], // 百合, a lily
  ["間", /ぬ_|束の_/, "あいだ", "ま"], // 知らぬ間に
  ["味", /(?<!人間|人情|真実|現実|新鮮|具体)_/, /^み$/, "あじ"], // チョコ味
  ["沢山", /(?<![具子盛り])_/, "だく", "たく"],
  ["大分", /_(?![県市駅はがのにでとへ])/, /.+/, "だいぶ"], // 大分良くなった; else the city Ōita
  ["方", /[こそ]の_(?!が)/, "ほう", "かた"], // この方は先生です: a person
  ["来る", /_(?![\d０-９一二三四五六七八九十])/, "きたる", "くる"], // 来る途中, but 来る五月
  ["日", /(?<![\d０-９一二三四五六七八九十百何数])_([ぁ-ん、。]|$)/, /にち|び/, "ひ"],
  ["病", /_に(伏|倒|かか|冒|侵|苦)/, "びょう", "やまい"],
  ["均", /(100|１００|百)_/, /.+/, "きん"], // 100均
  ["月", /[\d０-９]_/, "つき", "がつ"], // 5月
  ["的", /(^|[ぁ-ん])_[をにがは]/, "てき", "まと"], // 的に当てる, but 積極的に
  ["奉る", /_/, /^まつ/, "たてまつ"],
  ["額", /_[にの](汗|傷|手|しわ|シワ|熱)|_を(拭|出|押|こす)/, "がく", "ひたい"], // a forehead; else an amount
  ["兄", /_/, /^けい$/, "あに"],
  ["水", /[ぁ-ん、。]_/, "すい", "みず"],
  ["描く", /_(?!れ)/, "えが", "か"],
  ["空く", /腹[がもは]?_/, "あ", "す"], // お腹空いた
  ["開く", /[がも]_(?!れ)/, "ひら", "あ"], // ドアが開いた, but 本を開いた
  ["被る", /(?<!(損害|被害|迷惑|影響|恩恵)を)_/, "こうむ", "かぶ"], // 帽子を被る
  ["抱く", /([感心念意疑問夢望恨憧安満味待怒思想象志情見妬]|憎しみ|恨み|あこがれ|憧れ|思い|想い|疑い)を_/, /^だ/, "いだ"], // a feeling; else a person
  ["抱く", /(?<!([感心念意疑問夢望恨憧安満味待怒思想象志情見妬]|憎しみ|恨み|あこがれ|憧れ|思い|想い|疑い)を)_/, "いだ", "だ"],
  ["脅かす", /(?<!(平和|安全|命|生活|地位|存在|健康|社会|立場|権利)を)_(ない|て|た|な|そう)/, "おびやか", "おどか"], // to startle; else to threaten
  ["捻る", /_/, "ねじ", "ひね"],
  ["汚す", /[名誉面顔聖]を_/, "よご", "けが"],
  ["甘い", /_/, "うま", "あま"],
  ["鈍い", /_/, "のろ", "にぶ"],
  ["辛い", /[食味麺鍋舌水]|料理|辛子|カレー|ラーメン|キムチ|ソース|スープ|スパイス/, "つら", "から"], // spicy; else painful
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
];

const readings = (list: string): Record<string, string> => Object.fromEntries(list.split(" ").map((x) => [x[0], x.slice(1)]));
// One-kanji words that the tokenizer takes for an ending when they follow a word like 昨日 or みんな: 昨日車で is くるま, not …しゃ.
const OWN = readings(
  "車くるま 家いえ 店みせ 人ひと 雨あめ 風かぜ 水みず 酒さけ 薬くすり 魚さかな 犬いぬ 虫むし 馬うま 体からだ 顔かお 口くち 手て 声こえ 歌うた 話はなし 物もの 味あじ " +
    "色いろ 形かたち 力ちから 心こころ 国くに 街まち 道みち 山やま 川かわ 島しま 橋はし 坂さか 池いけ 林はやし 城しろ 外そと 上うえ 下した 次つぎ 日ひ 時とき 光ひかり " +
    "星ほし 石いし 草くさ 粉こな 油あぶら 皮かわ 骨ほね 紙かみ 箱はこ 袋ふくろ 玉たま 船ふね 神かみ 兄あに 墓はか 罪つみ 君きみ 金かね 女おんな 器うつわ",
);
// Adjectives that it takes for a noun or an ending before すぎ and そう: これ高そう is たか, not …だか.
const STEM = readings(
  "高たか 強つよ 弱よわ 長なが 短みじか 速はや 苦にが 旨うま 良よ 悪わる 寒さむ 熱あつ 重おも 軽かる 近ちか 痛いた 古ふる 薄うす 堅かた 低ひく 臭くさ 尊とうと 賢かしこ 酷ひど 幼おさな 温ぬる",
);

const told = ({ s, l }: Word): boolean => s in SAID || SAID_WHERE.some(([word]) => word === l);

/** The tokens of one line -> its words. */
export const toWords = (tokens: Token[]): Word[] =>
  tokens.map((t, i) => {
    const w = toWord(t), before = tokens[i - 1];
    // 森 is a name before さん or a first name, and a forest elsewhere.
    if (t.pos_detail_1 === "固有名詞" && [t, before, tokens[i + 1]].filter((x) => x?.pos_detail_2 === "人名").length > 1) w.p = "人名";
    else if (t.pos_detail_1 !== "接尾") w.r = SAID[w.s] ?? w.r; // endings are fine: 三年間 is …かん
    else if (w.s === "家" && before?.pos_detail_2 === "人名") w.r = "け"; // 山田家
    else if (before && !w.num && (/動詞|副詞可能|代名詞/.test([before.pos, before.pos_detail_1, before.pos_detail_2].join()) || /^(本当|ほんと|マジ|普通|自分|いくら|かなり|誰か|毎日|朝|[春夏秋冬]|週間|時間|[日時分年])$/.test(before.surface_form)))
      w.r = OWN[w.s] ?? w.r;
    else if (/[ぁ-ん]$/.test(before?.surface_form ?? "") && /^[手物者道馬時]$/.test(w.s)) w.r = OWN[w.s] ?? "もの";
    // No eye in 3人目, 2つ目 and 3着目.
    if (w.s === "目" ? t.pos_detail_1 === "接尾" || before?.surface_form === "つ" : before?.pos_detail_1 === "数" && /^.目$/.test(w.s)) w.num = true;
    if (w.s === "第" && tokens[i + 1]?.pos_detail_1 === "数") w.num = true;
    if (STEM[w.s] && /^(すぎ|過ぎ|そう)/.test(tokens[i + 1]?.surface_form ?? "")) Object.assign(w, { r: STEM[w.s], l: w.s + "い", aux: false });
    const text = (some: Token[]) => some.map((x) => x.surface_form).join("");
    const line = `${text(tokens.slice(0, i))}_${text(tokens.slice(i + 1))}`;
    for (const [l, where, from, to] of SAID_WHERE) if (w.l === l && where.test(line)) w.r = w.r.replace(from, to);
    return w;
  });

/**
 * Worth a click: anything with kanji (に対して too, a particle to kuromoji), and kana words other than particles,
 * auxiliaries and symbols. A lone kana (ん, の) is grammar whatever kuromoji calls it, but a polite お may begin a word: お+土産.
 */
export const canLookUp = (w: Word): boolean =>
  KANJI.test(w.l) || (KANA.test(w.l) && w.l.length > 1 && !["助詞", "助動詞", "記号"].includes(w.p)) || (w.p === "接頭詞" && /^[おご]$/.test(w.s));

/** A dictionary entry as the popup shows it. */
export interface Entry {
  id: string; // JMdict's entry number, in base 36
  w: string; // how it's written; "" when that's normally in kana
  r: string; // its main reading
  senses: string[][]; // each is a list of English words for the same thing
  n: number; // how many words of the line it covers: the tokenizer cuts 神回 in two
  level: number; // on the JLPT word lists: 5 is N5 (easiest) … 1 is N1; 0 = on none
}

/** Which of the 256 dictionary files holds a word. build-words.mjs and the lookup must agree on it. */
export const wordShard = (key: string): number => toHiragana(key).codePointAt(0)! % 256;

// Common words that the ranking below gets wrong or can't find: what to look up first instead, for the word as it stands in
// the line or for its dictionary form. Add to it when users report one.
const INSTEAD: Record<string, string> = {
  だれ: "誰", もの: "物", つく: "付く", に関する: "関する", を通じて: "通じて", 正しく: "正しい", 意外と: "意外",
  熱す: "熱する", 反す: "反する", 没す: "没する", 生れる: "生まれる", なんか: "何か", ママ: "お母さん", 弾ける: "弾く", 出ろ: "出る",
  すごく: "すごく", 凄く: "凄く", 推し: "推し", 突き当たり: "突き当たり", 効きめ: "効き目", 済み: "済み", 集っ: "集う", 彼の: "彼", 均: "百均", 奴ら: "やつ", 染む: "染みる", 熱そ: "熱い",
};

// Common words whose usual meaning isn't the dictionary's first one (肉: "flesh"), or has only a long text there. This is
// shown first instead. At most 20 letters. 額|がく means 額 only where it's read がく. Add to it when users report a word.
export const USUAL: Record<string, string> = {
  凄い: "amazing", すごい: "amazing", 酷い: "terrible", ひどい: "terrible", 美味しい: "delicious", 美味い: "delicious", 旨い: "delicious",
  為: "for, because of", ため: "for, because of", 間: "between, during", 後: "after, later", 先: "ahead, first", 周り: "around", 他: "other",
  別: "another, separate", 問題: "problem", 心: "heart, mind", 言葉: "word, language", 相手: "the other person", 敵: "enemy", 連中: "those guys",
  大丈夫: "all right", 無理: "impossible", 早い: "early, quick", 大変: "difficult, very", 楽: "easy, comfortable", 平気: "fine, not bothered",
  最低: "worst, lowest", 失礼: "rude", 不思議: "strange, mysterious", 微妙: "subtle, so-so", 変態: "pervert", 懐かしい: "nostalgic",
  苦手: "bad at", 得意: "good at", 正直: "honestly", 結構: "quite", 全く: "completely", 相当: "considerable", 実は: "actually",
  必ず: "without fail", 急に: "suddenly", 突然: "suddenly", 一緒: "together", 改めて: "again", 何とか: "somehow", 一旦: "once, for now", 今度: "next time",
  今更: "too late now", 御: "(polite prefix)", 下さる: "please", 肉: "meat", 土産: "souvenir, gift", 携帯: "mobile phone", 弾: "bullet",
  核: "core, nucleus", 曲: "song, tune", 商品: "product, goods", 特典: "bonus", 会場: "venue", 上司: "boss", 主人: "husband, master",
  監督: "director, coach", 風邪: "a cold", 格好: "look, appearance", 調子: "condition", 余裕: "room to spare", 役割: "role", 予算: "budget",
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
  あまり: "not very, too much", 余り: "not very, remainder", 一杯: "full, a lot, a cup", よく: "often, well",
  しばらく: "for a while", 暫く: "for a while", しっかり: "firmly, properly", すっかり: "completely", ちゃんと: "properly",
  どんどん: "more and more", ずっと: "all the time, by far", 決して: "never", 到底: "not possibly", 一向: "not at all", 一向に: "not at all", まさか: "no way, surely not",
  どうして: "why, how", だって: "because, but, even", なんとも: "nothing, quite", 何とも: "nothing, quite",
  ただ: "only, just, free", 只: "only, just, free", 唯: "only, just, free", どうやら: "it seems, somehow", 如何: "how", 大方: "mostly, probably",
  万一: "just in case", 万が一: "just in case", 一番: "the most, number one", 一方: "on the other hand", 他方: "on the other hand",
  一時: "a while, one o'clock", 一見: "at first glance", 一面: "one side, all over", 一気: "in one go", 途端: "as soon as", 前: "before, in front", 無い: "not there, none",
  おかげ: "thanks to", お陰: "thanks to", お蔭: "thanks to", せい: "because of, fault", 所為: "because of, fault",
  くださる: "please", ちょうだい: "please give me", 頂戴: "please give me", おいで: "come here", いらっしゃい: "welcome, come in",
  ごちそうさま: "thanks for the meal", しょうがない: "it can't be helped", 仕方がない: "it can't be helped", 仕方ない: "it can't be helped", すまない: "sorry", 済まない: "sorry", 承知: "understood, consent",
  あいつ: "that guy", そいつ: "that guy", こいつ: "this guy, this one", やばい: "crazy, bad, awesome",
  うまい: "delicious, skillful", めちゃくちゃ: "super, messed up", 滅茶苦茶: "super, messed up", 無茶苦茶: "super, messed up",
  嫌: "disliked, unpleasant", 元気: "healthy, lively", 丈夫: "strong, durable", 遅い: "late, slow", 険しい: "steep, severe", 卑しい: "vulgar, greedy",
  緩やか: "gentle, gradual", 不良: "bad, delinquent", 本格: "genuine, serious",
  背: "back, height", 横: "side, beside", 脇: "side, armpit", "額|がく": "amount", 仏: "Buddha",
  "中|じゅう": "all over, throughout", "中|ちゅう": "during, while", "様|よう": "way, manner, like", 振り: "pretence, swing", 気味: "a touch of, feeling",
  万: "ten thousand", 度: "time, degree", 位: "rank, about", 級: "class, level", 課: "section, lesson", 計: "total, plan", 句: "phrase, verse",
  式: "ceremony, formula", 性: "sex, nature", 巻: "volume, roll",
  牛: "cow, beef", 豆: "beans", 蕎麦: "soba noodles", 麻: "hemp, linen", 藁: "straw", 冠: "crown", 頂: "summit, top", 頂点: "top, peak",
  火口: "crater", 衛星: "satellite", 首都: "capital city", 縁側: "veranda, porch", 日の丸: "Japanese flag", 急行: "express train", 見晴らし: "view",
  お嬢さん: "young lady, daughter", 年寄り: "elderly person", 年寄: "elderly person", 博士: "doctor, professor", 兵隊: "soldier",
  婿: "son-in-law, groom", 横綱: "sumo grand champion", 司会: "host, presenter", 極楽: "paradise", 禅: "Zen", 還暦: "60th birthday",
  故障: "breakdown", 注意: "caution, attention", 工夫: "devising, ingenuity", 素質: "talent, potential", 催促: "urging, demand", 万歳: "hurray, cheers",
  見舞い: "visiting the sick", 家出: "running away", 片言: "broken language", 遭難: "accident, being lost", 行政: "administration",
  司法: "justice system", 取材: "reporting, interview", 創刊: "first issue", 手当て: "allowance, treatment", 手当: "allowance, treatment",
  定着: "taking root", 付属: "attached, included", 後の祭り: "too late now", 後の祭: "too late now", 見せ物: "show, spectacle", 見世物: "show, spectacle",
  ドキドキ: "heart pounding", こだわり: "attention to detail", ゆとり: "room to spare", まとめ: "summary",
  差す: "to shine, to hold up", 吸う: "to breathe in, smoke", 鳴く: "to bark, meow, chirp", 受ける: "to receive, to take", 行う: "to do, to hold",
  起こす: "to wake up, to cause", 起す: "to wake up, to cause", 過ぎる: "to pass, be too much", 寄る: "to drop by, approach",
  いじめる: "to bully, to tease", 苛める: "to bully, to tease", 明ける: "to dawn, begin, end", 預ける: "to leave, to entrust", 伺う: "to ask, to visit",
  通じる: "to get through", 通ずる: "to get through", 解く: "to solve, to untie", 納める: "to pay, to supply", 斬る: "to cut down, to slay",
  接する: "to deal with, touch", 揃える: "to arrange, collect", 伝わる: "to be conveyed", 突く: "to poke, to thrust", 延びる: "to be prolonged",
  話しかける: "to talk to someone", 話し掛ける: "to talk to someone", まとまる: "to come together", 纏まる: "to come together",
  まとめる: "to collect, sum up", 纏める: "to collect, sum up", 湧く: "to gush, to well up", さらう: "to kidnap, snatch", いじる: "to fiddle with", 弄る: "to fiddle with",
  絡む: "to get entangled", こだわる: "to be particular", 悟る: "to realize", 取り組む: "to work on, tackle", 設ける: "to set up",
  はまる: "to be hooked on, fit", いけない: "no good, must", すごく: "very, really", 凄く: "very, really", 最後: "last, end", 逆: "opposite, reverse",
  順番: "turn, order", 行列: "line, queue", 地元: "local, hometown", 味方: "ally, friend", 無事: "safe and sound", 遅刻: "being late",
  事件: "incident, crime", 現場: "the scene, on site", 捜査: "investigation", 逃走: "escape, running away", 浸水: "flooding", 用: "for use, business",
  "日|ひ": "day, sun", "様|さま": "polite Mr. or Ms.", その人: "that person", 半額: "half price", 紅葉: "autumn leaves", お参り: "visit to a shrine",
  昔ながら: "as in the old days", 推し: "one's favorite", 初見: "first time seeing", 案件: "sponsored job, case", 撮れ高: "usable footage",
  配信者: "streamer", 実況者: "live commentator", 登録者: "subscriber", 登録者数: "subscriber count", 経験値: "experience points",
  神引き: "incredible luck", 新曲: "new song", あっさり: "light, easily", 味変: "change of flavor", 替え玉: "extra noodles", 照り: "shine, glaze",
  肉汁: "meat juices", もも肉: "thigh meat", 手羽先: "chicken wing", 角煮: "braised pork belly", 青魚: "blue-backed fish", 水気: "water, moisture",
  余熱: "residual heat", 部長: "department head", 洋服: "clothes", 留守中: "while away", 何もかも: "everything", 高校生: "high school student",
  女子高生: "high school girl", ほっと: "with relief", 帰国: "returning home", 重視: "valuing highly", 語学: "language study", 持ち物: "belongings",
  抱える: "to hold, to carry", 背負う: "to carry on the back", 一本: "one long thing", 直後: "right after", 決勝: "the final",
  入学式: "entrance ceremony", 受験: "taking an exam", 連れてくる: "to bring along",
  下地: "base, foundation", 系: "type, system", 丈: "length, height", 魔王: "demon king", 数: "number, several", 前後: "before/after, around",
  日本代表: "Japan national team", 采配: "command, direction", 体幹: "core of the body", 有給: "paid leave", 最終回: "final episode",
  伏線回収: "foreshadowing payoff", 作画崩壊: "badly drawn art", 遠距離恋愛: "long-distance love", 人間不信: "distrust of people",
  滑りやすい: "slippery", たまらない: "unbearable, so good", えぐい: "insane, harsh", ふわふわ: "soft, fluffy", 爆死: "failing badly",
  迫る: "to approach, press", 認める: "to admit, recognize", 鍛える: "to train, to forge", 診てもらう: "to see a doctor", 捌く: "to fillet, to handle",
  振る: "to wave, to shake", 頂きます: "to eat, to receive", 向き合う: "to face", 甘える: "to act spoiled", 心に刺さる: "to hit home",
  外れる: "to come off, to miss", しつける: "to train, discipline", ついてる: "attached, lucky", 塗り替える: "to repaint, to break",
  振り回す: "to swing, manipulate", 折り返す: "to turn back, reply", 垂らす: "to hang, to drip", 減らす: "to reduce", 切符を切る: "to issue a ticket",
  恐れ入ります: "excuse me, thank you", 不安定: "unstable", 無茶: "reckless, absurd", 適当: "suitable, sloppy", 惜しい: "so close, a pity",
  済み: "already done", 審判: "referee, judge", 鼻水: "runny nose", 大物: "big one, big shot", 科目: "school subject", 法: "law, method",
  公式: "official, formula", 修学旅行: "school trip", 未来: "future", 幼い頃: "childhood", 会計: "the bill, accounting", 素材: "material, ingredient",
  克服: "overcoming", 家電量販店: "electronics store", 内見: "apartment viewing", 物件: "property", 敷金: "security deposit", 礼金: "key money",
  傷: "wound, scratch", 都内: "inside Tokyo", 海外: "overseas, abroad", 三日坊主: "gives up quickly", 階建て: "-story building",
  年ぶり: "after … years", 百均: "100-yen shop", 突き当たり: "end of the street", 気になる: "to be curious about", 思い切って: "boldly", なかなか: "quite, not easily",
  とりあえず: "for now, first", くだらない: "stupid, trivial", かっこいい: "cool", 格好いい: "cool", かわいそう: "poor thing, pitiful", だいたい: "roughly, mostly", 一つ目: "first", "１つ目": "first", 玉: "ball, coin", 号車: "car number", 次会: "after-party", 滅私奉公: "selfless devotion",
  向かう: "to head for, to face", 代わる: "to stand in for", 自己責任: "at your own risk", 慰謝料: "compensation", 発覚: "being found out", お持ち帰り: "takeout", お手伝い: "help", お土産: "souvenir, gift", お花: "flower", お見舞い: "visiting the sick",
  お預け: "leaving, depositing", お休み: "good night, day off", お疲れ: "good work, tired", お付き合い: "company, dating", お安い: "cheap, easy",
  お伺い: "visit, question", お迎え: "pick-up, welcome", ご機嫌: "mood, good mood", お勤め: "job, duty", お邪魔: "visiting, bothering",
  お粥: "rice porridge", 粥: "rice porridge",
  離乳食: "baby food", 両立: "managing both", 送り迎え: "drop-off and pick-up", 謎: "mystery", 体積: "volume", 瀕する: "to be on the verge",
  投下: "dropping", 夕食: "dinner", ぐちゃぐちゃ: "messy, soggy", 鬼: "demon, ogre", 合計: "total", "人前|ひとまえ": "in front of others",
  "脅かす|おどかす": "to startle, threaten", "脅かす|おびやかす": "to threaten",
  コンセント: "power outlet", キャリア: "career", セックス: "sex", ダイヤ: "diamond, timetable", ジャンパー: "jacket",
};

// Set phrases that the tokenizer always cuts up. Only these may end in a particle or in た, and only these are joined when
// they're in kana: anywhere else, a match is mostly a coincidence (する+と isn't "and then", 来+た isn't "all right").
const PHRASES = new Set(
  ("誰も 誰か 誰でも 何も 何か 何でも 何度も 何回も 一度も 一度に 一人も 少しも 強いて 何気に 出来るだけ いつ どこか いつでも いつまでも そのうち そういえば できれば " +
    "もしかすると もしかしたら しょうがない いけない とんでもない たまに だらしない すまない ばからしい わがまま うまくいく しかたがない しかたない 思い切って 日当たり しつけ かかわらず まあまあ おやつ うがい ひげ じゃんけん あらすじ " +
    "すぐに ずらっと あちらこちら こちらこそ ございます おはようございます ありがとうございます おめでとうございます おかげさまで おいでになる " +
    "どうぞよろしく いってらっしゃい かしこまりました").split(" "),
);

/** お待ち -> 待ち, for the few polite forms that are one word to the tokenizer and none to the dictionary. */
const plainly = (l: string): string => l.replace(/^[おご](?=\p{Script=Han})/u, "");

/** The dictionary files a click on this word needs: one or two. */
export const shardsFor = ({ s, l }: Word): number[] => [...new Set([INSTEAD[s] ?? INSTEAD[l] ?? l, l, s, plainly(l)].map(wordShard))];

// 行ける -> 行く: most can-do forms have no entry of their own.
const PLAIN: Record<string, string> = { え: "う", け: "く", げ: "ぐ", せ: "す", て: "つ", ね: "ぬ", べ: "ぶ", め: "む", れ: "る" };

/**
 * What word i of a line most likely means: at most 3 entries, best first.
 * A row is `reading \t form|form \t flags \t sense…` and a sense is `marks¦gloss¦gloss`. The flags used here: a leading
 * g, i, k or s = verb, C = common, U = usually written in kana, a tag with an i after the ~ = on a list of 10,000 basic
 * words, #id = the entry (one row per reading, the main one first), #5 behind it = its JLPT level.
 * The rules and weights were tuned on test/lookup.mjs: change them only with its results in view.
 */
export function findEntries(rows: string[], words: Word[], i: number): Entry[] {
  const { s, r, l, p } = words[i]!, instead = INSTEAD[s] ?? INSTEAD[l];

  // The tokenizer's word list is from 2007 and cuts up newer words and set phrases (神+回, 一+人, なら+ない), so the longest
  // run of tokens with an entry wins.
  const runs: [text: string, said: string, n: number][] = [];
  for (let j = Math.min(i + 4, words.length - 1); j > i; j--) {
    const last = words[j]!;
    const head = words.slice(i, j).map((w) => w.s).join("");
    const loose = last.p === "助詞" || last.p === "記号" || /^(たら?|だ|だろ|だっ|で)$/.test(last.s);
    if (loose && last.s !== "々" && !PHRASES.has(head + last.s)) continue;
    // 3人目 isn't 人目 (attention), 三つ目 isn't "three-eyed", 100万人 isn't 万人 (everybody), 1日中 isn't 日中 (daytime).
    if (last.s === "目" ? words[i]!.num || /^[三四]つ$/.test(head) : words[i - 1]?.num && (last.num || last.s === "中")) continue;
    const said = words.slice(i, j + 1).map((w) => w.r || toHiragana(w.s)).join("");
    // As a verb before as a noun: 気を付け+て is from 気を付ける, not the command "attention!", and 説明+し isn't 説明し.
    // 寝+ず isn't 寝ぬ, an old word. 保+湿し is 保湿 and し.
    const forms = last.p !== "動詞" ? [last.s, last.l === "ぬ" ? last.s : last.l] : last.l === "する" ? [last.l] : [last.l, last.s];
    if (last.p === "動詞" && KANJI.test(head) && /^\p{Script=Han}し$/u.test(last.s)) forms.push(last.s[0]!);
    for (const form of forms) runs.push([head + form, said, j - i + 1]);
  }
  const plain = l.replace(/([えけげせてねべめれ])る$/, (_, e: string) => PLAIN[e]!);

  // One pass over the file, keeping only the rows of the texts we may ask for.
  const texts = [instead ?? l, l, s, plain, plainly(l), ...runs.map(([text]) => text)];
  const near = new Map<string, string[][]>(texts.map((key) => [toHiragana(key), []]));
  const keys = [...near.keys()];
  for (const row of rows) {
    const names = toHiragana(row.slice(0, row.indexOf("\t", row.indexOf("\t") + 1)));
    if (!keys.some((key) => names.includes(key))) continue; // splitting them all takes twice as long
    const cells = row.split("\t");
    for (const key of new Set([cells[0]!, ...(cells[1] ?? "").split("|")].map(toHiragana))) near.get(key)?.push(cells);
  }

  const find = (key: string, said: string, n = 1): Entry[] => {
    const hits = new Map<string, { score: number; exact: boolean; common: boolean; inKana: boolean; entry: Entry }>();
    for (const [reading = "", written = "", flags = "", ...senses] of near.get(toHiragana(key))!) {
      const [, id = "", level = 0] = flags.split("#");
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
        const entry = { id, w, r: reading, senses: senses.map((x) => x.split("¦").slice(1)), n, level: +level };
        hits.set(id, { score, exact, common, inKana, entry });
      }
    }
    return [...hits.values()]
      .sort((a, b) => b.score - a.score)
      .filter((h) =>
        n > 1
          ? h.exact && (h.inKana || h.entry.w === key || (PHRASES.has(key) && hits.size === 1)) // spelled as it normally is: し+てい isn't 指定
          : h.exact || h.common || h.inKana, // ヤバ isn't 矢場, a rare word that only sounds the same
      )
      .filter((h, place) => place === 0 || h.common) // rare alternatives are clutter
      .map((h) => h.entry);
  };

  const run = runs.map(([text, said, n]) => find(text, said, n)).find((found) => found.length) ?? [];
  const own = instead ? find(instead, r || toHiragana(s)) : [];
  own.push(...find(l, l === "来る" ? "くる" : r || toHiragana(l))); // 来る is the one verb whose kanji changes its reading
  if (!own.length) own.push(...find(plain, r));
  if (!own.length && plainly(l) !== l) own.push(...find(plainly(l), r.slice(1)));
  // kuromoji calls 推し a form of 推す, but it's also a noun with its own entry, and only a noun can stand before が. 薄めに is
  // one too, but not 薄めて.
  const noun = s !== l && s.length > 1 ? find(s, r).filter((e) => toHiragana(e.r) === r) : [];
  const all = /.[がをのはも]$|め(に|で|だ|です)$/.test(s.at(-1) + (words[i + 1]?.s ?? "")) ? [...run, ...noun, ...own] : [...run, ...own, ...noun];
  const shown = all.filter((e, n) => all.findIndex((x) => x.id === e.id) === n).slice(0, 3);

  const best = shown[0], usual = best && (USUAL[`${best.w}|${best.r}`] ?? USUAL[best.w || best.r]);
  if (usual) best.senses = [[usual], ...best.senses.filter((meanings) => meanings.join() !== usual)];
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
  let same = 0;
  while (same < s.length && s[same] === w[same]) same++;
  return toHiragana(r.slice(0, r.length - w.length + same) + s.slice(same));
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
    // (来る: 来た; 良い: 良かった).
    const changing = /^来れ?る$|来る$|良い$/.test(last.l);
    if (!best || tokens.length === 1 || !(inKanji || PHRASES.has(toHiragana(best.r)))) {
      const usual = best?.w === word.l && inKanji && !word.aux && !word.num && !changing && !told(word);
      out.push({ ...word, r: usual ? readingIn(s, best!) : word.r, entries });
      i++;
      continue;
    }
    const r = changing ? toHiragana(tokens.map((w) => w.r || w.s).join("")) : readingIn(s, best);
    const l = s.slice(0, -last.s.length) + last.l;
    out.push({ s, r: inKanji ? r : "", l, p: "名詞", num: false, aux: false, entries: inKanji ? entries : entries.filter((e) => e.n > 1) });
    i += tokens.length;
  }
  return out;
}

/**
 * What stands under a hard word: its first meaning of at most 20 letters, or the start of a longer one. Notes behind a meaning
 * are left out. Those in front belong to it ("(dead) body", "(not) at all"), so they go only if it's too long otherwise
 * ("(husked grains of) rice").
 * Nothing for people's names: 森さん isn't "forest".
 */
export function shortMeaning(u: Unit): string {
  const best = main(u);
  if (u.p === "人名" || !best) return "";
  const meanings = best.senses[0]!.map((m) => m.replace(/ \((?:[^()]|\([^()]*\))*\)/g, ""));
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
