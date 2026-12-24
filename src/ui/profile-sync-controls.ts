import { uiText } from '../lib/i18n';
import type { ProfileSessionSync } from '../lib/profile-session-sync';
import { action } from './dialogs';
import { button, el } from './elements';
import { openProfileSync } from './profile-sync-summary';

export function profileSyncControls(session: ProfileSessionSync, status: HTMLElement, detail: HTMLElement) {
  const state = session.state;
  const summary = openProfileSync(state, state.status === 'connected' ? state.address : undefined);
  status.textContent = state.message ? summary + ' · ' + state.message : summary;
  detail.replaceChildren();
  const c = session.conflict;
  if (c) {
    detail.append(el('h3', '', uiText('残すメモを選んでください', 'Choose which note to keep')));
    for (const choice of ['local', 'remote'] as const) {
      detail.append(
        el('pre', 'profile-choice', choice === 'local' ? c.localMemo : c.remoteMemo),
        button(
          choice === 'local'
            ? uiText('端末のメモを残す', 'Keep device note')
            : uiText('クラウドのメモを残す', 'Keep cloud note'),
          'button secondary',
          () =>
            void action(async () => {
              await session.choose(c, choice);
            }),
        ),
      );
    }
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
