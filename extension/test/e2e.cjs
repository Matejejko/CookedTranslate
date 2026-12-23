// Checks the built extension in a real browser, on a fake YouTube page. Run it after `npm run build`.
// `node test/e2e.cjs <folder>` also saves screenshots there. EXTENSION=<folder> checks another copy, such as the unpacked ZIP.
const path = require("node:path");
const { json3, page, withExtension } = require("./fake-youtube.cjs");

const japanese = json3([
  [0, 9, "昨日は一人で映画を見に行った"],
  [9, 12, "ちょっと待ってください"],
  [12, 20, "今日は天気がとても良かったので友達と一緒に公園まで散歩してからおいしいラーメンを食べに行きました"],
  [20, 26, "目を覚ましてから洗濯物を干した。"],
  [26, 32, "朝は洗濯、昼は料理、夜は映画。"],
]);
const english = json3([
  [3, 6, "Yesterday I went"],
  [6, 9, "Yesterday I went to see a movie all by myself, because every single one of my friends was busy with work or with their families and nobody had the time to come along with me"],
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

async function oneVideo(context, shots) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const stored = () => worker.evaluate(() => chrome.storage.local.get());
  const save = (settings) => worker.evaluate((s) => chrome.storage.local.set(s), settings);
  check(context.pages().some((x) => x.url().endsWith("/about.html")), "the about page opens after installing", context.pages().map((x) => x.url()));
  const { p, line, popup, word, paused, pause, play, seek, until } = await open(context);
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
  await word("映").click();
  await button("I know this word").click();
  await button("None yet").waitFor();
  check((await stored()).known?.join() === "映画" && !("level" in (await stored())), "a mark made before is no answer", await stored());
  await play();
  await button("N5").click();
  await soon("an answer is saved…", async () => (await stored()).level, 5);
  check((await popup.isHidden()) && !(await paused()), "…and the video plays on");
  await save({ known: [] });
  await pause();

  // Reading and meaning, by themselves
  const movie = word("映"), meanings = () => p.locator("#ct-box .ct-mean").count();
  await seek(1, "映");
  await soon("映画 has its reading and meaning", () => movie.textContent(), "映画えいがmovie");
  check((await word("一人").locator("*").count()) === 0, "一人, with easy kanji, has none");
  await seek(21, "洗濯物");
  const laundry = word("洗濯物");
  check((await laundry.textContent()) === "洗濯物せんたくものlaundry", "洗濯物 is one word", await laundry.textContent());
  await save({ level: 4 });
  await soon("目を覚ます has a reading only over the hard kanji", () => word("覚").textContent(), "目を覚さましto wake up");

  // The Japanese line stays where it is
  const box = async () => JSON.stringify(await line.boundingBox());
  await seek(1, "映");
  const heights = [];
  for (const [level, help] of [[1, 0], [6, 4]]) {
    await save({ level });
    await soon(`level ${level} shows ${help} meanings`, meanings, help);
    heights.push((await line.boundingBox()).height);
  }
  check(heights[0] === heights[1], "readings and meanings don't make the line taller", heights);
  const place = await box();
  for (const [t, start] of [[4, "Yesterday I went"], [7, "Yesterday I went to see"]]) {
    await seek(t, "映");
    await until(`English of ${start.length} letters or more comes`, (s) => document.querySelector("#ct-box .ct-en").textContent.startsWith(s), start);
    check((await box()) === place, "…and the Japanese line doesn't move", [place, await box()]);
  }

  // Its size follows the player and the setting, and nothing overlaps, even with help on every word
  const fontSize = (l) => l.evaluate((e) => Math.round(parseFloat(getComputedStyle(e).fontSize)));
  const resize = (width) => p.evaluate((w) => { document.getElementById("movie_player").style.width = w && `${w}px`; }, width);
  const sizes = [];
  for (const [width, size] of [[640, 1], [854, 1], [1280, 1], [1920, 1], [640, 0.8], [640, 1.25], [1280, 1.25], [1280, 0.8]]) {
    await resize(width);
    await save({ size });
    await p.waitForFunction((z) => document.getElementById("ct-box").style.getPropertyValue("--z") === z, String(size));
    sizes.push(await fontSize(line));
    for (const [t, name, pick] of [[7, "short", "見"], [13, "long", "友"], [21, "laundry", "洗濯物"]]) {
      await seek(t, pick);
      const hits = await line.evaluate((e) => {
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
        texts.forEach((a, i) => {
          if (a.left < line.left || a.right > line.right || a.top < line.top || a.bottom > line.bottom) out.push(`${a.s} sticks out`);
          for (const b of texts.slice(i + 1))
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${a.s} over ${b.s}`);
        });
        return texts.length > 5 ? out : ["no text"];
      });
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
      const cut = await p.evaluate(() => [...document.querySelectorAll("#ct-box .ct-word")].filter((b) => {
        b.click();
        const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
        return !b.classList.contains("ct-picked") || top("#ct-box .ct-pop") < top("#movie_player");
      }).map((b) => b.textContent));
      check(!cut.length, `every word's window stays inside the player at ${width} px, size ${size}, ${name} line`, cut);
    }
  }
  check(sizes.join() === "18,19,28,42,14,23,35,23", "the text scales with the player and the setting", sizes);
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
  const menu = (name) => settings.getByLabel(name);
  const change = async (name, choice) => {
    await menu(name).selectOption({ label: choice });
    await p.bringToFront();
  };
  await soon("the settings window shows what is saved", async () => `${await menu("Kanji I can read").inputValue()} ${await menu("Text size").inputValue()}`, "6 0.8");
  await change("Meanings under words", "hide");
  await seek(1, "映");
  await soon("hidden meanings leave the readings", () => line.textContent(), "昨日きのうは一人ひとりで映画えいがを見みに行いった");
  for (const [width, size] of [[640, 0.8], [1280, 0.8], [640, 1], [1280, 1.25]]) {
    await resize(width);
    const heights = [];
    for (const level of [6, 1]) {
      await save({ level, size });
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
  await change("Meanings under words", "show");
  await soon("changing a setting closes the word, or its button could do the opposite of what it says", () => popup.isHidden(), true);
  await change("Kanji I can read", "N5");
  await seek(1, "映");
  await soon("…and back, at a new level", () => movie.textContent(), "映画えいがmovie");
  await change("Text size", "large");
  await soon("a new text size shows at once", () => fontSize(line), 35);
  const translation = p.locator("#ct-box .ct-en");
  await seek(3.2, "映");
  await play();
  await p.mouse.move(5, 5); // off the subtitles
  await soon("the English line hides while the video plays", () => translation.isHidden(), true);
  const still = await box();
  await change("English line", "always");
  await soon("…until the settings say 'always'", () => translation.isVisible(), true);
  check(!(await paused()) && (await box()) === still, "…and it doesn't move the Japanese line", [still, await box()]);
  await pause();

  // Clicking words
  const explains = async (text, ...expected) => {
    await word(text).click();
    await popup.waitFor();
    const shown = await popup.textContent();
    check((await paused()) && expected.every((e) => shown.includes(e)), `a click on ${text} pauses and shows ${expected.join(", ")}`, shown);
  };
  await seek(1, "映");
  await play();
  await explains("行っ", "見に行く【みにいく】", "to go to see");
  await explains("一", "一人【ひとり】", "one person");
  await play();
  await soon("playing closes the popup", () => popup.isHidden(), true);
  await pause();
  await seek(21, "洗濯物");
  await laundry.click({ position: { x: (await laundry.boundingBox()).width - 6, y: 40 } });
  check((await popup.textContent()).includes("洗濯物【せんたくもの】"), "a click on the end of 洗濯物 explains all of it", await popup.textContent());

  // Marks
  await seek(1, "映");
  await play();
  await movie.click();
  await button("I know this word").click();
  await soon("'I know this word' hides reading and meaning…", () => movie.textContent(), "映画");
  check(!(await paused()) && (await stored()).known.join() === "映画", "…is saved, and plays on", await stored());
  await pause();
  await seek(9.5, "ちょっと");
  await word("ちょっと").click();
  await button("Help me with this word").click();
  await soon("a kana word can get help too", () => word("ちょっと").textContent(), "ちょっとa little");

  // Nothing gets through to the player
  await seek(1, "映");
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
  check((await fontSize(other.line)) === 35 && (await other.p.locator("#ct-box.ct-english").count()) === 1, "…and uses the same settings", await fontSize(other.line));
  await p.bringToFront();
  await soon("a mark made there shows here", () => word("昨").textContent(), "昨日");
  await movie.click();
  await button("Help me with this word").click();
  await soon("'Help me with this word' brings reading and meaning back", () => movie.textContent(), "映画えいがmovie");
  const { known, unknown } = await stored();
  check(known.join() === "昨日" && unknown.join() === "ちょっと,映画", "marks made in two tabs all survive", { known, unknown });
}

async function moreVideos(context) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => chrome.storage.local.set({ level: 5 }));
  const { p, line, popup, word, play, seek, until } = await open(context);
  await p.evaluate(() => endAd());
  await play();
  await until("no question when the level is known", () => document.querySelector("#ct-box .ct-mean") && document.querySelector("#ct-box .ct-pop").hidden);

  // Meanings are there as soon as the next line is
  await p.evaluate(() => {
    window.late = [];
    let before = "";
    const look = () => {
      const now = document.querySelector("#ct-box .ct-jp");
      if (now.textContent !== before) late.push([(before = now.textContent), now.querySelectorAll(".ct-word").length]);
      requestAnimationFrame(look);
    };
    look();
  });
  await seek(8, "映");
  await until("the next line comes", () => document.querySelector("#ct-box .ct-jp").textContent.includes("待"));
  const late = await p.evaluate(() => window.late);
  check(late.length === 2 && late[1][1] > 0, "…with its words from the start", late);

  // The off switch
  const hidden = async (what) => {
    await p.waitForTimeout(2500);
    check((await line.isHidden()) && (await p.locator(".ytp-caption-window-container").isVisible()), what);
  };
  const cc = p.locator(".ytp-subtitles-button");
  await seek(1, "映");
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
  await seek(1, "映");
  await worker.evaluate(() => chrome.runtime.reload()).catch(() => {}); // the worker is gone before it can answer
  await until("after an update, the page asks to be refreshed", () => /Refresh the page/.test(document.querySelector("#ct-box .ct-pop:not([hidden])")?.textContent));
  await p.evaluate(() => { document.querySelector("video").currentTime = 21; });
  await until("…and still shows the subtitles", () => document.querySelector("#ct-box .ct-jp").textContent.includes("洗濯物"));
}

(async () => {
  const extension = path.resolve(process.env.EXTENSION ?? path.join(__dirname, ".."));
  const run = (part, name) =>
    withExtension(extension, (context) => part(context, process.argv[2])).catch((e) => check(false, `${name} ran to its end`, e.message.split("\n").slice(0, 6).join(" ")));
  await Promise.all([run(oneVideo, "one video"), run(moreVideos, "more videos")]);
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
