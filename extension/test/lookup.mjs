// Checks what a click on a word shows, on the built dictionary. Run it after `npm run build` whenever the ranking or the
// dictionary package changes. `node test/lookup.mjs 20` also lists 20 misses.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { TokenizerBuilder } from "@patdx/kuromoji";
import { canLookUp, findEntries, shardsFor, shortMeaning, toWords, units, USUAL } from "../src/engine.ts";

const dict = new URL("../dist/dict/", import.meta.url);
const gunzip = (file) => gunzipSync(readFileSync(new URL(file, dict)));
const loader = { loadArrayBuffer: async (name) => new Uint8Array(gunzip(name)).buffer };
const tokenizer = await new TokenizerBuilder({ loader }).build();
const files = Array.from({ length: 256 }, (_, n) => gunzip(`words/${n}.gz`).toString().split("\n"));
const click = (words, i) => findEntries(shardsFor(words[i]).flatMap((n) => files[n]), words, i);
const read = (text) => toWords(tokenizer.tokenize(text));

// 1. JMdict's editors linked example sentences to the entry, and to the meaning in it, that each word has there. The right
// entry must come first for 85% of them (it was 89% in 2026-12), and its first meaning, which stands under hard words,
// must be the right one for 75% (82%). A line is `entry id \t example…`; an example is
// `number of the meaning¦｜漢字《かんじ》 sentence¦English¦…¦the word as written there`.
const from = new URL("../node_modules/@johnmorrisdotca/jisho/dist/data/examples/", import.meta.url);
const pieces = await Promise.all(readdirSync(from).filter((f) => /^s\d+\.data\.js$/.test(f)).map((f) => import(new URL(f, from))));
const examples = pieces.flatMap((m) => m.PIECE.rows).flatMap((line) => {
  const [id, ...list] = line.split("\t");
  return list.map((x) => ({ id: id.replace(/^0+/, ""), meaning: x.split("¦")[0], text: x.split("¦")[1].replace(/｜|《[^》]*》/g, ""), word: x.split("¦").at(-1) }));
});

let tried = 0, first = 0, shown = 0, exact = 0;
const misses = [];
for (const { id, meaning, text, word } of examples.filter((_, n) => n % 40 === 0)) { // about 800 of them: a few seconds
  const words = read(text);
  const at = text.indexOf(word);
  let end = 0;
  const i = words.findIndex((w) => (end += w.s.length) > at && canLookUp(w)); // the first clickable piece of the word
  if (at < 0 || i < 0 || end - words[i].s.length >= at + word.length) continue;
  const place = click(words, i).findIndex((e) => e.id === id);
  tried++;
  if (place === 0) first++;
  else misses.push(`${word} in ${text}`);
  if (place >= 0) shown++;
  if (place === 0 && meaning === "1") exact++; // the dictionary's order, before USUAL
}
const percent = (n) => ((100 * n) / tried).toFixed(1) + "%";
console.log(`lookup: ${tried} words clicked, right entry first ${percent(first)}, among those shown ${percent(shown)}, right meaning first ${percent(exact)}`);
for (const miss of misses.slice(0, Number(process.argv[2] ?? 0))) console.log("  missed", miss);

// 2. Those sentences count a rare word as much as a common one, so the most common words are listed here by hand,
// each with a part of its first meaning: in kana, where words are easy to mix up (どう: "how" or "temple").
const common = {
  動詞: "いる to be, ある to be, する to do, なる to become, くる to come, いく to go, みる to see, いう to say, とる to take, " +
    "やる to do, つく to be attached, かける to hang, つける to attach, しまう to finish, あげる to raise, せる causative, てる to be",
  名詞: "こと thing, もの thing, ところ place, とき time, ほう direction, ため for, よう appearing, わけ reason, うち one's, " +
    "はず should, まま remaining, つもり intention, たち pluralizing, せい consequence, さん Mr, くん Mr, これ this, それ that, " +
    "ここ here, そこ there, どこ where, なん what, だれ who, わたし I;, ぼく I;, みな everyone, いつ when, いま now",
  副詞: "どう how, そう in that way, こう in this way, よく nicely, もう already, まだ still, また again, その that, どの which, " +
    "はい yes, うん yes, おや oh!",
};
const wrong = Object.entries(common).flatMap(([p, list]) => list.split(", ").flatMap((item) => {
  const [, l, meaning] = item.match(/^(\S+) (.*)$/);
  const got = click([{ s: l, r: "", l, p, num: false }], 0)[0]?.senses[0].join("; ") ?? "nothing";
  return got.includes(meaning) ? [] : [`${l} shows "${got}", not "${meaning}"`];
}));

