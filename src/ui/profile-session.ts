import { capturePreference, receiveProfileCaptures } from './profile-capture';
import type { DetailVisit } from '../lib/library-visit';
import { bindProfile, inProfile, libraryDatabase, openLibrary, reserveProfile } from '../lib/profile-context';
import { awaitVault, openVault } from '../lib/profile-vault';
import { profiles, type Profile, unlockProfile } from '../lib/profiles';
import { deviceRegistered, supportsDeviceUnlock, unlockWithDevice } from '../lib/profile-device';
import { passwordField, passwordInput, resetPassword } from './password-field';
export { passwordInput } from './password-field';
import { profileSessionSync, type ProfileSessionSync } from '../lib/profile-session-sync';
import { profileSyncControls } from './profile-sync-controls';
import { uiText } from '../lib/i18n';
import { library, isDemo } from './library-state';
import { dialog } from './dialogs';
import { profileBackups, profileCapacity, recoverBackupSummary, warnOnProfileSize } from './profile-health';
import { button, el, icon } from './elements';
import './styles/profiles.css';

// 送り先のIDだけを次の1回の起動に渡す。通常の起動・更新・共有・認証帰りはメイン。
const destination: unknown =
  !isDemo && !location.hash && !location.search && history.state?.truefavOpenProfile;
if (typeof destination === 'string') {
  history.replaceState(null, '', location.pathname);
  reserveProfile();
}
export function switchToProfile(id: string) {
  history.replaceState({ truefavOpenProfile: id }, '', location.pathname);
  location.reload();
}
export let currentProfile: Profile | undefined;
let key: CryptoKey | undefined;
let syncSession: ProfileSessionSync | undefined;
let leaving = false;
let stopSharing: (() => void) | undefined;
let deadline = 0;
let updateStatus = () => {};

const backLabel = () => uiText('メインに戻る', 'Back to main');
const unlockLabel = () => uiText('ロックを解除', 'Unlock');
const passwordLabel = () => uiText('パスワード', 'Password');

function back() {
  history.replaceState(null, '', location.pathname);
  location.reload();
}

export async function exitProfile() {
  if (leaving) return;
  leaving = true;
  stopSharing?.();
  syncSession?.stop();
  syncSession = undefined;
  // 復号済みのダイアログ、入力欄やプレビューを先に隠す。保存中のトランザクションは待つ。
  document.getElementById('truefav-capture-panel')?.remove();
  document.body.replaceChildren();
  try {
    const db = await libraryDatabase();
    await awaitVault(db);
    db.close();
  } catch {
    window.alert(uiText('直前の変更を保存できませんでした。', 'The last changes could not be saved.'));
  }
  key = undefined;
  back();
}

export function installTimer() {
  const profile = currentProfile;
  if (!profile) return;
  const remaining = () => !!profile.descriptor.lock && Date.now() >= deadline;
  const reset = () => {
    deadline = Date.now() + profile.idle * 60000;
  };
  reset();
  if (profile.descriptor.lock) {
    const check = () => {
      if (remaining()) void exitProfile();
    };
    for (const type of ['keydown', 'pointerdown', 'wheel', 'input', 'touchstart']) {
      document.addEventListener(
        type,
        (event) => {
          if (!event.isTrusted) return;
          if (remaining()) {
            event.stopImmediatePropagation();
            void exitProfile();
          } else reset();
        },
        { capture: true, passive: true },
      );
    }
    setInterval(check, 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) document.documentElement.classList.add('profile-obscured');
      else {
        check();
        if (!leaving) document.documentElement.classList.remove('profile-obscured');
      }
    });
    window.addEventListener('focus', check);
  }
  window.addEventListener('pagehide', () => {
    document.documentElement.classList.add('profile-obscured');
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) back();
  });
}

