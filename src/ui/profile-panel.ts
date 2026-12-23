import { capturePreference } from './profile-capture';
import { uiText } from '../lib/i18n';
import { supportsDeviceUnlock } from '../lib/profile-device';
import { deviceOptions } from './profile-device';
import { profileBackups } from './profile-health';
import { userErrorMessage } from '../lib/user-error';
import {
  createProfile,
  profiles,
  setProfileSync,
  selectProfiles,
  discoverProfiles,
  setIdle,
  type Profile,
} from '../lib/profiles';
import {
  authorizeProfileAccount,
  profileAccounts,
  profileCredentials,
  removeProfileAccount,
  type ProfileAccount,
} from '../lib/profile-accounts';
import { profileStore } from '../lib/profile-cloud-store';
import { getCloudSetup } from '../lib/cloud-auth';
import { isRegisteredProvider } from '../integrations/cloud';
import { webext } from '../lib/extension';
import { action, dialog, toast } from './dialogs';
import { button, el, icon } from './elements';
import { passwordField, resetPassword } from './password-field';
import {
  currentProfile,
  exitProfile,
  passwordInput,
  profileStatusPanel,
  switchToProfile,
} from './profile-session';

const title = () => uiText('プロファイル', 'Profiles');
const mainLabel = () => uiText('メイン', 'Main');
const device = () => uiText('この端末のみ', 'This device only');
const open = () => uiText('開く', 'Open');
const lockLabel = () => uiText('ロックと暗号化', 'Lock and encrypt');
const nameLabel = () => uiText('プロファイル名', 'Profile name');
const storageLabel = () => uiText('保存先', 'Storage');
const accountName = (a: ProfileAccount) =>
  (a.provider === 'googledrive' ? 'Google Drive' : 'Dropbox') + ' · ' + a.address;
const help = (text: string) => el('p', 'profile-caption', text);
const secondary = 'button secondary small';

export function profileButton() {
  return button(title(), 'profile-menu', () => void action(() => showProfiles()), 'profile');
}

export function profileHeader(parent: HTMLElement, openData?: () => void) {
  const p = currentProfile;
  if (!p) {
    parent.append(profileButton());
    return;
  }
  const name = button(
    p.descriptor.name,
    'profile-menu',
    () => profileStatusPanel(openData),
    p.descriptor.lock ? 'lock' : 'profile',
  );
  name.title = p.descriptor.name;
  const exit = button(
    p.descriptor.lock ? uiText('ロック', 'Lock') : uiText('メインに戻る', 'Back to main'),
    'profile-exit',
    () => void exitProfile(),
    p.descriptor.lock ? 'lock' : 'arrow',
  );
  parent.append(name, exit);
}

function field(label: string, control: HTMLElement) {
  const row = el('label', 'profile-field', label);
  row.append(control);
  return row;
}

function idleSelector(initial: number) {
  const times = el('select', 'text-input');
  times.name = 'idle';
  for (const minutes of [1, 5, 15, 30]) {
    const option = el('option', '', uiText('{0}分', '{0} min', minutes));
    option.value = String(minutes);
    times.append(option);
  }
  times.value = String(initial);
  return times;
}
const idleLabel = () => uiText('操作しないときにロック', 'Lock after inactivity');
function destinations(accounts: ProfileAccount[]) {
  const select = el('select', 'text-input');
  select.name = 'account';
  const local = new Option(device(), '');
  select.append(local);
  for (const a of accounts) select.append(new Option(accountName(a), a.id));
  // メインで同期中でも、追加プロファイルの保存先は本人が選ぶ。
  select.value = '';
  return select;
}

