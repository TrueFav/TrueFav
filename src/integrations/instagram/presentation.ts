import { uiText } from '../../lib/i18n';
import { instagramEmbed, instagramItem } from '../../lib/instagram';
import { postAuthor } from '../../lib/post-details';
import type { Bookmark } from '../../lib/types';
import { button, el, icon } from '../../ui/elements';
import type { PreviewActions, SitePresentation } from '../presentation/contract';

export const instagram: SitePresentation = {
  editorHelp: () =>
    uiText(
      '投稿者名とキャプションは検索と同期の対象です。再生画面に表示される内容はInstagramが提供します。',
      'Author and caption are searchable and synced. Instagram provides the embedded player.',
    ),
  authorHint(url) {
    const account = instagramItem(url)?.account;
    if (account) return '@' + account;
  },
  card(post) {
    const embed = instagramEmbed(post.url);
    if (!embed) return;
    return {
      sourceName: 'Instagram',
      hideTitle: post.title === new URL(post.url).hostname,
      afterTitle: (actions) => instagramPreview(post, embed, actions),
    };
  },
};

function instagramPreview(
  post: Bookmark,
  embed: NonNullable<ReturnType<typeof instagramEmbed>>,
  { demo: isDemo, showSample, dialog }: PreviewActions,
) {
  const label = embed.video ? uiText('リールを再生', 'Play reel') : uiText('投稿を表示', 'Show post');
  const open = button(
    label,
    'instagram-open',
    () => {
      if (isDemo && !post.id.startsWith('demo-')) return showSample();
      const modal = dialog(
        isDemo
          ? uiText('リールのサンプル', 'Sample reel')
          : embed.video
            ? uiText('Instagram リール', 'Instagram reel')
            : uiText('Instagram 投稿', 'Instagram post'),
        postAuthor(post),
      );
      modal.box.classList.add('instagram-dialog');

      if (isDemo) {
        const clip = el('video', 'instagram-sample');
        clip.controls = true;
        clip.playsInline = true;
        clip.muted = true;
        clip.autoplay = true;
        clip.loop = true;
        clip.src = './instagram-demo.mp4';
        modal.body.append(clip);
        if (post.text) modal.body.append(el('p', 'post-text', post.text));
        modal.footer.append(
          el(
            'span',
            'field-hint',
            uiText('サンプル動画を端末内で再生しています。', 'Playing the sample video locally.'),
          ),
          button(uiText('閉じる', 'Close'), 'button secondary small', modal.close),
        );
        return;
      }

      // 利用者が開いたときに初めて Instagram に接続する。
      // 再生と説明文の表示は iframe に任せ、拡張側からその中身を読まない。
      const frame = el('iframe', 'instagram-frame');
      frame.title = embed.video
        ? uiText('投稿者とキャプション付きのInstagramリール', 'Instagram reel with creator and caption')
        : uiText('キャプション付きのInstagram投稿', 'Instagram post with caption');
      frame.referrerPolicy = 'no-referrer';
      frame.allowFullscreen = true;
      frame.allow = 'fullscreen; picture-in-picture; encrypted-media';
      frame.setAttribute(
        'sandbox',
        'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
      );
      frame.src = embed.src;

      const external = el('a', 'button secondary small', uiText('Instagramで開く', 'Open on Instagram'));
      external.href = embed.url;
      external.target = '_blank';
      external.rel = 'noopener noreferrer';
      external.append(icon('external'));
      modal.body.append(frame);
      modal.footer.append(
        el(
          'span',
          'field-hint',
          uiText(
            '再生や表示ができない場合は元の投稿を開いてください。',
            'If the preview doesn’t load, open the original post.',
          ),
        ),
        external,
      );

      modal.box.addEventListener('close', () => frame.remove(), { once: true });
    },
    embed.video ? 'play' : 'image',
  );
  open.setAttribute('aria-haspopup', 'dialog');
  open.title = isDemo
    ? uiText('サンプル動画を見る', 'Watch sample video')
    : uiText(
        'Instagramからこの投稿とキャプションを読み込みます',
        'Load this post and its caption from Instagram',
      );
  open.append(icon('chevron'));
  return open;
}
