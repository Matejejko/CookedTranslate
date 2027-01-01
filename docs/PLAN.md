# CookedTranslate v2: learn Japanese from YouTube with graded subtitles

## Context
The old idea (translating YouTube audio with a Python server, now in `OLD/`) is dropped. The goal is a paid product: **translation that teaches**. Constraints:
- The founder has 5–10 h/week. Claude writes the code; marketing should be automated where that's legitimate.
- The stack is TypeScript plus Cloudflare.

The old Weekend-1 gate ("is Gemini better than YouTube's translation?") is obsolete. The product is now a learning interface, not a better translator.

**Since December 2026: refine first.** The founder wants it refined before anyone else sees it, with no finish line set. So the store, the 10 learners, the prices, the Worker and the AI meanings rest, and the gates below start only when it goes out. The catch: without users nobody tells us when it's refined enough, and "not yet" is always true. So every round gets its own finish line.

## Straight talk (read before anything else)
- **The market is crowded and cheap.** Migaku costs about $10/mo and owns serious JP learners (pitch accent, Anki). Language Reactor is about $5/mo with a huge free base. Trancy is about $3.50/mo with AI grammar and mobile apps. asbplayer and Yomitan are free. [Subling](https://github.com/dynnx/subling) and [Hakku](https://github.com/JoshiMinh/Hakku) are free, open source, and already look up words in YouTube subtitles, so a dictionary popup is the entry ticket, not a reason to pay. Furigana only above your level is free too: [KanjiYome](https://chromewebstore.google.com/detail/kanjiyome-japanese-furiga/falejoolcfkbabodmjphimmeaadcfgec) does it on YouTube, [Furigana Tsukeru](https://github.com/ln2058/tsukeru-furigana-converter) by JLPT level and known words, asbplayer and Migaku by known words. The *meaning* of only the hard words, shown by itself, exists too: [Live Japanese Dictionary](https://chromewebstore.google.com/detail/live-japanese-dictionary/mdohgdidoldjjpgghpiickpeomaecjaf) does it in a side panel (December 2026, from its store text, not tried out). An earlier version of this plan said nobody does; that was wrong. What we have is the same help inside the subtitles, and the work on the right words, readings and meanings. No feature here is a moat; any of them can copy it in a month.
- **Being found is the bottleneck, not features.** That extension has 6 users. Most of the other small ones have about 20 to 80, although several are free (KanjiYome 30, Japanese Vocab Maker 22, Kuraji 76). Of two paid ones, Bento ($9.99 a month) has 21 and YumeGo (€12.99) has 365. A solo dev can only win on a sharp niche, speed, and showing up in learner communities.
- **Learners distrust AI.** On Bunpro's forum, a personal story found testers for a tool, and its AI part met resistance: "I don't trust AI over native answers". The Pro offer has to be "the meaning that fits this sentence", with the dictionary next to it, not "AI".
- **"We'll automate marketing" is the hole in this plan.** Bots posting or commenting in Reddit and Discord is spam: you get banned, and in a niche this small you get a reputation. Fake reviews break Chrome Web Store policy and consumer law. Production can be automated (demo clips, share cards, affiliate tracking). Talking to learners and creators can't, and it's at least half of your 5–10 h.
- **"You do the work" has limits.** I write code in sessions you start. I don't run on my own, and I don't remember anything between sessions (the repo docs fix that). I can't create accounts, pass Paddle or Chrome Web Store verification, or open YouTube from this container. You're the founder: accounts, money, testing, customers.
- **Talk to 10 learners before the paywall exists.** The product must be shaped by their pain, not by guesses.
- **Money reality.** Net is about $4 per Pro user per month (see below). $1,000/mo means about 250 Pro users, which at an assumed ~3% conversion means about 8,000 monthly active users. Most indie extensions never get there. The gates below make sure you lose weeks, not years.

## The product (one sentence)
**Japanese subtitles that level up with you.** Only the words above your level show their reading and their English meaning, by themselves. Click a word for its dictionary entry; mark it as known and its help disappears. The full English line shows only when you ask for it.

Why this idea:
- It's the "translation in a learning way" brief taken literally: the translation fades as you learn (comprehensible input, i+1).
- It's demo-able in 10 seconds.
- Its cost structure works: the free tier costs $0 per user, and only Pro users cost AI tokens.

## The brain (how it works)
```
YouTube tab
 ├─ page-hook.ts   (MAIN world, document_start) wraps fetch/XHR and captures the player's own
 │                 /api/timedtext json3 response; the player already attached YouTube's PO token,
 │                 so there is no bot wall. Then re-fetches the same URL + &tlang=en (same-origin).
 │                 Switches the player's Japanese captions on when the video is in Japanese.
 ├─ content.ts     parse json3 → lines → one sentence each (by the worker) → user model → overlay
 └─ background.ts  tokenizer (kuromoji, runs locally), sentences, dictionary, API calls
        │  Pro, or the free "1 AI video/day": lines + content-word lemmas
        ▼
Cloudflare Worker  /v1/gloss  /v1/me  /v1/restore  /v1/webhooks/paddle
        │  cache miss → Gemini (cheapest Flash-Lite tier, decided by eval)
        ▼
D1 (SQLite): gloss_cache, usage, spend, entitlements
Paddle (merchant of record): checkout, VAT/sales tax, invoices, payouts
```

**What runs locally for free (the free tier):**
- kuromoji (`@patdx/kuromoji`, Apache-2.0, with the IPADIC dictionary bundled in the extension) runs in the background service worker and gives the surface form, reading (for furigana) and dictionary form.
- JMdict (CC BY-SA 4.0, credited to the EDRDG) gives the short meaning under every word above the learner's level, and the whole entry on a click: offline, in about 35 ms per line. All 265,000 rows are bundled, because the "common words" subset misses too much YouTube slang. It adds 15 MB, for about 33 MB in total. About 3,900 common words show a meaning written by hand instead of the dictionary's first one.
- **Words the dictionary doesn't have** (version 0.5.0, December 2026): in 900,000 lines of captions, JMdict had 79% of the katakana words of 3 letters or more. The rest are mostly names, words YouTube misheard, and two known words written as one (パノラミックビュー). So a longer list helps little: UniDic's loanwords, about 7,000 that JMdict lacks, fill about 3% of that gap, and cutting such words into known ones about 10%. In 4,822 fresh lines (four files, December 2026), the words with dots but without an entry went from 656 to 584 of 24,380, so most of the gap is still there. Of the 126 new meanings in them, 17 were wrong or doubtful, about half of those because YouTube had misheard the word (Claude judged them, nobody fluent did). Two were corrected afterwards: キュッと and ロード. A name without an entry now says if it's probably a place or a person. In automatic captions, 1つ to 9つ always have a normal digit (2,161 of 2,161), which neither dictionary knows; that works now, too.
- **Half a sentence as one "word"** (found by the founder in 0.5.0, but older): the tokenizer took hiragana it doesn't know as one word up to the next kanji, so 錆びてますねまこれは… had one window for 26 letters that said "Maybe a name?". That was about one automatic line in 55, and one creator's line in 400. Now it takes one letter, and the right words win. In 56,193 caption lines, 492 changed and 782 words came back; 119 of them get help by themselves at N5, about 9 of those wrong (Claude judged them). And whatever the tokenizer does: hiragana in no dictionary, and more than 20 letters that nobody knows, get no dots and no window (`pressable`).
- **Meanings checked against translations** (version 0.6.0, December 2026): nobody can watch every video, so the common words were compared with what people wrote. JESC has films with Japanese and English lines side by side. For 3,331 common words, a script looked for our meaning in the English line. Where translators used another word, Claude read the examples and decided: about 620 meanings are new and about 80 changed. This is a check in the workshop only: nothing of JESC is in the extension, and nothing runs before a video. The founder decided:
  - When the meaning depends on the scene, both stand there (遅く: "late; slow").
  - Grammar that says something (だけ, まで, けど, ので, かもしれない) has dots and a meaning in the window. は, が, です and the endings of verbs stay plain. This grammar never gets help by itself, only when it's asked for.
  - No button to report a wrong word: the extension should do without it.
  - How much it brings: of 300 random words with dots, in captions nobody had looked at, 31 had a wrong meaning in 0.5.1 and 13 more that say something had no dots. Now it's 14 and none. Then most of the 14 were fixed, too. Of 120 random pieces without dots, one was a word (どーも, fixed). Claude judged this without knowing which version said what; nobody fluent has checked it. These are all words with dots, not only the helped ones, so don't compare it with the 2% further down.
- **Everything read once more** (version 0.6.1, January 2027): an audit of the app and of all translations had 10 findings, and all are fixed. Then agents checked the result: two read all of the nearly 4,000 meanings written by hand and found about 50 real mistakes, one read the code twice and found 18 more things. Nearly all of that is fixed.
  - **Is it better?** In 48,000 lines nobody had looked at, about 7,900 places differ from 0.6.0. The ones read by eye were nearly all better. The random counts can't show it: 18 of 384 words with dots were wrong (5%) before the corrections, and 21 of 277 in other videos after them (8%; 15 of them plainly, 5%). Counts of this size swing by 2 to 3 points either way. So say "about 1 in 20 is wrong", not "it got better by half". Most of the 21 were fixed afterwards, and it wasn't counted again. Claude judged all of this, nobody fluent has.
  - **What the second count found:** behind a number in digits, the word never changed its sound: 1人 had にん, 10分 had ふん, 2日 had にち. In those 48,000 lines that was about 370 places.
  - **Left as it is:** 4月1日 (ついたち) can't be read right, because the reading stands over 日 alone. 小川, 川上 and 石橋 count as family names.
- **Next: help for katakana, as a setting** (the founder's decision, December 2026, once 0.6.1 runs well): the word shows its reading in hiragana, so that it sticks in time. Today katakana never gets help by itself: 907 of 1,038 such words in a sample have a meaning, and it only shows in the window. They're about 10% of all words with dots, one in every two lines. Still open: if the English shows with the hiragana, and if the setting is on at first.
- **How often it's wrong** (December 2026, level N5): of 300 helped words from YouTube captions nobody had looked at, 23 had a wrong reading or meaning if judged strictly (8%), 13 of them plainly (4%). Version 0.1.2 on the same places: 11% and 5%, and no help at all on 46 of them. On films and talks it was about 4% (3% plainly). Claude judged this, without knowing which version said what; nobody fluent has checked it. Then 12 of the 23 were fixed. **Counted again for 0.4.0**, on other videos: 5 of 287 plainly wrong (2%). About 30 rules later, 4 of 200 on videos nobody had seen (2%), so a random count can't show that gain any more. What the rules do show: 方 ("person" or "side") was wrong in about 14 of 120 places, and all 74 places in other videos that changed are right now. What stays are names, titles, rare words, and words whose meaning depends on the scene (遅く: late or slow). Since 0.6.0 those show both; which one it is here is what the AI meanings can sell.
- **One sentence per line** (`sentences`): YouTube breaks automatic captions wherever a row is full, and creators put two sentences into one caption, so people read ahead. The rows are cut anew, each line starting with its first spoken word. **Last count** (December 2026, captions nobody had looked at): of 200 lines before, 27 already showed the next sentence, and 9 of 200 since (Claude judged them mixed, without knowing which were which). What stays are plain endings without a 。, like なんだろう. Of 200 random cuts, 15 were in a wrong place (5 automatic, 10 creators'; the aim was 10). 6 of those had one cause, which was fixed afterwards; it wasn't counted again. These captions have no word times and spread each row's letters evenly.
- **When a line comes** (`lineByLine`): YouTube's automatic files are of two kinds. Some say when each word is spoken. Others, like that of the founder's video, have full stops and no word times: rows of two lines, broken anywhere, about 36 letters or 5 seconds each. Such a row still tells more than its own start. It goes when the second line of the next one starts, or 3 s after its last word started when nobody speaks. Version 0.3.3 only spread the letters evenly, so 24 of that video's 375 lines came more than half a second late, the worst 2.3 s, and 14 too early. What stays a guess: where a sentence starts inside one line of YouTube (18 letters, 2.5 s), and when the second sentence of a creator's caption does. **Not only in that video:** in 11 others the real word times are known. With those taken away, 13% of the lines came more than a second late in 0.3.3, and 2.5% since.
- **Times that YouTube makes up** (`isMadeUp`, version 0.4.0): after a pause, YouTube often doesn't know when a word starts, and then says exactly 1.00 s before the next one. In 11 videos with word times, 15% of the lines start with such a time. They come up to 0.8 s later now, and stay for a second at least. Compared with the voice in 6 videos (88 lines after a silence): more than a second early 36% before, 26% now; more than half a second early 49% and 42%; too late by more than 0.1 s 1%. **A small gain, not a cure.** Files without word times, like that of the founder's video, stay as they were: over 20 ways to guess made as many lines late as they saved. Only listening to the sound would help there.
- **How long a line stays** (`linesAt`, version 0.3.5): until the next one starts, and then for a second above it, paler. Before, a line went the moment the next one came. When two people talk in turns the sentences are short, so 17% of the lines in 106 automatic files and 22% in the founder's video were gone in under 2 seconds; now it's 0.4% and none. And without word times a line often comes a bit early, so the last word before it was said when its own line had gone: 5% of the words in those 11 videos, now 0.7%. (2% are said before their line comes, as before.) The price is two rows for a quarter of the time, and for 38% in the founder's video. Two captions of a creator at the same time are both there until each one ends. **What can't be fixed with YouTube's text:** who speaks, and the words YouTube leaves out, above all where [voices overlap](https://support.google.com/youtube/answer/6373554?hl=en).
- Two JLPT lists, both Jonathan Waller's (CC BY), give the levels from N5 to N1: 8,225 **words** (`extension/data/jlpt-words.json`) and 2,531 **kanji** (`extension/data/jlpt-kanji.json`; 320 of them were missing there and got their level from their easiest word). The JLPT itself publishes no lists, so no such list is official.
- **The level stays, as a head start** (the founder's decision, December 2026, after asking if marking known words could replace it). In their NSX video, someone who starts without a level sees a meaning under 482 different words. Someone at N3 would have to mark 343 of them as known, which the level hides at once.
- One pure, unit-tested rule decides who sees what (`needsHelp`): the learner's own marks win. Otherwise a word above their level shows its reading and meaning, and an easier word with a harder kanji shows only the reading. For words on no list, the kanji decide. Marks are kept per dictionary form, so 行っ and 行きます share one.
- The full English line comes from YouTube's own translated track (the `tlang=en` copy), which costs $0.

**What runs on the server (Pro, and 1 AI video/day for free users):**
- For each line, Gemini returns `{t: "natural English line", g: ["meaning in this context", …one per content word]}`.
- The cache key is `sha256(MODEL|PROMPT_VERSION|text|lemmas)`. Putting the lemmas in the key means a bad client can only poison its own key.
- The cache is global. Videos many learners watch are paid for once.
- The server sends no video IDs or URLs and stores no watch history. That's good for privacy and a selling point.
- Validation is never cut: `g.length` must equal the number of words. If it doesn't, retry once, then fall back to `{t, g: []}`. Each request is capped at 50 lines of up to 120 characters.
- The current line gets glossed first: the client sends the lines from now to +2 min before the rest of the video.

**Cost per uncached 15-minute video** (about 250 lines, ~50 output tokens per line, Gemini 3.1 Flash-Lite at $0.25/$1.50 per million tokens): **about $0.025**. A typical Pro user costs about $0.50/mo; a heavy one about $1.50/mo.

**Cost safety valves (never cut):**
- Free tier: 300 AI lines per install per day.
- A global free-tier spend cap of $2/day. When it's hit, free users get cache-only results plus an upgrade nudge.
- Pro fair use: 25,000 lines/month.
- A `spend` table tracks dollars computed from `usageMetadata`.
- The Gemini key lives only in Worker secrets.

## Monetization
| | Free | Pro |
|---|---|---|
| Price | $0 | **$6/mo or $48/yr** (tax-exclusive). At launch: "founding lifetime" at $59, capped at 100 seats |
| Graded JP subs: reading and dictionary meaning on the hard words (offline), known words | ✓ | ✓ |
| Dictionary entry on click | ✓ | ✓ |
| Full English line | YouTube's translation | AI translation |
| AI meanings that fit the sentence, instead of the dictionary's | 1 video/day | ✓ (fair use) |
| Anki export (CSV) | — | ✓ |

**Unit economics:**
- Monthly plan: $6 − Paddle (5% + $0.50) − AI ($0.50) ≈ **$4.70**.
- Annual plan: ≈ **$3.25/mo**.
- Fixed costs: Cloudflare free tier at first (paid is $5/mo), a domain at about $12/yr, and a one-off $5 for the Chrome Web Store.

**Payments: Paddle as merchant of record.**
- Paddle handles VAT and sales tax worldwide and has been around since 2012. Lemon Squeezy is **shutting down** (no new stores since 2026-11-16, no payments after 2027-03-31), which is exactly the platform risk to avoid. Polar is the fallback if Paddle rejects you.
- Lock-in is kept low because **we own the entitlements table**. The payment provider is only a webhook adapter, so switching means rewriting one file.

**Purchase flow:**
1. The extension's Upgrade button opens Paddle checkout with `custom_data.install_id`.
2. Paddle sends a webhook. The Worker verifies its signature (never cut) and upserts `entitlements`.
3. The extension calls `/v1/me` once a day and gets `pro: true`. The same call also gives us the weekly-active count.
4. Restore on a new device: email + Paddle order ID → `/v1/restore` checks it with the Paddle API and links the install (at most 3 installs).
   - shortcut: the install ID is the bearer token, so a leaked ID gives away Pro. Upgrade to real login if sharing shows up in the data.

**Affiliates instead of automated marketing:**
- Each creator gets a Paddle discount code (for example 20% off the first year).
- The webhook stores the code on each sale, and a monthly SQL query gives the payout list.
- You pay creators manually (PayPal or Wise).

## Marketing: what's automated, what's yours
- **Automated (I build it):**
  - A demo clip generator (Playwright + ffmpeg → 9:16 clips). Run it on your machine, only on CC-BY videos or creators' videos with permission. Clips of other people's content invite copyright strikes.
  - A monthly progress share card in the extension ("312 words learned from YouTube"). This is the only free, automatic growth loop.
  - Affiliate code tracking.
  - The Chrome Web Store listing and landing page copy.
- **Yours, manual, about 4 h/week:**
  - 5 personalized emails a week to Japanese-teaching and comprehensible-input YouTubers (I draft them). This is your best channel.
  - 2 clips a week, posted through an official scheduler.
  - One honest launch post in r/LearnJapanese (read its self-promo rules first) and in learner Discords.
  - Answering every user.

## Build order and gates (calendar weeks, at your 5–10 h/week)
1. **Week 1: setup and spike.**
   - Move `backend/` and `scripts/` into `OLD/` (done).
   - Add `CLAUDE.md` and `docs/PLAN.md` (this plan), so every future session picks up where the last one stopped.
   - Spike: capture json3 for a manual-caption JP video and an auto-caption one, plus the `tlang=en` copy. **Passed on real YouTube for auto-captions** (320 JP lines over XHR, 392 EN lines; the tracks don't pair 1:1, so each is timed to the video on its own). Creator-made captions and the auto-start are confirmed on real YouTube too.
   - If capture fails, fall back to reading YouTube's rendered `.ytp-caption-segment` with a MutationObserver. That works but gives no lookahead.
   - You: create the Cloudflare, Google AI Studio (billing on, $10 budget alert), Chrome Web Store and Paddle accounts. Paddle approval takes time, so apply this week. Talk to 10 learners, and try Migaku, Language Reactor and Trancy for 1 h each.
2. **Weeks 2–4: free MVP.**
   - Overlay, reading and meaning by level, level question, dictionary on click, known words, settings behind the toolbar icon and in fullscreen, a line that can be dragged, YouTube SPA navigation: built (version 0.1.2, works on real YouTube). Help by the word's level, fewer wrong readings and meanings, a calmer line: built (version 0.2.0, runs on real YouTube). One sentence at a time, a video that waits, replay, 火 in both views: built (version 0.3.0, runs on real YouTube). Sounds like [音楽] in automatic captions, and what an audit of everything found: built (version 0.3.1, runs on real YouTube). Clips, several Japanese subtitles by one creator: built (version 0.3.2). Whole English sentences under automatic captions: built (version 0.3.3). Lines on time without word times, and the English of the line's own sentence: built (version 0.3.4, runs on real YouTube). The line before stays for a second: built (version 0.3.5, runs on real YouTube). Lines in the middle, a mark under words with a meaning, a window when you point at them: built (version 0.4.0, runs on real YouTube). Dots and the window for every word that can be pressed: built (version 0.4.1, runs on real YouTube). 1つ, words made of two loanwords, more loanwords, and what kind of name it is: built (version 0.5.0, runs on real YouTube). No more half sentences as one word: built (version 0.5.1). Meanings checked against translations, both where the scene decides, and grammar like だけ: built (version 0.6.0, not yet tried on real YouTube).
   - **The English line is YouTube's, repaired** (the founder's decision, December 2026). In the video they complained about, YouTube's English is good, but it comes in 315 pieces that break anywhere: 8 are whole sentences, 274 start in the middle of one. Version 0.3.3 joins them and cuts at the ends of sentences. The whole sentence stands under each of its lines, and only what's longer than two rows on screen is cut, best at a comma.
     - **Under the right line** (`pairs`, version 0.3.4): YouTube translates sentence by sentence, in the same order, but the English one often starts a second or two early. Paired by time, 63 of that video's 375 lines had something wrong, mostly the neighbour's sentence. Paired in order, it's 3 of 370. Of 40 random moments, judged by Claude without knowing the version, 11 were wrong before and 1 since, and that one was fixed afterwards. It's the one video it was repaired with, so others have to confirm it.
     - Without full stops it's worse. With those of that video taken out, 11% of the lines had something wrong (17% before).
     - Where YouTube misheard the Japanese, the English stays wrong, and no translator repairs that.
     - Out: [Chrome's own translator](https://developer.chrome.com/docs/ai/translator-api). It runs on the viewer's computer, but needs a click and a download of about 105 MB first. Of 40 random lines from real automatic captions (YODAS, judged by Claude), 16 came out right, 12 half right and 12 wrong; in 10 of those 12, YouTube had misheard the Japanese.
   - In the Chrome Web Store as "Unlisted" ([STORE.md](STORE.md)), free and with no paywall yet, for **10 learners with the link**.
   - It goes public when at least 5 of the 10 used it on 3 or more days of their first week without a reminder, and the most common confusion is fixed.
   - Study mode: replay and the waiting video came early, in 0.3.0, because the founder asked for them, not the testers. An automatic pause after every sentence only if the testers ask for it. Language Reactor has replay (same keys) and that pause for free, and the Firefox add-on [AutoPause Dictionary](https://addons.mozilla.org/en-GB/firefox/addon/autopause-dictionary) waits when you point (from its description, not tried out). So none of it is a reason to pay.
   - You: 30 min/week on real YouTube using the test checklist.
3. **Weeks 4–6: Worker and AI.**
   - `/v1/me` ping. Until then the store's own numbers count the weekly users.
   - `/v1/gloss` with cache, quotas and spend caps.
   - Model eval: 200 lines, two cheapest Flash-Lite-tier models, glosses spot-checked by me plus a stronger model as judge. Pick the cheapest that's ≥90% acceptable.
4. **Weeks 6–8: Pro.**
   - Paddle sandbox, then live: webhook, restore, Anki CSV export, founding lifetime.
   - Public launch, creator outreach, clip generator.
5. **Gates.** These numbers are my judgment calls; agree to them now, not later.
   - **A**, 4 weeks after the listing goes *public* (not with the link version): ≥100 weekly active installs, and ≥25% of them have marked ≥20 words (this needs the `/v1/me` ping). If not, interview users, fix one thing, re-test once, then kill. (Marking a word takes two clicks, because the first one shows its meaning. If this gate fails narrowly, look there first.)
   - **B**, 4 weeks after Pro launches: ≥10 paying customers. If not, kill or pivot.
   - **C**, month 6: ≥$300 MRR or ≥15% month-on-month growth. If not, maintenance mode or shut down.

**Out of scope until users ask:** explain-a-line grammar, Netflix, mobile, other languages (German is the easy next one: no tokenizer or furigana needed), transcribing audio for videos with no captions, cloud sync, our own spaced-repetition reviews, accounts.

## Repo layout (critical files)
- `extension/`: built, see `CLAUDE.md` for what is where
- `worker/`
  - `wrangler.toml`, `schema.sql`
  - `src/index.ts` (routes, quotas, spend)
  - `src/gemini.ts` (one function, `glossLines`; plain `fetch` to the REST API with a response schema, the same approach as `OLD/backend-python/gemini_client.py`; `MODEL`, `PROMPT_VERSION` and prices are constants in this file; the version-gated key copies the idea of `PIPELINE_VERSION` in `OLD/backend-python/cache.py`)
  - `src/paddle.ts` (webhook signature check, order lookup)
  - tested with vitest
- `site/`: `privacy.html` (written), later `index.html` and `terms.html`, on Cloudflare Pages. I draft them; they aren't legal advice.
- `CLAUDE.md`, `docs/PLAN.md`, `docs/STORE.md`

## Risks
1. **YouTube changes break caption capture (likely, recurring).** All of it is isolated in `page-hook.ts`, with the DOM fallback ready.
2. **ToS or store action.** We don't download anything and don't store video IDs. The cache holds single lines, not transcripts. Get real legal advice before scaling.
3. **AI model price or deprecation changes.** Flash-Lite 2.5 has already been deprecated. The model is part of the cache key, and the eval script makes switching about an hour's work.
4. **Payment provider risk.** We own the entitlements, and the provider is one adapter file.
5. **Auto-caption errors teach wrong Japanese.** Show an "auto captions" badge.
6. **Founder time runs out.** The gates are every 4 weeks and the scope is small.
7. **A private repo is a portfolio piece nobody can open.** The founder makes it private because it's meant to be sold. If the portfolio matters more one day, make it public again; it can stay without a licence.

## Verification
- **Unit tests (vitest):** `parseJson3` on fixtures, the `needsHelp` rules, the cache key, gloss validation and fallback, quota and spend-cap logic, and the Paddle signature check against Paddle's documented example.
- **Worker:** `wrangler dev` with curl. Without a key it runs in dev-only stub mode (guarded by `ENV=dev`); then a real call with your key. Check that the spend table moves and that the cap blocks calls.
- **Extension:** Playwright on a local fixture page here, because this container can't reach YouTube. Then your real-YouTube checklist: a manual-caption video, an auto-caption video, a video with no captions (clear message), SPA navigation, seek, fullscreen, and that clicking a known word hides its help.
- **Payments:** Paddle sandbox end to end: checkout → webhook → `/v1/me` returns pro → cancel → pro ends at the end of the period → restore on a second browser profile.
- **Business:** weekly actives = distinct install IDs per week from `/v1/me` pings. Gate numbers come from D1 queries, not from feelings.
