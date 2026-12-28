import {
  resolveShortEmbed,
  shortEmbedDestination,
  shortPlugin,
  type Redirect,
  type ShortService,
  type ShortSource,
} from '../integrations/embeds/short-embed';
import { networkNames } from '../integrations/embeds';
import { playerPolicy } from '../integrations/embeds/registry';
import { createShortQueue } from '../integrations/embeds/short-embed-queue';
import { shortPreference, shortPreferenceEvent } from '../lib/embed-preference';
import { embedText } from './embed-text';
import { currentLanguage } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';

const labels = {
  automatic: [
    '{site}の短縮リンクを自動確認・表示',
    'Automatically check and show {site} short links',
    '{site} 단축 링크 자동 확인 및 표시',
    '自动检查并显示 {site} 短链接',
    '自動檢查並顯示 {site} 短連結',
  ],
  notice: [
    '画面に入った短縮リンクの転送先を{site}に確認し、投稿なら自動表示します。リンクの識別子、IPアドレス、接続時刻が伝わります。',
    'When a short link appears on screen, {site} receives its ID, your IP address and the time of the check. Matching posts appear automatically.',
    '화면에 보이는 단축 링크의 목적지를 {site}에서 확인하고 게시물을 자동으로 표시합니다. 링크 ID, IP 주소, 접속 시간이 전송됩니다.',
    '向 {site} 确认屏幕上短链接的目标并自动显示帖子。会发送链接标识符、IP 地址和访问时间。',
    '向 {site} 確認畫面上短連結的目的地並自動顯示貼文。會傳送連結識別碼、IP 位址和連線時間。',
  ],
  checking: [
    '{site}の短縮リンクを確認中…',
    'Checking the {site} short link…',
    '{site} 단축 링크 확인 중…',
    '正在检查 {site} 短链接…',
    '正在檢查 {site} 短連結…',
  ],
  denied: [
    '自動確認を設定できませんでした。',
    'Could not change automatic checks.',
    '자동 확인을 설정할 수 없습니다.',
    '无法设置自动检查。',
    '無法設定自動檢查。',
  ],
  resolve: [
    '{site}の短縮リンクを確認',
    'Check short link on {site}',
    '{site} 단축 링크 확인',
    '检查 {site} 短链接',
    '檢查 {site} 短連結',
  ],
  specify: [
    '{site}の投稿URLを指定',
    'Enter the {site} post URL',
    '{site} 게시물 URL 입력',
    '输入 {site} 帖子网址',
    '輸入 {site} 貼文網址',
  ],
  apply: ['このURLを使う', 'Use this URL', '이 URL 사용', '使用此网址', '使用此網址'],
  failed: [
    '投稿を確認できませんでした。通常の投稿URLを指定できます。',
    'Could not identify the post. You can enter its full URL.',
    '게시물을 확인할 수 없습니다. 전체 게시물 URL을 입력하세요.',
    '无法确认帖子。请输入完整的帖子网址。',
    '無法確認貼文。請輸入完整的貼文網址。',
  ],
  invalid: [
    '{site}の通常の投稿URLを入力してください。',
    'Enter a full {site} post URL.',
    '{site} 게시물의 전체 URL을 입력하세요.',
    '请输入完整的 {site} 帖子网址。',
    '請輸入完整的 {site} 貼文網址。',
  ],
  hint: [
    '元のリンクは変更しません。',
    'The saved link stays unchanged.',
    '저장된 링크는 변경되지 않습니다.',
    '不会更改已保存的链接。',
    '不會變更已儲存的連結。',
  ],
} as const;
const columns = { ja: 0, en: 1, ko: 2, 'zh-CN': 3, 'zh-TW': 4 } as const;

// 手動指定した転送先などは同じカードの再描画にだけ使う。
const resolved = new WeakMap<Favorite, { source: string; url: string; automatic: boolean }>();
// 別のサービスの短縮URLが、プレーヤーの順番待ちに巻き込まれないようにする。
const checks = new Map<ShortService, ReturnType<typeof createShortQueue>>();
type WatchPermissions = (service: ShortService, clear: () => void) => void;

