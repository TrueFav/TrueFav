import type { ArtworkCovers } from '../artwork';
import { phixivCoverUrl } from './urls';
import { uiText } from '../../lib/i18n';
import { webext } from '../../lib/extension';
import { phixivLink } from '../../lib/phixiv';
import {
  canLookUpCovers,
  type LookupFailure,
  forgetPhixivCovers,
  lookupOnDisplay,
  phixivAccess,
  phixivSite,
  releasePhixivCovers,
} from './lookup';
import { el } from '../../ui/elements';

// 画像を開くブラウザで決める。同期・バックアップ・AIの共有範囲とは独立。
const phixivPreference = 'truefav-phixiv-covers';
let failedImages = new Set<string>();
let revision = 0;
let requesting = false;
let retryVisible: (() => Promise<void>) | undefined;

function clearCovers() {
  revision++;
  // 前の画像のタイマーが再試行後の失敗記録に触れないようにする。
  failedImages = new Set();
  forgetPhixivCovers();
}

export function phixivCoversEnabled(): boolean {
  try {
    const value = localStorage.getItem(phixivPreference);
    return value === 'on';
  } catch {
    return false;
  }
}

async function setCovers(
  enabled: boolean,
  renderGrid: () => void,
  toast: (message: string) => void,
  retry = false,
) {
  if (requesting || (retry && !phixivCoversEnabled())) return;
  if (enabled && canLookUpCovers()) {
    // ユーザー操作時にこのホストだけを要求し、拒否時は外部表示も有効にしない。
    requesting = true;
    try {
      if (!(await webext().permissions.request(phixivSite))) {
        toast(uiText('phixivへのアクセスが許可されませんでした。', 'Access to phixiv was not granted.'));
        return;
      }
    } catch {
      toast(unchecked());
      return;
    } finally {
      requesting = false;
    }
  }
  if (retry) {
    // 許可ダイアログの表示中に別タブでオフにされた設定を戻さない。
    if (!phixivCoversEnabled()) return;
  } else {
    try {
      localStorage.setItem(phixivPreference, enabled ? 'on' : 'off');
    } catch {
      toast(uiText('このブラウザでは設定を保存できません。', 'This browser can’t save this preference.'));
      return;
    }
  }
  clearCovers();
  renderGrid();
}

const unchecked = () =>
  uiText('phixivへのアクセス許可を確認できませんでした。', 'Couldn’t check access to phixiv.');
const denied = () =>
  uiText(
    '表紙の表示はオンですが、phixivへのアクセス許可がありません。',
    'Covers are on, but access to phixiv is missing.',
  );
const retryLabel = () => uiText('許可を確認して再試行', 'Check access and retry');

function retryButton() {
  const retry = el('button', 'button secondary small phixiv-retry', retryLabel());
  retry.type = 'button';
  retry.onclick = async () => {
    retry.disabled = true;
    try {
      await retryVisible?.();
    } finally {
      retry.disabled = false;
    }
  };
  return retry;
}

const label = () => uiText('pixivの表紙をphixivで表示', 'Show pixiv covers via phixiv');
const detail = () =>
  uiText(
    'このブラウザで、保存済みの作品も新しい作品も、画像の場所が分かれば1枚目を切り抜かずに表示します。読み込み時に外部サービスのphixivに作品ID、画像のパス、IPアドレスが伝わります。手動で選んだ表紙や非表示の設定は変わりません。',
    'Show the full first image for existing and new works when its path is available. Loading it shares the artwork ID, image path and your IP address with the external service phixiv. This applies only in this browser and keeps custom and hidden covers.',
  ) +
  (canLookUpCovers()
    ? ' ' +
      uiText(
        '拡張版ではwww.phixiv.netへのアクセス許可を求めます。画像の場所が不明な作品や保存済みの場所で読み込めない作品は、表示時に作品IDでphixivに直接問い合わせます。',
        'The extension asks for access to www.phixiv.net. If the image path is missing or no longer works, it asks phixiv directly for that artwork ID when the card comes into view.',
      )
    : ' ' +
      uiText(
        'Web版では作品URLだけでは1枚目の画像を取得できません。画像の場所が不明なときはカードの「phixivで開く」から確認できます。',
        'The web app needs an image path in addition to the artwork URL. If the path is missing, use “Open on phixiv” on the card.',
      ));

export function phixivCoverHelp(
  url: string,
  missing: boolean,
  choose?: () => HTMLElement,
  failure?: LookupFailure,
) {
  const { phixivUrl } = phixivLink(url, true);
  const note = el('div', 'phixiv-cover-help');
  note.append(
    el(
      'span',
      '',
      failure === 'permission'
        ? denied()
        : failure === 'unchecked'
          ? unchecked()
          : failure === 'timeout'
            ? uiText(
                'phixivの応答がタイムアウトしました。時間をおいて一覧を再読み込みしてください。',
                'phixiv timed out. Reload the library later.',
              )
            : missing
              ? uiText(
                  '1枚目の画像情報がないため、プレビューが切れる場合があります。',
                  'The first image path is missing. The preview may be cropped.',
                )
              : uiText(
                  'phixivから1枚目を読み込めませんでした。プレビューが切れる場合があります。',
                  'Couldn’t load the first image from phixiv. The preview may be cropped.',
                ),
    ),
  );
  // 再描画される一覧にだけ再試行を出す。関連カードのプレビューは読み取り専用。
  if (choose && retryVisible) note.append(retryButton());
  if (phixivUrl) {
    const open = el('a', '', uiText('phixivで開く', 'Open on phixiv'));
    open.href = phixivUrl;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.referrerPolicy = 'no-referrer';
    note.append(open);
  }
  if (choose) note.append(choose());
  return note;
}

