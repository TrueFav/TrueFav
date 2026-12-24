import { webext } from '../lib/extension';
import { currentLanguage, uiText } from '../lib/i18n';
import { detailVisit, type PanelVisit } from '../lib/library-visit';
import { detailLabel } from '../lib/card-detail-labels';
import { savedPanelLink } from '../lib/side-panel';
import type { Favorite } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { button, el, icon } from './elements';

export function createPanelCapture(
  status: HTMLElement,
  records: () => Favorite[],
  reload: () => Promise<void>,
) {
  const api = webext();
  const saved = el('section', 'panel-current');
  const unavailable = () =>
    uiText(
      'このページを右クリックしてTrueFavから保存してください。アイコンでパネルを開く設定なら、ツールバーのTrueFavを押してからもう一度保存できます。',
      'To save this page, right-click it and choose TrueFav, or click the TrueFav toolbar icon with the panel shortcut enabled.',
    );
  const failed = () => uiText('このページを保存できませんでした。', 'Couldn’t save this page.');
  const already = () => uiText('保存済み', 'Already saved.');
  const save = button(
    uiText('このページを保存', 'Save this page'),
    'panel-save',
    () => void capture(),
    'plus',
  );
  saved.hidden = true;

  async function visit(target: PanelVisit) {
    const result = await api.runtime
      .sendMessage({ type: 'truefav:side-panel:visit', ...target })
      .catch(() => false);
    if (result !== 'opened')
      status.textContent =
        result === 'busy'
          ? uiText(
              '一覧の編集中の画面を閉じて再試行してください。',
              'Close the editor in the library and try again.',
            )
          : uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
  }
  function openCard(item: Favorite) {
    return button(
      uiText('カードを編集', 'Edit card'),
      'panel-edit',
      () => void visit({ kind: 'edit', id: item.id }),
      'edit',
    );
  }

  let check = 0;
  let shown: Favorite | undefined;
  function showCurrent(item?: Favorite) {
    if (shown === item) return;
    shown = item;
    saved.hidden = !item;
    save.hidden = !!item;
    saved.replaceChildren();
    if (!item) return;
    const head = el('strong');
    head.append(
      icon('check'),
      already(),
      el('small', '', new Date(item.savedAt).toLocaleDateString(currentLanguage())),
    );
    const actions = el('div', 'current-actions');
    actions.append(
      button(detailLabel.details(), 'panel-detail', () => void visit(detailVisit(item)), 'file'),
      openCard(item),
      button(uiText('タグを編集', 'Edit tags'), '', () => void visit({ kind: 'tags', id: item.id }), 'tag'),
    );
    saved.append(head);
    if (item.tags.length) saved.append(el('div', 'current-tags', item.tags.map((t) => '#' + t).join(' ')));
    if (item.memo) saved.append(el('p', 'current-memo', item.memo));
    saved.append(actions);
  }
  // activeTab等でURLが読める間だけ照合する。閲覧履歴を保存せず、タブ切替前の結果も使わない。
  async function activeTab() {
    // 保存対象はサイドバー自身の親タブだけ。
    const tab = await api.tabs.getCurrent();
    return tab?.id != null && tab.active && !tab.incognito && safeUrl(tab.url) ? tab : undefined;
  }
  async function syncCurrent() {
    const generation = ++check;
    const tab = await activeTab().catch(() => undefined);
    if (generation === check) showCurrent(tab?.url ? savedPanelLink(records(), tab.url) : undefined);
  }
  api.tabs.onActivated.addListener(() => {
    showCurrent();
    void syncCurrent();
  });
  api.tabs.onUpdated.addListener((_, change, tab) => {
    if (tab.active && (change.status || change.url)) void syncCurrent();
  });
  addEventListener('focus', () => void syncCurrent());
  document.addEventListener('visibilitychange', () => void syncCurrent());

  let request = 0;
  let release: (() => void) | undefined;
  function retry(text: string) {
    status.replaceChildren(
      text,
      button(uiText('再試行', 'Try again'), '', () => void capture(), 'refresh'),
    );
  }
  async function capture() {
    const number = ++request;
    release?.();
    save.disabled = true;
    status.textContent = '';
    try {
      const tab = await activeTab();
      if (!tab?.url) {
        status.textContent = unavailable();
        return;
      }
      const url = tab.url;
      const requestId = crypto.randomUUID();
      const channel = new BroadcastChannel('truefav:review:' + requestId);
      let responded = false;
      const stop = () => {
        clearTimeout(timeout);
        channel.close();
        if (release === stop) release = undefined;
      };
      const timeout = setTimeout(
        () => {
          stop();
          if (number === request)
            status.textContent = uiText(
              '保存結果を一覧で確認してください。',
              'Check the library for the save result.',
            );
        },
        15 * 60 * 1000,
      );
      release = stop;
      async function complete(result: string, id?: string) {
        stop();
        await reload();
        if (number !== request) return;
        const item = id ? records().find((p) => p.id === id) : savedPanelLink(records(), url);
        const message =
          result === 'duplicate'
            ? already()
            : result === 'link-only'
              ? uiText('リンクだけを保存しました。', 'Only the link was saved.')
              : result === 'social'
                ? uiText('SNSに保存しました。', 'Saved to social posts.')
                : uiText('リンクを保存しました。', 'Link saved.');
        status.replaceChildren(message);
        if (result !== 'duplicate') status.append(' ', uiText('保存先はメインです。', 'Destination: Main.'));
        if (item && !document.querySelector('.panel-row[data-id="' + CSS.escape(item.id) + '"]'))
          status.append(' ', uiText('現在の表示範囲外です。', 'Outside the current view.'));
        if (item) status.append(openCard(item));
      }
      channel.onmessage = ({ data }) => {
        if (request !== number) return;
        responded = true;
        if (data?.status === 'saved') void complete('saved', data.id);
        else if (data?.status === 'profile-review') {
          stop();
          status.textContent = uiText(
            'TrueFavで保存先と内容を確認してください。',
            'Review the destination and item in TrueFav.',
          );
        } else if (data?.status === 'cancelled') {
          stop();
          status.textContent = uiText('保存をキャンセルしました。', 'Save cancelled.');
        } else status.textContent = failed();
      };
      const result = await api.runtime.sendMessage({
        type: 'truefav:side-panel:save',
        tabId: tab.id,
        windowId: tab.windowId,
        url,
        requestId,
        destination: '',
      });
      if (responded || request !== number) return;
      if (result === 'review') {
        status.textContent = uiText(
          '確認画面で保存を完了してください。',
          'Check the confirmation window to finish saving.',
        );
        return;
      }
      stop();
      if (['saved', 'link-only', 'social', 'duplicate'].includes(result)) await complete(result);
      else if (result === 'profile-saved')
        status.textContent = uiText('追加プロファイルに保存しました。', 'Saved to an additional profile.');
      else if (result === 'unavailable') status.textContent = unavailable();
      else if (result === 'trash')
        status.textContent = uiText(
          'このURLはゴミ箱にあります。復元してから保存してください。',
          'This URL is in the trash. Restore it before saving.',
        );
      else retry(failed());
    } catch {
      if (number === request) {
        release?.();
        retry(failed());
      }
    } finally {
      if (number === request) save.disabled = false;
    }
  }
  return { save, saved, syncCurrent, visit };
}
