# TrueFav Privacy Policy

This policy covers the web app and browser extensions for TrueFav 0.21.3, 0.21.2, 0.21.1, 0.21.0, 0.20.6, 0.20.5, 0.20.4, 0.20.3, 0.20.2, 0.20.1 and 0.20.0, as well as the optional TrueFav New Tab 1.1.2, 1.1.1, 1.1.0 and 1.0.0 extension. It also covers the web app and browser extensions for TrueFav 0.19.9, 0.19.8, 0.19.7, 0.19.6, 0.19.5, 0.19.4, 0.19.3, 0.19.2, 0.19.1 and 0.19.0, the Chrome extensions for TrueFav 0.18.5, 0.18.4 and 0.18.3, the browser extensions for TrueFav 0.18.2, the live web app and PWA, the standalone demo and TrueFav MCP. Created 2026-12-15. Updated 2026-12-23.

**When you save items normally or search your library, TrueFav does not send the contents of your cards or notes, or your search terms, to the developer.** Your browser stores your cards and the article text used for search. Cloud sync, automatic backups, AI sharing, automatic MCP file updates and weekly link checks are off by default.

- **Sync between devices.** Your browser sends data directly to the storage provider you choose. Synced data does not pass through the official TrueFav server.
- **Official cloud AI integration.** The official TrueFav server temporarily reads shared content to process searches and requests for changes from AI clients. **The official server does not store the contents of your cards or notes.** It keeps credentials, expiry information and other details needed for the connection. Shared files and change requests are stored in your own Google Drive or Dropbox. Search results may remain in your AI chat history.
- **Connections to other sites.** Even if you use neither sync nor AI integration, TrueFav contacts other sites to display images, retrieve post information and check links, among other things. The web host and the sites you connect to may receive your IP address, the time of the request, browser information and similar details.

## What TrueFav stores and why

- **Saving, organizing and searching.** To display, find, link and edit cards, TrueFav uses page URLs and titles, posts or selected text, descriptions, authors’ names and identifiers, profile image and media URLs, links, the action that triggered a save, save and publication dates, tags, notes, manually attached images and their sharing settings, among other details. A saved URL may include search terms or a string that grants access to an unlisted resource. In 0.20.1, 0.20.2 and 0.20.3, Advanced lets you record source sites automatically or add them to saved cards. Changes sync to other devices if sync is enabled.
- **Full-text article search.** When you save a supported article, the extension captures up to 50,000 characters of the text displayed on the page. This is on by default and may include information visible after sign-in. Turning it off in Advanced (General or “How to use” in earlier versions) stops new captures and updates on subsequent visits. Previously captured text remains available for search and sync.
- **Device settings.** To provide the features you use, TrueFav keeps your language and card layout, permitted sites and save actions, link check results, automatic backup history and access information for files or folders you choose. It uses browser storage such as IndexedDB, extension storage and Web Storage. The extension and web app have separate storage.
- **Saved searches and pins.** Each library stores search names, terms, filters and pinned tags in your browser. Regular sync, AI sharing exports, JSON and CSV exclude these preferences. Tags on cards do sync. Adding or removing a sharing tag, including in a batch edit, can change which cards AI can access.
- **Data protection.** From 0.19.6, the browser records the type and time of the last confirmed external backup, along with the card IDs, update times and article text hashes it included. These records help check whether your latest data was written outside the browser. They exclude card contents and file paths. For ordinary downloads, only the start time is recorded. TrueFav cannot verify completion or detect if you later move or delete a file.

### Suggested page images

In web versions 0.18.2, 0.18.5, 0.19.0, 0.19.1, 0.19.2, 0.19.3, 0.19.4, 0.19.5, 0.19.6, 0.19.7, 0.19.8, 0.19.9, 0.20.0, 0.20.1, 0.20.2 and 0.20.3, your browser contacts the destination directly when you paste a public HTTPS page URL on its own or select the option to look for a page image, even before you save. It sends no cookies or referrer when looking for image URLs near the beginning of the page. Automatic lookup is on by default. Turn off image lookup on URL paste before pasting to disable it in this browser.

In web versions 0.18.5, 0.19.0, 0.19.1, 0.19.2, 0.19.3, 0.19.4, 0.19.5, 0.19.6, 0.19.7, 0.19.8, 0.19.9, 0.20.0, 0.20.1, 0.20.2 and 0.20.3, TrueFav can extract a single link locally from text you paste into the URL field. Extracting a link from text does not trigger automatic image lookup. Review the content and remove any text you do not want to keep before saving.

In Chrome extension versions 0.18.4, 0.18.5, 0.19.0, 0.19.1, 0.19.2, 0.19.3, 0.19.4, 0.19.5, 0.19.6, 0.19.7, 0.19.8, 0.19.9, 0.20.0, 0.20.1, 0.20.2 and 0.20.3, saving a page via the context menu or a keyboard shortcut reads image URLs from the open page’s metadata. The extension does not fetch the page again to look for images. Chrome extension 0.18.3 does not include this feature.

**Displaying a suggested image contacts the image host, even before you save.** Displaying the chosen image on a card also contacts the host. No referrer is sent, but the browser may send cookies depending on its settings.

