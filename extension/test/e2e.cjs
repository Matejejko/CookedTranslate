// Checks the built extension in a real browser, on a fake YouTube page. Run it after `npm run build`.
// `node test/e2e.cjs <folder>` also saves screenshots there. EXTENSION=<folder> checks another copy, such as the unpacked ZIP.
const path = require("node:path");
const { json3, page, withExtension } = require("./fake-youtube.cjs");

const japanese = json3([
  [0, 5, "昨日は一人で試合を見に行った"],
  [5, 9, "昨日は一人で試合を見に行った"],
  [9, 12, "ちょっと待ってください"],
  [12, 20, "今日は天気がとても良かったので友達と一緒に公園まで散歩してからおいしいラーメンを食べに行きました"],
  [20, 26, "目を覚ましてから洗濯物を干した。"],
  [26, 32, "朝は洗濯、昼は料理、夜は試合。"],
  [33, 40, "その後アメリカ人はぐっすり寝た。"],
  [40, 45, "夜中"],
  [46, 50, "原因が判\n明する"],
  [50, 57, "雨が降っています。傘を持って行きましょう。"],
  [57, 59, "わぁ田中さんとジョンさんのパノラミックビューが2つです"],
  [58, 60, "こんにちは"], // someone else, at the same time
]);
const english = json3([
  [0, 5, "Yesterday I went"],
  [5, 9, "Yesterday I went to see a match all by myself, because every single one of my friends was busy with work or with their families and nobody had the time to come along with me"],
  [12, 20, "The weather was so nice today that I walked to the park with a friend and then had some tasty ramen"],
  [50, 57, "It's raining. Let's take an umbrella."],
]);
// Automatic captions: the rows break where they're full, also inside words, and one still shows while the next is spoken.
const spoken = json3([
  [0.4, 5.2, [["皆さん", 0.4], ["こんにちは", 0.9], ["今日", 2.4], ["は", 2.7], ["駅", 2.9]]],
  [3.2, 8, [["の", 3.2], ["前", 3.4], ["の", 3.7], ["店", 3.9], ["に", 4.2], ["来て", 4.4], ["い", 4.8]]],
  [4.9, 10, [["ます", 4.9], ["とても", 6.2], ["きれい", 6.8], ["な", 7.2], ["店", 7.4]]],
  [7.7, 13, [["です", 7.7]]],
  [9, 12, [["[音楽]", 9]]],
  [14, 19, [["昨日", 14], ["駅", 14.4], ["の", 14.6], ["前", 14.7], ["で", 14.9], ["会っ", 15], ["た", 15.3], ["友達", 15.5], ["が", 15.9]]],
  [16, 22, [["もう", 16], ["少し", 16.3], ["待っ", 16.7], ["て", 17], ["ほしい", 17.1], ["と", 17.5], ["言っ", 17.6], ["て", 17.8], ["い", 17.9]]],
  [18, 24, [["た", 18], ["らしい", 18.2], ["と", 18.6], ["いう", 18.7], ["話", 19], ["だっ", 19.3], ["た", 19.5]]],
]);
const kana = json3([[0, 5, "「きのう しあいを みました」"]]); // the creator's second Japanese track
// YouTube's English for them: whole sentences, but in pieces that break anywhere, with their words spread evenly over the time.
const piece = (from, to, text) => [from, to, text.split(/(?<=\s)(?=\S)/).map((word, i, all) => [word, from + ((to - from) * i) / all.length])];
const spokenEnglish = json3([
  piece(0.4, 3.2, "Hello everyone.  Today we're"), piece(3.2, 4.9, "at the shop in front of"), piece(4.9, 7.7, "the station.  It's a very"), piece(7.7, 9, "pretty shop"),
  [9, 12, "[Music]"], piece(14, 16, ".  The friend I met yesterday in front of the station said, or"), piece(16, 18, "at least that's what my sister told me on the phone,"), piece(18, 20, "that I should wait for him a little bit longer"), [20.5, 24, "."],
]);

// Automatic captions without word times, as the founder's video had them in December 2026: full stops, and two lines in a row,
// which goes when the second line of the next one starts, or 3 s after its last word started when nobody speaks. A sound goes after 2 s.
const untimed = json3([
  [1, 8.6, "はい、こんにちは。今日は天気がとて\nもいいので、友達と二人で海まで歩い"],
  [5.8, 12.6, "て行こうと思います。風もないですね。\nじゃあ、そろそろ行きましょう。"],
  [16, 23.3, "あ、海が見えました[音楽]。写真を撮\nりましょう。本当にきれいですね。"],
  [24, 26.02, "[音楽]"],
  [28, 33, "じゃあ、またね。\n[音楽]"],
]);
const untimedEnglish = json3([ // a piece per line, and most sentences start too early
  [1, 5.8, "Hi, hello.  Today the weather's so nice"], [3.4, 8.6, "that I'm going to walk to the sea with a"], [5.8, 12.6, "friend.  There's no wind.  Well then,"], [8.6, 12.6, "let's get going."],
  [16, 23.3, "Ah, I can see the sea.  Let's take a"], [18.5, 23.3, "picture.  It's really beautiful."], [24, 26.02, "[Music]"], [28, 33, "Well then, see you."], [30.98, 33, "[Music]"],
]);

let failed = 0;
const check = (ok, what, detail = "") => {
  console.log(ok ? `ok    ${what}` : `FAIL  ${what} ${JSON.stringify(detail)}`);
  if (!ok) failed++;
};

/** A tab with this video, still in the ad, and what the checks do with it. */
async function open(context, v = "first") {
  const asked = {}; // caption requests per video
  await context.route("https://www.youtube.com/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname !== "/api/timedtext") return route.fulfill({ contentType: "text/html", body: page });
    const auto = u.searchParams.get("kind") === "asr";
    if (auto) await new Promise((done) => setTimeout(done, u.searchParams.has("tlang") ? 1500 : 800)); // a file can take a while
    const [said, saidEnglish] = u.searchParams.get("v") === "untimed" ? [untimed, untimedEnglish] : [spoken, spokenEnglish];
    const key = u.searchParams.get("v") + u.searchParams.get("lang") + (u.searchParams.get("tlang") ?? "");
    asked[key] = (asked[key] ?? 0) + 1;
    if (key === "untimedjaen" && asked[key] === 1) return route.fulfill({ status: 429, contentType: "text/html", body: "<html>Too many requests" });
    if (u.searchParams.has("tlang")) return route.fulfill({ body: auto ? saidEnglish : english });
    route.fulfill({ body: key === "firstja" && asked[key] === 1 ? "" : u.searchParams.get("lang") !== "ja" ? english : auto ? said : u.searchParams.get("name") ? kana : japanese }); // the very first answer is empty
  });
  const p = await context.newPage();
  await p.setViewportSize({ width: 1280, height: 800 });
  p.on("pageerror", (e) => check(false, "no error in the page", e.message));
  await p.goto(`https://www.youtube.com/watch?v=${v}`);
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
    heard: () => p.evaluate(() => reached), // what got through to the player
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

