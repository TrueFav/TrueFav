# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

**どこで見たか忘れても、覚えている言葉で見つかる。**

TrueFavは、SNSの投稿やWeb記事、クラウドのファイルへのリンク、メモをひとまとめに保存できるツールです。気になったら、まず保存。整理はあとからで大丈夫です。ブラウザ内での保存と検索にアカウント登録は不要です。

**[Web版を開く](https://truefav.github.io/)** · **[Chromeに追加](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=ja&utm_source=github&utm_medium=referral&utm_campaign=chrome_extension)** · **[Android版のテストに参加](https://truefav.github.io/about/#android-test)** · [3ステップで試す](https://truefav.github.io/index.html?demo=1&tour=1&lang=ja) · [TrueFavとは](https://truefav.github.io/about/) · [画面で見る使い方](https://truefav.github.io/guide/)

> Android版のクローズドテスターを募集しています。Google Playと同じアカウントでGoogleグループに参加し、Google Playでテストへの参加を確定してからインストールしてください。14日間以上の継続参加と、使ってみた感想をお待ちしています。

- **カードやメモの内容を公式サーバーに保管しません。** 端末のブラウザに保存し、同期する場合はご自身のクラウドに直接送ります。
- **TrueFavの配信終了後も、保存した情報を読めます。** [閲覧用HTML](docs/continuity.md)を書き出しておけば、ブラウザでメモや記事を検索し、添付画像も見られます。復元用のJSONLも取り出せます。
- **誰でも開発を引き継げます。** [MITライセンス](LICENSE.txt)で公開しているTrueFav独自のコードを改良し、再配布できます。

窓際の席で静かに本を読める、あの喫茶店。名前を忘れても、「**窓際**」で探せます。デモでは架空のお店を保存して検索し、AIに好みを聞く例も見られます。サンプル24件は自分の一覧に残りません。回答は用意した例で、AIとの通信はありません。

[30秒でわかるTrueFav](https://truefav.github.io/videos/) · YouTubeで見る　[日本語版](https://youtu.be/g6xLjA_367w) · [英語版](https://youtu.be/fPPxbu9TdSM)

**[スマホとPCを行き来する、7つの活用スタイル](https://truefav.github.io/guide/#use-cases)**

今日のメモを帰り道に確認。休日は、電車で保存した記事を自宅のPCで。 同じGoogle DriveかDropboxに同期すると、外出先のスマホと自宅のPCで同じ一覧を使えます。

![架空の投稿や記事、メモがカードで並ぶTrueFavの日本語デモ](web/about/gallery.png)

## 気軽に保存して、あとから探す

- **[Web版](https://truefav.github.io/guide/#save)**　「URLを追加」にリンクを貼り付けます。リンクのないアイデアは「メモを追加」から。[スマホの共有メニュー](https://truefav.github.io/guide/#mobile)や[ファイルのリンクの登録](https://truefav.github.io/guide/#files)も使えます。
- **[Chrome拡張](https://truefav.github.io/guide/#chrome)**　ページを右クリックして保存できます。[SNS連携](docs/sites.md)で、Xの「いいね」やブックマークを保存のきっかけに選べます。
- **[Chromeのページ内サイドバー](https://truefav.github.io/guide/#side-panel)**　0.20.1以降では、ツールバーのアイコンから保存したリンクを検索できます。ページの幅はそのままです。左端をドラッグして幅を調整し、「詳細設定」→「サイドバー」で自動で隠すまでの秒数を指定できます。許可するとChrome内のサイトアイコンも表示できます。×を押すと同じChromeプロファイルの全タブで閉じます。自動で隠れるのはそのページだけです。
- **[クイック検索](https://truefav.github.io/guide/#quick-search)**　Chrome版では、サイドバー、中央の検索窓、アドレスバーの <code>tf</code> + Tab から保存したリンクを開けます。本体0.21.5を新しく入れると、Web検索と[TrueFav New Tab 1.1.3](https://truefav.github.io/guide/#new-tab)での保存済みリンクの候補表示がオンになります。開いているタブの候補は初期オフです。更新時は以前の設定を引き継ぎます。
- **動画のサムネイル**　拡張版でYouTubeやニコニコ動画の視聴ページを保存すると、同じ動画の画像と確認できたときだけ画像URLを記録します。手動の添付画像を優先し、サムネイルは編集で外せます。
- **[Markdownでメモを書く](https://truefav.github.io/guide/#search)**　単独メモにもカードのメモにも、見出しや表、チェックリストをそのまま書けます。入力欄の下のプレビューで表を編集したり、Excelから貼り付けたりできます。メモと添付画像はまとめてZIPで書き出せます。
- **[ほかのアプリから移行](https://truefav.github.io/migrate/)**　ブラウザのブックマーク（HTML）、Evernoteのノート（ENEX）、Google Keepのメモとチェックリストを選んで取り込めます。Raindrop.ioやPocketのCSV、ObsidianやNotionのMarkdownも使えます。TrueFavの閲覧用HTMLからは直接復元できます。

**0.20.0の新機能**

- **リンクの重複を防ぐ**　X連携で保存した投稿のURLを貼り付けたときや、同じYouTube動画を短縮URLで保存しようとしたときに、既存のカードを案内します。再生位置を指定したリンクは別に保存できます。
- **[リンクの移行と取り消し](docs/guide.md#他のアプリから移行する)**　NotionのデータベースCSVや、はてなブックマークのHTMLからリンクを選べます。選択して取り込んだ後に「今回の取り込みを取り消す」を押すと、今回追加したカードのうち変更のないものだけがゴミ箱に移ります。このタブを再読み込みするか次の取り込みを始めるまで使えます。
- **[TrueFav New Tab 1.1.3](https://truefav.github.io/guide/#new-tab)**　任意の別拡張です。Chrome拡張の本体0.20.0以降と一緒に有効にすると、新しいタブがTrueFavの検索画面に変わります。固定リンクは初期状態では表示されません。表示するには、本体の「詳細設定」→「サイドバー」（0.20.0では「基本設定」→「サイドパネル」）を開きます。

タイトル、投稿者、保存した投稿文、[取得済みの記事本文](docs/guide.md#記事の全文検索)、メモから検索できます。マイタグを付けて絞り込むこともできます。

Chrome拡張を初めて開くと、使い方を選べます。「ブックマーク中心」はXを含むSNSの自動保存をオフにします。「SNS中心」「両方使う」では最初はXだけがオンです。あとから「SNS連携」で変更できます。

**Web版と拡張版は別々に保存します。** 同じChromeプロファイルなら、ストア版の[「Web版から引き継ぐ」](docs/guide.md#web版からchrome拡張へ引き継ぐ)で、公式Web版から一度だけコピーするか、両方を[同じクラウドで同期](docs/storage.md#保存先と同期)するか選べます。どちらも0.19.2以降なら、[いつも開く一覧](docs/guide.md#chromeでいつも開く一覧を選ぶ)も選べます。選択だけでカードは移動しません。

## スマホや別の端末でも同じカードを使う

複数の端末で使うなら、[Google DriveかDropboxとの同期](https://truefav.github.io/guide/#sync)がおすすめです。同期は初期設定でオフです。PCが故障しても、新しい端末で同じアカウントに接続すれば、同期済みのカードを復元できます。

**削除も双方向に同期されます。** 初回接続や更新の前に、それぞれの一覧で[JSONLのバックアップ](docs/storage.md#バックアップと引っ越し)を取り、別の場所に保管してください。別のブラウザへの引っ越しにも使えます。リンク先のファイルの原本は別に保管してください。画像のプレビューなどで、保存前に外部サイトと通信する場合があります。

## 選んだカードをもとにAIに相談する

TrueFav MCP（Model Context Protocol）を使うと、新しい会話でもAIがあなたの選んだカードを検索できます。たとえば「喫茶店」のマイタグで何軒か選んで共有すると、こんな相談ができます。

> 保存した喫茶店には、どんな共通点がある？ 次に読書するお店を探すときの条件を2つ、手がかりになったカードのリンクと一緒に教えて。

**AIへの共有は初期設定でオフです。** 「設定とデータ管理」→「AI連携」で、まずは人に見せてもよいカード1件に付けたマイタグを選びます。編集画面の「このカードのAI共有」で、共有する内容を確認できます。

- **[ChatGPTやClaudeとクラウドでつなぐ](https://truefav.github.io/guide/#cloud-mcp)**　検索用データはご自身のGoogle DriveかDropboxに保存します。PCを閉じても最終更新から7日間は検索でき、公式サーバーへの新規接続時には30日間か90日間も選べます。公式サーバーは共有内容を一時的に処理し、接続に必要な認証情報・有効期限・照合情報を保管します。カードやメモの内容は保存しません。
- **[PCでCodexやClaude Desktopとつなぐ](https://truefav.github.io/guide/#mcp)**　マイタグで選んだカードを専用ファイルに書き出し、[ローカル版のTrueFav MCP](mcp/README.md)で読み込みます。最初は読み取り専用で試せます。AIアプリから提供元に検索結果が送られる場合があります。

**接続したAIは共有対象のカードをすべて取得できます。** 「すべてのカード」を選ぶと、タグのないカードも今後の保存分も対象です。メモとファイルカードの共有はそれぞれ任意です。取得済みの記事本文をクラウドで共有するには、[分割保存](https://truefav.github.io/guide/#split)で個別に許可します。添付画像とファイルの原本はクラウドのAI連携では送りません。接続を解除しても、取得済みの情報はAIサービスの履歴に残ることがあります。

共有対象のpixiv作品も、作品ごとに許可するまでは元のURLと基本情報だけを渡します。phixivの閲覧リンクと1枚目の画像URLは、クラウドとPCで別々に許可します。

AIに会話の要点をメモに残すよう頼めます。クラウドで書き込みを許可した操作は、共有元の端末で一覧を開いたときや同期時に[自動で反映されます](https://truefav.github.io/guide/#ai-auto-apply)。本文の自動置換には、AIが読んだ版との照合が必要です。Androidのバックグラウンド反映は任意です。

[はじめに](docs/start.md) · [ブラウザ別の導入方法](docs/browsers.md) · [Web版の準備](docs/phase-2.md) · [操作ガイド](docs/guide.md) · [よくある質問](docs/faq.md)

<!-- source-only -->

## ソースから試す

このソースのバージョンは **0.26.1** です。Chrome拡張の本体とTrueFav New Tabは別々に審査されるため、配信時期が異なる場合があります。引き継ぎ後にWeb版の容量を解放するには、両方で0.19.4以降が必要です。[今開いている版の確認方法](https://truefav.github.io/guide/#version) · [変更履歴](CHANGELOG.md)

Node.js 22.18以上で、プロジェクトの直下から実行します。端末内での保存と検索は、接続設定を空欄のまま試せます。

```sh
npm run setup:config
npm ci
npm run dev
```

表示されたURLの末尾に `?demo=1&tour=1&lang=ja` を付けて開きます。案内なしで試す場合は `?demo=1` を付けます。デモの言語を変えても、自分の言語設定には影響しません。

拡張版は `npm run build` で作成し、[Chromeに `dist` を読み込みます](docs/guide.md#chromeに読み込む)。Web版も作成するには `npm run build:web`、一通り検証するには `npm run verify` を実行します。

[開発ガイド](docs/development.md) · [SNS連携を追加する](docs/integrations.md) · [移行元を追加する](docs/migrations.md) · [新しい機能を追加する](docs/features.md) · [クラウド用MCPサーバーを設置する](remote/README.md) · [配布手順](docs/release.md)

## 不具合や改善の提案

[不具合を報告する](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [機能を提案する](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

報告内容は公開されます。再現には架空のデータを使い、認証コード、共有リンク、バックアップや個人情報は載せないでください。

<!-- /source-only -->

- **TrueFavの配信終了後も、保存した情報を読めます。** [閲覧用HTML](docs/continuity.md)を書き出しておけば、ブラウザでメモや記事を検索し、添付画像も見られます。復元用のJSONLも取り出せます。
