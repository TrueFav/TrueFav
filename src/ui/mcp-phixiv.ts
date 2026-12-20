import { uiText } from '../lib/i18n';
import { el } from './elements';

export const phixivLabel = () =>
  uiText('pixivの画像閲覧用リンクを提供する', 'Give AI links to view pixiv artwork');

export const phixivNotice = () =>
  uiText(
    '元のURLに加えて、AIに閲覧用リンクを渡します。AIが開くと外部サービスのphixivに作品IDが伝わります。TrueFavはこのリンクから画像を取得しません。AIによっては画像が一部しか表示されなかったり、開けなかったりします。',
    'AI gets a viewing link alongside the original URL. If AI opens it, the external service phixiv receives the artwork ID. TrueFav does not fetch the image from this link. Some AI apps may see only part of the image or none at all.',
  );

export function phixivHint(input: HTMLInputElement) {
  const hint = el('p', 'field-hint', phixivNotice());
  hint.id = input.id + '-hint';
  input.setAttribute('aria-describedby', hint.id);
  return hint;
}
