import { uiText } from '../lib/i18n';
import { button, el } from './elements';

let nextId = 0;
const watching = new WeakSet<Document>();

function reveal(input: HTMLInputElement, toggle: HTMLButtonElement, visible: boolean) {
  input.type = visible ? 'text' : 'password';
  toggle.textContent = visible ? uiText('隠す', 'Hide') : uiText('表示', 'Show');
  toggle.setAttribute(
    'aria-label',
    visible ? uiText('パスワードを隠す', 'Hide password') : uiText('パスワードを表示', 'Show password'),
  );
}

// 送信失敗やタブを開き直したときに、入力内容が見えたままにならないようにする。
// 画面の共通イベントに個別の入力欄を保持しない。
function conceal(root: ParentNode) {
  for (const input of root.querySelectorAll<HTMLInputElement>('.password-control input[type=text]'))
    reveal(input, input.nextElementSibling as HTMLButtonElement, false);
}

function watch(doc: Document) {
  if (watching.has(doc)) return;
  watching.add(doc);
  doc.addEventListener('submit', (event) => conceal(event.target as HTMLFormElement), true);
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) conceal(doc);
  });
  doc.defaultView?.addEventListener('pagehide', () => conceal(doc));
}

export function passwordField(label: string, input: HTMLInputElement, suggestPhrase = false) {
  const row = el('div', 'profile-field');
  const caption = el('label', '', label);
  input.id ||= 'password-field-' + ++nextId;
  caption.htmlFor = input.id;
  caption.id = input.id + '-label';
  input.autocapitalize = 'off';
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;
  const control = el('div', 'password-control');
  const toggle = button('', 'password-toggle', () => {
    if (!input.disabled) reveal(input, toggle, input.type === 'password');
  });
  toggle.setAttribute('aria-controls', input.id);
  toggle.setAttribute('aria-describedby', caption.id);
  reveal(input, toggle, false);
  control.append(input, toggle);
  row.append(caption, control);
  if (suggestPhrase) {
    const hint = el(
      'p',
      'profile-caption password-hint',
      uiText(
        '日本語も使えます。関係のない単語をいくつかつないで、覚えやすい長いフレーズにしましょう。英数字や記号は不要です。',
        'Combine unrelated words into a long phrase you can remember. You can use your own language. Numbers and symbols are optional.',
      ),
    );
    hint.id = input.id + '-hint';
    input.setAttribute('aria-describedby', hint.id);
    row.append(hint);
  }
  watch(input.ownerDocument);
  return row;
}

export function resetPassword(input: HTMLInputElement) {
  input.value = '';
  if (input.type === 'text') reveal(input, input.nextElementSibling as HTMLButtonElement, false);
}

export function passwordInput(name: string, create = false) {
  const input = el('input', 'text-input');
  input.type = 'password';
  input.autocomplete = create ? 'new-password' : 'current-password';
  input.maxLength = 1024;
  input.required = true;
  input.name = name;
  return input;
}
