# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

Save social posts, articles, links to cloud files and your own notes in one searchable library. Tag a card or jot down why you kept it. **No account is required to save and search in your browser.**

**[Open the web app](https://truefav.github.io/)** · **[Add to Chrome](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=en)** · [Take the guided tour](https://truefav.github.io/index.html?demo=1&tour=1&lang=en) · [About TrueFav](https://truefav.github.io/about/en/) · [User guide](https://truefav.github.io/guide/en/)

On the tour, save a fictional café, find it by searching for “window seat” and see what an AI assistant might infer about your taste. The 24 sample cards stay separate from your library. The reply is prewritten and the tour never contacts an AI service.

Watch on YouTube in [English](https://youtu.be/fPPxbu9TdSM) or [Japanese](https://youtu.be/g6xLjA_367w).

![The English TrueFav demo showing saved posts, articles and notes as cards](web/about/en/gallery.png)

## Give your AI assistant an external memory

With TrueFav MCP (Model Context Protocol), your assistant can search the cards you choose, even in a new conversation. Try tagging a few illustrations **Cover ideas** and noting what you like about each one. Share that tag and your notes, then try this prompt.

> Which color combinations keep coming up in my notes on “Cover ideas”? Link to each example and suggest two palettes for my next book.

**AI sharing is off by default.** Start with one non-sensitive card in **Settings → AI integration**. In the card editor, open **AI sharing for this card** to preview what you’re sharing.

- **[Connect ChatGPT or Claude through the cloud](https://truefav.github.io/guide/en/#cloud-mcp).** TrueFav puts a searchable copy in your Google Drive or Dropbox. You can search it for 7 days after the last successful update, even when your computer is off. New connections to the official server also offer 30 or 90 days. The server processes shared content temporarily.
- **[Use Codex or Claude Desktop on your computer](https://truefav.github.io/guide/en/#mcp).** Export selected cards to a dedicated file and point the [local MCP server](mcp/README.md) at it. Start with read-only access. Your AI app may still send results to its provider.

Choosing **All cards** includes untagged and future cards. Notes and file cards are separate options. To share captured article text in the cloud, enable [split storage](https://truefav.github.io/guide/en/#split) and grant permission for article text. Cloud AI sharing excludes image attachments and original files. **A connected assistant can retrieve every shared card.** Results may remain in chat history after you disconnect.

Enable write requests to let your assistant propose a note summarizing a conversation. You can approve additions and appended text together. Review each replacement individually.

## Save your first card

- **[Web app](https://truefav.github.io/guide/en/#save)** — Paste a link in **Add URL**, or use **Add note** without a link. You can also [share from your phone](https://truefav.github.io/guide/en/#mobile) or [save a file link](https://truefav.github.io/guide/en/#files).
- **[Chrome extension](https://truefav.github.io/guide/en/#chrome)** — Right-click a page to save it. [Social integrations](https://truefav.github.io/guide/en/#social) can prompt you to save new likes on X. [Search](https://truefav.github.io/guide/en/#search) by title, author, tag, note or article text captured by the extension.

The first time you open the library after installing the extension, choose the sites you use. Only X is on by default. You can skip this step and change your choices later in settings.

**The web app and extension store cards separately.** In the same Chrome profile, copy cards from the official web app once or [sync both libraries](https://truefav.github.io/guide/en/#sync) with the same cloud account. With version 0.19.2 or later on both sides, choosing a default library changes which one opens without moving cards.

## Use your cards across devices

To use your cards on your phone and other devices, we recommend [syncing with Google Drive or Dropbox](https://truefav.github.io/guide/en/#sync). Sync is off by default. If your computer breaks, connect TrueFav to the same account on a new device to recover cards that finished syncing.

**Deletions sync both ways.** Keep a separate [JSONL backup](https://truefav.github.io/guide/en/#backup) of each library, especially before syncing or updating. Keep originals of linked files separately. Loading previews may contact external sites even before you save.

[FAQ](https://truefav.github.io/about/en/#faq) · [Offline guides in Japanese](docs/start.md) · [Supported browsers](docs/browsers.md)

<!-- source-only -->

## Run from source

The web app and this source tree are on **0.19.4**. The Chrome Web Store release may follow later. Freeing up space in the web app after transfer requires 0.19.4 or later in both apps. See the [changelog](CHANGELOG.md).

Use Node.js 22.18 or later. From the project root, run the following commands. Leave the connection settings blank for local saving and search.

```sh
npm run setup:config
npm ci
npm run dev
```

Append `?demo=1&tour=1&lang=en` to the displayed URL. Use `?demo=1` to explore without the tour. The demo language does not change your saved preference.

Run `npm run build` and [load `dist` in Chrome](docs/guide.md#chromeに読み込む). Run `npm run build:web` for the web app or `npm run verify` for the full checks.

Developer guides in Japanese cover [setup](docs/development.md), [social integrations](docs/integrations.md), [new features](docs/features.md), [hosting an MCP server](remote/README.md) and [releases](docs/release.md).

## Feedback

[Report a bug](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

Issues are public. Use fictional examples and omit personal data, authorization codes, private links and backups.

<!-- /source-only -->

[Privacy policy](docs/privacy.en.md) · [Maintenance and data migration](docs/continuity.md) · [MIT license](LICENSE.txt) · [Name, logo and assets](ASSETS.md)
