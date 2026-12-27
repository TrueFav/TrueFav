import { uiText } from '../lib/i18n';
import type { ProfileSessionSync } from '../lib/profile-session-sync';
import { action } from './dialogs';
import { button, el } from './elements';
import { library } from './library-state';
import { appendMemoChoices, memoComparison } from './memo-comparison';
import { openProfileSync } from './profile-sync-summary';

export function profileSyncControls(session: ProfileSessionSync, status: HTMLElement, detail: HTMLElement) {
  const state = session.state;
  const summary = openProfileSync(state, state.status === 'connected' ? state.address : undefined);
  status.textContent = state.message ? summary + ' · ' + state.message : summary;
  detail.replaceChildren();
  const c = session.conflict;
  if (c) {
    const notes = memoComparison(c, library.posts, 'profile-choice');
    detail.append(el('h3', '', uiText('残すメモを選んでください', 'Choose which note to keep')));
    appendMemoChoices(detail, notes, (choice) =>
      button(
        choice === 'local'
          ? uiText('端末のメモを残す', 'Keep device note')
          : uiText('クラウドのメモを残す', 'Keep cloud note'),
        'button secondary',
        () => void action(() => session.choose(c, choice)),
      ),
    );
  } else if (state.status !== 'local') {
    const sync = button(
      uiText('今すぐ同期', 'Sync now'),
      'button secondary',
      async () => {
        sync.disabled = true;
        await session.sync();
      },
      'refresh',
    );
    sync.disabled = session.running;
    detail.append(sync);
  }
}
