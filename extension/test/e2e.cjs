// Checks the built extension in a real browser, on a fake YouTube page. Run it after `npm run build`.
// `node test/e2e.cjs <folder>` also saves screenshots there. EXTENSION=<folder> checks another copy, such as the unpacked ZIP.
const path = require("node:path");
const { json3, page, withExtension } = require("./fake-youtube.cjs");

const japanese = json3([
  [0, 9, "昨日は一人で試合を見に行った"],
  [9, 12, "ちょっと待ってください"],
  [12, 20, "今日は天気がとても良かったので友達と一緒に公園まで散歩してからおいしいラーメンを食べに行きました"],
  [20, 26, "目を覚ましてから洗濯物を干した。"],
  [26, 32, "朝は洗濯、昼は料理、夜は試合。"],
  [33, 40, "それからぐっすり寝た。"],
  [40, 45, "夜中"],
  [46, 50, "原因が判\n明する"],
]);
const english = json3([
  [3, 6, "Yesterday I went"],
  [6, 9, "Yesterday I went to see a match all by myself, because every single one of my friends was busy with work or with their families and nobody had the time to come along with me"],
  [12, 20, "The weather was so nice today that I walked to the park with a friend and then had some tasty ramen"],
]);

let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? `ok    ${what}` : `FAIL  ${what} ${JSON.stringify(detail)}`);
  if (!ok) failed++;
};

/** A tab with the first video, still in the ad, and what the checks do with it. */
async function open(context) {
  const asked = {}; // caption requests per video
  await context.route("https://www.youtube.com/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname !== "/api/timedtext") return route.fulfill({ contentType: "text/html", body: page });
    if (u.searchParams.has("tlang")) return route.fulfill({ body: english });
    const key = u.searchParams.get("v") + u.searchParams.get("lang");
    asked[key] = (asked[key] ?? 0) + 1;
    route.fulfill({ body: key === "firstja" && asked[key] === 1 ? "" : u.searchParams.get("lang") === "ja" ? japanese : english }); // the very first answer is empty
  });
  const p = await context.newPage();
  await p.setViewportSize({ width: 1280, height: 800 });
  p.on("pageerror", (e) => check(false, "no error in the page", e.message));
  await p.goto("https://www.youtube.com/watch?v=first");
  const word = (text) => p.locator("#ct-box .ct-word").filter({ hasText: text }).first();
  return {
    p,
    word,
    line: p.locator("#ct-box .ct-jp"),
    /** How far a part of the overlay ends above the player's bottom edge. */
    above: (part = ".ct-jp") => p.evaluate((part) => {
      const bottom = (selector) => document.querySelector(selector).getClientRects()[0]?.bottom; // none when it's hidden
      return Math.round(bottom("#movie_player") - bottom(`#ct-box ${part}`));
    }, part),
    fontSize: () => p.locator("#ct-box .ct-jp").evaluate((e) => Math.round(parseFloat(getComputedStyle(e).fontSize))),
    popup: p.locator("#ct-box .ct-pop"),
    paused: () => p.evaluate(() => document.querySelector("video").paused),
    pause: () => p.evaluate(() => document.querySelector("video").pause()),
    play: () => p.evaluate(() => document.querySelector("video").play()),
    /** Goes to this second, and waits for the line with this word. */
    seek: async (t, text) => {
      await p.evaluate((t) => { document.querySelector("video").currentTime = t; }, t);
      await word(text).waitFor();
    },
    until: (what, f, arg) => p.waitForFunction(f, arg, { timeout: 15000 }).then(() => check(true, what), () => check(false, what)),
  };
}

/** Changes show up within a frame or two, or later when two browsers share the machine: waits up to 3 seconds for this result. */
async function soon(what, get, want) {
  let got;
  for (let i = 0; i < 30; i++) {
    got = await get();
    if (got === want) break;
    await new Promise((done) => setTimeout(done, 100));
  }
  check(got === want, what, got);
}

