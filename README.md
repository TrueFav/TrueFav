# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

**Forgot where you saw it? Find it with the words you remember.**

Save social posts, articles, cloud file links and notes in one place with TrueFav. Organize them whenever you’re ready. No account is needed to save and search in your browser.

**[Open the web app](https://truefav.github.io/)** · **[Add to Chrome](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=en&utm_source=github&utm_medium=referral&utm_campaign=chrome_extension)** · **[Join the Android test](https://truefav.github.io/about/en/#android-test)** · [Take the guided tour](https://truefav.github.io/index.html?demo=1&tour=1&lang=en) · [About TrueFav](https://truefav.github.io/about/en/) · [User guide](https://truefav.github.io/guide/en/)

> We’re looking for Android testers. Use the same Google account to join the Google Group, opt in to the closed test on Google Play, and install the app. Please stay enrolled for at least 14 consecutive days and tell us how it went.

- **TrueFav’s servers don’t store the contents of your cards or notes.** Your browser saves them on your device. If you enable sync, it sends them directly to your own cloud storage.
- **You can still read your cards if TrueFav goes offline.** Save [an offline HTML file](docs/continuity.md) to search notes and articles and view attached images in a browser. You can also extract a JSONL backup from the file.
- **Anyone can continue development.** You can modify and redistribute TrueFav’s original open-source code under the [MIT License](LICENSE.txt).

Remember the quiet window seat where you could read, but not the café’s name? In the tour, save a fictional café and search for **window seat**. Then see what your saved cafés might reveal about your taste. The 24 sample cards stay separate from your library. The AI reply is prewritten and nothing is sent to an AI service.

[TrueFav in 30 seconds](https://truefav.github.io/videos/en/) · Watch on YouTube in [English](https://youtu.be/fPPxbu9TdSM) or [Japanese](https://youtu.be/g6xLjA_367w).

**[Seven ways to use TrueFav on your phone and computer](https://truefav.github.io/guide/en/#use-cases)**

Check today’s note on your way home. Read an article you saved on the train when you get back to your desk. Sync both devices with the same Google Drive or Dropbox account to use one library on the go and at home.

![The English TrueFav demo showing saved posts, articles and notes as cards](web/about/en/gallery.png)

## Save now, find it later

- **[Web app](https://truefav.github.io/guide/en/#save)** — Paste a link in **Add URL**, or use **Add note** without a link. You can also [share from your phone](https://truefav.github.io/guide/en/#mobile) or [save a file link](https://truefav.github.io/guide/en/#files).
- **[Chrome extension](https://truefav.github.io/guide/en/#chrome)** — Right-click a page to save it. In [Social integrations](https://truefav.github.io/guide/en/#social), choose whether to save posts when you like or bookmark them on X.
- **[The in-page sidebar in Chrome](https://truefav.github.io/guide/en/#side-panel)** — From 0.20.1, click the toolbar icon to find saved links without shrinking the page. Drag the left edge to resize the sidebar. Set an auto-hide delay under Advanced → Sidebar. With your permission, it can also show site icons from Chrome. Use × to close it in every tab in this Chrome profile. Auto-hide affects only the current page.
- **[Quick search](https://truefav.github.io/guide/en/#quick-search)** — Open saved links from the sidebar, the centered search box or the Chrome address bar with <code>tf</code> + Tab. Fresh installs of TrueFav 0.21.5 enable web search and saved link suggestions in [TrueFav New Tab 1.1.3](https://truefav.github.io/guide/en/#new-tab). Open tab suggestions are off by default. Updates keep your settings.
- **Video thumbnails** — When you save a YouTube or Niconico video page in the extension, TrueFav checks that the thumbnail matches the video and saves its URL without copying the image. Manually attached images take priority. You can remove the thumbnail by editing the card.
- **[Markdown notes](https://truefav.github.io/guide/en/#search)** — Write headings, tables and checklists in any note, including notes on cards. Edit tables or paste cells from Excel in the live preview below your text. Export your notes and attached images together in a ZIP file.
- **[Import your collection](https://truefav.github.io/migrate/en/)** — Pick the browser bookmarks (HTML), Evernote notes (ENEX) or Google Keep notes and checklists you want to bring over. You can also import CSV exports from Raindrop.io and Pocket, import Markdown files from Obsidian and Notion, or restore a TrueFav offline HTML file.

**What’s new in 0.20.0**

- **Avoid duplicate links** — Paste a link to a post you saved through the X integration or a short URL for a YouTube video you already saved, and TrueFav points you to the existing card. You can still save a link to a specific playback position separately.
- **[Import links and undo an import](https://truefav.github.io/guide/en/#migration)** — Choose links from a Notion database CSV or a Hatena Bookmark HTML export. After a selective import, you can move just the new, unchanged cards to Trash. Use **Undo last import** before reloading the tab or starting another import.
- **[TrueFav New Tab 1.1.3](https://truefav.github.io/guide/en/#new-tab)** — Enable this optional extension alongside TrueFav for Chrome 0.20.0 or later to replace the new tab page with a search box for your library. Pinned links are hidden by default. Enable them in the main extension under Advanced → Sidebar (General → Side panel in 0.20.0).

[Search](https://truefav.github.io/guide/en/#search) across titles, authors, saved post text, captured article text and your notes. You can add tags at any time.

Choose how to use the Chrome extension on first launch. **Bookmarks first** turns off automatic saving for all social sites, including X. With **Social posts first** or **Use both**, only X is on by default. You can change this later in Social integrations.

**The web app and extension store cards separately.** In the same Chrome profile, copy cards from the official web app once or [sync both libraries](https://truefav.github.io/guide/en/#sync) with the same cloud account. With version 0.19.2 or later on both sides, you can also choose which library opens by default. This choice doesn’t move cards.

## Use your cards across devices

For access on other devices, we recommend [syncing with Google Drive or Dropbox](https://truefav.github.io/guide/en/#sync). Sync is off by default. If your computer breaks, reconnect on a new device to recover synced cards.

**Deletions sync both ways.** Keep a separate [JSONL backup](https://truefav.github.io/guide/en/#backup) of each library, especially before syncing or updating. Keep originals of linked files separately. Loading previews may contact external sites even before you save.

## Ask AI about the cards you choose

With TrueFav MCP (Model Context Protocol), an AI assistant can search the cards you share, even in a new chat. Try sharing a few cards tagged **Cafés** and asking a question like this.

> What do my saved cafés have in common? Give me two things to look for in my next reading spot and link to the cards behind each suggestion.

**AI sharing is off by default.** In **Settings → AI integration**, start with a tag on one non-sensitive card. Preview the shared fields in the card editor under **AI sharing for this card**.

- **[Connect ChatGPT or Claude through the cloud](https://truefav.github.io/guide/en/#cloud-mcp).** Search a copy in your Google Drive or Dropbox even when your computer is off. Access lasts 7 days after the last successful update, with 30 or 90 days also available on new connections to the official server. The official server processes shared content temporarily. It stores connection credentials, expiry dates and verification data, but no card or note contents.
- **[Use Codex or Claude Desktop on your computer](https://truefav.github.io/guide/en/#mcp).** Export selected cards to a dedicated file and point the [local MCP server](mcp/README.md) at it. Start with read-only access. Your AI app may still send results to its provider.

**A connected assistant can retrieve every shared card.** Choosing **All cards** includes untagged cards and future saves. Notes and file cards are separate options. Sharing captured article text in the cloud requires [split storage](https://truefav.github.io/guide/en/#split) and explicit permission. Cloud AI sharing excludes attached images and original files. Results may remain in chat history after you disconnect.

For shared pixiv artwork, AI gets only the original URL and basic details until you approve the work. Access to phixiv viewing links and first image URLs requires separate approval for cloud and local sharing.

Ask your AI assistant to save a conversation summary as a note. The device that set up cloud sharing [automatically applies changes you allow](https://truefav.github.io/guide/en/#ai-auto-apply) when you open the library or sync. Automatic text replacements require a match with the version the AI read. Android offers a separate background option.

[FAQ](https://truefav.github.io/about/en/#faq) · [Offline guides in Japanese](docs/start.md) · [Supported browsers](docs/browsers.md)

<!-- source-only -->

## Run from source

This source tree is for TrueFav **0.27.0**. Chrome reviews the main extension and TrueFav New Tab separately, so their release dates may differ. Freeing up space in the web app after transfer requires 0.19.4 or later in both apps. [Check which version is open](https://truefav.github.io/guide/en/#version) · [changelog](CHANGELOG.md).

Use Node.js 22.18 or later. From the project root, run the following commands. Leave the connection settings blank for local saving and search.

```sh
npm run setup:config
npm ci
npm run dev
```

Append `?demo=1&tour=1&lang=en` to the displayed URL. Use `?demo=1` to explore without the tour. The demo language does not change your saved preference.

Run `npm run build` and [load `dist` in Chrome](docs/guide.md#chromeに読み込む). Run `npm run build:web` for the web app or `npm run verify` for the full checks.

Developer guides in Japanese cover [setup](docs/development.md), [social integrations](docs/integrations.md), [adding import sources](docs/migrations.md), [new features](docs/features.md), [hosting an MCP server](remote/README.md) and [releases](docs/release.md).

## Feedback

[Report a bug](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

Issues are public. Use fictional examples and omit personal data, authorization codes, private links and backups.

<!-- /source-only -->

- **You can still read your cards if TrueFav goes offline.** Save [an offline HTML file](docs/continuity.md) to search notes and articles and view attached images in a browser. You can also extract a JSONL backup from the file.
