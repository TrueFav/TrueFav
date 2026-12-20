# 開発の引き継ぎと機能の組み替え

たとえばTikTokの保存ボタンが変わったら、まず [TikTokの操作判定](../src/integrations/tiktok/capture.ts) と [テスト用の画面](../tests/social-media.test.ts) を開きます。表示や配置の変更なら、この2か所で直せることが多いです。修正後に拡張をビルドし直します。

MCP、自動バックアップ、記事、カード表示、入出力形式を変更するときは、[内部機能の登録表と試験手順](internal-modules.md)から始めます。

## どの部品を交換するか

| 変更したいこと | 登録する場所 | 実装の例 |
| --- | --- | --- |
| SNSで押したボタンと投稿を判別する | [capture.ts](../src/integrations/capture.ts) | [TikTok](../src/integrations/tiktok/capture.ts)、[新しいサイト用のひな形](../src/integrations/example/capture.ts) |
| 公開投稿から本文・投稿者・日時を取得する | [social-api.ts](../src/lib/social-api.ts) | [Bluesky](../src/integrations/bluesky/public-post.ts)、[Misskey](../src/integrations/misskey/public-post.ts)、[Mastodon](../src/integrations/mastodon/public-post.ts) |
| 一覧に操作やカードの印を増やす | [features/index.ts](../src/integrations/features/index.ts) | [リンク確認と保存元の集計](features.md) |
| クラウドの接続処理を修正する | [cloud/index.ts](../src/integrations/cloud/index.ts) | [3種類の保存先と接続手順](cloud-adapters.md) |

配布する人が信頼できるソースを選び、本体と一緒にビルドします。利用者は配布版に含まれるSNSの連携と操作を設定画面で選べます。外部から取得したスクリプトを実行する仕組みや、専用のプラグイン配信サーバーはありません。各部品は本体と同じ権限で動くため、登録前にコードと通信先をレビューしてください。読み込み時に通信したり、画面や保存データを変更したりしないようにします。

## 保守できなくなったSNSの自動保存を外す

1. [登録表](../src/integrations/capture.ts) で、対象の `import` と `captureAdapters` の登録行を外します。Xは本文や添付リンクを含む独自の投稿形式を使うため、`postAdapters` の `x` を外します。ビルド時にXの自動実行の宣言も外れます。
2. [保存形式の一覧](../src/lib/social.ts) の `formats` にある既存の定義は残します。手動でURLを保存する機能や、以前のカードを読む処理に使います。公開APIの実装自体も配布対象から外す場合は、[APIの登録表](../src/lib/social-api.ts) と独自サーバーの確認箇所も見直します。操作検出の登録がないサイトは設定画面から消え、自動取得や再訪による補完を行いません。
3. [監視登録](../src/lib/social-sites.ts) は拡張更新時に、外したサービスを監視対象と端末の連携先一覧から除きます。ほかの機能が共用するサイト権限、操作の好み、保存済みのカードは残します。
4. 下にある試験版の手順で、過去の投稿を読み直し、手動保存が引き続き使えることを確認します。以前の利用者のデータは試験に使いません。

### 旧版や派生版のデータ

[保存データの読み取り](../src/lib/social.ts) は操作検出の登録表を使いません。既知のサイトは従来の投稿URLと保存操作の組み合わせを検査します。未登録のサイトは、他の既知サイトに該当しないHTTPSのURLと妥当な識別子の場合に、認識できる保存操作と投稿者情報を表示用に残します。対応している操作は `like`、`bookmark`、`later` です。未知の独自項目をすべて復元できる保証はありません。取り込んだ情報を使って新しいサイトにアクセスしたり、操作の監視を開始したりしません。

## SNSを一つ追加する

まず個別投稿のURLと操作だけを保存する小さな実装から始めます。架空の `https://social.example/posts/42` なら次の手順です。