For ordinary web pages, choosing a suggested image is optional and off by default. When you select one and save, TrueFav records the image URL on the card and includes it in sync and regular backups. It does not store the original image or include the image URL in MCP exports. If you save without selecting a suggestion or clear the selection while editing and save, TrueFav records only your choice to use no image.

### Information used to compare note changes

TrueFav automatically keeps unsaved drafts on this device only (note text, the title for a standalone note, the card ID for a saved card or identifying information for a URL being added), excludes them from cloud sync, AI sharing and backups, and deletes them when you save the note or choose to discard the draft.

To prevent accidental overwrites of notes edited on another device, this browser keeps the previous note and its update time for an existing card in the sync queue. From just before transmission until the storage provider confirms the save, TrueFav also keeps the outgoing note and its update time to check the result if the connection drops.

Even if you clear a note, the previous text may remain on the device until sync completes or you permanently delete the card. This also applies if you do not use sync. These comparison records are excluded from cloud uploads, JSONL backups and MCP exports.

### File cards

TrueFav stores cloud links as complete URLs, including any sharing tokens. When you save an open file in the extension, it uses the URL and tab title to identify the file name and format. Preview and Open in cloud open the destination in another tab. Pasting a link alone does not fetch the file. These services are excluded from weekly link checks, but manual checks may contact them.

**TrueFav sends the original file to Google Drive only when you select Upload to Drive while connected and save.** It stores files up to 100 MiB in a private folder named `TrueFav Originals` at the root of the connected My Drive. It also records a SHA-256 checksum in Drive to reuse identical originals. For Dropbox and OneDrive files, you can register links only.

When creating a cover and search data, TrueFav reads the file you specify in one of two ways.

- **Select the same file.** Your browser reads the local file without uploading it. TrueFav also checks the format to help prevent accidental use of a backup or sync record.
- **Build from Drive.** You manually retrieve a file that TrueFav has permission to access from the connected Google Drive. The limit is 16 MiB.

The browser stores the file name, size, checksum, a small cover if available and a bit sequence for search. The sequence records hashed combinations of characters from the text. It may be possible to infer whether a particular term appears. The cover may reveal part of the content. Take care on shared devices and use the option to remove the cover and search data from this device when you no longer need them. Searching does not retrieve the linked original.

**Sync, backups and MCP sharing exclude original files, local paths and read permissions, extracted text, automatically generated covers and search bit sequences.** Sharing URLs and titles recorded on cards are included in regular sync, JSONL, JSON and CSV. Older local file cards may also include the file name, size, modification time, checksum and a link for opening the file on another device.

After setting a cloud link, you can remove a copy or reference saved by an older version from the device file menu. Once permanent deletion of a card reaches a device, TrueFav also deletes its cover, search data and older copies or references on that device. Originals uploaded to Google Drive and files on your device remain.

### Video thumbnails

From 0.19.9, when you save a YouTube or Niconico video page in the extension or revisit a saved video with site integration enabled, TrueFav checks the image host and video ID in the page’s metadata. Only a matching thumbnail URL is saved on the card. Regular sync and backups include this URL. MCP sharing excludes it.

Pasting a video URL into the web app alone does not fetch a thumbnail. To display a saved thumbnail, your browser contacts the image host directly without sending a referrer. TrueFav does not attach an image file automatically. Manual attachments take priority, and a thumbnail removed in the editor stays off.

### pixiv covers

When you save an illustration or manga in the extension, or revisit the work while integration is enabled, TrueFav records the thumbnail URL for that work from the images or metadata on the page. The URL is included in sync and regular backups and excluded from AI sharing. TrueFav does not automatically attach the image file.

By default, displaying the card contacts the image host (embed.pixiv.net or i.pximg.net). If the URL is missing or the image cannot be opened, TrueFav loads the sharing image using the work ID. Displaying a card can still cause a request after you turn off integration. TrueFav skips this request if you attached an image manually or removed the cover.

TrueFav 0.20.4 includes an optional plugin for phixiv, a third-party service. Covers are off by default. Turn “Show pixiv covers via phixiv” on or off in Advanced. This setting applies to automatic covers for past and future saves in this browser. Updates preserve your previous choice, original pixiv links, custom covers and hidden covers.

When you turn this on in the Chrome extension, it requests additional access only to `www.phixiv.net`. If the image location is unknown, the extension sends the artwork ID directly to phixiv when displaying the card. It uses only the path to the first image from the response. The web app uses phixiv only when it already knows the image location. If a saved image path fails, the extension also sends the artwork ID to phixiv once to check for a new path when the card is in view.

The lookup sends the artwork ID and your IP address to phixiv. Loading the cover also sends the image path. These requests go directly to phixiv without passing through TrueFav servers. If the image is unavailable, TrueFav uses the usual preview.

In AI integration, you can choose whether to give AI links to view pixiv artwork independently of the cover setting. Starting with 0.20.4, these links are off by default for new cloud connections and new automatic updates on your PC. Existing connections and sharing choices stay the same.

If enabled, TrueFav uses only the artwork ID from each shared work’s URL to build a link to phixiv, a third-party service. AI receives that link alongside the original URL. TrueFav does not open the link. When an AI app or browser opens it, phixiv receives the artwork ID and connection details such as the requester’s IP address. The request may be redirected to pixiv.

### Author names and icons