/** The extension's service worker, and what is stored. */
async function storage(context) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  return {
    worker,
    stored: () => worker.evaluate(() => chrome.storage.local.get()),
    save: (settings) => worker.evaluate((s) => chrome.storage.local.set(s), settings),
  };
}

/** The words whose window doesn't open, or doesn't fit into the player. Clicks them all. */
const cutOff = (p) => p.evaluate(() => [...document.querySelectorAll("#ct-box .ct-word")].filter((b) => {
  b.click();
  const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
  return !b.classList.contains("ct-picked") || top("#ct-box .ct-pop") < top("#movie_player");
}).map((b) => b.textContent));

/** Which letters or meanings of the line lie over each other or outside its box, and which letters are too small to read. */
const overlaps = (line) => line.evaluate((e) => {
  const out = [], line = e.getBoundingClientRect(), nodes = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  const texts = []; // where the letters are: their line box without the air above and below
  while (nodes.nextNode()) {
    const n = nodes.currentNode, r = document.createRange(), size = parseFloat(getComputedStyle(n.parentElement).fontSize);
    if (size < 9) out.push(`${n.data} is too small to read`);
    r.selectNode(n);
    for (const b of r.getClientRects()) {
      const air = (b.height - size) / 2;
      texts.push({ s: n.data, left: b.left, right: b.right, top: b.top + air, bottom: b.bottom - air });
    }
  }
  const means = [...e.querySelectorAll(".ct-mean")].map((m) => ({ s: `(${m.textContent})`, ...m.getBoundingClientRect().toJSON() })); // with the gap beside them
  for (const list of [texts, means]) list.forEach((a, i) => {
    if (line.left - a.left > 1 || a.right - line.right > 1 || line.top - a.top > 1 || a.bottom - line.bottom > 1) out.push(`${a.s} sticks out`);
    for (const b of list.slice(i + 1))
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${a.s} over ${b.s}`);
  });
  return texts.length > 2 ? out : ["no text"];
});

async function oneVideo(context, shots) {
  const { worker, stored, save } = await storage(context);
  check(context.pages().some((x) => x.url().endsWith("/about.html")), "the about page opens after installing", context.pages().map((x) => x.url()));
  const { p, line, popup, word, paused, pause, play, seek, until, fontSize } = await open(context);
  const shoot = async (name) => shots && (await p.locator("#movie_player").screenshot({ path: path.join(shots, `${name}.png`) }));
  const button = (name) => popup.getByRole("button", { name });

  // Starting by itself
  await p.waitForTimeout(1500);
  check((await p.evaluate(() => picks.length)) === 0 && !(await line.count()), "nothing happens during the ad");
  await p.evaluate(() => endAd());
  await p.waitForTimeout(2000);
  check((await p.evaluate(() => picks.length)) === 0, "nor before the video plays");
  await play();
  await until("Japanese subtitles start by themselves, although the first answer was empty", () => document.querySelector("#ct-box .ct-word"));
  check(await p.locator(".ytp-caption-window-container").isHidden(), "YouTube's own captions make room");

  // The question at the first start
  await button("None yet").waitFor();
  check(await paused(), "the first start asks which kanji you can read, and pauses for it");
  await shoot("question");
  await play();
  await p.waitForTimeout(500);
  check(!(await paused()) && (await popup.isVisible()), "it can wait, but stays");
  await pause();
  await word("試").click();
  await button("I know this word").click();
  await button("None yet").waitFor();
  check((await stored()).known?.join() === "試合" && !("level" in (await stored())), "a mark made before is no answer", await stored());
  await play();
  await button("N5").click();
  await soon("an answer is saved…", async () => (await stored()).level, 5);
  await soon("…and the question goes away", () => popup.isHidden(), true);
  await save({ known: [] });
  await pause();

  // Reading and meaning, by themselves
  const match = word("試"), meanings = () => p.locator("#ct-box .ct-mean").count();
  await seek(1, "試");
  await soon("試合 has its reading and meaning", () => match.textContent(), "試合しあいmatch");
  check((await word("昨").textContent()) === "昨日きのう", "昨日, an easy word with a harder kanji, has only its reading", await word("昨").textContent());
  check((await word("一人").locator("*").count()) === 0, "一人, with easy kanji, has none");
  await seek(34, "ぐっすり");
  check((await word("ぐっすり").textContent()) === "ぐっすりsound asleep", "ぐっすり, a harder word without kanji, has its meaning", await word("ぐっすり").textContent());
  await seek(47, "判明");
  check((await line.textContent()).endsWith("が判明はんめいbecoming clearする"), "判明 is one word again where a line break had cut it in two", await line.textContent());
  await seek(21, "洗濯物");
  const laundry = word("洗濯物");
  check((await laundry.textContent()) === "洗濯物せんたくものlaundry", "洗濯物 is one word", await laundry.textContent());
  await save({ level: 4 });
  await soon("目を覚ます has a reading only over the hard kanji", () => word("覚").textContent(), "目を覚さましto wake up");

  // The Japanese line stays where it is
  const text = async () => Object.values(await p.locator("#ct-box .ct-jp > span").boundingBox()), same = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1);
  await seek(1, "試");
  const places = [];
  for (const [level, help] of [[5, 1], [1, 0], [6, 4]]) {
    await save({ level });
    await soon(`level ${level} shows ${help} meanings`, meanings, help);
    places.push([...(await text()), (await line.boundingBox()).height]);
  }
  check(same(places[0], places[1]), "readings and meanings make the line neither taller nor wider", places);
  check(places[2][4] === places[1][4], "…nor taller where two meanings would touch and their words move apart", places);
  for (const [t, start] of [[4, "Yesterday I went"], [7, "Yesterday I went to see"]]) {
    await seek(t, "試");
    await until(`English of ${start.length} letters or more comes`, (s) => document.querySelector("#ct-box .ct-en").textContent.startsWith(s), start);
    check(same(await text(), places[2]), "…and the Japanese line doesn't move", [places[2], await text()]);
    const [jp, en] = [await line.boundingBox(), await p.locator("#ct-box .ct-en").boundingBox()];
    check(same([en.x, en.y, en.width], [jp.x, jp.y + jp.height, jp.width]), "…and makes one block with it", [jp, en]);
  }

  // Its size follows the player and the setting, and nothing overlaps, even with help on every word
  const resize = (width) => p.evaluate((w) => { document.getElementById("movie_player").style.width = w && `${w}px`; }, width);
  const sizes = [];
  for (const [width, size] of [[640, 1], [854, 1], [1280, 1], [1920, 1], [640, 0.8], [640, 1.25], [1280, 1.25], [1280, 0.8]]) {
    await resize(width);
    await save({ scale: size });
    await p.waitForFunction((z) => document.getElementById("ct-box").style.getPropertyValue("--z") === z, String(size));
    sizes.push(await fontSize());
    for (const [t, name, pick] of [[7, "short", "見"], [13, "long", "友"], [21, "laundry", "洗濯物"], [42, "one-word", "夜"]]) {
      await seek(t, pick);
      const hits = await overlaps(line);
      check(!hits.length, `nothing overlaps at ${width} px, size ${size}, ${name} line`, hits);
      if (shots) {
        await shoot(`${width}-${size}-${name}-all`);
        await save({ level: 5 });
        await p.waitForTimeout(300);
        await shoot(`${width}-${size}-${name}`);
        await word(pick).click();
        await popup.waitFor();
        await shoot(`${width}-${size}-${name}-popup`);
        await save({ level: 6 });
        await p.waitForTimeout(300);
      }
      const cut = await cutOff(p);
      check(!cut.length, `every word's window stays inside the player at ${width} px, size ${size}, ${name} line`, cut);
    }
  }
  check(sizes.join() === "18,18,23,34,14,23,28,18", "the text scales with the player and the setting", sizes);
  await seek(13, "友");
  await resize(640);
  await soon("a line that is there when the player shrinks makes room again", () => overlaps(line).then(String), "");
  await seek(27, "料理");
  const alone = await line.evaluate((e) => {
    const player = document.getElementById("movie_player"), bad = [];
    for (let width = 160; width < 400; width += 8) {
      player.style.width = `${width}px`;
      const nodes = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      let row = 0; // the right end of the text before
      while (nodes.nextNode()) {
        const n = nodes.currentNode, r = document.createRange();
        if (n.parentElement.closest("rt, .ct-mean")) continue;
        r.setStart(n, 0);
        r.setEnd(n, 1);
        if (/^[、。]/.test(n.data) && r.getBoundingClientRect().left < row - 9) bad.push(width);
        r.selectNode(n);
        row = r.getBoundingClientRect().right;
      }
    }
    return bad;
  });
  check(!alone.length, "no row starts with 、 or 。", alone);

  // The settings, changed in their own window while the video is open
  const settings = await context.newPage();
  await settings.goto(await worker.evaluate(() => chrome.action.getPopup({}))); // what the toolbar icon opens
  const chosen = () => settings.locator("[aria-pressed=true]").allTextContents().then(String);
  const change = async (name, choice) => {
    await settings.getByRole("group", { name }).getByRole("button", { name: choice }).click();
    await p.bringToFront();
  };
  await soon("the settings window shows what is saved, and else what is normal", chosen, "None yetあいう,When I point,Show,Small");
  const focus = (page) => page.evaluate(() => `${document.activeElement.className} ${getComputedStyle(document.activeElement).outlineStyle}`);
  await settings.keyboard.press("Tab");
  check((await focus(settings)) === "ct-choice solid", "the keyboard's place shows there", await focus(settings));
  await p.bringToFront();
  await p.locator("#movie_player").focus();
  for (let i = 0; i < 3; i++) await p.keyboard.press("Tab"); // YouTube's two buttons, then the first word
  check(/^ct-word.* solid$/.test(await focus(p)), "…and on the words", await focus(p));
  await p.evaluate(() => { reached.length = 0; }); // those keys were for YouTube
  await change("Meanings", "Hide");
  await seek(1, "試");
  await soon("hidden meanings leave the readings", () => line.textContent(), "昨日きのうは一人ひとりで試合しあいを見みに行いった");
  for (const [width, size] of [[640, 0.8], [1280, 0.8], [640, 1], [1280, 1.25]]) {
    await resize(width);
    const heights = [];
    for (const level of [6, 1]) {
      await save({ level, scale: size });
      await p.waitForFunction(([z, some]) => document.getElementById("ct-box").style.getPropertyValue("--z") === z && !!document.querySelector("#ct-box rt") === some, [String(size), level === 6]);
      heights.push((await line.boundingBox()).height);
    }
    check(heights[0] === heights[1], `…and they don't make the line taller at ${width} px, size ${size}`, heights);
  }
  await resize("");
  await seek(9.5, "ちょっと");
  await word("ちょっと").click();
  await popup.waitFor();
  check(/a little/.test(await popup.textContent()) && !(await popup.getByRole("button").count()), "a kana word then offers no help that wouldn't show", await popup.textContent());
  await change("Meanings", "Show");
  await soon("changing a setting closes the word, or its button could do the opposite of what it says", () => popup.isHidden(), true);
  await change("Which kanji", "N5");
  await seek(1, "試");
  await soon("…and back, at a new level", () => match.textContent(), "試合しあいmatch");
  await change("Text size", "Large");
  await soon("a new text size shows at once", fontSize, 28);
  await soon("…and in the settings window", chosen, "N5雨友休,When I point,Show,Large");
  const translation = p.locator("#ct-box .ct-en");
  await seek(3.2, "試");
  await play();
  await p.mouse.move(5, 5); // off the subtitles
  await soon("the English line hides while the video plays", () => translation.isHidden(), true);
  await change("English line", "Always");
  await soon("…until the settings say 'always'", () => translation.isVisible(), true);
  await pause();

  // Clicking words
  const explains = async (text, ...expected) => {
    await word(text).click();
    await popup.waitFor();
    const shown = await popup.textContent();
    check((await paused()) && expected.every((e) => shown.includes(e)), `a click on ${text} pauses and shows ${expected.join(", ")}`, shown);
  };
  await seek(1, "試");
  await play();
  await explains("行っ", "見に行く みにいく", "to go to see");
  await explains("一", "一人 ひとり", "one person");
  await play();
  await soon("playing closes the popup", () => popup.isHidden(), true);
  await pause();
  await seek(21, "洗濯物");
  await laundry.click({ position: { x: (await laundry.boundingBox()).width - 6, y: 40 } });
  check((await popup.textContent()).includes("洗濯物 せんたくもの"), "a click on the end of 洗濯物 explains all of it", await popup.textContent());

  // Marks
  await seek(1, "試");
  await play();
  await match.click();
  await button("I know this word").click();
  await soon("'I know this word' hides reading and meaning…", () => match.textContent(), "試合");
  check(!(await paused()) && (await stored()).known.join() === "試合", "…is saved, and plays on", await stored());
  await pause();
  await seek(9.5, "ちょっと");
  await word("ちょっと").click();
  await button("Help me with this word").click();
  await soon("a kana word can get help too", () => word("ちょっと").textContent(), "ちょっとa little");

  // Nothing gets through to the player
  await seek(1, "試");
  await word("行っ").dblclick();
  await popup.click();
  await line.click({ position: { x: 3, y: 3 } });
  await word("行っ").press("k");
  check((await p.evaluate(() => reached.length)) === 0, "no click, double-click or key in the overlay reaches the player", await p.evaluate(() => reached));
  await p.locator("#movie_player").click({ position: { x: 200, y: 60 } });
  check((await p.evaluate(() => reached.length)) > 0, "…but a click on the picture above it does");

  // Two tabs
  const other = await open(context);
  await other.p.evaluate(() => { endAd(); document.querySelector("video").play(); });
  await other.word("昨").click({ timeout: 15000 });
  await other.p.locator("#ct-box .ct-mark").click();
  check(!(await other.paused()), "a second tab doesn't ask for the level again");
  check((await other.fontSize()) === 28 && (await other.p.locator("#ct-box.ct-english").count()) === 1, "…and uses the same settings", await other.fontSize());
  await p.bringToFront();
  await soon("a mark made there shows here", () => word("昨").textContent(), "昨日");
  await match.click();
  await button("Help me with this word").click();
  await soon("'Help me with this word' brings reading and meaning back", () => match.textContent(), "試合しあいmatch");
  const { known, unknown } = await stored();
  check(known.join() === "昨日" && unknown.join() === "ちょっと,試合", "marks made in two tabs all survive", { known, unknown });
}

async function moreVideos(context) {
  const { worker, save } = await storage(context);
  await save({ level: 5 });
  const { p, line, word, play, seek, until, above, fontSize } = await open(context);
  await p.evaluate(() => endAd());
  await play();
  await until("no question when the level is known", () => document.querySelector("#ct-box .ct-mean") && document.querySelector("#ct-box .ct-pop").hidden);

  // Meanings are there as soon as the next line is
  await p.evaluate(() => {
    window.late = [];
    let before = "";
    const look = () => {
      const now = document.querySelector("#ct-box .ct-jp");
      if (now.textContent !== before) late.push([(before = now.textContent), now.querySelectorAll(".ct-word").length, now.getAnimations({ subtree: true }).length]);
      requestAnimationFrame(look);
    };
    look();
  });
  await seek(8, "試");
  await until("the next line comes", () => document.querySelector("#ct-box .ct-jp").textContent.includes("待"));
  const late = await p.evaluate(() => window.late);
  check(late.length === 2 && late[1][1] > 0, "…with its words from the start", late);
  check(late[1]?.[2] === 1, "…and fades in", late);
  await save({ level: 6 });
  await until("more help comes to the same line", () => window.late.length === 3);
  check((await p.evaluate(() => window.late[2]))?.[2] === 0, "…which doesn't fade in again", await p.evaluate(() => window.late));

  // The off switch
  const hidden = async (what) => {
    await p.waitForTimeout(2500);
    check((await line.isHidden()) && (await p.locator(".ytp-caption-window-container").isVisible()), what);
  };
  const cc = p.locator(".ytp-subtitles-button");
  await seek(1, "試");
  await cc.click();
  await hidden("CC off removes the overlay, and it stays away");
  await cc.click();
  await until("CC on brings it back", () => document.querySelector("#ct-box:not([hidden])"));
  await p.evaluate(() => pick(".en"));
  await hidden("picking English in YouTube's menu removes it too, and it stays away");

  // Other videos
  await p.evaluate(() => open_("second"));
  await until("the next video starts by itself, with the subtitles its creator made", () => picks.at(-1) === ".ja" && document.querySelector("#ct-box:not([hidden]) .ct-word"));
  await p.evaluate(() => open_("foreign"));
  await p.waitForTimeout(4000);
  check((await p.evaluate(() => picks.length)) === 0 && (await line.isHidden()), "an English video is left alone");
  await p.evaluate(() => open_("first"));
  await p.waitForTimeout(4500);
  check((await p.evaluate(() => picks.join())) === "a.ja" && (await line.isVisible()), "going back to a video picks its subtitles once", await p.evaluate(() => picks));

  // Chrome updates the extension while the page is open
  await seek(1, "試");
  await worker.evaluate(() => chrome.runtime.reload()).catch(() => {}); // the worker is gone before it can answer
  await until("after an update, the page asks to be refreshed", () => /Refresh the page/.test(document.querySelector("#ct-box .ct-pop:not([hidden])")?.textContent));
  await p.evaluate(() => { document.querySelector("video").currentTime = 21; });
  await until("…and still shows the subtitles", () => document.querySelector("#ct-box .ct-jp").textContent.includes("洗濯物"));
  check((await fontSize()) === 23, "…in their own look", await fontSize());
  const { x, y } = await word("洗濯物").boundingBox(), before = await above();
  await p.mouse.move(x + 9, y + 30);
  await p.mouse.down();
  await p.mouse.move(x + 9, y - 70, { steps: 3 });
  await p.mouse.up();
  await soon("…which can still be dragged", above, before + 100);
}

async function placeAndFullscreen(context) {
  const { stored, save } = await storage(context);
  const { p, line, popup, word, paused, pause, play, seek, above, fontSize } = await open(context);
  await p.evaluate(() => endAd());
  await play();
  await popup.getByRole("button", { name: "N5" }).click();
  await soon("the video goes on by itself after the answer", paused, false);
  const wake = () => p.mouse.move(300 + Math.random() * 20, 200); // over the picture, away from the subtitles
  /** Where the line is, frame by frame, during this many milliseconds. */
  const places = (time) => p.evaluate((time) => new Promise((done) => {
    const line = document.querySelector("#ct-box .ct-jp"), start = performance.now(), seen = new Set();
    const look = () => {
      const { height, bottom } = line.getBoundingClientRect();
      if (height) seen.add(Math.round(bottom)); // none between two lines
      performance.now() - start < time ? requestAnimationFrame(look) : done([...seen]);
    };
    look();
  }), time);
  const middle = async () => {
    const { x, y, width, height } = await line.boundingBox();
    return [x + width / 2, y + height / 2];
  };

  // Low, and up above the controls (76 px high, 104 in fullscreen)
  await soon("the line rests low while the video plays", above, 29);
  await wake();
  await soon("…goes up when YouTube shows its controls", above, 130);
  await soon("…and sinks back when they hide", above, 29);
  await p.mouse.move(640, 660); // where the line rests
  await soon("…goes up from under the mouse", above, 130);
  await soon("…sinks back under it", above, 29);
  const bounces = await places(1500);
  check(bounces.length === 1, "…and doesn't bounce", bounces);
  const pointer = () => p.evaluate(() => getComputedStyle(document.elementFromPoint(640, 660)).cursor);
  check((await pointer()) === "none", "…nor shows a pointer that YouTube has hidden", await pointer());
  await wake();
  await soon("the line is up again", above, 130);
  await p.mouse.move(...(await middle()));
  await p.waitForTimeout(2000);
  check((await above()) === 130 && (await p.locator(".ytp-autohide").count()) === 1, "it stays up while the mouse is on it", await above());
  await seek(4, "試");
  await soon("…with its English", () => p.locator("#ct-box .ct-en").isVisible(), true);
  await seek(31, "料理");
  const between = await places(3500);
  check(between.length === 1 && (await word("寝").isVisible()), "…and in the gap between two lines", between);
  await p.mouse.move(5, 5);
  await soon("…but not after that", above, 29);
  await seek(4, "試");
  await pause();
  await soon("a pause brings it up too", above, 130);

  // Room for the English line
  await seek(7, "試");
  check((await above(".ct-en")) >= 76, "the English stays clear of the progress bar", await above(".ct-en"));
  await save({ english: true });
  await play();
  for (const [width, place] of [[854, 40], [1280, 44]]) {
    await p.evaluate((w) => { document.getElementById("movie_player").style.width = `${w}px`; }, width);
    await seek(6.5, "試");
    await soon(`"always" lifts the line a little, at ${width} px`, above, place);
    check((await above(".ct-en")) >= 0, "…so two rows of English fit under it", await above(".ct-en"));
    await seek(1, "試");
    await p.waitForTimeout(400);
    check((await above()) === place && (await p.locator("#ct-box .ct-en").isHidden()), "…and without English it stays there", await above());
  }
  await save({ english: false });

  // Dragging. Presses on a word, moves by this much, and lets go.
  const drag = async (up, steps = 8, button = "left") => {
    await wake();
    await seek(1, "試");
    await p.waitForTimeout(400);
    const { x, y, width, height } = await word("試").boundingBox();
    await p.mouse.move(x + width / 2, y + height / 2);
    await p.mouse.down({ button });
    await p.mouse.move(x + width / 2, y + height / 2 - up, { steps });
    await p.mouse.up({ button });
  };
  await p.evaluate(() => { reached.length = 0; });
  await drag(4);
  await soon("a click may wobble a little", () => popup.isVisible(), true);
  check((await above()) === 130, "…and doesn't move the line", await above());
  const { x, y } = await line.boundingBox();
  await p.mouse.move(x + 4, y + 4); // beside the words
  await p.mouse.down();
  await p.mouse.move(x + 4, y - 96, { steps: 4 });
  await p.mouse.up();
  await p.waitForTimeout(400);
  check((await above()) === 230 && (await popup.isVisible()), "a word's window stays open while the line is dragged", await above());
  await save({ place: 0 });
  await play();
  await p.locator(".ytp-autohide").waitFor({ state: "attached" }); // until then a dropped line stays where it is
  await drag(200, 8, "right");
  check((await above()) === 130, "the right button doesn't either", await above());
  await drag(200);
  await soon("dragging the line up moves it", above, 330);
  check((await popup.isHidden()) && !(await paused()), "…and isn't a click on the word");
  check(Math.abs((await stored()).place - 330 / 720) < 0.002, "…its place is saved", (await stored()).place);
  await soon("it stays there when the controls hide…", async () => (await p.locator(".ytp-autohide").count()) && above(), 330);
  await wake();
  await p.waitForTimeout(400);
  check((await above()) === 330, "…and when they show", await above());
  await drag(-270, 1);
  await soon("a quick drag down works too", above, 60);
  const dropped = await places(2000);
  check(dropped.length === 1 && (await p.locator(".ytp-autohide").count()) === 1, "it stays where it's dropped, over the controls and when they hide", dropped);
  await wake();
  await soon("…and makes room for them the next time", above, 130);
  await p.mouse.move(...(await middle()));
  await p.mouse.down();
  await p.mouse.move(640, 600, { steps: 4 });
  const holding = await above();
  await p.waitForTimeout(1500);
  await p.mouse.move(640, 620);
  check((await above()) === holding - 20, "holding still while dragging changes nothing", [holding, await above()]);
  await p.mouse.up();
  await drag(900);
  await soon("it can't go so high that a word has no room", async () => (await line.boundingBox()).y > 240, true);
  for (const width of [640, 1280]) {
    await p.evaluate((w) => { document.getElementById("movie_player").style.width = `${w}px`; }, width);
    await seek(13, "友");
    await p.waitForTimeout(400);
    const cut = await cutOff(p);
    check(!cut.length, `…every word's window is inside the player at ${width} px`, cut);
    await play();
    await seek(7, "試");
  }
  check((await p.evaluate(() => reached.length)) === 0, "no drag reaches the player", await p.evaluate(() => reached));
  const other = await open(context);
  await other.p.evaluate(() => { endAd(); document.querySelector("video").play(); });
  await other.word("試").waitFor({ timeout: 15000 });
  await soon("another tab has the line at the same place", other.above, await above());
  await other.p.close();
  await save({ place: 0 });

  // The settings in fullscreen
  const icon = p.locator("#ct-box summary"), panel = p.locator("#ct-box .ct-panel");
  await wake();
  await p.waitForTimeout(300);
  check(await icon.isHidden(), "no settings button on the video while the toolbar is there");
  await p.locator(".ytp-fullscreen-button").click();
  await wake();
  await soon("in fullscreen there is one", () => icon.isVisible(), true);
  await soon("…and the line goes up above like and share", above, 180);
  await p.mouse.move(...(await middle()));
  await soon("…it goes away with the controls", () => icon.isHidden(), true);
  check((await above()) === 180, "…although the line stays up under the mouse", await above());
  await wake();
  await icon.click();
  const choose = (name, choice) => panel.getByRole("group", { name }).getByRole("button", { name: choice }).click();
  check((await panel.locator("[aria-pressed=true]").allTextContents()).join() === "N5雨友休,When I point,Show,Normal", "it opens the same settings", await panel.locator("[aria-pressed=true]").allTextContents());
  const covers = await panel.evaluate((e) => {
    const a = e.getBoundingClientRect(), hits = (b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return ["#ct-box .ct-jp", ".ytp-chrome-bottom", ".ytp-fullscreen-metadata", ".ytp-fullscreen-quick-actions"].filter((s) => hits(document.querySelector(s).getBoundingClientRect())).concat(a.right > innerWidth ? "the edge" : []);
  });
  check(!covers.length, "…and covers nothing", covers);
  await seek(1, "試");
  await choose("Which kanji", "N3");
  await choose("English line", "Always");
  await choose("Text size", "Large");
  await soon("a choice there works at once", async () => `${await word("試").textContent()} ${await p.locator("#ct-box .ct-en").isVisible()} ${await fontSize()}`, "試合 true 28");
  await soon("…and is marked", () => panel.locator("[aria-pressed=true]").allTextContents().then(String), "N3猫忙怒,Always,Show,Large");
  const { level, english, scale } = await stored();
  check(`${level} ${english} ${scale}` === "3 true 1.25" && !(await paused()), "…and saved, while the video plays on", { level, english, scale });
  await p.waitForTimeout(1800);
  check(await panel.isVisible(), "the settings stay open while the mouse is on them");
  check((await p.evaluate(() => reached.length)) === 0 && !(await p.evaluate(() => !!document.activeElement.closest("#ct-box"))), "no click there reaches the player, and the keys still do", await p.evaluate(() => reached));
  await p.mouse.move(400, 300);
  await soon("…and close when it rests elsewhere", () => icon.isHidden(), true);
  await wake();
  await soon("the button comes back…", () => icon.isVisible(), true);
  check(await panel.isHidden(), "…without them");
  await save({ level: 6 });
  await seek(13, "友");
  await soon("nothing overlaps in fullscreen, with help on every word", () => overlaps(line).then(String), "");
}

(async () => {
  const extension = path.resolve(process.env.EXTENSION ?? path.join(__dirname, ".."));
  const run = (part, name) =>
    withExtension(extension, (context) => part(context, process.argv[2])).catch((e) => check(false, `${name} ran to its end`, e.message.split("\n").slice(0, 6).join(" ")));
  await Promise.all([run(oneVideo, "one video"), run(moreVideos, "more videos"), run(placeAndFullscreen, "place and fullscreen")]);
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
