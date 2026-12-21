import { uiText } from '../lib/i18n';
import { type SidePanelSettings, normalizeSidePanelSettings, sidePanelCandidates } from '../lib/side-panel';
import { socialName, socialNetworks } from '../lib/social';
import { el } from './elements';

export const filterKey = 'truefav:side-panel:filters';
export const actionKey = 'truefav:side-panel:action';

export const panelModes = () => ({
  bookmarks: uiText('ブックマーク', 'Bookmarks'),
  social: uiText('SNS', 'Social posts'),
  all: uiText('すべて', 'All links'),
});

export function networkName(id: string) {
  return id === 'x' ? 'X' : id === 'facebook' ? 'Facebook' : socialName(id);
}

export const filterError = () =>
  uiText('サイドパネルの設定を保存できませんでした。', 'Couldn’t save side panel settings.');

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
  for (const [key, label] of Object.entries(panelModes())) mode.add(new Option(label, key));
  fields.onchange = (event) =>
    change(
      normalizeSidePanelSettings({
        mode: mode.value,
        network: event.target === mode ? undefined : network.value,
        tag: tag.value,
      }),
    );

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
    fill(tag, uiText('すべてのタグ', 'All tags'), settings.tag, choices.tags, (t) => '#' + t);
  }
  return { fields, update };
}
