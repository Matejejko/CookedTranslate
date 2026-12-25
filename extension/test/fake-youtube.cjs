// Stands in for YouTube, which a cloud session can't reach: its page with the player, and a browser with the extension in it.
// Used by e2e.cjs and ../store-images.cjs. Needs Playwright with its Chromium, which cloud sessions have.
const { chromium } = require("playwright");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

/** Captions the way YouTube sends them. Automatic ones have a time for every word, given here instead of the text: [[word, seconds]…]. */
exports.json3 = (lines) => JSON.stringify({ events: lines.map(([from, to, t]) => ({
  tStartMs: from * 1000, dDurationMs: (to - from) * 1000,
  segs: typeof t === "string" ? [{ utf8: t }] : t.map(([utf8, at], i) => ({ utf8, ...(i && { tOffsetMs: Math.round((at - from) * 1000) }) })),
})) });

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
// The controls hide when the mouse rests; their class and sizes are from YouTube's own www-player.css (December 2026).
// A click on the picture pauses it or plays on.
// On the second video toggleSubtitlesOn is broken, and a track can only be picked while captions are on.
function fakePlayer() {
  const auto = { languageCode: "ja", kind: "asr", vssId: "a.ja" }, made = { languageCode: "ja", vssId: ".ja" }, named = { languageCode: "ja", name: "かな", vssId: ".ja.kana" };
  const videos = {
    first: { title: "朝の散歩", tracks: [{ languageCode: "en", vssId: ".en" }, made] },
    auto: { title: "昼の散歩", tracks: [{ languageCode: "en", vssId: ".en" }, auto] },
    untimed: { title: "夕方の散歩", tracks: [{ languageCode: "en", vssId: ".en" }, auto] },
    second: { title: "夜の散歩", tracks: [{ languageCode: "en", vssId: ".en" }, auto, made, named] },
    foreign: { title: "Morning walk", tracks: [{ languageCode: "en", kind: "asr", vssId: "a.en" }, made] },
  };
  const player = document.getElementById("movie_player"), button = player.querySelector(".ytp-subtitles-button"), video = player.querySelector("video");
  const cached = new Set();
  let id = "", ready = false, track = {}, last = {};
  window.picks = []; // the tracks the extension picked
  window.reached = []; // clicks and keys that got through the overlay to the player
  for (const type of ["click", "dblclick", "pointerdown", "mousedown", "keydown"]) player.addEventListener(type, (e) => !e.target.closest(".ytp-chrome-bottom, .ytp-cards-button") && reached.push(type));
  let rest;
  const wake = () => {
    player.classList.remove("ytp-autohide");
    clearTimeout(rest);
    rest = setTimeout(() => player.classList.toggle("ytp-autohide", !video.paused), 1000); // the real one waits 3 seconds
  };
  for (const type of ["mousemove", "play", "pause"]) player.addEventListener(type, wake, true);
  player.addEventListener("click", (e) => e.target === video && (video.paused ? video.play() : video.pause()));
  player.querySelector(".ytp-fullscreen-button").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  document.onfullscreenchange = () => player.classList.toggle("ytp-big-mode", !!document.fullscreenElement);
  const show = (t) => {
    track = t;
    button.setAttribute("aria-pressed", String(!!t.vss_id));
    if (!t.vss_id) return;
    last = t;
    if (cached.has(id + t.vss_id)) return; // the player keeps the files it has
    cached.add(id + t.vss_id);
    const x = new XMLHttpRequest();
    x.onload = () => x.responseText || cached.delete(id + t.vss_id);
    x.open("GET", `${address(t)}&fmt=json3&pot=token`);
    x.send();
  };
  const address = (t) => `/api/timedtext?v=${id}&lang=${t.languageCode}${t.kind ? `&kind=${t.kind}` : ""}${t.name ? `&name=${encodeURIComponent(t.name)}` : ""}`;
  const list = () => (ready ? videos[id].tracks.map(({ vssId, ...t }) => ({ ...t, vss_id: vssId })) : []);
  const captionTracks = () => videos[id]?.tracks.map((t) => ({ ...t, baseUrl: address(t) }));
  player.getPlayerResponse = () => ({ videoDetails: { videoId: id, title: videos[id]?.title }, captions: { playerCaptionsTracklistRenderer: { captionTracks: captionTracks() } } });
  player.getOption = (_, option) => (option === "tracklist" ? list() : track);
  player.setOption = (_, option, t) => {
    picks.push(t.vss_id ?? "none");
    if (t.vss_id !== track.vss_id && (id !== "second" || track.vss_id)) show(t);
  };
  player.toggleSubtitlesOn = () => ready && !track.vss_id && id !== "second" && show(list()[0]);
  button.onclick = () => show(track.vss_id ? {} : list().find((t) => t.vss_id === last.vss_id) ?? list()[0]);
  window.pick = (vssId) => show(list().find((t) => t.vss_id === vssId)); // the viewer uses YouTube's own menu
  window.open_ = (v, address = `/watch?v=${v}`, plays = true) => {
    history.pushState({}, "", address); // it changes before the player does
    picks.length = 0;
    setTimeout(() => { // the extension looks twice a second, so also before this
      show({});
      [id, ready, video.currentTime] = [v, false, 0];
    }, 700);
    setTimeout(() => (ready = true), 1000);
    if (plays) video.play();
  };
  const n = 8000 * 60, le = (v, bytes) => Array.from({ length: bytes }, (_, i) => (v >> (8 * i)) & 255), s = (t) => [...t].map((c) => c.charCodeAt(0));
  const header = [s("RIFF"), le(36 + n, 4), s("WAVEfmt "), le(16, 4), le(1, 2), le(1, 2), le(8000, 4), le(8000, 4), le(1, 2), le(8, 2), s("data"), le(n, 4)].flat();
  video.src = URL.createObjectURL(new Blob([new Uint8Array(header), new Uint8Array(n).fill(128)], { type: "audio/wav" })); // a minute of silence
  window.minimize = () => { // the miniplayer: the video goes on in a corner while the viewer looks for another one
    history.pushState({}, "", "/");
    player.classList.add("ytp-player-minimized");
  };
  window.endAd = () => {
    player.classList.remove("ad-showing");
    open_(new URLSearchParams(location.search).get("v"), undefined, false);
  };
}
exports.page = `<!doctype html><meta charset="utf-8"><title>fake YouTube</title><link rel="icon" href="data:,"><style>
body { margin: 0; background: #0f0f0f; }
#movie_player { position: relative; width: 1280px; aspect-ratio: 16 / 9; overflow: hidden; background: linear-gradient(#6b8794, #2c3d35); }
video { position: absolute; width: 100%; height: 100%; }
.ytp-caption-window-container { position: absolute; bottom: 60px; width: 100%; text-align: center; color: #fff; }
.ytp-chrome-bottom { position: absolute; bottom: 0; z-index: 59; box-sizing: border-box; width: 100%; height: 76px; border-top: 8px solid #f008; background: #0006; } /* the red progress bar sits on top of the buttons */
.ytp-cards-button { position: absolute; top: 0; right: 12px; z-index: 62; width: 36px; height: 42px; padding: 0; }
.ytp-big-mode .ytp-cards-button { right: 24px; width: 54px; height: 63px; }
.ytp-player-minimized { width: 400px !important; }
.ytp-fullscreen-metadata, .ytp-fullscreen-quick-actions { display: none; position: absolute; z-index: 59; color: #fff; font: 18px sans-serif; }
.ytp-fullscreen-metadata { top: 24px; left: 24px; }
.ytp-fullscreen-quick-actions { right: 24px; bottom: 128px; padding: 11px 90px; border-radius: 20px; background: #0006; }
.ytp-big-mode .ytp-chrome-bottom { height: 104px; }
.ytp-big-mode .ytp-fullscreen-metadata, .ytp-big-mode .ytp-fullscreen-quick-actions { display: block; }
.ytp-autohide { cursor: none; }
.ytp-autohide :is(.ytp-cards-button, .ytp-chrome-bottom, .ytp-fullscreen-metadata, .ytp-fullscreen-quick-actions) { opacity: 0; }
:fullscreen #movie_player { width: 100vw !important; height: 100vh; aspect-ratio: auto; }
</style><div id="movie_player" class="ad-showing" tabindex="-1"><video></video>
<div class="ytp-caption-window-container">YouTube's own captions</div>
<div class="ytp-fullscreen-metadata">The video's title</div><div class="ytp-fullscreen-quick-actions">like, share</div>
<button class="ytp-cards-button">i</button>
<div class="ytp-chrome-bottom"><button class="ytp-subtitles-button" aria-pressed="false">CC</button><button class="ytp-fullscreen-button">fullscreen</button></div></div>
<input id="search"><div id="comment" contenteditable>A comment</div><script>(${fakePlayer})()</script>`;
