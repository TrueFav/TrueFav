import { uiText } from '../../lib/i18n';
import { el, iconButton, type IconName } from '../../ui/elements';

// 表示形式が決めるのは名前とアイコン、CSS による配置だけ。保存内容は渡さない。
export interface CardLayout {
  icon: IconName;
  title(): string;
}

export type LayoutList = Readonly<Record<string, CardLayout>>;

const preferenceKey = 'truefav-card-layout';
const cards: CardLayout = {
  icon: 'grid',
  title: () => uiText('カード表示', 'Card view'),
};

export function appendLayoutSwitch(
  toolbar: HTMLElement,
  grid: HTMLElement,
  layouts: LayoutList,
  isDemo: boolean,
) {
  const group = el('div', 'layout-switch');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', uiText('表示形式', 'Layout'));
  const buttons = new Map<string, HTMLButtonElement>();

  // 一覧を作り直さず、選択中の項目や編集中のメモをそのまま残す。
  function show(id: string) {
    if (id === 'cards') delete grid.dataset.layout;
    else grid.dataset.layout = id;
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === id));
  }

  function add(id: string, layout: CardLayout) {
    const button = iconButton(layout.title(), layout.icon, () => {
      show(id);
      if (isDemo) return;
      try {
        localStorage.setItem(preferenceKey, id);
      } catch {
        // 端末に設定を保存できなくても、この画面では切り替えられる。
      }
    });
    button.dataset.layout = id;
    buttons.set(id, button);
    group.append(button);
  }

  add('cards', cards);
  for (const [id, layout] of Object.entries(layouts)) {
    if (!id || id === 'cards') continue;
    try {
      add(id, layout);
    } catch {
      // 追加した表示形式のラベルやアイコンに不備があっても一覧は使えるようにする。
    }
  }

  show('cards');
  if (buttons.size === 1) return;
  toolbar.append(group);
  if (isDemo) return;

  // 別の構成で保存した設定が残っていても、今の版にある表示形式だけを使う。
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved && buttons.has(saved)) show(saved);
  } catch {
    // 読み出せないときは標準のカード表示で始める。
  }
}
