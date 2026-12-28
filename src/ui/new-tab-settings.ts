import { dailyText } from '../lib/daily-text';
import { uiText } from '../lib/i18n';
import {
  homeKeys,
  homeOrder,
  homeKey,
  homeOrderKey,
  searchOnlyKey,
  type HomeBlock,
} from '../lib/new-tab-layout';
import { showNewTabPins } from '../lib/new-tab-pins';
import { newTabKey, newTabUnifiedKey } from '../lib/side-panel';
import { newTabSuggestionsKey } from '../lib/quick-search';
import { icon, iconButton, el } from './elements';
import './styles/new-tab-settings.css';

// 候補、ピン留め、ホームの各項目は別々の許可。開くだけでは未設定の値を書き込まない。
const keys = [newTabSuggestionsKey, newTabKey, newTabUnifiedKey, ...homeKeys];
export function newTabPreferences(container: HTMLElement, api: typeof chrome) {
  const section = el('details', 'new-tab-preferences');
  const heading = el('summary', 'panel-preferences-head');
  heading.id = 'new-tab-home-settings';
  const title = el('span');
  title.append(
    el('strong', '', uiText('新しいタブでTrueFavを使う', 'Use TrueFav on new tabs')),
    el('small', '', 'TrueFav New Tab'),
  );
  heading.append(title, icon('chevron'));
  const group = el('fieldset');
  group.disabled = true;
  const status = el('div');
  status.setAttribute('role', 'status');
  let active = true;
  let revision = 0;
  function option(key: string, title: string) {
    const row = el('label', 'setting-row');
    const input = el('input', 'switch');
    input.type = 'checkbox';
    input.name = key;
    input.onchange = () => void save(key, input.checked);
    row.append(el('strong', '', title), input);
    return { row, input };
  }

  const pins = option(newTabKey, uiText('新しいタブにピン留めを表示', 'Show pinned cards on new tabs'));
  const suggestions = option(
    newTabSuggestionsKey,
    uiText('新しいタブに検索候補を表示', 'Show search suggestions on new tabs'),
  );
  const note = el(
    'small',
    '',
    uiText(
      '新規インストール時はオンです。TrueFav New Tab 1.1.0以降に、保存したリンクの候補のタイトルとURLを渡します。開いているタブと閲覧履歴（1.2.1以降）は、それぞれ許可した場合だけ候補に含めます。タブの切り替えにはタブ番号も渡します。シークレットタブは対象外です。',
      'On for new installations. TrueFav New Tab 1.1.0 or later receives titles and URLs of suggested saved links. Open tabs and Chrome history (1.2.1 or later) are included only if you allow each source. Tab suggestions include the ID needed to switch tabs. Incognito tabs are excluded.',
    ),
  );
  suggestions.input.id = 'quick-search-new-tab';
  note.id = suggestions.input.id + '-help';
  suggestions.input.setAttribute('aria-describedby', note.id);
  const home = homeLayout(pins, option, (order) => save(homeOrderKey, order));
  group.append(
    el(
      'small',
      '',
      uiText(
        '別の拡張「TrueFav New Tab」を追加すると、新しいタブから一覧を開いたり検索したりできます。元に戻すにはChromeの拡張機能の管理で専用拡張をオフにします。',
        'Install the separate TrueFav New Tab extension to open or search your library from new tabs. Disable it in Chrome’s extension manager to restore your previous page.',
      ),
    ),
    suggestions.row,
    note,
    ...home.fields,
  );
  section.append(heading, status, group);
  container.append(section);

  const failed = () =>
    uiText(
      '設定を変更できませんでした。現在の状態を確認してください。',
      'Couldn’t change the setting. Check its current state.',
    );
  async function load() {
    const current = ++revision;
    try {
      const saved = await api.storage.local.get(keys);
      if (!active || current !== revision) return;
      pins.input.checked = showNewTabPins(saved);
      suggestions.input.checked = saved[newTabSuggestionsKey] === true;
      home.update(saved);
      group.disabled = false;
    } catch {
      if (!active || current !== revision) return;
      group.disabled = true;
      status.textContent = failed();
    }
  }
  async function save(key: string, value: boolean | HomeBlock[]) {
    status.textContent = '';
    try {
      const change = key === newTabKey ? { [newTabKey]: value, [newTabUnifiedKey]: value } : { [key]: value };
      await api.storage.local.set(change);
    } catch {
      status.textContent = failed();
      await load();
    }
  }
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && keys.some((key) => changes[key])) void load();
  };
  api.storage.onChanged.addListener(onChange);
  void load();
  return () => {
    active = false;
    api.storage.onChanged.removeListener(onChange);
  };
}

type Choice = { row: HTMLLabelElement; input: HTMLInputElement };

function homeLayout(
  pins: Choice,
  option: (key: string, label: string) => Choice,
  saveOrder: (order: HomeBlock[]) => Promise<void>,
) {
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
  function update(state: Record<string, unknown>) {
    simple.input.checked = state[searchOnlyKey] === true;
    list.disabled = simple.input.checked;
    for (const [key, { input }] of rows) if (key !== 'pins') input.checked = state[homeKey(key)] === true;
    const next = homeOrder(state[homeOrderKey]);
    if (next.some((key, i) => key !== order[i])) position(next);
  }
  position(order);
  return { fields: [simple.row, guide, list], update };
}
