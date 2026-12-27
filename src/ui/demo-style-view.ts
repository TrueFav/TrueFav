import { dailyModel } from '../lib/daily';
import { currentLanguage } from '../lib/i18n';
import type { Query } from '../lib/types';
import { isStyleId, stylesPath, styleTitle } from '../lib/usage-styles';
import { sample as t } from './demo';
import { styleSample } from './demo-styles';
import { button, el } from './elements';
import { library } from './library-state';
import { readLinked } from './markdown-note';

// デモ画面でのみ呼び出す。未知の識別子と従来のツアーは通常のデモに戻す。
export function createStyleDemo(applyQuery: (query: Query) => void) {
  const params = new URLSearchParams(location.search);
  const id = params.get('style');
  if (params.get('tour') === '1' || !isStyleId(id)) return;
  const { cards, prompt, label, exercise } = styleSample(id);
  const panel = el('section', 'demo-tour style-demo');
  panel.dataset.style = id;
  const lang = currentLanguage();
  const result = el('p', 'style-demo-result');
  result.setAttribute('role', 'status');
  const action = button(label, 'button primary style-demo-try', () => {
    switch (exercise.kind) {
      case 'tag':
        applyQuery({ kind: 'all', tags: [exercise.tag], sort: 'saved-desc' });
        return;
      case 'search':
        applyQuery({ kind: 'all', text: exercise.term, sort: 'saved-desc' });
        return;
      case 'example':
        result.textContent = exercise.answer;
        return;
      default: {
        // 編集や削除の後で元のサンプルを開き直さない。
        const post =
          exercise.kind === 'later'
            ? dailyModel(library.posts, undefined, ['later']).later[0]
            : library.posts.find((p) => p.id === exercise.id);
        if (post) {
          result.textContent = '';
          readLinked(post);
        } else
          result.textContent = t(
            'カードが見つかりません。再読み込みでサンプルが元に戻ります。',
            'Card not found. Reload to reset the samples.',
            '카드를 찾을 수 없어요. 새로고침하면 예시가 복원돼요.',
            '找不到卡片。刷新页面可恢复示例。',
            '找不到卡片。重新整理即可還原範例。',
          );
      }
    }
  });
  const back = el(
    'a',
    'button secondary',
    t('活用スタイルに戻る', 'Back to styles', '활용법으로 돌아가기', '返回使用场景', '返回使用情境'),
  );
  back.href = '.' + stylesPath(lang, id);
  const controls = el('div', 'tour-actions');
  controls.append(action, back);
  panel.append(
    el('h2', '', styleTitle(id, lang)),
    el('p', '', prompt),
    el(
      'p',
      '',
      t(
        'デモの変更は保存されません。再読み込みで元に戻ります。',
        'Demo changes are not saved. Reload to start over.',
        '데모 변경 사항은 저장되지 않아요. 새로고침하면 원래대로 돌아갑니다.',
        '演示中的改动不会保存，刷新即可重置。',
        '示範中的變更不會儲存，重新整理即可重設。',
      ),
    ),
    controls,
    result,
  );
  return { panel, cards, journal: id === 'journal' };
}
