// Service worker: one Japanese tokenizer (kuromoji + IPADIC) and one dictionary (JMdict) for all tabs,
// so each YouTube tab doesn't load its own 18 MB.
import { TokenizerBuilder, type LoaderConfig } from "@patdx/kuromoji";
import { canLookUp, findEntries, sentences, shardsFor, type Entry, type Line, type Word } from "./engine";

type Tokenizer = Awaited<ReturnType<TokenizerBuilder["build"]>>;

/** Both dictionaries ship gzipped in dist/dict (put there by `npm run build`). */
async function gunzip(file: string): Promise<Response> {
  const res = await fetch(chrome.runtime.getURL(`dist/dict/${file}`));
  if (!res.ok || !res.body) throw new Error(`dictionary file ${file}: HTTP ${res.status}`);
  return new Response(res.body.pipeThrough(new DecompressionStream("gzip")));
}

const loader: LoaderConfig = { loadArrayBuffer: async (name) => (await gunzip(name)).arrayBuffer() };

// shortcut: Chrome stops an idle service worker after ~30 s, so the next video rebuilds
// the tokenizer (under a second here). Move it to an offscreen document if users notice.
let tokenizer: Promise<[Tokenizer, katakana: Set<string>]> | undefined;

const start = () => Promise.all([new TokenizerBuilder({ loader }).build(), gunzip("katakana.gz").then(async (res) => new Set((await res.text()).split("\n")))]);

/** Caption lines -> one line per sentence, with its words. */
async function cut(lines: Line[], auto: boolean): Promise<Line[]> {
  try {
    const [t, katakana] = await (tokenizer ??= start());
    return sentences(lines, auto, (text) => t.tokenize(text), katakana);
  } catch (e) {
    tokenizer = undefined; // let the next video retry
    throw e;
  }
}

/** What each word of a line can mean: nothing for grammar and symbols. */
async function lookUp(words: Word[]): Promise<Entry[][]> {
  const shards = words.map((w) => (canLookUp(w) ? shardsFor(w) : []));
  const files = new Map<number, string[]>();
  const read = async (n: number) => files.set(n, (await (await gunzip(`words/${n}.gz`)).text()).split("\n"));
  await Promise.all([...new Set(shards.flat())].map(read));
  return shards.map((list, i) => (list.length ? findEntries(list.flatMap((n) => files.get(n)!), words, i) : []));
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("about.html") });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const work =
    msg?.type === "cut" && Array.isArray(msg.lines)
      ? cut(msg.lines, !!msg.auto)
      : msg?.type === "lookup" && Array.isArray(msg.words)
        ? lookUp(msg.words)
        : undefined;
  if (!work) return;
  work.then(
    (result) => reply({ ok: true, result }),
    (e) => reply({ ok: false, error: String(e) }),
  );
  return true; // the reply comes asynchronously
});