/** Plays an automatic video from its start, four times as fast, and compares what stands there: [seconds, line, English]. Nothing stands above the lines named in alone. */
async function plays(p, expected, alone) {
  await p.evaluate(() => { const video = document.querySelector("video"); video.pause(); video.currentTime = 0; });
  await soon("nothing stands there before the first word", () => p.locator("#ct-box .ct-jp").textContent(), "");
  await p.evaluate((last) => {
    const video = document.querySelector("video"), line = document.querySelector("#ct-box .ct-jp"), english = document.querySelector("#ct-box .ct-en");
    [video.currentTime, video.playbackRate, window.seen, window.done] = [0, 4, [], false];
    video.play();
    const look = () => {
      const [now = "", old = ""] = [...line.children].map((e) => e.textContent).reverse();
      if ([now, english.textContent, old].join() !== seen.at(-1)?.slice(1).join()) seen.push([video.currentTime, now, english.textContent, old]);
      if (video.currentTime < last + 2) requestAnimationFrame(look);
      else [video.playbackRate, window.done] = [1, true];
    };
    look();
  }, expected.at(-1)[0]);
  await p.waitForFunction(() => window.done, undefined, { timeout: 15000 });
  const all = await p.evaluate(() => window.seen), seen = all.filter(([, jp], i) => jp && jp !== all[i - 1]?.[1]);
  check(seen.map(([, jp]) => jp).join() === expected.map(([, jp]) => jp).join(), "each automatic line is one sentence or a sound, and a cut word is whole", seen);
  check(seen.every(([t], i) => t >= expected[i]?.[0] && t < expected[i][0] + 0.2), "…and comes with its first word, never before", seen);
  check(seen.map(([, , en]) => en).join() === expected.map(([, , en]) => en).join(), "…with the whole English sentence that belongs to it", seen);
  check(seen.map(([, , , old]) => old).join() === expected.map((_, i) => (alone.includes(i) ? "" : expected[i - 1][1])).join(), "the line before stays above it, but not after a pause or a sound", seen);
  const stays = all.flatMap(([t, , , old], i) => (old ? all[i + 1][0] - t : [])); // until something changes
  check(stays.length && stays.every((s) => s > 0.9 && s < 2), "…for a second", stays);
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

/** The words whose window doesn't open, doesn't fit into the player, or isn't right above the line and over its word. Clicks them all. */
const cutOff = (p) => p.evaluate(() => [...document.querySelectorAll("#ct-box .ct-word")].filter((b) => {
  b.click();
  for (const move of document.getElementById("ct-box").getAnimations({ subtree: true })) move.finish();
  const [player, pop, row, word] = [...["#movie_player", "#ct-box .ct-pop"].map((s) => document.querySelector(s)), b.closest(".ct-row"), b].map((e) => e.getBoundingClientRect());
  const off = pop.left + pop.right - word.left - word.right, edge = off > 0 ? pop.left - player.left : player.right - pop.right; // over its word, or as near as the edge lets it
  return !b.classList.contains("ct-picked") || pop.top < player.top || pop.left < player.left || pop.right > player.right || (Math.abs(off) > 3 && Math.abs(edge - 12) > 1)
    || Math.abs(row.top - pop.bottom - 6) > 1;
}).map((b) => b.textContent));

/** How much wider the air at the left of a line is than at its right, as the eye sees it: half of 。 is empty. In letters. */
const lean = (p) => p.locator("#ct-box .ct-row").last().evaluate((row) => {
  const box = row.getBoundingClientRect(), text = row.firstChild, size = parseFloat(getComputedStyle(row).fontSize), said = text.textContent;
  // from the first letter to the last, without the air that a wide meaning needs beside them
  const nodes = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest(".ct-mean, rt") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)), all = [];
  while (nodes.nextNode()) { const r = document.createRange(); r.selectNode(nodes.currentNode); all.push((nodes.currentNode.parentElement.closest(".ct-help, ruby") ?? r).getBoundingClientRect()); }
  const letters = [all[0], all.at(-1)];
  return Math.round(((letters[0].left - box.left + (/^「/.test(said) ? size / 2 : 0)) - (box.right - letters[1].right + (/[。、」]$/.test(said) ? size / 2 : 0))) / size * 10) / 10;
});

