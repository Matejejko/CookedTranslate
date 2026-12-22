// Checks the built extension in a real browser, on a fake YouTube page, because a cloud session can't reach youtube.com.
// Run it after `npm run build`. Needs Playwright with its Chromium, which cloud sessions have.
// `node test/e2e.cjs <folder>` also saves screenshots there.
const { chromium } = require("playwright");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const json3 = (lines) => JSON.stringify({ events: lines.map(([from, to, t]) => ({ tStartMs: from * 1000, dDurationMs: (to - from) * 1000, segs: [{ utf8: t }] })) });
const japanese = json3([
  [0, 9, "昨日は一人で映画を見に行った"],
  [9, 12, "ちょっと待ってください"],
  [12, 20, "今日は天気がとても良かったので友達と一緒に公園まで散歩してからおいしいラーメンを食べに行きました"],
]);
const english = json3([
  [3, 6, "Yesterday I went"],
  [6, 9, "Yesterday I went to see a movie all by myself, because every single one of my friends was busy with work or with their families and nobody had the time to come along with me"],
  [12, 20, "The weather was so nice today that I walked to the park with a friend and then had some tasty ramen"],
]);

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
const page = `<!doctype html><meta charset="utf-8"><title>fake YouTube</title><link rel="icon" href="data:,"><style>
body { margin: 0; background: #0f0f0f; }
#movie_player { position: relative; width: 1280px; aspect-ratio: 16 / 9; overflow: hidden; background: linear-gradient(#6b8794, #2c3d35); }
video { position: absolute; width: 100%; height: 100%; }
.ytp-caption-window-container { position: absolute; bottom: 60px; width: 100%; text-align: center; color: #fff; }
.ytp-chrome-bottom { position: absolute; bottom: 0; width: 100%; height: 56px; background: linear-gradient(transparent, #000a); }
</style><div id="movie_player" class="ad-showing" tabindex="-1"><video></video>
<div class="ytp-caption-window-container">YouTube's own captions</div>
<div class="ytp-chrome-bottom"><button class="ytp-subtitles-button" aria-pressed="false">CC</button></div></div><script>(${fakePlayer})()</script>`;

let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? `ok    ${what}` : `FAIL  ${what} ${JSON.stringify(detail)}`);
  if (!ok) failed++;
};

