// Turns JMdict (npm package @johnmorrisdotca/jisho) into 256 gzipped files in dist/dict/words, so looking up a word
// reads one or two of them instead of the whole dictionary. Part of `npm run build`.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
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

const files = Array.from({ length: 256 }, () => new Set());
for (const { cells } of rows)
  for (const key of [cells[0], ...cells[1].split("|")]) if (key) files[wordShard(key)].add(cells.join("\t"));
mkdirSync(to, { recursive: true });
files.forEach((lines, n) => writeFileSync(new URL(`${n}.gz`, to), gzipSync([...lines].join("\n"))));
console.log(`dictionary: ${rows.length} rows in ${files.length} files`);
