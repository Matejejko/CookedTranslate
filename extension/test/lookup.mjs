// Checks what a click on a word shows, on the built dictionary. Run it after `npm run build` whenever the ranking or the
// dictionary package changes. `node test/lookup.mjs 20` also lists 20 misses.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { TokenizerBuilder } from "@patdx/kuromoji";
import { canLookUp, findEntries, shardsFor, toWord } from "../src/engine.ts";

const dict = new URL("../dist/dict/", import.meta.url);
const gunzip = (file) => gunzipSync(readFileSync(new URL(file, dict)));
const loader = { loadArrayBuffer: async (name) => new Uint8Array(gunzip(name)).buffer };
const tokenizer = await new TokenizerBuilder({ loader }).build();
const files = Array.from({ length: 256 }, (_, n) => gunzip(`words/${n}.gz`).toString().split("\n"));
const click = (words, i) => findEntries(shardsFor(words[i]).flatMap((n) => files[n]), words, i);

// 1. JMdict's editors linked example sentences to the entry each word means. The right one must come first for 85% of
// them (it was 89% in 2026-12). A line is `entry id \t example…`; an example is `sense¦｜漢字《かんじ》 sentence¦English¦…¦the word as written there`.
const from = new URL("../node_modules/@johnmorrisdotca/jisho/dist/data/examples/", import.meta.url);
const pieces = await Promise.all(readdirSync(from).filter((f) => /^s\d+\.data\.js$/.test(f)).map((f) => import(new URL(f, from))));
const examples = pieces.flatMap((m) => m.PIECE.rows).flatMap((line) => {
  const [id, ...list] = line.split("\t");
  return list.map((x) => ({ id: id.replace(/^0+/, ""), text: x.split("¦")[1].replace(/｜|《[^》]*》/g, ""), word: x.split("¦").at(-1) }));
});

let tried = 0, first = 0, shown = 0;
const misses = [];
for (const { id, text, word } of examples.filter((_, n) => n % 40 === 0)) { // about 800 of them: a few seconds
  const words = tokenizer.tokenize(text).map(toWord);
  const at = text.indexOf(word);
  let end = 0;
  const i = words.findIndex((w) => (end += w.s.length) > at && canLookUp(w)); // the first clickable piece of the word
  if (at < 0 || i < 0 || end - words[i].s.length >= at + word.length) continue;
  const place = click(words, i).findIndex((e) => e.id === id);
  tried++;
  if (place === 0) first++;
  else misses.push(`${word} in ${text}`);
  if (place >= 0) shown++;
}
const percent = (n) => ((100 * n) / tried).toFixed(1) + "%";
console.log(`lookup: ${tried} words clicked, right entry first ${percent(first)}, among those shown ${percent(shown)}`);
for (const miss of misses.slice(0, Number(process.argv[2] ?? 0))) console.log("  missed", miss);

// 2. Those sentences count a rare word as much as a common one, so the most common words are listed here by hand,
// each with a part of its first meaning. In kana, because that's where words are easy to mix up (どう: "how" or "temple").
const common = {
  動詞: "いる to be, ある to be, する to do, なる to become, くる to come, いく to go, みる to see, いう to say, とる to take, " +
    "やる to do, つく to be attached, かける to hang, つける to attach, しまう to finish, あげる to raise, せる causative, てる to be",
  名詞: "こと thing, もの thing, ところ place, とき time, ほう direction, ため good, よう appearing, わけ reason, うち one's, " +
    "はず should, まま remaining, つもり intention, たち pluralizing, せい consequence, さん Mr, くん Mr, これ this, それ that, " +
    "ここ here, そこ there, どこ where, なん what, だれ who, わたし I;, ぼく I;, みな everyone, いつ when, いま now",
  副詞: "どう how, そう in that way, こう in this way, よく nicely, もう already, まだ still, また again, その that, どの which, " +
    "はい yes, うん yes, おや oh!",
};
const wrong = Object.entries(common).flatMap(([p, list]) => list.split(", ").flatMap((item) => {
  const [, l, meaning] = item.match(/^(\S+) (.*)$/);
  const got = click([{ s: l, r: "", l, p, num: false }], 0)[0]?.senses[0] ?? "nothing";
  return got.includes(meaning) ? [] : [`${l} shows "${got}", not "${meaning}"`];
}));
console.log(`common words: ${wrong.length} wrong`, ...wrong.map((w) => `\n  ${w}`));

if (!(first / tried >= 0.85) || wrong.length) {
  console.error("FAILED");
  process.exit(1);
}
