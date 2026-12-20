import { uiText } from '../lib/i18n';
import { webext } from '../lib/extension';
import { canLookUpCovers, forgetPhixivCovers, phixivSite } from './phixiv-lookup';
import { toast } from './dialogs';
import { button, el } from './elements';

// 画像を開くブラウザで決める。同期・バックアップ・AIの共有範囲とは独立。
export const phixivPreference = 'truefav-phixiv-covers';

export function phixivCoversEnabled(): boolean | undefined {
  try {
    const value = localStorage.getItem(phixivPreference);
    return value === null ? undefined : value === 'on';
  } catch {
    return false;
  }
}

async function setCovers(enabled: boolean, renderGrid: () => void) {
  if (enabled && canLookUpCovers()) {
    // ユーザー操作時にこのホストだけを要求し、拒否時は外部表示も有効にしない。
    const granted = await webext()
      .permissions.request(phixivSite)
      .catch(() => false);
    if (!granted) {
      toast(uiText('phixivへのアクセスが許可されませんでした。', 'Access to phixiv was not granted.'));
      return;
    }
  }
  try {
    localStorage.setItem(phixivPreference, enabled ? 'on' : 'off');
  } catch {
    toast(uiText('このブラウザでは設定を保存できません。', 'This browser can’t save this preference.'));
    return;
  }
  if (!enabled) forgetPhixivCovers();
  renderGrid();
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
        '拡張版ではwww.phixiv.netへのアクセス許可を求めます。画像の場所が不明な作品は、表示時に作品IDでphixivに直接問い合わせます。',
        'The extension asks for access to www.phixiv.net. If an image path is missing, it asks phixiv directly for that artwork ID when the card comes into view.',
      )
    : '');

export function phixivCoverSetting(renderGrid: () => void) {
  const row = el('label', 'setting-row');
  const wording = el('span');
  wording.append(el('strong', '', label()), el('small', '', detail()));
  const input = el('input', 'switch');
  input.type = 'checkbox';
  input.id = 'phixiv-covers';
  input.checked = phixivCoversEnabled() === true;
  input.onchange = async () => {
    input.disabled = true;
    await setCovers(input.checked, renderGrid);
    input.checked = phixivCoversEnabled() === true;
    input.disabled = false;
  };
  row.append(wording, input);
  return row;
}

export function createPhixivNotice(grid: HTMLElement, renderGrid: () => void) {
  const notice = el('section', 'phixiv-consent');
  notice.hidden = true;
  const actions = el('div');
  actions.append(
    button(uiText('phixivを使う', 'Use phixiv'), 'button primary small', () => setCovers(true, renderGrid)),
    button(uiText('今の表示を続ける', 'Keep current previews'), 'button secondary small', () =>
      setCovers(false, renderGrid),
    ),
  );
  notice.append(
    el('strong', '', uiText('pixivの表紙を切り抜かずに表示しますか？', 'Show uncropped pixiv covers?')),
    el('p', '', detail()),
    actions,
  );
  function update() {
    notice.hidden = phixivCoversEnabled() !== undefined || !grid.querySelector('[data-phixiv-cover]');
  }
  return { notice, update };
}
