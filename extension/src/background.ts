// Service worker: one Japanese tokenizer (kuromoji + IPADIC) for all tabs, so
// each YouTube tab doesn't load its own 18 MB dictionary.
import { TokenizerBuilder, type LoaderConfig } from "@patdx/kuromoji";
import { toWord } from "./engine";

type Tokenizer = Awaited<ReturnType<TokenizerBuilder["build"]>>;

// The dictionary ships gzipped in dist/dict (copied there by `npm run build`).
const loader: LoaderConfig = {
  async loadArrayBuffer(name) {
    const res = await fetch(chrome.runtime.getURL(`dist/dict/${name}`));
    if (!res.ok || !res.body) throw new Error(`dictionary file ${name}: HTTP ${res.status}`);
    return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  },
};

// shortcut: Chrome stops an idle service worker after ~30 s, so the next video rebuilds
// the tokenizer (under a second here). Move it to an offscreen document if users notice.
let tokenizer: Promise<Tokenizer> | undefined;

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type !== "tokenize" || !Array.isArray(msg.lines)) return;
  const lines = msg.lines.map(String);
  (tokenizer ??= new TokenizerBuilder({ loader }).build())
    .then((t) => reply({ ok: true, words: lines.map((l: string) => t.tokenize(l).map(toWord)) }))
    .catch((e) => {
      tokenizer = undefined; // let the next video retry
      reply({ ok: false, error: String(e) });
    });
  return true; // the reply comes asynchronously
});
