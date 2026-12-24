import { isNoteUrl } from '../lib/note-url';
import { uiText } from '../lib/i18n';
import { deviceRegistered, supportsDeviceUnlock, unlockWithDevice } from '../lib/profile-device';
import { transferProfileCards, type TransferTarget } from '../lib/profile-transfer';
import { profiles, unlockProfile, type Profile, type Descriptor } from '../lib/profiles';
import type { Favorite } from '../lib/types';
import { UserError, userErrorMessage } from '../lib/user-error';
import { action, dialog } from './dialogs';
import { button, el } from './elements';
import { library, memoEditors, selected, type LibraryView } from './library-state';
import { passwordField, passwordInput, resetPassword } from './password-field';
import './styles/profile-transfer.css';

const hint = (text: string) => el('p', 'profile-caption', text);
const main = () => uiText('メイン', 'Main');
const copy = () => uiText('コピーする', 'Copy cards');
const move = () => uiText('移動する', 'Move cards');

// カードと転送手順は共通。端末固有の下書きや、解除方法だけを呼び出し元から受け取る。
interface TransferScreen {
  current(): Profile | undefined;
  dialog?: typeof dialog;
  hasDraft?(id: string): boolean;
  hasConflicts?(): boolean;
  device?: {
    available(descriptor: Descriptor): Promise<boolean>;
    unlock(descriptor: Descriptor, signal: AbortSignal): Promise<CryptoKey>;
  };
  active?(): boolean;
}
const browserUnlock = {
  available: async (descriptor: Descriptor) =>
    (await deviceRegistered(descriptor)) && (await supportsDeviceUnlock()),
  unlock: unlockWithDevice,
};

export function profileTransferButton(view: LibraryView, create: () => Promise<void>, env: TransferScreen) {
  return button(
    uiText('コピー・移動', 'Copy or move'),
    'button secondary small profile-transfer-open',
    () => void action(() => openTransfer(view, create, env)),
    'profile',
  );
}

function choice(text: string, type: 'checkbox' | 'radio' = 'checkbox') {
  const input = el('input');
  input.type = type;
  if (type === 'radio') input.name = 'operation';
  const label = el('label', 'profile-check');
  label.append(input, text);
  return { input, label };
}

// 絞り込み前に選んだカードも含む。名前は確認する時だけこの画面に表示する。
function preview(selection: Favorite[]) {
  const details = el('details', 'profile-transfer-preview');
  const list = el('ol');
  const more = button(uiText('もっと見る', 'Show more'), 'button secondary small', showMore);
  function showMore() {
    const start = list.childElementCount;
    for (const card of selection.slice(start, start + 20)) {
      const label =
        card.kind !== 'bookmark'
          ? card.text || card.author.name
          : isNoteUrl(card.url)
            ? [card.title, card.memo?.trim().slice(0, 100)].filter(Boolean).join(' · ')
            : card.title || card.url;
      list.append(
        el('li', '', label.length <= 100 ? label : label.slice(0, 100).replace(/[\uD800-\uDBFF]$/, '') + '…'),
      );
    }
    more.hidden = list.childElementCount >= selection.length;
  }
  details.ontoggle = () => {
    if (details.open && !list.childElementCount) showMore();
  };
  details.append(el('summary', '', uiText('選択したカードを確認', 'Review selected cards')), list, more);
  return details;
}

async function destinationKey(
  target: TransferTarget,
  byDevice: boolean,
  input: HTMLInputElement,
  signal: AbortSignal,
  auth: typeof browserUnlock,
) {
  if (target === 'main' || !target.descriptor.lock) return;
  const task = byDevice
    ? auth.unlock(target.descriptor, signal)
    : unlockProfile(target.descriptor, input.value);
  resetPassword(input);
  try {
    return await task;
  } catch {
    throw new UserError(
      byDevice
        ? uiText(
            '端末認証で開けませんでした。もう一度試すか、パスワードで開いてください。',
            'Device unlock failed. Try again or use your password.',
          )
        : uiText(
            'ロックを解除できません。パスワードを確認してください。',
            'Unable to unlock. Check your password.',
          ),
    );
  }
}

