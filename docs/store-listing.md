# Chrome 拡張版の掲載文案

## 名称

TrueFav — いいねとブックマーク

## 短い紹介

どこで見たか忘れても、覚えている言葉で見つかる。SNSの投稿やWeb記事をさっと保存。投稿文、取得できた記事本文、自分のメモをまとめて検索できます。

## 詳しい紹介

「窓際で本が読める、あの喫茶店。どこで見たっけ？」

TrueFavなら「窓際」で、保存したSNSの投稿、取り込んだ記事本文、自分のメモをまとめて検索。端末内での保存と検索に登録は不要です。

・右クリックや、連携したSNSの「いいね」「ブックマーク」で保存。タグやメモも追加できます。
・Alt＋Shift＋Fで検索窓を開き、候補を選ぶと保存したページへ。新規導入時は候補を選ばずにEnterでChromeの既定の検索エンジンへ、Shift＋EnterでTrueFav内を検索。Web検索はオフにできます。
・サイドバーでタグを組み合わせ、よく使う絞り込み条件を保存。
・Markdownメモで表を編集したり、一覧でタスクにチェックを入れたりできます。

Chromeのブックマークをフォルダーごとに選んで直接取り込めます。仕事と趣味を別々のプロファイルに整理。新しいプロファイルは作成時にロックと暗号化を選べます。対応環境では端末認証でも開けます。

カードやメモは端末に保存。同期とAI連携は初期オフです。自分のクラウドと同期すればスマホでも同じカードを探せます。公式MCPサーバーは共有内容を一時処理し、カードやメモの内容は保存しません。AIからの変更依頼は承認後に反映します。

画像のプレビューでは保存前でも配信元に接続します。任意のphixiv連携を使うと、作品IDなどが外部サービスに伝わります。

---

## 掲載作業用メモ（公開文の対象外）

### Chrome ウェブストアへのリンク

0.19.5から、ストアの掲載ページへ移動したときだけ、リンク元を表す固定の値をURLに付けます。紹介ページは `truefav_about`、使い方は `truefav_guide`、Web版は `truefav_web`、READMEは `github`、配布用の導入案内は `truefav_docs`、動画は `youtube` です。キャンペーン名は `chrome_extension` で共通です。個人、端末、カード、検索内容を識別する値は加えません。アプリ内の操作は計測しません。

以下は動画の説明欄用です。公開済みの動画には自動で反映されません。

