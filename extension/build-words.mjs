// Turns JMdict (npm package @johnmorrisdotca/jisho) into 256 gzipped files in dist/dict/words, so looking up a word
// reads one or two of them instead of the whole dictionary. Part of `npm run build`.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { toHiragana, wordShard } from "./src/engine.ts"; // Node 22.18+ runs TypeScript directly

const from = new URL("node_modules/@johnmorrisdotca/jisho/dist/data/words/", import.meta.url);
const to = new URL("dist/dict/words/", import.meta.url);
const load = async (name) => {
  const files = readdirSync(from).filter((f) => name.test(f));
  return (await Promise.all(files.map((f) => import(new URL(f, from))))).flatMap((m) => m.PIECE.rows.map((r) => r.split("\t")));
};

// The tokenizer takes hiragana that it doesn't know as one word up to the next kanji, however long, and that's cheaper for it than
// the right words: 錆びてますねまこれは… was 錆 and one word of 26 letters. So it takes one letter now: 錆び, て, ます, ね. In this file,
// the second byte of each kind of letter says if it takes all of them, then come 4 bytes for a length and the name.
const kinds = new URL("dist/dict/unk_invoke.dat.gz", import.meta.url), bytes = gunzipSync(readFileSync(kinds));
const takesAll = bytes.indexOf("HIRAGANA\0") - 5;
if (bytes[takesAll] !== 1) throw new Error("unk_invoke.dat.gz looks different: see how unknown hiragana is read now");
bytes[takesAll] = 0;
writeFileSync(kinds, gzipSync(bytes));

const entry = (flags) => flags.split("#")[1];
const [perReading, hidden, entries] = await Promise.all([/^r\d+\.data\.js$/, /^xr\d+\.data\.js$/, /^x?e\d+\.data\.js$/].map(load));
// The x files are what the package hides as sensitive: single senses, without which 親方 is a "foster parent" and 架空 "aerial", so
// their full rows replace the others; and whole words. The common ones (婦人, 奴ら) belong in subtitles, and those with two kanji
// (慰安婦, 野沢菜): without them the tokenizer's pieces get a meaning. The rest is slang, or easily another word's 出し or 掛け.
const row = ([reading, , flags]) => `${entry(flags)}|${reading}`;
const full = new Map(hidden.map((cells) => [row(cells), cells]));
const known = new Set(perReading.map(([, , flags]) => entry(flags)));
const all = [...perReading.map((cells) => full.get(row(cells)) ?? cells), ...hidden.filter(([, forms, flags]) => !known.has(entry(flags)) && (/^[a-z]*C/.test(flags) || /\p{Script=Han}[^|]*\p{Script=Han}/u.test(forms)) && !/(^|\|)(外出し|中出し|目掛け|牛太郎|勝山)(\||$)/.test(forms))];
// The r files (one row per reading) sort an entry's readings by kana and leave out spellings that are irregular or "for searching
// only". The e files (whole entries) have the main reading first (二人 = ふたり, ににん) and those spellings too (失くす, 完ぺき).
const whole = new Map(entries.map(([id, forms, readings]) => [id, { forms, readings: readings.split("|").map((x) => x.split("~")[0]) }]));
const taken = new Set(all.flatMap(([reading, forms]) => forms.split("|").map((form) => `${form}|${reading}`)));
// 目をつむる isn't read めをつぶる, and お腹すく has no が to read.
const fits = (form, reading, forms) =>
  new RegExp(`^${toHiragana(form).replace(/[^ぁ-ゔー]+/g, ".+")}$`).test(toHiragana(reading)) &&
  [..."がをにの"].every((kana) => form.includes(kana) || !forms.split("|").every((normal) => normal.includes(kana)));