1. [ひな形](../src/integrations/example/capture.ts) と [ひな形の試験](../tests/capture-adapters.test.ts) を読み、対象のドメイン、投稿URL、操作ボタン、選択状態を確認します。既存のサイト名と重ならない英小文字のIDを決めます。第三者のアカウントや本番の「いいね」を使わず、架空のページで試します。
2. [保存形式のひな形](../src/lib/example-site.ts) を複製し、サイト名、操作名、対象ドメインと投稿URLの規則を決めます。[social.ts](../src/lib/social.ts) では `import { exampleFormat } from './example-site';` と `formats` の `example: exampleFormat,` を追加します。対応サイトの型、保存元、表示名、復元時の操作判定に反映されます。MCPもここを読むため、この定義にはDOMやブラウザ拡張APIへの依存を持ち込みません。
3. [操作検出のひな形](../src/integrations/example/capture.ts) を新しいサービス用のフォルダーに複製します。保存形式で定めた `canonical()` で、投稿のURLを手動保存と同じ形にそろえます。ボタンに `data-favorite` があれば「いいね」、`data-save` なら「保存」と判断する例です。コメント欄の操作や、選択状態の分からないボタンは対象から外します。
4. [capture.ts](../src/integrations/capture.ts) で `import { example } from './example/capture';` と `captureAdapters` の `example,` を追加します。[設定画面](../src/ui/social-panel.ts) の `socialDescriptions` に取得項目の説明を追加します。画面の言葉は[翻訳表](../src/lib/translations.ts)にも用意します。
5. [保存操作の試験](../tests/capture-settings.test.ts) と [サンプル投稿日時の試験](../tests/publication.test.ts) で対象サービスを確認します。標準版に追加する場合はデモ、利用案内、プライバシー方針、対象ブラウザの設定も見直します。手動保存専用のサービスは [domain-tags.ts](../src/lib/domain-tags.ts) の制限を維持します。

### 操作を取り違えないために

- 投稿を保存するきっかけはブラウザが利用者の操作として渡したクリックに限定します。ページがスクリプトで押した場合や、一覧に選択済みのボタンが追加された場合は無視します。[Xの操作試験](../tests/capture.test.ts)と[Chromeでの試験](../scripts/browser-check.mjs)で両方を確認できます。
- サイトの更新で同じ投稿に似たボタンが増えたら、別のボタンの変化を成功の根拠にしないでください。押したボタンが描き直される場合は、同じ投稿と操作に対応する要素を特定できる場合だけ保存します。
- `target()` は操作した要素、投稿URL、操作名と、選択状態を調べる `active()` を返します。クリックだけで保存を確定しません。一覧上で同じ要素が別の投稿に使い回される場合は `current()` で確認します。
- [共通の監視処理](../src/content/social.ts) が状態の変化を待ちます。通知やメニューを使う場合は[ニコニコ](../src/content/social-nico.ts)や[Misskey](../src/integrations/misskey/capture.ts)が参考になります。操作の判定に失敗したら保存を見送ります。追加した監視には停止処理も用意します。
- [バックグラウンド](../src/background.ts) が送信元、連携の有効状態、保存操作、投稿URLを照合します。ページを移動したときや、情報の取得中に連携が解除されたときも確認します。既存の形式に入らない情報を追加する場合は、保存と同期、削除、復元、AIへの共有範囲に対応が必要です。
- [保存の確認画面の試験](../tests/review.test.ts)では、連携や保存操作をすべてオフにしてから、開いたままのサイト内パネルでタグや投稿者の候補が返らず、メモの変更も保存されないことを確かめます。候補の読み込み途中に権限がなくなった場合も試します。

### SNSの表示変更に備える

操作、対象の投稿、選択が確定したことの3点を別々に確認します。たとえば、ボタンの名前が変わっても操作用の属性が残り、日時のリンクと投稿枠が同じ投稿を指し、押した後に選択済みになれば保存できます。投稿IDが食い違う場合や、件数だけが増えた場合は保存を見送ります。SNSによってはマウスを押しただけでボタンの状態が一時的に変わります。[Bluesky](../src/integrations/bluesky/capture.ts)のように、サービスに合った確定条件を使ってください。

