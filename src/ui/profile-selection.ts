import { uiText } from '../lib/i18n';
import { discoverProfiles, selectProfiles, setProfileSync, type Profile } from '../lib/profiles';
import { profileCredentials, type ProfileAccount, type ProfileAuth } from '../lib/profile-accounts';
import { profileStore } from '../lib/profile-cloud-store';
import { action, dialog, toast } from './dialogs';
import { button, el, icon } from './elements';

const device = () => uiText('この端末のみ', 'This device only');
const secondary = 'button secondary small';
export const accountName = (a: ProfileAccount) =>
  (a.provider === 'googledrive' ? 'Google Drive' : 'Dropbox') + ' · ' + a.address;
export function destinations(accounts: ProfileAccount[]) {
  const select = el('select', 'text-input');
  select.name = 'account';
  const local = new Option(device(), '');
  select.append(local);
  for (const a of accounts) select.append(new Option(accountName(a), a.id));
  // メインで同期中でも、追加プロファイルの保存先は本人が選ぶ。
  select.value = '';
  return select;
}

export function profileStorageOptions(
  prefs: HTMLElement,
  p: Profile,
  accounts: ProfileAccount[],
  draw: () => Promise<void>,
  onSyncSaved?: (enabled: boolean) => void,
) {
  const { id } = p.descriptor;
  if (p.account) {
    const label = el('label', 'profile-check');
    const sync = el('input');
    sync.type = 'checkbox';
    sync.checked = p.enabled;
    label.append(sync, uiText('この端末で同期', 'Sync on this device'));
    sync.addEventListener(
      'change',
      () =>
        void action(async () => {
          sync.disabled = true;
          try {
            await setProfileSync(id, p.account!, sync.checked);
          } catch (e) {
            sync.checked = !sync.checked;
            throw e;
          } finally {
            sync.disabled = false;
          }
          onSyncSaved?.(sync.checked);
        }),
    );
    prefs.append(label);
  } else if (accounts.length) {
    const choose = destinations(accounts);
    choose.value = '';
    choose.setAttribute('aria-label', uiText('保存先', 'Storage'));
    const use = button(
      uiText('同期する', 'Enable sync'),
      secondary,
      () =>
        void action(async () => {
          if (!choose.value) return;
          await setProfileSync(id, choose.value, true);
          await draw();
        }),
    );
    use.disabled = true;
    choose.onchange = () => {
      use.disabled = !choose.value;
    };
    prefs.append(choose, use);
  }
}

export function pickCloudProfiles(
  modal: HTMLDialogElement,
  rows: Profile[],
  a: ProfileAccount,
  redraw: () => Promise<void>,
  open: typeof dialog = dialog,
  auth?: ProfileAuth,
) {
  const select = button(
    uiText('この端末で選ぶ', 'Choose on this device'),
    secondary,
    () =>
      void action(async () => {
        select.disabled = true;
        try {
          const store = profileStore(await profileCredentials(a.id, auth));
          const options = await discoverProfiles(store);
          if (!modal.open) return;
          if (!options.length) {
            toast(
              uiText(
                'このアカウントには追加のプロファイルがありません。',
                'No additional profiles on this account.',
              ),
            );
            return;
          }
          const pick = open(
            uiText('この端末で同期する一覧', 'Libraries to sync on this device'),
            accountName(a),
          );
          pick.box.classList.add('profile-dialog');
          const chosen = new Set(
            rows.filter((r) => r.enabled && r.account === a.id).map((r) => r.descriptor.id),
          );
          for (const d of options) {
            const label = el('label', 'profile-check');
            const box = el('input');
            box.type = 'checkbox';
            box.checked = chosen.has(d.id);
            box.onchange = () => {
              if (box.checked) chosen.add(d.id);
              else chosen.delete(d.id);
            };
            label.append(box, icon(d.lock ? 'lock' : 'profile'), d.name);
            pick.body.append(label);
          }
          pick.body.append(
            el(
              'p',
              'profile-caption',
              uiText(
                '開いたときにカードを取得します。チェックを外しても既存のカードは削除しません。',
                'Cards download when opened. Unchecking a profile keeps existing cards.',
              ),
            ),
          );
          pick.footer.append(
            button(uiText('キャンセル', 'Cancel'), 'button secondary', () => void action(() => redraw())),
            button(
              uiText('選択を反映', 'Apply selection'),
              'button primary',
              () =>
                void action(async () => {
                  await selectProfiles(a.id, options, chosen);
                  await redraw();
                }),
            ),
          );
        } finally {
          select.disabled = false;
        }
      }),
  );

  return select;
}
