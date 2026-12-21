// Runs in the page's MAIN world at document_start. This is the ONLY file that
// touches YouTube internals, so when YouTube changes something, the fix is here.
//
// We never download captions ourselves: we copy the caption files the player
// fetches, because the player has already attached YouTube's PO token to them.

const TIMEDTEXT = "/api/timedtext";
const seen = new Set<string>();

function captured(url: string, via: string, body: string): void {
  if (seen.has(url)) return;
  seen.add(url);
  // Origin-pinned so only this page (our content script) receives the message.
  window.postMessage({ source: "cookedtranslate", via, url, body }, location.origin);

  // Also fetch YouTube's own English translation of the same track (the free
  // tier's full-line English). Same URL, so the PO token comes along. This
  // goes through the fetch wrapper below, which captures the response.
  const u = new URL(url, location.href);
  if (!u.searchParams.has("tlang")) {
    u.searchParams.set("tlang", "en");
    fetch(u.toString()).catch(() => {});
  }
}

const origFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const res = await origFetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes(TIMEDTEXT)) {
    res.clone().text().then((body) => captured(url, "fetch", body), () => {});
  }
  return res;
};

function xhrText(xhr: XMLHttpRequest): string {
  switch (xhr.responseType) {
    case "":
    case "text":
      return xhr.responseText;
    case "json":
      return JSON.stringify(xhr.response);
    case "arraybuffer":
      return new TextDecoder().decode(xhr.response);
    default:
      return ""; // blob/document: never seen for captions; would show as EMPTY in the spike
  }
}

const origOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: any[]) {
  const url = String(args[1]);
  if (url.includes(TIMEDTEXT)) {
    this.addEventListener("load", () => captured(url, "xhr", xhrText(this)));
  }
  return (origOpen as (...a: any[]) => void).apply(this, args);
};
