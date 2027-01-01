// Runs in the page's MAIN world at document_start. This is the ONLY file that
// touches YouTube internals, so when YouTube changes something, the fix is here.
//
// It does two things: copy the caption files the player fetches, and switch the
// player's Japanese captions on.
import { japaneseTrack, trackAt, videoAt } from "./engine";

const TIMEDTEXT = "/api/timedtext";
const arrived = new Set<string>(); // ids of the videos whose Japanese captions came in

// We never download captions ourselves: the player has already attached
// YouTube's PO token to the files it fetches, so we copy those.
function captured(url: string, body: string): void {
  if (!body.startsWith("{")) return; // empty (asked before the PO token was ready) or an error page
  // Origin-pinned so only this page (our content script) receives the message.
  window.postMessage({ source: "cookedtranslate", url, body }, location.origin);

  const u = new URL(url, location.href);
  if (u.searchParams.has("tlang") || !u.searchParams.get("lang")?.startsWith("ja")) return;
  arrived.add(u.searchParams.get("v") ?? "");
  // Also fetch YouTube's own English translation of the same track (the free
  // tier's full-line English). Same URL, so the PO token comes along.
  u.searchParams.set("tlang", "en");
  void english(u);
}

const asking = new Set<string>(); // the English files being asked for now

/** Goes through the fetch wrapper below, which captures the answer. If YouTube refuses, it asks again after 4, 8 and 16 s. */
async function english(u: URL): Promise<void> {
  const url = u.toString();
  if (asking.has(url)) return;
  asking.add(url);
  for (const wait of [0, 4, 8, 16]) {
    if (wait) await new Promise((done) => setTimeout(done, wait * 1000));
    if (wait && watching !== u.searchParams.get("v")) continue; // not for a video the viewer has left, or isn't at yet
    const body = await fetch(url).then((res) => res.text()).catch(() => "");
    if (body.startsWith("{")) break;
  }
  asking.delete(url);
}

const origFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const res = await origFetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes(TIMEDTEXT)) {
    res.clone().text().then((body) => captured(url, body), () => {});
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
      return ""; // blob/document: never seen for captions
  }
}

const origOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: any[]) {
  const url = String(args[1]);
  if (url.includes(TIMEDTEXT)) {
    this.addEventListener("load", () => captured(url, xhrText(this)));
  }
  return (origOpen as (...a: any[]) => void).apply(this, args);
};

// The player's own methods. None of this is documented, so everything is optional.
interface Player extends HTMLElement {
  getPlayerResponse?(): any;
  getOption?(module: "captions", option: string, args?: object): any;
  setOption?(module: "captions", option: string, value: object): void;
  toggleSubtitlesOn?(): void;
}

const isAuto = (track: { kind?: string }): boolean => track.kind === "asr";

let watching = ""; // id of the video these tries are for
let tries = 0; // Infinity once its captions started or we gave up: from then on the viewer decides
let pickedAt = 0; // the try at which we last picked the track
let waited = 0; // how often the player still had the video before

setInterval(() => {
  const player = document.getElementById("movie_player") as Player | null;
  const response = player?.getPlayerResponse?.();
  const v = videoAt(location, response?.videoDetails?.videoId);
  if (!player || !v) return;
  if (v !== watching) {
    watching = v;
    tries = pickedAt = waited = 0;
  }
  player.setAttribute("data-ct-video", v); // the overlay waits for this
  const late = (response?.videoDetails?.videoId ?? v) !== v; // the address changes before the player does

  // Tell the overlay (content.ts) to hide, but only on clear evidence: if YouTube
  // renames any of this, the overlay stays visible instead of never showing up.
  const ad = player.classList.contains("ad-showing");
  const button = player.querySelector<HTMLElement>(".ytp-subtitles-button");
  const cc = button?.getAttribute("aria-pressed");
  const track = player.getOption?.("captions", "track") ?? {}; // {} while captions are off
  const other = !!track.languageCode && (!track.languageCode.startsWith("ja") || !!track.translationLanguage?.languageCode);
  const off = (late && ++waited < 10) || ad || cc === "false" || other;
  player.toggleAttribute("data-ct-off", off);
  const tracks: any[] = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const file = tracks.find((t) => t.vssId === track.vss_id)?.baseUrl; // it knows the name; without it, tell automatic from creator-made
  player.setAttribute("data-ct-track", trackAt(file ?? `?v=${v}&lang=${track.languageCode}&kind=${isAuto(track) ? "asr" : ""}`));

  // Switch Japanese captions on, once per video. Not before it plays: in a background tab, or without autoplay, that can take a while.
  if (ad || tries === Infinity || player.querySelector("video")?.paused !== false) return;
  if (arrived.has(v) && !off) {
    tries = Infinity;
    return;
  }
  if (late) return;
  const want = japaneseTrack(response);
  const list: any[] = player.getOption?.("captions", "tracklist", { includeAsr: true }) ?? []; // empty until the player is ready
  if (++tries > 20) {
    tries = Infinity;
    const c = response?.captions?.playerCaptionsTracklistRenderer;
    const state = {
      want: want?.vssId,
      cc,
      on: track.vss_id,
      list: list.map((t) => t.vss_id),
      captions: c?.captionTracks?.map((t: any) => t.vssId),
      audio: c?.audioTracks?.map((t: any) => t.audioTrackId),
    };
    console.info("[CookedTranslate] Japanese subtitles not started:", JSON.stringify(state));
    return;
  }
  if (!want) return;
  const chosen = !off && track.languageCode === want.languageCode && isAuto(track) === isAuto(want);
  if (chosen && tries < pickedAt + 4) return; // its file is on the way
  if (cc !== "true") {
    if (tries < 4) player.toggleSubtitlesOn?.();
    else button?.click(); // that didn't work: press CC like a viewer would
  }
  const pick = list.find((t) => t.languageCode === want.languageCode && isAuto(t) === isAuto(want));
  if (!pick) return;
  if (chosen) player.setOption?.("captions", "track", {}); // 2 s without a file: let go first, or picking it again may do nothing
  player.setOption?.("captions", "track", pick);
  pickedAt = tries;
}, 500);