TrueFav stores manual author settings per card. It crops a file chosen as an icon to a centered square and converts it to a still WebP image of up to 192 × 192 pixels and 32 KiB. Choosing an external icon from history stores its image URL. Displaying it or viewing history may contact the image host.

The history picker uses your saved cards, excluding cards in the trash and the one you are editing. TrueFav does not store a separate author history. Names and icons already copied to other cards remain after you delete the original card.

Author names and icons are included in sync when enabled, regular backups, JSON and CSV. MCP sharing files and search results returned to AI include author names but exclude author icons and their URLs. If you configure MCP to use a regular backup, the server reads the entire file.

For YouTube videos, you can confirm and register a channel you enter or select via the context menu. Registration does not contact YouTube for channel details. TrueFav strips trailing sharing parameters and includes the link in sync, regular backups, JSON and CSV. The channel field’s link is excluded from MCP sharing. A handle entered as the author name is treated like any other author name.

### “Show site icons” in the web app

The option is preselected during setup. The web app waits until you select “Apply selection” before fetching icons. “Not now” leaves the option off. You can change it in Advanced. Your choice stays in this browser and does not sync.

When enabled, your device requests `/favicon.ico` directly from public HTTPS sites as cards for ordinary web pages come into view. If a site redirects the request, your device also connects to the image host. Each host sees your IP address and the time of the request. All requests, including redirects, omit the saved page’s path, search terms, cookies and referrer. TrueFav uses no third-party icon service. Your browser may cache icons. TrueFav does not save them to cards or sync them. Images you set manually and built-in service logos take priority.

## The browser extension and other sites

- On a fresh install of TrueFav for Chrome 0.19.4 or later, only X is enabled by default. Opening the extension library for the first time shows “Choose your social sites” without requesting additional access. When you select “Apply selection”, the extension requests the additional permissions needed for the sites and features you select. “Not now” keeps the defaults. Upgrades preserve your settings. Use “Social sites” to change sites or add individual Misskey or Mastodon servers later.
- When you open Social sites, change a setting or check again, the extension checks site access and whether relevant regular tabs have the current settings on your device. This check does not retrieve posts, save a list of tabs or send that list anywhere.
- From 0.19.8, the extension briefly checks the state of buttons you press in regular tabs to warn you about possible missed saves. Warning status stays in that tab’s memory for up to 10 minutes. Settings diagnostics receive only a flag indicating whether a warning is present. The check does not log posts or URLs or send them to the developer.
- TrueFav searches saved links on your device in the in-page sidebar (Chrome 0.20.1, 0.20.2 and 0.20.3) or the side panel (0.19.9 and 0.20.0). The extension stores your default view, tag and social site filters, and toolbar icon preference locally. These settings are excluded from sync and AI sharing. These filters leave your main library and automatic saves unchanged.
- When you select “Save this page” in the sidebar or side panel, the extension checks the active regular tab at that moment. Reading page information requires access to the site. Your usual sync and AI sharing settings apply to saved cards.
- In 0.20.0, 0.20.1, 0.20.2 and 0.20.3, while the side panel or sidebar is open, the extension checks on your device whether you have saved the current page. It does this only when a permission such as `activeTab` lets it read the URL of the active regular tab. This check does not record browsing history. Display settings and pinned card IDs stay on your device and are excluded from sync and AI sharing.
- Versions 0.20.1, 0.20.2 and 0.20.3 of TrueFav for Chrome use `scripting` to display the sidebar in all open regular tabs it can access, including the tab where clicking the toolbar icon grants temporary access (`activeTab`). Width and auto-hide delay stay on your device. Closing the sidebar manually closes it across this Chrome profile and pauses automatic opening until you reopen it. The timer hides it only on the current page. “Open the sidebar automatically on all sites” is off by default. Turning it on requests permission to read and change data on all HTTP and HTTPS sites. Turning it off leaves site permissions in place. You can manage them separately in Chrome. Manage the sidebar and pinned links for new tabs under Advanced → Sidebar.
- “Open from other extensions” stores approved IDs only on your device. No extensions are allowed by default. Only compatible extensions you authorize can request that TrueFav open the sidebar. Web pages cannot make this request. This grants no additional site access. The reply indicates only whether the request was accepted. It contains no URLs, cards, searches or sidebar state.
- “Show site icons” is preselected during setup in Chrome. Only after you apply your selection and grant the optional `favicon` permission can the library and in-page sidebar use icons from Chrome on this device. “Not now” leaves the option off. The extension does not fetch these icons from external sites, store them or sync them. Turn off “Show site icons” in Advanced to revoke the permission. In versions up to 0.21.0, open Sidebar in Advanced to find this option. Updates keep your existing setting. In versions 0.20.1, 0.20.2 and 0.20.3, the default was off.
- Displaying or searching the sidebar does not record browsing history or send your cards or search terms to the developer or the site you are viewing. People viewing your shared screen may see links and notes in the sidebar.
- Fresh installs of TrueFav for Chrome 0.20.6 and later enable “Include web search” and “Show search suggestions on new tabs”. You can turn either off under Advanced → Quick search. Both default to off in 0.20.1–0.20.4. Updating the main extension or New Tab preserves your settings, including defaults you never changed.
- In the Chrome extension 0.20.3, “Prioritize frequent and recent links” is off by default. If enabled, this device stores the card ID, open count and last open time for up to 200 saved links selected from Quick search, the sidebar or tf in the address bar. Search terms are never logged by this feature. These records are excluded from sync, AI sharing and backups. Turning the option off clears them.
- The main extension requires Chrome’s `search` permission in 0.20.6 and later. With web search on, submitting without selecting a suggestion opens a regular URL directly or sends your query to Chrome’s default search engine. This applies to the sidebar, centered search box, tf mode in the address bar and compatible new tabs. TrueFav does not send queries off your device as you type. Chrome’s own address bar behavior depends on your browser settings. Selecting a saved link connects you to that site. Searches in the main library stay on your device.
- “Suggest open tabs” is independent of web search and off by default. TrueFav requests Chrome’s `tabs` permission only when you turn it on. It matches your input on this device against the titles and URLs of other HTTP and HTTPS tabs in regular windows. Selecting a match switches to that tab. Incognito tabs are excluded. TrueFav does not save, sync or transmit your tab list outside this device.
- The optional TrueFav New Tab extension passes your input to the main extension when you submit a search. With New Tab 1.1.0 or later and main extension 0.20.1 or later, “Show search suggestions on new tabs” also lets New Tab send your input locally to the main extension as you type and receive saved link titles and URLs. Only if “Suggest open tabs” is also on does New Tab receive matching tab titles, URLs and tab IDs for switching. New Tab stores only your choice of main extension on this device and makes no server requests itself.
- The main extension sends the companion only the display names and URLs of pinned cards, and only if you turn on “Show pinned links on new tabs.” Anyone opening a new tab may see sensitive details such as sharing tokens in these URLs. Opening a link connects your browser to that site.
- Starting in 0.19.5, links to the Chrome Web Store include fixed values such as the link location and language. When you follow a link, Google receives those values for store listing analytics. We do not add cards, search terms or individual user identifiers to those links.
- The extension runs a script on X (Twitter). By default, liking a post opens a confirmation screen before saving. You can also enable bookmarks. The extension checks the button label, its selection state and the associated post on your device. If you turn off confirmation, a supported action saves the item immediately. Undoing the action on the original site does not delete the saved card. The web app does not save posts automatically in response to actions on social sites.
- The extension uses the open tab, context menu, keyboard shortcuts and scripts on the page to read the pages and posts you specify. Revisiting sites you have allowed may refresh saved article text or fill in missing details about a work or post. TrueFav has no feature that reads your entire browsing history.
- TrueFav may send a post ID, account name or similar information to Bluesky’s public API or a Misskey or Mastodon server you choose to check the destination or retrieve post information. This may happen before you confirm a save. Requests for posts through public APIs do not include login cookies.
- With Misskey integration enabled, choosing Favorite from a note’s menu causes TrueFav to check the response status of the request to add a favorite on that server. It checks in your browser for up to 10 seconds to determine whether the action succeeded. This check reads neither the request or response body nor the authentication token.
- If a Bluesky response indicates that an author or post should not be displayed to signed-out users, TrueFav does not import the author, post text or posting time from that response. It does not automatically delete previously saved information.
- When you view a list, TrueFav may load author icons, thumbnails or artwork from hosts identified by saved URLs, including URLs in imported files. Opening an Instagram embed connects to Instagram. Cookies may be used depending on the service and browser settings.
- A link check sends a HEAD request directly to the URL. Manual checks may include HTTP URLs or query strings. The extension’s weekly checks cover only HTTPS URLs without a query string on sites you enable. TrueFav sends no cookies, referrer or URL fragment and does not follow redirects. Results stay on this device and you can clear them. Turn off scheduled checks separately.

