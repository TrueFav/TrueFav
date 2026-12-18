# TrueFav クラウド参照型MCP

外出先で、家のPCを閉じたまま「この前集めた撮影のヒントを、撮影場所ごとに整理して」とAIに頼めます。TrueFavで選んだカードをGoogle DriveかDropboxにまとめておき、AIから問い合わせがあったときだけサーバーが読みます。会話の要点は、URLのないメモとしてTrueFavに保存するよう依頼できます。

[公式Web版](https://truefav.github.io/)からChatGPT、Claude、Claude Code、Codexに接続できます。公式サーバーを使う場合は、Cloudflareのアカウントは不要です。[画面ごとの接続手順](https://truefav.github.io/guide/#cloud-mcp)を確認してください。[ローカル版](../mcp/README.md)も引き続き使えます。

公式サーバーは、公式Web版とChromeウェブストア版からの共有を受け付けます。ソースからビルドした拡張や自分のサイトで動かすWeb版で試す場合は、[手元のテスト環境](#手元で試す)を利用するか、自分でサーバーを設置して接続元を指定してください。

## 利用者の手順

1. TrueFavの「設定とデータ管理」→「AI連携」から「AIでカードを検索」か「会話をメモに保存」を選びます。0.18.5では「データ管理」→「クラウドでAIと共有（MCP）」を開きます。初期状態では接続しません。Web Locksに対応したブラウザで利用できます。
2. 公式Web版とChromeウェブストア版0.18.5・0.19.0では `https://truefav-mcp.truefav.workers.dev` が入力済みです。自分で配信する場合は、接続元が許可されたサーバーのURLを末尾の `/mcp` を除いて入力します。Google DriveまたはDropboxを開き、普段の同期とは別にMCP専用の接続を許可します。
3. 表示されたコードを10分以内に元のTrueFavのタブの「クラウド接続用のワンタイムコード」欄に貼り付け、「次へ」を押します。初期設定の「指定したマイタグのカード」でタグを1つ指定するか、「すべてのカード」を選びます。メモ・ファイルカード・書き込み依頼は個別に許可します。対象件数と「検索できる期間」を確認して「共有を開始」を押します。**「すべてのカード」は今後の保存分も含む**ため、確認画面で共有範囲を確かめてから「OK」を押します。
4. AIアプリでリモートMCPサーバーの追加を選び、表示された `https://ホスト名/mcp` を登録します。Streamable HTTP、OAuth、動的クライアント登録（DCR）、S256のPKCEに対応し、管理者がそのアプリの認証の戻り先を登録している必要があります。
5. TrueFavの「AI接続コードを発行」を押し、10分以内にサーバーの同意画面でアプリ名と戻り先を確認し、コードを入力します。**どちらのコードもAIとのチャットには貼り付けません。** 再発行すると前の未使用のAI接続コードは失効します。
6. まず「TrueFavで、共有しているタグを調べて」と頼んでください。書き込みには、TrueFavで操作を選んだうえで同意画面の「書き込みの依頼も許可する」をオンにします。「依頼を確認」で内容を読み、「反映する」か「見送る」を選びます。自動では反映しません。

### 保存依頼をまとめて承認する

共有を設定した端末で「クラウドでAIと共有（MCP）」→「依頼を確認」を開きます。依頼が複数並んだら、反映したいものにチェックを入れます。たとえば2件を選ぶと「選択した依頼を反映（2件）」と表示されます。ボタンを押して一度確認すると、選んだ依頼だけが順に処理されます。

「表示中の依頼をすべて選択」の対象は、表示中の最大20件のうち許可した追加・追記です。メモの置き換えは1件ずつ確認します。すでに保存したURLの追加や、依頼後に編集したカードへの変更は反映しません。通信が途切れた場合は「依頼を確認」を開き直し、反映済みのカードと残った依頼を確認してください。

### ChatGPTのWeb版で試す

1. TrueFavで、まず架空のカードだけに試験用のマイタグを付けて共有します。メモを検索する場合はメモの共有も選びます。本物の情報を送る前に、共有範囲と接続先を確認してください。
2. [ChatGPTのプラグイン](https://chatgpt.com/plugins)を開き、「追加」→「カスタム MCP サーバーを追加」を選びます。アカウントやワークスペースによってはこの操作ができません。
3. 名前は「TrueFav MCP」、接続タイプは「サーバーURL」、URLはTrueFavに表示された末尾が `/mcp` の接続先、認証は「OAuth」です。OAuthの詳細設定は「動的クライアント登録（DCR）」を使います。GoogleやDropboxの認証情報を入力する必要はありません。
4. リスクと接続先を確認して「プラグインとして作成」→「TrueFav MCP に進む」を選びます。TrueFavの「AI接続コードを発行」を押し、同意画面で戻り先がChatGPTであることを確認してから、10分以内にコードを入力します。**コードはチャットに貼らないでください。** メモ作成の依頼を受け取るには、TrueFavでメモの追加を許可し、同意画面でも「書き込みの依頼も許可する」を選びます。
5. プラグイン詳細の「チャットで試す」から、共有したカードのタイトルを指定し、メモに書いた内容を尋ねます。実際に読めているか確かめるには、自分だけが知っている確認用の文字列をメモに入れ、質問にはその文字列を含めずに答え合わせをします。
6. メモ作成を許可した場合は「TrueFavに『青い栞を持参』というURLなしメモを追加して」と頼めます。共有した端末で内容を確認します。次回の検索にも含めたい場合はメモの共有を許可し、タグで絞っている場合はそのマイタグも付けます。TrueFav側で接続を解除すると、ChatGPTにプラグインが残っていても以前の接続では読めません。

[OpenAIの接続手順](https://developers.openai.com/plugins/deploy/connect-chatgpt)も参照してください。

### Claudeから接続する

[Claudeのコネクタ](https://claude.ai/customize/connectors)でカスタムコネクタを追加します。URLに `https://truefav-mcp.truefav.workers.dev/mcp` を入力し、名前を「TrueFav MCP」、認証を「OAuth」、登録方法を「自動登録（DCR）」にします。クライアントIDやシークレットの入力は不要です。再接続は登録済みのコネクタから始めます。[Claudeの公式ガイド](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)も参照してください。

TrueFavの「AIに共有を許可しますか？」で、戻り先が `claude.ai` であることを確認し、TrueFavで新たに発行したAI接続コードを10分以内に入力します。コードはチャットに貼らないでください。ChatGPTとの併用も可能です。共有対象は共通で、書き込みの依頼は許可画面で接続ごとに選べます。TrueFavでクラウド接続を解除すると、同じ共有を使う全クライアントのアクセスが止まります。

### Claude Code・Codexで公式サーバーを使う

ブラウザと同じPCで認証を開始します。固定の戻り先はアプリの身元を保証しません。自分で認証を開始した場合だけ、下の表と一致することを確認してコードを使います。

- [Claude Code](https://code.claude.com/docs/en/mcp#use-a-fixed-oauth-callback-port) は `claude mcp add --transport http --callback-port 47821 truefav https://truefav-mcp.truefav.workers.dev/mcp` で登録し、`/mcp` で認証します。2.1.229は戻り先が異なるため更新してください。
- [Codex](https://developers.openai.com/codex/mcp/) は `~/.codex/config.toml` に次の設定を追加し、`codex mcp login truefav_cloud` で認証します。[サーバーごとのOAuth設定](https://developers.openai.com/codex/config-reference/)が使える版が必要です。

```toml
[mcp_servers.truefav_cloud]
url = "https://truefav-mcp.truefav.workers.dev/mcp"
oauth.callback_port = 47822
oauth.callback_url = "http://127.0.0.1:47822/callback"
```

公式サーバーの `CLIENT_REDIRECTS` は次の4件です。自分のサーバーでは使うものだけを空白で区切ります。DCRの登録で異なるオリジンは混在できません。認可にはPKCE（S256）が必要です。

| クライアント | 認証の戻り先 |
| --- | --- |
| [ChatGPT](https://developers.openai.com/plugins/build/auth#redirect-url) | `https://chatgpt.com/connector_platform_oauth_redirect` |
| Claude | `https://claude.ai/api/mcp/auth_callback` |
| Claude Code | `http://localhost:47821/callback` |
| Codex | `http://127.0.0.1:47822/callback` |

### どこまで共有されるか

- 「指定したマイタグのカード」では後から同じタグを付けたカードも対象になります。「すべてのカード」ではタグのないカードも今後保存するカードも対象になります。タグを外しても共有は続きます。どちらもゴミ箱のカードは除きます。接続したAIは共有したカードをすべて検索・取得できます。
- 対象のカードのID、日時、タイトル、URL、投稿者、マイタグ、投稿文や概要を含みます。投稿文・概要と許可したメモはそれぞれ先頭最大2,000文字（UTF-16単位）です。どちらの範囲でも、メモの抜粋と単独メモ、共有リンクを含むファイルカードはそれぞれ許可した場合だけ対象です。共有URLにはアクセスに必要な文字列を含む場合があります。
- 検索用の記事本文、添付画像、ファイルの原本、ローカルファイルの保存場所は含みません。検索用ファイルが4 MiBを超えると送信できません。「指定したマイタグのカード」を選び、対象を絞ってください。接続済みの場合、共有範囲の変更には再接続が必要です。大量のカードでは運営環境の処理時間の上限に先に達することがあります。
- 設定した端末で一覧を開いたときとカードの変更後に更新します。同じ内容の再送は期限の1日前まで省略します。待機中の定期的な問い合わせはありません。別端末の編集は、設定した端末に同期されてから共有されます。
- **AIが検索できるのは最後に送信できた時点から、初期設定で7日間です。** 0.19.0で対応サーバーに新しく接続するときは30日間・90日間も選べます。旧版で作った接続は7日間のままです。期限が切れると検索や新しい依頼はできません。「AI連携」で「最終更新」と「検索期限」を確認し、「今すぐ更新」で送り直せます。90日間更新がなければ接続自体が失効するため、再接続してください。期間を変更するときも再接続が必要です。AIアプリ側の認証期限は変わりません。
- 書き込みの返答 `queued` は依頼の受付です。未処理の依頼は1回20件まで表示し、それ以上の場合は約1分ごとに取得範囲を変えます。承認時に依頼の内容、対象の版と共有設定を再確認します。タグで絞っている場合、新規カードを次の検索にも出すには依頼に共有タグを含めます。
- 接続を止めるときはAI側の連携を解除し、TrueFavの「接続を解除」を押します。同じ共有先に接続したすべてのAIからの利用が止まります。サーバーは先に接続情報を削除し、検索用ファイルの削除を試みます。クラウド上の未処理の依頼、ごみ箱、履歴、AI側の履歴は別に管理してください。共有条件の変更には再接続が必要です。
- 通信が途切れて更新・解除が届かなければ、期限まで以前の内容が見える場合があります。再試行できないときはクラウド側でMCP用アプリの許可を取り消し、専用フォルダーを確認します。端末の設定だけを消してもサーバー側では解除されません。

| MCPツール | 内容 |
| --- | --- |
| `search_bookmarks` / `get_bookmark` | 検索と詳細表示。検索は初期5件、最大20件。続きを `offset` で取得 |
| `list_tags` / `list_sources` / `get_statistics` | 共有したカードのタグ、保存元、件数の集計 |
| `create_bookmark` / `create_note` | URL付きカード、URLなしメモの追加依頼 |
| `add_tags` / `append_memo` / `replace_memo` | タグ追加、メモ追記、全文置換の依頼。抜粋しか共有していないメモの置換は不可 |

## サーバーを設置する人へ

### 手元で試す

Node.js 22.19以降を用意し、TrueFavのリポジトリのルートで次のコマンドを実行します。Workerはルートの `src/lib` とTypeScriptの設定を参照するため、`remote` と本体の両方が必要です。検証は別の作業用コピーを推奨します。

```sh
npm ci
npm run setup:config
npm ci --prefix remote
npm run check --prefix remote
npm test
npm test --prefix remote
```

`npm test --prefix remote` はWranglerのdry-runで作ったWorkerをMiniflareで実行します。クラウドは架空のAPI、D1とKVはローカルの一時領域を使用します。テストにCloudflareへのログインや `wrangler.local.jsonc` の作成は不要です。UIも試すにはChromiumを用意し、ルートで次を実行します。ブラウザの場所は環境変数 `TRUEFAV_CHROME` でも指定できます。

```sh
npm run build:web
npm run test:browser --prefix remote
```

### Cloudflareとクラウド側の準備

初回はテスト用のプロジェクトと架空のカードで接続を確かめます。以下は運営者が公開する場合の手順です。通常のWeb版と拡張の同期用アプリを流用すると、MCPの認証情報で同期データにまでアクセスできる可能性があります。

1. `remote` へ移動し、`wrangler.jsonc` を `wrangler.local.jsonc` にコピーします。配布用のひな形には無効なホスト名と仮のIDを入れています。運用設定や秘密情報はコミットしません。
2. CloudflareでWorkers用のホスト名を決めてください。テストには利用可能な `workers.dev` サブドメインを使えます。Wranglerでログインし、認可情報のKVと接続情報のD1を作ります。

```sh
npx wrangler login
npx wrangler kv namespace create OAUTH_KV --config wrangler.local.jsonc
npx wrangler d1 create truefav-mcp --config wrangler.local.jsonc
```

3. 設定コピーのKVとD1に発行されたIDを入れます。`ORIGIN` は末尾にスラッシュを付けないサーバー自身のHTTPSオリジンです。`PUBLISHER_ORIGINS` は利用を許可するTrueFavのオリジン、`CLIENT_REDIRECTS` は対応AIアプリの正確なOAuthリダイレクトURIをそれぞれ空白で区切ります。ワイルドカードは使えません。公式Web版以外を使う場合は、そのWeb版や拡張のオリジンを明示してください。AIの認証の戻り先はHTTPS、またはPC内で待ち受けるlocalhost・127.0.0.1のHTTPに限ります。
4. 接続したいサービスだけ、以下の専用アプリを用意します。コールバックには `ORIGIN` に下表のパスを付けたURLを登録します。

| サービス | 設定 | パス | Workerのシークレット |
| --- | --- | --- | --- |
| Google Drive | MCP専用のGoogle CloudプロジェクトでDrive APIを有効化。ウェブアプリケーションのOAuthクライアント。[drive.file](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) のみ | `/callback/google` | `GOOGLE_ID`, `GOOGLE_SECRET` |
| Dropbox | 専用の[App Folder](https://docs.dropboxapi.com/dropbox-api/docs/oauth)とPKCE。files.content.read、files.content.write、files.metadata.readを許可 | `/callback/dropbox` | `DROPBOX_ID`（アプリキー） |

5. `WRAPPING_KEY` には暗号学的乱数32バイトを16進64文字にした値を用意し、安全に管理します。接続記録を復号する鍵です。紛失・変更すると再接続が必要です。D1の初期化後、Workerにこの鍵と上表の必要な値を[シークレット](https://developers.cloudflare.com/workers/configuration/secrets/)として設定します。値をソース、コマンド引数、チャットに書かないでください。下記はGoogle Driveを有効にする例です。リモートのデータベース作成、シークレット登録やデプロイはCloudflare環境を変更します。

```sh
npx wrangler d1 migrations apply truefav-mcp --remote --config wrangler.local.jsonc
npx wrangler secret put WRAPPING_KEY --config wrangler.local.jsonc
npx wrangler secret put GOOGLE_ID --config wrangler.local.jsonc
npx wrangler secret put GOOGLE_SECRET --config wrangler.local.jsonc
npx wrangler deploy --config wrangler.local.jsonc
```

6. AIの接続先は `ORIGIN/mcp` です。未認証で401、`/.well-known/oauth-protected-resource/mcp` と `/.well-known/oauth-authorization-server` で正しいHTTPSホストが返ることを確認します。実際のAIクライアントで同意と拒否、検索、承認前後の更新、接続解除後の拒否を確認してください。

### 0.19.0向けに更新するとき

Workerの切り替え前に、上記のD1マイグレーションで `0002_share_days.sql` を適用します。旧版で作った接続には7日を設定し、最後の送信日時や接続期限は変えません。旧版の `/publisher/pair` も引き続き7日間です。許可された接続元から `POST /publisher/capabilities` にJSONの `{}` を送ると、対応版は `{"shareDays":[7,30,90]}` を返します。30日・90日は、接続時に `/publisher/pair-extended` でのみ指定できます。対応を確認できなければ、延長を希望したまま接続は始めません。

### 容量と接続手順を見直すとき

- **4 MiB付近での試算**　架空のURL、短いタイトル、マイタグ1個、日本語の概要120文字なら約6,300件、概要とメモが各2,000文字なら約340件でした。前者の検査は約44 ms、該当なしの1語検索は約17 msでした（WindowsのNode.js 24で各5回の中央値、認証・通信・ダイジェスト照合を除く）。運用環境のCPU時間は別途測定が必要です。
- ファイルを分割すると検索時に複数の読み出しが必要になり、更新中に古い共有範囲が混ざらない仕組みも必要です。現状は1ファイルで上限を維持します。拡張前に実環境の処理時間・読み出し回数・失敗時の停止を確認します。
- クラウド接続コードは共有端末と保存先を結び、AI接続コードは特定のAIアプリへの許可に使います。両方を兼用すると、意図しない相手へ権限を渡すおそれがあります。自動入力を検討する際は、認証を始めたタブと許可済みの接続元だけにコードを返し、別の端末や第三者が用意したリンクから接続できないことを検証します。

### 情報の取り扱いと運用

- OAuthにはCloudflareの[Workers OAuth Provider](https://github.com/cloudflare/workers-oauth-provider)を使い、クライアント登録、同意、アクセストークンと更新トークンを扱います。AIアプリからストレージのトークンを直接受け取る仕組みはありません。接続元とAIアプリを別の資格情報で識別します。
- お気に入りと依頼は接続ごとの `truefav-mcp-<UUID>` フォルダーに、`snapshot.json` と `request-<UUID>.json` として置きます。Driveではマイドライブの直下、Dropboxでは専用アプリフォルダーの中です。ほかの人と共有しないでください。保存データは平文です。Workerは共有内容や依頼を処理できるため、信頼する運営者を選んでください。
- D1にはAES-GCMで暗号化したクラウド更新用トークン、識別子、認証用の照合値、期限、検索ファイルのSHA-256などを保存します。利用者のカード本文、検索語、結果、書き込み依頼をD1やKVに保存しません。ペアリングされない接続は10分後、連携済みの接続は最後の送信から90日後に失効し、毎時の処理で破棄します。KVで管理するAIクライアントの認可は別に期限があり、接続情報を削除すると以前の認可では検索できません。
- 本文、認証ヘッダー、Cookie、コールバックURLをログに残さないでください。運用環境の通信ログや監視設定も確認してください。共有の取り扱いは[プライバシーポリシー](../docs/privacy.md)に記載しています。
- 初期設定では、送信元IPごとに認証・ペアリングは1分20回、共有の更新や受信箱の管理は1分60回までです。管理操作が上限に達しても停止できるよう、休止と接続解除にはそれぞれ別に1分20回の枠を設けています。MCPの呼び出しは接続ごとに1分60回までです。これは[拠点単位の制限](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)です。利用料金の上限にはなりません。
- 無料枠は[Workers](https://developers.cloudflare.com/workers/platform/pricing/)のリクエストとCPU時間、[KV](https://developers.cloudflare.com/kv/platform/pricing/)の読み書き、[D1](https://developers.cloudflare.com/d1/platform/pricing/)の行数を別々に確認します。ツール一覧とツール実行ではその都度クラウドの共有ファイルを読みます。実運用では少数のタグ付きカードから始め、認証集中時のKV書き込みと大きな検索ファイルのCPU使用量を測定してください。
