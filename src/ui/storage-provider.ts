import type { CloudProvider } from '../lib/cloud-auth';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { el, icon } from './elements';
import { providerNames, web } from './library-state';

// この表はサービスごとの表示だけを担当する。接続の可否や順序は同梱したクラウド連携が決める。
// 設定を開くたびに現在の言語で表示できるよう、説明文は表示時に組み立てる。
interface CloudInfo {
  mark: string;
  description(): string;
  permissionNote?(): string;
}
const clouds: Record<Exclude<CloudProvider, 'remotestorage'>, CloudInfo> = {
  googledrive: {
    mark: 'G',
    description: () =>
      uiText(
        'マイドライブの「remotestorage / truefav」フォルダに保存します。',
        'Files are stored in My Drive under remotestorage / truefav.',
      ),
    permissionNote: () =>
      uiText(
        'TrueFavが作成したファイルと、あなたがTrueFavにアクセスを許可したファイルだけを閲覧・編集できます。',
        'TrueFav can only access files it creates or files you explicitly allow.',
      ),
  },
  dropbox: {
    mark: 'D',
    description: () =>
      uiText(
        'Dropboxアカウントで接続して、専用のアプリフォルダへ保存します。',
        'Connect your Dropbox account to save to a dedicated app folder.',
      ),
  },
};

export function providerMark(provider: CloudProvider) {
  const mark = el('span', `provider-mark ${provider}`);
  if (provider === 'remotestorage') mark.append(icon('cloud'));
  else mark.textContent = clouds[provider].mark;
  return mark;
}

function unavailableNotice() {
  return el(
    'p',
    'field-hint',
    uiText(
      'この拡張版では接続できません。Web版またはJSONLでの移行をご利用ください。',
      'Unavailable in this extension. Use the web app or transfer via JSONL.',
    ),
  );
}

function appendAddressField(form: HTMLFormElement, canLogin: boolean, draft: string) {
  const label = el('label', 'field-label', uiText('remoteStorageのアドレス', 'remoteStorage address'));
  label.htmlFor = 'storage-address';
  const input = el('input', 'text-input');
  input.id = 'storage-address';
  input.type = 'text';
  input.autocomplete = 'off';
  input.placeholder = uiText('あなたのID@保存先のドメイン', 'you@provider.example');
  input.value = draft;
  input.required = true;

  if (!canLogin) form.append(unavailableNotice());
  form.append(
    label,
    input,
    el(
      'p',
      'field-hint',
      uiText(
        'remoteStorage対応サービスのアドレスを入力してください。保存先の認証画面で接続を許可します。',
        'Enter your remoteStorage address and approve access on your provider’s page.',
      ),
    ),
  );

  // 接続先はアドレスごとに異なる。ブラウザが許可を求める前に範囲を伝える。
  if (!web && webext()?.runtime?.id && canLogin) {
    form.append(
      el(
        'p',
        'field-hint',
        uiText(
          '接続先がサービスごとに異なるため、拡張版ではすべてのHTTPSサイトへのアクセス許可を求めます。',
          'Providers use different servers, so this extension requests access to all HTTPS sites.',
        ),
      ),
    );
  }

  return input;
}

export function appendProviderFields(
  form: HTMLFormElement,
  provider: CloudProvider,
  configured: boolean,
  address: string,
) {
  if (provider === 'remotestorage') return appendAddressField(form, configured, address);

  if (!configured) {
    // 認証の設定は配布元が行う。接続できない保存先への切り替えは促さない。
    form.append(
      el(
        'p',
        'provider-description',
        uiText(
          'この版では{0}に接続できません。',
          '{0} is unavailable in this version.',
          providerNames[provider],
        ),
      ),
    );

    return;
  }

  const info = clouds[provider];
  form.append(
    el('h4', 'provider-heading', providerNames[provider]),
    el('p', 'provider-description', info.description()),
  );
  if (info.permissionNote) {
    const note = el('div', 'provider-permission-note');
    note.append(icon('cloud'), el('p', '', info.permissionNote()));
    form.append(note);
  }
}