The extension requests site access as needed for each feature. Your browser may retain permissions after you disable a feature. Review any permissions you no longer need in the extension manager as well.

## Choosing a default library in Chrome

When you open the official web app’s home page in desktop Chrome (web version 0.19.2 or later), TrueFav checks locally whether a compatible store extension is available so it can offer an initial choice. Neither the web app nor the extension reads card content or counts as part of this check.

If you choose the extension, the official web app asks it to open the library on future visits. If you choose the web app, it skips the extension check on future visits. The choice is stored in this browser as site data for the official web app and is not synced to the cloud. You can change it under General → Default library.

The extension checks the sender URL and tab information provided by Chrome. Checking availability and opening the library transfer no cards, search terms, account information or credentials between the web app and the extension. Transferring cards is a separate action that you must choose.

## Bringing cards from the official web app into the Chrome extension

In Chrome Web Store version 0.19.1 or later, choosing to bring over data from the web app opens the official web app in the same Chrome profile and displays its card count and regular sync provider. The web app does not pass credentials, device settings or AI connection details to the extension.

- If you choose to use the same cloud storage, only the sync provider’s name passes from the web app to the extension. Connecting the extension to the same account starts the cloud sync described below.
- When you choose to copy cards, the web app transfers the same data as a JSONL backup with article text to the extension on your device. This includes URLs, notes, tags, manually attached images and their sharing settings, and saved article text. Original files are excluded. The extension imports the cards after you check the count and approve. Your cards remain in the web app.
- When both apps are on 0.19.6 or later, copying cards also transfers saved searches (including search terms) and pinned tags to the extension if you select that option.
- In extension version 0.19.2 or later, you can retry an interrupted copy on that screen. Closing it makes the retry copy unavailable. Cards already imported remain.