function automaticQueue(service: ShortService, key: string, watchPermissions?: WatchPermissions) {
  const existing = checks.get(service);
  if (existing) return existing;
  const policy = playerPolicy(service);
  const reuseMs = shortPlugin(service)?.reuseMs;
  const enqueue = createShortQueue(
    policy && ((signal) => policy.queue.acquire(signal, false, window, 'lookup')),
    reuseMs,
  );
  if (reuseMs) {
    // 一覧を閉じた後でも許可の変更を拾えるよう、画面内のカード数によらず一度だけ監視する。
    window.addEventListener(shortPreferenceEvent(service), enqueue.clear);
    window.addEventListener('storage', (event) => {
      if (!event.key || event.key === key) enqueue.clear();
    });
    window.addEventListener('pagehide', enqueue.clear);
    watchPermissions?.(service, enqueue.clear);
  }
  checks.set(service, enqueue);
  return enqueue;
}

const tag = 'truefav-short-link';

class ShortLink extends HTMLElement {
  start!: () => () => void;
  private stop?: () => void;

  connectedCallback() {
    this.stop = this.start();
  }

  // 内側のプレーヤーと一緒に移動する。転送先の確認からやり直さない。
  connectedMoveCallback() {}

  disconnectedCallback() {
    this.stop?.();
    this.stop = undefined;
  }
}

