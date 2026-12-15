# TrueFav

SNSの投稿やWeb記事を保存し、本文やメモで検索できます。クラウドの資料はリンクで登録します。アカウント登録は不要です。

**[Web版を開く](https://truefav.github.io/)** · [サンプル24件で試す](https://truefav.github.io/index.html?demo=1)

## 使い始める

- **[ブラウザ拡張](docs/browsers.md)**　右クリックでページを保存。[SNS連携](docs/sites.md)でXの「いいね」も記録できます。
- **[Web版](docs/phase-2.md)**　URLを貼り付けて保存。スマホの共有メニューも使えます。

[最初の1件を保存する](docs/start.md#最初の1件を保存する) · [操作ガイド](docs/guide.md) · [よくある質問](docs/faq.md)

## 目的から探す

| こんなとき | 使い方 |
| --- | --- |
| 記事のタイトルを忘れた | [本文で検索](docs/guide.md#記事の全文検索) |
| 別の端末でPDFを開きたい | [ファイルを登録](docs/guide.md#ファイルを保存する) |
| PCとスマホで同じカードを見たい | [同期を設定](docs/storage.md#保存先と同期) |
| CodexやClaudeで検索したい | [MCPの共有範囲を選ぶ](mcp/README.md) |

カードはブラウザ内に保存します。拡張版とWeb版の保存先は別です。

**削除も同期されます。** 初回接続や更新の前に[バックアップ](docs/storage.md#バックアップと引っ越し)を取ってください。

<!-- source-only -->

## ソースから試す

Node.js 22.18以上で実行します。

```sh
npm run setup:config
npm ci
npm run dev
```

表示されたURLの末尾に `?demo=1` を付けて開きます。サンプル24件で検索やタグ付けを試せます。

[開発ガイド](docs/development.md) · [配布手順](docs/release.md) · [変更履歴](CHANGELOG.md)

<!-- /source-only -->

[プライバシー](docs/privacy.md) · [保守方針とデータ移行](docs/continuity.md) · [MITライセンス](LICENSE.txt) · [名称・ロゴと素材](ASSETS.md)
