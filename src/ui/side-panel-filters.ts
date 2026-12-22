import { uiText } from '../lib/i18n';
import {
  type SidePanelSettings,
  normalizeSidePanelSettings,
  panelTagLimit,
  panelTags,
  sidePanelCandidates,
} from '../lib/side-panel';
import { socialName, socialNetworks } from '../lib/social';
import { el } from './elements';

export { searchFilterKey as filterKey } from '../lib/quick-search';

export const panelModes = () => ({
  bookmarks: uiText('ブックマーク', 'Bookmarks'),
  social: uiText('SNS', 'Social posts'),
  all: uiText('すべて', 'All links'),
});

export function networkName(id: string) {
  return id === 'x' ? 'X' : id === 'facebook' ? 'Facebook' : socialName(id);
}

export const filterError = () =>
  uiText('サイドバーの設定を保存できませんでした。', 'Couldn’t save side panel settings.');

export function createPanelFilters(change: (settings: SidePanelSettings) => void, inPanel = false) {
  const fields = el('div', 'panel-fields');
  const field = (name: string, title: string) => {
    const label = el('label', '', title);
    const select = el('select');
    select.name = name;
    label.append(select);
    fields.append(label);
    return select;
  };
  const mode = field(
    'mode',
    inPanel ? uiText('表示するリンク', 'Links to show') : uiText('初期表示', 'Default view'),
  );
  const network = field('network', uiText('SNSの種類', 'Social site'));
  const tag = field('tag', uiText('マイタグ', 'Personal tag'));
  const addTag = field('addTag', uiText('タグを追加（すべて一致）', 'Add tag (match all)'));
  let selected: string[] = [];
  for (const [key, label] of Object.entries(panelModes())) mode.add(new Option(label, key));
  fields.onchange = (event) => {
    const target = event.target;
    let tags = selected;
    if (target === tag) tags = tag.value ? [tag.value, ...selected.slice(1)] : [];
    if (target === addTag && addTag.value) tags = [...selected, addTag.value];
    if (target instanceof HTMLSelectElement && target.name === 'additionalTag' && !target.value)
      tags = selected.filter((t) => t !== target.dataset.tag);
    change(
      normalizeSidePanelSettings({
        mode: mode.value,
        network: target === mode ? undefined : network.value,
        tags,
      }),
    );
  };

  function fill(
    select: HTMLSelectElement,
    empty: string,
    value: string | undefined,
    options: string[],
    label: (v: string) => string,
  ) {
    // 保存された条件に該当するカードが消えても、勝手に全件へ戻さない。
    const values = value && !options.includes(value) ? [value, ...options] : options;
    select.replaceChildren(new Option(empty, ''), ...values.map((v) => new Option(label(v), v)));
    select.value = value || '';
  }
  function update(
    settings: SidePanelSettings,
    choices: Pick<ReturnType<typeof sidePanelCandidates>, 'tags' | 'networks'>,
  ) {
    mode.value = settings.mode;
    network.parentElement!.hidden = settings.mode === 'bookmarks';
    // まだ1件も保存していないSNSも最初から指定できる。過去の連携先も残す。
    const networks = [...new Set(['x', ...socialNetworks, 'facebook', ...choices.networks])];
    fill(network, uiText('すべてのSNS', 'All social sites'), settings.network, networks, networkName);
    selected = panelTags(settings);
    const available = selected.length ? choices.tags.filter((t) => !selected.includes(t)) : choices.tags;
    fill(tag, uiText('すべてのタグ', 'All tags'), settings.tag, available, (t) => '#' + t);
    const canAdd = selected.length > 0 && selected.length < panelTagLimit && available.length > 0;
    addTag.parentElement!.hidden = !canAdd;
    if (canAdd) fill(addTag, uiText('タグを追加', 'Add a tag'), '', available, (t) => '#' + t);
    // サイドバーでは選択済みタグを検索欄の下に、初期表示の設定ではここに表示する。
    if (!inPanel) {
      fields.querySelectorAll('select[name=additionalTag]').forEach((el) => el.parentElement!.remove());
      for (const t of selected.slice(1)) {
        const extra = field('additionalTag', uiText('すべて一致', 'Match all tags'));
        extra.dataset.tag = t;
        fill(extra, uiText('タグを解除', 'Remove tag filter'), t, [], (v) => '#' + v);
        fields.insertBefore(extra.parentElement!, addTag.parentElement);
      }
    }
  }
  return { fields, update };
}
