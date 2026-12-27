import { resolveEmbed } from '../integrations/embeds';
import type { EmbedTarget } from '../integrations/embeds/contract';
import { xEmbedHeight } from '../integrations/x/embed-size';
import {
  cardPreference,
  detailPreference,
  shortPreference,
  shortPreferenceEvent,
} from '../lib/embed-preference';
import type { ShortService } from '../integrations/embeds/short-embed';
import { canSupplementWithEmbed } from '../lib/card-external';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';
import { embedInfoButton, xEmbedNotice } from './embed-display';
import { officialFrame, watchPlayerFailure } from './embed-frame';
import { embedLabel, embedText } from './embed-text';

type Surface = Parameters<typeof resolveEmbed>[1];
interface Options {
  shortService?: ShortService;
  main?: boolean;
  detail?: boolean;
  manual?: HTMLElement;
  authorize?: (userAction: boolean) => Promise<boolean>;
  frame?: (ready: EmbedTarget) => HTMLIFrameElement;
}

const tag = 'truefav-preview';

// カードを差し替えたり詳細を閉じたりすると、その枠だけの監視と通信を解放する。
class Preview extends HTMLElement {
  start!: () => () => void;
  private stop?: () => void;

  connectedCallback() {
    this.stop = this.start();
  }

  // moveBefore でカードを並べ替えるときは、監視も再生も継続する。
  connectedMoveCallback() {}

  disconnectedCallback() {
    this.stop?.();
    this.stop = undefined;
  }
}