export async function showProfiles(focus?: string) {
  if (currentProfile) return profileStatusPanel();
  const [rows, accounts] = await Promise.all([profiles(), profileAccounts()]);
  const deviceSupport = rows.some((p) => p.descriptor.lock) ? supportsDeviceUnlock() : Promise.resolve(false);
  const modal = dialog(
    title(),
    uiText(
      '開く一覧を選びます。通常の起動時はメインに戻ります。',
      'Choose a library. A new session starts in Main.',
    ),
  );
  modal.box.classList.add('profile-dialog');
  const body = modal.body;
  const list = el('div', 'profile-column');
  const base = el('div', 'profile-entry active');
  base.append(
    icon('heart'),
    el('strong', '', mainLabel()),
    el('span', 'profile-caption', uiText('使用中', 'In use')),
    profileBackups(),
  );
  list.append(base);
  if (rows.length) capturePreference(body);
  const draw = async () => {
    if (modal.box.open) await showProfiles();
  };
  function entry(p: Profile) {
    const { id, name, lock } = p.descriptor;
    const row = el('div', 'profile-entry');
    row.dataset.name = name;
    const item = el('div', 'profile-info');
    const account = accounts.find((a) => a.id === p.account);
    item.append(
      el('strong', '', name),
      el(
        'small',
        '',
        p.account
          ? account
            ? accountName(account)
            : uiText('再接続が必要です', 'Reconnect to sync')
          : device(),
      ),
    );
    const go = button(open(), secondary + ' profile-open', () => switchToProfile(id), 'arrow');
    row.append(icon(lock ? 'lock' : 'profile'), item, go, profileBackups(p));
    const prefs = el('div', 'profile-options');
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
            try {
              await setProfileSync(id, p.account!, sync.checked);
            } catch (e) {
              sync.checked = !sync.checked;
              throw e;
            }
          }),
      );
      prefs.append(label);
    } else if (accounts.length) {
      const choose = destinations(accounts);
      choose.value = '';
      choose.setAttribute('aria-label', storageLabel());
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
    if (lock) {
      const times = idleSelector(p.idle);
      times.onchange = () =>
        void action(async () => {
          await setIdle(id, Number(times.value));
        });
      prefs.append(field(idleLabel(), times));
    }
    if (prefs.childElementCount) row.append(prefs);
    if (lock) row.append(deviceOptions(p.descriptor, modal.box, deviceSupport));
    if (focus === id) row.classList.add('created');
    return row;
  }
  for (const row of rows) list.append(entry(row));
  body.append(
    list,
    help(
      uiText(
        '自動バックアップは一覧ごとに設定します。対象の一覧を開いている間だけ動作します。',
        'Set up automatic backups separately in each library. They run only while that library is open.',
      ),
    ),
  );
  if (rows.some((row) => row.account))
    body.append(
      help(
        uiText(
          '同期は選んだ一覧を開いている間だけ行います。チェックを外しても、端末とクラウドのデータは残ります。',
          'Only the open library syncs. Unchecking keeps the copies on your device and in the cloud.',
        ),
      ),
    );
  const newForm = el('form', 'profile-create');
  const name = el('input', 'text-input');
  name.name = 'profileName';
  name.maxLength = 48;
  name.required = true;
  name.autocomplete = 'off';
  const account = destinations(accounts);
  const label = el('label', 'profile-check');
  const lock = el('input');
  lock.type = 'checkbox';
  lock.name = 'lock';
  label.append(lock, lockLabel());
  const password = passwordInput('password', true);
  const confirm = passwordInput('confirm', true);
  const times = idleSelector(5);
  const security = el('fieldset', 'profile-security');
  security.append(
    passwordField(uiText('パスワード（12文字以上）', 'Password (at least 12 characters)'), password, true),
    passwordField(uiText('パスワードを再入力', 'Repeat password'), confirm),
    field(idleLabel(), times),
    help(
      uiText(
        'パスワードは復旧できません。プロファイル名と接続先情報は暗号化されません。',
        'Passwords cannot be recovered. Profile names and account details are not encrypted.',
      ),
    ),
  );
  const toggle = () => {
    security.hidden = security.disabled = !lock.checked;
    if (!lock.checked) {
      resetPassword(password);
      resetPassword(confirm);
    }
  };
  lock.onchange = toggle;
  toggle();
  const create = button(uiText('作成する', 'Create profile'), 'button primary small', undefined, 'plus');
  create.type = 'submit';
  const message = el('p', 'profile-warning');
  message.setAttribute('role', 'alert');
  newForm.append(
    el('h3', '', uiText('プロファイルを追加', 'Add a profile')),
    help(
      uiText(
        'クイック検索・サイドバー・新しいタブ・AI連携はメイン専用です。ロックした一覧の自動バックアップには別途暗号化の設定が必要です。',
        'Quick Search, sidebar, New Tab and AI use Main only. Locked profiles require separate backup encryption.',
      ),
    ),
    ...(webext()?.runtime?.id
      ? [
          help(
            uiText(
              'SNSや右クリックの保存先は、追加した一覧を開いて変更できます。',
              'Open the new library to change the destination for social and right-click saves.',
            ),
          ),
        ]
      : []),
    field(nameLabel(), name),
    field(storageLabel(), account),
    label,
    security,
    help(
      uiText(
        '空の一覧を作ります。ロックの有無は作成後に変更できません。',
        'Start with an empty library. The lock setting cannot be changed later.',
      ),
    ),
    message,
    create,
  );
  newForm.onsubmit = (e) => {
    e.preventDefault();
    if (create.disabled) return;
    message.textContent = '';
    if (
      !name.value.trim() ||
      name.value.trim() === mainLabel() ||
      rows.some((r) => r.descriptor.name === name.value.trim())
    ) {
      message.textContent = uiText('別のプロファイル名を入力してください。', 'Choose another profile name.');
      return;
    }
    if (lock.checked && (password.value !== confirm.value || password.value.trim().length < 12)) {
      message.textContent = uiText(
        '12文字以上の同じパスワードを2回入力してください。',
        'Enter the same password of at least 12 characters twice.',
      );
      return;
    }
    create.disabled = true;
    const pending = createProfile(
      name.value,
      lock.checked ? password.value : undefined,
      account.value || undefined,
      Number(times.value),
    );
    password.value = confirm.value = '';
    void pending
      .then((p) => {
        if (modal.box.open) return showProfiles(p.descriptor.id);
      })
      .catch((error) => {
        message.textContent = userErrorMessage(
          error,
          uiText(
            '作成できませんでした。設定と空き容量を確認してください。',
            'Could not create the profile. Check settings and available space.',
          ),
        );
      })
      .finally(() => {
        create.disabled = false;
      });
  };
  body.append(newForm);

  const cloud = el('div', 'profile-column');
  cloud.append(
    el('h3', '', uiText('ほかの端末から引き継ぐ', 'Use profiles from another device')),
    help(
      uiText(
        'メインの同期先を変えずに接続できます。クラウドから選ぶときは、まず名前とロックの設定だけを取得します。',
        'Connect without changing your main account. Browse profile names and lock settings before downloading cards.',
      ),
    ),
  );
  for (const a of accounts) {
    const line = el('div', 'profile-account');
    const select = button(
      uiText('この端末で選ぶ', 'Choose on this device'),
      secondary,
      () =>
        void action(async () => {
          select.disabled = true;
          try {
            const store = profileStore(await profileCredentials(a.id));
            const options = await discoverProfiles(store);
            if (!modal.box.open) return;
            if (!options.length) {
              toast(
                uiText(
                  'このアカウントには追加のプロファイルがありません。',
                  'No additional profiles on this account.',
                ),
              );
              return;
            }
            const pick = dialog(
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
              help(
                uiText(
                  '開いたときにカードを取得します。チェックを外しても既存のカードは削除しません。',
                  'Cards download when opened. Unchecking a profile keeps existing cards.',
                ),
              ),
            );
            pick.footer.append(
              button(
                uiText('キャンセル', 'Cancel'),
                'button secondary',
                () => void action(() => showProfiles()),
              ),
              button(
                uiText('選択を反映', 'Apply selection'),
                'button primary',
                () =>
                  void action(async () => {
                    await selectProfiles(a.id, options, chosen);
                    await showProfiles();
                  }),
              ),
            );
          } finally {
            select.disabled = false;
          }
        }),
    );
    line.append(
      el('strong', '', accountName(a)),
      select,
      button(
        uiText('再接続', 'Reconnect'),
        secondary,
        () =>
          void action(async () => {
            await authorizeProfileAccount(a.provider, a.id);
            await draw();
          }),
      ),
    );
    if (!a.main)
      line.append(
        button(
          uiText('接続を解除', 'Disconnect'),
          secondary,
          () =>
            void action(async () => {
              await removeProfileAccount(a.id);
              await draw();
            }),
        ),
      );
    cloud.append(line);
  }
  const connect = el('div', 'profile-options');
  const setup = getCloudSetup();
  for (const provider of ['googledrive', 'dropbox'] as const) {
    if (!isRegisteredProvider(provider)) continue;
    if (!(provider === 'googledrive' ? setup.googleConfigured : setup.dropboxConfigured)) continue;
    const label = provider === 'googledrive' ? 'Google Drive' : 'Dropbox';
    const add = button(
      uiText('{0}に接続', 'Connect to {0}', label),
      secondary,
      () =>
        void action(async () => {
          add.disabled = true;
          try {
            const linked = await authorizeProfileAccount(provider);
            if (linked) {
              await draw();
              toast(accountName(linked));
            }
          } finally {
            add.disabled = false;
          }
        }),
      'cloud',
    );
    connect.append(add);
  }
  cloud.append(connect);
  if (setup.googleConfigured && webext()?.runtime?.id)
    cloud.append(
      help(
        uiText(
          '拡張版のGoogle Drive接続にはChromeが選んだアカウントを使います。別のGoogleアカウントを選ぶにはWeb版をご利用ください。',
          'The extension uses the Google account selected by Chrome for Drive. Use the web app to choose another Google account.',
        ),
      ),
    );
  body.append(cloud);
  modal.footer.append(button(uiText('閉じる', 'Close'), 'button secondary', modal.close));
  if (focus) list.querySelector<HTMLButtonElement>('.created .profile-open')?.focus();
}
