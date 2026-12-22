# 移行元のプラグインを追加する

他のサービスの書き出しファイルは、[登録表](../src/integrations/migrations/index.ts)で読み取り方法を選びます。プラグインをソースに加えて再ビルドすると、Web版と拡張版の「バックアップとデータ管理」→「ほかのサービスから移行」に表示されます。外部サイトから実行コードを読み込む処理はありません。

TrueFav自身のJSONLと閲覧用HTMLは、記事本文や削除記録も扱う[バックアップ復元](../src/lib/backup.ts)を使います。カードを他の形式で書き出すには[入出力形式](formats.md)を参照してください。

## 最小の例

[example.ts](../src/integrations/migrations/example.ts) は標準構成には登録していません。次の内容を UTF-8 で `walk.example` に保存して試せます。

```json
{ "format": "example-note-v1", "title": "散歩", "text": "運河沿いの遊歩道" }
```

1. [index.ts](../src/integrations/migrations/index.ts) で `import { example } from './example'` を追加し、`readers` に `example,` を加えます。
2. [catalog.json](../src/integrations/migrations/catalog.json) に `{ "id": "example", "name": "Example", "format": "EXAMPLE" }` を加えます。順序は画面の選択肢と共通です。ID は英小文字で始め、英小文字・数字・ハイフンのみを使います。登録済みのIDを変更すると、以前のガイドからのリンクや、取り込み済みメモの重複判定に影響します。
3. [アプリの翻訳](../src/lib/migration-translations.ts)と、公式サイトで案内する場合は移行ガイドに、書き出し方・選ぶファイル・引き継げない項目を追加します。日本語・英語・韓国語・簡体字・繁体字で表示を確認します。
4. ビルド後、Web版で `index.html#migrate=example` を開きます。移行元が選択され、利用者がファイルを指定するまで内容は読みません。上のファイルを選ぶとメモ1件を確認できます。

## 読み取り処理

[MigrationSource](../src/integrations/migrations/source.ts) の `read` はファイル一覧を受け取り、`notes` または `bookmarks` と、対象外の件数 `skipped` を返します。[Google Keep](../src/integrations/migrations/keep.ts) は複数のJSON、[Notion](../src/lib/migration-csv.ts) は利用者が選んだ列を使う例です。列選択をキャンセルしたら `undefined` を返します。

- `accept` と `multiple` はファイル選択画面の補助です。ファイル名や拡張子だけに頼らず、読み取り前のサイズや件数、形式固有の識別子や列、文字コードを検査します。単一テキストには [readMigrationText](../src/lib/migration-file.ts) を使えます。
- `groupBy` に `folders` または `collections` を指定するとリンクを階層で選択できます。`links`・`articles` はタグ別のリンク、`notes` はタグ別のメモ、`files` はファイル名ごとのメモを扱います。`files` では各メモの `fileName` に表示名を指定します。
- メモの `identity` は同じ書き出しを選び直しても変わらない値にします。例えば、作成時刻、タイトル、本文の配列を使うと、ファイル名の変更による重複を防ぎ、本文の編集後は別メモとして保存できます。元のファイルパスや現在時刻は使いません。
- HTMLや添付リンクを実行・取得せず、必要な値だけをプレーンテキストとして返します。外部サービスへの接続、カードや設定の書き換え、ファイル内容や個人情報のログ出力は行いません。形式が壊れている場合は、本文を含まない `SyntaxError` 等で中断できます。

[共通処理](../src/lib/migration.ts) がカードを正規化し、登録済み・削除済み・重複を除外します。利用者の確認後に選択した分だけ追加し、同じタブで直前の取り込みを取り消せます。同期やAI共有を設定している場合、追加したカードは通常の共有条件に従います。

## テスト

架空データで [移行元テスト](../tests/migration-sources.test.ts) と [ブラウザ試験](../scripts/browser-migration-check.mjs) に例を追加します。別形式の拒否、サイズ超過、キャンセル、再取り込み、ラベルの選択と解除、再起動後の内容を確認してください。

```sh
npm run check
node --import tsx --test tests/migration*.test.ts tests/transfer-panel.test.ts tests/i18n.test.ts
npm run build:web
npm run check:migration
```
