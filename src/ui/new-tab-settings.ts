import { dailyText } from '../lib/daily-text';
import { uiText } from '../lib/i18n';
import { homeOrder, homeKey, homeOrderKey, searchOnlyKey, type HomeBlock } from '../lib/new-tab-layout';
import { iconButton, el } from './elements';
import './styles/new-tab-settings.css';

type Choice = { row: HTMLLabelElement; input: HTMLInputElement };

export function newTabSettings(
  pins: Choice,
  option: (key: string, label: string) => Choice,
  saveOrder: (order: HomeBlock[]) => Promise<void>,
) {
  const heading = el('strong', '', uiText('新しいタブでTrueFavを使う', 'Use TrueFav on new tabs'));
  heading.id = 'new-tab-home-settings';
  heading.tabIndex = -1;
  const simple = option(searchOnlyKey, uiText('入力前は検索欄だけを表示', 'Show only search before typing'));
  const guide = el(
    'small',
    '',
    uiText(
      'オンにすると、下の項目と入力前の履歴候補を隠します。入力後は「クイック検索」の設定に従い、許可した場合はChromeの閲覧履歴も候補に含めます（New Tab 1.2.1以降）。',
      'Hide the sections below and recent pages before you type. As you type, suggestions follow Quick search settings and can include Chrome history if allowed (New Tab 1.2.1 or later).',
    ),
  );
  const list = el('fieldset', 'new-tab-layout');
  const caption = el('legend', '', uiText('ホームに表示する項目と順序', 'Home sections and order'));
  const consent = el(
    'small',
    '',
    uiText(
      'New Tab 1.2.0以降で、オンにした項目だけをメインから表示します。ピン留め以外は件数と最大3件のタイトル・投稿者名・タスク名を専用拡張に渡します。今日のメモは有無だけ、週のまとめは件数だけです。',
      'With New Tab 1.2.0 or later, choose sections from Main. Apart from pins, the companion receives counts and up to three titles, author names or task labels per section. Today’s note shows only whether one exists. The weekly summary shows only a count.',
    ),
  );
  consent.id = 'new-tab-home-consent';
  list.setAttribute('aria-describedby', consent.id);
  list.append(caption, consent);
  let order = homeOrder(null);
  function shift(key: HomeBlock, delta: number) {
    const from = order.indexOf(key);
    const to = from + delta;
    if (to < 0 || to >= order.length) return;
    const next = order.slice();
    [next[from], next[to]] = [next[to], next[from]];
    position(next);
    void saveOrder(next);
  }
  function controls(key: HomeBlock) {
    const title = key === 'pins' ? uiText('ピン留め', 'Pinned cards') : dailyText(key);
    const choice = key === 'pins' ? pins : option(homeKey(key), title);
    const row = el('div', 'new-tab-layout-row');
    row.dataset.block = key;
    const up = iconButton(uiText('「{0}」を上へ', 'Move “{0}” up', title), 'arrow', () => shift(key, -1));
    const down = iconButton(uiText('「{0}」を下へ', 'Move “{0}” down', title), 'arrow', () => shift(key, 1));
    row.append(choice.row, up, down);
    if (key === 'tasks' || key === 'pins') {
      const text =
        key === 'tasks'
          ? uiText(
              '「未完了」にはメモ内の未チェック項目の文面が表示されます。',
              'Open tasks show the text of unchecked items from your notes.',
            )
          : uiText(
              'メインのピン留めだけが対象です。専用拡張にはタイトルと、リンクのURLまたはメモを開くための識別情報を渡します。メモの本文やファイルは渡しません。メモの表示にはTrueFav New Tab 1.1.3以降が必要です。',
              'Only pins from Main are shown. The companion receives titles and link URLs or a reference for opening a note. Note contents and files stay private. Notes require TrueFav New Tab 1.1.3 or later.',
            );
      const hint = el('small', '', text);
      hint.id = 'new-tab-' + key + '-consent';
      choice.input.setAttribute('aria-describedby', hint.id);
      row.append(hint);
    }
    return { row, up, down, input: choice.input };
  }
  const rows = new Map(order.map((key) => [key, controls(key)]));
  function position(next: HomeBlock[]) {
    const active = document.activeElement;
    order = next;
    order.forEach((key, i) => {
      const { row, up, down } = rows.get(key)!;
      up.disabled = i === 0;
      down.disabled = i === order.length - 1;
      list.append(row);
    });
    if (active instanceof HTMLElement && list.contains(active)) {
      const replacement = active.matches(':disabled')
        ? active.parentElement?.querySelector<HTMLElement>('button:enabled')
        : active;
      replacement?.focus();
    }
  }
  function update(state: Record<string, unknown>, partial = false) {
    if (!partial || Object.hasOwn(state, searchOnlyKey)) simple.input.checked = state[searchOnlyKey] === true;
    list.disabled = simple.input.checked;
    for (const [key, { input }] of rows)
      if (key !== 'pins' && (!partial || Object.hasOwn(state, homeKey(key))))
        input.checked = state[homeKey(key)] === true;
    if (!partial || Object.hasOwn(state, homeOrderKey)) position(homeOrder(state[homeOrderKey]));
  }
  position(order);
  return { heading, fields: [simple.row, guide, list], update };
}
