import { uiText } from '../lib/i18n';
import { authorProfile } from '../lib/post-details';
import { youtubeVideoId } from '../lib/social';
import type { Reviewable } from '../lib/types';
import { youtubeChannelUrl, youtubeNameLink } from '../lib/youtube';
import { el } from './elements';

// 投稿者名は自由に編集できる。チャンネルは動画との組み合わせを確認してから別に保存する。
export function channelEditor(author: HTMLInputElement, post?: Reviewable) {
  const element = el('div', 'tf-channel');
  const label = el('label', 'bookmark-field', uiText('YouTubeのチャンネル', 'YouTube channel'));
  const input = el('input', 'text-input');
  input.name = 'youtubeChannel';
  input.placeholder = uiText('チャンネルURLまたは @ハンドル', 'Channel URL or @handle');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = 8192;
  label.append(input);

  const preview = el('div', 'tf-author-status');
  preview.setAttribute('role', 'status');
  const confirm = el('label', 'tf-channel-confirm');
  const check = el('input');
  check.type = 'checkbox';
  check.autocomplete = 'off';
  confirm.append(
    check,
    uiText('この動画の投稿者であることを確認しました', 'I confirmed this channel posted the video'),
  );
  element.append(label, preview, confirm);

  const saved = post?.kind === 'bookmark' ? post.youtubeChannel : undefined;
  const previous = post && authorProfile(post);
  const proposed = post?.review?.youtubeChannel;
  let explicit = !!proposed;
  let cleared = false;
  let historyName: string | undefined;
  let video: string | undefined;
  let candidate: string | undefined;

  function update() {
    const value = input.value.trim();
    const url = value ? youtubeChannelUrl(value) : '';
    if (url !== candidate) check.checked = false;
    candidate = url;
    const invalid = url === undefined && explicit;
    const changed = explicit && !!url && (url !== saved || !!proposed);
    const error = invalid
      ? uiText(
          'YouTubeのチャンネルURLまたは@ハンドルを確認してください。',
          'Check the YouTube channel URL or @handle.',
        )
      : '';
    input.setCustomValidity(error);
    input.setAttribute('aria-invalid', String(invalid));
    check.required = changed;
    confirm.hidden = !changed;
    preview.replaceChildren();
    if (error) preview.textContent = error;
    else if (changed) {
      if (previous && previous !== url)
        preview.append(el('div', '', uiText('登録済み　{0}', 'Currently saved · {0}', previous)));
      preview.append(el('div', '', 'youtu.be/' + video + ' → ' + url));
    } else if (previous && !value)
      preview.textContent = uiText(
        '保存するとチャンネルのリンクを外します。',
        'Saving will remove the channel link.',
      );
  }

  function select(value: string, selected = true) {
    explicit = selected;
    input.value = value;
    update();
  }

  // 動画を替えても投稿者欄には履歴の表示名が残る。手入力で変更するまでリンクを推測しない。
  function nameLink() {
    const name = author.value.trim();
    if (name !== historyName) historyName = undefined;
    return historyName ? '' : (youtubeNameLink(name) ?? '');
  }

  // URL追加中に別の動画へ変更した場合、前の動画の候補や確認を引き継がない。
  function setVideo(href: string) {
    const id = youtubeVideoId(href);
    element.hidden = !id;
    input.disabled = check.disabled = !id;
    if (id === video) return;
    video = id;
    check.checked = false;
    select(id && !cleared ? (proposed ?? saved ?? nameLink()) : '', !!proposed || cleared);
  }

  input.addEventListener('input', () => {
    explicit = true;
    cleared = !input.value.trim();
    update();
  });
  // 旧カードの投稿者欄だけから作ったリンクは、名前を変えた後の表示にも合わせる。
  // チャンネル欄を直接編集した場合や登録済みの場合は、表示名から独立させる。
  author.addEventListener('input', () => {
    if (!video || explicit || saved !== undefined) return;
    select(nameLink(), false);
  });
  setVideo(post?.url ?? '');
  return {
    element,
    setVideo,
    // 「名前だけ」で選んだ @ 表示名を別のチャンネルのリンクにしない。
    fromHistory(name: string, channel?: string) {
      if (name) historyName = youtubeNameLink(name) ? name : undefined;
      if (!video) return;
      if (channel) {
        cleared = false;
        select(channel);
      } else if (!explicit && saved === undefined && historyName && previous) select(previous);
    },
    valid() {
      if (!video) return true;
      update();
      return input.reportValidity() && check.reportValidity();
    },
    change() {
      if (!video || (!explicit && !historyName) || candidate === saved) return;
      return candidate;
    },
  };
}
