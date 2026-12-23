// Turns JMdict (npm package @johnmorrisdotca/jisho) into 256 gzipped files in dist/dict/words, so looking up a word
// reads one or two of them instead of the whole dictionary. Part of `npm run build`.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { wordShard } from "./src/engine.ts"; // Node 22.18+ runs TypeScript directly

const from = new URL("node_modules/@johnmorrisdotca/jisho/dist/data/words/", import.meta.url);
const to = new URL("dist/dict/words/", import.meta.url);
const load = async (name) => {
  const files = readdirSync(from).filter((f) => name.test(f));
  return (await Promise.all(files.map((f) => import(new URL(f, from))))).flatMap((m) => m.PIECE.rows.map((r) => r.split("\t")));
};

// The r files sort an entry's readings by kana; the e files (whole entries) have the main one first: 二人 = ふたり, ににん.
const readings = new Map((await load(/^e\d+\.data\.js$/)).map(([id, , r]) => [id, r.split("|").map((x) => x.split("~")[0])]));
const rank = ([reading, , flags]) => readings.get(flags.split("#")[1].padStart(5, "0")).indexOf(reading);
const rows = (await load(/^r\d+\.data\.js$/)).map((cells) => ({ cells, rank: rank(cells) })).sort((a, b) => a.rank - b.rank);
if (rows.length < 200_000 || rows[0].rank < 0) throw new Error("the dictionary package changed its format: check build-words.mjs");

// The JLPT level of the words in Waller's lists goes behind the entry's number: …#1abc#5 is N5.
const lists = JSON.parse(readFileSync(new URL("data/jlpt-words.json", import.meta.url), "utf8"));
const listed = new Map(); // `word|reading`, or the reading alone if the word is normally written in kana -> level
for (const n of [1, 2, 3, 4, 5]) for (const word of lists[`N${n}`].split(" ")) listed.set(word, n); // on two lists: the easier one
const levels = new Map(), entry = (flags) => flags.split("#")[1];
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

const files = Array.from({ length: 256 }, () => new Set());
for (const { cells: [reading, forms, flags, ...senses] } of rows) {
  const level = levels.get(entry(flags)), row = [reading, forms, level ? `${flags}#${level}` : flags, ...senses].join("\t");
  for (const key of [reading, ...forms.split("|")]) if (key) files[wordShard(key)].add(row);
}
mkdirSync(to, { recursive: true });
files.forEach((lines, n) => writeFileSync(new URL(`${n}.gz`, to), gzipSync([...lines].join("\n"))));
console.log(`dictionary: ${rows.length} rows in ${files.length} files`);
