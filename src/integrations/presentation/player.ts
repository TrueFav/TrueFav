import { uiText } from '../../lib/i18n';
import type { dialog } from '../../ui/dialogs';
import { el, icon } from '../../ui/elements';
import { watchPlayerFailure } from '../../ui/embed-frame';
import { embedText } from '../../ui/embed-text';

// 押すまでは iframe を作らない。再生も説明文も提供元が表示し、外部の HTML やスクリプトは取り込まない。
export function appendPlayer(
  modal: ReturnType<typeof dialog>,
  network: 'instagram' | 'tiktok',
  embed: { src: string; url: string },
  title: string,
  externalLabel: string,
) {
  const frame = el('iframe', 'player-frame ' + network + '-frame');
  frame.title = title;
  frame.referrerPolicy = 'no-referrer';
  frame.allowFullscreen = true;
  frame.allow = 'fullscreen; picture-in-picture; encrypted-media';
  frame.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
  );
  frame.src = embed.src;

  const external = el('a', 'button secondary small', externalLabel);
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
  const cancel = new AbortController();
  watchPlayerFailure(network, frame, cancel.signal, () => {
    frame.remove();
    const status = el('span', 'embed-status', embedText('failed', { network }));
    status.role = 'status';
    modal.footer.replaceChildren(status, external);
  });
  modal.box.addEventListener(
    'close',
    () => {
      cancel.abort();
      frame.remove();
    },
    { once: true },
  );
}
