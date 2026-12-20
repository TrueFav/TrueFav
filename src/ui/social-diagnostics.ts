import { uiText } from '../lib/i18n';
import type { SocialStatus } from '../lib/social-diagnostics';
import { button, el } from './elements';

function statusText(state: SocialStatus | 'checking') {
  switch (state) {
    case 'checking':
      return uiText('連携を確認中…', 'Checking integration…');
    case 'off':
      return uiText('連携オフ', 'Integration off');
    case 'denied':
      return uiText(
        'アクセス未許可。連携するにはスイッチをオンにして許可してください。',
        'No site access. Turn on the switch and allow access to connect.',
      );
    case 'permission':
      return uiText(
        'アクセス権がありません。一度オフにし、再びオンにして許可してください。',
        'Site access is missing. Switch off, then on again and allow access.',
      );
    case 'unregistered':
      return uiText(
        '連携が登録されていません。一度オフにしてから、もう一度オンにしてください。',
        'Integration not registered. Switch off, then on again.',
      );
    case 'noActions':
      return uiText('保存のきっかけにする操作を選んでください。', 'Choose at least one save action.');
    case 'noTabs':
      return uiText(
        '設定済み。通常のタブでサイトを開き、再確認してください。',
        'Configured. Open the site in a regular tab and check again.',
      );
    case 'xUnverified':
      return uiText(
        'Xのタブは未確認です。Xを再読み込みし、「状態を再確認」を押してください。',
        'X tabs are unconfirmed. Reload X and click Check status again.',
      );
    case 'xNoReply':
      return uiText(
        'Xから応答がありません。同じブラウザの通常タブでXを開き、拡張機能の設定でx.comへのアクセスが許可されているか確認してください。',
        'No reply from X. Open X in a regular tab in this browser and check that the extension has access to x.com.',
      );
    case 'xResponded':
      return uiText(
        'Xのタブから応答があり、操作設定が一致しました。実際の保存は未確認です。',
        'An X tab responded with matching settings. Saving has not been tested.',
      );
    case 'loading':
      return uiText(
        'タブの読み込み待ちです。サイトを表示してから再確認してください。',
        'Waiting for the tab. View the site, then check again.',
      );
    case 'ready':
      return uiText('連携中のタブで設定を確認しました。', 'Settings confirmed in open tabs.');
    case 'captureWarning':
      return uiText(
        'SNSの表示変更で自動保存できなかった可能性があります。TrueFavの一覧を確認し、投稿がなければ「URLを追加」に投稿のリンクを貼り付けてください。',
        'A change to the site may have prevented auto-save. Check your TrueFav list. If the post is missing, paste its link into Add URL.',
      );
    case 'partial':
      return uiText(
        '一部のタブで未確認です。サイトを再読み込みしてから再確認してください。',
        'Some tabs are unconfirmed. Reload the site and check again.',
      );
    case 'reload':
      return uiText(
        'タブで設定を確認できません。サイトを再読み込みしてから再確認してください。',
        'Tab settings unconfirmed. Reload the site and check again.',
      );
    case 'unknown':
      return uiText(
        '状態を取得できません。SNS連携の設定を開き直してください。',
        'Status unavailable. Reopen Social sites.',
      );
  }
}

export function showSocialStatus(element: HTMLElement, state: SocialStatus | 'checking') {
  element.dataset.status = state;
  if (state === 'captureWarning') element.setAttribute('role', 'status');
  else element.removeAttribute('role');
  element.textContent = statusText(state);
}

export function socialCheckBar(checks: (() => Promise<void>)[]) {
  const bar = el('div', 'social-check-bar');
  const hint = el(
    'p',
    'field-hint',
    uiText(
      '通常のタブで連携設定と自動保存の警告を確認します。投稿の読み取りやテスト保存は行いません。',
      'Check integration settings and auto-save warnings in regular tabs. This check does not read or save posts.',
    ),
  );
  const check = button(uiText('状態を再確認', 'Check status again'), 'button secondary small', async () => {
    check.disabled = true;
    try {
      await Promise.all(checks.map((run) => run()));
    } finally {
      check.disabled = false;
    }
  });
  bar.append(hint, check);
  return bar;
}
