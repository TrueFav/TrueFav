# TrueFav

SNSの投稿、Web記事、クラウドの資料へのリンク、URLのないメモを一緒に保存できます。保存するときにマイタグを付けておけば、あとからタグや本文、メモで探せます。端末内で使うならアカウント登録は不要です。

**[Web版を開く](https://truefav.github.io/)** · [Chrome拡張の案内](https://truefav.github.io/guide/#chrome) · [画面で見る使い方](https://truefav.github.io/guide/) · [サンプル24件で試す](https://truefav.github.io/index.html?demo=1)

![架空のサンプルで見るTrueFavの一覧画面](https://truefav.github.io/about/gallery.png)

## 集めた「好き」を、AIの外部記憶に

「表紙の参考に集めた絵を見返して、私のメモから好きな配色を整理して」「前に読んだ解説から、元の資料に戻りたい」。TrueFavで選んだカードをAIから検索できるようにすると、新しい会話でも、集めてきた作品や情報源を手がかりに相談できます。

- **[公式Web版をChatGPTやClaudeにつなぐ](https://truefav.github.io/guide/#cloud-mcp)**　自分のGoogle DriveかDropboxに検索用データを保存します。「設定とデータ管理」→「AI連携」で共有を始めると、PCを閉じたあとも最後の更新から7日間は検索できます。対応サーバーでは、新規接続時に30日間または90日間も選べます。最初はマイタグで対象を絞ります。「すべてのカード」を選ぶと、タグのないカードも今後の保存分も対象です。メモとファイルカードの共有はそれぞれ任意です。取得済みの記事本文は[分割保存](https://truefav.github.io/guide/#split)で個別に許可したときだけ共有します。添付画像とファイルの原本は送りません。
- **[PCでTrueFav MCPを使う](mcp/README.md)**　CodexやClaude Desktopから、マイタグで選んだカードを検索できます。許可すればメモや記事本文も検索できます。

**AIへの共有は初期設定でオフです。** 接続したAIは共有対象のカードをすべて取得できます。取得した情報は、接続を解除してもAIサービスの履歴に残ることがあります。

書き込み依頼の受付を許可すると、会話の要点をAIにまとめてもらい、メモとして残せます。追加や追記は選んでまとめて承認できます。メモの置き換えは1件ずつ確認します。

## 使い始める

- **[ブラウザ拡張](docs/browsers.md)**　右クリックでページを保存。[SNS連携](docs/sites.md)でXの「いいね」も記録できます。
- **[Web版](docs/phase-2.md)**　URLを貼り付けて保存。スマホの共有メニューも使えます。

[最初の1件を保存する](docs/start.md#最初の1件を保存する) · [操作ガイド](docs/guide.md) · [よくある質問](docs/faq.md)

## 目的から探す

| こんなとき | 使い方 |
| --- | --- |
| 記事のタイトルを忘れた | [本文で検索](docs/guide.md#記事の全文検索) |
| いつものブックマークから右クリックで保存したカードを見たい | [Chromeでいつも開く一覧を選ぶ](docs/guide.md#chromeでいつも開く一覧を選ぶ) |
| 別の端末でPDFを開きたい | [ファイルを登録](docs/guide.md#ファイルを保存する) |
| PCとスマホで同じカードを見たい | [同期を設定](docs/storage.md#保存先と同期) |
| ChatGPTやClaudeからカードを探したい | [クラウドでAIと共有する](https://truefav.github.io/guide/#cloud-mcp) |
| PCのファイルをCodexやClaude Desktopなどで検索したい | [MCPの共有範囲を選ぶ](mcp/README.md) |

カードはブラウザ内に保存します。**拡張版とWeb版の保存先は別です。** 同じChromeで公式Web版からストア版に移るときは、拡張版の[「Web版から引き継ぐ」](docs/guide.md#web版からchrome拡張へ引き継ぐ)から、一度だけコピーするか、両方を同じクラウドに接続して使い続けるかを選べます。別のブラウザへの引っ越しにはJSONLも使えます。

**削除も同期されます。** 初回接続や更新の前に[バックアップ](docs/storage.md#バックアップと引っ越し)を取ってください。

<!-- source-only -->

## ソースから試す

公式Web版とこのリポジトリのソースは **0.19.2** です。Chrome拡張のストア版には0.19.1を審査に提出済みです。いつも開く一覧の選択には、拡張版も0.19.2以降が必要です。[変更履歴](CHANGELOG.md)に各版の対応内容をまとめています。

Node.js 22.18以上で、プロジェクトの直下から実行します。端末内での保存と検索は、接続設定を空欄のまま試せます。

```sh
npm run setup:config
npm ci
npm run dev
```

表示されたURLの末尾に `?demo=1` を付けて開きます。サンプル24件で検索やタグ付けを試せます。

拡張版は `npm run build` で作成し、[Chromeに `dist` を読み込みます](docs/guide.md#chromeに読み込む)。Web版も作成するには `npm run build:web`、一通り検証するには `npm run verify` を実行します。

[SNS連携を追加する](docs/integrations.md) · [新しい機能を追加する](docs/features.md) · [クラウド用MCPサーバーを設置する](remote/README.md)

[開発ガイド](docs/development.md) · [配布手順](docs/release.md) · [変更履歴](CHANGELOG.md)

## 不具合や改善の提案

[不具合を報告する](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [機能を提案する](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

報告内容は公開されます。再現には架空のデータを使い、認証コード、共有リンク、バックアップや個人情報は載せないでください。

<!-- /source-only -->

[プライバシー](docs/privacy.md) · [保守方針とデータ移行](docs/continuity.md) · [MITライセンス](LICENSE.txt) · [名称・ロゴと素材](ASSETS.md)