/** Which letters or meanings of the line lie over each other or outside their box, and which letters are too small to read. */
const overlaps = (line) => line.evaluate((e) => {
  const out = [], nodes = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  const texts = []; // where the letters are: their line box without the air above and below
  while (nodes.nextNode()) {
    const n = nodes.currentNode, r = document.createRange(), size = parseFloat(getComputedStyle(n.parentElement).fontSize);
    if (size < 9) out.push(`${n.data} is too small to read`);
    r.selectNode(n);
    for (const b of r.getClientRects()) {
      const air = (b.height - size) / 2;
      const edge = n.parentElement.tagName === "RUBY" ? Math.max(0, b.width - n.data.length * size) / 2 : 0; // a kanji's box is as wide as its reading
      texts.push({ s: n.data, box: n.parentElement.closest(".ct-row").getBoundingClientRect(), left: b.left + edge, right: b.right - edge, top: b.top + air, bottom: b.bottom - air });
    }
  }
  const means = [...e.querySelectorAll(".ct-mean")].map((m) => ({ s: `(${m.textContent})`, box: m.closest(".ct-row").getBoundingClientRect(), ...m.getBoundingClientRect().toJSON() })); // with the gap beside them
  for (const list of [texts, means]) list.forEach((a, i) => {
    if (a.box.left - a.left > 1 || a.right - a.box.right > 1 || a.box.top - a.top > 1 || a.bottom - a.box.bottom > 1) out.push(`${a.s} sticks out`);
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
  await soon("試合 has its reading and meaning", () => match.textContent(), "試合しあいmatch, game");
  check((await word("昨").textContent()) === "昨日きのう", "昨日, an easy word with a harder kanji, has only its reading", await word("昨").textContent());
  check((await word("一人").textContent()) === "一人", "一人, with easy kanji, has none");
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
  const text = async () => Object.values(await p.locator("#ct-box .ct-row > span").boundingBox()), same = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1);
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
  let before;
  for (const [width, size] of [[640, 1], [854, 1], [1280, 1], [1920, 1], [640, 0.8], [640, 1.25], [1280, 1.25], [1280, 0.8]]) {
    await resize(width);
    await save({ scale: size });
    await p.waitForFunction((z) => document.getElementById("ct-box").style.getPropertyValue("--z") === z, String(size));
    sizes.push(await fontSize());
    for (const [t, name, pick, rows = 1] of [[7, "short", "見"], [13, "long", "友"], [21, "laundry", "洗濯物"], [39, "sleepy", "ぐっすり"], [40.2, "second", "夜", 2], [42, "one-word", "夜"]]) {
      await seek(t, pick);
      await p.waitForFunction((n) => { // and none of them moves
        const jp = document.querySelector("#ct-box .ct-jp");
        return jp.children.length === n && !jp.getAnimations({ subtree: true }).length;
      }, rows);
      const box = Object.values(await p.locator("#ct-box .ct-row > span").last().boundingBox());
      if (name === "one-word") check(same(box, before), `the line doesn't move when the one above it goes, at ${width} px, size ${size}`, [before, box]);
      before = box;
      const hits = await overlaps(line);
      check(!hits.length, `nothing overlaps at ${width} px, size ${size}, ${name} line`, hits);
      if ((await line.locator(".ct-row").last().boundingBox()).height < 2 * (await fontSize()) * 1.8) check((await lean(p)) === 0, `the ${name} line looks centred at ${width} px, size ${size}`, await lean(p));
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
  // Centring must not push a line that just fits into a second row
  await seek(21, "洗濯物"); // ends with 。
  await save({ scale: 1.25 });
  const pushed = await p.evaluate(async () => {
    const out = [], heights = [], player = document.getElementById("movie_player");
    for (let w = 560; w > 340; w -= 4) {
      player.style.width = `${w}px`;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const row = document.querySelector("#ct-box .ct-row:last-child"), high = row.offsetHeight, { paddingLeft, paddingRight, width } = row.style;
      row.style.padding = row.style.width = "";
      heights.push(row.offsetHeight);
      if (high > row.offsetHeight) out.push(w);
      Object.assign(row.style, { paddingLeft, paddingRight, width });
    }
    return { out, rows: new Set(heights).size };
  });
  check(!pushed.out.length && pushed.rows > 1, "a line that just fits into one row stays in it", pushed);
  await save({ scale: 0.8 });
  await seek(13, "友");
  await resize(640);
  await soon("a line that is there when the player shrinks makes room again", () => overlaps(line).then(String), "");
  const wide = await p.locator("#ct-box .ct-row").evaluate((row) => {
    const rows = {}, english = document.querySelector("#ct-box .ct-en");
    english.style.display = "none"; // else the box is as wide as that
    const width = row.offsetWidth;
    english.style.display = "";
    for (const r of row.firstChild.getClientRects()) rows[Math.round(r.bottom)] = [Math.min(r.left, rows[Math.round(r.bottom)]?.[0] ?? 1e9), Math.max(r.right, rows[Math.round(r.bottom)]?.[1] ?? 0)];
    return [width, ...Object.values(rows).map(([a, b]) => Math.round(b - a))];
  });
  check(wide.length > 2 && Math.min(...wide.slice(1)) > 0.6 * Math.max(...wide.slice(1)), "its rows are about as long as each other: no letter stands alone", wide);
  check(Math.abs(wide[0] - 28 - Math.max(...wide.slice(1))) < 3, "…and the box is as wide as they are", wide);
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
  await soon("the settings window shows what is saved, and else what is normal", chosen, "None yetあいう,When I point,Show,Small,Plays on");
  const focus = (page) => page.evaluate(() => `${document.activeElement.className} ${getComputedStyle(document.activeElement).outlineStyle}`);
  await settings.keyboard.press("Tab");
  check((await focus(settings)) === "ct-choice solid", "the keyboard's place shows there", await focus(settings));
  await p.bringToFront();
  await p.locator("#movie_player").focus();
  for (let i = 0; i < 4; i++) await p.keyboard.press("Tab"); // YouTube's three buttons, then the first word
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
  await soon("…and back, at a new level", () => match.textContent(), "試合しあいmatch, game");
  await change("Text size", "Large");
  await soon("a new text size shows at once", fontSize, 28);
  await soon("…and in the settings window", chosen, "N5雨友休,When I point,Show,Large,Plays on");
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
  await soon("a kana word can get help too", () => word("ちょっと").textContent(), "ちょっとa little; hey, wait");
  await seek(34, "その後");
  await explains("アメリカ人", "アメリカ人 アメリカじん");
  await explains("その後", "その後 そのごafter that");
  await seek(58, "ジョン");
  await explains("田中", "田中 たなか", "Probably a family name.");
  await explains("ジョン", "Probably a name.", "jeon");
  check(!(await button("Help me with this word").count()), "…and offers no help, as nothing would show", await popup.textContent());
  check((await line.innerText()).includes("わぁ") && !(await word("わぁ").count()), "a sound that's in no dictionary has no dots and no window");
  await explains("ビュー", "view", "JMdict"); // the end of パノラミックビュー
  await explains("パノラミック", "panoramic", "UniDic");
  await explains("2つ", "２つ ふたつ", "two");
  await button("Help me with this word").click();
  await soon("a number can get help, too", () => word("2").textContent(), "2ふたつtwo");

  // Nothing gets through to the player
  await seek(1, "試");
  await word("行っ").dblclick();
  await popup.click();
  await line.click({ position: { x: 3, y: 3 } });
  await word("行っ").press("k");
  check((await p.evaluate(() => reached.length)) === 0, "no click, double-click or key in the overlay reaches the player", await p.evaluate(() => reached));
  await popup.waitFor({ state: "hidden" }).catch(() => {}); // k is no key of ours, and the word was clicked twice
  await p.locator("#movie_player").click({ position: { x: 200, y: 60 } });
  await p.locator("#movie_player").click({ position: { x: 200, y: 60 } });
  check((await p.evaluate(() => reached.length)) > 0, "…but a click on the picture above it does");
  await pause();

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
  await soon("'Help me with this word' brings reading and meaning back", () => match.textContent(), "試合しあいmatch, game");
  const { known, unknown } = await stored();
  check(known.join() === "昨日" && unknown.join() === "ちょっと,２つ,試合", "marks made in two tabs all survive", { known, unknown });
}

async function moreVideos(context) {
  const { worker, save } = await storage(context);
  await save({ level: 5 });
  const { p, line, popup, word, play, pause, seek, until, above, fontSize } = await open(context);
  await p.evaluate(() => endAd());
  await play();
  await until("no question when the level is known", () => document.querySelector("#ct-box .ct-mean") && document.querySelector("#ct-box .ct-pop").hidden);

  // Meanings are there as soon as the next line is
  await p.evaluate(() => { document.querySelector("video").currentTime = 7.5; });
  await p.waitForTimeout(500);
  await p.evaluate(() => {
    window.late = [];
    let before = "";
    const look = () => {
      const now = document.querySelector("#ct-box .ct-jp").lastChild, top = (e) => e.getBoundingClientRect().top;
      if (now && now.textContent !== before) late.push([(before = now.textContent), now.querySelectorAll(".ct-word").length, now.getAnimations({ subtree: true }).length, Math.round(top(now) - top(now.parentNode.firstChild))]);
      requestAnimationFrame(look);
    };
    look();
  });
  await until("the next line comes", () => document.querySelector("#ct-box .ct-jp").textContent.includes("待"));
  const late = await p.evaluate(() => window.late);
  check(late.length === 2 && late[1][1] > 0, "…with its words from the start", late);
  check(late[1]?.[2] === 1 && late[1][3] < 40, "…and fades in, while the one before glides up from there", late); // a row is 57 px high
  await save({ level: 6 });
  await until("more help comes to the same line", () => window.late.length === 3);
  check((await p.evaluate(() => window.late[2]))?.[2] === 0, "…which doesn't fade in again", await p.evaluate(() => window.late));
  await p.emulateMedia({ reducedMotion: "reduce" });
  await seek(9.2, "待");
  await seek(12.2, "友");
  check((await p.evaluate(() => window.late.at(-1)))[3] > 50, "nothing glides for people who don't want that", await p.evaluate(() => window.late.slice(-2)));
  await p.emulateMedia({ reducedMotion: null });

  // Two captions at the same time
  const bright = () => p.locator("#ct-box .ct-row > span").evaluateAll((all) => all.map((e) => `${e.textContent.slice(0, 2)} ${getComputedStyle(e).opacity}`).join());
  await pause();
  await seek(58.2, "こんにちは");
  await soon("two captions at the same time are both there with their words, also right after a jump", () => p.locator("#ct-box .ct-jp > :first-child .ct-word").count(), 7);
  const pair = await p.evaluate(() => window.late.filter(([text]) => text.startsWith("こん")));
  check(pair[0][3] > 50, "…in their places at once: the first one wasn't below", pair);
  await p.waitForTimeout(300);
  check((await bright()) === "わぁ 1,こん 1", "…and both bright", await bright());
  await seek(59.5, "こんにちは");
  await soon("…and the first one gets paler when it's over", bright, "わぁ 0.6,こん 1");
  await p.evaluate(() => {
    const row = () => document.querySelector("#ct-box .ct-row").firstChild, before = row();
    const look = () => { if (row() !== before) (window.drawn ??= []).push(+getComputedStyle(row()).opacity); if (!(window.drawn?.length > 9)) requestAnimationFrame(look); };
    look();
  });
  await save({ level: 5 });
  await until("both are drawn again with less help", () => window.drawn?.length > 9);
  check((await p.evaluate(() => Math.max(...window.drawn))) === 0.6, "…without a flash of the pale one", await p.evaluate(() => window.drawn));
  await save({ level: 6 });
  await seek(1, "試");
  await play();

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

  // An ad in the middle of the video
  await p.evaluate(() => pick(".ja"));
  await until("(subtitles on)", () => document.querySelector("#ct-box:not([hidden])"));
  const flashes = await p.evaluate(async () => {
    const player = document.getElementById("movie_player"), box = document.getElementById("ct-box");
    let seen = 0;
    for (let i = 0; i < 4; i++) {
      player.classList.add("ad-showing");
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
      if (!box.hidden) seen++;
      player.classList.remove("ad-showing");
      await new Promise((done) => setTimeout(done, 700));
    }
    return seen;
  });
  check(!flashes, "an ad hides the subtitles at once", flashes);
  await until("…until it's over", () => document.querySelector("#ct-box:not([hidden])"));

  // Other videos
  await p.evaluate(() => open_("second", "/live/second?si=x"));
  await until("the next one, a recorded live stream, starts by itself, with the subtitles its creator made", () => picks.at(-1) === ".ja" && document.querySelector("#ct-box:not([hidden]) .ct-word"));
  await p.evaluate(() => {
    const video = document.querySelector("video");
    video.pause();
    video.currentTime = 1;
    pick("a.ja");
  });
  await until("the viewer can change to the automatic subtitles", () => document.querySelector("#ct-box .ct-word")?.textContent.startsWith("皆"));
  await word("皆").click();
  await until("…whose English comes later", () => document.querySelector("#ct-box .ct-en").textContent === "Hello everyone.");
  check(await popup.isVisible(), "…and doesn't close a word's window");
  await p.evaluate(() => pick(".ja"));
  await until("…and back, although YouTube doesn't load those again", () => document.querySelector("#ct-box .ct-jp").textContent.includes("試"));
  await soon("…with their own English", () => p.locator("#ct-box .ct-en").textContent(), "Yesterday I went");
  await p.evaluate(() => pick(".ja.kana"));
  await until("the creator's second Japanese subtitles are others", () => document.querySelector("#ct-box .ct-jp").textContent.includes("みました"));
  await soon("…and look centred between 「 and 」", () => lean(p), 0);
  await p.evaluate(() => pick(".ja"));
  await until("…also on the way back", () => document.querySelector("#ct-box .ct-jp").textContent.includes("試"));
  await p.evaluate(() => {
    const player = document.getElementById("movie_player"), { getPlayerResponse } = player;
    player.getPlayerResponse = () => ({ ...getPlayerResponse(), captions: undefined });
    pick("a.ja");
    window.listAgain = () => (player.getPlayerResponse = getPlayerResponse);
  });
  await until("automatic subtitles are told apart even if YouTube's list is gone", () => document.querySelector("#ct-box .ct-jp").textContent.startsWith("皆"));
  await p.evaluate(() => (listAgain(), pick(".ja")));
  await until("…and the creator's too", () => document.querySelector("#ct-box .ct-jp").textContent.includes("試"));
  await p.evaluate(() => {
    const player = document.getElementById("movie_player");
    window.kept = player.getPlayerResponse;
    player.getPlayerResponse = () => ({ videoDetails: { videoId: "another" } });
  });
  await soon("while the player has another video, there are no subtitles…", () => line.isHidden(), true);
  await until("…but not for ever, or a change at YouTube could switch them off", () => document.querySelector("#ct-box:not([hidden])"));
  const seen = await p.evaluate(async () => {
    document.getElementById("movie_player").getPlayerResponse = window.kept;
    document.querySelector("video").currentTime = 41; // 夜中 in both videos
    open_("first");
    const seen = new Set(), box = document.getElementById("ct-box");
    for (let frame = 0; frame < 90; frame++) {
      await new Promise(requestAnimationFrame);
      if (frame > 1 && !box.hidden) seen.add(box.querySelector(".ct-jp").textContent);
    }
    return [...seen];
  });
  check(!seen.some((x) => x.includes("夜")), "back at a video, no line shows for the time where the other one was", seen);
  await until("…and its subtitles start again", () => picks.at(-1) === ".ja" && document.querySelector("#ct-box:not([hidden])"));
  await p.evaluate(() => {
    open_("auto", "/clip/Ugkx1");
    window.wrong = 0;
    const look = () => {
      if (document.querySelector("[data-ct-video=auto] #ct-box:not([hidden]) .ct-jp")?.textContent.includes("試")) wrong++;
      if (!document.querySelector("[data-ct-video=foreign]")) requestAnimationFrame(look);
    };
    look();
  });
  await until("a clip starts by itself, although its address doesn't name the video", () => picks.at(-1) === "a.ja" && document.querySelector("#ct-box:not([hidden]) .ct-word"));
  check(!(await p.evaluate(() => wrong)), "…and never shows a line of the video before", await p.evaluate(() => wrong));
  await p.evaluate(() => open_("foreign"));
  await p.waitForTimeout(4000);
  check((await p.evaluate(() => picks.length)) === 0 && (await line.isHidden()), "an English video is left alone");
  await p.evaluate(() => open_("first"));
  await p.waitForTimeout(4500);
  check((await p.evaluate(() => picks.join())) === ".ja" && (await line.isVisible()), "going back to a video picks its subtitles once", await p.evaluate(() => picks));

  // Chrome updates the extension while the page is open
  await seek(21, "洗濯物"); // words that were looked up before keep their help
  await seek(1, "試");
  await worker.evaluate(() => chrome.runtime.reload()).catch(() => {}); // the worker is gone before it can answer
  await until("after an update, the page asks to be refreshed", () => /Refresh the page/.test(document.querySelector("#ct-box .ct-pop:not([hidden])")?.textContent));
  await p.evaluate(() => { document.querySelector("video").currentTime = 21; });
  await until("…and still shows the subtitles", () => document.querySelector("#ct-box .ct-jp").textContent.includes("洗濯物"));
  check((await fontSize()) === 23, "…in their own look", await fontSize());
  for (const [t, rows] of [[39, "その後アメリカ人はぐっすり寝た。"], [40.2, "その後アメリカ人はぐっすり寝た。,夜中"], [42, "夜中"]]) {
    await p.evaluate((t) => { document.querySelector("video").currentTime = t; }, t);
    await soon("…also of lines that the dictionary never saw, one or two at a time", () => p.locator("#ct-box .ct-row > span").allTextContents().then(String), rows);
  }
  await p.evaluate(() => { document.querySelector("video").currentTime = 21; });
  const { x, y } = await word("洗濯物").boundingBox(), before = await above();
  await p.mouse.move(x + 9, y + 30);
  await p.mouse.down();
  await p.mouse.move(x + 9, y - 70, { steps: 3 });
  await p.mouse.up();
  await soon("…which can still be dragged", above, before + 100);
}

async function sentenceBySentence(context) {
  const { save } = await storage(context);
  await save({ waits: true });
  const { p, line, popup, word, paused, pause, play, seek, until, heard } = await open(context, "auto");
  const log = [];
  p.on("console", (m) => log.push(m.text()));
  await p.evaluate(() => endAd());
  await play();

  // The question at the first start pauses the video, and the mouse doesn't start it
  await popup.getByRole("button", { name: "N5" }).waitFor();
  const middle = async () => {
    const { x, y, width, height } = await line.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const away = () => p.mouse.move(300 + Math.random() * 20, 200);
  await soon("the English comes to the line on screen, although its file is late", () => p.locator("#ct-box .ct-en").textContent(), "Hello everyone.");
  await p.mouse.move(...(await middle()), { steps: 3 });
  await p.waitForTimeout(400);
  await away();
  await p.waitForTimeout(300);
  check(await paused(), "the first question keeps the video paused, whatever the mouse does");
  await popup.getByRole("button", { name: "N5" }).click();
  check(log.some((x) => x.includes("ja captions: 8 lines, automatic, with word times")), "the console says whether YouTube sent a time per word", log);

  // One sentence at a time. An automatic track says when each word is spoken. A long sentence takes two lines, with the same English.
  const said = "The friend I met yesterday in front of the station said,", friend = `${said} or at least that's what my sister told me on the phone, that I should wait for him a little bit longer.`;
  const expected = [
    [0.4, "皆さんこんにちは", "Hello everyone."], [2.4, "今日は駅の前の店に来ています", "Today we're at the shop in front of the station."],
    [6.2, "とてもきれいな店です", "It's a very pretty shop."], [9, "[音楽]", "[Music]"], [14, "昨日駅の前で会った友達が", friend], [16, "もう少し待ってほしいと言っていたらしいという話だった", friend],
  ];
  await save({ level: 1, english: true }); // without readings and meanings, what stands there is what is said
  await plays(p, expected, [0, 4]);

  // Two rows of English at most. In a small player a line shows its own part of the long sentence, as soon as the size changes.
  const english = p.locator("#ct-box .ct-en");
  const resize = (width) => english.evaluate(async (e, width) => {
    document.getElementById("movie_player").style.width = width;
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    return [e.textContent, Math.round((e.clientHeight - 4) / 1.4 / parseFloat(getComputedStyle(e).fontSize))];
  }, width);
  await save({ english: false, scale: 1.25 });
  await resize("480px");
  await p.mouse.move(900, 600);
  await seek(14.2, "友達");
  await soon("the English is hidden while the video plays", () => english.isHidden(), true);
  await pause();
  const rows = [];
  for (let width = 480; width <= 1280; width += 40) rows.push(await resize(`${width}px`));
  check(String(rows[0]) === `${said},2` && String(rows.at(-1)) === `${friend},2`, "a small player shows a line's own part of a long sentence, a big one all of it", rows);
  check(rows.every(([, n]) => n <= 2), "…and it never needs a third row", rows);
  check((await resize("700px"))[0] === said, "large text takes more room", await resize("700px"));
  await save({ english: true, scale: 1 });
  await soon("…and normal text less", () => english.textContent(), friend);
  check(String(await resize("")) === `${friend},1`, "in a big player it needs one row", await resize(""));
  await play();
  await seek(19, "話");

  // Should YouTube rename what page-hook asks for
  await p.evaluate(() => {
    const player = document.getElementById("movie_player"), { getOption } = player;
    player.getOption = undefined;
    setTimeout(() => (player.getOption = getOption), 1500);
  });
  await p.waitForTimeout(1000);
  check(await line.isVisible(), "the line stays even when nobody can tell which subtitles are on");
  await p.waitForTimeout(700);

  // A creator's caption with two sentences
  await p.evaluate(() => { open_("first"); document.querySelector("video").currentTime = 1; });
  await word("試").waitFor({ timeout: 15000 });
  await pause();
  const at = async (t) => {
    await p.evaluate((t) => { document.querySelector("video").currentTime = t; }, t);
    await p.waitForTimeout(200);
    return p.evaluate(() => [".ct-jp", ".ct-en"].map((s) => document.querySelector(`#ct-box ${s}`).textContent).join(" "));
  };
  check((await at(51)) === "雨が降っています。 It's raining.", "a creator's caption with two sentences shows the first…", await at(51));
  check((await at(54)) === "傘を持って行きましょう。 Let's take an umbrella.", "…and then the second", await at(54));
  await save({ english: false });

  // The video waits while the mouse rests on the line
  const time = () => p.evaluate(() => document.querySelector("video").currentTime);
  /** Whether the video pauses at some moment while this happens. */
  const pauses = async (work) => {
    await p.evaluate(() => { window.stops = 0; document.querySelector("video").onpause = () => window.stops++; });
    await work();
    return p.evaluate(() => window.stops > 0);
  };
  await seek(1, "試");
  await play();
  await away();
  await p.waitForTimeout(500);
  const [x, y] = await middle();
  check(!(await pauses(async () => {
    await p.mouse.move(x, y - 50);
    await p.mouse.move(x, y + 60, { steps: 4 });
    await p.waitForTimeout(500);
  })), "the mouse can cross the line on its way to the controls");
  await p.mouse.move(x, y);
  await soon("the video waits while it rests there", paused, true);
  await p.waitForTimeout(500);
  await p.mouse.move(x + 30, y, { steps: 3 });
  check(await paused(), "…as long as it does");
  await away();
  await soon("…and plays on when it leaves", paused, false);
  await p.mouse.move(x, y);
  await soon("it waits again the next time", paused, true);
  await word("試").click();
  await popup.waitFor();
  await p.mouse.move(...(await popup.boundingBox().then((b) => [b.x + 20, b.y + 20])));
  await p.waitForTimeout(300);
  check((await paused()) && (await popup.isVisible()), "a word's window keeps it waiting, with the mouse in the window too");
  await p.mouse.move(x, y);
  await p.waitForTimeout(400);
  await p.keyboard.press("Escape");
  await soon("Esc closes the window…", () => popup.isHidden(), true);
  await p.waitForTimeout(300);
  check(await paused(), "…but the video waits on: the mouse is still there");
  await away();
  await soon("…until it leaves", paused, false);
  await pause();
  await p.mouse.move(x, y);
  await p.waitForTimeout(400);
  await away();
  await p.waitForTimeout(300);
  check(await paused(), "a video the viewer has paused stays paused");
  await play();
  await seek(1, "試");
  await p.mouse.move(640, 660); // where the line rests when the controls are gone
  check(!(await pauses(() => p.waitForTimeout(2500))) && (await p.evaluate(() => !!document.elementFromPoint(640, 660).closest(".ct-wrap"))), "a line that sinks under a resting mouse doesn't stop the video");

  // Hearing a sentence again
  const again = p.locator("#ct-box .ct-again");
  const from = async (what, start) => {
    const t = await time();
    check(t >= start && t < start + 0.6 && !(await paused()), what, { t, start, paused: await paused() });
  };
  await away();
  await seek(7, "試");
  check(await again.isHidden(), "↺ isn't there…");
  await p.waitForTimeout(400);
  await p.mouse.move(...(await middle()));
  await soon("…until the mouse is on the line", () => again.isVisible(), true);
  await soon("(the video waits again)", paused, true);
  const spot = await again.boundingBox(), player = await p.locator("#movie_player").boundingBox();
  check(spot.x + spot.width < player.x + player.width, "↺ is inside the player", spot);
  check(!(await pauses(async () => {
    const [x, y] = await middle();
    for (let i = 0; i <= 1; i += 0.04) { // slowly, or a gap on the way would be skipped
      await p.mouse.move(x + (spot.x + spot.width / 2 - x) * i, y);
      await p.waitForTimeout(20);
    }
  })) && (await paused()), "the mouse can go there without leaving the line");
  await again.click();
  await from("↺ plays the sentence again", 5);
  await p.mouse.move(spot.x + spot.width / 2 + 3, spot.y + spot.height / 2 + 3); // no hand lies perfectly still
  await p.waitForTimeout(700);
  check(!(await paused()), "…and the mouse there doesn't stop it at once");
  await away();
  await seek(11, "ちょっと");
  await p.keyboard.press("s");
  await from("S does the same", 9);
  await p.waitForTimeout(400);
  check(!(await pauses(async () => {
    await p.mouse.move(...(await middle()));
    await p.keyboard.press("s");
    await p.waitForTimeout(600);
  })), "…also right after the mouse has come to the line");
  await away();
  await seek(11, "ちょっと");
  await pause();
  await p.keyboard.press("a");
  await from("A goes one sentence back, and plays", 5);
  await p.keyboard.press("d");
  await from("D goes one forward", 9);
  for (let i = 0; i < 3; i++) await p.keyboard.down("a"); // held: Chrome repeats it
  await p.keyboard.up("a");
  await from("a held key counts once", 5);
  await seek(11, "ちょっと");
  await word("ちょっと").click();
  await popup.waitFor();
  await p.keyboard.press("S");
  await from("S (with caps lock too) closes a word's window", 9);
  await soon("…", () => popup.isHidden(), true);
  await seek(11, "ちょっと");
  await p.evaluate(() => { reached.length = 0; });
  await p.locator("#movie_player").focus();
  await p.keyboard.press("s");
  check(!(await heard()).length, "YouTube doesn't hear these keys", await heard());
  for (const key of ["Control+s", "Shift+D", "k", "Escape"]) await p.keyboard.press(key);
  check((await heard()).filter((x) => x === "keydown").length === 6, "…but all others", await heard()); // Control and Shift count too
  for (const field of ["#search", "#comment"]) {
    await seek(11, "ちょっと");
    await pause();
    const t = await time();
    await p.locator(field).click();
    await p.keyboard.type("sad");
    check((await time()) === t && /sad/.test(await p.locator(field).evaluate((e) => e.value ?? e.textContent)), `typing in ${field} is just typing`, await time());
  }
  await p.locator("#movie_player").focus();
  await p.locator(".ytp-subtitles-button").click();
  await soon("(subtitles off)", () => line.isHidden(), true);
  const still = await time();
  await p.keyboard.press("s");
  check((await time()) === still, "without our subtitles the keys do nothing", [still, await time()]);
  await p.locator(".ytp-subtitles-button").click();
  await soon("(subtitles on)", () => line.isVisible(), true);

  // Closing a window with a click on the picture
  await save({ waits: false });
  await seek(1, "試");
  await play();
  await p.mouse.move(...(await middle()));
  await p.waitForTimeout(600);
  check(!(await paused()), "without the setting the video plays on under the mouse");
  const picture = { position: { x: 200, y: 60 } };
  await word("試").click();
  await popup.waitFor();
  const soft = await p.evaluate(() => document.querySelector("#ct-box .ct-pop").getAnimations().length);
  await p.evaluate(() => { reached.length = 0; });
  await p.locator("video").click(picture);
  await soon("a click on the picture closes a word's window", () => popup.isHidden(), true);
  await soon("…plays on, because the window had stopped it", paused, false);
  check(!(await heard()).length, "…and does nothing else", await heard());
  await p.locator("video").click(picture);
  await soon("the next click is YouTube's again", paused, true);
  await word("試").click();
  await popup.waitFor();
  await p.locator("video").click(picture);
  await p.waitForTimeout(300);
  check((await popup.isHidden()) && (await paused()), "a video that was paused before stays paused");
  await word("試").click();
  await p.locator(".ytp-subtitles-button").click();
  await soon("YouTube's own buttons work at the first click", () => line.isHidden(), true);
  await p.locator(".ytp-subtitles-button").click();
  await soon("(subtitles on)", () => line.isVisible(), true);

  // The settings on the video
  const icon = p.locator("#ct-box summary"), panel = p.locator("#ct-box .ct-panel");
  await icon.click();
  check((await panel.isVisible()) && (await panel.evaluate((e) => e.getAnimations().length)) + soft >= 1, "the windows come in softly", soft);
  await p.locator("video").click(picture);
  await soon("a click on the picture closes the settings too", () => panel.isHidden(), true);
  check(await paused(), "…and nothing else");
  await icon.click();
  await p.keyboard.press("Escape");
  await soon("…and so does Esc", () => panel.isHidden(), true);
  for (const width of [427, 640, 854]) {
    await p.evaluate((w) => { document.getElementById("movie_player").style.width = `${w}px`; }, width);
    await icon.click();
    const last = panel.getByRole("button", { name: "Waits when I point" });
    await last.scrollIntoViewIfNeeded();
    const out = await p.evaluate(() => {
      const [a, b, c] = ["#ct-box .ct-panel", "#movie_player", "#ct-box .ct-panel fieldset:last-child"].map((s) => document.querySelector(s).getBoundingClientRect());
      return [a.left < b.left, a.right > b.right, a.bottom > b.bottom, c.bottom > a.bottom, a.height < 90];
    });
    check(!out.includes(true), `the settings fit into a player of ${width} px, or scroll`, out);
    await icon.click();
  }
  await p.evaluate(() => { document.getElementById("movie_player").style.width = ""; });
  await p.evaluate(() => minimize());
  await soon("the miniplayer has neither subtitles nor settings", async () => (await line.isHidden()) && (await icon.isHidden()), true);
}

async function withoutWordTimes(context) {
  const { save } = await storage(context);
  await save({ level: 1, english: true });
  const { p, line, word, pause, seek, paused, until } = await open(context, "untimed");
  const log = [];
  p.on("console", (m) => log.push(m.text()));
  await p.evaluate(() => endAd());
  await p.evaluate(() => document.querySelector("video").play());
  await until("a video without word times starts by itself, and its English comes although YouTube refused it at first", () => document.querySelector("#ct-box .ct-en")?.textContent);
  check(log.some((x) => x.includes("ja captions: 9 lines, automatic, without word times")), "the console says that YouTube sent no word times", log);
  const weather = "Today the weather's so nice that I'm going to walk to the sea with a friend.";
  await plays(p, [
    [1, "はい、こんにちは。", "Hi, hello."], [2.27, "今日は天気がとてもいいので、友達と", weather], [4.67, "二人で海まで歩いて行こうと思います。", weather],
    [7.35, "風もないですね。", "There's no wind."], [8.6, "じゃあ、そろそろ行きましょう。", "Well then, let's get going."], // it stands in the middle of a row
    [16, "あ、海が見えました。", "Ah, I can see the sea."], [17.41, "[音楽]写真を撮りましょう。", "Let's take a picture."], [19.38, "本当にきれいですね。", "It's really beautiful."],
    [24, "[音楽]", "[Music]"], [28, "じゃあ、またね。", "Well then, see you."], [30.98, "[音楽]", "[Music]"],
  ], [0, 5, 9]);
  await seek(10, "そろそろ");
  await p.evaluate(() => { document.querySelector("video").pause(); });
  await p.keyboard.press("s");
  const t = await p.evaluate(() => document.querySelector("video").currentTime);
  check(t >= 8.6 && t < 8.9 && !(await paused()), "S goes to where the sentence really starts", t);
  await p.waitForTimeout(200);
  check((await line.textContent()) === "じゃあ、そろそろ行きましょう。", "…and shows just that one, not the line before again", await line.textContent());

  // Two rows, with help on their words
  await pause();
  await save({ level: 6 });
  const rows = p.locator("#ct-box .ct-row > span"), place = async () => Object.values(await rows.last().boundingBox());
  for (const width of [640, 1280]) {
    await p.evaluate((w) => { document.getElementById("movie_player").style.width = `${w}px`; }, width);
    await seek(1.5, "こんにちは");
    await seek(2.8, "友達");
    await word("友達").locator(".ct-mean").waitFor();
    await soon(`two rows don't overlap at ${width} px`, async () => `${await rows.count()} ${await overlaps(line)}`, "2 ");
    await p.waitForTimeout(400); // the line may still glide to its place in the new width
    const before = await place(), box = Object.values(await p.locator("#ct-box .ct-row").last().boundingBox());
    await rows.last().evaluate((e) => { e.kept = true; });
    await seek(4, "友達");
    await soon("a second later there's one", () => rows.count(), 1);
    const after = await place();
    check(after.every((n, i) => Math.abs(n - before[i]) < 1), "…and it hasn't moved, nor had holes", [before, after]);
    const boxAfter = Object.values(await p.locator("#ct-box .ct-row").last().boundingBox());
    check(boxAfter.every((n, i) => Math.abs(n - box[i]) < 1), "…nor its box", [box, boxAfter]);
    check(await rows.last().evaluate((e) => e.kept), "…nor was it drawn again, or a click on it could get lost");
    await seek(1.5, "こんにちは");
    await seek(2.8, "友達");
    await soon("(two rows)", () => rows.count(), 2);
    const gap = await p.evaluate(() => {
      const { left, width, bottom } = document.querySelector("#ct-box .ct-row").getBoundingClientRect();
      return !!document.elementFromPoint(left + width / 2, bottom - 1).closest(".ct-wrap");
    });
    check(gap, "between them the mouse is still on the lines");
    const cut = await cutOff(p);
    check(!cut.length, "…and the words of both open their window, inside the player", cut);
  }
}

/** The light mark, and the window that opens when the mouse rests on such a word. */
async function pointing(context) {
  const { stored, save } = await storage(context);
  await save({ level: 5 });
  const { p, line, popup, word, paused, seek } = await open(context);
  await p.evaluate(() => { endAd(); const video = document.querySelector("video"); video.playbackRate = 0.1; return video.play(); }); // it plays, but the line stays
  await seek(1, "試");
  const dots = () => p.locator("#ct-box .ct-dots").evaluateAll((all) => all.map((e) => `${e.closest(".ct-word") ? "" : "not a word: "}${e.textContent.slice(0, 2)}`).join());
  const helped = () => p.locator("#ct-box .ct-word:has(rt)").evaluateAll((all) => all.map((b) => b.textContent.slice(0, 2)).join());
  const away = () => p.mouse.move(300, 200), wait = (ms) => p.waitForTimeout(ms), state = async () => `${await popup.isVisible()} ${await paused()}`; // is the window open, does the video wait
  await soon("(one word has help)", helped, "昨日,試合");
  check((await dots()) === "昨日,一人,試合,見に", "every word that can be pressed has dots, and nothing else", await dots());
  await away();
  await wait(500); // the line goes up when the controls show
  await word("試").hover();
  await soon("resting on it opens its window, and the video plays on", state, "true false");
  check((await popup.textContent()).startsWith("試合 しあい"), "…with what it means", await popup.textContent());
  const { x, y, width, height } = await popup.boundingBox();
  await p.mouse.move(x + width / 2, y + height - 20, { steps: 4 });
  await wait(600);
  check((await state()) === "true false", "…and it stays while the mouse is in it", await state());
  await word("試").hover();
  await wait(600);
  check((await state()) === "true false", "…or back on the word", await state());
  await away();
  await soon("…and closes when the mouse leaves", state, "false false");
  await word("試").hover();
  await away();
  await wait(150);
  check((await state()) === "false false", "only crossing a word opens nothing", await state());
  await word("見").hover();
  await soon("a word without help opens its window, too", state, "true false");
  await popup.getByText("Help me with this word").click();
  await soon("…and gets help from there, without a pause", async () => `${await helped()} ${await state()} ${(await stored()).unknown}`, "昨日,試合,見み false false 見に行く");
  await word("見").hover();
  await popup.getByText("I know this word").click();
  await soon("…and loses it again, but not its dots", async () => `${await helped()} ${await dots()} ${await state()}`, "昨日,試合 昨日,一人,試合,見に false false");
  await away();
  await wait(300);

  await word("試").hover();
  await popup.waitFor();
  await word("試").click();
  await away();
  await wait(600);
  check((await state()) === "true true", "a click pauses, and keeps the window open", await state());
  await save({ level: 6 });
  await soon("(help on more words)", helped, "昨日,一人,試合");
  await word("試").click();
  await word("一").hover();
  await wait(600);
  check((await popup.textContent()).startsWith("試合"), "…also when the mouse rests on another word", await popup.textContent());
  await p.keyboard.press("Escape");
  await soon("Esc closes it, and the video plays on", state, "false false");

  await away();
  await wait(300);
  await word("試").hover();
  await p.mouse.down();
  await wait(400);
  check((await state()) === "false false", "holding a word opens nothing", await state());
  const at = await word("試").boundingBox();
  await p.mouse.move(at.x + 5, at.y - 20, { steps: 5 });
  await wait(400);
  check((await state()) === "false false", "dragging the line opens nothing", await state());
  await p.mouse.up();
  await away();

  await save({ waits: true, level: 5 });
  await soon("(help on one word again)", helped, "昨日,試合");
  await word("試").hover();
  await soon("a video that waits does so with the window, too", state, "true true");
  const now = await popup.boundingBox();
  await p.mouse.move(now.x + now.width / 2, now.y + 20, { steps: 4 });
  await wait(600);
  check((await state()) === "true true", "…and while the mouse is in it", await state());
  await away();
  await soon("…and plays on after it", state, "false false");
  await save({ waits: false, meanings: false });
  await soon("without the meanings the dots are still there", async () => `${await dots()} ${await line.locator(".ct-mean").count()}`, "昨日,一人,試合,見に 0");
  await word("試").hover();
  await soon("…and opens the window", state, "true false");
  await p.evaluate(() => { document.querySelector("video").currentTime = 10; });
  await soon("the window goes with its line", state, "false false");
  await away();
  await save({ meanings: true });
  await seek(1, "試");
  await word("試").hover();
  await popup.getByText("I know this word").click();
  await soon("a word marked as known there loses its help, and nothing pauses", async () => `${await helped()} ${await state()} ${(await stored()).known}`, "昨日 false false 見に行く,試合");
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
    await soon("…so two rows of English fit under it", async () => (await above(".ct-en")) >= 0, true); // the line may still glide
    await seek(10, "ちょっと");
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
    await seek(11, "待");
    await seek(12.5, "友"); // two rows leave the least room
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

  // The settings on the video, in both views
  const icon = p.locator("#ct-box summary"), panel = p.locator("#ct-box .ct-panel");
  await wake();
  await p.waitForTimeout(300);
  await soon("火 shows with YouTube's controls", () => icon.isVisible(), true);
  const under = () => p.evaluate(() => document.querySelector("#ct-box summary").getBoundingClientRect().top - document.querySelector(".ytp-cards-button").getBoundingClientRect().bottom);
  check((await under()) >= 8, "…under YouTube's own button in that corner", await under());
  await p.locator(".ytp-fullscreen-button").click();
  await wake();
  await soon("in fullscreen too", () => icon.isVisible(), true);
  check((await under()) >= 8, "…under that button, which is larger there", await under());
  await soon("…and the line goes up above like and share", above, 180);
  await p.mouse.move(...(await middle()));
  await soon("…it goes away with the controls", () => icon.isHidden(), true);
  check((await above()) === 180, "…although the line stays up under the mouse", await above());
  await wake();
  await icon.click();
  const choose = (name, choice) => panel.getByRole("group", { name }).getByRole("button", { name: choice }).click();
  check((await panel.locator("[aria-pressed=true]").allTextContents()).join() === "N5雨友休,When I point,Show,Normal,Plays on", "it opens the same settings", await panel.locator("[aria-pressed=true]").allTextContents());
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
  await soon("…and is marked", () => panel.locator("[aria-pressed=true]").allTextContents().then(String), "N3猫忙怒,Always,Show,Large,Plays on");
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
  await pause();
  await seek(11, "待");
  await seek(12.5, "友");
  await soon("…nor with two rows", async () => `${await p.locator("#ct-box .ct-row > span").count()} ${await overlaps(line)}`, "2 ");
  const cut = await cutOff(p);
  check(!cut.length, "…where every word has its window too", cut);
}

(async () => {
  const extension = path.resolve(process.env.EXTENSION ?? path.join(__dirname, ".."));
  const run = (part, name) =>
    withExtension(extension, (context) => part(context, process.argv[2])).catch((e) => check(false, `${name} ran to its end`, e.message.split("\n").slice(0, 6).join(" ")));
  await Promise.all([run(oneVideo, "one video"), run(moreVideos, "more videos"), run(sentenceBySentence, "sentence by sentence"), run(withoutWordTimes, "without word times"), run(pointing, "pointing"), run(placeAndFullscreen, "place and fullscreen")]);
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exit(failed ? 1 : 0);
})();
