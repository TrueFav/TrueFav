# TrueFav — Likes and bookmarks

Save links to posts, videos, artwork, articles and cloud files in one place. Search your collection and organize it with tags.

---

Save posts, artwork, videos, articles, cloud file links and notes in your browser. Search them together. No TrueFav account needed.

Write “for my next book cover” on a sunset illustration. Forget the artist? Search for “cover.” Add a note without a URL and tag both to revisit them together.

### Save what catches your eye

- Right-click a page, paste a URL or use a shortcut. Add tags, a note or a thumbnail before saving. Remove the image anytime.
- By default, TrueFav reads posts you like on X and asks whether to save them. Choose sites and triggers. Save pixiv art and YouTube videos, and assign a channel as the creator.
- Save Google Drive, Dropbox and OneDrive links without reading the files or changing permissions. Preview and index supported files. Upload originals to Drive only if you choose.

### Find the article behind a post

Search “cloth filter” to find the line in a saved café article. Jump to a saved post linking to it. Filter by Images or search titles, posts and notes.

### Start a conversation with AI

“Based on my notes and saved cover art descriptions, what colors do I keep coming back to?”

Connect ChatGPT, Claude or another MCP client to search selected cards across conversations. Preview sharing scope and update status locally in the card editor.

Allow cloud write requests to have AI propose saving your conclusions as a note. Approve additions or appends in batches in TrueFav. Replacements require individual approval.

### Web app users

Right-click saves go to the extension. Open https://truefav.github.io/ in the same Chrome profile and make the extension your default. TrueFav prioritizes your current window. Change the default anytime.

The launcher only checks for the extension and asks it to open. To transfer cards, copy locally or back up both libraries and use the same cloud account to sync changes and deletions. Imported cards follow the extension’s sync and AI settings.

### Data and storage

Local saves and searches keep cards, notes and queries private from the developer. Sync and AI sharing are off by default. Sync sends existing cards, article text, notes and attached images to your chosen storage. Original files are excluded. See backups and storage estimates in General.

Images and link checks may contact other sites even without sync. Before saving, previews contact image hosts and public APIs like Bluesky’s may receive post IDs. By default, saving a supported article captures up to 50,000 characters of visible text, possibly including signed-in content. Turn this off in General.

### AI access

- Connect Google Drive or Dropbox separately from sync. Search files and requests are stored in plain text in your cloud. The official MCP server retains credentials and expiry information. It processes queries and shared content temporarily without keeping cards or notes.
- Share cards with a chosen tag by default. Sharing all cards includes future additions. Notes and file cards each need permission. Trash, attached images and originals are excluded.
- Standard sharing allows 4 MiB, including the first 2,000 characters of each post or summary and permitted note. Article text is excluded.
- Optional split storage uses a 4 MiB total index and up to 8 detail files of 4 MiB each. Search covers the first 240 characters per field above. Separately opt into longer notes (up to 100,000 characters) and saved article text (up to 50,000) in details. AI cannot search article text.
- AI can retrieve all permitted details and tags on all shared cards. Search lasts 7 days after updates by default, or 30 or 90 on supported new connections. Failed updates may leave older data accessible. Cloud files and AI history may remain after disconnecting.
- Run MCP locally to optionally automate authorized additions and appends.

TrueFav is open source. Screenshots show fictional data.
https://github.com/TrueFav/TrueFav
