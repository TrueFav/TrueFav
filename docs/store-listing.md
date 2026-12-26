# Chrome 拡張版の掲載文案

## 名称

TrueFav — いいねとメモとブックマーク

## 短い紹介

どこで見たか忘れても、覚えている言葉で見つかる。SNSの投稿やWeb記事をさっと保存。投稿文、取得できた記事本文、自分のメモをまとめて検索できます。

## 詳しい紹介

「窓際で本が読める、あの喫茶店。どこで見たっけ？」

TrueFavなら「窓際」のひと言で、保存したSNSの投稿、取り込んだ記事本文、自分のメモをまとめて検索。端末内での保存と検索に登録は不要です。

・右クリックでページを保存。連携したSNSでは「いいね」やブックマークで投稿も保存できます。
・タイトルや投稿者などの基本情報だけのカードでも投稿を表示。配信元に接続する自動表示と短縮リンクの自動確認は、サイトごとに選べます（初期オフ）。
・Alt＋Shift＋Fで検索窓を開き、候補から保存したページへ。検索語を入れてShift＋EnterでTrueFav内を検索。候補を選ばずEnterでChromeの既定のWeb検索も使えます（新規インストール時はオン）。
・Chromeのブックマークをフォルダー単位で取り込めます。サイドバーではタグで絞り込み、ピン留めしたページやメモをすぐ開けます。
・Markdownでメモを書き、一覧でタスクにチェック。変更履歴から以前の内容も見返せます。
・「今日のメモ」にその日の考えを追記。「ボード」で未完了やあとで見るの件数を確認し、以前保存したカードも日替わりで見返せます。日ごとのメモは初期設定では一覧や検索結果に表示されません。
・メモは下書きから再開できます。新規保存の直後なら通知から取り消せます。
・カード詳細から、取得できる記事本文やプレビュー画像1枚をこの端末だけに残し、オフラインで読めます。

カードは端末に保存。同期とAI連携は初期オフです。自分のクラウドでスマホと同期できます。AIには、選んだカードをもとに「好きな喫茶店の共通点は？」と聞くことも。公式MCPサーバーは共有内容を一時処理し、カードやメモの内容を保存しません。

AIによる書き込みは初期オフ。新規接続で書き込みを許可するときは、自動で反映する操作を確認して同意します。対象はメモの追加・追記、チェック変更、対応サーバーでのURLやタグの追加です。本文の書き換えは毎回確認します。反映した内容は「AIの変更履歴」で確認できます。

画像のプレビューでは保存前でも配信元に接続します。pixivの表紙に外部サービスphixivを使うと作品IDが伝わります。phixivの閲覧リンクや画像URLをAIに渡すには、表紙の設定とは別に作品ごとの許可が必要です。AIが取得した画像を学習に使うかどうかは、接続先の方針と設定によって異なります。

---

## 掲載作業用メモ（公開文の対象外）

### Chrome ウェブストアへのリンク

0.19.5から、ストアの掲載ページへ移動したときだけ、リンク元を表す固定の値をURLに付けます。紹介ページは `truefav_about`、使い方は `truefav_guide`、Web版は `truefav_web`、READMEは `github`、配布用の導入案内は `truefav_docs`、動画は `youtube` です。キャンペーン名は `chrome_extension` で共通です。個人、端末、カード、検索内容を識別する値は加えません。アプリ内の操作は計測しません。

以下は動画の説明欄用です。公開済みの動画には自動で反映されません。

