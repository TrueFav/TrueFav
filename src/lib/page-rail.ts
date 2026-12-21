import type { pageRailOptions } from './page-panel';

// chrome.scripting にはこの関数単体が渡る。ページのグローバルや保存領域は使わない。
// 登録スクリプトとクリック時の注入は同じ拡張の分離環境でだけ状態を共有する。
export async function mountPageRail(
  mode: 'auto' | 'toggle' | 'open' | 'follow',
  options: typeof pageRailOptions,
) {
  const manual = mode !== 'auto';
  if (self !== top || !/^https?:$/.test(location.protocol) || chrome.extension?.inIncognitoContext)
    return false;
  const { modeKey, autoKey, widthKey, hideKey, closedKey, minWidth, maxWidth, defaultWidth, maxSeconds } =
    options;
  const keys = [modeKey, autoKey, widthKey, hideKey, closedKey];
  const env = globalThis as typeof globalThis & {
    truefavRail?: { host: HTMLElement; dispose(): void; reopen(focus: boolean): Promise<void> };
  };
  const enabled = (s: Record<string, unknown>) => s[modeKey] !== false && (manual || s[autoKey] === true);
  const settings = await chrome.storage.local.get(keys);
  if (!enabled(settings)) return false;
  // 他タブの準備中に利用者が閉じていたら、その操作を優先する。
  if (mode === 'follow' && settings[closedKey] === true) return false;
  // アイコンを押したページで開いていれば全タブを閉じる。
  // 別のページで閉じていた場合も、ここで一度押すだけで再開できる。
  const previous = env.truefavRail;
  if (previous) {
    if (!manual || mode === 'follow') return true;
    if (settings[closedKey] === true) {
      await previous.reopen(mode === 'toggle');
      return true;
    }
    if (previous.host.isConnected) {
      if (mode === 'open') return true;
      await chrome.storage.local.set({ [closedKey]: true });
      return 'closed';
    }
    previous.dispose();
  }
  if (manual && settings[closedKey] === true) {
    await chrome.storage.local.set({ [closedKey]: false });
    settings[closedKey] = false;
  }

  const host = document.createElement('div');
  // 本文のレイアウトを変えず、閉じたときはホストごと取り除く。
  host.style.cssText =
    'all:initial!important;position:fixed!important;right:0!important;top:0!important;width:0!important;height:0!important;z-index:2147483647!important;color-scheme:light!important';
  const shadow = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    aside {
      position:fixed; right:0; top:4px; height:calc(100dvh - 8px); max-width:100vw;
      background:#fffcf8; color:#a44a2e; box-shadow:0 4px 16px #41270e29;
      border-radius:14px 0 0 14px; direction:ltr;
    }
    [hidden] { display:none!important }
    iframe {
      display:block; width:100%; height:100%; box-sizing:border-box;
      border:1px solid #e1d3c6; border-right:none; border-radius:inherit;
    }
    [role=separator] {
      position:absolute; left:-5px; width:10px; top:6px; bottom:6px; cursor:ew-resize;
      touch-action:none; user-select:none; display:grid; place-items:center; outline:none;
    }
    [role=separator]::after {
      content:""; width:4px; height:42px; border-radius:4px; background:#c99f89;
      box-shadow:0 0 0 1px #fffcf8;
    }
    [role=separator]:is(:hover,:focus-visible)::after, .dragging [role=separator]::after {
      height:66px; background:currentColor;
    }
    .dragging iframe { pointer-events:none }
    .dragging { cursor:ew-resize; user-select:none }
    /* タブを切り替えた直後にも、閉じるボタンの位置を動かさない。 */
    @media(prefers-reduced-motion:no-preference) {
      aside:not([hidden]) { animation:fade-in .14s ease-out }
      @keyframes fade-in { from {opacity:0} }
    }`);
  shadow.adoptedStyleSheets = [sheet];
  const panel = document.createElement('aside');
  panel.hidden = true;
  const grip = document.createElement('div');
  grip.tabIndex = 0;
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-label', 'TrueFav');
  grip.setAttribute('aria-valuemin', String(minWidth));
  grip.setAttribute('aria-valuemax', String(maxWidth));
  panel.append(grip);
  shadow.append(panel);

  let frame: HTMLIFrameElement | undefined;
  let port: MessagePort | undefined;
  let active = true;
  let closed = settings[closedKey] === true;
  // 別タブや連携拡張からの表示で、入力中のページからフォーカスを奪わない。
  let focusNext = mode === 'toggle';
  let revision = 0;
  let waiting = 0;
  let leave = 0;
  let delay = 0;
  let inside = false;
  let width = defaultWidth;
  let drag: { pointer: number; x: number; start: number } | undefined;
  const events = new AbortController();
  const { signal } = events;

  // ポインターが外にある間だけ計測する。ドラッグ中やタブの休止中は閉じない。
  function restartTimer() {
    clearTimeout(leave);
    if (delay && !drag && !panel.hidden && !document.hidden && !inside) {
      port?.postMessage('watch');
      leave = window.setTimeout(() => {
        if (!drag && !document.hidden && !inside) dispose();
      }, delay);
    }
  }
  function setDelay(value: unknown) {
    delay =
      typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= maxSeconds
        ? value * 1000
        : 0;
    document.removeEventListener('pointermove', outside, true);
    if (delay) document.addEventListener('pointermove', outside, { signal, capture: true, passive: true });
    restartTimer();
  }
  function pointer(inPanel: boolean) {
    inside = inPanel;
    restartTimer();
  }
  panel.onpointerenter = () => pointer(true);
  panel.onpointerleave = () => pointer(false);
  // 別プロセスのフレームを一気に横切ると、外側で enter/leave の片方しか届かない場合がある。
  function outside(e: PointerEvent) {
    if (inside && e.isTrusted && !drag && !e.composedPath().includes(host)) pointer(false);
  }

  function setWidth(value: unknown, save = false) {
    width =
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(maxWidth, Math.max(minWidth, Math.round(value)))
        : defaultWidth;
    panel.style.width = width + 'px';
    grip.setAttribute('aria-valuenow', String(width));
    // ドラッグ途中の値をほかのタブへ何度も配信しない。
    if (save && chrome.runtime?.id) void chrome.storage.local.set({ [widthKey]: width }).catch(() => {});
  }
  grip.onpointerdown = (e) => {
    if (!e.isTrusted || !e.isPrimary || e.button !== 0 || drag) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    drag = { pointer: e.pointerId, x: e.clientX, start: panel.getBoundingClientRect().width };
    panel.classList.add('dragging');
    clearTimeout(leave);
  };
  grip.onpointermove = (e) => {
    if (e.isTrusted && e.pointerId === drag?.pointer) setWidth(drag.start + drag.x - e.clientX);
  };
  function endDrag(e: PointerEvent) {
    if (!e.isTrusted || e.pointerId !== drag?.pointer) return;
    const start = drag.start;
    drag = undefined;
    panel.classList.remove('dragging');
    if (e.type === 'pointerup') setWidth(width, true);
    else setWidth(start);
    restartTimer();
  }
  grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = endDrag;
  grip.ondblclick = (e) => {
    if (e.isTrusted) setWidth(defaultWidth, true);
  };
  grip.onkeydown = (e) => {
    if (!e.isTrusted || e.isComposing || drag) return;
    const step = e.shiftKey ? 1 : 8;
    if (e.key === 'ArrowLeft') setWidth(width + step, true);
    else if (e.key === 'ArrowRight') setWidth(width - step, true);
    else if (e.key === 'Home') setWidth(minWidth, true);
    else if (e.key === 'End') setWidth(maxWidth, true);
    else if (e.key === 'Escape') closeAll();
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (active) restartTimer();
  };

  // 非表示タブは一覧だけを手放す。明示的に閉じるまでは元のタブで再表示する。
  function suspend() {
    clearTimeout(leave);
    clearTimeout(waiting);
    panel.hidden = true;
    inside = false;
    drag = undefined;
    panel.classList.remove('dragging');
    port?.close();
    port = undefined;
    frame?.remove();
    frame = undefined;
  }
  // 閉じたタブでは再開の合図だけを待つ。表示中のカードもページ上の要素も残さない。
  function park() {
    closed = true;
    focusNext = false;
    suspend();
    host.remove();
    setDelay(0);
  }
  function closeAll() {
    if (!active || closed) return;
    if (!chrome.runtime?.id) return dispose();
    park();
    void chrome.storage.local.set({ [closedKey]: true }).catch(dispose);
  }
  async function reopen(focus: boolean) {
    focusNext = focus;
    await chrome.storage.local.set({ [closedKey]: false });
  }
  function dispose() {
    if (!active) return;
    active = false;
    events.abort();
    suspend();
    host.remove();
    delete env.truefavRail;
    if (chrome.runtime?.id) {
      chrome.storage.onChanged.removeListener(update);
      chrome.runtime.onMessage.removeListener(activated);
    }
  }
  function update(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area !== 'local') return;
    if (
      (changes[modeKey] && changes[modeKey].newValue === false) ||
      (!manual && changes[autoKey] && changes[autoKey].newValue !== true)
    )
      return dispose();
    if (changes[closedKey]) {
      revision++;
      if (changes[closedKey].newValue === true) park();
      else resume();
      return;
    }
    if (closed) return;
    if (changes[widthKey] && !drag) setWidth(changes[widthKey].newValue);
    if (changes[hideKey]) setDelay(changes[hideKey].newValue);
  }
  function show() {
    if (!active || closed || frame || document.hidden) return;
    const focus = focusNext;
    focusNext = false;
    if (!chrome.runtime?.id) return dispose();
    const child = document.createElement('iframe');
    function fail() {
      if (!active || frame !== child) return;
      if (document.hidden) return suspend();
      dispose();
      // 自動表示やタブ復帰の失敗だけで一覧のタブを増やさない。
      if (focus && chrome.runtime?.id)
        void chrome.runtime.sendMessage('truefav:page-panel:fallback').catch(() => {});
    }
    child.title = 'TrueFav';
    child.referrerPolicy = 'no-referrer';
    child.src = chrome.runtime.getURL('page-panel.html');
    frame = child;
    child.onload = async () => {
      try {
        const ticket = await chrome.runtime.sendMessage('truefav:page-panel:request');
        if (child !== frame) return;
        if (ticket === 'closed') return park();
        if (document.hidden || ticket === 'suspend') return suspend();
        if (typeof ticket !== 'string') return fail();
        port?.close();
        // 検索語や保存内容は親に渡さない。専用ポートで表示の制御だけを行う。
        const channel = new MessageChannel();
        port = channel.port1;
        port.onmessage = ({ data }) => {
          if (port !== channel.port1) return;
          if (data?.type === 'ready') {
            clearTimeout(waiting);
            grip.title = data.resize;
            grip.setAttribute('aria-label', data.resize);
            if (focus) port.postMessage('focus');
            restartTimer();
          } else if (data === 'hide') closeAll();
          else if (data === 'suspend') {
            suspend();
            if (!document.hidden && chrome.runtime?.id)
              void chrome.runtime.sendMessage('truefav:page-panel:paused').then((status) => {
                if (active && status === 'resume') resume();
              }, dispose);
          } else if (data === 'inside' || data === 'outside') pointer(data === 'inside');
          else if (data === 'activity' && delay) restartTimer();
        };
        child.contentWindow?.postMessage(ticket, 'chrome-extension://' + chrome.runtime.id, [channel.port2]);
      } catch {
        fail();
      }
    };
    waiting = window.setTimeout(fail, 6000);
    panel.prepend(child);
    panel.hidden = false;
  }
  function reflect(s: Record<string, unknown>) {
    if (!enabled(s)) return dispose();
    if (s[closedKey] === true) return park();
    closed = false;
    if (!host.isConnected) document.documentElement.append(host);
    if (!drag) setWidth(s[widthKey]);
    setDelay(s[hideKey]);
    // 画面分割などで非選択タブでも document.hidden が false になる。
    // 一括表示時は選択を確認してから空のフレームを作り、復帰時は最新の状態で判定する。
    if (document.hidden || frame) return;
    if (focusNext) return show();
    const current = revision;
    void chrome.runtime.sendMessage('truefav:page-panel:paused').then((status) => {
      if (current === revision && status === 'resume') show();
    }, dispose);
  }
  function resume() {
    if (!chrome.runtime?.id) return dispose();
    const current = ++revision;
    void chrome.storage.local.get(keys).then((s) => {
      if (active && revision === current) reflect(s);
    }, dispose);
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? suspend() : resume()), { signal });
  window.addEventListener('pageshow', resume, { signal });
  window.addEventListener(
    'focus',
    () => {
      if (!frame) resume();
    },
    { signal },
  );
  function activated(message: unknown, sender: chrome.runtime.MessageSender) {
    if (message === 'truefav:page-panel:resume' && sender.id === chrome.runtime.id && !frame) resume();
  }
  chrome.runtime.onMessage.addListener(activated);
  chrome.storage.onChanged.addListener(update);
  env.truefavRail = { host, dispose, reopen };
  reflect(settings);
  return true;
}