export function appendShortEmbed(
  container: HTMLElement,
  card: Favorite,
  source: ShortSource,
  show: (parent: HTMLElement, post: Favorite, shortService?: ShortService) => void,
  redirect?: Redirect,
  enableAutomatic?: (service: ShortService) => Promise<boolean>,
  watchPermissions?: WatchPermissions,
): void {
  const service = source.service;
  const plugin = shortPlugin(service);
  const policy = playerPolicy(service);
  if (!plugin || card.kind !== 'bookmark') return;
  const site = networkNames[service];
  const { example, reuseMs } = plugin;
  const text = (key: keyof typeof labels) => labels[key][columns[currentLanguage()]].replace('{site}', site);
  const preference =
    redirect && enableAutomatic && typeof IntersectionObserver !== 'undefined'
      ? shortPreference(service)
      : undefined;
  const enqueue = preference && automaticQueue(service, preference.key, watchPermissions);
  const changed = shortPreferenceEvent(service);
  if (!customElements.get(tag)) customElements.define(tag, ShortLink);
  const host = document.createElement(tag) as ShortLink;
  host.dataset.site = service;
  const actions = el('div', 'embed-actions short-embed');
  let visible = false;
  let pending: AbortController | undefined;
  let recovery: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;

  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
  }
  const apply = (url: string, automatic: boolean, remember = true) => {
    const mount = el('div');
    show(mount, { ...card, url, title: new URL(url).hostname }, automatic ? service : undefined);
    if (!mount.childElementCount) return false;
    waiting = false;
    if (remember) resolved.set(card, { source: source.url, url, automatic });
    host.replaceChildren(...mount.children);
    return true;
  };

  const toggle = button(text('automatic'), 'button secondary small short-automatic', async () => {
    if (!preference || !enableAutomatic || toggle.disabled) return;
    const enable = !preference.enabled();
    if (enable) {
      toggle.disabled = true;
      const granted = await enableAutomatic(service).catch(() => false);
      toggle.disabled = false;
      if (!toggle.isConnected) return;
      if (!granted) return controls('denied');
    }
    if (preference.set(enable)) window.dispatchEvent(new Event(changed));
    else controls('denied');
  });
  const specify = button(text('specify'), 'button secondary embed-specify', () => enter(false));
  const check = button(text('resolve'), 'button secondary embed-resolve', async () => {
    if (!redirect || check.disabled) return;
    recovery?.abort();
    check.disabled = true;
    const active = () => check.isConnected && !document.hidden;
    const url = await resolveShortEmbed(source, redirect, active).catch(() => undefined);
    check.disabled = false;
    if (!active()) return;
    if (!url || !apply(url, !!preference?.enabled())) enter(true);
  });

  function controls(message?: 'failed' | 'denied' | 'paused') {
    cancel();
    recovery?.abort();
    const enabled = !!preference?.enabled();
    waiting = enabled && !message;
    actions.replaceChildren();
    if (waiting || message) {
      const caption = message === 'paused' ? policy?.text('paused') : text(message ?? 'checking');
      const status = el('span', 'embed-status', caption);
      status.role = 'status';
      actions.append(status);
    }
    if (!waiting) actions.append(redirect ? check : specify);
    if (preference) {
      if (!enabled) {
        const notice =
          text('notice') + (service === 'x' ? ' ' + embedText('notice', { network: service }) : '');
        actions.append(el('p', 'embed-notice', notice));
      }
      toggle.textContent = enabled ? embedText('shortRevoke', { network: service }) : text('automatic');
      actions.append(toggle);
    }
    if (message && redirect) actions.append(specify);
    if (actions.parentElement !== host) host.replaceChildren(actions);
    schedule();
    // 休止で照会自体を見送ったときだけ再開する。可視性は再度 schedule で確認する。
    if (message === 'paused' && policy && enabled) {
      recovery = new AbortController();
      policy.queue.whenResumed(recovery.signal, () => {
        if (actions.isConnected && preference?.enabled()) controls();
      });
    }
  }

  function active() {
    if (!waiting || !visible || !actions.isConnected || document.hidden || !preference?.enabled())
      return false;
    const dialog = host.closest('dialog');
    return dialog ? dialog.open : !document.querySelector('dialog[open]');
  }

  function schedule() {
    if (!active()) return cancel();
    if (pending) return;
    clearTimeout(timer);
    // スクロール中に短時間通過したカードでは通信しない。
    timer = setTimeout(
      async () => {
        if (!redirect || !enqueue || !active()) return;
        const request = new AbortController();
        pending = request;
        const url = await enqueue(source, redirect, request.signal, active);
        if (pending === request) pending = undefined;
        if (request.signal.aborted || !active()) return;
        if (url === 'paused') return controls('paused');
        if (!url || !apply(url, true, !reuseMs)) controls('failed');
      },
      policy ? 0 : 180,
    );
  }
  function enter(failed: boolean) {
    waiting = false;
    recovery?.abort();
    cancel();
    const label = el('label');
    const input = el('input', 'text-input');
    input.type = 'url';
    input.maxLength = 8192;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = example;
    label.append(el('span', '', text('specify')), input);
    const status = el('span', 'embed-status', text(failed ? 'failed' : 'hint'));
    status.role = 'status';
    function submit() {
      const url = shortEmbedDestination(service, input.value.trim());
      if (url && apply(url, !!preference?.enabled())) {
        return;
      }
      status.textContent = text('invalid');
      input.focus();
    }
    input.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        submit();
      }
    };
    actions.replaceChildren(label, status, button(text('apply'), 'button secondary small', submit));
    if (preference?.enabled()) actions.append(toggle);
    if (actions.isConnected) input.focus();
  }

  host.start = () => {
    const session = new AbortController();
    const { signal } = session;
    const observer = preference
      ? new IntersectionObserver((entries) => {
          visible = entries[entries.length - 1].isIntersecting;
          schedule();
        })
      : undefined;
    if (preference) {
      const reset = () => {
        resolved.delete(card);
        controls();
      };
      window.addEventListener(changed, reset, { signal });
      window.addEventListener(
        'storage',
        (event) => {
          if (!event.key || event.key === preference.key) reset();
        },
        { signal },
      );
      document.addEventListener('visibilitychange', schedule, { signal });
      document.addEventListener('close', schedule, { signal, capture: true });
      observer?.observe(actions);
    }
    const cached = resolved.get(card);
    if (
      !cached ||
      cached.source !== source.url ||
      cached.automatic !== !!preference?.enabled() ||
      !apply(cached.url, cached.automatic)
    )
      controls();
    return () => {
      session.abort();
      observer?.disconnect();
      visible = false;
      recovery?.abort();
      cancel();
    };
  };
  container.append(host);
}