- [日本語の紹介動画](https://youtu.be/g6xLjA_367w) 用　Chromeに追加 https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=ja&utm_source=youtube&utm_medium=video&utm_campaign=chrome_extension
- [英語の紹介動画](https://youtu.be/fPPxbu9TdSM) 用　Add to Chrome https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=en&utm_source=youtube&utm_medium=video&utm_campaign=chrome_extension

ストアの[Google アナリティクス](https://developer.chrome.com/docs/webstore/google-analytics?hl=ja)で流入元ごとの傾向を確認します。少数のアクセスは表示されないことがあります。

### 掲載準備中の版

本体0.25.5では、保存した短縮リンクの転送先を調べる任意の `webRequest` と、YouTube再生元の識別用に `declarativeNetRequestWithHostAccess` を追加しました。初回のSNS選択は折りたたんで表示します。名称・短い紹介は維持し、別項目のTrueFav New Tabは変更しません。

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
| `declarativeNetRequestWithHostAccess`（YouTubeへのアクセスは任意） | Chrome拡張からYouTubeの動画を埋め込む場合、再生元を識別する情報が通常送られません。利用者が許可した場合に限り、TrueFav自身からYouTubeの公式プレーヤーへのフレーム要求だけに、拡張名とIDをRefererとして設定します。他のタブでの通常の閲覧には適用しません。許可しなくても元のページを開けます。 |
| `webRequest`（任意） | 保存済みの短縮リンクの転送先を調べるため、手動時は選んだリンクの短縮元、自動確認を有効にするときは選んだサービスの短縮元（Xは `t.co`、TikTokは `vt.tiktok.com`、`vm.tiktok.com`、`www.tiktok.com`、`tiktok.com`）へのアクセスとこの権限を求めます。自動確認はサービス別に初期オフで、メインの一覧や詳細で画面に入った対象カードに限ります。TrueFav自身の確認リクエストだけを対象とし、通常の閲覧は調べません。表示対象はXの投稿またはTikTokの動画・写真に限ります。確認結果はメモリ内のみで、保存したURLは変更しません。許可せず通常の投稿URLを指定することもできます。 |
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

**英語での `webRequest` 権限理由**　TrueFav needs this permission to check redirects for saved short links. For a manual check it requests access to the selected link’s host. For automatic checks it requests access to the chosen service’s hosts (t.co for X, or vt.tiktok.com, vm.tiktok.com, www.tiktok.com and tiktok.com for TikTok). Automatic checks are off by default and limited to eligible cards visible in Main. TrueFav examines only its own lookup requests, never normal browsing. Only X posts and TikTok video or photo posts are eligible for preview. Results stay in memory. The saved URL does not change. You can also enter the full post URL without granting access.

**英語での `tabs` 権限理由**　TrueFav requests this permission only if you enable “Suggest open tabs” in Quick search. It matches titles and URLs of other HTTP and HTTPS tabs in regular windows on this device and switches to the tab you choose. It excludes incognito tabs and does not store, sync or send your tab list off the device.

**英語での `search` 権限理由**　TrueFav uses Chrome’s default search engine when you submit a query without choosing a suggestion in Quick search, the sidebar, tf mode in the address bar or the optional TrueFav New Tab extension. It opens regular URLs directly. Web search is on for new installations and can be turned off in Advanced settings. TrueFav does not send queries off the device as you type or change your default search engine.

**英語での `favicon` の権限理由**　TrueFav uses Chrome’s `_favicon` to help users identify saved links in the library and in-page sidebar. “Show site icons” is preselected during setup and takes effect only after users apply their selection and grant permission. The extension uses local icons without fetching them from external sites, storing them or syncing them. Turning the option off revokes the permission.

**公式Web版との通信**　拡張の導入確認と一覧の起動は公式Web版だけを対象とし、カード・検索語・認証情報は渡しません。利用者が別途引き継ぎを始めたときのみ、専用の画面からサービス名を渡すか、確認のうえ端末内でカードをコピーします。容量解放ではカードと保存済み記事本文を端末内で照合し、利用者が削除を選ぶと再照合してからこのPCのWeb版だけを整理します。カードの共有プレビューと不具合報告用の診断表示は端末内で行います。

**リモートコード**　拡張機能の処理は同梱し、外部APIの応答はデータとして扱います。Threads、Reddit、ニコニコ動画は手動で開いたときか、自動表示を許可したカードが画面に入ったときに、拡張APIや保存データにアクセスできない隔離ページ `embed.html` で各社の公式埋め込みスクリプトを読み込みます。Xは投稿IDと表示言語、`dnt=true` を指定し、Xが配信する表示用ページをカード内の別オリジンのフレームで直接開きます。Xの表示枠からの通知は高さの調整だけに使います。ほかの公式プレーヤーや投稿も外部フレームで表示します。表示枠内の投稿内容を取り出したり、外部から拡張機能の操作を受け付けたりしません。審査では[Manifest V3の要件](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)に沿って隔離ページを含む読み込み先と機能を説明します。

**埋め込みの通信**　表示・再生ボタンで接続します。通信内容は事前に隣の「i」で確認でき、Xには閲覧情報の利用とCookieの告知も添えます。自動表示は初期オフです。この端末のメインでサイトごとにオンにすると、対象のカードが一覧や詳細で画面に入ったときに、そのサイトに自動で接続します。いつでもオフにできます。設定は同期やバックアップに含めません。以前、詳細だけで許可したサイトは、一覧での表示を別途選ぶまで詳細だけで接続します。通常の投稿URLでも短縮リンクでも、タイトル、自動取得した投稿者名・アカウントID、投稿日、作品タグ、確認済みの動画サムネイルだけなら埋め込みを表示できます。URL以外の本文、写真、動画本体や手動添付がある場合や、投稿情報を手動で修正・削除した場合は保存内容を優先し、埋め込みは表示しません。読み込み後は重複するURLやサムネイルを省き、タイトル、メモ、マイタグは残します。元のページも開けます。

### データ申告の判断メモ

[プライバシー欄の入力手順](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)と[ユーザーデータのFAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)に沿って、端末内の処理と外部への送信を区別します。任意機能を有効にしたときの送信先も含め、提出版の通信と照らして各欄を判断します。

| 確認する区分 | 照合するデータと処理 |
| --- | --- |
| 個人を特定できる情報・認証情報 | 同期先のメールアドレスやアカウントID、認証トークン、投稿者名や識別子。認証情報は接続維持に使い、カードの書き出しには含めません。 |
| クラウド参照型MCP | 指定したマイタグを初期設定として、既存のタグ指定が維持されること、「すべてのカード」を選ぶと今後の追加分も対象になることを確認します。メモとファイルの個別許可、ゴミ箱・添付・原本の除外、通常の4 MiB上限、分割時の詳細と本文の個別許可、認証情報の管理、解除後のクラウドとAIサービスの履歴も照合します。 |
| クラウドAIの変更 | 書き込みは初期オフです。端末・接続ごとに同意した操作だけを自動で反映します。メモの追加・追記、チェック変更、対応サーバーでのURLやタグの追加を、一覧の表示中や同期時に照合します。本文の書き換えや競合は確認が必要です。変更後も通常の同期・共有設定に従います。 |
| クイック検索 | Web検索と新しいタブでの保存済みリンクの候補表示は本体0.20.5以降の新規導入時に初期オン。更新時は未設定を含めて従来の動作を維持します。候補を選ばずに確定した検索語の送信先はChromeの既定の検索エンジンです。アドレスバー自体の挙動はChromeの設定に従います。新しいタブの候補表示がオンの場合のみ、TrueFav New Tab 1.1.0以降の入力中の検索語を端末内で受け取り、保存済みリンクのタイトルとURLを専用拡張に渡します。タブの候補も許可した場合に限り、該当するタブのタイトル・URLと切り替え用のタブ番号も渡します。 |
| 投稿・動画の埋め込み | 手動で開いた場合と、自動表示をサイトごとに許可した場合の両方で、投稿や動画の識別子、接続元情報、ブラウザの設定に応じたCookieの取り扱いを確認します。自動表示をオフにした後に、新しく画面に入ったカードが埋め込み用の通信を始めないことを確認します。 短縮リンクの転送先の自動確認・表示は別に許可し、オフのままでは一覧の表示だけで問い合わせないことも確認します。 |
| ウェブ履歴・ユーザーのアクティビティ | 保存対象のURL、タイトル、保存日時、いいねや保存の操作。閲覧履歴全体は取得しません。再訪時の更新、投稿の照会、リンク確認でどのURLや識別子を送るか照合します。 |
| pixiv作品の表紙とAI用リンク | 表紙の許可後、過去と今後の作品を表示するときの直接照会と画像取得でphixivに伝わる作品ID、画像のパス、IPアドレスを確認します。表紙とAI用リンクは別々に初期オフです。AI用リンクを有効にしただけでは閲覧ページも画像URLも渡しません。作品ごとの許可と取り消しを確認します。AIがリンクを開くとphixivに作品IDが、画像の場合はパスも伝わります。 |
| ウェブサイトのコンテンツ | 投稿本文、選択文、ログイン後の記事、メモ、画像、ファイルの内容。任意の同期、利用者が指定したGoogle Drive・Dropboxへの原本アップロード、AIクライアント用のファイル出力を分けて確認します。 |
| 個人的な通信・位置情報など | 選択文や記事に個人的な通信が含まれる場合や、外部接続先にIPアドレスが伝わる場合の扱いを確認します。 |

TrueFavの開発者はカードやメモの内容を広告、販売、信用評価、汎用AIモデルの訓練に使いません。利用状況を開発者に送信する機能はありません。TrueFavがphixiv連携で渡すのはリンクです。AIが画像を取得した場合の扱いは、AIの学習への利用を含め、接続先の方針や設定によって異なります。画像の配信元への接続と、外部のAIが出力ファイルを読み取る場合の説明も確認します。

### 審査担当者向けの試験手順案

[テスト手順](https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions)の「追加の手順」には、以下から1言語だけを選び、枠内の本文を貼り付けます。従来どおり日本語を推奨します。各案は改行を含めて500文字以内です。端末内で完結する確認なので、ユーザー名とパスワードは空欄で構いません。

#### 日本語（ja）

```text
ログイン不要。同期・AI連携は初期オフ。AIの書き込みは許可した操作に限り、自動反映は事前に同意した変更だけです。本文の書き換えは毎回確認します。
1. https://example.org/ で拡張アイコン→「一覧を開く」。初回は「SNSの保存を設定する」を開き「ブックマーク中心」「TrueFavの一覧」を選び「選択を反映」。
2. 「今日のメモ」に「- [ ] 文庫本を持参」と入力し「書き留める」。「ボード」→「未完了」でチェックし、「今日のメモ」に戻って確認します。
3. 一覧で「文庫本」を検索し、「今日のメモを含める」を選ぶと結果に表示されます。
4. 元のページを右クリックし、TrueFavの「このページをあとで見る」で保存。「ボード」→「あとで見る」で確認します。
5. 「設定とデータ管理」→「AI連携」→「AIの変更履歴」を確認。接続やファイル作成は不要です。
6. 元のページでAlt+Shift+Fを押し example.org と入力。Tabで候補を選びEnterで開きます。
```

#### English（en）

```text
No login.
1. On https://example.com/ click TrueFav → Open library. Choose Bookmarks first and TrueFav library. Uncheck Show site icons → Apply selection.
2. Add a note with window. Close and restore the draft. Save, search window, then edit in Card details. Add another note and undo its save.
3. On the site press Alt+Shift+F, type window, then Shift+Enter.
4. Settings & data → AI integration → Use a local MCP server. Both pixiv options start off. phixiv requires per-work consent.
```

#### 한국어（ko）

```text
로그인 없이 확인합니다.
1. https://example.com/ 에서 확장 프로그램 아이콘 → ‘라이브러리 열기’를 누릅니다. ‘북마크 위주’와 ‘TrueFav 라이브러리’를 선택합니다. ‘사이트 아이콘 표시’를 끄고 ‘선택 적용’을 누릅니다.
2. 메모 추가에서 window를 입력하고 닫습니다. 임시 저장본을 복원하고 저장한 후 window로 검색해 카드 상세 정보에서 편집하세요. 새 메모를 하나 더 저장한 직후 저장 취소도 확인하세요.
3. 원래 탭에서 Alt+Shift+F를 누르고 window를 입력한 뒤 Shift+Enter로 TrueFav 안에서 검색합니다.
4. ‘설정 및 데이터 관리’ → ‘AI 연동’ → ‘이 PC에서만 연동’에서 pixiv 옵션 두 개가 꺼져 있고 학습 관련 안내가 표시되는지 확인합니다. phixiv 링크와 이미지 URL은 작품별 허용이 필요합니다.
```

#### 简体中文（zh-CN）

```text
使用新的 Chrome 个人资料，无需登录。同步和 AI 共享默认关闭。
1. 打开 https://example.com/ ，点击扩展图标，选择“打开收藏库”。首次使用时选择“以书签为主”和“TrueFav 收藏库”，取消勾选“显示网站图标”，点击“应用选择”。
2. 添加笔记，输入 window，关闭后恢复草稿并保存。搜索 window，从卡片详情编辑笔记。再保存一份新笔记并立即撤销保存，确认该卡片已移到回收站。
3. 回到原标签页，按 Alt+Shift+F，输入 window 后按 Shift+Enter 在 TrueFav 内搜索。全新安装时，不选建议项直接按 Enter 会使用默认搜索引擎。
4. 进入“设置与数据管理”→“AI 连接”→“使用本机 MCP 服务器”。确认两个 pixiv 选项均未勾选，并显示关于 AI 训练的提示。共享 phixiv 浏览链接和图片网址需要逐件授权。无需连接服务或创建文件。
```

#### 繁體中文（zh-TW）

```text
使用新的 Chrome 設定檔，無須登入。同步與 AI 分享功能預設關閉。
1. 開啟 https://example.com/ ，按一下擴充功能圖示，選擇「開啟收藏庫」。首次使用時選擇「以書籤為主」和「TrueFav 收藏庫」，取消勾選「顯示網站圖示」，按「套用選擇」。
2. 新增筆記，輸入 window，關閉後還原草稿並儲存。搜尋 window，從卡片詳細資料編輯筆記。再儲存一份新筆記並立即復原儲存，確認該卡片已移到垃圾桶。
3. 回到原來的分頁，按 Alt+Shift+F，輸入 window 後按 Shift+Enter 在 TrueFav 內搜尋。全新安裝時，未選取建議項目直接按 Enter 會使用預設搜尋引擎。
4. 開啟「設定與資料管理」→「AI 連線」→「使用本機 MCP 伺服器」。確認兩個 pixiv 選項都未勾選，且畫面顯示 AI 訓練相關提醒。分享 phixiv 瀏覽連結和圖片網址須逐件授權。無須連線或建立檔案。
```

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
