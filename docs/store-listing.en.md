# TrueFav — Likes and bookmarks

Save links to posts, videos, artwork, articles and cloud files in one place. Search your collection and organize it with tags.

---

Search posts, art, articles, cloud file links and notes together. No TrueFav account needed.

Tag a sunset illustration “book cover.” Forgot the artist? Search for “cover” to find it and your tagged notes.

### Save what catches your eye

On first launch, choose from nine social sites. Only X is on by default. TrueFav reads posts you like there and asks whether to save them. Click “Apply selection” to request access only to the sites you add. You can skip setup and change sites or triggers later in Social sites. Updates keep your settings.

- Right-click a page, paste a URL or use a shortcut. Add tags, a note or a thumbnail before saving. Remove thumbnails anytime.
- Save pixiv art and YouTube videos. Set a channel as the creator.
- Save Google Drive, Dropbox or OneDrive links without reading files or changing permissions. Preview and index supported files. Drive uploads are optional.

### Find the source

Search “cloth filter” to find the passage in a saved café article, then jump to the post that linked to it.

### Ask AI about your collection

“Looking at my notes and art descriptions, which colors do I keep coming back to?”

Use ChatGPT, Claude or another MCP client to search selected cards across chats. Preview sharing and update status locally.

Enable cloud requests to let AI propose notes. TrueFav only applies changes you approve. Approve new notes and additions in batches. Review replacements individually.

### Switch or sync

Right-click saves go to the extension. At https://truefav.github.io/ you can make it your default. The launcher only checks for the extension and asks it to open.

The libraries are separate. “Transfer from the web app” copies cards locally. Copies use the extension’s sync and AI settings. To use your phone or recover synced cards on a new PC, back up both libraries and sync with the same Google Drive or Dropbox account. Deletions sync too.

After a transfer, “Free up web app storage” checks for matching data. Confirm to stop web sync on this PC and remove only its web copy. Extension and cloud cards stay intact. Use version 0.19.4 or later of both apps in the same Chrome profile. See storage usage in Backups & data.

### Privacy

Local saves and searches send no cards, notes or queries to the developer. Sync and AI sharing are off by default. Sync sends existing cards, article text, notes and attachments to your cloud, excluding original files.

Images and link checks can contact sites even without sync. Before saving, previews contact image hosts and public APIs like Bluesky’s may receive post IDs. By default, TrueFav saves up to 50,000 visible characters from supported articles, including signed-in content. Disable this in General.

### AI access

- Connect Google Drive or Dropbox separately. Your cloud stores search data and requests in plain text. The official MCP server stores credentials and expiry dates. It processes queries and shared content temporarily without keeping cards or notes.
- Share by tag (default) or include all current and future cards. Notes and file cards need separate permission. Trash, attachments and originals are excluded.
- Standard sharing allows 4 MiB. Search covers the first 2,000 characters per post, summary or permitted note. No article text.
- Split storage allows a 4 MiB index and up to eight 4 MiB detail files. Search covers the first 240 characters per field. Opt into longer notes (100,000 characters) and saved article text (50,000) separately. Article text is not searchable by AI.
- AI can retrieve permitted details and tags for every shared card. Search expires 7 days after updates, or 30 or 90 on eligible new connections. Failed updates can leave old data accessible. Cloud files and AI history may remain after disconnecting.
- Local MCP can automate authorized additions and appends.

TrueFav is open source. Screenshots show fictional data.
https://github.com/TrueFav/TrueFav
