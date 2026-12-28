import { resolveEmbed } from '../integrations/embeds';
import type { EmbedTarget } from '../integrations/embeds/contract';
import type { detailPreference } from '../lib/embed-preference';
import { dialog } from './dialogs';
import { button, el } from './elements';
import { playerPolicy } from '../integrations/embeds/registry';
import { mountPlayer } from './player-load';
import { embedLabel, embedText } from './embed-text';

type Surface = Parameters<typeof resolveEmbed>[1];
type Preference = ReturnType<typeof detailPreference>;

export function embedLink(label: string, href: string) {
  const link = el('a', 'embed-link', label);
  link.href = href;
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  return link;
}

export function xEmbedNotice(target: EmbedTarget) {
  return el('p', 'embed-notice', embedText('notice', target));
}

// 説明は接続の前にも後にも読める。ここからは埋め込み先に接続しない。
export function embedInfoButton(target: EmbedTarget, surface: Surface) {
  const text = (key: Parameters<typeof embedText>[0]) => embedText(key, target);
  const info = button('i', 'embed-info', () => {
    const { body, box, footer } = dialog(text('info'), undefined, { stack: true });
    box.classList.add('embed-dialog', 'embed-info-dialog');
    body.append(el('p', '', text('details')));
    if (target.network === 'x') {
      body.append(
        el('p', '', text('ads')),
        embedLink(text('privacy'), 'https://help.x.com/en/x-for-websites-ads-info-and-privacy'),
        embedLink(
          text('optOut'),
          'https://help.x.com/en/safety-and-security/privacy-controls-for-tailored-ads',
        ),
      );
    }
    if (target.network === 'bluesky') body.append(el('p', '', text('lookup')));
    if (surface === 'android' && target.network === 'youtube') body.append(el('p', '', text('integrity')));
    if (surface === 'extension' && target.network === 'youtube')
      body.append(el('p', '', text('youtubePermission')));
    footer.append(embedLink(text('original'), target.url));
  });
  info.title = text('info');
  info.setAttribute('aria-label', info.title);
  info.setAttribute('aria-haspopup', 'dialog');
  return info;
}

function previewSwitch(target: EmbedTarget, preference: NonNullable<Preference>) {
  const label = el('label', 'embed-permission');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = preference.enabled();
  input.onchange = () => {
    if (!preference.set(input.checked)) input.checked = preference.enabled();
  };
  label.append(input, el('span', '', embedText('remember', target)));
  return label;
}

// Webでは表示先をすぐ開く。Androidでは独立画面の起動に失敗した場合だけ案内を出す。
export async function openEmbedDisplay(
  target: EmbedTarget,
  surface: Surface,
  display: (ready: EmbedTarget) => Promise<boolean | HTMLIFrameElement>,
  trigger: HTMLButtonElement,
  preference?: Preference,
) {
  const text = (key: Parameters<typeof embedText>[0]) => embedText(key, target);
  let cancel = new AbortController();
  const original = embedLink(text('original'), target.url);
  const status = el('p', 'embed-status', text('loading'));
  status.role = 'status';
  function createViewer() {
    const view = dialog(embedLabel(target), undefined, { stack: true });
    view.box.classList.add('embed-dialog');
    view.box.addEventListener('close', () => cancel.abort(), { once: true });
    view.body.append(status);
    view.footer.append(original);
    return view;
  }
  let viewer = surface === 'android' ? undefined : createViewer();
  const active = () =>
    !cancel.signal.aborted &&
    (viewer ? viewer.box.open && viewer.box.isConnected : trigger.isConnected && !document.hidden);

  async function load() {
    try {
      const ready = await resolveEmbed(target, surface, cancel.signal);
      if (!active()) return;
      if (ready && (ready.src || ready.mode === 'widget')) {
        const result = await display(ready);
        if (result === true) return viewer?.close();
        if (result && viewer && active()) {
          const current = viewer;
          const attach = () => {
            current.body.replaceChildren(result, el('p', 'embed-status', text('fallback')));
            if (preference) current.body.append(previewSwitch(target, preference));
            current.footer.replaceChildren(original);
          };
          const policy = playerPolicy(ready.network);
          if (policy)
            await mountPlayer(policy, result, {
              signal: cancel.signal,
              manual: true,
              active,
              attach,
              warning(message) {
                if (!message) {
                  current.footer.replaceChildren(original);
                  return;
                }
                status.textContent = message;
                const retry = button(policy.text('retry'), 'button secondary embed-retry', () => {
                  cancel.abort();
                  cancel = new AbortController();
                  status.textContent = text('loading');
                  current.body.replaceChildren(status);
                  current.footer.replaceChildren(original);
                  void load();
                });
                current.footer.replaceChildren(status, original, retry);
              },
              failed: showFailure,
            });
          else attach();
          return;
        }
      }
    } catch {
      // 元ページへのリンクは端末の機能や外部サービスが利用できないときも残す。
    }
    showFailure();
  }

  function showFailure(message = text('failed')) {
    if (!active()) return;
    viewer ??= createViewer();
    viewer.body.replaceChildren(status);
    status.textContent = message;
    const retry = button(text('retry'), 'button primary embed-retry', () => {
      retry.disabled = true;
      status.textContent = text('loading');
      void load();
    });
    viewer.footer.replaceChildren(original, retry);
  }
  await load();
}