押すとボタンが交換されるサイトでは、選択後のボタンでも `target()` が同じURLと操作を返すことを確認してから `followReplacement: true` を指定します。共通処理は同じ親の同じ位置にボタンが戻るまで最大400ミリ秒待ち、戻ったボタンで選択を再確認します。隣の「いいね」と「保存」を続けて押しても、それぞれの確定を待てます。Xは投稿全体で同じ操作に該当する表示中のボタンが1個だけかを調べます。

[自動保存の警告](../src/content/capture-health.ts)は、利用者が押したボタンだけを短時間確認します。連携を有効にした操作で、同じボタンが未選択から選択済みに変わり、1.6秒経っても保存処理に渡らなければ、一覧の確認と手動保存を案内します。保存処理に渡す時点で `handled` を呼び、確認画面でのキャンセルや保存エラーとの重複を防ぎます。判定には投稿本文や投稿IDを使わず、警告から直接保存しません。

通知は同じタブで5分に1回までです。警告の有無は同じ拡張の「状態を再確認」で最長10分間参照できます。シークレットウィンドウ、操作名や選択状態が読み取れない表示、メニューを開いただけの場合は対象外です。連携の許可や拡張の読み込みは従来の設定診断で確認します。

変更を見つけたら、個人の投稿やページ全体のコピーを含めず、架空の投稿で再現します。一度に属性を1つ外す、アイコンに移す、親を1段増やす、ボタンを描き直すなど、変更後も保存できる例と、似た別の操作を保存しない例を対にします。

- `npm test` には[連続操作・再描画](../tests/control-resilience.test.ts)、[X](../tests/x-resilience.test.ts)、[YouTube・TikTok](../tests/video-resilience.test.ts)、[Bluesky・Mastodon・Misskey](../tests/fediverse-resilience.test.ts)、[pixiv・ニコニコ動画・静画](../tests/art-resilience.test.ts)の試験が含まれます。
- `npm run build` の後、`npm run check:x-capture` と `node scripts/browser-social-check.mjs` で、拡張を読み込んだ一時ブラウザでも確認します。`npm run check:capture-warning` では、架空のXで日時のリンクを外し、警告の表示、設定での再確認、正常な操作後の回復を確認します。

## 標準版を変更せずに交換を試す

[開発手順](development.md)で依存関係を用意してから、次のコマンドを実行します。

```sh
npm run build:example
```

[試験版の作成スクリプト](../scripts/build-module-example.mjs) が一時フォルダーにソースと空の設定を用意します。X・TikTok・Dropboxの登録を外し、架空のSNS「Example」を追加して、リンク確認を保存元の集計に交換します。記事本文の取得と検索、MCPの更新、自動バックアップ、コンパクト表示、CSVも外します。型とブラウザ設定を検査し、`test-results/modules-…` に試験用のChrome拡張を出力します。標準版の `dist` や普段使っている拡張は変更しません。

最後に表示される `node scripts/browser-modules-check.mjs` から始まるコマンドをChromeがある環境で実行します。[ブラウザ試験](../scripts/browser-modules-check.mjs) は一時プロファイルで外部通信を遮断し、X、TikTok、未登録SNSの架空の旧データを読み込みます。設定、手動追加、検索、集計、再出力を確認し、架空のサイトで連携を有効にしてから押したボタンだけが保存されることも試します。WindowsでChromeの場所を指定する方法は[ブラウザ試験の手順](development.md)を参照してください。

標準版の `dist` を用意し、もう一つの `node scripts/browser-automation-check.mjs` から始まるコマンドも実行します。標準版と試験版を同じ一時保存領域で開き、共有の休止や履歴の復元を確認します。

標準版は `npm run verify` で検査します。標準の同梱内容を前提にした試験は残し、組み替えた版にはその版の試験を追加します。配布物を作るときは[配布前の確認手順](release.md)を使います。
