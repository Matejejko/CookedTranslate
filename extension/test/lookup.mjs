// Checks what a click on a word shows and where lines end, on the built dictionary. Run it after `npm run build` whenever
// the rules or the dictionary package change. `node test/lookup.mjs 20` also lists 20 misses.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { TokenizerBuilder } from "@patdx/kuromoji";
import { canLookUp, findEntries, GRAMMAR, reader, sentences, shardsFor, shortMeaning, toHiragana, tokensOf, toWords, units, USUAL } from "../src/engine.ts";

const dict = new URL("../dist/dict/", import.meta.url);
const gunzip = (file) => gunzipSync(readFileSync(new URL(file, dict)));
const loader = { loadArrayBuffer: async (name) => new Uint8Array(gunzip(name)).buffer };
const tokenizer = await new TokenizerBuilder({ loader }).build();
const files = Array.from({ length: 256 }, (_, n) => gunzip(`words/${n}.gz`).toString().split("\n"));
const kana = new Set(gunzip("kana.gz").toString().split("\n"));
const tokenize = reader((text) => tokenizer.tokenize(text), kana);
const click = (words, i) => findEntries(shardsFor(words[i]).flatMap((n) => files[n]), words, i);
const read = (text) => toWords(tokensOf(text, tokenize));
const drawn = (text, words = read(text)) =>
  units(words, words.map((w, i) => (canLookUp(w) ? click(words, i) : []))).map((u) => [u.s, `(${u.r})`, `=${shortMeaning(u)}`]);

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
    "やる to do, つく to stick, かける to pour, つける to put on, しまう to finish, あげる to raise, せる to make, てる to be",
  名詞: "こと thing, もの thing, ところ place, とき time, ほう side, ため for, よう like, わけ reason, うち one's, " +
    "はず should, まま as it is, つもり intention, たち plural, せい because of, さん Mr, くん Mr, これ this, それ that, " +
    "ここ here, そこ there, どこ where, なん what, だれ who, わたし I;, ぼく I;, みな everyone, いつ when, いま now",
  副詞: "どう how, そう like that, こう like this, よく often, もう already, まだ still, また again, その that, どの which, " +
    "はい yes, うん yes, おや oh!",
};
const wrong = Object.entries(common).flatMap(([p, list]) => list.split(", ").flatMap((item) => {
  const [, l, meaning] = item.match(/^(\S+) (.*)$/);
  const got = click([{ s: l, r: "", l, p, num: false }], 0)[0]?.senses[0].join("; ") ?? "nothing";
  return got.includes(meaning) ? [] : [`${l} shows "${got}", not "${meaning}"`];
}));

// 3. What stands above and below the words of whole sentences.
const seen = new Set();
for (const line of readFileSync(new URL("sentences.txt", import.meta.url), "utf8").split("\n").filter((x) => x && !x.startsWith("#"))) {
  const [text, want] = line.split(/ (.*)/), got = drawn(text.replace("_", " "));
  if (!got.some(([s, r, m]) => [s + r + m, s + r, s + m].includes(want))) wrong.push(`${text} shows ${got.map((u) => u.join("")).join(" ")}, not ${want}`);
  for (const [w, , m] of got) seen.add(m).add(w + m);
}

// 4. Every word that has its own text must be found, alone or in one of those sentences, and the text must fit under it.
for (const [w, meaning] of Object.entries(USUAL)) {
  const [form, reading] = w.split("|"), words = read(form);
  if (reading) words[0].r = reading;
  const [[, , shown]] = drawn(form, words);
  if ((shown !== `=${meaning}` && !seen.has(`=${meaning}`)) || meaning.length > 20) wrong.push(`${w} shows "${shown.slice(1)}", not "${meaning}"`);
}

// Grammar means something only in a sentence, so each has one.
for (const [w, meaning] of Object.entries(GRAMMAR)) if (meaning && (!seen.has(`${w}=${meaning}`) || meaning.length > 20)) wrong.push(`${w} is never "${meaning}"`);

// 5. The JLPT word lists say how their words are read. Ours differed for 162 of 7,014 in 2026-12, all read through by hand:
// a second correct reading (市場 is しじょう or いちば) or a rare spelling. More than that means something broke.
const lists = JSON.parse(readFileSync(new URL("../data/jlpt-words.json", import.meta.url), "utf8"));
const listed = new Map(); // word -> its readings on the lists
for (const [word, reading] of ["N5", "N4", "N3", "N2", "N1"].flatMap((n) => lists[n].split(" ")).map((x) => x.split("|")))
  if (/\p{Script=Han}/u.test(word) && reading) listed.set(word, [...(listed.get(word) ?? []), toHiragana(reading)]);
const other = [...listed].flatMap(([word, readings]) => {
  const got = drawn(word).map(([s, r]) => r.slice(1, -1) || toHiragana(s)).join("");
  return readings.includes(got) ? [] : [`${word} ${got}, listed ${readings.join(" ")}`];
});
console.log(`readings: ${other.length} of ${listed.size} listed words differ`);
if (other.length > 162) wrong.push(`more than 162 listed words are read differently: ${other.join("; ")}`);

// 6. Where lines end: the rows of cuts.txt, as a creator's caption and as an automatic one.
for (const row of readFileSync(new URL("cuts.txt", import.meta.url), "utf8").split("\n").filter((x) => x && !x.startsWith("#"))) {
  const want = row.replace("~", "").replace("_|", "|").replace("_", " "), text = row.replace(/[~|]/g, "").replace("_", " ");
  for (const auto of row.startsWith("~") ? [true] : [true, false]) {
    const got = sentences([{ start: 0, end: 0.3 * text.length, text }], auto, (t) => tokenizer.tokenize(t), kana).map((l) => l.text).join("|");
    if (got !== want) wrong.push(`cut as ${got}, not ${want} (${auto ? "automatic" : "creator's"} caption)`);
  }
}
console.log(`common words and lines: ${wrong.length} wrong`, ...wrong.map((w) => `\n  ${w}`));

if (!(first / tried >= 0.85 && exact / tried >= 0.75) || wrong.length) {
  console.error("FAILED");
  process.exit(1);
}
