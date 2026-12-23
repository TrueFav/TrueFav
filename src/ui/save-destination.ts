import { uiText } from '../lib/i18n';
import { el } from './elements';
import { isDemo } from './library-state';
import { currentProfile } from './profile-session';

// すでに開いた一覧の中でだけ名前を表示する。SNSや他のページへは渡さない。
export function showSaveDestination(parent: HTMLElement) {
  if (isDemo) return;
  const name = currentProfile?.descriptor.name ?? uiText('メイン', 'Main');
  parent.append(el('p', 'save-destination', uiText('保存先は「{0}」です', 'Saving to “{0}”', name)));
}
