# TrueFav — Likes and bookmarks

Save as you browse. Forgot where you saw it? Search posts, saved article text and notes with the words you remember.

---

Where was that café with a window seat?

Search “window seat” across saved posts, articles and notes.

Save posts, pages, art and cloud links with a like or right-click. No TrueFav account needed.

Your favorites stay with you.

- Save and search locally. Sync to your cloud. We store no cards or notes.
- Read HTML exports offline or restore from HTML or JSONL even if TrueFav closes.
- Anyone can build on the MIT-licensed code.

Our cloud AI server processes queries and shared content temporarily. It keeps credentials, expiry and file verification data.

### Save what catches your eye

Only X is on by default. TrueFav reads liked posts and asks before saving. “Apply selection” requests access to added sites. Change triggers in Social sites.

If TrueFav detects a like but saving fails to start, it warns you. If the post is missing, use Add URL.

- Paste a URL or use a shortcut. Add tags, notes or a removable thumbnail.
- Right-click a YouTube channel to set a video’s creator.
- Linking cloud files leaves originals and permissions untouched. Drive uploads are optional.

### Find the source

Revisit matching passages and saved posts linking to them. Preview and edit tags in bulk.

### Optional AI

“What do my saved cafés and notes say about my taste?”

MCP lets AI search selected cards across chats. Preview sharing locally.

Cloud AI note changes need approval. Approve additions in batches, replacements individually.

### Move your library

Import bookmarks by folder (HTML), Evernote notes by tag (ENEX) or selected Markdown files. Notes retain plain text, including Markdown metadata. Attachments and encrypted ENEX sections are excluded.

Right-clicks save to the extension. Set it as default at https://truefav.github.io/

Copy web app cards locally. Imports use the extension’s sync and AI settings. Back up both libraries before syncing. Deletions sync too.

On 0.19.4+ in one Chrome profile, “Free up web app storage” checks for a match. Confirm to stop web sync and delete this PC’s web copy.

Backups & data shows storage, last sync and cards lacking a verified external copy.

### Privacy

Local saves and searches send us no cards, notes or queries. Sync and AI default to off. Sync includes cards, articles, notes and attachments but no original files.

Images and link checks contact sites even without sync. Previews contact image hosts and may send post IDs to public APIs before saving. Supported articles save up to 50,000 visible characters by default, including signed-in content. Disable in General.

Allow phixiv once to prefer uncropped covers for past and future pixiv saves. With extra site permission, the extension queries phixiv directly by artwork ID for missing image paths as cards appear. This service sees your IP and image paths. Disable in General.

### AI access

- Connect Google Drive or Dropbox separately for plain-text search data and requests.
- Share by tag or opt into all present and future cards. Notes and file cards need permission. Trash, attachments and originals are excluded.
- New connections include phixiv links for shared pixiv art by default. This is separate from covers. You can opt out before sharing. Existing settings stay. Opening a link sends phixiv the artwork ID.
- Standard (4 MiB) covers the first 2,000 characters per post, summary or permitted note. No article text.
- Split storage allows a 4 MiB index and eight 4 MiB detail files. Search covers 240 characters per field. Opt into notes up to 100,000 characters and non-searchable article text up to 50,000 separately.
- AI can read permitted details and tags on all shared cards. Search expires 7 days after updates, or 30 or 90 on eligible new connections. Failed updates can leave stale data. Cloud files and AI history can outlast disconnection.
- Local MCP can automate authorized additions and appends.

Screenshots use fictional data.
https://github.com/TrueFav/TrueFav
