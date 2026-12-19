# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

SNSの投稿、Web記事、クラウドの資料へのリンク、URLのないメモをまとめて保存できます。マイタグや「なぜ気に入ったか」のひと言を残しておけば、あとから覚えている言葉で探せます。**ブラウザ内での保存と検索にアカウント登録は不要です。**

**[Web版を開く](https://truefav.github.io/)** · **[Chromeに追加](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=ja)** · [3ステップで試す](https://truefav.github.io/index.html?demo=1&tour=1&lang=ja) · [TrueFavとは](https://truefav.github.io/about/) · [画面で見る使い方](https://truefav.github.io/guide/)

デモでは、架空の喫茶店を保存し、「窓際」で検索して、集めたお店から自分の好みをAIに聞くところまで試せます。サンプル24件は自分の一覧に残りません。回答は用意した例で、AIとの通信はありません。

YouTubeで見る　[日本語版](https://youtu.be/g6xLjA_367w) · [英語版](https://youtu.be/fPPxbu9TdSM)

![架空の投稿や記事、メモがカードで並ぶTrueFavの日本語デモ](web/about/gallery.png)

## 集めた「好き」を、AIの外部記憶に

TrueFav MCP（Model Context Protocol）を使うと、新しい会話でも自分で選んだカードをAIから検索できます。たとえば、気に入った絵に「表紙の参考」タグを付けて、どこに惹かれたのかを書き留めておきます。そのタグのカードとメモを共有したら、こんな相談ができます。

> 「表紙の参考」のメモに何度も出てくる色の組み合わせを教えて。元の作品にリンクを付けて、次の本の表紙に使う配色を2案考えて。

**AIへの共有は初期設定でオフです。** 「設定とデータ管理」→「AI連携」で、まずは人に見せてもよいカード1件に付けたマイタグを選びます。編集画面の「このカードのAI共有」で、共有する内容をプレビューできます。

- **[ChatGPTやClaudeとクラウドでつなぐ](https://truefav.github.io/guide/#cloud-mcp)**　検索用データを自分のGoogle DriveかDropboxに保存します。PCを閉じても、最後に更新が成功してから7日間は検索できます。公式サーバーへの新規接続時には30日間または90日間も選べます。公式サーバーは検索や依頼の処理中に共有内容を一時的に読み取ります。
- **[PCでCodexやClaude Desktopとつなぐ](https://truefav.github.io/guide/#mcp)**　マイタグで選んだカードを専用ファイルに書き出し、[ローカル版のTrueFav MCP](mcp/README.md)で読み込みます。最初は読み取り専用で試せます。AIアプリから提供元に検索結果が送られる場合があります。

「すべてのカード」を選ぶと、タグのないカードも今後の保存分も対象です。メモとファイルカードの共有はそれぞれ任意です。クラウドで取得済みの記事本文を共有するには、[分割保存](https://truefav.github.io/guide/#split)で個別に許可します。添付画像とファイルの原本はクラウドのAI連携では送りません。**接続したAIは共有対象のカードをすべて取得できます。** 接続を解除しても、取得済みの情報はAIサービスの履歴に残ることがあります。

書き込み依頼を許可すると、会話の要点をAIにまとめてもらい、メモとして残せます。追加や追記は選んでまとめて承認できます。メモの置き換えは1件ずつ確認します。

## 最初の1件を保存する

- **[Web版](https://truefav.github.io/guide/#save)**　「URLを追加」にリンクを貼り付けます。リンクのないアイデアは「メモを追加」から。[スマホの共有メニュー](https://truefav.github.io/guide/#mobile)や[ファイルのリンクの登録](https://truefav.github.io/guide/#files)も使えます。
- **[Chrome拡張](https://truefav.github.io/guide/#chrome)**　右クリックでページを保存できます。[SNS連携](docs/sites.md)でXの新しい「いいね」も記録できます。タイトル、投稿者、マイタグ、メモのほか、[取得済みの記事本文](docs/guide.md#記事の全文検索)でも検索できます。

拡張版を新しくインストールして最初に一覧を開くと、よく使うSNSを選べます。最初はXだけがオンです。選択を後回しにしても、設定の「SNS連携」から変更できます。

**拡張版とWeb版の保存先は別です。** 同じChromeプロファイルで公式Web版からストア版に移るときは、拡張版の[「Web版から引き継ぐ」](docs/guide.md#web版からchrome拡張へ引き継ぐ)から、一度だけコピーするか、両方を[同じクラウドで同期](docs/storage.md#保存先と同期)するかを選べます。どちらも0.19.2以降なら、[いつも開く一覧](docs/guide.md#chromeでいつも開く一覧を選ぶ)も選べます。選択だけでカードは移動しません。

## スマホや別の端末でも同じカードを使う

[Google DriveかDropboxとの同期](https://truefav.github.io/guide/#sync)がおすすめです。同期は初期設定ではオフです。PCが故障しても、新しい端末で同じアカウントに接続すれば、同期済みのカードを復元できます。

**削除も双方向に同期されます。** 初回接続や更新の前に、それぞれの一覧で[JSONLのバックアップ](docs/storage.md#バックアップと引っ越し)を取り、別の場所に保管してください。別のブラウザへの引っ越しにも使えます。リンク先のファイルの原本は別に保管してください。画像のプレビューなどで、保存前に外部サイトと通信する場合があります。

[はじめに](docs/start.md) · [ブラウザ別の導入方法](docs/browsers.md) · [Web版の準備](docs/phase-2.md) · [操作ガイド](docs/guide.md) · [よくある質問](docs/faq.md)

<!-- source-only -->

## ソースから試す

公式Web版とこのソースは **0.19.4** です。ストアでの配信時期は審査状況によって異なります。引き継ぎ後にWeb版の容量を解放するには、両方で0.19.4以降が必要です。[変更履歴](CHANGELOG.md)

Node.js 22.18以上で、プロジェクトの直下から実行します。端末内での保存と検索は、接続設定を空欄のまま試せます。

```sh
npm run setup:config
npm ci
npm run dev
```

表示されたURLの末尾に `?demo=1&tour=1&lang=ja` を付けて開きます。案内なしで試す場合は `?demo=1` を付けます。デモの言語を変えても、自分の言語設定には影響しません。

拡張版は `npm run build` で作成し、[Chromeに `dist` を読み込みます](docs/guide.md#chromeに読み込む)。Web版も作成するには `npm run build:web`、一通り検証するには `npm run verify` を実行します。

[開発ガイド](docs/development.md) · [SNS連携を追加する](docs/integrations.md) · [新しい機能を追加する](docs/features.md) · [クラウド用MCPサーバーを設置する](remote/README.md) · [配布手順](docs/release.md)

## 不具合や改善の提案

[不具合を報告する](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [機能を提案する](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

報告内容は公開されます。再現には架空のデータを使い、認証コード、共有リンク、バックアップや個人情報は載せないでください。

<!-- /source-only -->

[プライバシー](docs/privacy.md) · [保守方針とデータ移行](docs/continuity.md) · [MITライセンス](LICENSE.txt) · [名称・ロゴと素材](ASSETS.md)