export function phixivCoverSetting(renderGrid: () => void, toast: (message: string) => void) {
  const row = el('label', 'setting-row');
  const wording = el('span');
  wording.append(
    el('strong', '', label()),
    el('small', '', detail()),
    el(
      'small',
      '',
      uiText(
        '任意のプラグインです。AIに閲覧用リンクを渡す設定は「AI連携」で個別に選べます。',
        'Optional plugin. Choose separately in AI integration whether to share viewing links.',
      ),
    ),
  );
  const input = el('input', 'switch');
  input.type = 'checkbox';
  input.id = 'phixiv-covers';
  input.autocomplete = 'off';
  input.checked = phixivCoversEnabled();
  input.onchange = async () => {
    input.disabled = true;
    await setCovers(input.checked, renderGrid, toast);
    input.checked = phixivCoversEnabled();
    input.disabled = false;
    input.dispatchEvent(new Event('phixiv-status'));
  };
  row.append(wording, input);
  if (!canLookUpCovers()) return row;

  const group = el('div');
  const tools = el('div', 'phixiv-tools');
  const status = el('span');
  status.setAttribute('role', 'status');
  tools.append(status, retryButton());
  group.append(row, tools);
  let version = 0;
  async function updateStatus() {
    if (!canLookUpCovers()) return;
    const check = ++version;
    tools.hidden = !phixivCoversEnabled();
    if (tools.hidden) return;
    const access = await phixivAccess();
    if (version !== check) return;
    status.textContent =
      access === 'permission'
        ? denied()
        : access === 'unchecked'
          ? unchecked()
          : document.querySelector('.post-grid .phixiv-cover-help')
            ? uiText(
                'アクセスは許可されていますが、読み込めなかった表紙があります。',
                'Access is granted, but some covers failed to load.',
              )
            : uiText('phixivへのアクセスは許可されています。', 'Access to phixiv is granted.');
  }
  input.addEventListener('phixiv-status', updateStatus);
  void updateStatus();
  return group;
}

function updateSetting() {
  const input = document.querySelector<HTMLInputElement>('#phixiv-covers');
  if (input) {
    input.checked = phixivCoversEnabled();
    input.dispatchEvent(new Event('phixiv-status'));
  }
}

export const covers: ArtworkCovers = {
  revision: () => revision,
  setting: phixivCoverSetting,
  watch(grid, renderGrid, toast) {
    function refresh() {
      clearCovers();
      if (grid.isConnected) renderGrid();
      updateSetting();
    }
    if (canLookUpCovers()) {
      retryVisible = async () => {
        await setCovers(true, renderGrid, toast, true);
        updateSetting();
      };
      const permissions = webext().permissions;
      const changed = (change: chrome.permissions.Permissions) => {
        if (requesting || !phixivCoversEnabled()) return;
        if (
          change.origins?.some(
            (origin) =>
              /^(https|\*):\/\/(www|\*)\.phixiv\.net\/\*$/.test(origin) ||
              origin === '<all_urls>' ||
              /^(https|\*):\/\/\*\/\*$/.test(origin),
          )
        )
          refresh();
      };
      permissions?.onRemoved?.addListener(changed);
      permissions?.onAdded?.addListener(changed);
    }
    window.addEventListener('storage', (event) => {
      if (event.key !== phixivPreference && event.key !== null) return;
      refresh();
    });
  },
  preview(id, url, previewUrl, source, choose) {
    if (!phixivCoversEnabled()) return;
    const first = phixivCoverUrl(id, previewUrl, source);
    const missing = !first;
    const extension = canLookUpCovers();
    let failure: LookupFailure | undefined;
    function lookup(frame: HTMLElement, show: (image?: string) => void, known?: string) {
      lookupOnDisplay(
        frame,
        id,
        phixivCoversEnabled,
        (image, reason) => {
          failure = reason;
          show(image);
        },
        known,
      );
    }
    return {
      failedImages,
      resolve(frame, show) {
        // パスが既知でも画面外の画像にはまだURLを渡さず、表示直前に同意を再確認する。
        lookup(frame, show, first);
      },
      // 古い日時を含むパスが失効した場合だけ、表示中に現在の候補を1回確認する。
      recover:
        first && extension
          ? (frame, show) => {
              lookup(frame, (image) => show(image === first ? undefined : image));
            }
          : undefined,
      fallback(src) {
        if (!phixivCoversEnabled()) return;
        if (!src || src.startsWith('https://embed.pixiv.net/') || src.startsWith('https://i.pximg.net/c/')) {
          if (extension && document.getElementById('phixiv-covers')) queueMicrotask(updateSetting);
          return phixivCoverHelp(url, missing && !extension, choose, failure);
        }
      },
    };
  },
  release: releasePhixivCovers,
};
