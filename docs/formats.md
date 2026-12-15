# カードの入出力形式を追加・取り外す

設定画面の書き出しボタンと取り込み対象は、[登録表](../src/integrations/formats/index.ts)の順に並びます。変更したら再ビルドします。外部からコードを読み込む仕組みはありません。

記事の検索用本文を含む JSONL バックアップと復元は[本体](../src/lib/backup.ts)が担当します。全形式を外しても利用できます。

## 同梱する形式を選ぶ

例えば JSON だけを残す場合、登録表を次のようにします。

```ts
import type { TransferFormat } from './format';
import { jsonFormat } from './json';

export const transferFormats: readonly TransferFormat[] = [jsonFormat];
```

JSONL だけで運用する場合は配列を `[]` にして、使わない形式の import を外します。未登録の拡張子を持つファイルは取り込めません。既存ファイルが必要なら対応する形式を再び同梱するか、変更前に JSONL を作ってください。

## 新しい形式を作る

1. CSVをひな形と交換して動作を試すだけなら、コピーは不要です。手順4で `csvFormat` の import を `import { exampleFormat } from './example';` に置き換え、配列を `[jsonFormat, exampleFormat]` にします。独自の形式を作る場合は、[動くひな形](../src/integrations/formats/example.ts)を同じディレクトリにコピーし、[TransferFormat](../src/integrations/formats/format.ts) に合わせて編集します。
2. `label` は画面上の名前、`extension` はドットなしの英小文字・数字、`mimeType` はダウンロード時の種類です。`jsonl` は本体専用です。拡張子が重なると先頭の形式が優先されます。
3. `encode` は受け取ったカードを添付画像やメモも含めて文字列にします。`decode` はファイル構造を調べ、カード候補の配列を返します。ファイル全体が壊れていたらエラー、個別に読めない行は `null` にします。
4. 登録表で形式を import して配列に加えます。ひな形なら `import { exampleFormat } from './example';` を加え、配列を `[jsonFormat, csvFormat, exampleFormat]` にします。

[共通処理](../src/lib/transfer.ts)がゴミ箱・削除済みのカードを除き、取り込み時に上限、カードの値、ページの URL と ID の対応を確認してから保存します。形式側で保存先やネットワークを操作しないでください。

## 確認する

`npm run check` と `node --import tsx --test tests/formats.test.ts` を実行します。新しい形式も[往復テスト](../tests/formats.test.ts)に加えます。テスト用の配列を渡す試験だけでは、登録表の変更漏れに気付けません。実際の登録表を使って、新しい形式を読み書きでき、外した形式を受け付けないことも確認します。標準版の形式を前提にしたテストの期待値は配布する構成に合わせます。標準版での回帰確認は `npm test` を使います。ビルド後はテスト用のデータで書き出しと取り込みを試し、設定画面の案内に外した形式が残っていないことも確認してください。