// 同じプロファイルを2つのタブで開き、別の版を同時に暗号化することを避ける。
function claim(id: string) {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise<boolean>((resolve, reject) => {
    void navigator.locks
      .request('truefav:profile:' + id, { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        if (lock)
          return new Promise<void>((done) =>
            window.addEventListener('pagehide', () => done(), { once: true }),
          );
      })
      .catch(reject);
  });
}
export async function enterProfile(app: HTMLElement) {
  if (typeof destination !== 'string') return true;
  const box = el('div', 'profile-landing');
  const form = el('form', 'profile-unlock');
  const message = el('p', 'profile-warning');
  message.setAttribute('role', 'alert');
  const cancel = button(backLabel(), 'button secondary', back);
  form.append(icon('heart'), el('h1', '', 'TrueFav'), message, cancel);
  box.append(form);
  app.replaceChildren(box);
  try {
    const profile = (await profiles()).find((p) => p.descriptor.id === destination);
    if (!profile) throw new Error('Missing profile');
    if (!(await claim(destination))) {
      message.textContent = uiText(
        'このプロファイルは別のタブで開いています。',
        'This profile is open in another tab.',
      );
      return false;
    }
    const { id, lock, name } = profile.descriptor;
    if (lock) {
      const registered = await deviceRegistered(profile.descriptor).catch(() => false);
      const input = passwordInput('password');
      const prompt = passwordField(passwordLabel(), input);
      const submit = button(unlockLabel(), 'button primary');
      submit.type = 'submit';
      const device = button(
        uiText('端末認証で開く', 'Use device unlock'),
        'button primary profile-device-unlock',
        undefined,
        'lock',
      );
      const controller = new AbortController();
      window.addEventListener('pagehide', () => controller.abort(), {
        once: true,
      });
      cancel.addEventListener('click', () => controller.abort(), {
        once: true,
      });
      message.before(el('p', 'profile-title', name), prompt);
      cancel.before(submit);
      // 登録済みならソフトウェアキーボードでボタンを隠さない。本人確認は選んだときだけ。
      if (registered) {
        void supportsDeviceUnlock().then((available) => {
          if (!available || !prompt.isConnected) return;
          prompt.before(device);
          submit.classList.replace('primary', 'secondary');
          if (document.activeElement === document.body) device.focus();
        });
      } else input.focus();
      key = await new Promise<CryptoKey>((resolve) => {
        const attempt = async (byDevice: boolean) => {
          if (submit.disabled || controller.signal.aborted) return;
          submit.disabled = device.disabled = input.disabled = true;
          message.textContent = '';
          const task = byDevice
            ? unlockWithDevice(profile.descriptor, controller.signal)
            : unlockProfile(profile.descriptor, input.value);
          resetPassword(input);
          try {
            const unlocked = await task;
            if (!controller.signal.aborted) resolve(unlocked);
          } catch {
            if (controller.signal.aborted) return;
            submit.disabled = device.disabled = input.disabled = false;
            message.textContent = byDevice
              ? uiText(
                  '端末認証で開けませんでした。もう一度試すか、パスワードで開いてください。',
                  'Device unlock failed. Try again or use your password.',
                )
              : uiText(
                  'ロックを解除できません。パスワードを確認してください。',
                  'Unable to unlock. Check your password.',
                );
            input.focus();
          }
        };
        device.onclick = () => void attempt(true);
        form.onsubmit = (event) => {
          event.preventDefault();
          void attempt(false);
        };
      });
    }
    const database = key ? await openVault(id, key) : await openLibrary('truefav-profile-' + id);
    bindProfile(database, profile.descriptor);
    currentProfile = profile;
    installTimer();
    box.remove();
    return true;
  } catch {
    form.replaceChildren(message, cancel);
    message.textContent = uiText(
      'プロファイルを開けませんでした。データは上書きしていません。',
      'Could not open the profile. No data was overwritten.',
    );
    return false;
  }
}

export async function syncCurrent() {
  await syncSession?.sync();
}

export function watchProfile(
  onStatus: () => void,
  lookup: (text: string) => void,
  openNote: (id: string) => boolean,
  openDetail: (target: DetailVisit) => boolean,
) {
  const p = currentProfile;
  if (!p || !inProfile()) return;
  const sessions = receiveProfileCaptures(
    p.descriptor,
    () =>
      !leaving &&
      !library.loadFailed &&
      !library.transferring &&
      (!p.descriptor.lock || Date.now() < deadline),
    lookup,
    openNote,
    openDetail,
  );
  stopSharing = sessions?.release;
  void recoverBackupSummary(p.descriptor.id).catch(() => {});
  updateStatus = onStatus;
  syncSession = profileSessionSync(p, key, {
    onBytes: warnOnProfileSize,
    onInvalid: () => void exitProfile(),
    onIdleChanged: (idle) => {
      if (idle < p.idle) deadline = Math.min(deadline, Date.now() + idle * 60000);
    },
    onStatus(state) {
      library.sync = state;
      updateStatus();
    },
  });
  void syncCurrent();
  return sessions?.changed;
}

export function profileStatusPanel(openData?: () => void) {
  const p = currentProfile;
  if (!p) return;
  const modal = dialog(p.descriptor.name);
  const status = el('p', 'profile-caption');
  const description = el(
    'p',
    'profile-caption',
    uiText(
      '新しいタブ・AI連携はメイン専用です。この一覧を閉じるかロックすると、ここへの保存と検索は止まります。',
      'New Tab and AI use Main only. Closing or locking this library stops saves and searches here.',
    ),
  );
  const detail = el('div', 'profile-column');
  const refresh = () => {
    if (!modal.box.isConnected) return;
    if (syncSession) profileSyncControls(syncSession, status, detail);
  };
  const health = el('div', 'profile-health');
  const prior = updateStatus;
  const notify = () => {
    prior();
    refresh();
    if (!syncSession?.running && modal.box.isConnected)
      health.replaceChildren(profileBackups(p), profileCapacity(p));
  };
  updateStatus = notify;
  modal.box.addEventListener(
    'close',
    () => {
      if (updateStatus === notify) updateStatus = prior;
    },
    { once: true },
  );
  health.append(profileBackups(p), profileCapacity(p));
  modal.body.append(status, detail, health);
  if (openData)
    modal.body.append(
      button(
        uiText('バックアップとデータ管理', 'Backups & data'),
        'button secondary small',
        openData,
        'download',
      ),
    );
  modal.body.append(description);
  capturePreference(modal.body, p.descriptor);
  if (p.enabled)
    modal.body.append(
      el(
        'p',
        'profile-caption',
        uiText(
          '同期が終わる前に閉じると、残りの変更はこの端末で次に開いたときに送信します。',
          'If you close before sync finishes, changes will sync next time you open this profile on this device.',
        ),
      ),
    );
  refresh();
  modal.footer.append(
    button(uiText('閉じる', 'Close'), 'button secondary', modal.close),
    button(
      p.descriptor.lock ? uiText('ロックして戻る', 'Lock and return') : backLabel(),
      'button primary',
      () => void exitProfile(),
    ),
  );
}
