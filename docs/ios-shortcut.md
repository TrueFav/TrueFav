# iPhone・iPadの「TrueFavに保存」を配布する

**準備状況**　未署名の雛形と、自動テストを用意しました。Appleによる署名、実機での読み込み・実行、iCloudリンクの発行は未実施です。未署名ファイルは利用者に配布しません。

開発者が一度作成して動作を確認したショートカットをiCloudで共有すれば、利用者はリンクから追加できます。Macがなくても、次の手順をiPhoneで進められます。

## iPhoneだけで作成する

1. [公式Web版の「スマホから保存」](https://truefav.github.io/index.html#phone-setup)で「設定用URLをコピー」を押します。
2. 「ショートカット」で「＋」を押し、名前を「TrueFavに保存」にします。詳細で「共有シートに表示」をオンにし、[入力の種類](https://support.apple.com/ja-jp/guide/shortcuts/apd7644168e1/ios)をURLとテキストにします。入力がない場合にクリップボードを読む設定は使いません。
3. 下の順番でアクションを3つ追加します。

| アクション | 設定 |
| --- | --- |
| URLエンコード | 「ショートカットの入力」全体を1回エンコードします。 |
| テキスト | `https://truefav.github.io/index.html#share=&text=` を貼り、最後の `=` の直後に1つ目の結果を変数として挿入します。空白や改行は入れません。 |
| URLを開く | 2つ目のテキストを渡します。 |

ブラウザで開くのは公式Web版です。元の入力はURLの [フラグメント](https://developer.mozilla.org/ja/docs/Web/URI/Reference/Fragment)に入り、ページを取得するHTTPリクエストには含まれません。TrueFavは[共有の受け取り処理](../src/lib/web-share.ts)で入力を読み、保存前に確認画面を表示します。エンコードした内容は復元できるので、実際の共有後のURLを不具合報告や配布手順に貼らないでください。

## 公開前の実機確認

- 公式Web版の「共有メニューで試す」から「TrueFavに保存」を選び、ガイドのURLが表示されることを確認します。ボタンがない場合はブラウザの共有メニューで試します。「キャンセル」で閉じ、カードが増えないことを確認します。
- 「メモ」などで次の2行をまとめて選択して共有します。1行目の記号、2行目の `+`、`&`、`%2B`、`#top` が欠けたり、余分にエンコードされたりしていないか確認します。

```text
次に読む 📚 A+B & #タグ
https://example.org/read?page=1&next=%2B+q#top
```

- リンクを2件含む文章やリンクのない文章では、勝手に保存されず、1件を選び直す案内が出ることを確認します。
- 試験用の保存先で「保存する」を押し、同じブラウザで開き直して検索します。ホーム画面から開くWeb版とは保存先が分かれることがあります。
- 共有元アプリによって渡せる内容が違います。URLだけが届く場合は、投稿本文や画像は追加されません。URLやテキストを共有できないときは、リンクをコピーして「URLを追加」を使います。

## 本人がiCloudで共有する

実機で確認したショートカットを開き、共有メニューの「iCloudリンクをコピー」からリンクを発行します。Appleの[ショートカット共有手順](https://support.apple.com/ja-jp/guide/shortcuts/apdf01f8c054/ios)に沿って、配布用のコピーに私物のURL、テスト文、連絡先が入っていないことを確認してください。別の端末でリンクから追加したものでも上記のテストを通してから、公式サイトにそのリンクを掲載します。配布を止める場合は同じAppleの手順で共有を停止し、公式サイトのリンクも外します。

## 公式Web版で追加ボタンを有効にする

配布用のリンクを別端末で検証後、公式Web版のビルド時だけ `TRUEFAV_WEB_PUBLIC_URL=https://truefav.github.io/` と `TRUEFAV_IOS_SHORTCUT_URL`（検証済みの `https://www.icloud.com/shortcuts/` と32桁のID）を指定します。アプリの「スマホから保存」で、iPhone・iPadに追加ボタンが表示されます。リンクを指定しない場合、デモ、独自ホストでは追加ボタンを出しません。配布を止める場合はリンクを外してビルドし直します。

同じ設定で、5言語の使い方ガイドのスマホ共有の項目にも追加ボタンが表示されます。リンクを押すまでiCloudへの通信は行いません。ボタンを外すときはアプリとガイドをまとめてビルドしてください。

## Macで未署名の雛形を試す場合

リポジトリのルートから実行します。生成と構造検査はPython 3の標準ライブラリだけを使い、通信や署名は行いません。生成済みの同名ファイルが異なる場合は上書きしません。

```sh
python3 scripts/create-ios-shortcut.py
python3 scripts/create-ios-shortcut.py --check
python3 scripts/check-ios-shortcut.py
node --import tsx --test tests/web.test.ts
```

生成先は `test-results/ios193/TrueFavに保存.shortcut` です。テストでは、共有対象の型、3つのアクションと参照先、入力全体のエンコードを1回だけ行う構成と、Web版での読み取りを検査します。PythonでのURL変換は模擬処理です。雛形の形式は公開された[ショートカット形式の調査](https://github.com/frontboat/shortcutkit/blob/main/docs/shortcut-file-format.md)と[URLエンコードのアクション情報](https://www.shortcutactions.com/actions/url-encode)を参考にしています。

Appleは[コマンドラインでの署名](https://support.apple.com/ja-jp/guide/shortcuts-mac/apd455c82f02/mac)を書き出し済みのショートカット向けに案内しています。手作りの雛形が受理されるかは未確認です。署名する場合は、検証用のコピーがAppleに送られることを確認し、Macで次のように実行します。署名の出力先は未署名の雛形と分けます。

```sh
shortcuts sign --mode anyone \
  --input 'test-results/ios193/TrueFavに保存.shortcut' \
  --output 'test-results/ios193/TrueFavに保存-署名済み.shortcut'
```

署名済みファイルを開いて内容と名前を確認し、iPhoneまたはiPadで試してください。署名や取り込みに失敗する場合は、冒頭の手順で作成できます。
