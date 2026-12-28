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
import { createPreviewRetention } from '../lib/preview-retention';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';
import { embedInfoButton, xEmbedNotice } from './embed-display';
import { officialFrame } from './embed-frame';
import { playerPolicy } from '../integrations/embeds/registry';
import { isPlaying, mountInlinePlayer } from './inline-player';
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
// 3列の一覧でも2行分はすぐ戻れる余裕を残す。
const retainOffscreen = createPreviewRetention(6, 30_000);

// 狭い一覧では投稿を少し広い幅で組み、通知された高さも同じ倍率で収める。
// プレイヤーの操作部と、詳細で読むときの文字は縮小しない。
function fitPost(view: HTMLElement, signal: AbortSignal) {
  if (typeof ResizeObserver === 'undefined' || !view.closest('.post-grid, #cards')) return;
  let scale = Number(view.style.getPropertyValue('--embed-scale')) || 1;
  let resize = 0;
  const observer = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (signal.aborted || !width) return;
    const next = Math.max(0.7, Math.min(1, width / 280));
    if (next === scale) return;
    scale = next;
    // 高さの変更で同じフレームに再通知されないようにする。
    cancelAnimationFrame(resize);
    resize = requestAnimationFrame(() => {
      view.classList.toggle('embed-scaled', scale < 1);
      view.style.setProperty('--embed-scale', String(scale));
    });
  });
  observer.observe(view);
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      cancelAnimationFrame(resize);
    },
    { once: true },
  );
}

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
  const policy = playerPolicy(target.network);
  if (policy) view.append(el('span', 'embed-waiting', policy.text('waiting')));
  const notice = target.network === 'x' ? xEmbedNotice(target) : undefined;
  const error = el('span', 'embed-status', text('failed'));
  error.role = 'status';
  error.hidden = true;

  let manual = false;
  let dismissed = false;
  let visible = false;
  let failed = false;
  let frame: HTMLIFrameElement | undefined;
  let frameLoaded = false;
  let request: AbortController | undefined;
  let resume: AbortController | undefined;
  let retry: HTMLButtonElement | undefined;
  let cancelRelease: (() => void) | undefined;

  const open =
    options.manual ??
    button(
      embedLabel(target),
      'button secondary embed-open',
      () => {
        manual = true;
        dismissed = false;
        failed = false;
        update();
        hide.focus({ preventScroll: true });
      },
      'image',
    );
  const openLabel = open.querySelector('span');
  open.addEventListener('click', () => resume?.abort(), true);
  const initialLabel = openLabel?.textContent;
  const hide = button(text('hide'), 'button secondary small embed-hide', () => {
    dismissed = !!policy;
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
      view.style.setProperty('--embed-height', Math.ceil(height) + 'px');
  }

  function releaseFrame(keepLayout = false) {
    cancelRelease?.();
    cancelRelease = undefined;
    request?.abort();
    request = undefined;
    window.removeEventListener('message', receiveSize);
    if (!policy) frame?.remove();
    frame = undefined;
    frameLoaded = false;
    if (retry && !failed) error.hidden = true;
    retry?.remove();
    retry = undefined;
    // 画面外でサムネイルやURLが復活すると、それより下のカードの位置がずれる。
    if (!keepLayout) {
      slot.removeAttribute('data-loaded');
      view.classList.remove('embed-scaled');
      view.style.removeProperty('--embed-scale');
    }
  }

  function trackVisibility() {
    cancelRelease?.();
    cancelRelease = undefined;
    if (visible || manual || (frame && !view.contains(frame))) return;
    // 送信元を確認した再生通知がある動画だけ、時間による解放も待つ。
    if (frame && target.video && isPlaying(frame)) return;
    if (!frame || (policy && !frameLoaded)) return releaseFrame(true);
    const current = frame;
    cancelRelease = retainOffscreen(
      () => {
        if (!visible && !manual && frame === current && view.contains(current)) releaseFrame(true);
      },
      () =>
        !!options.detail ||
        !!slot.closest('dialog') ||
        document.activeElement === current ||
        document.fullscreenElement === current,
    );
  }

  function inView() {
    const dialog = slot.closest('dialog');
    return (
      slot.isConnected &&
      !document.hidden &&
      visible &&
      (dialog ? dialog.open : !document.querySelector('dialog[open]'))
    );
  }

  function active() {
    if (!slot.isConnected || document.hidden) return false;
    if (manual) return true;
    return inView() && !!(preference?.enabled() || (detailAllowedAtOpen && previous?.enabled()));
  }

  function warn(message?: string) {
    retry?.remove();
    retry = undefined;
    error.hidden = !message;
    if (!message || !policy) return;
    error.textContent = message;
    retry = button(policy.text('retry'), 'button secondary small embed-retry', () => {
      releaseFrame();
      manual = true;
      update();
      hide.focus({ preventScroll: true });
    });
    actions.append(retry);
  }

  // 休止で一度も接続しなかった枠だけを再開する。投稿自体の失敗は手動再試行に限る。
  function pause(signal: AbortSignal, message: string) {
    if (!policy || signal.aborted) return;
    fallback(signal, message);
    resume?.abort();
    resume = new AbortController();
    policy.queue.whenResumed(resume.signal, () => {
      resume = undefined;
      failed = false;
      update();
    });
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
      const next = options.frame ? options.frame(display) : officialFrame(display, surface);
      const loaded = () => {
        frameLoaded = true;
        slot.setAttribute('data-loaded', '');
      };
      if (policy) {
        const key = JSON.stringify([card.id, next.src, preference?.key]);
        await mountInlinePlayer(policy, next, key, {
          view,
          signal,
          manual,
          active,
          visible: inView,
          attached: (player) => {
            frame = player;
          },
          loaded,
          warning: warn,
          paused: (message) => pause(signal, message),
          failed: (message) => fallback(signal, message),
          checkVisibility: trackVisibility,
          lost() {
            releaseFrame();
            queueMicrotask(update);
          },
        });
        return;
      }
      next.addEventListener('load', loaded, { signal, once: true });
      next.addEventListener('error', () => fallback(signal), { signal, once: true });
      if (target.network === 'x' || target.mode === 'widget') window.addEventListener('message', receiveSize);
      if (!ready.video && ready.network !== 'instagram' && ready.network !== 'tiktok') fitPost(view, signal);
      frame = next;
      view.append(next);
    } catch {
      fallback(signal);
    } finally {
      if (!signal.aborted && !frame) request = undefined;
    }
  }

  function fallback(signal: AbortSignal, message = policy?.text('unknown') ?? text('failed')) {
    if (signal.aborted) return;
    error.textContent = message;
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
    open.hidden = (automatic && !failed && !dismissed) || manual;
    if (policy && openLabel) {
      open.classList.toggle('embed-retry', failed);
      openLabel.textContent = failed ? policy.text('retry') : (initialLabel ?? '');
    }
    hide.hidden = !manual;
    if (notice) notice.hidden = open.hidden;
    error.hidden = !failed && !retry;
    view.hidden = !open.hidden;
    slot.toggleAttribute('data-displayed', !view.hidden);
    if (view.hidden) return releaseFrame();
    if (!active()) {
      if (!frame && request && policy) releaseFrame();
      return;
    }
    if (frame || request) return;
    request = new AbortController();
    void load(request.signal);
  }

  slot.start = () => {
    const controller = new AbortController();
    const { signal } = controller;
    const observer = preference
      ? new IntersectionObserver((entries) => {
          const entry = entries[entries.length - 1];
          visible = entry.isIntersecting;
          trackVisibility();
          update();
        })
      : undefined;
    observer?.observe(view);
    if (preference) {
      const refresh = () => {
        resume?.abort();
        if (preference.enabled() || policy) manual = false;
        dismissed = false;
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
      resume?.abort();
      observer?.disconnect();
      visible = false;
      releaseFrame();
    };
  };
  return slot;
}
