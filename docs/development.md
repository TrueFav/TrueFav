# TrueFav のソースコードの読み方

Git から取得したときは、プロジェクト直下で最初に `npm run setup:config` を実行します。空の設定を作成し、既存の `truefav.config.json` は上書きしません。クラウドを使わなければ空欄のまま動作します。

ソースZIPを展開したフォルダーが起点です。画面を確かめながら読むには、Node.js 22.18以降で `npm ci`、続いて `npm run dev` を実行し、表示されたローカルURLの末尾に `?demo=1` を付けます。デモでは架空のカードを使います。変更は再読み込みで消えます。

## 共通基盤と端末別の実装

共通の状態や設定を表す型は `src/lib/` に置き、使う画面から参照します。共通処理が特定の画面や端末の実装に依存していないかを、型だけの読み込みも含めて `tests/module-boundaries.test.ts` で確認します。連携を外した構成では `npm run build:example` でもビルドを試せます。

機能を追加するときは、まず「同じカードを操作した結果は、端末が変わっても同じか」を決めます。たとえば表紙を外す操作は、どの版でも添付画像を残して表紙の指定だけを消します。ボタンの置き場所や画像を選ぶ方法は端末に合わせます。

| 変更する内容 | 実装する場所 |
| --- | --- |
| カードの読み方、編集時の検査、競合判定、保存、検索、同期 | `src/lib/`。画面やOS固有のAPIへの依存を避けます |
| Markdown編集、画像編集、表示名、絞り込み、設定項目 | `src/ui/` などの共通部品。表示先と保存時の処理は必要に応じて引数で渡します |
| 差し替え可能な機能 | `src/integrations/`。共通の一覧機能は [shared.ts](../src/integrations/features/shared.ts)、ブラウザ専用の機能は [index.ts](../src/integrations/features/index.ts) に登録します |
| PCのサイドバーやスマホの下部メニュー、OSの認証・共有・ウィジェット | 各版の起動処理や画面、モバイルのネイティブプラグイン |

[実行環境の定義](../src/lib/app-platform.ts) は画面から利用できる機能を示します。設定画面を開いただけで権限を要求しないようにします。例えば、ウィジェットに対応した端末でも、メモを渡すにはこの端末での表示許可が必要です。プラグインの初期化より前に条件を確認し、読み込み時に外部通信を始めないようにします。

変更時は、共通処理の単体テストに加え、影響する各版で同じ架空カードを使って保存・再表示を確認します。設定をオフにした場合やプラグインを外した場合も、既存のカードが読めることを確かめます。モバイルのビルドと模擬試験は モバイル開発環境の `mobile/README.md` を参照してください。ネイティブアプリには共通コードが同梱されるため、配布済みのアプリへの反映にはアプリの更新が必要です。

### SNSの埋め込みを追加するとき

1. サービスのフォルダーにURLの判定を置き、[登録表](../src/integrations/embeds/registry.ts)に追加します。短縮URLの判定と代替表示も同じ項目で指定します。ここでは通信しません。
2. [planEmbed](../src/integrations/embeds/index.ts) が、保存済みの本文や画像、手動編集の有無と実行環境から表示方法を選びます。見出しや添付の有無、本文と元URLの重複は [cardDisplay](../src/lib/card-display.ts) で判定します。カード内の別のリンクやメモは残します。
3. 画面側で利用者の許可と表示範囲を確かめてから取得します。短縮URLの展開と自動表示は別の許可です。外部サイトの追加時は通信先の制限、表示枠の隔離、拡張の権限とポリシーも確認します。
4. [表示方法の試験](../tests/embed-plan.test.ts)でプラグインなし、通常URL、短縮URL、保存済みの内容がある場合を確認します。画面試験は `scripts/browser-embeds-check.mjs` と `mobile/check-embeds.mjs` です。

### SNSの取り込みを追加するとき

- 投稿をその場で保存するブラウザ拡張の操作検出と、許可を受けて過去の一覧を読む処理は別々に有効にできます。後者は [SNSの取り込み](social-feed-api.md) と [登録先](../src/integrations/social-feed.ts) を参照してください。
- サービスごとの `feed.ts` は、渡された読み取り関数で1ページ分の公開投稿と次の位置を返します。本文やURLの読み取り、非公開・制限付き投稿の除外はこの境界で行います。投稿本文をHTMLとして描画しません。サーバーから指定された次ページのURLにそのまま認証情報を送りません。
- [接続と認証情報](../src/lib/feed-session.ts)、[新着の判定](../src/lib/feed-changes.ts)、[自動保存の開始と解除](../src/lib/feed-watch.ts)、[カードへの変換](../src/lib/feed-cards.ts) は共通です。Androidでは端末の保管・通信・認可・定期実行を橋渡しし、接続先や操作もネイティブ側で制限します。プラグインを外しても既存カードを開けるよう、カードの読み込みは認証や取得処理に依存させません。
- 過去分の一部だけを選択、解除直後に古い応答が到着、同一URLの再取得、同期先での削除、前回の位置が見つからない場合を試します。単体試験は `tests/social-feed.test.ts` と `tests/feed-watch.test.ts`、画面試験は `scripts/browser-social-feeds-check.mjs` と `mobile/check-social-feeds.mjs` にあります。

### 保存済みページを更新するとき

- 確認と選択は `src/ui/page-details.ts` を使います。モバイルの詳細と本体のカードは、表示する場所と保存後の再描画だけを決めます。取得を自動化せず、利用者が接続先と変更内容を確認できるようにします。
- 公開HTTPSの判定は `pageImageTarget`、読み取り上限とメタデータの解析は `src/lib/page-details.ts`、本文は `extractArticle` で共用します。DOMに移したりスクリプトを実行したりせず、文字列を取り出します。
- `updatePageDetails` はカードと本文の版を一緒に検査してから書き込みます。版の競合は `tests/page-details.test.ts`、画面からの更新はWeb版ビルド後に `node scripts/browser-page-details-check.mjs` で確認できます。

