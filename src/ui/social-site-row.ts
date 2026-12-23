import { socialDescriptions } from '../integrations/capture-descriptions';
import { getCaptureActions, setCaptureActions, updateSettings } from '../lib/client';
import { uiText } from '../lib/i18n';
import {
  captureActions,
  socialInfo,
  supportedActions,
  type CaptureService,
  type SocialAction,
} from '../lib/social';
import { diagnoseSocialSite } from '../lib/social-diagnostics';
import { setSocialSite } from '../lib/social-sites';
import { action, toast } from './dialogs';
import { el } from './elements';
import { isDemo, library } from './library-state';
import { showSocialStatus } from './social-diagnostics';
import { siteLabel, siteTerms } from './social-options';

// デモで切り替えた連携先や操作は、ページを再読み込みするまで保持する。
const demoSites = new Map<string, boolean>();
const demoActions = new Map<string, SocialAction[]>();

function siteDescription(network: CaptureService, origin: string) {
  const description = el('p', 'social-description', socialDescriptions[network]());
  const terms = siteTerms(network, origin);
  if (terms) description.append(el('br'), terms);
  return description;
}

interface SiteOptions {
  diagnostics: boolean;
  newlyConnected: boolean;
  connected(origin: string): Promise<boolean>;
}

// サイトごとにスイッチ、操作の選択、診断の状態を持つ。別のサーバーの非同期処理とは共有しない。
export function socialSiteRow(
  network: CaptureService,
  origin: string,
  { diagnostics, newlyConnected, connected }: SiteOptions,
) {
  const { labels } = socialInfo[network];
  const name = siteLabel(network, origin, 'settings');

  const row = el('div', 'social-site');
  const heading = el('label', 'setting-row');
  const input = el('input', 'switch');
  input.type = 'checkbox';
  input.disabled = true;
  input.setAttribute('aria-label', name + uiText('と連携', ' integration'));

  // 連携先ごとに、保存のきっかけにする操作を選べるようにする。
  const choices = el('div', 'social-actions');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', name + uiText('で保存のきっかけにする操作', ' save actions'));
  const boxes = new Map<SocialAction, HTMLInputElement>();
  const hint = el(
    'small',
    'social-no-actions',
    uiText('保存する操作が選ばれていません。', 'No save actions selected.'),
  );
  if (diagnostics) {
    hint.className = 'social-site-status';
    showSocialStatus(hint, 'checking');
  }

  for (const key of supportedActions(network)) {
    const option = el('label', 'social-action');
    const box = el('input');
    box.type = 'checkbox';
    box.disabled = true;
    box.setAttribute('aria-label', name + uiText('の', ' · ') + labels[key]);
    boxes.set(key, box);
    box.addEventListener('change', () => void action(() => saveActions(box)));
    option.append(box, el('span', '', labels[key]));
    choices.append(option);
  }

  input.addEventListener('change', () => void action(toggleSite));
  heading.append(el('strong', '', name), input);
  row.append(heading, siteDescription(network, origin), choices, hint);

  let revision = 0;
  let failedEnable = false;
  const selectedActions = () => [...boxes].filter(([, box]) => box.checked).map(([key]) => key);

  // 設定を読み終えるまでは操作を受け付けず、以前の選択を保護する。
  void action(loadSettings);
  return { row, input, check: () => updateHint('manual') };

  async function loadSettings() {
    try {
      const [enabled, selected] = isDemo
        ? [
            demoSites.get(origin) ?? (network === 'x' && library.settings.captureEnabled),
            demoActions.get(origin) ?? captureActions(network),
          ]
        : await Promise.all([
            network === 'x' ? library.settings.captureEnabled : newlyConnected || connected(origin),
            getCaptureActions(network, origin),
          ]);

      input.checked = enabled;
      input.disabled = false;
      for (const [key, box] of boxes) {
        box.checked = selected.includes(key);
        box.disabled = false;
      }
      void updateHint(newlyConnected ? 'changed' : 'load');
    } catch (error) {
      if (diagnostics) showSocialStatus(hint, 'unknown');
      throw error;
    }
  }

  async function saveActions(box: HTMLInputElement) {
    const selected = selectedActions();
    // 選択内容をまとめて保存する間は、同じサイトのほかの操作も変更できないようにする。
    for (const other of boxes.values()) other.disabled = true;
    try {
      if (isDemo) demoActions.set(origin, selected);
      else await setCaptureActions(network, origin, selected);
      toast(
        isDemo
          ? uiText('デモの設定を変更しました', 'Demo settings changed')
          : name + uiText('の保存設定を変更しました', ' preferences updated'),
      );
    } catch (error) {
      box.checked = !box.checked;
      throw error;
    } finally {
      for (const other of boxes.values()) other.disabled = false;
      void updateHint('changed');
    }
  }

  // Xの連携は共通設定で切り替える。ほかのサービスはサイトごとに登録・解除する。
  async function toggleSite() {
    input.disabled = true;
    const enabled = input.checked;
    failedEnable = false;
    try {
      if (isDemo) demoSites.set(origin, enabled);
      else if (network === 'x') library.settings = await updateSettings({ captureEnabled: enabled });
      else await setSocialSite(origin, enabled, network);
      toast(
        isDemo
          ? uiText('デモの設定を変更しました', 'Demo settings changed')
          : name +
              (enabled
                ? uiText('の連携を開始しました', ' enabled')
                : uiText('の連携を停止しました', ' disabled')),
      );
    } catch (error) {
      input.checked = !enabled;
      failedEnable = enabled && network !== 'x';
      throw error;
    } finally {
      input.disabled = false;
      void updateHint('changed');
    }
  }

  async function updateHint(reason: 'load' | 'changed' | 'manual') {
    const actions = selectedActions();
    if (!diagnostics) {
      hint.hidden = !input.checked || actions.length > 0;
      return;
    }
    if (input.disabled || [...boxes.values()].some((box) => box.disabled)) return;
    const current = ++revision;
    showSocialStatus(hint, 'checking');
    // すでに開いているタブで新しい設定の受信または監視の開始を待つ。
    if (reason === 'changed' && input.checked && actions.length) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (current !== revision) return;
    }
    const state = await diagnoseSocialSite(
      { origin, network, enabled: input.checked, actions },
      failedEnable,
      reason === 'manual',
    );
    if (current === revision) showSocialStatus(hint, state);
  }
}