- [日本語の紹介動画](https://youtu.be/g6xLjA_367w) 用　Chromeに追加 https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=ja&utm_source=youtube&utm_medium=video&utm_campaign=chrome_extension
- [英語の紹介動画](https://youtu.be/fPPxbu9TdSM) 用　Add to Chrome https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=en&utm_source=youtube&utm_medium=video&utm_campaign=chrome_extension

ストアの[Google アナリティクス](https://developer.chrome.com/docs/webstore/google-analytics?hl=ja)で流入元ごとの傾向を確認します。少数のアクセスは表示されないことがあります。

### 掲載準備中の版

本体0.21.0では、利用者が直接移行を選んだときに限り、任意の `bookmarks` 権限を求めます。今回新たに得た許可を読み取り後に解除すること、Chromeのブックマーク自体は変更しないことを審査手順と照合してください。TrueFav New Tabは別の申請です。

### 原稿と掲載先

| ダッシュボードの言語 | 対応ディレクトリ | 詳しい紹介 | 画面画像 | 紹介動画の候補 |
| --- | --- | --- | --- | --- |
| 日本語 | `ja` | [日本語](#詳しい紹介) | `ja/` | [日本語音声](https://youtu.be/g6xLjA_367w) |
| English | `en` | [English](store-listing.en.md) | `en/` | [英語音声](https://youtu.be/fPPxbu9TdSM) |
| 한국어 | `ko` | [한국어](store-listing.ko.md) | `ko/` | 言語別動画は未用意 |
| 简体中文 | `zh_CN` | [简体中文](store-listing.zh-CN.md) | `zh-CN/` | 言語別動画は未用意 |
| 繁體中文 | `zh_TW` | [繁體中文](store-listing.zh-TW.md) | `zh-TW/` | 言語別動画は未用意 |

[Chromeの掲載手順](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)に沿って、上部の言語を切り替え、各言語の詳しい説明と「ローカライズされたスクリーンショット」を入力します。名称・短い紹介は提出する拡張の `_locales` と照合します。動画は各言語版を用意した場合に設定し、既存の全言語共通動画・画像との重複を確認します。共通の掲載画像だけで5言語分を置き換えないでください。[画像仕様](https://developer.chrome.com/docs/webstore/images)に合わせて各言語の画像を番号順に4枚使います。

名称と短い紹介は標準構成の `public/_locales/ja/messages.json` に合わせています。提出するZIPの内容に合わせ、[配布手順](release.md)と[プライバシーポリシー](privacy.md)を照合してください。

### 単一の目的と権限の理由

**目的**　SNSの投稿や作品、Web記事、クラウド上のファイルへのリンクを個人用の一覧に保存し、検索、タグ、メモで整理できるようにします。

| 申請項目 | 利用する機能と範囲 |
| --- | --- |
| `storage` | 表示言語、保存確認の設定、連携サイトと対象操作を拡張内で共有します。カード本体はIndexedDBに保存します。 |
| `identity` | 利用者が選んだクラウドに接続します。Google Driveは `drive.file` で認証し、DropboxとremoteStorageはブラウザの認可画面を使います。 |
| `activeTab` | 右クリックやショートカットで保存を指示したタブからURL、タイトルなどを取得します。拡張アイコンを押したタブではURLを保存済みのリンクと照合し、保存を指示されたときにページ情報を取得します。ページ内サイドバーやショートカットで呼び出す検索窓の表示にも、この一時的なアクセスを使います。 |
| `tabs`（任意） | 「詳細設定」→「クイック検索」で「開いているタブを候補に表示」をオンにした場合だけ許可を求めます。他の通常タブのタイトルとURLを端末内で照合し、選んだタブに切り替えます。HTTP・HTTPSのページが対象で、シークレットタブは除外します。タブ一覧は保存・同期・外部送信しません。 |
| `search` | クイック検索、サイドバー、アドレスバーの tf モード、任意の別拡張TrueFav New Tabから、候補を選ばずに確定した検索語でChromeの既定の検索エンジンを利用します。通常のURLは直接開きます。新規導入時にWeb検索はオンで、詳細設定からオフにできます。TrueFavは入力中の検索語を外部に送らず、既定の検索エンジンを変更しません。 |
| `favicon`（任意） | 保存したリンクを一覧とページ内サイドバーで見分けやすくするため、Chromeの `_favicon` で端末内のアイコンを表示します。「サイトのアイコンを表示」は初回設定でチェック済みですが、選択を反映して許可した場合だけ使います。拡張版は外部サイトに画像を取りに行かず、保存・同期もしません。オフにすると権限を解除します。 |
| `contextMenus` | 右クリックでページを保存したり、選択した文章を追加したり、YouTube動画の投稿者としてチャンネルのリンクを指定したりできます。 |
| `scripting` | 保存対象から記事、作品情報、メタタグの画像候補を読み取り、許可されたサイトで同梱の連携スクリプトを実行します。ショートカットで呼び出した検索窓をページ内に表示します。ツールバーの操作や、利用者がIDを許可した拡張からの依頼で、現在アクセスできる通常のタブにサイドバーを表示します。他の拡張からの依頼でサイトの権限は増えません。手動で閉じると全タブで閉じ、次の手動表示まで自動表示も停止します。自動表示を希望して全サイトへのアクセスを許可した場合のみ、自動表示用のスクリプトを登録します。 |
| 常時実行するサイト | `https://x.com/*` と `https://twitter.com/*` に `content.js` を読み込みます。初期設定では「いいね」が対象で、保存前に確認します。 |
| 任意のサイト権限 | `http://*/*` と `https://*/*` を宣言します。「全サイトでサイドバーを自動で開く」は初期オフです。有効にすると対応ページにサイドバーを自動表示するため、両方の範囲のアクセスを求めます。オフにすると自動表示を停止し、他の機能も使う権限は残します。追加SNS、再訪時の記事更新、リンク確認には対象サイトの許可を求めます。個別のリンク確認にはHTTPも使います。pixiv作品の表紙にphixivを使うときは `https://www.phixiv.net/*` の許可を求め、画像の場所が不明なら作品IDから1枚目の画像の場所を調べます。 |
| 同期先のサイト権限 | Driveは `*.googleapis.com` と `*.googleusercontent.com`、Dropboxは `api.dropboxapi.com` と `content.dropboxapi.com` のHTTPS接続です。remoteStorageは利用者ごとに接続先が異なるため、接続時にすべてのHTTPSサイトへの許可を求めます。 |

**英語での `tabs` 権限理由**　TrueFav requests this permission only if you enable “Suggest open tabs” in Quick search. It matches titles and URLs of other HTTP and HTTPS tabs in regular windows on this device and switches to the tab you choose. It excludes incognito tabs and does not store, sync or send your tab list off the device.

**英語での `search` 権限理由**　TrueFav uses Chrome’s default search engine when you submit a query without choosing a suggestion in Quick search, the sidebar, tf mode in the address bar or the optional TrueFav New Tab extension. It opens regular URLs directly. Web search is on for new installations and can be turned off in Advanced settings. TrueFav does not send queries off the device as you type or change your default search engine.

**英語での `favicon` の権限理由**　TrueFav uses Chrome’s `_favicon` to help users identify saved links in the library and in-page sidebar. “Show site icons” is preselected during setup and takes effect only after users apply their selection and grant permission. The extension uses local icons without fetching them from external sites, storing them or syncing them. Turning the option off revokes the permission.

**公式Web版との通信**　拡張の導入確認と一覧の起動は公式Web版だけを対象とし、カード・検索語・認証情報は渡しません。利用者が別途引き継ぎを始めたときのみ、専用の画面からサービス名を渡すか、確認のうえ端末内でカードをコピーします。容量解放ではカードと保存済み記事本文を端末内で照合し、利用者が削除を選ぶと再照合してからこのPCのWeb版だけを整理します。カードの共有プレビューと不具合報告用の診断表示は端末内で行います。

**リモートコード**　拡張の処理に使うJavaScriptとPDF.jsのワーカーは同梱します。外部APIの応答はデータとして扱います。Instagramは利用者がプレビューを開いたときだけ外部の埋め込みページをiframeに表示し、拡張はフレーム内を読み取りません。提出版の依存ライブラリも含めて[Manifest V3の要件](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)と照合します。

### データ申告の判断メモ

[プライバシー欄の入力手順](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)と[ユーザーデータのFAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)に沿って、端末内の処理と外部への送信を区別します。任意機能を有効にしたときの送信先も含め、提出版の通信と照らして各欄を判断します。

| 確認する区分 | 照合するデータと処理 |
| --- | --- |
| 個人を特定できる情報・認証情報 | 同期先のメールアドレスやアカウントID、認証トークン、投稿者名や識別子。認証情報は接続維持に使い、カードの書き出しには含めません。 |
| クラウド参照型MCP | 指定したマイタグを初期設定として、既存のタグ指定が維持されること、「すべてのカード」を選ぶと今後の追加分も対象になることを確認します。メモとファイルの個別許可、ゴミ箱・添付・原本の除外、通常の4 MiB上限、分割時の詳細と本文の個別許可、認証情報の管理、解除後のクラウドとAIサービスの履歴も照合します。 |
| クイック検索 | Web検索と新しいタブでの保存済みリンクの候補表示は本体0.20.5の新規導入時のみ初期オン。更新時は未設定を含めて従来の動作を維持します。候補を選ばずに確定した検索語の送信先はChromeの既定の検索エンジンです。アドレスバー自体の挙動はChromeの設定に従います。新しいタブの候補表示がオンの場合のみ、TrueFav New Tab 1.1.0以降の入力中の検索語を端末内で受け取り、保存済みリンクのタイトルとURLを専用拡張に渡します。タブの候補も許可した場合に限り、該当するタブのタイトル・URLと切り替え用のタブ番号も渡します。 |
| ウェブ履歴・ユーザーのアクティビティ | 保存対象のURL、タイトル、保存日時、いいねや保存の操作。閲覧履歴全体は取得しません。再訪時の更新、投稿の照会、リンク確認でどのURLや識別子を送るか照合します。 |
| pixiv作品の表紙とAI用リンク | 表紙の許可後、過去と今後の作品を表示するときの直接照会と画像取得でphixivに伝わる作品ID、画像のパス、IPアドレスを確認します。表紙と新規AI連携の閲覧用リンクはそれぞれ初期オフです。既存の設定は引き継ぎます。AIがリンクを開くとphixivに作品IDが伝わります。 |
| ウェブサイトのコンテンツ | 投稿本文、選択文、ログイン後の記事、メモ、画像、ファイルの内容。任意の同期、利用者が指定したDriveへの原本アップロード、AIクライアント用のファイル出力を分けて確認します。 |
| 個人的な通信・位置情報など | 選択文や記事に個人的な通信が含まれる場合や、外部接続先にIPアドレスが伝わる場合の扱いを確認します。 |

広告、販売、信用評価、汎用AIモデルの訓練には使いません。開発者への利用状況の送信はありません。画像や埋め込みの配信元への接続、外部のAIクライアントが出力ファイルを読み取る場合の説明も確認します。

### 審査担当者向けの試験手順案

日本語の新規Chromeプロファイルでログインせずに確認できます。同期・AI連携・開いているタブの候補は初期オフです。
1. https://example.com/ で拡張アイコン→「一覧を開く」。初回は「ブックマーク中心」「ページ内サイドバー」→「選択を反映」。サイトのアイコンの許可は任意です。元のタブのサイドバーで「このページを保存」。確認画面が出たら保存します。
2. Alt+Shift+F（未割当なら「詳細設定」→「クイック検索」→「ショートカットを変更」）で「example」を入力。Tabで候補を選びEnterで開きます。
3. 同じ欄で「example」を入力し、候補を選ばずEnterでChromeの既定の検索エンジンに送ります。Shift+Enterなら保存済みの一覧を検索します。アドレスバーの tf → Tab でも検索できます。
4. 「詳細設定」→「クイック検索」でWeb検索と新しいタブへの候補表示を個別にオフにできます。新規導入時はどちらもオンで、更新時は設定を引き継ぎます。別拡張TrueFav New Tabの追加は任意です。

### 提出前に再確認すること

- [Googleのキーワードスパムに関するFAQ](https://developer.chrome.com/docs/webstore/program-policies/spam-faq/#keyword-spam)に従い、各言語の説明に対応サイトやブランドを6件以上列挙しません。対応先の一覧はアプリの選択画面や使い方で案内し、掲載文では初期設定、操作、権限の使い道を説明します。
- [公開者区分](https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq)は、無料公開でも事業や職業との関係を基に公開者本人が判断します。事業者（Trader）の場合、法的な氏名・名称、住所、電話番号が掲載されます。個人の事業者はSMSで確認できる連絡用の電話番号を用意します。
- [公開者名と連絡用メール](https://developer.chrome.com/docs/webstore/set-up-account)はストアに表示されます。公開用のメールで受信と認証を済ませ、掲載内容を確認します。本人確認書類や認証コードは配布物や作業記録に含めません。
- [サービス別の確認事項](phase-1.md)を基に、Xを含めて申請版に同梱する連携を決め、掲載文と権限を合わせます。実際のSNSでの保存・解除とクラウド認証はデモ撮影とは別に検査し、必要に応じて試験用アカウントの利用手順を審査用の欄に記載します。
- ストア用ZIPはChrome向けのファイルだけを入れ、直下に `manifest.json` を置きます。複数ブラウザをまとめた通常の配布ZIPは使いません。
- ストアで確定した拡張IDを、GoogleのChrome拡張用OAuthクライアント、Dropboxの戻り先、日英の接続ガイドと照合します。手元の拡張とIDが異なる場合は、旧版を残したままJSONLでの移行と再接続を検証します。
- 運営者名、問い合わせ窓口、公開範囲を確定します。[紹介ページ候補](https://truefav.github.io/about/)と[プライバシーポリシー候補](https://truefav.github.io/privacy.html#privacy)がログイン不要で開け、申請版の内容と一致することを提出前に確認します。

### 画面候補と説明文

Chrome拡張に同梱した架空のデモで、次の4枚を撮影済みです。掲載時にはデモであることを明記し、提出版の表示と機能を照合してください。

| ファイル名 | 説明文 |
| --- | --- |
| `01-gallery.png` | 画像で絞り込み、保存した作品や写真をカードで見比べます。 |
| `02-search.png` | 「ネルドリップ」で検索し、喫茶店の記事の中で一致した一節を確認します。 |
| `03-related.png` | 投稿の「関連するブックマーク」から、紹介されていた記事を見つけます。 |
| `04-memo.png` | 「メモを追加」で表紙の配色案をマイタグと一緒に残します。URLは不要です。 |

### 撮影の再現

ソース一式のルートで[開発環境](development.md)を準備します。WindowsのPowerShellでは、Chromeの実際の場所と対象のChrome拡張のビルド先を指定します。`TRUEFAV_BUILD` が空なら `dist` を使います。

```powershell
$env:TRUEFAV_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:TRUEFAV_BUILD = '.\dist'
$env:TRUEFAV_STORE_OUTPUT = '.\test-results\store-extension'
node scripts/browser-store-check.mjs --extension --all-languages
```

拡張版に同梱された架空のサンプルを、一時プロファイルで外部通信を遮断して開きます。各言語で画像一覧、記事本文の検索、関連するブックマーク、URLなしのメモとマイタグを撮影します。画像は出力フォルダーの各言語のサブフォルダーに1280×800のPNGで保存します。既存の画像を残す場合は別の出力先に変更してください。撮影後はフォント、表示の欠け、個人情報の写り込みがないかを確認します。

日本語だけ撮影するときは `--all-languages` を外します。この場合は出力先の末尾に `-ja` が付きます。Web版のデモで試す場合は `npm run build:web` の後に `--extension` を外します。Web版の画像が拡張版の画像を上書きしないよう出力先も変えます。