async function run(context, shots) {
  const asked = {}; // caption requests per video
  await context.route("https://www.youtube.com/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname !== "/api/timedtext") return route.fulfill({ contentType: "text/html", body: page });
    if (u.searchParams.has("tlang")) return route.fulfill({ body: english });
    const key = u.searchParams.get("v") + u.searchParams.get("lang");
    asked[key] = (asked[key] ?? 0) + 1;
    route.fulfill({ body: key === "firstja" && asked[key] === 1 ? "" : u.searchParams.get("lang") === "ja" ? japanese : english }); // the very first answer is empty
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const stored = () => worker.evaluate(() => chrome.storage.local.get());
  const tab = async () => {
    const p = await context.newPage();
    await p.setViewportSize({ width: 1920, height: 1080 });
    p.on("pageerror", (e) => check(false, "no error in the page", e.message));
    await p.goto("https://www.youtube.com/watch?v=first");
    return p;
  };
  const p = await tab();
  const line = p.locator("#ct-box .ct-jp"), popup = p.locator("#ct-box .ct-pop"), words = p.locator("#ct-box .ct-word");
  const word = (text) => words.filter({ hasText: text }).first();
  const paused = () => p.evaluate(() => document.querySelector("video").paused);
  const seek = (t) => p.evaluate((t) => { document.querySelector("video").currentTime = t; }, t);
  const play = () => p.evaluate(() => document.querySelector("video").play());
  const until = (what, f, arg) => p.waitForFunction(f, arg, { timeout: 15000 }).then(() => check(true, what), () => check(false, what));

  // Starting by itself
  await p.waitForTimeout(1500);
  check((await p.evaluate(() => picks.length)) === 0 && !(await line.count()), "nothing happens during the ad");
  await p.evaluate(() => endAd());
  await p.waitForTimeout(2000);
  check((await p.evaluate(() => picks.length)) === 0, "nor before the video plays");
  await play();
  await until("Japanese subtitles start by themselves, although the first answer was empty", () => document.querySelector("#ct-box .ct-word"));
  await p.evaluate(() => document.querySelector("video").pause());
  check(await p.locator(".ytp-caption-window-container").isHidden(), "YouTube's own captions make room");

  // The Japanese line stays where it is
  const boxes = [];
  for (const t of [1, 4, 7]) {
    await seek(t);
    await p.waitForTimeout(200);
    boxes.push(JSON.stringify([await line.boundingBox(), (await p.locator("#ct-box .ct-en").textContent()).length > 0]));
  }
  const [none, short, long] = boxes.map((b) => JSON.parse(b));
  check(!none[1] && short[1] && long[1] && JSON.stringify(none[0]) === JSON.stringify(short[0]) && JSON.stringify(none[0]) === JSON.stringify(long[0]), "the line doesn't move with no, short and long English", boxes);
  const heights = [];
  for (const level of ["1", "6"]) {
    await p.locator("#ct-box .ct-level").selectOption(level);
    await p.waitForTimeout(100);
    heights.push([await p.locator("#ct-box ruby").count(), (await line.boundingBox()).height]);
  }
  check(heights[0][0] < heights[1][0] && heights[0][1] === heights[1][1], "furigana don't make the line taller", heights);
  check((await p.evaluate(() => document.activeElement.id)) === "movie_player", "after the level menu, keys go to the player again");
  await p.locator("#ct-box .ct-level").selectOption("5");

  // Its size follows the player
  const sizes = [];
  for (const width of [854, 1280, 1920]) {
    await p.evaluate((w) => { document.getElementById("movie_player").style.width = `${w}px`; }, width);
    sizes.push(await line.evaluate((e) => Math.round(parseFloat(getComputedStyle(e).fontSize))));
    if (!shots) continue;
    for (const [t, name] of [[7, "short"], [13, "long"]]) {
      await seek(t);
      await p.waitForTimeout(150);
      await word(t === 7 ? "行っ" : "友").click();
      await popup.waitFor();
      await p.locator("#movie_player").screenshot({ path: path.join(shots, `${width}-${name}.png`) });
    }
  }
  check(sizes.join() === "19,28,42", "the text scales with the player", sizes);
  await p.evaluate(() => { document.getElementById("movie_player").style.width = ""; });

  // Clicking words
  const explains = async (text, ...expected) => {
    await word(text).click();
    await popup.waitFor();
    const shown = await popup.textContent();
    check((await paused()) && expected.every((e) => shown.includes(e)), `a click on ${text} pauses and shows ${expected.join(", ")}`, shown);
    if (shots) await p.locator("#movie_player").screenshot({ path: path.join(shots, `${text}.png`) });
  };
  await seek(1);
  await play();
  await p.waitForTimeout(200);
  await explains("行っ", "行く【いく】", "to go");
  await explains("一", "一人【ひとり】", "one person");
  await play();
  await p.waitForTimeout(100);
  check(await popup.isHidden(), "playing closes the popup");
  await seek(9.5);
  await p.waitForTimeout(100);
  await explains("ちょっと", "a little");
  check(!(await popup.getByRole("button").count()), "a kana word has nothing to mark");

  await seek(1);
  await play();
  await p.waitForTimeout(100);
  const movie = word("映");
  check((await movie.locator("rt").count()) === 1, "映画 has furigana at the start");
  await movie.click();
  await popup.getByRole("button", { name: "I know this word" }).click();
  await p.waitForTimeout(200);
  check(!(await paused()) && !(await movie.locator("rt").count()), "'I know this word' plays on and hides the furigana");
  check((await stored()).known?.join() === "映画", "…and is saved", await stored());

  // Nothing gets through to the player
  await p.evaluate(() => document.querySelector("video").pause());
  await word("行っ").dblclick();
  await popup.click();
  await line.click({ position: { x: 3, y: 3 } });
  await word("行っ").press("k");
  check((await p.evaluate(() => reached.length)) === 0, "no click, double-click or key in the overlay reaches the player", await p.evaluate(() => reached));

  // Two tabs
  const other = await tab();
  await other.evaluate(() => { endAd(); document.querySelector("video").play(); });
  const theirs = other.locator("#ct-box .ct-word").filter({ hasText: "昨" });
  await theirs.click({ timeout: 15000 });
  await other.locator("#ct-box .ct-mark").click();
  await p.bringToFront();
  await p.waitForTimeout(200);
  await movie.click();
  await popup.getByRole("button", { name: "Show its reading" }).click();
  await p.waitForTimeout(200);
  const { known, unknown } = await stored();
  check(known.length + unknown.length === 2, "marks made in two tabs both survive", { known, unknown });
  await other.close();

  // The off switch
  const hidden = async (what) => {
    await p.waitForTimeout(2500);
    check((await line.isHidden()) && (await p.locator(".ytp-caption-window-container").isVisible()), what);
  };
  const cc = p.locator(".ytp-subtitles-button");
  await cc.click();
  await hidden("CC off removes the overlay, and it stays away");
  await cc.click();
  await until("CC on brings it back", () => document.querySelector("#ct-box:not([hidden])"));
  await p.evaluate(() => pick(".en"));
  await hidden("picking English in YouTube's menu removes it too, and it stays away");

  // Other videos
  await p.evaluate(() => open_("second"));
  await until("the next video starts by itself, with the subtitles its creator made", () => picks.at(-1) === ".ja" && document.querySelector("#ct-box:not([hidden]) .ct-word"));
  await p.evaluate(() => open_("first"));
  await p.waitForTimeout(4500);
  check((await p.evaluate(() => picks.join())) === "a.ja" && (await line.isVisible()), "going back to a video picks its subtitles once", await p.evaluate(() => picks));
  await p.evaluate(() => open_("foreign"));
  await p.waitForTimeout(4000);
  check((await p.evaluate(() => picks.length)) === 0 && (await line.isHidden()), "an English video is left alone");
}

(async () => {
  const profile = mkdtempSync(path.join(tmpdir(), "cookedtranslate-"));
  const extension = path.join(__dirname, "..");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium", // the full browser: the headless shell can't load extensions
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--autoplay-policy=no-user-gesture-required",
      "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"], // nothing leaves this machine
  });
  context.setDefaultTimeout(8000);
  await run(context, process.argv[2]).catch((e) => check(false, "the check ran to its end", e.message.split("\n").slice(0, 6).join(" ")));
  await context.close();
  rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
