# Putting CookedTranslate in the Chrome Web Store

**Resting since December 2026:** the founder refines the extension before anyone else sees it. The texts below fit version 0.5.1.

For the first version, which only people with the link can install. Google changes this form now and then: if a field has another name, go by its meaning. Texts in grey boxes are ready to paste.

## Before you upload
1. **Developer account.** Open the [developer dashboard](https://chrome.google.com/webstore/devconsole), pay the one-time $5 and switch on 2-step verification for that Google account. Under Account, enter and verify a contact address. It's shown on the store page, so use one that may be public.
2. **Trader or not.** Google asks every developer. A trader's legal name, address and phone number are shown on the store page. This version is free, but you plan to sell, so read [Google's FAQ](https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq) before you answer. Once Pro is on sale you are a trader. Decide now which address you could publish then.
3. **Privacy policy online.** On [Cloudflare](https://dash.cloudflare.com) open Workers & Pages, create a Pages project by direct upload, name it `cookedtranslate` and drop the `site` folder on it. The policy is then at `https://<project name>.pages.dev/privacy`. Open it once: the store checks the link.
4. **The ZIP.** `cd extension && npm install && npm run zip` makes `extension/cookedtranslate.zip`. Try exactly this version on real YouTube first (README, "Tell the Claude session").

## Upload
Dashboard → **New item** → choose the ZIP. The name and the short description come from it.

### Store listing
**Description**
```
Japanese YouTube subtitles that level up with you.

Most subtitle tools help with every word, or with none. CookedTranslate helps only with the words above your level. Their reading appears above them and their meaning below, by itself, while the video plays. Everything you can already read stays plain Japanese.

HOW IT WORKS
• Open a Japanese video on YouTube. The subtitles start by themselves.
• Answer one question: which kanji can you read? Six choices, from "None yet" to JLPT N1.
• Words above your level now show their reading and a short meaning, also words without kanji.
• Dots under a word mean you can press it. Point at it to see its dictionary entry while the video plays on. Click it to pause and keep the entry open.
• "I know this word" hides its help in every video. "Help me with this word" adds help to any other word.
• Point at the subtitles to see YouTube's English translation of the line, or keep it on all the time.
• Press S to hear a sentence again, A for the one before, D for the next. If you like, the video waits while you point at the subtitles.
• Drag the subtitles up or down if they are in the way. They stay there in every video.
• 火 at the top right of the video opens the settings: your level, the English line, the meanings, the text size, and whether the video waits. The extension's icon in the browser opens the same.

GOOD TO KNOW
• It needs Japanese subtitles, made by the creator or automatically by YouTube. The automatic ones contain mistakes.
• The meanings come from a dictionary that can't see the scene, so sometimes the wrong one is shown first. Click the word to see the others.
• It works on www.youtube.com on a computer, not in Shorts and not in videos on other websites.

PRIVACY
No account, no tracking, no ads. Your settings and your words stay in your browser. The dictionary is built in, so looking up a word sends nothing.

This is an early version, and it's free. If a word is wrong or something confuses you, please write to the address on this page.

CREDITS
Dictionary: JMdict, the property of the Electronic Dictionary Research and Development Group, used in conformance with the Group's licence. JLPT levels from Jonathan Waller's JLPT Resources (tanos.co.uk), CC BY, with changes. Some loanwords from UniDic by NINJAL, BSD licence. Not affiliated with YouTube or with the JLPT.
```
- **Category:** Education. **Language:** English.
- **Store icon:** `extension/icons/128.png`
- **Screenshots, in this order:** `docs/store/1-hard-words.png`, `2-click-a-word.png`, `3-levels.png`
- Promo tiles, video, homepage and support address: leave empty. **Mature content:** no.

### Privacy
**Single purpose**
```
Shows the Japanese subtitles of YouTube videos with readings and meanings for the words above the learner's level.
```
**Why `storage`**
```
Saves the learner's settings (kanji level, English line, meanings, text size, whether the video waits, where the subtitles are) and the words they marked as known or asked for help with, so the subtitles show the right help in the next video. This stays in the browser.
```
**Why access to www.youtube.com** (host permission)
```
The extension reads the Japanese subtitles of the video being watched and shows its own subtitles over the player. It also asks YouTube for the English version of the same subtitles. It runs on no other website.
```
- **Remote code:** no. All code and both dictionaries are in the ZIP.
- **Data usage:** tick no kind of data. If there is a box "I do not collect any user data", tick that one. Then tick the certifications below it: they are true for this version.
- **Privacy policy:** the address from step 3.

*Not certain:* Google's [FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/) wants data that never leaves the computer disclosed too. The policy does that. Our reading is that the boxes mean data the developer receives. If a reviewer sees it differently, tick "Website content" and submit again.

### Distribution
Free, no in-app purchases, visibility **Unlisted**, all regions. "Unlisted" means anyone with the link can install it, and it doesn't show up in the store's search.

### Test instructions (for the reviewer)
Put in the address of a video you tried yourself, so it works at once:
```
No account needed.
1. Open <address of a video you tested> and press play.
2. Within a few seconds the extension's Japanese subtitles replace YouTube's, and it asks which kanji you can read. Choose "N5".
3. Harder words now show their reading above and their meaning below. Click a word to see its dictionary entry.
The CC button switches it off and on. 火 at the top right of the video opens its settings, and so does the extension's icon in the toolbar.
```

Then **Submit for review**. Most reviews take up to three days. For a new developer it can be weeks.

## The 10 learners
Look for them while you wait. People who study Japanese *and* watch Japanese YouTube already, at different levels, and **at least two with good Japanese**: a learner can't tell when a meaning is wrong. Read a community's rules about own projects before you post there.

What we found about the places in December 2026, by reading, not by posting:
- WaniKani's forum: posts about own tools mostly get 0 to 8 replies.
- Bunpro's forum: [a personal story](https://community.bunpro.jp/t/how-wanikani-two-failed-jlpt-attempts-and-a-pile-of-unread-ebooks-led-me-to-yomumichi/206993) found testers. Its AI part met resistance: "I don't trust AI over native answers". So tell your story, and don't lead with AI.
- r/LearnJapanese: own projects belong in the Wednesday thread, and its rules are said to forbid recommending AI. We couldn't open the rules ourselves.

**The invitation**
```
I'm building a Chrome extension for learning Japanese with YouTube. It shows a reading and a meaning only for the words above your level, and leaves the rest alone. It's free, needs no account and collects nothing.

Would you use it for a week, on videos you'd watch anyway? Install it here: <link>
Open a video with Japanese subtitles and answer the one question it asks. After a week I'd like to ask you four short questions. "I stopped after a day" helps me as much as praise.
```
**After a week, and no reminder before that**
```
1. On how many days did you use it? 0 is a fine answer.
2. Which level did you choose, and was the help in a line too much, too little or about right? Did you set the English line to "always"?
3. Which words had a wrong reading or meaning? The word and its sentence, please.
4. If it was gone tomorrow, what would you use instead? Would you miss anything?
```

**It goes public when** at least 5 of the 10 used it on 3 or more days of that week, and the most common complaint is fixed. If fewer did, more users won't help: ask why they stopped. To go public, change the visibility to Public and submit again. The four weeks of gate A in the [plan](PLAN.md) start then.

## Every later version
1. `cd extension && npm update @johnmorrisdotca/jisho` for the newest dictionary (its licence asks for regular updates), then `npm test && npm run check`. **Not a quick step since version 2.14 of that package** (tried in December 2026, then left at 2.12): it writes a `^` and a few characters behind the entry numbers, which `build-words.mjs` has to take off (`#1bl34^0b`). It has about 550 more entries and 1,600 changed ones, after which わたし shows "handing over", 撃たれる "to shoot", and `test/lookup.mjs` finds the right meaning first for 75% instead of 83%, partly because it brings other example sentences.
2. Raise `version` in `extension/manifest.json`.
3. `npm run zip`, then `npm run e2e`. The browser check needs a cloud session.
4. Dashboard → **Package** → upload the new ZIP → submit.

Chrome updates the extension by itself, usually within a day. YouTube tabs that are open then ask to be refreshed. If a version saves or sends anything new, `site/privacy.html` and the Privacy answers change first. Once something costs money, the description has to say so.