**Imported cards may become eligible for cloud sync and AI sharing under the extension’s settings.** Check Storage & sync and AI integration before importing.

## Freeing up web app storage on this PC

With the official web app and Chrome Web Store extension both on version 0.19.4 or later, select “Free up web app storage” in the extension, then “Compare”. The dedicated web app tab calculates hashes from cards (including notes, tags and attached images) and saved article text and passes them to the extension in the same Chrome profile.

The extension returns the comparison result, the positions of unmatched entries in the list and whether to suggest syncing or backing up. If you open the list of unmatched cards, the web app shows titles or excerpts from its own local data. The comparison exchanges no titles, URLs, notes, images, article text or credentials between the two apps. It sends neither content nor hashes to the cloud.

When both apps are on version 0.19.5 or later, the web app also sends the extension separate hashes of the card ID and fields such as notes for unmatched cards only. Each comparison uses a fresh random value when calculating these hashes. The extension reports which fields differ or whether its library has no card with that ID.

**TrueFav removes the verified local copies only after all items match and you select “Remove from the web app on this PC”.** The copies bypass Trash. In this profile, the web app stops syncing and clears its sync connection details, sync cache and file cache. It also clears its undo history for past AI changes to those cards. Automatic backups and records of earlier permanent deletions remain.

The extension becomes your default library. The removal does not sync or change data in the extension, in the cloud or on other devices. Other settings remain unchanged.

The web app records the time of removal in this browser. It uses that time to prevent a previously started sign-in from resuming sync and to offer recovery options if the extension cannot open.

## Profile storage and encryption in TrueFav 0.21.1

- **0.21.1**　Cards are copied or moved locally. The destination’s sync and AI sharing settings apply. Moving does not immediately erase the original from Trash, earlier backups or previously shared data. Backup dates and encryption status are recorded on this device and visible when locked. Note links resolve within the open profile.
- **Devices and accounts**　You can keep an additional profile on this device or connect it to the same Google Drive or Dropbox account as your main library or to a different account. Additional connections use the permissions described below for each provider. The browser stores account identifiers and credentials.
- **Lock and encryption**　If you choose a lock when creating an additional profile, TrueFav encrypts its cards, notes, attached images and article text on this device and in synced copies. Profile names and lock settings may remain visible. TrueFav cannot recover a forgotten password.
- **Device unlock (optional)**　When you set up a passkey for a locked additional profile, your device verifies your identity. TrueFav never receives your face or fingerprint data or device PIN. The passkey label uses TrueFav and a random identifier. Your profile name stays out of the label. TrueFav stores the credential ID and encrypted unlock key in this browser only. It does not send them to a TrueFav server or your sync provider. Your passkey provider may sync the passkey itself. Removing device unlock in TrueFav leaves the passkey with that provider.
- **Automatic backups**　If you enable encryption, TrueFav uses a dedicated password to protect backup history in this browser and future automatic backups saved to a folder. Existing external files remain unchanged. Without encryption, history and backup files are stored in plain text. The browser may retain permissions to access files and folders.
- **Manual backups**　When saving an encrypted backup (`.tfbackup`), you set its password separately. You cannot restore it if you forget that password. Standard JSONL, JSON, CSV, offline HTML and Markdown ZIP exports remain unencrypted even if you use a lock.
- **Connection tokens**　Even without a lock, TrueFav encrypts the tokens it stores in the browser for sync, additional accounts and cloud MCP using a non-exportable key specific to this browser. Connection details such as account names may remain visible. Code running with the same privileges as TrueFav can still use the key, and this protection cannot prevent actions during an unlocked session.
- **Sync on this device**　The profile picker reads names and lock settings before downloading any cards. A profile syncs when you select it for sync on this device and open it. The dedicated `TrueFav-Profiles` folder stores a separate copy of cards with attached images, deletion records and article text for each device that writes to it. Turning off sync leaves existing copies in place. Other devices and their cloud copies may retain older data until they sync again.
- **External connections**　Once you unlock a profile, loading suggested images or previews may disclose your IP address, the time and the requested URL or image path to external sites or content providers. Only Main supports AI sharing. From 0.21.3, the extension stores a default destination ID. You can save social and right-click captures to an open profile. Changing the destination during review applies once. Automatic backup settings and history are separate for each library. Locked profiles require separate backup encryption.

## Cloud sync

When you connect in Storage & sync, TrueFav syncs existing cards, notes, tags, manually attached images, article text, trash and deletion records with the storage provider you choose. **This includes notes and images excluded from MCP sharing.** Connections to storage use HTTPS. Compressing articles does not encrypt them. For the main library and additional profiles created without a lock, TrueFav sends the content to your storage provider without adding its own encryption.

In TrueFav 0.20.3, 0.20.2, the app keeps a record of Google Drive or Dropbox sync checks on this device. It compares the storage account and card versions against that record so it can skip downloading cards it confirms have not changed.

