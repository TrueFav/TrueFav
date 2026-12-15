# 一覧の表示形式を追加する

標準のカード表示は本体に含まれます。追加の表示形式があると、一覧の並べ替え欄の横に切り替えボタンが並びます。標準版では格子のボタンが「カード表示」、横線のボタンが「コンパクト表示」です。Tab キーでボタンに移り、Enter またはスペースで選べます。

コンパクト表示では、1件ずつ上から順に並べます。一覧の幅が680px以上なら投稿者と操作を左、本文を中央、画像があれば右に配置します。狭い画面では縦に並びます。切り替えてもカードを作り直さないので、選択やメモの下書きは残ります。

## 自分の表示形式を作る

1. [コンパクト表示の定義](../src/integrations/layouts/compact.ts)と[スタイル](../src/ui/styles/compact.css)を別名でコピーします。定義の `icon` は [IconName](../src/ui/elements.ts) から選び、`title()` には読み上げやツールチップで区別できる名前を指定します。文言を増やしたら[翻訳表](../src/lib/translations.ts)も更新します。
2. [登録表](../src/integrations/layouts/index.ts)に追加します。例えば、新しい定義を `wide.ts` に用意した場合、次の順番で登録すると「カード表示」「コンパクト表示」の後に新しいボタンが並びます。

   ```ts
   import { compact } from './compact';
   import type { LayoutList } from './switch';
   import { wide } from './wide';

   export const cardLayouts: LayoutList = { compact, wide };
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

通常画面では、選択した登録名だけを端末の `localStorage` に `truefav-card-layout` として記録します。デモではこの設定を読み書きしません。以前選んだ形式がない版や端末の保存領域が使えない環境では、標準表示で始めます。

## 本体に残す処理

[切り替え処理](../src/integrations/layouts/switch.ts)が変更するのは、一覧の属性とボタンの選択状態です。[カード本体](../src/ui/cards.ts)が投稿や記事を表示し、編集や選択などの操作を受け持ちます。表示形式の定義には保存データを渡しません。コードは本体と同じ権限で動くため、内容を確認したものを同梱してください。

`npm test` で[切り替えの試験](../tests/card-layouts.test.ts)も実行します。ひな形の登録を外した構成でも、登録なし、他の形式への交換、選択や下書きの維持、設定を読み書きできない場合を検査します。

コンパクト表示を含む標準版は、`npm run build` の後に `node scripts/browser-layouts-check.mjs` で実際のブラウザでも確認できます。一時プロファイルで通常画面とデモを試し、幅1366pxと390pxのデモ画面を `test-results/layout-*.png` に保存します。
