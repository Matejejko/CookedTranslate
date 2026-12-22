// Service worker: one Japanese tokenizer (kuromoji + IPADIC) and one dictionary (JMdict) for all tabs,
// so each YouTube tab doesn't load its own 18 MB.
import { TokenizerBuilder, type LoaderConfig } from "@patdx/kuromoji";
import { findEntries, shardsFor, toWord, type Entry, type Word } from "./engine";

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
let tokenizer: Promise<Tokenizer> | undefined;

async function tokenize(lines: string[]): Promise<Word[][]> {
  try {
    const t = await (tokenizer ??= new TokenizerBuilder({ loader }).build());
    return lines.map((l) => t.tokenize(l).map(toWord));
  } catch (e) {
    tokenizer = undefined; // let the next video retry
    throw e;
  }
}

async function lookUp(words: Word[], i: number): Promise<Entry[]> {
  const texts = await Promise.all(shardsFor(words[i]!).map(async (n) => (await gunzip(`words/${n}.gz`)).text()));
  return findEntries(texts.flatMap((t) => t.split("\n")), words, i);
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const work =
    msg?.type === "tokenize" && Array.isArray(msg.lines)
      ? tokenize(msg.lines.map(String))
      : msg?.type === "lookup" && Array.isArray(msg.words)
        ? lookUp(msg.words, msg.i)
        : undefined;
  if (!work) return;
  work.then(
    (result) => reply({ ok: true, result }),
    (e) => reply({ ok: false, error: String(e) }),
  );
  return true; // the reply comes asynchronously
});
