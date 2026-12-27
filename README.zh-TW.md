# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

**忘了在哪裡看過？憑記得的幾個字就能找回來。**

用 TrueFav 把社群貼文、網路文章、雲端檔案連結和自己的筆記收在一起。看到喜歡的內容就先存起來，之後再加標籤、慢慢整理。在瀏覽器裡儲存和搜尋，無須註冊帳號。

**[開啟網頁版](https://truefav.github.io/)** · **[加到 Chrome](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=zh-TW&utm_source=github&utm_medium=referral&utm_campaign=chrome_extension)** · **[參加 Android 版測試](https://truefav.github.io/about/zh-TW/#android-test)** · [三步體驗](https://truefav.github.io/index.html?demo=1&tour=1&lang=zh-TW) · [認識 TrueFav](https://truefav.github.io/about/zh-TW/) · [使用指南](https://truefav.github.io/guide/zh-TW/)

> 我們正在招募 Android 版封閉測試人員。請使用同一個 Google 帳戶加入 Google 群組，在 Google Play 上確認參加測試，再安裝應用程式。希望你能連續參加至少 14 天，並和我們分享使用心得。

- **TrueFav 官方伺服器不會儲存卡片和筆記的內容。** 這些內容儲存在裝置的瀏覽器裡。開啟同步後，瀏覽器會直接將內容傳送到你自己的雲端儲存空間。
- **即使官方服務停止，仍可閱讀儲存的內容。** 事先匯出[離線閱讀用 HTML](docs/continuity.md)，就能在瀏覽器中搜尋筆記和文章，查看附加的圖片。也可從中取出用於還原的 JSONL 檔案。
- **任何人都可以接手開發。** TrueFav 自行撰寫的原始碼以 [MIT 授權條款](LICENSE.txt)公開，允許修改與再散布。

那家能坐在窗邊安靜看書的咖啡店叫什麼名字？跟著導覽收藏一家虛構的咖啡店，搜尋「**窗邊**」就能找回來。你還能看看 AI 如何從收藏的店家看出你的喜好。24 張範例卡片不會存入你的收藏庫。回答是事先寫好的，導覽不會傳送資料給 AI。

[30 秒認識 TrueFav](https://truefav.github.io/videos/zh-TW/) · 在 YouTube 觀看[英語影片](https://youtu.be/fPPxbu9TdSM)或[日語影片](https://youtu.be/g6xLjA_367w)。

**[手機與電腦之間的 7 種用法](https://truefav.github.io/guide/zh-TW/#use-cases)**

回家路上查看今天的筆記。通勤時收藏的文章，週末在家用電腦慢慢讀。 兩台裝置同步到同一個 Google Drive 或 Dropbox 帳戶後，在外用手機，在家用電腦，都能開啟同一份收藏。

![TrueFav 繁體中文示範畫面，以卡片呈現收藏的貼文、文章和筆記](web/about/zh-TW/gallery.png)

## 隨手收藏，需要時再找

- **[網頁版](https://truefav.github.io/guide/zh-TW/#save)**　在「新增網址」貼上連結。沒有連結的靈感可以用「新增筆記」記下來。也可以[從手機分享](https://truefav.github.io/guide/zh-TW/#mobile)或[收藏檔案連結](https://truefav.github.io/guide/zh-TW/#files)。
- **[Chrome 擴充功能](https://truefav.github.io/guide/zh-TW/#chrome)**　在網頁上按一下滑鼠右鍵即可儲存。在[社群網站連動](https://truefav.github.io/guide/zh-TW/#social)中，可選擇在 X 上按讚或加入書籤時儲存貼文。
- **[Chrome 頁面內側邊欄](https://truefav.github.io/guide/zh-TW/#side-panel)**　自 0.20.1 起，按一下工具列圖示就能尋找已儲存的連結，同時保留網頁原有寬度。拖曳左側邊緣可調整寬度。在「進階設定 → 側邊欄」中還能設定多久後自動隱藏。經你允許後，還能顯示 Chrome 中的網站圖示。手動關閉會影響同一個 Chrome 設定檔下的所有分頁。自動隱藏只會影響目前的網頁。
- **[快速搜尋](https://truefav.github.io/guide/zh-TW/#quick-search)**　在 Chrome 中，可透過側邊欄、中央搜尋框或網址列的 <code>tf</code> + Tab 開啟已儲存的連結。全新安裝本體 0.21.5 時，預設開啟網頁搜尋及 [TrueFav New Tab 1.1.3](https://truefav.github.io/guide/zh-TW/#new-tab) 的已儲存連結建議。已開啟的分頁建議預設為關閉。更新時保留原有設定。
- **影片縮圖**　透過擴充功能儲存 YouTube 或 Niconico 影片播放頁面時，只有在確認圖片與影片相符後，才會記錄圖片網址。手動附加的圖片會優先顯示，也可以編輯卡片移除縮圖。
- **[用 Markdown 寫筆記](https://truefav.github.io/guide/zh-TW/#search)**　獨立筆記和卡片備註都支援標題、表格和清單。可以在輸入欄下方的預覽區編輯表格、貼上從 Excel 複製的儲存格，也能將筆記和附圖一起匯出成 ZIP 檔案。
- **[從其他應用程式匯入](https://truefav.github.io/migrate/zh-TW/)**　可以從瀏覽器書籤（HTML）、Evernote 筆記（ENEX）和 Google Keep 的記事與清單中，選擇要匯入的內容。也支援 Raindrop.io 和 Pocket 的 CSV、Obsidian 和 Notion 的 Markdown 檔案。還能直接從 TrueFav 的離線閱讀用 HTML 檔案還原。

**0.20.0 新功能**

- **避免重複儲存連結**　貼上透過 X 串接功能儲存過的貼文連結，或已儲存的 YouTube 影片短網址時，TrueFav 會提示你開啟原有的卡片。指定播放時間的連結仍可另外儲存。
- **[匯入連結與復原匯入](https://truefav.github.io/guide/zh-TW/#migration)**　可以從 Notion 資料庫 CSV 或 Hatena Bookmark 匯出的 HTML 選取連結。匯入所選項目後，按一下「復原上次匯入」，只會將這次新增且未修改的卡片移至垃圾桶。請在重新載入目前分頁或開始下一次匯入前操作。
- **[TrueFav New Tab 1.1.3](https://truefav.github.io/guide/zh-TW/#new-tab)**　這是可選的獨立擴充功能。與 Chrome 版 TrueFav 本體 0.20.0 以上版本一同啟用後，新分頁會改為 TrueFav 搜尋畫面。釘選連結預設為隱藏。若要顯示，請前往本體的「進階設定 → 側邊欄」（0.20.0 為「常規 → 側邊面板」）。

你可以在標題、作者、已儲存的貼文內容、擴充功能擷取的文章內容和筆記中[搜尋](https://truefav.github.io/guide/zh-TW/#search)。也可以事後加上標籤，依標籤篩選。

首次開啟 Chrome 擴充功能時，可以選擇使用方式。「以書籤為主」會關閉所有社群網站（包括 X）的自動儲存。「以社群貼文為主」和「兩者都用」預設只啟用 X。日後可在設定中變更。

**網頁版和擴充功能各自儲存卡片。** 在同一個 Chrome 個人資料中，可以把官方網頁版的卡片一次複製到商店版擴充功能，也可以用相同的雲端帳戶[同步兩個收藏庫](https://truefav.github.io/guide/zh-TW/#sync)。兩邊都是 0.19.2 以上版本時，還能選擇預設開啟的收藏庫。這項選擇不會移動卡片。

## 在手機和其他裝置上使用同一批卡片

若也想在手機或其他電腦上使用，建議[透過 Google 雲端硬碟或 Dropbox 同步](https://truefav.github.io/guide/zh-TW/#sync)。同步功能預設為關閉。即使電腦故障，在新裝置上連接同一個帳戶就能還原已同步的卡片。

**刪除操作也會雙向同步。** 第一次同步或更新前，請為每個收藏庫[匯出 JSONL 備份](https://truefav.github.io/guide/zh-TW/#backup)，存放在其他位置。檔案連結指向的原始檔請另外保管。顯示預覽時，瀏覽器可能在儲存前就連上外部網站。

## 用自己挑選的卡片向 AI 提問

透過 TrueFav MCP（模型上下文協定）連線後，即使開啟新對話，AI 也能搜尋你分享的卡片。舉例來說，挑幾張加了「咖啡店」標籤的卡片分享給 AI，就可以這樣問。

> 我收藏的咖啡店有哪些共通點？下次想找間適合看書的店，可以留意哪兩個條件？請分別附上你參考的卡片連結。

**預設不會與 AI 分享資料。** 建議先找一張不含敏感資訊的卡片，加上專用標籤，再到「設定與資料管理 → AI 連線」選取這個標籤。開啟卡片編輯畫面中的「此卡片的 AI 分享範圍」，就能預覽要分享的內容。

- **[透過雲端連接 ChatGPT 或 Claude](https://truefav.github.io/guide/zh-TW/#cloud-mcp)**　可供搜尋的副本會存進你自己的 Google 雲端硬碟或 Dropbox。從最近一次成功更新算起，預設可搜尋 7 天，電腦關機後也能使用。與官方伺服器建立新連線時，也可以選擇 30 天或 90 天。官方伺服器會暫時處理分享的內容，保留連線所需的憑證、有效期限和驗證資訊，不會儲存卡片和筆記的內容。
- **[在電腦上連接 Codex 或 Claude Desktop](https://truefav.github.io/guide/zh-TW/#mcp)**　用標籤選出卡片，匯出到專用檔案，再讓[本機 MCP 伺服器](mcp/README.md)讀取這個檔案。建議先用唯讀模式。AI 應用程式仍可能將搜尋結果傳送給服務供應商。

**已連線的 AI 可以讀取分享範圍內的所有卡片。** 選擇「所有卡片」時，沒有標籤的卡片和日後儲存的卡片也會納入分享範圍。筆記和檔案卡片可以分別決定是否分享。若要在雲端分享已擷取的文章內容，需啟用[分檔儲存](https://truefav.github.io/guide/zh-TW/#split)並另行授權。雲端 AI 連線不會傳送附加的圖片或原始檔。即使中斷連線，已讀取的內容仍可能留在對話紀錄中。

分享範圍內的 pixiv 作品在逐件授權前，AI 只會收到原始網址與基本資訊。phixiv 瀏覽連結和第一張圖片網址需要在雲端和電腦上分別授權。

可以請 AI 把對話重點整理成筆記。對於已授權的雲端寫入操作，設定分享的裝置會在開啟清單或同步時[自動套用變更](https://truefav.github.io/guide/zh-TW/#ai-auto-apply)。只有筆記仍與 AI 讀取的版本相符時，系統才會自動取代內文。Android 也可另外開啟背景更新。

[常見問題](https://truefav.github.io/about/zh-TW/#faq) · [離線指南（日文）](docs/start.md) · [支援的瀏覽器（日文）](docs/browsers.md)

<!-- source-only -->

## 從原始碼執行

此原始碼對應 TrueFav **0.27.1**。Chrome 擴充功能本體和 TrueFav New Tab 分別接受審查，推出時間可能不同。移轉後若要釋放網頁版占用的空間，兩邊都必須是 0.19.4 以上版本。詳見[如何確認目前的版本](https://truefav.github.io/guide/zh-TW/#version) · [更新紀錄](CHANGELOG.md)。

請使用 Node.js 22.18 以上版本，在專案根目錄執行以下指令。在本機儲存與搜尋時，連線設定可以留空。

```sh
npm run setup:config
npm ci
npm run dev
```

在顯示的網址末尾加上 `?demo=1&tour=1&lang=zh-TW`。想直接瀏覽範例，請改用 `?demo=1`。切換示範語言不會變更已儲存的語言偏好。

執行 `npm run build` 後，在 [Chrome 載入 `dist` 資料夾](docs/guide.md#chromeに読み込む)。若要一併建置網頁版，請執行 `npm run build:web`。若要執行完整檢查，請使用 `npm run verify`。

日文開發文件　[開發環境](docs/development.md) · [新增社群網站連動](docs/integrations.md) · [新增匯入來源](docs/migrations.md) · [新增功能](docs/features.md) · [架設雲端 MCP 伺服器](remote/README.md) · [發行步驟](docs/release.md)

## 回報問題與建議

[回報錯誤](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [建議新功能](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

送出的內容會公開顯示。請使用虛構資料說明問題，避免附上個人資料、授權碼、分享連結或備份。

<!-- /source-only -->

- **即使官方服務停止，仍可閱讀儲存的內容。** 事先匯出[離線閱讀用 HTML](docs/continuity.md)，就能在瀏覽器中搜尋筆記和文章，查看附加的圖片。也可從中取出用於還原的 JSONL 檔案。