const rows = all.map(([reading, forms, flags, ...senses]) => {
  const { forms: spelled, readings } = whole.get(entry(flags).padStart(5, "0"));
  // Not for words normally in kana (行けない is "can't go", not いけない), and not if it's another word's own (鏡 for 鑑, 合える for 和える).
  const more = [...spelled.matchAll(/([^|~]+)~(?:ateji,)?[si]K/g)].map((m) => m[1])
    .filter((form) => forms && !taken.has(`${form}|${reading}`) && !/^(合える|基地外)$/.test(form) && fits(form, reading, forms));
  return { cells: [reading, [forms, ...more].join("|"), flags, ...senses], rank: readings.indexOf(reading) };
}).sort((a, b) => a.rank - b.rank);
if (rows.length < 200_000 || rows[0].rank < 0) throw new Error("the dictionary package changed its format: check build-words.mjs");

// The JLPT level of the words in Waller's lists goes behind the entry's number: …#1abc#5 is N5.
const lists = JSON.parse(readFileSync(new URL("data/jlpt-words.json", import.meta.url), "utf8"));
const listed = new Map(); // `word|reading`, or the reading alone if the word is normally written in kana -> level
for (const n of [1, 2, 3, 4, 5]) for (const word of lists[`N${n}`].split(" ")) listed.set(word, n); // on two lists: the easier one
const levels = new Map();
for (const { cells: [reading, forms, flags] } of rows) {
  const spellings = forms.split("|").map((form) => `${form}|${reading}`);
  if (!forms || /^[a-z]*C?U/.test(flags)) spellings.push(reading);
  for (const word of spellings) if (listed.has(word)) levels.set(entry(flags), Math.max(listed.get(word), levels.get(entry(flags)) ?? 0));
}
if (levels.size < 7500) throw new Error("few JLPT words found in the dictionary: check data/jlpt-words.json");
// お店 is on no list: it's as hard as 店.
for (const { cells: [reading, forms, flags] } of rows) for (const form of forms.split("|")) {
  const level = /^[おご]\p{Script=Han}/u.test(form) && listed.get(`${form.slice(1)}|${reading.slice(1)}`);
  if (level && !levels.has(entry(flags))) levels.set(entry(flags), level);
}

// Loanwords that JMdict doesn't have (パノラミック), each an entry of its own with the English word it comes from. Not if JMdict
// has the same word in hiragana: then it's another word.
const inKana = new Set(rows.flatMap(({ cells: [reading, forms] }) => [reading, ...forms.split("|")].map(toHiragana)));
const loans = readFileSync(new URL("data/loanwords.txt", import.meta.url), "utf8").split("\n").filter((x) => x && !x.startsWith("#")).map((x) => x.split(/ (.*)/))
  .filter(([word]) => !inKana.has(toHiragana(word)));
for (const [word, english] of loans) rows.push({ cells: [word, "", `#u:${word}`, `¦${english.replaceAll("/", "¦")}`] });

const files = Array.from({ length: 256 }, () => new Set());
for (const { cells: [reading, forms, flags, ...senses] } of rows) {
  const level = levels.get(entry(flags)), row = [reading, forms, level ? `${flags}#${level}` : flags, ...senses].join("\t");
  for (const key of [reading, ...forms.split("|")]) if (key) files[wordShard(key)].add(row);
}
mkdirSync(to, { recursive: true });
files.forEach((lines, n) => writeFileSync(new URL(`${n}.gz`, to), gzipSync([...lines].join("\n"))));
// All words in katakana, to cut パノラミックビュー into two of them. And those in hiragana, to put together ぐだぐだ, but not words
// that are normally written in kanji.
const kana = new Set(rows.flatMap(({ cells: [reading, forms, flags] }) =>
  [reading, ...forms.split("|")].filter((word) => /^[ァ-ヶー]{3,}$/.test(word) || (/^[ぁ-んー]{3,}$/.test(word) && (!forms || /^[a-z]*C?U/.test(flags))))));
writeFileSync(new URL("../kana.gz", to), gzipSync([...kana].join("\n")));
console.log(`dictionary: ${rows.length} rows in ${files.length} files, ${loans.length} of them loanwords, ${kana.size} words in kana`);
