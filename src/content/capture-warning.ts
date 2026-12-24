import { currentLanguage, uiText } from '../lib/i18n';
import { userErrorMessage } from '../lib/user-error';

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
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .actions button {
    width: auto;
    min-height: 36px;
    height: auto;
    margin: 0;
    padding: 6px 12px;
    border: 1px solid #bd975e;
    font: inherit;
    font-weight: 600;
  }
  .actions .review { color: white; background: #864208; border-color: #864208; }
  .actions .review:hover { background: #683000; }
  .actions button:disabled { opacity: .65; cursor: wait; }
`;

interface RecoveryOptions {
  candidate(): string | undefined;
  open(url?: string): Promise<void>;
}

// 保存画面の外側を押すと編集中の内容が閉じるため、保存画面とは同時に表示しない。
export function showCaptureWarning(doc: Document, recovery?: RecoveryOptions): () => void {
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
  if (recovery) {
    const link = recovery.candidate();
    const fallback = details.textContent;
    const actions = doc.createElement('div');
    actions.className = 'actions';
    const open = (label: string, url?: string) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', async (event) => {
        if (!event.isTrusted || !host.isConnected || button.disabled) return;
        if (url && recovery.candidate() !== url) {
          button.remove();
          details.textContent = fallback;
          return;
        }
        const buttons = actions.querySelectorAll('button');
        for (const control of buttons) control.disabled = true;
        try {
          await recovery.open(url);
          close();
        } catch (error) {
          // 別の保存先や編集中の画面に応じた案内を残す。通信エラーの生の文面は出さない。
          details.textContent = userErrorMessage(error, fallback);
          for (const control of buttons) control.disabled = false;
          schedule();
        }
      });
      actions.append(button);
      return button;
    };
    if (link) {
      details.textContent = uiText(
        '保存済みならカードを開きます。未保存なら、投稿のURLを確認してから保存できます。',
        'Open the saved card or review the post URL before saving it.',
      );
      open(uiText('投稿を確認', 'Review post'), link).className = 'review';
    }
    open(uiText('一覧を開く', 'Open library'));
    panel.append(actions);
  }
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
