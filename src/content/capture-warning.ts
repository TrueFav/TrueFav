import { currentLanguage, uiText } from '../lib/i18n';

const style = /* CSS */ `
  :host { all: initial; color-scheme: light; }
  .notice {
    box-sizing: border-box;
    max-height: calc(100dvh - 24px);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 10px 16px 16px;
    border: 1px solid #e5bd77;
    border-radius: 16px;
    background: #fff9ed;
    color: #513e29;
    box-shadow: 0 8px 32px #49372d24;
    overflow-wrap: anywhere;
    font: 14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans JP",sans-serif;
  }
  .header { display: flex; align-items: center; color: #854c08; font-weight: 700; }
  .heart { margin-right: 6px; color: #c65239; font-size: 17px; }
  strong { display: block; font-size: 15px; color: #613802; }
  p { margin: 5px 0 0; }
  button {
    width: 34px;
    height: 34px;
    margin: 0 -6px 0 auto;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: 22px/1 sans-serif;
    cursor: pointer;
  }
  button:hover { background: #f7e9cc; }
  button:focus-visible { outline: 2px solid #854c08; }
`;

// 保存画面の外側を押すと編集中の内容が閉じるため、保存画面とは同時に表示しない。
export function showCaptureWarning(doc: Document): () => void {
  const win = doc.defaultView;
  if (!win || doc.getElementById('truefav-capture-panel') || doc.getElementById('truefav-capture-warning'))
    return () => {};

  const host = doc.createElement('div');
  host.id = 'truefav-capture-warning';
  Object.assign(host.style, {
    position: 'fixed',
    zIndex: '2147483646',
    display: 'block',
    width: '356px',
    maxWidth: 'calc(100vw - 24px)',
    bottom: '12px',
    right: '12px',
  });
  const shadow = host.attachShadow({ mode: 'closed' });
  const css = doc.createElement('style');
  css.textContent = style;
  const panel = doc.createElement('div');
  panel.className = 'notice';
  panel.lang = currentLanguage();
  const header = doc.createElement('div');
  header.className = 'header';
  const heart = doc.createElement('span');
  heart.className = 'heart';
  heart.setAttribute('aria-hidden', 'true');
  heart.textContent = '♥';
  const dismiss = doc.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', uiText('閉じる', 'Close'));
  dismiss.textContent = '×';
  header.append(heart, 'TrueFav', dismiss);
  const message = doc.createElement('div');
  message.setAttribute('role', 'status');
  message.setAttribute('aria-atomic', 'true');
  panel.append(header, message);
  shadow.append(css, panel);
  doc.documentElement.append(host);

  const title = doc.createElement('strong');
  title.textContent = uiText('自動保存を確認できませんでした', 'Couldn’t confirm the automatic save');
  const details = doc.createElement('p');
  details.textContent = uiText(
    'SNSの表示変更で保存できなかった可能性があります。TrueFavの一覧を確認し、見当たらなければ「URLを追加」に投稿のリンクを貼り付けてください。',
    'The site’s layout may have changed. Check your TrueFav list. If the post is missing, paste its link in Add URL.',
  );
  message.append(title, details);

  let timer: number | undefined;
  const close = () => {
    win.clearTimeout(timer);
    host.remove();
  };
  // 読んでいる途中やキーボードで操作中は閉じない。ページのフォーカスは移動しない。
  let hovered = false;
  const schedule = () => {
    win.clearTimeout(timer);
    if (host.isConnected && !hovered && !shadow.activeElement) timer = win.setTimeout(close, 18000);
  };
  const onPointer = (event: PointerEvent) => {
    hovered = event.type === 'pointerenter';
    schedule();
  };
  panel.addEventListener('pointerenter', onPointer);
  panel.addEventListener('pointerleave', onPointer);
  panel.addEventListener('pointercancel', onPointer);
  panel.addEventListener('focusin', schedule);
  panel.addEventListener('focusout', schedule);
  panel.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.isComposing) close();
  });
  panel.addEventListener('click', (event) => event.stopPropagation());
  dismiss.addEventListener('click', close);
  schedule();
  return close;
}
