import { uiText } from '../lib/i18n';
import { memoDifference, type Fragment } from '../lib/memo-difference';
import { el } from './elements';

export function showMemoDifference(before: string, after: string, history = false) {
  const { removed, added } = memoDifference(before, after);
  function side(tag: 'ins' | 'del', fragments: Fragment[]) {
    const pre = el('pre', 'memo-difference');
    for (const part of fragments) pre.append(part.changed ? el(tag, '', part.text) : part.text);
    return pre;
  }
  const title = history ? uiText('変更前', 'Before the change') : uiText('現在のメモ', 'Current note');
  const group = el('div', 'memo-comparison');
  group.append(
    el('p', 'field-hint', title),
    side('del', removed),
    el('p', 'field-hint', uiText('変更後', 'After')),
    side('ins', added),
  );
  if (before !== after && before.replace(/\s/gu, '') === after.replace(/\s/gu, ''))
    group.append(
      el(
        'p',
        'field-hint',
        uiText('空白または改行だけが変わります。', 'Only whitespace or line breaks differ.'),
      ),
    );
  return group;
}
