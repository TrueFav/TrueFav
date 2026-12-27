# GitHub Pages でスマホのカード受信とメモの編集を試す

PC で保存した試験用のファイルカードをスマホで開き、メモの変更が双方に届くかを確かめます。閲覧だけを試すときは `drive` を使います。スマホから書き込む試験は `edit` で行います。どちらも通常のライブラリとの同期、端末への永続保存、原本の自動取得は行いません。画面を閉じた状態での受信は対象外です。

## 最初は手元で確認する

Node.js 22.18 以上で、プロジェクトのルートから実行します。

```sh
npm run build:pages
node --test tests/pages-build.test.ts tests/pages-drive.test.ts
```

表示された `release/pages-demo-…` の中の `index.html` をブラウザで開いてください。「メモの更新を試す」で架空のカードの表示が変わります。デモには Google の接続用モジュールがなく、接続用 ID が環境にあっても使いません。ビルドと上記の検査には npm パッケージのインストールも不要です。

[開発環境](development.md)で Playwright と Chrome または Chromium を使える場合は、`npm run check:pages` でブラウザでの検査も行えます。外部との通信を遮断し、認証と Drive の応答を模擬します。実機での合格とは区別してください。

## 通常Web版と試験ページの公開先

[GitHub Pages のサイトの種類](https://docs.github.com/ja/pages/getting-started-with-github-pages/what-is-github-pages)に合わせて、公開先を分けています。

| 用途 | 公開先 | 更新元 |
| --- | --- | --- |
| 通常Web版 | [https://truefav.github.io/](https://truefav.github.io/) | [TrueFav/truefav.github.io](https://github.com/TrueFav/truefav.github.io) の `main` 直下 |
| 紹介・開発者向け案内 | `https://truefav.github.io/about/` | 通常Web版と同じリポジトリの `about/` |
| 画像付きの使い方 | [https://truefav.github.io/guide/](https://truefav.github.io/guide/) | 通常Web版と同じリポジトリの `guide/` |
| スマホでの受信・編集試験 | [https://truefav.github.io/TrueFav/](https://truefav.github.io/TrueFav/) | [TrueFav/TrueFav](https://github.com/TrueFav/TrueFav) の手動ワークフロー |

通常Web版の更新には、[Web版のビルド手順](phase-2.md#公式サイト向けの-google-設定)を使います。Web用のGoogleクライアントIDとDropboxの公開App keyでビルドします。公式サイトには検査済みの `web-dist` の中身だけを反映し、`.nojekyll` を残します。

### アプリ・紹介ページ・使い方ガイド

普段の入口は `/`、PWAの起動先とGoogle・Dropbox認証の戻り先は `/index.html` です。どちらも同じアプリを開きます。紹介ページへはWeb版の設定の「TrueFavについて」からも移れます。使い方ガイドは初回画面の「使い方を見る」、サイドバーの「ヘルプ・使い方」、紹介ページの「使い方」から開けます。

`/about/` と `/guide/` は静的なHTMLとCSSで表示し、アプリのスクリプトや認証を起動しません。どちらも画像を含め、アプリのオフライン準備の対象外です。ガイドの画像は架空のデータを使い、個人の保存内容やアカウント情報が写らないようにします。

公式サイト用には `TRUEFAV_WEB_PUBLIC_URL=https://truefav.github.io/` を、Web用GoogleクライアントIDと同じシェルに設定してからビルド・検査します。配信先は末尾が `/` のHTTPSのURLで、サブディレクトリにも対応します。アプリ・紹介ページ・ガイドにはそれぞれの正規URL、タイトル、説明、Open GraphとXのカード用メタタグを出力します。設定が空の場合、配信先を固定するタグは出力しません。

紹介とガイドは、日本語を各ディレクトリ直下、英語・韓国語・簡体字・繁体字をそれぞれ `en/`、`ko/`、`zh-CN/`、`zh-TW/` に配置します。各言語のページは `hreflang` で相互に参照し、対象外の言語には英語のページを指定します。SNSの共有画像は各言語の紹介とガイドで共通です。アプリのルートには日本語の画像を使います。

公式URLを指定したときだけ `robots.txt`、`sitemap.xml` と Search Console の所有権確認ファイルを出力します。確認ファイルは公開後も残します。サイトマップにはルート、紹介・ガイド・移行・動画の各5件、プライバシーポリシー1件の計22件を登録します。引き継ぎ画面は引き続き `noindex` とし、利用者のURL、検索語、認証やデモのパラメーターはサイトマップや共有画像に含めません。

### 紹介とガイドのアクセス解析

公式配布で計測する場合だけ、同じシェルで `TRUEFAV_GA4_ID` に「TrueFav 公式サイト」のウェブストリームの測定IDを設定します。拡張計測、Google シグナル、広告向けの機能はオフにします。測定IDを省略するか、公式以外を配信先にすると、同意画面と計測用の4ファイルを出力しません。

紹介とガイドで同意した場合だけ、外部のタグを隔離した枠で読み込みます。毎回の表示に一時的な識別子を使うため、人数やリピーター率の解釈には向きません。閲覧とリンクの利用傾向を見ます。流入元は `source_group`、ガイド内の活用スタイルは `style_id` の固定値を使います。遷移先を増やす際も、検索語、ページの生のURL・タイトルやリンク文字列を渡さないでください。

公式向けの `npm run verify` に続けて `node scripts/browser-site-analytics-check.mjs` を実行します。実際のGoogleへの通信を代用品に置き換え、5言語で同意前・拒否後の停止と、同意時の送信内容を確かめます。

計測用の枠は、保存済みカードがあるサイトと切り離すため、Cloudflare の専用サイト `https://truefav-site-metrics.truefav.workers.dev/site-metrics.html` から読み込みます。配布するのは `web-dist/site-metrics.html` だけです。HTMLの変更時は専用サイトの静的ファイルも更新し、配信された内容を照合してください。`html_handling` は `none` とし、レスポンスヘッダーで `Content-Security-Policy: frame-ancestors https://truefav.github.io` と `Referrer-Policy: no-referrer` を指定します。MCPの設定や認証情報は使いません。

計測用スクリプトは公式Web版の `/site-metrics.js` を参照します。専用サイトの枠内で公式サイトからの開始通知を受けた場合にのみ動作し、計測用Cookieの読み書きはその枠のメモリ内で完結します。閲覧の二重計上を避けるために、初期化より先に自動の閲覧計測を止めます。タグの動作を再検証する際は、送信先への通信を遮断し、まとめて送信される複数のイベントも分けて数えてください。

1. 紹介ページの見出しや挿絵を変えたら、ビルド前に5言語のフォントを使える環境で `node scripts/browser-about-check.mjs --preview` を実行します。`web/about/` と各言語のサブディレクトリにある `preview.png`（1200×630）で文字化けや見切れがないか確認します。その後、`npm run build:web`、`npm run check:web`、`node scripts/browser-about-check.mjs`、`node scripts/browser-guide-check.mjs`、`node scripts/browser-tour-check.mjs` を実行します。画面の記録は `test-results/about/`、`test-results/guide/`、`test-results/tour/` にあります。
2. `npm run preview:web` を起動し、表示されたURLとその下の `about/`、`guide/`、デモ、プライバシーポリシーを確認します。`npm run check:web-update` で通知、更新ボタン、別タブの下書き保護を確認します。アップデート時は `node scripts/browser-web-upgrade-check.mjs <旧版の配信ディレクトリ>` でオフライン起動・未送信メモの保持も調べます。
3. 更新先の最新コミットと更新前の控えを照合します。公開の承認後、HTML、ワーカー、CSS、JS、画像、検索用ファイルをまとめて反映します。公開後に各言語の正規URLと共有画像、サイトマップ、Google認証の戻り先、アプリ起動を確認します。不具合時は直前の公開コミットの内容に戻し、利用者のブラウザの保存領域は消しません。

### スマホの試験ページ

[通常Web版のサンプル](https://truefav.github.io/index.html?demo=1)は架空の24件です。以下の手動ワークフローは `/TrueFav/` の試験ページだけを更新します。試験を終えたら、試験ページをGoogleに接続しないデモに戻します。

- リポジトリを公開すると、そこに置いたソースと履歴も閲覧できます。初回は配布用に確認した最新のソースだけを、新しい履歴の起点にします。手元の既存履歴、個人用設定、試験ログ、バックアップ、`release` 全体は送信しません。
- Pages の公開範囲は別に確認します。GitHub Free では公開リポジトリが必要です。非公開リポジトリを使えるプランでも、サイトは原則として一般公開されます。検索除外の指定や試験コードはアクセス制御にはなりません。
- 同じ所有者の標準 URL は、リポジトリを分けてもブラウザの[オリジン](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)が共通です。Google の JavaScript オリジンの許可も他のプロジェクトに及びます。同じホスト上の別サイトや既存のサービスワーカーを信頼できないときは、接続版を専用のホストに分けます。

## 試験ページを公開する手順

1. [ワークフロー](../.github/workflows/pages.yml)を含む最新ソースを `main` に置き、Actions の「TrueFav Pages」で `check` を実行します。起動は手動限定です。通常の push やプルリクエストでは動きません。
2. Settings → Pages → Build and deployment の Source を **GitHub Actions** にします。環境 `github-pages` のデプロイ元を `main` に限定します。[GitHub の手順](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)も参照してください。
3. まず `demo` を選んで実行し、デプロイ結果の HTTPS の URL を PC とスマホで開きます。アイコンとスタイルの表示、メモの切り替え、Google への接続がないことを確認します。
4. 実際に Drive を試す場合だけ、下記の設定を行って `drive` または `edit` を選びます。実行時にはブランチが `main` で、公開先が `/TrueFav/` であることを確認してください。

| 選択肢 | 実行内容 |
| --- | --- |
| `check`（初期値） | 接続なしで 3 つのモードを検査。公開中のページには変更なし |
| `demo` | 架空のカードを表示する HTML、CSS、JS、アイコン、ライセンスと素材の説明の計 6 ファイルを公開 |
| `drive` | 上記に接続と読み取りの JS を加えた計 8 ファイルを公開。設定不足ならビルドで停止 |
| `edit` | 閲覧版にメモの編集画面と更新処理の JS を加えた計 10 ファイルを公開。書き込みを試すときだけ使用 |

[ビルド処理](../scripts/build-pages.mjs)は毎回新しいディレクトリに対象ファイルだけを出力します。古い `web-dist`、本体の同期処理、サービスワーカー、設定ファイル、拡張機能の配布物はサイトに含めません。サイトの公開と本体のリリースは別の操作です。

## Google Drive の設定

1. [Google の設定手順](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)に沿い、試験フォルダーを作った拡張版と同じ Google Cloud プロジェクトで Drive API、同意画面、テストユーザーを確認します。アプリの公開対象を試験に必要な利用者に絞ります。既存の拡張版への影響がある変更は事前に確認します。
2. **ウェブ アプリケーション**用の OAuth クライアントを用意します。承認済みの JavaScript 生成元には公開 URL のスキームとホストだけを登録します。上の試験ページの場合は `https://truefav.github.io` です。試験ページは [Google Identity Services のポップアップ](https://developers.google.com/identity/oauth2/web/guides/use-token-model)で認証するため、通常 Web 版のリダイレクト URI の設定とは異なります。
3. GitHub リポジトリの Settings → Secrets and variables → Actions → Variables で `TRUEFAV_WEB_GOOGLE_CLIENT_ID` を設定します。値は HTML 上で公開される Web 用のクライアント ID です。シークレット、トークン、拡張用 ID、フォルダー ID は設定しません。

Google に要求する [`drive.file`](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) は対象ファイルへの書き込みも可能な権限です。閲覧版の Drive API 通信は GET に限定します。編集版でも自動で行うのは読み取りだけです。認証情報、受信カード、下書きはメモリー上だけで扱います。GitHub Pages ではアクセス元の IP アドレスが記録されます。

## スマホからメモを変更する場合

1. PC の受信側で試験用の 1 件が見えていることを確認します。スマホでは「メモの同期テスト」を開き、下記の手順で同じカードを表示します。試験中は両方の画面を開いておきます。
2. 「メモを編集」で短い架空の文を入力し、「メモを保存」を押します。空欄で保存するとメモが消えます。更新後の内容を Drive から読み戻したら、PC に同じ文が自動で届くことを確認します。
3. 同じ画面で「前のメモに戻す」を押し、PC でも元の文に戻ることを確認します。戻せるのはこの画面で直前に保存した版が最新の間だけです。復元後も更新日時と Drive の変更履歴は進みます。

## メモの保存中に通信が切れたら

**スマホの試験画面は開いたままにしてください。** 通信が戻ったら、画面内の「最新のメモを取得」を押します。この操作は読み取りだけです。ブラウザの再読み込みやタブを閉じる操作、接続の終了、認証の期限切れで下書きは消えます。

| 再取得した結果 | 次の操作 |
| --- | --- |
| 保存前のままで、下書きが残っている | 下書きを確認し、「メモを保存」を 1 回押します。入力し直す必要はありません。 |
| 「メモの保存を確認しました」と表示された | 保存済みです。再送は不要です。切断中に追記した部分があれば、下書きに残っています。 |
| 別の端末が保存していた | 最新のメモと下書きを見比べ、必要な内容を下書きに反映してから保存します。再編集まで保存は無効です。 |
| 「前のメモに戻す」の途中だった | 元の文に戻っていれば完了です。戻す前の版のままなら、もう一度「前のメモに戻す」を押せます。 |
| まだ取得できない | 接続状態を確認し、通信が安定してからもう一度「最新のメモを取得」を押します。 |

試験画面は接続中だけ、送信したカード全体の照合値をメモリーに保持します。再取得したカードの保存先、版、照合値から保存結果を判定します。別の端末が同じ文を異なる時刻に保存した場合は、自分の操作として取り消せません。自動で書き込みを再送することはありません。

[編集処理](../web/pages/memo.js) は本体が書き出した 4,096 バイト以内の試験用 JSON を対象にします。保存前に対象と内容を再確認し、[ファイルの更新](https://developers.google.com/workspace/drive/api/reference/rest/v2/files/update)には同じ版の ETag を `If-Match` に指定します。既存の JSON のうち書き換える項目はメモと更新日時です。新規作成や削除、リンク先のファイルの書き換えは行いません。

## 実機での確認と終了

1. 本人所有・非共有の試験用フォルダーを使います。PC 側も試験専用の保存先に限定します。通常版に試験用の保存先を接続しないでください。
2. スマホのブラウザで試験ページを開き、試験フォルダー名の末尾 5 桁（0〜9、a〜f）を入力します。「Google 認証を準備する」を押した後に「Google Drive に接続する」を押し、PC と同じアカウントを選びます。
3. 受信対象は `remotestorage/truefavqa<5桁>/posts` の直下です。試験フォルダーと `posts` の両方に `appProperties.truefavQA` が必要です。候補の重複、共有、試験用の印の不一致、想定外のカードでは停止します。見つからない場合も通常の保存先に切り替えたり、権限を広げたりしません。
4. ファイルカードは Drive の個別リンク、タイトルと短いメモを中心とする小さな JSON が 1 件だけです。受信後、必要なときだけリンクから原本を開きます。最初から存在したカードの表示と、後から PC で変更したメモの自動反映を別々に確認します。前面で約 30 秒ごとに確認します。手動の再読み込みをせず、所要時間と成否を記録します。
5. 「接続を終了する」で自動確認が停止し、表示とリンクが消えることを確認します。Google 側のアクセス許可は残ります。試験後は `demo` を再公開するか、Settings → Pages でサイトを非公開にします。必要に応じて試験用 Web クライアントの生成元も外します。開いたままのタブは先に接続を終了してください。
