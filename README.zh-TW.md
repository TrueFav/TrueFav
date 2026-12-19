# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

把社群貼文、網路文章、雲端檔案連結和自己的筆記收進同一個收藏庫。幫卡片加上標籤，或隨手寫下喜歡的理由，日後就能靠記得的幾個字找回來。**直接在瀏覽器裡儲存和搜尋，無須註冊帳號。**

**[開啟網頁版](https://truefav.github.io/)** · **[加到 Chrome](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=zh-TW)** · [三步體驗](https://truefav.github.io/index.html?demo=1&tour=1&lang=zh-TW) · [認識 TrueFav](https://truefav.github.io/about/zh-TW/) · [使用指南](https://truefav.github.io/guide/zh-TW/)

跟著導覽收藏一家虛構的咖啡店，搜尋「窗邊」找回這家店，再看看 AI 如何從你收藏的店家看出你的喜好。24 張範例卡片不會存入你的收藏庫。回答是事先寫好的，導覽不會傳送資料給 AI。

在 YouTube 觀看[英語影片](https://youtu.be/fPPxbu9TdSM)或[日語影片](https://youtu.be/g6xLjA_367w)。

![TrueFav 繁體中文示範畫面，以卡片呈現收藏的貼文、文章和筆記](web/about/zh-TW/gallery.png)

## 讓收藏成為 AI 的外部記憶

透過 TrueFav MCP（模型上下文協定）連線後，即使開啟新對話，AI 也能搜尋你選定的卡片。幫喜歡的插畫加上「封面參考」標籤，寫下吸引你的細節。分享這個標籤下的卡片和筆記後，就可以這樣問。

> 翻翻我在「封面參考」裡寫的筆記，哪些配色一再出現？請附上原作連結，再幫我想兩種適合下一本書的封面配色。

**預設不會與 AI 分享資料。** 建議先找一張不含敏感資訊的卡片，加上專用標籤，再到「設定與資料管理 → AI 連線」選取這個標籤。開啟卡片編輯畫面中的「此卡片的 AI 分享範圍」，就能預覽要分享的內容。

- **[透過雲端連接 ChatGPT 或 Claude](https://truefav.github.io/guide/zh-TW/#cloud-mcp)**　TrueFav 會把可供搜尋的副本存進你的 Google 雲端硬碟或 Dropbox。從最近一次成功更新算起，預設可搜尋 7 天，即使電腦關機也能使用。與官方伺服器建立新連線時，也可以選擇 30 天或 90 天。官方伺服器會在處理搜尋和請求時暫時讀取分享的內容。
- **[在電腦上連接 Codex 或 Claude Desktop](https://truefav.github.io/guide/zh-TW/#mcp)**　用標籤選出卡片，匯出到專用檔案，再讓[本機 MCP 伺服器](mcp/README.md)讀取這個檔案。建議先用唯讀模式。AI 應用程式仍可能將搜尋結果傳送給服務供應商。

選擇「所有卡片」時，沒有標籤的卡片和日後儲存的卡片也會納入分享範圍。筆記和檔案卡片可以分別決定是否分享。若要在雲端分享已擷取的文章全文，需啟用[分檔儲存](https://truefav.github.io/guide/zh-TW/#split)並另行授權。雲端 AI 連線不會傳送附加的圖片或原始檔。**已連線的 AI 可以讀取分享範圍內的所有卡片。** 即使中斷連線，已讀取的內容仍可能留在對話紀錄中。

允許寫入請求後，可以請 AI 把對話重點整理成筆記。新增筆記和附加內容的請求可以一併核准，取代現有筆記則需要逐筆確認。

## 儲存第一張卡片

- **[網頁版](https://truefav.github.io/guide/zh-TW/#save)**　在「新增網址」貼上連結。沒有連結的靈感可以用「新增筆記」記下來。也可以[從手機分享](https://truefav.github.io/guide/zh-TW/#mobile)或[收藏檔案連結](https://truefav.github.io/guide/zh-TW/#files)。
- **[Chrome 擴充功能](https://truefav.github.io/guide/zh-TW/#chrome)**　在網頁上按一下滑鼠右鍵即可儲存。啟用[社群網站連動](https://truefav.github.io/guide/zh-TW/#social)後，在 X 按讚時可以選擇是否收藏這則貼文。你可以用標題、作者、標籤、筆記或擴充功能已擷取的文章內容[搜尋](https://truefav.github.io/guide/zh-TW/#search)。

安裝擴充功能後第一次開啟收藏庫時，可以選擇常用的社交網站。預設只開啟 X。也可以略過這一步，稍後在設定中變更。

**網頁版和擴充功能各自儲存卡片。** 在同一個 Chrome 個人資料中，可以把官方網頁版的卡片一次複製到商店版擴充功能，也可以用相同的雲端帳戶[同步兩個收藏庫](https://truefav.github.io/guide/zh-TW/#sync)。兩邊都是 0.19.2 以上版本時，還能選擇預設開啟的收藏庫。這項選擇不會移動卡片。

## 在手機和其他裝置上使用同一批卡片

建議[透過 Google 雲端硬碟或 Dropbox 同步](https://truefav.github.io/guide/zh-TW/#sync)。同步功能預設為關閉。即使電腦故障，只要在新裝置上連接同一個帳戶，就能還原已同步的卡片。

**刪除操作也會雙向同步。** 第一次同步或更新前，請為每個收藏庫[匯出 JSONL 備份](https://truefav.github.io/guide/zh-TW/#backup)，存放在其他位置。檔案連結指向的原始檔請另外保管。顯示預覽時，瀏覽器可能在儲存前就連上外部網站。

[常見問題](https://truefav.github.io/about/zh-TW/#faq) · [離線指南（日文）](docs/start.md) · [支援的瀏覽器（日文）](docs/browsers.md)

<!-- source-only -->

## 從原始碼執行

官方網頁版和目前的原始碼版本為 **0.19.4**。商店版的推出時間取決於審查進度。移轉後若要釋放網頁版占用的空間，兩邊都必須是 0.19.4 以上版本。詳見[更新紀錄](CHANGELOG.md)。

請使用 Node.js 22.18 以上版本，在專案根目錄執行以下指令。在本機儲存與搜尋時，連線設定可以留空。

```sh
npm run setup:config
npm ci
npm run dev
```

在顯示的網址末尾加上 `?demo=1&tour=1&lang=zh-TW`。想直接瀏覽範例，請改用 `?demo=1`。切換示範語言不會變更已儲存的語言偏好。

執行 `npm run build` 後，在 [Chrome 載入 `dist` 資料夾](docs/guide.md#chromeに読み込む)。若要一併建置網頁版，請執行 `npm run build:web`。若要執行完整檢查，請使用 `npm run verify`。

日文開發文件　[開發環境](docs/development.md) · [新增社群網站連動](docs/integrations.md) · [新增功能](docs/features.md) · [架設雲端 MCP 伺服器](remote/README.md) · [發行步驟](docs/release.md)

## 回報問題與建議

[回報錯誤](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [建議新功能](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

送出的內容會公開顯示。請使用虛構資料說明問題，避免附上個人資料、授權碼、分享連結或備份。

<!-- /source-only -->

[隱私權政策](docs/privacy.zh-TW.md) · [維護與資料移轉](docs/continuity.md) · [MIT 授權條款](LICENSE.txt) · [名稱、標誌與素材使用條款](ASSETS.md)
