import { domainTag } from '../../lib/domain-tags';
import { uiText } from '../../lib/i18n';
import { button, el } from '../../ui/elements';
import type { FeatureContext, LibraryFeature } from './library';

// 追加用のひな形。通常版には登録せず、試験では実際に表示して動作を確認する。
export function createSourceSummary(context: FeatureContext): LibraryFeature {
  const title = () => uiText('保存元サイト', 'Sources');

  function open() {
    const { body, footer, close } = context.dialog(title());
    const totals = new Map<string, number>();

    // 開くたびに最新の一覧を読む。選択中ならそのカードだけを集計する。
    const selection = context.selection;
    for (const item of context.items()) {
      if (selection.size && !selection.has(item.id)) continue;
      const site = domainTag(item.url);
      if (site) totals.set(site, (totals.get(site) ?? 0) + 1);
    }

    if (!totals.size) body.append(el('p', '', uiText('保存元サイトはありません', 'No sources yet')));
    for (const [site, count] of totals) body.append(el('p', '', site + ' · ' + count.toLocaleString()));
    footer.append(button(uiText('閉じる', 'Close'), 'button secondary', close));
  }

  return { icon: 'grid', title, open, supportsSelection: true };
}