function report(result: Awaited<ReturnType<typeof transferProfileCards>>, moving: boolean) {
  const count = result.added.length;
  const summary = el('div', 'profile-column profile-transfer-result');
  summary.setAttribute('role', 'status');
  summary.append(
    el(
      'h3',
      '',
      moving
        ? uiText('{0}件を移動しました', 'Cards moved · {0}', result.moved)
        : uiText('{0}件をコピーしました', 'Cards copied · {0}', count),
    ),
  );
  if (moving && count > result.moved)
    summary.append(
      hint(
        uiText(
          '処理中に変更された{0}件はコピーだけ行い、元にも残しました。',
          'Cards changed during the transfer were copied and kept in the source ({0}).',
          count - result.moved,
        ),
      ),
    );
  if (result.duplicates)
    summary.append(
      hint(
        uiText(
          '転送先にカードや削除記録がある{0}件は上書きせず、元に残しました。',
          'Existing cards or deletion records at the destination were skipped ({0}). The originals were kept.',
          result.duplicates,
        ),
      ),
    );
  if (result.unavailable)
    summary.append(
      hint(
        uiText(
          '下書きのあるカード、端末ファイル、変更されたカードなど{0}件は転送していません。',
          'Skipped cards with drafts, local files, changes or incomplete data ({0}).',
          result.unavailable,
        ),
      ),
    );
  if (count)
    summary.append(
      hint(
        uiText(
          'この端末で保存を確認しました。同期を使う場合は転送先を開き、同期の完了を確認してください。',
          'Verified on this device. If you use sync, open the destination and check that sync finishes.',
        ),
      ),
    );
  return summary;
}

