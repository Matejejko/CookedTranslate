// Makes the icons (from icons/icon.svg) and the Chrome Web Store pictures (docs/store/). The pictures show the real overlay
// on a drawn scene, never someone else's video. The README shows them too. Run it after `npm run build` when the overlay looks different.
const { chromium } = require("playwright");
const { mkdirSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { json3, page, withExtension } = require("./test/fake-youtube.cjs");

const out = path.join(__dirname, "../docs/store");
const font = "Inter, system-ui, sans-serif";

async function icons() {
  const svg = readFileSync(path.join(__dirname, "icons/icon.svg"), "utf8");
  const browser = await chromium.launch();
  for (const size of [16, 32, 48, 128]) {
    const p = await browser.newPage({ viewport: { width: size, height: size } });
    // Only the store's big icon keeps the air around it.
    await p.setContent(`<style>body { margin: 0 } svg { display: block }</style>${size < 128 ? svg.replace("0 0 128 128", "16 16 96 96") : svg}`);
    await p.screenshot({ path: path.join(__dirname, `icons/${size}.png`), omitBackground: true });
  }
  await browser.close();
}

// A ramen stall at night. The street starts where the subtitles do, so the two don't get in each other's way.
const windows = [[24, 142], [44, 142], [24, 166], [92, 128], [92, 154], [112, 154], [500, 140], [520, 140], [500, 166], [566, 122], [590, 122], [590, 148], [566, 174]];
const lantern = (x) => `<path d="M${x} 131v10" stroke="#17142b" stroke-width="3"/><rect x="${x - 11}" y="139" width="22" height="31" rx="10" fill="#e0483e"/>`;
const scene = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice">
  <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#10152e"/><stop offset=".6" stop-color="#4a3560"/></linearGradient>
  <radialGradient id="glow"><stop stop-color="#ffb45a" stop-opacity=".55"/><stop offset="1" stop-color="#ffb45a" stop-opacity="0"/></radialGradient></defs>
  <rect width="640" height="400" fill="url(#sky)"/>
  <circle cx="522" cy="122" r="16" fill="#f6e8c3"/>
  <g fill="#fff" opacity=".7">${[[30, 60], [84, 88], [140, 112], [196, 90], [430, 90], [486, 100], [560, 50], [604, 104]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.2"/>`).join("")}</g>
  <g transform="translate(0 38)"><path d="M0 176 130 116l40 16 60-34 70 40 60-16 110 40 80-24 90 32v80H0z" fill="#241f42"/>
  <path d="M0 126h70v-14h64v34h40v90H0zM470 126h70v-18h100v130H470z" fill="#17142b"/>
  <g fill="#ffcf6b">${windows.map(([x, y]) => `<rect x="${x}" y="${y}" width="9" height="12" rx="1"/>`).join("")}</g></g>
  <path d="M0 264h640v136H0z" fill="#100d1f"/>
  <g id="stall" transform="translate(-112 -41) scale(1.35)"><ellipse cx="320" cy="176" rx="190" ry="96" fill="url(#glow)"/>
    <path d="M212 108h216l14 19H198z" fill="#7c2f2f"/><path d="M218 127h204v99H218z" fill="#3a2420"/><path d="M225 148h190v52H225z" fill="#ffc979"/>
    <g fill="#b8322f">${[223, 272, 321, 370].map((x) => `<path d="M${x} 127h47v32h-47z"/>`).join("")}</g>
    <g fill="#fff" font-family="IPAPGothic, 'Noto Sans JP', sans-serif" font-size="22" text-anchor="middle">${[..."ラーメン"].map((c, i) => `<text x="${246.5 + 49 * i}" y="151">${c}</text>`).join("")}</g>
    ${lantern(200)}${lantern(440)}</g>
</svg>`;
const title = (head, sub) => `<div style="position:absolute;z-index:70;left:0;right:0;top:22px;text-align:center;color:#fff;font-family:${font}">
  <div style="font-size:27px;font-weight:700;letter-spacing:-.01em">${head}</div><div style="margin-top:5px;font-size:14.5px;color:#d8d4ea">${sub}</div></div>`;

const japanese = json3([[0, 60, "夜中のラーメンは最高だけど、次の日に後悔する。"]]);
const english = json3([[0, 60, "Ramen in the middle of the night is the best, but I regret it the next day."]]);

async function pictures(context) {
  await context.route("https://www.youtube.com/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname !== "/api/timedtext") return route.fulfill({ contentType: "text/html", body: page });
    route.fulfill({ body: u.searchParams.has("tlang") ? english : japanese });
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => chrome.storage.local.set({ level: 5 }));
  const settings = await context.newPage(); // for the README, not for the store
  await settings.goto(await worker.evaluate(() => chrome.action.getPopup({})));
  await settings.locator("[name=level][aria-pressed=true]").waitFor();
  await settings.locator("body").screenshot({ path: path.join(out, "settings.png"), animations: "disabled" });
  await settings.close();
  const p = await context.newPage();
  await p.goto("https://www.youtube.com/watch?v=first");
  await p.addStyleTag({ content: `#movie_player { width: 640px; height: 400px; aspect-ratio: auto; background: none; } video, .ytp-chrome-bottom, .ytp-caption-window-container, .ytp-cards-button { opacity: 0; } #scene > svg { position: absolute; width: 100%; height: 100%; } #ct-box { --low: 40px !important; }` }); // one place, whether the controls show or not
  await p.evaluate((svg) => {
    document.getElementById("movie_player").insertAdjacentHTML("afterbegin", `<div id="scene">${svg}</div><div id="title"></div>`);
    endAd();
  }, scene);
  await p.evaluate(() => document.querySelector("video").play());
  await p.locator("#ct-box .ct-mean").first().waitFor();
  const headline = (...text) => p.evaluate((html) => { document.getElementById("title").innerHTML = html; }, title(...text));
  const save = (name) => p.screenshot({ path: path.join(out, `${name}.png`), animations: "disabled" }); // a window that has faded in

  await headline("Only the hard words get help", "Reading above, meaning below. By itself, while you watch.");
  await save("1-hard-words");

  await headline("Click a word to look it up", "Mark it as known, and its help disappears.");
  await p.locator("#ct-box .ct-word").filter({ hasText: "後" }).click();
  await p.locator("#ct-box .ct-pop:not([hidden])").waitFor();
  await p.mouse.move(5, 5);
  await save("2-click-a-word");

  // The same line at three levels, cut from the overlay
  await p.evaluate(() => document.querySelector("video").play()); // closes the word from the picture before
  const rows = [];
  for (const [level, who] of [[5, "You read N5 kanji"], [3, "You read N3 kanji"], [1, "You read N1 kanji"]]) {
    await worker.evaluate((level) => chrome.storage.local.set({ level }), level);
    await p.waitForTimeout(500);
    const line = await p.locator("#ct-box .ct-jp").evaluate((e) => e.outerHTML);
    rows.push([who, line]);
  }
  await p.evaluate(({ rows, title, font }) => {
    const box = document.getElementById("ct-box").cloneNode(false); // the overlay's own styles apply inside it
    box.style.cssText = "bottom: 16px !important; flex-direction: column; justify-content: flex-end; gap: 7px;";
    box.innerHTML = rows.map(([who, line]) => `<div style="font: 600 13.5px ${font}; color: var(--reading); margin-top: 3px">${who}</div>${line}`).join("");
    history.replaceState({}, "", "/"); // no video here any more, so the real overlay hides itself
    document.getElementById("stall").remove();
    document.getElementById("title").innerHTML = title;
    document.getElementById("movie_player").append(box);
  }, { rows, font, title: title("The help shrinks as you learn", "The same line at three levels.") });
  await save("3-levels");
}

(async () => {
  mkdirSync(out, { recursive: true });
  await Promise.all([icons(), withExtension(__dirname, pictures, { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 })]);
})();
