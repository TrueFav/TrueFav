# 一覧の表示形式を追加する

標準のカード表示は本体に含まれます。追加の表示形式があると、一覧の並べ替え欄の横、モバイルでは絞り込みの下に切り替えボタンが並びます。格子のボタンが「カード表示」、横線が「コンパクト表示」、写真が「ギャラリー」、大小の四角が「ムードボード」です。Tab キーでボタンに移り、Enter またはスペースで選べます。

ギャラリーは同じ大きさの枠内に画像を収め、ムードボードは画像の縦横比に合わせて縦に詰めます。画像のあるカードでは「カードサイズ」を開いて投稿者、タイトル、タグを選べます。画像のない記事・メモは引き続き本文で識別できます。

画像か拡大ボタンを押すと、表示中の一覧で利用できるプレビューと添付画像を順に閲覧できます。矢印ボタン、左右キー、横スワイプで移動し、Esc または Android の戻る操作で閉じます。アバター、埋め込みプレイヤー、未取得の作品の画像は含めません。外部サイトから新しい画像URLを探したり、原本を一括ダウンロードしたりしません。

「カードサイズ」のスライダーはカード全体の幅の目安を設定します。余白や列数は画面幅で変わります。コンパクト表示は1列のままです。「自動」でその形式の既定の幅に戻ります。幅と表示項目はこの端末の形式ごとに記憶し、同期しません。

コンパクト表示では、1件ずつ上から順に並べます。一覧の幅が680px以上なら投稿者と操作を左、本文を中央、画像があれば右に配置します。狭い画面では縦に並びます。切り替えてもカードを作り直さないので、選択やメモの下書きは残ります。

## 自分の表示形式を作る

1. [コンパクト表示の定義](../src/integrations/layouts/compact.ts)と[スタイル](../src/ui/styles/compact.css)を別名でコピーします。定義の `icon` は [IconName](../src/ui/elements.ts) から選び、`title()` には読み上げやツールチップで区別できる名前を指定します。文言を増やしたら[翻訳表](../src/lib/translations.ts)も更新します。
2. [登録表](../src/integrations/layouts/index.ts)に追加します。例えば、新しい定義を `wide.ts` に用意した場合、次の順番で登録すると「カード表示」「コンパクト表示」の後に新しいボタンが並びます。

   ```ts
   import { compact } from './compact';
   import { gallery, moodboard } from './visual';
   import type { LayoutList } from './switch';
   import { wide } from './wide';

   export const cardLayouts: LayoutList = { compact, gallery, moodboard, wide };
   ```

3. 新しいCSSのセレクターを `.post-grid[data-layout='wide']` から始め、[スタイルの読み込み一覧](../src/ui/style.css)に `@import url('./styles/wide.css');` を追加します。登録名と `data-layout` の値はそろえます。`cards` は標準表示用の予約名です。
4. [開発環境](development.md)で `npm run dev` を実行し、表示されたURLに `?demo=1` を付けて試します。ボタンが1つしか選択状態にならないこと、画面を狭めても編集、選択、タグの変更、ゴミ箱への移動ができることを確認します。

## 表示形式を外す、入れ替える

[登録表](../src/integrations/layouts/index.ts)から対象の定義とその `import` を外してビルドし直します。追加の表示形式をすべて外すと切り替えボタンも消えます。標準表示だけにする場合は次の2行を残します。

```ts
import type { LayoutList } from './switch';
export const cardLayouts: LayoutList = {};
```

対応するCSSが残っていても、登録を外した形式の `data-layout` は付きません。配布物からCSSも除きたい場合は、該当する `@import` を外します。配置だけ変更する場合は登録名を保ったままCSSを差し替えます。

通常画面では、端末既定の登録名を `localStorage` の `truefav-card-layout` に、カードの幅と表示項目を `truefav-card-size-登録名` に記録します。デモではこれらを読み書きしません。選択したタグ・保存条件からの指定は `context()` で適用し、端末既定を変更しません。未登録の形式を指定すると、利用できる既定の形式に戻ります。

## 本体に残す処理

[切り替え処理](../src/integrations/layouts/switch.ts)が変更するのは、一覧の属性とボタンの選択状態、[サイズ調整](../src/ui/card-size.ts)の設定です。[写真中心の定義](../src/integrations/layouts/visual.ts)のように `visual: true` を付けると[画像送り](../src/ui/image-browsing.ts)と表示項目の選択が有効になります。両版で[共通のスタイル](../src/ui/styles/visual-layouts.css)を使います。[カード本体](../src/ui/cards.ts)が投稿や記事を表示し、編集や選択などの操作を受け持ちます。表示形式の定義には保存データを渡しません。コードは本体と同じ権限で動くため、内容を確認したものを同梱してください。

`npm test` で[切り替えの試験](../tests/card-layouts.test.ts)も実行します。ひな形の登録を外した構成でも、登録なし、他の形式への交換、選択や下書きの維持、設定を読み書きできない場合を検査します。

コンパクト表示を含む標準版は、`npm run build` の後に `node scripts/browser-layouts-check.mjs` で実際のブラウザでも確認できます。一時プロファイルで通常画面とデモを試し、幅1366pxと390pxのデモ画面を `test-results/layout-*.png` に保存します。