- **remoteStorage.** TrueFav uses the address you enter for WebFinger discovery, then connects to the identified authorization and storage endpoints. The scope is `truefav:rw`. Because endpoints vary by user, the extension requests access to all HTTPS sites.
- **Google Drive.** TrueFav uses Google authorization and the Drive API with the `drive.file` scope. It uses an email address or account identifier to check the account and uses metadata and content of folders and files the app can access for sync.
- **Dropbox.** TrueFav uses Dropbox authorization and APIs. It checks the destination using your email address or account ID and reads and writes metadata and content of the files being synced. When a dedicated app folder is configured, this applies within that folder.

To keep the connection active, TrueFav stores the destination, account information and access tokens in the browser, along with a Dropbox refresh token or sync cache when needed. It uses session storage and similar mechanisms for verification during authorization. Card exports exclude connection information.

Disconnecting stops sync in that environment. Your local cards and cloud files remain. To stop using the service, disconnect on each device and revoke permission with the provider. Manage cloud copies, history and trash with that provider.

## Files and sharing with AI

- Notes without a URL are stored on your device and synced when connected, like regular cards. Supported MCP versions exclude standalone notes, including titles and tags, unless you allow notes. Older versions may share the titles and tags as ordinary bookmarks. Use compatible versions on all synced devices and on the MCP server before enabling this feature.
- The AI inbox on your computer is off by default. Requests for permitted operations go into a separate local JSONL file. It can contain URLs, titles, tags, proposed notes, card IDs, timestamps and similar details. The inbox is unencrypted and the file remains after you stop using it. When you no longer need it, disable writes in MCP and delete the file.
- The inbox also accepts requests from applications that can write to it. You can choose to apply permitted new entries, tag additions and appended text automatically. Replacing a note always requires review. Regular sync, backup and AI sharing settings apply to the resulting cards. TrueFav keeps the latest 100 changes on this device for undo. History may contain the previous note or tags.
- JSONL, JSON and CSV exports include notes and manually attached images even when excluded from sharing. JSONL includes article text used for search. These formats are unencrypted. If you choose a synced folder as the destination, its provider may receive a copy.
- Offline HTML contains a JSONL backup for recovery. It can reveal private notes, attachments and article text. Keep the unencrypted file somewhere only you can access. The viewer does not load external images automatically. Opening an original link connects to its site.
- In version 0.21.0, choosing to import directly from Chrome prompts for the optional `bookmarks` permission. With your permission, the extension reads the bookmarks in your current Chrome profile once on your device to preview URLs, titles, dates added and the folder structure. It leaves your Chrome bookmarks unchanged and asks Chrome to revoke any permission obtained for this import after reading the list. You can also paste URLs in the web app or extension without granting this permission. Your current sync and AI sharing settings apply to cards you confirm and import.
- From 0.19.7, TrueFav can restore its offline HTML files and import browser bookmarks in HTML or Evernote notes in ENEX. It processes these files on your device without running scripts from the HTML. It skips ENEX attachments and encrypted sections. Your current sync and AI sharing settings apply to imported cards.
- From 0.19.8, you can select bookmarks by folder and Evernote notes by tag. For Markdown imports, TrueFav reads the files you select on your device. For each item you confirm, the file name becomes the title and the contents become a note. Check for private information and secrets in the text, including properties and links. Your current sync and AI sharing settings apply to imported items.
- From 0.20.6, TrueFav processes selected Markdown folders and supported images locally. Notes can include relative paths, aliases and resized local images. Importing tags is optional. Rendering Markdown does not automatically fetch remote images. Exported ZIP files are unencrypted and can contain the original markup, attached images, tags and source links. Other apps may contact external sites when opening the files.
- From 0.19.9, TrueFav reads exported Raindrop.io and Pocket CSV files on your device. It imports URLs, titles and saved dates for items selected by collection or tag, plus notes and excerpts from Raindrop.io. You can choose whether to keep collection names and tags. Images and highlights are skipped.
- You can import Notion pages as notes by extracting the ZIP and selecting the Markdown files. In 0.20.0, 0.20.1, 0.20.2 and 0.20.3, TrueFav can also read a database CSV on your device. Choose a URL column and optionally select title, tag and note columns to import links. TrueFav skips attachments and rows without links.
- In 0.20.0, 0.20.1, 0.20.2 and 0.20.3, TrueFav reads Hatena Bookmark HTML on your device. You can select links by tag and import their URLs, titles, saved dates and comments. Comments become notes. Keeping tags is optional. Items marked private are skipped. Your current sync and AI sharing settings apply to imported cards. Check comments and sharing tags before importing.
- In 0.20.0, 0.20.1, 0.20.2 and 0.20.3, TrueFav keeps a local index of card IDs and values calculated from URLs to help prevent duplicate saves of links to the same page. This index is excluded from sync and AI sharing.
- In 0.20.0, 0.20.1, 0.20.2 and 0.20.3, to let you undo a selective import, TrueFav keeps a copy of the newly added cards in this tab’s memory until you undo, start another import, reload or close the tab. Confirming undo moves only unchanged cards from that import to Trash. This change syncs to connected devices. Information already sent to AI cannot be recalled.
- From 0.19.6, JSONL and offline HTML include saved searches, search terms and pinned tags only if you opt in. Automatic backups have a separate option. Search terms may contain personal information. Turning these options off leaves earlier files and backup history unchanged.
- A JSONL restore backup includes unshared cards and notes. Use a separate file for MCP. Where TrueFav can select a destination directly, it cancels a manual JSONL save if it cannot verify that the destination differs from the file currently registered for MCP in that storage area. This check does not cover ordinary downloads, another browser or application, or files no longer registered.
- Automatic MCP file updates export cards with the personal tag you select when you open the library and after changes while it is open. The export includes URLs, post text or descriptions, authors, other tags and related details. Article text, notes and individually approved image attachments are included only if you select those options.
- If TrueFav cannot confirm the first export, it stops automatic updates and displays the file name. Shared content may already have been saved. Disconnect the AI client and check the file. Removing the settings leaves the file in place.
- Opening the library in a build without the MCP file updater pauses your previous sharing settings. Updates do not resume automatically when you return to a compatible version (0.14.0 or later). Earlier files still contain data while paused and an AI client may be able to read them.
- The local TrueFav MCP server runs on your computer and reads the entire JSONL file you specify to validate it. With a regular backup and no tag or source filter, it can search all eligible cards. For real data, searchable article text, notes, image attachments and file cards each require explicit permission at startup. Images also require permission on the card.
- File cards and bookmarks such as folders on supported services are excluded from AI sharing by default. If you pass `--files` to MCP and also select file cards for automatic updates, AI may receive full cloud sharing URLs, including links to originals stored in Drive. It may also receive file names, formats, sizes, modification times and other metadata from older local file cards.
- Links added to older local file cards to open files on another device are excluded from automatic MCP exports and results returned to AI. Links pasted in text or notes follow the sharing settings for that text.
- The local MCP server returns search results and other information to the AI client through standard input and output. The client may send the content to an external AI service that retains it in history. To stop sharing, disable the connection in your client, then stop automatic updates in AI integration (Data management in earlier versions). Check for files that could not be removed and old copies. Manage results already received through your AI service.

