# 内部機能を選んでビルドする

保守する人が、配布する機能をソースの登録表で選びます。標準版には下の機能がすべて入っています。利用者がブラウザから外部のコードを追加する仕組みはありません。追加するコードは本体と同じ権限で動くので、読み書きの対象と通信先を確認してください。

## 変更するときの入口

| 外す機能 | 変更する場所 | 外した版でできること |
| --- | --- | --- |
| MCP用ファイルの新規作成と更新 | [自動処理](../src/integrations/automation/index.ts)の `mcp` | 以前のファイル名・更新日時の確認と共有停止。PCで動く別配布のMCPサーバーには影響しない |
| 自動バックアップの作成 | [自動処理](../src/integrations/automation/index.ts)の `backups` | 履歴からの復元、JSONLのダウンロード、履歴の削除、保存先との連携解除 |
| 記事本文の取得・再訪時の更新 | [記事](../src/integrations/articles/index.ts)の `capture` | ページの保存、以前許可したサイトの解除、保存済み本文の管理。[交換手順](articles.md) |
| 記事の全文検索 | [記事](../src/integrations/articles/index.ts)の `search` | 投稿・概要・タイトル・メモ・タグなどの検索。本文の同期、削除、JSONLでの移行 |
| コンパクト表示 | [表示形式](../src/integrations/layouts/index.ts)の `compact` | 以前の選択にかかわらず標準のカード表示。[表示形式の追加](layouts.md) |
| JSON・CSV | [入出力形式](../src/integrations/formats/index.ts)の `jsonFormat`、`csvFormat` | 手動のJSONLバックアップと復元。[他サービスのCSV移行](migrations.md)は独立して使える。[形式の追加](formats.md) |
| 保存済みのSNS投稿の再訪補完 | [再訪の登録表](../src/integrations/revisit/index.ts)で対象の配列を `[]` にする | 保存済みの情報の表示と、新しく保存するときの取得。登録行を省くと共通の日付取得が動く |
| サイト専用のカード表示 | [表示の登録表](../src/integrations/presentation/index.ts)から対象の登録と読み込みを外す | 標準のカードで元のリンク・タイトル・メモを表示。自動保存や再訪時の取得は別々に選べる |
| 移行元の追加と取り外し | [読み取り処理とカタログ](migrations.md)を一緒に変更する | 取り込み済みのカードの閲覧、JSONLからの復元。他の移行元の自動判定は継続する |

カードの保存と復元、基本検索、タグ、ゴミ箱と完全削除、標準のカード表示は本体で扱います。権限の確認、取り込みデータの検査、削除した本文の再取り込み防止も残します。保存形式や削除記録は登録表を変えるだけで変更しないでください。

## プラグインに訳文を加える

1. 画面を開くたびに `uiText('投稿を表示', 'Show post')` のように日本語と英語の組を渡します。モジュールの読み込み時に訳文を確定すると、後から言語を変更しても表示が切り替わりません。
2. まず英語の文を検索します。既存の訳文を複数の機能が使う場合は[共通の辞書](../src/lib/messages/common.ts)に一度だけ置きます。個別の訳文は[Instagramの例](../src/integrations/instagram/translations.ts)のように、[辞書の型](../src/lib/messages/table.ts)と文字列だけで作ります。
3. [プラグインの辞書一覧](../src/integrations/translations.ts)に登録します。ここから画面や通信処理を読み込むと、表示言語を決める前に設定を実行してしまいます。機能を外すときも、その機能だけが使う辞書を切り離せます。
4. `node --import tsx --test tests/i18n.test.ts` で、同じ英語を複数の辞書に登録していないこと、訳の抜けや引数の違いがないことを確認します。

## 自動処理を一つ外す

たとえば、自動バックアップを続けてMCP用ファイルの更新を外す場合は、[登録表](../src/integrations/automation/index.ts)を次の内容にします。

```ts
import { automaticBackups } from './backups';
import type { Automations } from './contract';

export const automations: Automations = {
  backups: automaticBackups,
};
```

両方を外すときは型の読み込みを残し、登録を `{}` にします。標準版と同じ拡張IDやサイトで試すと、元の設定が影響を受けます。普段のライブラリを使わず、次の試験手順で確認してください。

### 利用者に案内すること

- **MCP**　同じ保存領域で連携のない版の一覧を開くと、設定に休止を記録します。0.14.0の標準版に戻っても自動では共有を再開しません。出力済みのファイルはそのまま残り、接続中のAIが読める場合があります。AIクライアントを切断し、「AI連携」で自動更新を停止してからファイルを確認してください。停止時に消去できなかった内容は手動で取り除きます。再開には新しいファイルを選びます。休止に対応しない旧版や開いたままの旧画面を併用しないでください。
- **自動バックアップ**　作成機能のない版では新しい世代を作りません。以前の設定を保持するので、対応版に戻ると有効だった自動保存が再開します。不要な場合は「バックアップとデータ管理」で停止します。外部フォルダーに出力済みのファイルは残ります。

### 自動処理を差し替えるとき

[型の定義](../src/integrations/automation/contract.ts)と[実行の流れ](../src/integrations/automation/jobs.ts)から読み始めます。[バックアップ](../src/integrations/automation/backups.ts)と[MCP](../src/integrations/automation/mcp.ts)では、`schedule()` が一覧の読み込み後に実行を予約し、`showSettings()` が設定欄を作ります。定期確認が必要な場合だけ `intervalMs` を指定します。デモではどちらの機能も起動しません。

短時間の更新をまとめる処理、読み込み失敗や転送中の扱い、保存先の照合を確認します。復元と共有停止は[履歴の画面](../src/ui/backup-panel.ts)と[共有の画面](../src/ui/mcp-panel.ts)に残します。共有ファイルの更新では、最後の共有対象が消えた場合もファイルを更新します。ライブラリの読み込みに失敗した場合に空のファイルで上書きしてはいけません。

## 標準版と機能を減らした版の両方で試す

1. [開発環境](development.md)を用意して `npm run build:web` を実行します。標準版の `dist` が必要です。
2. `node scripts/browser-layouts-check.mjs` で、表示の切り替え、選択中のカード、メモの下書き、デモと通常画面の設定を確認します。
3. `npm run build:example` で試験用のコピーを作ります。自動処理と記事の取得・検索、追加の表示形式、CSVを外し、[SNS・クラウド・一覧機能](integrations.md)の組み合わせも変えます。さらにYouTubeの埋め込みとInstagram専用の表示・辞書を外し、試験用のSNSの辞書を登録し、Google Keepの代わりに架空のメモ移行元を登録します。
4. 最後に表示された2つのコマンドを順に実行します。[旧データの試験](../scripts/browser-modules-check.mjs)は本文の復元と再出力を確かめます。[構成変更の試験](../scripts/browser-automation-check.mjs)は同じ一時保存領域で標準版と試験版を交互に開き、過去の履歴からの復元、MCPの休止と停止を確かめます。
5. 標準版を配布するときは[配布前の確認手順](release.md)を使います。試験用のコピーには架空のSNSが含まれます。
