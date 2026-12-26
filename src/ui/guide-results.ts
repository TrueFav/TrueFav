import { searchGuide, type GuideEntry } from '../lib/guide-search';
import { guideSettings, type GuideSurface } from '../lib/guide-settings';
import { currentLanguage, uiText, type Language } from '../lib/i18n';
import { button, el } from './elements';
import type { SettingsTab } from './settings-sections';

// ビルド時に5言語の文章を同梱する。未入力のときや通常のカード検索では展開しない。
declare const __TRUEFAV_GUIDE_INDEX__: Record<Language, string>;
let cached: { language: Language; entries: GuideEntry[] } | undefined;

function localGuide() {
  const language = currentLanguage();
  if (cached?.language === language) return cached.entries;
  if (typeof __TRUEFAV_GUIDE_INDEX__ === 'undefined') return [];
  const entries: GuideEntry[] = JSON.parse(__TRUEFAV_GUIDE_INDEX__[language]);
  cached = { language, entries };
  return entries;
}

export const guideSearchLabel = () => uiText('設定と使い方を検索', 'Search settings and help');
export const settingsHeading = () => uiText('設定項目', 'Matching settings');
export const noSettingsOrHelp = () =>
  uiText(
    '一致する設定や使い方がありません。別の言葉でお試しください。',
    'No matching settings or help. Try another word.',
  );

type Destination = (
  tab: SettingsTab,
  entry: GuideEntry,
  target: string,
) => Pick<HTMLButtonElement, 'textContent' | 'click'> | undefined;
type Hit = ReturnType<typeof searchGuide>[number];
const batch = 6;

function guideHit(hit: Hit, surface: GuideSurface, destination: Destination, expanded: boolean) {
  const { entry, snippet, line } = hit;
  const row = el('div', 'guide-hit');
  row.dataset.anchor = entry.anchor;
  const preview = el('span', 'guide-snippet', snippet);
  const body = el('div', 'guide-body');
  const toggle = button(
    entry.title,
    'guide-toggle',
    () => {
      display(body.hidden);
      if (!body.hidden) {
        const target = body.querySelector('.guide-match-line');
        target?.scrollIntoView({ block: 'nearest' });
      }
    },
    'chevron',
  );
  if (entry.chapter) toggle.prepend(el('small', 'guide-chapter', entry.chapter));
  toggle.append(preview);
  row.append(toggle, body);

  function display(open: boolean) {
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    preview.hidden = open;
    if (!open || body.childElementCount) return;
    // 設定の実際の入口を使う。ガイドを読むだけではタブや接続状態を変更しない。
    const tab = guideSettings(entry, surface);
    const target = tab && destination(tab, entry, hit.target);
    const label = target?.textContent?.trim();
    if (target && label)
      body.append(
        button(uiText('「{0}」を開く', 'Open “{0}”', label), 'guide-action', () => target.click(), 'arrow'),
      );
    for (const [index, text] of entry.body.split('\n').entries()) {
      body.append(el('p', index === line ? 'guide-match-line' : '', text));
    }
  }
  display(expanded);
  return row;
}

// 各画面で使える設定だけを渡す。モバイルでは画面に戻ったときに選択箇所を復元する。
export function guideResults(surface: GuideSurface, destination: Destination) {
  const panel = el('div', 'guide-results');
  function update(query: string, selectedAnchor?: string) {
    panel.replaceChildren();
    panel.hidden = true;
    if (!query.trim()) return 0;
    const entries = localGuide();
    const hits = searchGuide(entries, query, entries.length);
    if (!hits.length) return 0;
    panel.hidden = false;
    panel.append(el('h3', 'guide-group-title', uiText('使い方', 'Help topics')));
    let offset = 0;
    const more = button(uiText('使い方をもっと見る', 'More help topics'), 'guide-more', () => {
      const start = offset;
      appendBatch(offset + batch);
      panel.querySelectorAll<HTMLButtonElement>('.guide-toggle')[start]?.focus();
    });
    function appendBatch(end: number) {
      more.remove();
      for (const hit of hits.slice(offset, end)) {
        panel.append(guideHit(hit, surface, destination, hit.entry.anchor === selectedAnchor));
        offset++;
      }
      if (offset < hits.length) panel.append(more);
    }
    const selected = hits.findIndex((hit) => hit.entry.anchor === selectedAnchor);
    appendBatch(Math.max(batch, selected + 1));
    return hits.length;
  }
  const first = () => panel.querySelector<HTMLButtonElement>('.guide-toggle') ?? undefined;
  return { panel, update, first };
}