// 3. What stands above and below the words of whole sentences. A word reported as wrong goes in here first, with its sentence.
const sentences = `
何ですか 何(なん)=what
何を食べる 何(なに)=what
こんな風に切ります 風(ふう)=manner
お米を炊く 米(こめ)=rice
米が高い 米(こめ)=rice
食べた後に寝る 後(あと)=after, later
一年後に会う 後(ご)=after, later
日本の夏 日本(にほん)=Japan
大勢の人が来た 大勢(おおぜい)=crowd of people
正しく使う 正しく(ただしく)=right
絵を描いてみた 絵を描い(えをかい)=to paint a picture
何か描いてみた 描い(かい)=to draw
気を付けて 気を付け(きをつけ)=to be careful
お腹空いた 空い(すい)=to be empty, free
お腹が空いた お腹が空い(おなかがすい)=to get hungry
少し間が抜けている 間が抜け(まがぬけ)=to look stupid
調子が良くない 調子が良く(ちょうしがよく)=in good condition
持って来てくれた 持って来(もってき)=to bring
寝ずに歩く 寝(ね)=to sleep
忘れてしまったら教えて しまっ()=to finish
最高（笑） 笑(わら)=LOL
誰もいない 誰も(だれも)=nobody, everyone
何度も見た 何度も(なんども)=many times over
夜中に起きた 夜中(よなか)=middle of the night
帽子を被る 被る(かぶる)=to put on
被害を被る 被る(こうむる)=to suffer
店が開いている 開い(あい)=to open
本を開いた 開い(ひらい)=to open
大分良くなった 大分(だいぶ)=considerably
大分に行った 大分(おおいた)=Ōita
この方は先生です この方(このかた)=this person / way
辛いけど美味しい 辛い(からい)=spicy
別れが辛い 辛い(つらい)=painful
油を熱します 熱し(ねっし)=to heat
やばい奴だ 奴(やつ)=fellow
森の中を歩く 森(もり)=forest
森さんが来た 森(もり)=
洗濯物を干す 洗濯物(せんたくもの)=laundry
目を覚ました 目を覚まし(めをさまし)=to wake up
今回は神回だ 神回(かみかい)=incredible episode
説明します 説明(せつめい)=explanation
非常に高い 非常に(ひじょうに)=very
何だろう 何(なん)=what
意外と安い 意外と(いがいと)=unexpected
塩を入れる 塩(しお)=salt
さらに分かりやすく数字見るとこんな感じになります 数字(すうじ)=number, digit`;
for (const [text, want] of sentences.trim().split("\n").map((line) => line.split(/ (.*)/))) {
  const words = read(text), got = units(words, words.map((w, i) => (canLookUp(w) ? click(words, i) : [])))
    .map((u) => `${u.s}(${u.r})=${shortMeaning(u)}`);
  if (!got.includes(want)) wrong.push(`${text} shows ${got.join(" ")}, not ${want}`);
}

// 4. Every word that has its own text must be found, and the text must fit under it.
for (const [w, meaning] of Object.entries(USUAL)) {
  const words = read(w), [u] = units(words, words.map((_, i) => click(words, i)));
  if (shortMeaning(u) !== meaning || meaning.length > 20) wrong.push(`${w} shows "${shortMeaning(u)}", not "${meaning}"`);
}
console.log(`common words: ${wrong.length} wrong`, ...wrong.map((w) => `\n  ${w}`));

if (!(first / tried >= 0.85 && exact / tried >= 0.75) || wrong.length) {
  console.error("FAILED");
  process.exit(1);
}