## ビルドと動作確認

Node.js の版を nvm で管理している場合は、最初に `nvm use` を実行します。Windows と WSL では `node_modules` を使い回さず、ビルドする環境で `npm ci` を実行してください。

- 拡張版だけを作るには `npm run build` を実行し、Chrome に [dist フォルダーを読み込みます](guide.md#chromeに読み込む)。SNS との連携は拡張版で確認します。
- Web 版も作るには `npm run build:web`、続いて `npm run preview:web` を実行します。詳しくは [Web 版の配信](phase-2.md) を参照してください。
- スマホで試す [カード受信デモ](pages.md) は `npm run build:pages` で作れます。Google への接続は不要です。
- テスト用の Chromium が必要な場合は `npx playwright install chromium` で用意します。[変更を確かめる](#変更を確かめる)に検査コマンドをまとめています。

[配布前の確認と復元試験](release.md) · [検索速度の計測](performance.md) · [初期版の保存形式の仕様](phase-1.md) · [名称・競合の一次調査](name-review.md)

## 機能を修正・追加する

SNSの保存操作を直すときは [SNS連携の登録表](../src/integrations/capture.ts) から対象サイトの `capture.ts` をたどります。部品の交換、追加用のひな形、機能を外した版での復元試験については [開発の引き継ぎと機能の組み替え](integrations.md) を参照してください。

設計で迷ったら、そのプラグインを外したビルドで以前のカードを開く場面を考えます。カードの読み方、手動編集した内容の保持、削除記録や同期の扱いは本体に残します。サイトごとの操作判定、再訪時に補う項目、移行ファイルの読み方はプラグインで決めます。権限や入力の検査は本体を通します。

自動処理、記事、表示形式、入出力の変更は[内部機能の組み替え](internal-modules.md)を参照してください。標準版の画面では `node scripts/browser-layouts-check.mjs` で表示形式とメモの下書きを検査できます。

## 「URLを追加」から一覧に出るまで

1. **画面を開く**　`index.html` が `src/ui/main.ts` を読み込みます。末尾の `init()` から始めると、画面の組み立て、初回読み込み、変更通知の受け取りを順に追えます。
2. **入力する**　`main.ts` の `buildHeading()` が「URLを追加」ボタンを作ります。クリックすると `src/ui/bookmark-editor.ts` の `editBookmark()` が入力欄を開きます。新しいURLと、既存のカードの編集でこの画面を共用します。
3. **保存する**　フォームの `submit` を探してください。通常のブックマーク保存では `src/lib/client.ts` を通して [saveBookmark()](../src/lib/repository.ts) を呼びます。既存の内容と今回の入力をどう組み合わせるかは [mergeBookmark()](../src/lib/bookmark-merge.ts) で確認できます。端末内のデータベースには IndexedDB を使います。
4. **一覧に戻る**　[refresh()](../src/ui/library-refresh.ts) がデータを読み、[main.ts](../src/ui/main.ts) の `render()` がサイドバーや一覧を更新します。絞り込みや選択だけが変わったときは `renderGrid()` で表示を更新します。カード1件の描画は [cards.ts](../src/ui/cards.ts) の `postCard()` です。

画面が手元に持つ現在値は `src/ui/library-state.ts` の `library`、検索条件は `query`、選択中のIDは `selected` です。デモでは画面上のデータだけを書き換えます。保存不具合の再現には、別のテスト用プロファイルでデモを外してください。

## 一覧の変更を追う

[main.ts](../src/ui/main.ts) の冒頭で、一覧に使う機能を組み合わせます。カードに印や操作を加えるときは[一覧のプラグイン](features.md)、表示形式を増やすときは[レイアウトの登録表](layouts.md)から確認します。

- **検索語を入力したとき**　[絞り込み](../src/ui/library-filters.ts)が検索条件を更新し、[検索](../src/ui/library-search.ts)が結果を返します。記事やファイルの検索中は[一覧の描画](../src/ui/library-grid.ts)が結果を待ちます。ページの追加や、編集中のカードを再利用する処理もここにあります。
- **カードを保存したとき**　[読み込み](../src/ui/library-refresh.ts)が保存前の版を照合します。単独の編集は差分を反映し、複数の通知が重なると端末から読み直します。[試験](../tests/library-refresh.test.ts)では、古い読み込みが後から終わっても新しい表示を上書きしないことを確認します。
- **タグや同期状態を表示するとき**　[サイドバー](../src/ui/library-sidebar.ts)がタグや保存した検索条件を表示します。上部とサイドバーの同期表示は[一覧の同期表示](../src/ui/library-sync.ts)で一緒に更新します。設定画面の詳細は[同期の進捗](../src/ui/storage-status.ts)と[メモの競合](../src/ui/storage-conflicts.ts)に分かれています。
- **一覧を外から開くとき**　[共有や拡張からの移動](../src/ui/library-visits.ts)が編集中の画面を確認します。[一括選択](../src/ui/library-selection.ts)と[更新案内](../src/ui/release-notice.ts)はそれぞれ独立しています。新しい更新内容は[版別の説明](../src/ui/release-entries.ts)に加え、端末の機能に応じたボタンは[履歴画面](../src/ui/release-history.ts)から追加します。
- **設定を探すとき**　[設定とガイドの移動先](../src/ui/settings-sections.ts)と[検索語](../src/lib/settings-terms.ts)を共有します。端末で利用できる設定かどうかは画面側でも照合します。

## 保存と同期の境界

メモを開くときは[下書き](../src/lib/memo-drafts.ts)が対象と世代を照合します。画面は復元するかを決め、[入力欄](../src/ui/memo-input.ts)で編集を受け取り、[保存](../src/lib/memo-edit.ts)で新規メモ、独立メモの更新、既存カードへの書き込みを振り分けます。テストでは改行形式、添付だけの変更、別画面からの同時編集も確認します。

画面や連携機能が使う端末保存の入口は [repository.ts](../src/lib/repository.ts) です。データを更新するときは、カードと同期待ちの記録を同じトランザクションで確定します。データベースの選択、設定値と変更通知は[共通処理](../src/lib/repository-state.ts)と[プロファイル](../src/lib/profile-context.ts)を参照してください。

| 調べたいこと | 担当するファイル |
| --- | --- |
| 端末に保存する内容 | [ファイル](../src/lib/repository-files.ts)、[インポート](../src/lib/repository-import.ts)、[設定](../src/lib/repository-settings.ts)、[同期受信](../src/lib/repository-merge.ts)が、それぞれ一度に確定する操作をまとめます |
| 競合を確認中に内容が変わった場合 | [比較画面](../src/ui/memo-comparison.ts)が両方の本文と日時を表示します。適用前に [sameMemoConflict](../src/lib/sync-merge.ts) で日付やリンク先も照合し、古い比較結果で上書きしません |
| 同期が止まった場所 | [sync.ts](../src/lib/sync.ts) から、[接続と認証](../src/lib/sync-account.ts)、[通信](../src/lib/sync-transport.ts)、[カード照合](../src/lib/sync-cards.ts)、[進捗通知](../src/lib/sync-progress.ts) の順に調べます。再認証の条件は[接続先ごとの処理](cloud-adapters.md)で決めます |
| 削除や取り消しの後に残す情報 | [trash-store.ts](../src/lib/trash-store.ts) が端末操作と同期受信の後始末を共用します。ゴミ箱への移動で検索候補の利用記録を外し、完全削除で[下書きとピン](../src/lib/card-local.ts)、添付ファイルや記事の索引、[AIの変更履歴](../src/lib/mcp-changes.ts)を片付けます。[復元の試験](../tests/removal-cleanup.test.ts)を参照してください |
| 保存後に同期待ちが増えた理由 | [sync-queue.ts](../src/lib/sync-queue.ts) が端末での編集と起動時の全件照合を区別します。送信中に編集されたカードは次の同期に残します |
| 同じメモを別端末でも編集した場合 | [sync-merge.ts](../src/lib/sync-merge.ts) が編集前・端末・クラウドの3つの版を比較します。更新日時と削除の優先関係は [library-record.ts](../src/lib/library-record.ts) で確認できます |
| 保存した記事の本文が残る条件 | [article-store.ts](../src/lib/article-store.ts) が本文、検索索引、削除記録を管理します。記事の自動取得を外した版でも必要です |
| バックアップからの復元 | [backup-store.ts](../src/lib/backup-store.ts) が既存のカードや削除記録を照合します。自動実行は [auto-backup.ts](../src/lib/auto-backup.ts)、端末の復元履歴は [recovery-store.ts](../src/lib/recovery-store.ts) が扱います |

## AI連携の設定を変更する

[設定画面の入口](../src/ui/mcp-remote-panel.ts) が表示の更新と非同期処理の順序を管理します。[初回設定](../src/ui/mcp-remote/setup.ts)から、[対象と期間](../src/ui/mcp-remote/scope.ts)、[容量](../src/ui/mcp-remote/capacity.ts)、[クラウドへの接続](../src/ui/mcp-remote/connection.ts)、[AI接続コード](../src/ui/mcp-remote/invite.ts)、[依頼の承認](../src/ui/mcp-remote/approvals.ts)をたどれます。

クラウド版の入口は [mcp-remote.ts](../src/lib/mcp-remote.ts) です。[接続](../src/lib/mcp-remote-connection.ts)は認証と操作の直列化、[送信](../src/lib/mcp-remote-publish.ts)は共有範囲と索引、[受信](../src/lib/mcp-remote-changes.ts)と[自動反映の判定](../src/lib/mcp-auto.ts)では、書き込み権限と操作ごとの開始時刻、変更の発行元・内容を照合します。チェック以外の本文置換には、[MCPサーバー](../remote/protocol.ts)での取得時の版の照合と、[端末での反映時](../src/lib/mcp-changes.ts)の再照合が必要です。通知の許可だけでは変更を反映できません。端末への保存と処理済みの記録が確定した後で、クラウドの処理済み項目を削除します。

AIごとの初回接続・再接続の案内は[手順の登録表](../src/integrations/mcp-clients.ts)にあります。ここで変わるのは案内文とリンクだけです。サーバーの認証許可や、カードの共有範囲は変わりません。カードごとの共有内容は[プレビュー](../src/ui/mcp-card-preview.ts)、承認時の保存と取り消しは[変更履歴](../src/lib/mcp-changes.ts)を確認します。

## 直したい場所から探す

| 目的 | 最初に開くファイル | 確認すること |
| --- | --- | --- |
| カードの項目を知る | `src/lib/types.ts` | 投稿は `Post`、ページは `Bookmark`。両方を扱う型が `Favorite` |
| 一覧・画像・メモ | `src/ui/cards.ts`、`card-media.ts`、`memo-editor.ts` | 文字の折りたたみは `card-text.ts`、画像の編集は `attachments.ts` |
| サイト別の表示と編集 | [表示の登録表](../src/integrations/presentation/index.ts)、[保存処理](../src/ui/bookmark-editor.ts) | [項目の判定](../src/ui/bookmark-options.ts)、[入力欄](../src/ui/bookmark-fields.ts)、[記事本文の設定](../src/ui/bookmark-article.ts)を分ける。専用表示を外しても元の保存形式を維持する |
| 投稿者履歴・アイコン | `src/ui/author-editor.ts`、`src/lib/author-history.ts` | 管理画面と保存確認で入力欄を共用。履歴は保存済みカードから必要なときに作る。手動の画像と取得時のURLは別に保存する |
| タグ・ゴミ箱 | `src/ui/tag-editor.ts`、`trash.ts` | 保存元のドメインとマイタグの区別は `src/lib/domain-tags.ts` |
| 大きな一覧の読み込み | `src/lib/record-scan.ts`、`src/lib/indexed-db.ts` | 初めの64件で画像量を調べる。先読みは読み取り専用。書き込み全体の確定は `commitWrites()` で待つ |
| 検索・並び順 | `src/lib/query.ts`、`src/integrations/articles/search.ts` | 一覧の条件と、後から読み込む記事本文の照合は別。タグやメモを編集したときは `src/lib/library-edits.ts` で保存前の版を照合してから一覧を更新 |
| ファイルの保存 | `src/lib/file-cache.ts`、`local-file-index.ts`、`local-file-formats.ts` | 新規カードはクラウドのURLを使う。表紙や検索情報は端末の `meta` だけに保存し、リンク変更・完全削除で索引と一緒に消す。旧版のコピーや参照の読み出しは `local-files.ts` に残す |
| Google Drive・Dropboxへの原本保存 | `src/lib/cloud-original-upload.ts`、`dropbox-original.ts`、`cloud-original.ts` | 利用者が指定した転送に限る。非共有の原本フォルダーを同期先と分ける。[保守手順](cloud-adapters.md#google-driveの原本を扱うとき)を参照 |
| ファイルの表示と検索 | `src/lib/file-derivatives.ts`、`file-terms.ts`、`file-search.ts`、`pdf-preview.ts` | 本文を残さず、縮小した表紙と検索用のビット列を作る。検索結果に誤検出があり得ることを示す。PDF.js更新時は同じ版の本体とワーカーが配布ZIPに入ることを確認 |
| 設定画面 | `src/ui/settings.ts` | スマホからの保存は [web-sharing.ts](../src/ui/web-sharing.ts)。SNSの連携は [social-panel.ts](../src/ui/social-panel.ts) と [サイトごとの操作・診断](../src/ui/social-site-row.ts)。保存先・バックアップ・移行・AIは `storage-panel.ts`、`backup-panel.ts`、`transfer-panel.ts`、`mcp-panel.ts` をたどる |
| 画面の色や余白 | `src/ui/style.css` | 読み込み順はここで確認。各ルールは `styles/`、共通の値は `tokens.css` |
| 画面の言葉 | [翻訳表](../src/lib/translations.ts)、[プラグイン用の辞書](../src/integrations/translations.ts) | `uiText()` に日本語と英語を書き、英語をキーに韓国語・簡体字・繁体字を機能別の辞書へ登録する。[追加手順](internal-modules.md#プラグインに訳文を加える)を参照。拡張自体の名前などは `public/_locales/` |
| 拡張でページを保存 | `src/content/index.ts`、`src/background.ts` | ページ上の操作を受け取る側と、保存する側を区別。保存前の確認画面は `src/content/popover.ts` |
| SNSのボタンから保存 | [初回の取得項目](../src/integrations/capture-details.ts) | [サイトと操作の照合・保存前の確認](../src/lib/social-capture.ts)と[テスト](../tests/social-capture.test.ts) |
| SNSの投稿を開き直したときの情報補完 | [再訪時の登録表](../src/integrations/revisit/index.ts) | [連携の確認と中止](../src/lib/social-revisit.ts)、[タブの読み取り](../src/lib/tab-metadata.ts)、[補完できる項目](../src/lib/revisit-card.ts) |
| 他サービスからの移行 | [移行元の登録表](../src/integrations/migrations/index.ts) | ファイルを読む処理は[移行元ごとのプラグイン](migrations.md)。重複の判定と保存は [migration.ts](../src/lib/migration.ts) |
| クラウド同期 | `src/lib/sync.ts`、`article-sync.ts` | 同期を担当するタブ、カードの競合、記事本文の送受信。端末に反映するときの判定は [preferRemote()](../src/lib/library-record.ts) |
| 手動の書き出し・取り込み | [transfer-panel.ts](../src/ui/transfer-panel.ts) | [書き出し](../src/ui/transfer-export.ts)と[取り込み](../src/ui/transfer-import.ts)で進捗表示と二重実行の防止を共用。ファイル形式を増やすときは[入出力の登録表](formats.md)を確認 |
| データの移行 | `src/lib/backup.ts`、`auto-backup.ts`、`transfer.ts` | 本文を含むJSONL、定期バックアップ、通常のJSON・CSVの順。復元手順は[保守方針](continuity.md) |
| AIに渡す範囲 | `src/lib/mcp-scope.ts`、`mcp-export.ts` | タグやメモなどの選別と、利用者が指定したファイルの更新。復元用JSONLと共有用JSONLを混同しない |
| AIからの検索 | `mcp/server.mjs`、`mcp/library.ts` | 通信の受け付けと検索処理。開発時の `mcp/library.js` はTypeScriptを読むための入口。配布時は `scripts/build-mcp.mjs` が変換済みコードを同じ場所に置く |

## デモ動画と表紙を作り直す

通常のビルドには、同梱のMP4と表紙をそのまま使えます。映像の内容を変える場合だけ、Python 3.10以上、WebP対応のPillow、libx264対応のFFmpegを用意してください。外部の画像や動画は読み込みません。

```sh
python3 scripts/make-demo-video.py --preview
python3 scripts/make-demo-video.py
```

1行目は `test-results/truefav-sunset-preview.png` を作るだけです。仕上がりを見てから2行目を実行すると、`public/instagram-demo.mp4` と、その2秒地点から作った `src/ui/demo-cover.ts` を更新します。表紙のコメントに記録した動画のSHA-256を自動テストで照合します。

動画は本体と単体デモで再生します。表紙はMCPにも入るため、変更したら両方を作り直します。使用する素材を変えた場合は `ASSETS.md` の説明も更新してください。

## 変更を確かめる

`dist`、`dist-*`、`web-dist` と `release` は生成先です。修正は元ファイルに加えます。WindowsとWSLで同じソースを開く場合、依存関係のインストールとビルドは同じOS側で行ってください。

| コマンド | 内容 |
| --- | --- |
| `npm run format:check` | 書式を検査。自動でそろえるには `npm run format`。埋め込み画像の `demo-cover.ts` は除外 |
| `npm run check`、`npm test` | 型検査と自動テスト。検索なら `tests/bookmark.test.ts`、翻訳なら `tests/i18n.test.ts` から確認 |
| `npm run build:web` | 各ブラウザ向け拡張とWeb版を生成 |
| `npm run check:web`、`npm run check:browsers` | Webの処理と拡張の設定・ファイルを検査。下の実ブラウザ試験も別に行う |
| `npm run check:page-image` | Web版のPC幅とスマホ幅で、貼り付け時の画像取得、取得拒否時のURL保存、候補の選択・解除、手動添付の優先と自動取得オフを模擬サイトで確認 |
| `npm run check:page-image-review` | 拡張のテスト用コピーで右クリック操作を模擬し、確認画面でのキャンセル・採用・棄却と再読み込み後の表示を確認 |
| `npm run prepare:media`、`npm run check:backup` | [大きなJSONLの復元試験](release.md)で破損時の拒否、中断、再試行、再出力の一致を確認 |
| `npm run check:offline-viewer` | Web版と拡張版の閲覧用HTMLを別のオフライン環境で開き、検索、絞り込み、添付画像、外部通信の有無、JSONLの取り出しと復元を確認 |
| `npm run check:batch-tags` | 複数カードへのタグ追加・解除・入れ替え、件数の確認、上限と狭い画面での表示を5言語と拡張版で検査 |
| `node scripts/browser-handoff-check.mjs shortcuts` | ストアと同じ公開鍵の検査用ビルドで検索条件とピン留めの選択、取り込み前の確認、キャンセルとコピーを検査 |
| `npm run prepare:media`、`npm run check:media` | 記事の試験データを用意し、ビルド済みWeb版の画像表示と本文検索を確認 |
| `npm run check:cloud-files` | ビルド済みWeb版を空のChromeで開き、架空のDrive応答でアップロードと検索情報の再作成を検査する。実アカウントは使わない |
| `node scripts/browser-drive-reconnect-check.mjs` | ビルド済みWeb版でGoogleの認証画面とDriveの応答を模擬する。ブラウザの時刻を進め、一覧からの再接続、別アカウントの拒否、他タブへの引き継ぎと接続解除、下書きの保持を検査する |
| `node scripts/browser-web-upgrade-check.mjs 旧版のフォルダー` | 旧版から `web-dist` または `TRUEFAV_WEB_BUILD` で指定した更新候補に切り替え、オフラインでも未送信のメモと接続設定が残ること、回線が戻っても認証が勝手に始まらないことを確認する |
| `node scripts/browser-extension-upgrade-check.mjs 旧版のフォルダー 新版のフォルダー 公開鍵入りmanifest.json` | ストアと同じIDの検証用コピーを一時プロファイル内で更新する。カード・検索・未送信の変更、期限切れの模擬接続、SNS設定と権限の維持、更新案内を検査する。公開鍵はテスト用コピーだけに加える |
| `node scripts/browser-release-notice-check.mjs` | 5言語の更新案内、初回の非表示、320pxと1280px幅、別タブとの既読状態の共有、設定への移動を検査する |
| `node scripts/browser-social-diagnostics-check.mjs` | 設定と連携中のタブの応答を確認する。実サイトには接続せず、架空のXタブを使う |
| `npm run check:capture-warning` | 架空のXで投稿のリンクが欠けたときの警告と設定への反映を確認する。解除・キャンセルでの誤警告と、通常の保存確認に戻った後も調べる |
| `node scripts/browser-immediate-save-check.mjs` | 即時保存の通知の自動終了、マウス操作中の一時停止、編集欄の選択と再起動後の動作を検査する |
| `node scripts/browser-drive-pair-check.mjs` | `npm run build:web` の後、PC幅とスマホ幅の独立したブラウザ環境で、同じ模擬Driveを使ってカードが自動表示されるか確認する。手動同期や再読み込みをせずに待つ |
| `node scripts/browser-drive-pair-check.mjs --concurrent` | 同じリンクの同時初回登録を再現する。画面上は1件でも模擬Drive上のカードJSONが重複すれば終了コード1を返す |
| `node scripts/browser-drive-pair-check.mjs --recovery` | 通常版を独立した2画面で開く。模擬Driveの保存後に応答が届かなくても自動同期が再開し、同じメモを二度送らず両端末に反映されるか確認する |
| `node scripts/browser-drive-pair-check.mjs --restart` | 通信断の後で送信側のブラウザを終了し、同じ試験用プロファイルで再起動する。同期再開前のカードと同期待ちの版、再開後の転送回数と両端末の内容を確認する |
| `npm run check:pages` | スマホの試験ページを模擬Driveにつなぎ、送信前後の切断、再取得、タイムアウト、メモの復元、2台からの同時保存を検査する |
| `node scripts/check-concurrent-originals.mjs` | 2つの独立した保存処理で模擬Driveへの原本の同時保存を調べる。重複や再試行の失敗を検出すると終了コード1を返す。[端末間の予約と検査条件](cloud-adapters.md#複数の端末で初めて保存するとき)を参照 |
| `npm run check:files` | ビルド済みChrome拡張を一時プロファイルに読み込み、通信を遮断してファイルカードを検査する。実サービスを使う試験は[配布前の確認手順](release.md#ファイルカードと原本の確認)で分けて扱う |
| `node scripts/browser-media-export-check.mjs` | 添付2枚、表紙、画像ごとの共有許可を編集して再読み込みし、JSONとCSVで照合 |
| `npm run check:welcome`、`npm run check:performance` | ビルド後の初回画面と[大きな一覧の動作](performance.md)を別々に確認 |
| `npm run check:dialogs` | Web版と拡張の「URLを追加」で、枠をまたぐドラッグ後も入力が残り、背景クリック・Esc・閉じるボタンで閉じることを確認。スマホ幅では背景タップも試す |
| `npm run check:codex` | MCPのZIPをインストール済みのCodexで検索。準備と[共有範囲の確認](data-review.md)は[配布手順](release.md)を参照 |
| `npm run build:mcp`、`npm run check:mcp` | MCPのZIPとnpmパッケージの中身、起動と通信を検査 |
| `npm run check:phixiv-plugin` | 通常版のWebビルド後、プラグインを含めずにWeb・拡張・PC版MCPを再構築し、旧設定の扱いと通常のpixiv表示を確認する |
| `npm run check:phixiv` | AI連携でのpixiv閲覧用リンクの設定と共有プレビューを確認。外部サービスでの画像表示は別に確認する |
| `npm run check:pixiv-cover` | Web版と拡張で架空のpixiv作品を表示し、phixivを使うかの選択、一覧の表示、旧カードの補完、読み込みに失敗した場合の動作を確認する |
| `npm run check:notes` | URLなしメモの追加、編集、検索、タグ、ゴミ箱からの復元をWeb版と拡張で確認 |
| `npm run check:mcp-write` | 共有用と書き込み用のファイルを隔離し、MCPサーバーへの依頼から確認、反映、一括取消までを検査。`npm run check:mcp-write -- --auto` は自動反映も確認 |
| `npm run verify` | 書式検査、自動テスト、ビルド、Web・拡張・MCPの検査をまとめて実行 |
| `python3 scripts/package.py` | 本体ZIP、ソースZIP、単体デモ、SHA-256一覧を生成。`--check` を付けると再検査のみ |

### phixivプラグインの構成

[表紙とAI用の閲覧リンク](../src/integrations/phixiv/index.ts)はビルド時に組み込む機能です。実行時に外部のコードを読み込みません。通常のpixivの保存・検索・プレビューは本体で動作します。プラグインの両機能は個別に初期オフです。

- [共通の登録表](../src/lib/phixiv.ts)から `artworkLink` の import と登録行を外すと、Web版・拡張・PC版MCP・クラウドMCPの各ビルドで連携が無効になります。
- ファイル自体を同梱しない場合は、さらに[ブラウザ用の登録表](../src/integrations/artwork.ts)から `phixiv` の import と登録行を外します。[検証用スクリプト](../scripts/check-phixiv-plugin.mjs)では両方の登録を外し、プラグインのディレクトリをコピーせずに試します。
- 作品ごとの許可はクラウドとPCの共有ファイルで分けます。以前のリンク設定や表紙の許可から作品の許可を推定しません。アプリの入れ替えだけでは既存の共有データは書き換わりません。共有元で検索データやファイルを更新してください。旧サーバーのまま使う場合は閲覧用リンクをオフにして更新します。
- 表紙の画像はブラウザから直接読み込みます。Web版はカードにある画像のパスを確認し、拡張版ではパスがないときだけ、表示中の作品について本人の許可の範囲でphixivに問い合わせます。TrueFav側に画像や作品IDを中継する機能はありません。

### pixivの閲覧用リンクを確かめる

1. `npm run check:phixiv` は外部通信を遮断し、共有先ごとの許可、設定変更、カード別のプレビューを確認します。MCPの応答は `npm test` と `remote` の `npm test` で検査します。
2. 実際のAIで確認する場合は、AIへの共有が許可された作例を1件だけ試験用の一覧に保存します。普段の共有設定は変更しません。リンク設定だけをオンにした状態では、検索と詳細に元のURLと基本情報だけが返ります。共有先ごとにカードから許可し、閲覧用の `phixivUrl` と、画像URLも有効でパスを確認できた場合の `phixivImageUrl` を確認します。取り消し後に共有データを更新し、両方のリンクとメモ等が除外されることも確認します。
3. AIに画像の確認を依頼します。ページのタイトル、説明文、画像のURLを取得できても、実画像を確認できたとは限りません。転送先や閲覧の制限を尊重し、判定できなければ「未確認」と記録します。見えた場合は上下左右の端の内容を見本と照合し、複数枚の作品では確認したページも記録します。
4. PC版の `get_attachment` は別の機能です。`--demo --images` で「夕暮れの湖」の添付画像が取得できても、外部の閲覧用リンクの動作確認には含めません。

### Windows上で実際のブラウザを使う

以下はPowerShellでの例です。いずれもプロジェクトの起点で実行します。テストは一時プロファイルを使い、SNSやクラウドの応答はテスト用に置き換えます。ブラウザの実行ファイルを指定するときは、普段のプロファイルのパスを渡す必要はありません。

```powershell
$env:TRUEFAV_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:TRUEFAV_BUILD = 'dist'
node scripts/browser-check.mjs
node scripts/browser-bookmark-check.mjs
node scripts/browser-media-export-check.mjs
node scripts/browser-author-check.mjs
node scripts/browser-social-check.mjs
node scripts/browser-youtube-channel-check.mjs
node scripts/browser-public-posts-check.mjs
node scripts/browser-social-reload-check.mjs
node scripts/browser-link-check.mjs
node scripts/browser-sync-check.mjs
node scripts/browser-recovery-check.mjs
node scripts/browser-mcp-check.mjs
```

- `browser-youtube-channel-check.mjs` は拡張の一時コピーで右クリックの通知を模擬します。即時保存の設定でも、投稿者を確認するまでカードを作らないこと、Shortsでキャンセルしてもリンクを保つこと、ライブで候補を変更すると再確認が必要になることを調べます。架空のShortsでは、手動保存したカードに投稿者と高評価がまとまることも確認します。実サイトのメニュー表示は別に確認します。
- `browser-public-posts-check.mjs` は外部通信を止めて、架空のBluesky・Misskey・Mastodon・TikTokの投稿で保存を試します。公開APIに送る情報、本文、投稿者リンク、再読み込み後の枚数を確認します。Blueskyでは投稿者と投稿の表示制限を別々に試します。Mastodonは個別投稿での「いいね」と「投稿を保存」が同じカードに残ること、TikTokは日本語の操作名が切り替わるとセーブされることも確認します。
- `browser-social-reload-check.mjs` は一時コピーを2回読み込み直し、オンにした連携だけが復元されることと、開いているタブで保存確認が重複しないことを調べます。
- 最初の `browser-check.mjs` はChrome用の認証設定も照合します。Edge・Braveでは `TRUEFAV_CHROME` を各実行ファイル、`TRUEFAV_BUILD` を `dist-chromium` に変え、ブックマーク、投稿者、SNS、リンク確認、同期の5本を実行します。
- FirefoxのWeb版と一時読み込み拡張は `node scripts/browser-firefox-check.mjs` で検査します。標準のインストール先と異なる場合は `TRUEFAV_FIREFOX` に実行ファイルを指定します。
- 配布用ZIPの復元試験は `node scripts/browser-continuity-check.mjs "現行版の展開先" "旧版の展開先"` を実行します。旧版は省略できます。[配布前の確認と復元試験](release.md)に手順をまとめています。

## Web版とChrome拡張の間で共有する処理

[Chromeの保存領域](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)はオリジンごとに分かれています。公式Web版と拡張版は、同じプロファイルでも別々のIndexedDBを使います。直接引き継ぎに専用の処理が必要なのは、双方の確認、受け渡しと画面遷移の部分です。

- **一度だけコピーする**場合は、拡張版が開いた公式の専用タブとだけ通信します。タブと送信元を確認してから専用の通信経路を作り、選択されたカードのバックアップをまとめて渡します。書き出しと検査、取り込みはJSONLのファイル復元と共通です。承認前には書き込みません。
- **両方で編集する**場合は、サービス名だけを渡し、それぞれで同じアカウントに接続します。変更や削除の競合は通常の同期で解決します。端末内コピーの繰り返しでは、既存カードの編集や削除は伝わりません。
- **いつも拡張版の一覧を開く**場合は、公式Web版に選択を記憶し、同じプロファイルのストア版で一覧を開きます。既存のタブを再利用するときは再読み込みせず、入力中の編集を保ちます。この操作でカードのコピーや同期は始まりません。

### Chromeのクイック検索を検証する

`npm run build` と `npm run build:new-tab` の後に `npm run check:quick-search` と `npm run check:side-panel` を実行します。キーボードの割り当てとアドレスバーの入力は試験用イベントで再現し、ブラウザの検索先は模擬します。端末内の候補選択とURLの直接表示で検索エンジンが呼ばれないことも確認します。

専用拡張との組み合わせは `npm run build:new-tab` の後に `npm run check:new-tab` で確認します。本体0.20.5は新規導入時だけWeb検索と新しいタブの候補表示をオンにします。更新時は両方とも未設定を含めて従前の動作を維持します。候補を渡すのは、候補表示がオンで正規のNew Tabがアクティブなときだけです。保存済みリンクの候補はタイトルとURLに限ります。開いているタブは別途許可が必要で、切り替え用にタブ番号も渡します。本体の一覧はTrueFav内だけを検索します。

### 他のChrome拡張からサイドバーを開く（0.20.1以降）

利用者が「詳細設定」→「サイドバー」で「ページ内サイドバー」を選択し、「他の拡張から開く」に呼び出し元の拡張機能IDを登録します。初期の許可リストは空です。呼び出し元に [open-truefav-sidebar.mjs](../scripts/open-truefav-sidebar.mjs) をコピーします。利用者がボタンを押したときなどに、拡張のサービスワーカーかポップアップから呼びます。

```js
import { openTrueFavSidebar } from './open-truefav-sidebar.mjs';

chrome.action.onClicked.addListener(async () => {
  const accepted = await openTrueFavSidebar();
  if (!accepted) console.info('TrueFavの設定とサイトへのアクセス許可を確認してください。');
});
```

この例では呼び出し側のサービスワーカーを `"type": "module"` に設定し、ポップアップを持たないボタンを使います。既定の宛先はストア版（`fccbmenenimjnpoimmbdpjmdbelmikeo`）です。ローカルの開発版を試すときは `openTrueFavSidebar('chjbmbmflcfhjdnaanlibjfdmbakmbbj')` とします。両方に送らず、利用者が選んだ版だけに送信してください。

- 送る内容は文字列 `truefav.sidebar.open` だけです。`true` は表示依頼を受け付けたことを示します。選択中の通常ページで開けると、アクセス可能なほかのタブでも表示します。すでに開いている場合は検索中の入力を維持します。個々のタブで描画が完了したかは返しません。
- [Chromeの一時的なタブの権限](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)は他の拡張から引き継げません。TrueFavが選択中のページにアクセスできない、未許可、対象外の版などでは、関数は `false` を返します。権限要求や一覧の起動は行いません。繰り返し送らず、必要なら利用者にTrueFavのアイコンで開くよう案内してください。
- [拡張間メッセージ](https://developer.chrome.com/docs/extensions/develop/concepts/messaging#external)では、利用者が後からIDを選べるように `externally_connectable.ids` を `["*"]` とし、受信時にChromeが付けた送信元と端末内の許可リストを照合します。Webページ・コンテンツスクリプトからの依頼、URLやタブ番号を付けた命令、閉じる操作や読み書きの要求は受け付けません。公式Web版とTrueFav New Tabの専用経路はそれぞれ別に送信元を検査します。

`node scripts/browser-sidebar-access-check.mjs` で、一時プロファイルにテスト用の拡張を追加し、許可・表示・解除を試験できます。

### いつも開く一覧の選択

Chromeの [externally_connectable](https://developer.chrome.com/docs/extensions/reference/manifest/externally-connectable) で公式Web版からのメッセージを受け付けます。ストア版で送信元を照合し、シークレットモードを除く選択中のタブの最上位ページが `https://truefav.github.io/`、`https://truefav.github.io/index.html`、設定変更専用の `https://truefav.github.io/index.html#choose-library` のいずれかと完全一致するときだけ応答します。Chromeが起動時のURLを送信元として扱う場合に備えて、Web版も起動時と操作時の両方でURLを検査します。認証の戻り先、共有リンク、デモ、引き継ぎ用のタブでは自動で切り替えません。

メッセージは利用可否を確認する `truefav.detect.v1` と、拡張版の一覧を開く `truefav.open-library.v1` の2種類だけです。応答にカード、検索語、URL、認証情報は含めません。Web版から開くURLの指定やデータの読み書きはできません。この設定のために拡張の権限を追加する必要はありません。

選択は公式Web版の `localStorage` に `truefav:preferred-library` として保存します。初回の案内のために保存済みのカードや件数を読み出すことはありません。拡張版が開いたら案内用のWebタブでは同期やAI共有を開始しません。Web版を選んだ場合は次回から起動時の問い合わせを省きます。拡張版の設定から開く `/index.html#choose-library` は、フラグメントを外して利用可否を再確認し、自動起動せず選択画面を表示します。

### 引き継ぎの再現試験

`TRUEFAV_BUILD` にストアIDと一致する公開鍵を設定した試験用コピー、`TRUEFAV_WEB_BUILD` にローカルのWeb版を指定します。通常の開発用IDでは本体側が受け渡しを許可しません。試験はネットワークを遮断した一時プロファイルで行います。

`node --import tsx scripts/browser-launcher-check.mjs` で初回選択、次回の自動切り替え、編集中のタブの再利用、拡張を使えない場合のWeb版、想定外の送信元や操作の拒否を確認します。次の試験ではWeb版の一覧を使い、データの引き継ぎを独立して確認します。

1. `node --import tsx scripts/browser-handoff-check.mjs` で空の一覧、キャンセル、再コピー時の編集・ゴミ箱の保持、同期先の選択を確認します。
2. 0.19.1と0.19.2を片側ずつ組み合わせ、同じコマンドの末尾に `legacy` を追加します。タブを手動で閉じる場合も確認します。
3. 両方を0.19.2に戻し、`npm run prepare:media` の後、末尾に `stress` を追加します。画像と記事を含む取り込み途中にタブを閉じ、別タブの表示を確認します。再度の取り込みで容量不足を模擬し、保存済み件数、再承認、再起動後の件数と内容を照合します。
4. Web版とストア用の拡張をともに0.19.4以降にして、`node --import tsx scripts/browser-handoff-check.mjs cleanup` を実行します。未送信データ、別タブ、ゴミ箱、照合後の変更、キャンセルで削除されないこと、成功時も拡張版が変わらず、Web版の模擬接続だけが解除されること、次回起動先を確認します。
5. `npm run prepare:media` の後、`node --import tsx scripts/browser-handoff-check.mjs cleanup-media` で、架空のカード128件に保存した本文と添付画像が、Web版の容量解放後も拡張版で一致することを確認します。使用量はブラウザの概算を記録し、減少量の固定値は合否条件にしません。
6. 同じ準備で `node --import tsx scripts/browser-cleanup-scale-check.mjs` を実行します。2,000件と20,000件を別々の一時プロファイルで引き継ぎます。片方だけを試すには末尾に `2000` または `20000` を付けます。各回でカードの1割を単独メモにし、一部に記事本文と添付画像を含めます。照合と確定後の再照合・削除の所要時間を別々に測り、拡張版と専用タブのJavaScriptヒープ使用量の合計を約100ミリ秒間隔で記録します。標本の最大値はブラウザ全体の使用量を示しません。確定前のWeb版と確定後の拡張版で全件の内容が保たれ、Web版だけからカード・送信待ち・記事データが消えることを確認します。
7. 画像が多い場合は末尾に `--image-heavy` を付けます。例として `node --import tsx scripts/browser-cleanup-scale-check.mjs 20000 --image-heavy` では、1,000本の記事に合計2,000枚を添付します。
8. 片側を0.19.4にする場合は `TRUEFAV_LEGACY_COMPARISON=1` を設定して `cleanup` を実行し、詳細項目を表示しないことを確認します。両方を0.19.5以上にした試験ではこの変数を設定せず、見つからないカードとメモの相違を区別できることを確認します。