export function inlineEmbed(target: EmbedTarget, surface: Surface, card: Favorite, options: Options = {}) {
  if (!customElements.get(tag)) customElements.define(tag, Preview);
  const slot = document.createElement(tag) as Preview;
  slot.className = 'embed-slot';
  slot.dataset.site = target.network;
  const eligible =
    options.main !== false && canSupplementWithEmbed(card) && typeof IntersectionObserver !== 'undefined';
  const short = options.shortService;
  const preference = eligible ? (short ? shortPreference(short) : cardPreference(target)) : undefined;
  const previous = !short && preference && options.detail ? detailPreference(target) : undefined;
  // 「次回から詳細で表示」を選んだダイアログを閉じた直後に再接続しない。
  const detailAllowedAtOpen = previous?.enabled();
  const changed = short ? shortPreferenceEvent(short) : 'truefav-preview-change-' + target.network;
  const text = (key: Parameters<typeof embedText>[0]) => embedText(key, target);
  const actions = el('div', 'embed-actions');
  const view = el('div', 'embed-inline');
  const notice = target.network === 'x' ? xEmbedNotice(target) : undefined;
  const error = el('span', 'embed-status', text('failed'));
  error.role = 'status';
  error.hidden = true;

  let manual = false;
  let visible = false;
  let failed = false;
  let frame: HTMLIFrameElement | undefined;
  let request: AbortController | undefined;
  let release: ReturnType<typeof setTimeout> | undefined;

  const open =
    options.manual ??
    button(
      embedLabel(target),
      'button secondary embed-open',
      () => {
        manual = true;
        failed = false;
        update();
        hide.focus({ preventScroll: true });
      },
      'image',
    );
  const hide = button(text('hide'), 'button secondary small embed-hide', () => {
    manual = false;
    update();
    open.focus();
  });
  const toggle = button(text('automatic'), 'button secondary small embed-automatic', async () => {
    if (!preference || toggle.disabled) return;
    const enable = !preference.enabled();
    if (enable && options.authorize) {
      toggle.disabled = true;
      const allowed = await options.authorize(true).catch(() => false);
      toggle.disabled = false;
      if (!toggle.isConnected) return;
      if (!allowed) {
        error.hidden = false;
        return;
      }
    }
    if (preference.set(enable)) {
      // 同じサービスの旧設定が解除後に再び有効にならないようにする。
      const old = !short && detailPreference(target);
      if (old && old.enabled()) old.set(false);
      window.dispatchEvent(new Event(changed));
    } else error.hidden = false;
  });
  const revoke = button(text('revoke'), 'button secondary small embed-revoke', () => {
    if (previous?.set(false)) window.dispatchEvent(new Event(changed));
  });
  actions.append(open, hide, embedInfoButton(target, surface));
  if (preference) actions.append(toggle);
  if (previous) actions.append(revoke);
  if (notice) actions.append(notice);
  actions.append(error);
  slot.append(view, actions);

  function receiveSize(event: MessageEvent) {
    if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return;
    const height =
      target.network === 'x'
        ? xEmbedHeight(event, frame.contentWindow)
        : target.mode === 'widget' && event.origin === 'null'
          ? event.data?.truefavWidgetHeight
          : undefined;
    if (typeof height === 'number' && Number.isFinite(height) && height >= 50 && height <= 12000)
      view.style.height = Math.ceil(height) + 'px';
  }

  function releaseFrame() {
    clearTimeout(release);
    request?.abort();
    request = undefined;
    window.removeEventListener('message', receiveSize);
    frame?.remove();
    frame = undefined;
    slot.removeAttribute('data-loaded');
  }

  function active() {
    if (!slot.isConnected || document.hidden) return false;
    if (manual) return true;
    const dialog = slot.closest('dialog');
    return (
      visible &&
      !!(preference?.enabled() || (detailAllowedAtOpen && previous?.enabled())) &&
      (dialog ? dialog.open : !document.querySelector('dialog[open]'))
    );
  }

  async function load(signal: AbortSignal) {
    try {
      if (target.network === 'youtube' && view.clientWidth < 200) return fallback(signal);
      if (options.authorize && !(await options.authorize(false))) return fallback(signal);
      if (signal.aborted || !active()) return;
      const ready = await resolveEmbed(target, surface, signal);
      if (!ready || (!ready.src && ready.mode !== 'widget')) return fallback(signal);
      if (signal.aborted || !active()) return;
      const dark =
        target.network === 'x' && surface === 'android' && document.documentElement.dataset.theme === 'dark';
      const display = dark ? { ...ready, src: ready.src + '&theme=dark' } : ready;
      frame = options.frame ? options.frame(display) : officialFrame(display, surface);
      watchPlayerFailure(ready.network, frame, signal, () => fallback(signal));
      frame.addEventListener('load', () => slot.setAttribute('data-loaded', ''), { signal, once: true });
      frame.addEventListener('error', () => fallback(signal), { signal, once: true });
      if (target.network === 'x' || target.mode === 'widget') window.addEventListener('message', receiveSize);
      view.append(frame);
    } catch {
      fallback(signal);
    } finally {
      if (!signal.aborted && !frame) request = undefined;
    }
  }

  function fallback(signal: AbortSignal) {
    if (signal.aborted) return;
    failed = true;
    manual = false;
    update();
  }

  function update() {
    const all = !!preference?.enabled();
    const detailOnly = !all && !!detailAllowedAtOpen && !!previous?.enabled();
    const automatic = all || detailOnly;
    toggle.textContent = text(short ? 'shortRevoke' : all ? 'revoke' : 'automatic');
    revoke.hidden = !detailOnly;
    open.hidden = (automatic && !failed) || manual;
    hide.hidden = !manual;
    if (notice) notice.hidden = open.hidden;
    error.hidden = !failed;
    view.hidden = !open.hidden;
    slot.toggleAttribute('data-displayed', !view.hidden);
    if (view.hidden) return releaseFrame();
    if (frame || request || !active()) return;
    request = new AbortController();
    void load(request.signal);
  }

  slot.start = () => {
    const controller = new AbortController();
    const { signal } = controller;
    const observer = preference
      ? new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          clearTimeout(release);
          if (!visible && !manual) {
            if (!frame) releaseFrame();
            else
              release = setTimeout(() => {
                if (!visible && !manual) releaseFrame();
              }, 30000);
          }
          update();
        })
      : undefined;
    observer?.observe(view);
    if (preference) {
      const refresh = () => {
        if (preference.enabled()) manual = false;
        failed = false;
        update();
      };
      window.addEventListener(changed, refresh, { signal });
      window.addEventListener(
        'storage',
        (event) => {
          if (!event.key || event.key === preference.key || event.key === previous?.key) refresh();
        },
        { signal },
      );
      document.addEventListener('visibilitychange', update, { signal });
      document.addEventListener('close', update, { signal, capture: true });
    }
    update();
    return () => {
      controller.abort();
      observer?.disconnect();
      visible = false;
      releaseFrame();
    };
  };
  return slot;
}