## Sharing with AI through the cloud

“Share with AI via cloud storage (MCP)” in AI integration (Data management in earlier versions) is optional. The official web app and Chrome Web Store versions 0.18.5, 0.19.0, 0.19.1, 0.19.2, 0.19.3, 0.19.4, 0.19.5, 0.19.6, 0.19.7, 0.19.8, 0.19.9, 0.20.0, 0.20.1, 0.20.2 and 0.20.3 have the official server URL filled in. Opening settings alone does not connect or share anything. If you select 30 or 90 days or split storage and click “Start sharing”, TrueFav checks that the specified server supports your settings before sending a connection code.

You authorize TrueFav MCP to connect to Google Drive or Dropbox separately from regular sync. Only use a server run by someone you trust. The server processes shared content, AI search queries, results and write requests. It returns results and other information to AI apps you authorize. The services you contact receive information such as your IP address. The AI service may retain results and requests. Before connecting, check its terms and settings for training and history.

- Official TrueFav MCP uses Google Drive permissions for files created with the dedicated app and other files in scope (`drive.file`), or access within a dedicated Dropbox app folder. To manage search files and write requests, it creates, lists, reads, updates and deletes folders and files. It does not reuse your regular sync connection.
- Sharing defaults to cards with a specified personal tag. Existing connections keep their selected scope. **If you choose “All cards” and confirm, this includes untagged cards and cards you save in the future.** Both options exclude cards in Trash. A connected AI can search and retrieve all shared cards. To change the scope, disconnect and set up sharing again.
- When you start sharing, TrueFav prepares the selected cards for search and saves them to your cloud storage through the server. The data includes identifiers, titles, URLs, authors, personal tags, dates and times, and post text or summaries. In either scope, note excerpts and standalone notes, and file card data including sharing links, require their respective permissions. TrueFav does not send attached images or original files.
- Standard sharing includes up to the first 2,000 characters each of post text or summaries and permitted notes. Article text saved for search is excluded. If the search file exceeds 4 MiB, TrueFav does not send its contents. Narrow the selection. If an update fails, AI may still access the last shared data until it expires.
- Search data and write requests are stored in your cloud as plain-text JSON. The default server uses Cloudflare Workers to process them and does not store card or request contents in its database. For authentication and access control, D1 stores encrypted cloud refresh tokens, connection identifiers, expiration times, shared file checksums and similar data. Workers KV stores AI app registration and authorization information. Your device stores connection credentials, settings and records of how requests were handled.
- TrueFav updates shared data when you open the list and after card changes. AI can search even when TrueFav is closed for **7 days by default** after the last successful update. Starting in 0.19.0, new connections to compatible servers, including the official server, also offer 30 or 90 days. Existing settings stay the same. If an update or stop request fails to reach the server, previous content may remain accessible for the selected period. To change the period, disconnect and set up sharing again.
- Write requests are off by default. Even when enabled, TrueFav applies only requests you approve on the device where you set up sharing. You can approve additions and appends individually or select several to approve together. Replacing a note always requires individual approval.
- A connection code expires in 10 minutes. A connection expires 90 days after it was established or sharing data was last sent. An hourly server task removes expired connection records from D1. Expiration alone does not delete cloud files or AI service history.
- “Disconnect” stops AI access through that connection, removes the server connection record and attempts to delete cloud search files. Check your cloud storage for pending requests, files that could not be deleted, trash and history. If the disconnect request does not reach the server or you lose your device, revoke the MCP app’s permissions at your storage provider. When you finish using the integration, disconnect it in the AI service too.

