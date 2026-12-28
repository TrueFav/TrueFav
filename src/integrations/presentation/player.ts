import { uiText } from '../../lib/i18n';
import type { dialog } from '../../ui/dialogs';
import { button, el, icon } from '../../ui/elements';
import { playerPolicy } from '../embeds/registry';
import { mountPlayer } from '../../ui/player-load';

// 押すまでは iframe を作らない。再生も説明文も提供元が表示し、外部の HTML やスクリプトは取り込まない。
export function appendPlayer(
  modal: ReturnType<typeof dialog>,
  network: 'instagram' | 'tiktok',
  embed: { src: string; url: string },
  title: string,
  externalLabel: string,
) {
  function makeFrame() {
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
    return frame;
  }

  const external = el('a', 'button secondary small', externalLabel);
  external.href = embed.url;
  external.target = '_blank';
  external.rel = 'noopener noreferrer';
  external.append(icon('external'));
  const hint = el(
    'span',
    'field-hint',
    uiText(
      '再生や表示ができない場合は元の投稿を開いてください。',
      'If the preview doesn’t load, open the original post.',
    ),
  );
  let cancel: AbortController | undefined;
  const policy = playerPolicy(network);
  function load() {
    cancel?.abort();
    cancel = new AbortController();
    const frame = makeFrame();
    modal.footer.replaceChildren(hint, external);
    const attach = () => modal.body.replaceChildren(frame);
    if (!policy) return attach();
    const status = el('span', 'embed-status', policy.text('waiting'));
    status.role = 'status';
    modal.body.replaceChildren(status);
    const retry = button(policy.text('retry'), 'button secondary embed-retry', load);
    void mountPlayer(policy, frame, {
      signal: cancel.signal,
      manual: true,
      active: () => modal.box.open && modal.box.isConnected,
      attach,
      warning(message) {
        status.textContent = message ?? '';
        if (message) modal.footer.replaceChildren(status, retry, external);
        else modal.footer.replaceChildren(hint, external);
      },
      failed(message) {
        status.textContent = message;
        modal.body.replaceChildren(status);
        modal.footer.replaceChildren(retry, external);
      },
    });
  }
  load();
  modal.box.addEventListener(
    'close',
    () => {
      cancel?.abort();
      modal.body.replaceChildren();
    },
    { once: true },
  );
}
