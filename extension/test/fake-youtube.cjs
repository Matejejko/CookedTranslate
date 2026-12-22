// Stands in for YouTube, which a cloud session can't reach: its page with the player, and a browser with the extension in it.
// Used by e2e.cjs and ../store-images.cjs. Needs Playwright with its Chromium, which cloud sessions have.
const { chromium } = require("playwright");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

/** Captions the way YouTube sends them. */
exports.json3 = (lines) => JSON.stringify({ events: lines.map(([from, to, t]) => ({ tStartMs: from * 1000, dDurationMs: (to - from) * 1000, segs: [{ utf8: t }] })) });

/** Runs work(context) in a fresh browser that has the extension from this folder. */
exports.withExtension = async (extension, work, options = {}) => {
  const profile = mkdtempSync(path.join(tmpdir(), "cookedtranslate-"));
  const context = await chromium.launchPersistentContext(profile, {
    ...options,
    channel: "chromium", // the full browser: the headless shell can't load extensions
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--autoplay-policy=no-user-gesture-required",
      "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"], // nothing leaves this machine
  });
  context.setDefaultTimeout(8000);
  try {
    // Installing opens the about page. Wait for it, or it comes to the front later, and pages behind it hardly get redrawn.
    for (let i = 0; i < 50 && !context.pages().some((p) => p.url().endsWith("/about.html")); i++) await new Promise((done) => setTimeout(done, 100));
    await work(context);
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
};

// Runs in the page. Behaves like YouTube's player where it's awkward: an ad first, a track list that comes late,
// captions off, English when they're switched on, and nothing happens when the current track is picked again.
// On the second video toggleSubtitlesOn is broken, and a track can only be picked while captions are on.
function fakePlayer() {
  const auto = { languageCode: "ja", kind: "asr", vssId: "a.ja" }, made = { languageCode: "ja", vssId: ".ja" };
  const videos = {
    first: { title: "朝の散歩", tracks: [{ languageCode: "en", vssId: ".en" }, auto] },
    second: { title: "夜の散歩", tracks: [{ languageCode: "en", vssId: ".en" }, auto, made] },
    foreign: { title: "Morning walk", tracks: [{ languageCode: "en", kind: "asr", vssId: "a.en" }, made] },
  };
  const player = document.getElementById("movie_player"), button = player.querySelector(".ytp-subtitles-button");
  const cached = new Set();
  let id = "", ready = false, track = {}, last = {};
  window.picks = []; // the tracks the extension picked
  window.reached = []; // clicks and keys that got through the overlay to the player
  for (const type of ["click", "dblclick", "mousedown", "keydown"]) player.addEventListener(type, (e) => e.target !== button && reached.push(type));
  const show = (t) => {
    track = t;
    button.setAttribute("aria-pressed", String(!!t.vss_id));
    if (!t.vss_id) return;
    last = t;
    if (cached.has(id + t.vss_id)) return; // the player keeps the files it has
    cached.add(id + t.vss_id);
    const x = new XMLHttpRequest();
    x.onload = () => x.responseText || cached.delete(id + t.vss_id);
    x.open("GET", `/api/timedtext?v=${id}&lang=${t.languageCode}&kind=${t.kind ?? ""}&fmt=json3&pot=token`);
    x.send();
  };
  const list = () => (ready ? videos[id].tracks.map(({ vssId, ...t }) => ({ ...t, vss_id: vssId })) : []);
  player.getPlayerResponse = () => ({ videoDetails: { videoId: id, title: videos[id]?.title }, captions: { playerCaptionsTracklistRenderer: { captionTracks: videos[id]?.tracks } } });
  player.getOption = (_, option) => (option === "tracklist" ? list() : track);
  player.setOption = (_, option, t) => {
    picks.push(t.vss_id ?? "none");
    if (t.vss_id !== track.vss_id && (id !== "second" || track.vss_id)) show(t);
  };
  player.toggleSubtitlesOn = () => ready && !track.vss_id && id !== "second" && show(list()[0]);
  button.onclick = () => show(track.vss_id ? {} : list().find((t) => t.vss_id === last.vss_id) ?? list()[0]);
  window.pick = (vssId) => show(list().find((t) => t.vss_id === vssId)); // the viewer uses YouTube's own menu
  window.open_ = (v, plays = true) => {
    history.pushState({}, "", `/watch?v=${v}`); // the address changes before the player does
    ready = false;
    picks.length = 0;
    show({});
    setTimeout(() => (id = v), 300);
    setTimeout(() => (ready = true), 1000);
    if (plays) player.querySelector("video").play();
  };
  const n = 8000 * 60, le = (v, bytes) => Array.from({ length: bytes }, (_, i) => (v >> (8 * i)) & 255), s = (t) => [...t].map((c) => c.charCodeAt(0));
  const header = [s("RIFF"), le(36 + n, 4), s("WAVEfmt "), le(16, 4), le(1, 2), le(1, 2), le(8000, 4), le(8000, 4), le(1, 2), le(8, 2), s("data"), le(n, 4)].flat();
  player.querySelector("video").src = URL.createObjectURL(new Blob([new Uint8Array(header), new Uint8Array(n).fill(128)], { type: "audio/wav" })); // a minute of silence
  window.endAd = () => {
    player.classList.remove("ad-showing");
    open_(new URLSearchParams(location.search).get("v"), false);
  };
}
exports.page = `<!doctype html><meta charset="utf-8"><title>fake YouTube</title><link rel="icon" href="data:,"><style>
body { margin: 0; background: #0f0f0f; }
#movie_player { position: relative; width: 1280px; aspect-ratio: 16 / 9; overflow: hidden; background: linear-gradient(#6b8794, #2c3d35); }
video { position: absolute; width: 100%; height: 100%; }
.ytp-caption-window-container { position: absolute; bottom: 60px; width: 100%; text-align: center; color: #fff; }
.ytp-chrome-bottom { position: absolute; bottom: 0; width: 100%; height: 56px; background: linear-gradient(transparent, #000a); }
</style><div id="movie_player" class="ad-showing" tabindex="-1"><video></video>
<div class="ytp-caption-window-container">YouTube's own captions</div>
<div class="ytp-chrome-bottom"><button class="ytp-subtitles-button" aria-pressed="false">CC</button></div></div><script>(${fakePlayer})()</script>`;
