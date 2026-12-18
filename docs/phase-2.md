# TrueFav Web版・PWAの使い方

[公式Web版を開く](https://truefav.github.io/) · [サンプル24件で試す](https://truefav.github.io/index.html?demo=1)

TrueFav 0.19.0のWeb版はPCやスマホのブラウザで使えます。SNSの操作に合わせた保存や記事本文の取り込みには拡張版を使います。取り込んだ記事はWeb版でも、同期やJSONLの取り込み後に全文検索できます。

初回の一覧が空でも、元のデータが失われたとは限りません。Web版と拡張版は別々に保存します。元の一覧を開けるうちにJSONLを書き出し、[移行方法を選んでください](https://truefav.github.io/guide/#chrome)。

自動バックアップの有効化と保存先の指定はブラウザごとに行います。拡張版の自動バックアップ履歴はWeb版に表示されません。[ゴミ箱と自動バックアップの手順](storage.md#ゴミ箱と自動バックアップ)を参照してください。

## 保存先の設定

同じ端末でも拡張版とWeb版の保存場所は別です。同じカードを使うには「設定とデータ管理」→「保存先と同期」で同じ保存先とアカウントを選びます。既存のカードも削除記録も同期されるので、初回接続の前にJSONLでバックアップを取ってください。

- **Google Drive**　「Google Driveに接続」を押し、同じタブで接続を許可します。期限が切れたら、編集中の内容を端末に保存してから一覧上部の「Google Driveに再接続」を押します。[何度も再接続を求められる場合](faq.md#google-driveへの再接続を何度も求められます)もご覧ください。
- **remoteStorage**　対応サービスのアドレスを入力し、接続を許可します。
- **Dropbox**　「Dropboxに接続」を押し、専用フォルダーへのアクセスを許可します。接続するとリンクやメモなどが同期されます。ファイルの原本は同期しません。Dropboxのファイルへのリンクは未接続でも保存できます。

TrueFavを複数のタブで開いているときは、先に開いたタブで設定します。[各タブの表示と同期の引き継ぎ](storage.md#truefavを複数のタブで開いたとき)もご覧ください。

## スマホの共有メニューから保存

一覧の「スマホから保存」からも設定を開けます。0.18.5では一覧の「共有の設定」または「設定とデータ管理」→「共有と保存」を開きます。

### Android

1. [公式Web版](https://truefav.github.io/)をChromeで開き、メニューからアプリとしてインストールします。インストールが可能な場合は、TrueFavの「設定とデータ管理」→「スマホから保存」にもボタンが出ます。
2. 一度アプリを開きます。ブラウザやSNSで共有メニューを開いてTrueFavを選びます。
3. 共有されたURLと、共有元が渡したタイトルや文章を確認します。「保存する」を押して初めて記録します。

[Web Share Target](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target) に対応する環境でリンクを1件ずつ受け取ります。本文中のURLだけを渡すアプリにも対応します。ファイルや複数リンクの一括共有は対象外です。候補に表示されない場合は「URLを追加」に貼り付けてください。

### iPhone・iPad

1. SafariでWeb版を開き、TrueFavの「設定とデータ管理」→「スマホから保存」→「URLをコピー」を押します。
2. Appleの「ショートカット」で「TrueFavに保存」を作り、詳細で[共有シートに表示](https://support.apple.com/ja-jp/guide/shortcuts/apd163eb9f95/ios)をオンにします。URL、テキスト、必要に応じてSafariのWebページを入力にします。
3. 「入力からURLを取得」にショートカットの入力を渡し、リストから最初の1件を選びます。「URLエンコード」でその1件をエンコードします。
4. 「テキスト」アクションに手順1でコピーした文字列を貼り、末尾の `#share=` の直後に、エンコード結果を変数として挿入します。改行や空白は入れません。
5. 「URLを開く」にこのテキストを渡します。以降は共有メニューの「TrueFavに保存」で確認画面を開けます。URLに含まれる & や # を壊さないよう、エンコードは元のリンクだけに1回行います。

文章とリンクを一緒に受け取りたい場合は「リンクと一緒に文章も受け取る」を開き、「文章付きのURLをコピー」を使います。「入力からURLを取得」を使わず、共有されたテキスト全体を一度だけURLエンコードし、`#share=&text=` の直後に挿入します。リンクは1件ずつ送ります。元のアプリがURLだけを共有する場合は投稿本文は付きません。[スマホからの共有手順](https://truefav.github.io/guide/#mobile)もご覧ください。

[ホーム画面への追加](https://support.apple.com/ja-jp/guide/iphone/iphea86e5236/ios)もできます。ショートカットから開くブラウザとホーム画面版は、ローカル保存領域が分かれる場合があります。普段利用するブラウザをそろえるか、同じ保存先に接続してください。

## 手元のZIPからPCで試す

1. Node.js 22.18以上を用意します。ビルド済みの `web-dist` がある場合、配信用の追加パッケージは不要です。
2. 配布ZIPを展開したフォルダーで `node scripts/serve-web.mjs` を実行します。ソースからビルドした場合はプロジェクトのルートで `npm run preview:web` も使えます。
3. [自分のライブラリ](http://127.0.0.1:4173/) または [サンプル](http://127.0.0.1:4173/index.html?demo=1) を開きます。サンプルの変更は保存されません。
4. 終了するときはターミナルで Ctrl+C を押します。

このプレビューは同じPCだけで利用できます。カードは公式Web版と別に保存します。

## 自分で配信する場合のビルドとHTTPS配信

```sh
npm ci
npm test
npm run build:web
npm run check:web
npm run preview:web
```

- Chrome拡張は `dist`、Web版は `web-dist` に出力されます。拡張を読み込む場所は変わりません。
- 静的ホストに公開するのは **web-distの中身だけ** です。プロジェクト全体やバックアップ、設定ファイルはアップロードしないでください。TrueFav専用のオリジンを推奨します。同じオリジンのほかのアプリとデータや権限を共有する可能性があります。
- 例として `https://fav.example.org/truefav/` に配置した場合、起動ページは `https://fav.example.org/truefav/index.html` です。ディレクトリの末尾にはスラッシュを付けます。ホスト側でindex.htmlのパスを書き換えないでください。
- `sw.js` をJavaScript、`manifest.webmanifest` を application/manifest+json として配信します。更新が反映されるよう、起動ページとワーカーは再検証できるキャッシュ設定にします。認証の戻り先とショートカット用URLは配置先に合わせて変わります。
- 初回はオンラインで起動します。ワーカーは画面の起動ファイル、アイコン、プライバシーポリシーや保守方針を収めた `privacy.html` をキャッシュします。データはブラウザのIndexedDBに保存され、Webホストに個人用のデータベースは作りません。
- 新版の準備ができると一覧上部に「新しいバージョンがあります。」と表示します。「更新」を押したタブだけを再読み込みします。別のタブでは編集を続け、保存してから更新できます。「×」で通知を閉じても、すべてのタブとインストール版を閉じて次に開くと準備済みの版に切り替わります。
- ブラウザのサイトデータを消すとローカル保存分も消えます。JSONLで定期的にバックアップしてください。画像・外部動画の表示や元ページへの移動には通信が必要な場合があります。

## 配信者向けの認証設定

以下は自分でWeb版を配信する場合の手順です。公式Web版の利用者は登録不要です。

| 保存先 | Web版で必要な準備 |
|---|---|
| remoteStorage | WebFingerと保存先APIがWeb版のオリジンからのCORS通信に対応し、HTTPSで接続できることを確認します。アドレスを入力して truefav:rw を許可します。 |
| Dropbox | 拡張版と同じアプリのRedirect URIsにWeb版の戻り先を追加します。App keyを `truefav.config.json` の `dropboxAppKey` に設定してビルドします。PKCEを使うためシークレットは不要です。 |
| Google Drive | 拡張版と同じGoogle Cloudプロジェクトで種類「ウェブ アプリケーション」のクライアントIDを作成します。承認済みのJavaScript生成元とリダイレクトURIに配信先を登録し、下記の手順でIDを指定します。権限は `drive.file` のみです。 |

リダイレクトURIには配信先のURLを末尾の `index.html` まで含めて登録します。例では生成元が `https://fav.example.org`、戻り先が `https://fav.example.org/truefav/index.html` です。ローカルで試す場合の戻り先は `http://127.0.0.1:4173/index.html` です。

PowerShellでGoogleのWeb用IDを指定する場合は次のようにします。

```powershell
$env:TRUEFAV_WEB_GOOGLE_CLIENT_ID = "取得したWeb用クライアントID"
npm run build:web
npm run check:web
```

ビルド済みの拡張版があり、Web用IDだけ変更する場合は、環境変数を設定して `node scripts/build-web.mjs` を実行できます。未設定でもローカル保存、JSONL、ほかの設定済みの保存先は利用できます。Chrome拡張用IDはそのまま維持します。クライアントシークレットやトークンを配布ファイルに書き込まないでください。

認証の仕様は[GoogleのWebクライアント用ガイド](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow)と[Dropbox OAuthガイド](https://developers.dropbox.com/oauth-guide)を参照してください。

### 公式サイト向けの Google 設定

通常 Web 版を [公式サイト](https://truefav.github.io/) の直下に置く場合に使う設定です。自分のサイトで運用する場合は、自分の Google Cloud プロジェクトと配信先で設定してください。

| Google Auth Platform の項目 | 設定値 |
| --- | --- |
| ブランディングで利用者に表示するアプリ名 | `TrueFav` |
| ブランディングの承認済みドメイン | `truefav.github.io` |
| ウェブ アプリケーションの管理名 | `TrueFav Web` |
| 承認済みの JavaScript 生成元 | `https://truefav.github.io` |
| 承認済みのリダイレクト URI | `https://truefav.github.io/index.html` |

公式の Web 用 ID は `TrueFav/TrueFav` の Actions 変数 `TRUEFAV_WEB_GOOGLE_CLIENT_ID` と同じ値を使います。ビルドと検査はこの変数を設定した同じシェルで実行してください。`npm run check:web` は指定した ID と配信ファイルの一致を調べ、Google へ通信せずに接続ボタンの状態を確認します。変数が空でもローカル用ビルドは成功するため、公式用のビルド前に値が入っていることを確認します。

通常版は `/` と `/index.html` のどちらから起動しても、認証後は `/index.html` に戻ります。接続すると既存のカードや削除記録も同期します。[サンプル24件](https://truefav.github.io/index.html?demo=1)は自分のカードを開かずに試せます。

公式サイト用のビルドは新しい作業フォルダーで行います。`npm run setup:config` で設定を作り、拡張用GoogleクライアントIDは空欄のまま、`dropboxAppKey` に拡張版と同じDropboxアプリの公開App keyを設定します。Dropboxの戻り先にも `https://truefav.github.io/index.html` を登録します。[アプリ・紹介ページ・使い方ガイドの設定](https://github.com/TrueFav/TrueFav/blob/main/docs/pages.md)の正規URLと共有画像には `TRUEFAV_WEB_PUBLIC_URL=https://truefav.github.io/` も設定してください。

`/TrueFav/` は[スマホ試験用のページ](https://github.com/TrueFav/TrueFav/blob/main/docs/pages.md)です。通常版と同じ生成元を使うため、同じホスト上には信頼できるコードだけを公開してください。

## 配信後の確認

- Androidの共有とiPhoneのショートカットから同じURLを送り、キャンセルで保存されず、確定後は再起動しても検索できることを確認します。
- オンラインで起動した後に機内モードで再起動し、保存済みのメモ検索と新しいURLの追加を試します。接続を戻し、管理画面を開いて同期します。
- 拡張とWeb版を別の空のテスト環境に用意し、同じ保存先でカード、添付画像、記事本文、編集と削除が反映されることを確認します。Googleでは拡張版の既存フォルダが見えることも確認します。
