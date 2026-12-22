import { uiText } from '../../lib/i18n';
import { el } from '../../ui/elements';

const label = () => uiText('pixivの画像閲覧用リンクを提供する', 'Give AI links to view pixiv artwork');

export const fieldLabel = () => uiText('画像閲覧用リンク（phixiv）', 'Viewing link (phixiv)');

export const notice = () =>
  uiText(
    '元のURLに加えて、AIに閲覧用リンクを渡します。AIが開くと外部サービスのphixivに作品IDが伝わります。TrueFavはこのリンクから画像を取得しません。AIによっては画像が一部しか表示されなかったり、開けなかったりします。',
    'AI gets a viewing link alongside the original URL. If AI opens it, the external service phixiv receives the artwork ID. TrueFav does not fetch the image from this link. Some AI apps may see only part of the image or none at all.',
  );

export const unsupported = () =>
  uiText(
    'このサーバーではphixivへのリンクに対応しているか確認できません。画像閲覧用リンクをオフにするか、接続先を確認してください。',
    'Could not verify support for phixiv links. Turn off pixiv viewing links or check the server.',
  );

// 表紙の許可とは独立。既存ファイルの表示時だけ以前の選択を読み、共有の開始ごとに選び直す。
export function addViewingOption(
  options: HTMLElement,
  hints: HTMLElement,
  kind: 'mcp' | 'remote',
  state?: { phixiv?: true },
) {
  const input = el('input');
  input.type = 'checkbox';
  input.id = kind + '-phixiv';
  input.autocomplete = 'off';
  input.checked = state?.phixiv === true;
  input.disabled = !!state;
  const row = el('label');
  row.append(input, el('span', '', label()));
  const hint = el('p', 'field-hint', notice());
  hint.id = input.id + '-hint';
  input.setAttribute('aria-describedby', hint.id);
  options.append(row);
  hints.append(hint);
  return () => (input.checked ? { phixiv: true as const } : undefined);
}