### Splitting search data across files

In the official web app and Chrome Web Store versions 0.19.1, 0.19.2, 0.19.3, 0.19.4, 0.19.5, 0.19.6, 0.19.7, 0.19.8, 0.19.9, 0.20.0, 0.20.1, 0.20.2 and 0.20.3, you can select “Split search data into files” for a new cloud AI connection. This is off by default. Earlier versions and existing connections keep their sharing scope.

**Once you click “Start sharing” and confirm, TrueFav saves the index and permitted details to your cloud in plain text before AI reads them.** It saves them again when sharing is updated. The server reads the index for searches. When AI asks for details of a specific card, the server also reads the relevant detail file as needed.

- The index can total up to 4 MiB. Regular search covers up to the first 240 characters of each post, summary and permitted note. It excludes article text.
- On supported servers, AI can specify one field to search in detail (post or summary, note, or article text). Only shared content is searchable. The server may read all detail files to find matches. Results include excerpts from the selected field.
- On supported connections, TrueFav splits large indexes into up to 8 files and saves a directory in plain text in the same cloud. It includes counts, ranges of save dates and times, card types, counts by tag and site, card IDs, file checksums and character occurrence data to narrow down search candidates. Some statistics can be returned from the directory alone. Some queries require reading the entire index. Treat the directory as part of your shared data.
- Details can occupy up to 8 files of 4 MiB each. By default, up to the first 2,000 characters each of post text or summaries and permitted notes can be retrieved.
- If you allow note sharing and select “Include full notes in details”, notes can contain up to 100,000 characters. “Include captured article text in details” includes up to 50,000 characters of article text already on your device. Both options are off by default.

**For every shared card, a connected AI can retrieve all the note or article text you allowed and saved for sharing.** Each response is limited to 4,000 characters, but AI can request the rest in successive calls. Check for private notes and content you read after signing in. Disconnecting attempts to delete the directory, index and detail files. Check each service for remaining cloud files or content already sent to AI.

When creating a new split storage file, the official MCP server (0.19.2 and later) writes a random verification marker to your cloud and confirms that it can identify the file before saving content. If the connection drops just after creation, a verification file containing no cards or notes may remain.

## Retention and deletion

1. Cards stay in the browser until deleted. Clearing browser or OS data can remove them. You can restore cards from Trash, including text, notes and attached images, for 30 days. After that, the management screen permanently deletes them the next time it checks. You can also permanently delete them sooner.
2. Even after permanent deletion, records such as type, ID, date and time remain on your device and in sync storage to prevent another device from restoring the item. An X ID can identify the original post. “Remove all article text” keeps cards and summaries intact and does not remove article text from cards in Trash. Regular card and article text deletions also sync when connected.
3. Automatic backups keep up to 3 versions in the browser. Turning backups off leaves the history in place. Use “Stop and clear local backup history” to remove local history. External folders and manually saved files may contain older data. Delete those separately if needed.
4. When you stop using this device, save the data you need, stop sync and file connections, then remove the extension or clear the web app’s site data. Check other devices, cloud storage, external files and AI services separately.

## Web app and hosting

The web app loads startup files and guidance from its host and caches them for offline use. The host may log your IP address, request destinations and similar information. On supported systems, a service worker processes URLs and text from the share menu on your device. In some cases, such as before the app has started, the host may receive share requests or query parameters from authentication redirects. The host’s policies govern log management and retention.

Opening the link to add the iPhone or iPad shortcut connects to Apple’s iCloud. The TrueFav shortcut opens the official web app in your browser with the shared URL or text after the `#` in the address. This part stays out of the page request. Handle the resulting address carefully because the original content can be read from it.

The standalone demo uses sample cards. Reloading discards edits. Opening an external link connects to that service.

## Diagnostics and demo

“Bugs & suggestions” compiles details on your device, including the TrueFav version, browser and OS types, sync state and pending uploads, backup and storage warnings, and error categories. Diagnostics exclude card and note contents, URLs, accounts, authorization codes and original error messages. “Copy diagnostics” copies this information to the device clipboard. Opening GitHub does not send diagnostics automatically. Review what you are about to make public before posting.

The AI sharing preview for a card uses this device’s data and settings. Previewing does not send cards or notes off the device. The demo uses prewritten AI responses and does not connect to an AI service.

## Limits on use and contact

The TrueFav developer is responsible for the privacy, security and integrity of user data the developer obtains or accesses through official TrueFav integrations.

TrueFav uses information only to provide the functions described here, including saving, searching, organizing, displaying, syncing, migrating, checking links and sharing as you choose. It has no analytics that send usage data to the developer. TrueFav does not sell user data or use it for advertising, credit assessments or training general-purpose AI models.

TrueFav complies with the Limited Use requirements of the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use) and the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy). Use of information received from Google APIs and its transfer to other apps are restricted to the purposes above.

If these practices change, the release information will identify the affected versions and changes. If a new use requires permission, TrueFav will ask before using the data. For questions, use the contact channel where you obtained TrueFav. Do not post backups, credentials or personal URLs publicly. The developer cannot view your device’s library or delete it for you.

Related documents · [Maintenance and data migration if development ends](continuity.md) · [License](../LICENSE.txt)
