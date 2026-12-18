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
| JSON・CSV | [入出力形式](../src/integrations/formats/index.ts)の `jsonFormat`、`csvFormat` | 手動のJSONLバックアップと復元。片方だけ残すこともできる。[形式の追加](formats.md) |

カードの保存と復元、基本検索、タグ、ゴミ箱と完全削除、標準のカード表示は本体で扱います。権限の確認、取り込みデータの検査、削除した本文の再取り込み防止も残します。保存形式や削除記録は登録表を変えるだけで変更しないでください。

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
3. `npm run build:example` で試験用のコピーを作ります。自動処理と記事の取得・検索、追加の表示形式、CSVを外し、[SNS・クラウド・一覧機能](integrations.md)の組み合わせも変えます。
4. 最後に表示された2つのコマンドを順に実行します。[旧データの試験](../scripts/browser-modules-check.mjs)は本文の復元と再出力を確かめます。[構成変更の試験](../scripts/browser-automation-check.mjs)は同じ一時保存領域で標準版と試験版を交互に開き、過去の履歴からの復元、MCPの休止と停止を確かめます。
5. 標準版を配布するときは[配布前の確認手順](release.md)を使います。試験用のコピーには架空のSNSが含まれます。
