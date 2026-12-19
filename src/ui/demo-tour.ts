import { uiText } from '../lib/i18n';
import type { SharedDraft } from '../lib/web-share';
import { button, el, iconButton } from './elements';

// 通常のライブラリでは作成しない。例文と検索にはデモの編集・検索画面を使う。
export function createDemoTour(open: (draft: SharedDraft) => void, search: (term: string) => void) {
  const panel = el('section', 'demo-tour');
  const heading = el('h2');
  heading.tabIndex = -1;
  const progress = el('span', 'eyebrow');
  const body = el('p');
  const controls = el('div', 'tour-actions');
  const notice = el('p');
  const close = () => {
    panel.remove();
    document.querySelector<HTMLInputElement>('input[type=search]')?.focus();
  };
  const dismiss = iconButton(uiText('案内を閉じる', 'Dismiss tour'), 'close', close);
  panel.append(progress, heading, body, notice, controls, dismiss);
  const draft = {
    url: 'https://cafe.example/reading',
    title: uiText('喫茶 風待ち', 'Breeze Café'),
    text: uiText(
      '窓際の席で静かに本を読める。朝は深煎りを一杯。',
      'A quiet window seat for reading and a dark roast in the morning.',
    ),
  };
  let phase = 0;
  let term = uiText('窓際', 'window seat');
  function show(next: number) {
    phase = next;
    progress.textContent = (phase === 0 ? 1 : phase === 3 ? 3 : 2) + ' / 3';
    controls.replaceChildren();
    notice.hidden = phase !== 3;
    if (phase === 0) {
      heading.textContent = uiText('気になる喫茶店を保存', 'Save a café you’d like to visit');
      body.textContent = uiText(
        '架空のお店の情報を用意しました。内容を確認して保存してください。デモの変更は残りません。',
        'Open the sample card and save it. Changes disappear when you leave the demo.',
      );
      controls.append(
        button(
          uiText('保存画面を開く', 'Open the sample card'),
          'button primary small',
          () => open(draft),
          'plus',
        ),
      );
    } else if (phase === 3) {
      heading.textContent = uiText(
        '「保存した店から、私の好みを言葉にして」',
        '“What do my saved cafés say about my taste?”',
      );
      body.textContent = uiText(
        '回答例「コーヒーの味に加えて、ひとりで本に集中できる席を大切にしていそうです。次は静かな窓際の席を条件に探してみませんか？」',
        'Sample answer: “You seem to value a quiet place to read as much as the coffee. Try looking for cafés with window seats.”',
      );
      notice.textContent = uiText(
        'これは固定の例です。AIに送信していません。自分のカードを使うには設定の「AI連携」で共有する範囲を選びます。',
        'This is a prepared example. Nothing was sent to AI. To use your own cards, choose what to share in Settings → AI integration.',
      );
      const home = el('a', 'button primary small', uiText('自分のライブラリへ', 'Back to my library'));
      home.href = './index.html';
      controls.append(
        home,
        button(uiText('デモを続ける', 'Keep exploring'), 'button secondary small', close),
      );
    } else {
      heading.textContent = uiText('名前を忘れても、覚えている言葉で', 'Find it even if you forget the name');
      body.textContent = uiText(
        '保存したカードを下の一覧から探しましょう。',
        'Look for your saved card in the results below.',
      );
      controls.append(
        button(
          uiText('「{0}」で検索', 'Search for “{0}”', term),
          'button secondary small',
          () => {
            search(term);
            show(2);
          },
          'search',
        ),
      );
      if (next === 2)
        controls.append(
          button(
            uiText('AIとの相談例を見る', 'See an example AI conversation'),
            'button primary small',
            () => show(3),
            'sparkle',
          ),
        );
    }
    if (panel.isConnected) heading.focus();
  }
  show(0);
  return {
    panel,
    refresh(posts: readonly { url: string; text?: string }[]) {
      if (!panel.isConnected || phase > 0) return;
      const saved = posts.find((p) => p.url === draft.url);
      if (saved) {
        // 例文を書き換えた時にも同じカードを見つけられるようにする。
        if (!saved.text?.includes(term)) term = 'cafe.example';
        show(1);
      }
    },
  };
}