async function openTransfer(view: LibraryView, create: () => Promise<void>, env: TransferScreen) {
  const auth = env.device ?? browserUnlock;
  const currentProfile = env.current();
  const selection = library.posts.filter((card) => selected.has(card.id));
  if (!selection.length) return;
  if (
    selection.some((card) => env.hasDraft?.(card.id)) ||
    [...memoEditors.values()].some((form) => selected.has(form.dataset.itemId!))
  )
    throw new UserError(
      uiText('選択したカードの編集を先に終えてください。', 'Finish editing the selected cards first.'),
    );
  // 同期設定は別タブからの通知で更新される。確認開始時の値を比較用に保持する。
  const source = currentProfile ? { ...currentProfile } : 'main';
  const rows = await profiles();
  const targets = new Map<string, TransferTarget>();
  if (source !== 'main') targets.set('main', 'main');
  for (const row of rows)
    if (row.descriptor.id !== currentProfile?.descriptor.id) targets.set(row.descriptor.id, row);
  if (env.active && !env.active()) return;
  const modal = (env.dialog ?? dialog)(
    uiText('別のプロファイルへ', 'Transfer to another profile'),
    uiText(
      '転送元「{0}」 · {1}件',
      'From “{0}” · {1} selected',
      currentProfile?.descriptor.name ?? main(),
      selection.length,
    ),
  );
  modal.box.classList.add('profile-dialog', 'profile-transfer');
  const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close);
  if (!targets.size) {
    modal.body.append(
      hint(uiText('転送先のプロファイルを作成してください。', 'Create a destination profile first.')),
    );
    modal.footer.append(
      cancel,
      button(uiText('プロファイルを作成', 'Create profile'), 'button primary', () => void action(create)),
    );
    return;
  }

  const form = el('form', 'profile-column');
  form.id = 'profile-transfer-form';
  const list = el('select', 'text-input');
  list.name = 'destination';
  list.required = true;
  list.append(new Option(uiText('転送先を選択', 'Select a destination'), ''));
  for (const [id, target] of targets) {
    if (target === 'main') list.append(new Option(main(), id));
    else {
      const { name, lock } = target.descriptor;
      const duplicate = name === main() || rows.some((p) => p !== target && p.descriptor.name === name);
      list.append(new Option((lock ? '🔒 ' : '') + name + (duplicate ? ' · ' + id.slice(0, 8) : ''), id));
    }
  }
  const field = el('label', 'profile-field', uiText('転送先', 'Transfer to'));
  field.append(list);
  const choices = el('div', 'profile-transfer-choices');
  const keep = choice(copy(), 'radio');
  keep.input.checked = true;
  const remove = choice(move(), 'radio');
  remove.input.value = 'move';
  choices.append(keep.label, remove.label);
  const explain = hint('');
  const warning = el('p', 'profile-warning');
  const confirm = choice(
    uiText('暗号化されていない転送先に保存します', 'Save to this unencrypted destination'),
  );
  const pass = passwordInput('destinationPassword');
  const password = passwordField(uiText('転送先のパスワード', 'Destination password'), pass);
  const device = choice(uiText('端末認証で開く', 'Use device unlock'));
  const error = el('p', 'profile-warning');
  error.setAttribute('role', 'alert');
  const submit = button(copy(), 'button primary');
  submit.type = 'submit';
  submit.setAttribute('form', form.id);
  const controller = new AbortController();
  modal.box.addEventListener(
    'close',
    () => {
      controller.abort();
      resetPassword(pass);
    },
    { once: true },
  );
  window.addEventListener('pagehide', () => controller.abort(), { signal: controller.signal });
  let busy = false;

  function refresh() {
    const target = targets.get(list.value);
    const locked = target && target !== 'main' && !!target.descriptor.lock;
    const moving = remove.input.checked;
    explain.textContent = moving
      ? uiText(
          'この端末で保存を確認したカードだけ、元のゴミ箱に移します。30日間は復元でき、同期中は他の端末にも反映されます。以前のバックアップやAIに渡した内容は残ります。',
          'Verified copies go to the destination. Originals stay in the source trash for 30 days, including on synced devices. Existing backups and content already sent to AI remain.',
        )
      : uiText(
          '元のカードは残します。転送先のカードは上書きしません。',
          'Keep the originals. Existing cards at the destination will not be overwritten.',
        );
    warning.textContent =
      target === 'main'
        ? uiText(
            'メインの同期・AI共有・自動バックアップの設定が適用されます。',
            'Main’s sync, AI sharing and automatic backup settings will apply.',
          )
        : target?.enabled
          ? uiText(
              'この端末で転送先を開くとクラウドに同期します。',
              'Opening the destination on this device will sync it to the cloud.',
            )
          : '';
    confirm.label.hidden = !target || !currentProfile?.descriptor.lock || !!locked;
    confirm.input.required = !confirm.label.hidden;
    password.hidden = !locked || device.input.checked;
    pass.disabled = busy || password.hidden;
    submit.disabled = busy || !target || (confirm.input.required && !confirm.input.checked);
    submit.querySelector('span')!.textContent = busy
      ? uiText('保存を確認中…', 'Verifying copies…')
      : moving
        ? move()
        : copy();
  }

  list.onchange = () => {
    resetPassword(pass);
    error.textContent = '';
    device.label.hidden = true;
    device.input.checked = confirm.input.checked = false;
    const target = targets.get(list.value);
    if (target && target !== 'main' && target.descriptor.lock) {
      void auth
        .available(target.descriptor)
        .then((available) => {
          if (targets.get(list.value) === target && available) device.label.hidden = false;
        })
        .catch(() => {});
    }
    refresh();
  };
  device.label.hidden = true;
  device.input.onchange = () => {
    resetPassword(pass);
    refresh();
  };
  keep.input.onchange = remove.input.onchange = confirm.input.onchange = refresh;
  form.append(
    preview(selection),
    field,
    choices,
    explain,
    hint(
      uiText(
        'メモの変更履歴は転送されません。元のカードを完全に削除するまで、この端末の転送元に残ります。',
        'Note history stays in the source library on this device until you permanently delete the original card. It is not transferred.',
      ),
    ),
    warning,
    confirm.label,
    device.label,
    password,
    error,
  );
  modal.body.append(form);
  modal.footer.append(cancel, submit);
  refresh();
  list.focus();

  form.onsubmit = (event) => {
    event.preventDefault();
    const destination = targets.get(list.value);
    if (busy || !destination || submit.disabled) return;
    const useDevice = device.input.checked;
    const moving = remove.input.checked;
    const check = () => {
      if (
        !modal.box.open ||
        !modal.box.isConnected ||
        controller.signal.aborted ||
        (env.active && !env.active())
      )
        throw new Error('Transfer interrupted');
      if (moving && (env.hasConflicts?.() ?? library.sync.pendingMemoCount))
        throw new UserError(
          uiText('移動する前にメモの競合を解決してください。', 'Resolve note conflicts before moving cards.'),
        );
    };
    void action(async () => {
      busy = true;
      form.inert = cancel.disabled = true;
      modal.setDismissible(false);
      error.textContent = '';
      refresh();
      try {
        check();
        const key = await destinationKey(destination, useDevice, pass, controller.signal, auth);
        check();
        const result = await transferProfileCards({
          source,
          destination,
          key,
          selection,
          move: moving,
          check,
        });
        for (const id of result.added) selected.delete(id);
        if (result.moved) await view.refresh();
        else view.renderGrid();
        modal.body.replaceChildren(report(result, moving));
        const close = button(uiText('閉じる', 'Close'), 'button primary', modal.close);
        modal.footer.replaceChildren(close);
        close.focus();
      } catch (cause) {
        error.textContent = userErrorMessage(
          cause,
          uiText(
            '転送を確認できませんでした。元と転送先の一覧を確認してください。',
            'Could not verify the transfer. Check both libraries.',
          ),
        );
        error.scrollIntoView({ block: 'nearest' });
      } finally {
        busy = false;
        form.inert = cancel.disabled = false;
        modal.setDismissible(true);
        refresh();
      }
    });
  };
}
