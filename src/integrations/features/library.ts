import type { AppPlatform, Capability } from '../../lib/app-platform';
import { uiText } from '../../lib/i18n';
import type { Favorite } from '../../lib/types';
import { isNoteUrl } from '../../lib/note-url';
import type { dialog } from '../../ui/dialogs';
import { button, el, iconButton, type IconName } from '../../ui/elements';

// 一覧の操作に使う項目だけを型に含める。カードの編集や保存は本体が行う。
export type LibraryCard = Readonly<Pick<Favorite, 'id' | 'url' | 'kind' | 'text'> & { title?: string }>;

export interface FeatureContext {
  items(): readonly LibraryCard[];
  selection: ReadonlySet<string>;
  dialog: typeof dialog;
  refresh(): void;
  error(message: string): void;
}

export interface LibraryFeature {
  icon: IconName;
  title(): string;
  open(): void | Promise<void>;

  // 選択中の操作、件数表示、カードに添える印は必要な機能だけが用意する。
  supportsSelection?: boolean;
  count?(): number;
  badge?(item: LibraryCard): HTMLElement | undefined;
  // カードの外で変わる表示状態だけを返す。バッジ本体は変更があったときに作る。
  badgeKey?(item: LibraryCard): string | boolean;
  track?(items: readonly LibraryCard[]): void;
  start?(): void | Promise<void>;
}

type Factory = (context: FeatureContext) => LibraryFeature;
// 従来の作成関数もそのまま登録できる。未対応の機能では作成関数すら呼ばない。
export type FeatureList = Readonly<
  Record<string, Factory | { requires: readonly Capability[]; create: Factory }>
>;

// 必要な項目だけをコピーし、追加機能が元のカードや現在の選択を直接編集しないようにする。
function featureCard(item: LibraryCard): LibraryCard {
  const { id, kind, url, text, title } = item;
  // 独立メモの内部キーやメモ本文は追加機能へ渡さない。
  return { id, kind, url: isNoteUrl(url) ? '' : url, text, ...(title !== undefined && { title }) };
}

export function createLibraryFeatures(registry: FeatureList, source: FeatureContext, platform?: AppPlatform) {
  const context: FeatureContext = {
    items: () => source.items().map(featureCard),
    get selection() {
      return new Set(source.selection);
    },
    dialog: source.dialog,
    refresh: source.refresh,
    error: source.error,
  };
  const features = new Map<string, LibraryFeature>();
  const reported = new Set<string>();

  // 機能の失敗とライブラリ本体の読み込み失敗を区別する。
  // 同じ描画エラーがカードごとに起きても、通知は機能ごとに一度にとどめる。
  function run(id: string, work: () => void | Promise<void>) {
    const failed = () => {
      if (reported.has(id)) return;
      reported.add(id);
      context.error(
        id +
          ' · ' +
          uiText('操作に失敗しました。もう一度お試しください。', 'Something went wrong. Please try again.'),
      );
    };

    try {
      const result = work();
      if (result instanceof Promise) void result.catch(failed);
    } catch {
      failed();
    }
  }

  if (!platform || platform.supports('libraryPlugins')) {
    for (const [id, entry] of Object.entries(registry)) {
      if (typeof entry !== 'function' && !entry.requires.every((need) => platform?.supports(need))) continue;
      const create = typeof entry === 'function' ? entry : entry.create;
      run(id, () => {
        features.set(id, create(context));
      });
    }
  }

  function addSidebarButtons(nav: HTMLElement, closeSidebar: () => void) {
    for (const [id, feature] of features) {
      run(id, () => {
        const entry = button(
          feature.title(),
          'nav-item ' + id + '-nav',
          () => {
            closeSidebar();
            run(id, () => feature.open());
          },
          feature.icon,
        );

        const count = feature.count?.();
        if (count) entry.append(el('span', 'nav-count', count.toLocaleString()));
        nav.append(entry);
      });
    }
  }

  function addSelectionButtons(bar: HTMLElement) {
    for (const [id, feature] of features) {
      run(id, () => {
        if (feature.supportsSelection)
          bar.append(iconButton(feature.title(), feature.icon, () => run(id, () => feature.open())));
      });
    }
  }

  function badgeKey(item: LibraryCard) {
    const keys: unknown[] = [];
    for (const [id, feature] of features) {
      if (feature.badgeKey)
        run(id, () => {
          keys.push([id, feature.badgeKey?.(featureCard(item))]);
        });
    }
    return JSON.stringify(keys);
  }

  function addCardBadges(card: HTMLElement, item: LibraryCard) {
    for (const [id, feature] of features) {
      run(id, () => {
        const badge = feature.badge?.(featureCard(item));
        if (badge) card.append(badge);
      });
    }
  }

  function track() {
    for (const [id, feature] of features) run(id, () => feature.track?.(context.items()));
  }

  function start() {
    for (const [id, feature] of features) run(id, () => feature.start?.());
  }

  return { addSidebarButtons, addSelectionButtons, addCardBadges, badgeKey, track, start };
}
