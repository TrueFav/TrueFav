import { browseLabel as label } from '../lib/card-browse-labels';
import { detailLabel } from '../lib/card-detail-labels';
import { detailTarget } from '../lib/card-detail-target';
import { cardHeading, cardSource } from '../lib/card-heading';
import { openedProfile } from '../lib/profile-context';
import { changeRecentCards, recentCards } from '../lib/recent-cards';
import type { Favorite } from '../lib/types';
import { currentDialog, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library } from './library-state';
import './styles/card-browse.css';

export function showRecentCards(open: (card: Favorite) => void, create = dialog) {
  if (isDemo || currentDialog?.open) return;
  const profile = openedProfile();
  const { box, body, close } = create(label.recent());
  body.classList.add('recent-cards');
  const valid = () => openedProfile() === profile && !library.loadFailed;
  const active = () => box.open && valid();
  const failed = () => {
    if (box.open) toast(label.error(), true);
  };

  async function render() {
    const history = await recentCards();
    if (!active()) return;
    const recorded = history?.entries.length || history?.position;
    const controls = el('div', 'recent-controls');
    async function change(action: 'start' | 'stop' | 'clear') {
      if (!active() || controls.inert) return;
      if (recorded && !window.confirm(label.confirm())) return;
      controls.inert = true;
      try {
        await changeRecentCards(action);
        if (active()) await render();
      } catch {
        controls.inert = false;
        failed();
      }
    }
    if (history) {
      controls.append(button(label.stop(), 'button secondary recent-stop', () => void change('stop')));
      if (recorded)
        controls.append(button(label.clear(), 'button secondary recent-clear', () => void change('clear')));
    } else controls.append(button(label.start(), 'button primary recent-start', () => void change('start')));
    const list = el('ol', 'recent-list');
    for (const ref of history?.entries ?? []) {
      const card = detailTarget(library.posts, ref);
      if (!card) continue;
      const heading = cardHeading(card);
      const row = el('li');
      const entry = button(heading.title, 'recent-card', () => {
        if (!active()) return;
        box.addEventListener(
          'close',
          () => {
            if (!valid() || currentDialog?.open || document.body.hidden) return;
            const target = detailTarget(library.posts, ref);
            if (target) open(target);
            else toast(detailLabel.missing(), true);
          },
          { once: true },
        );
        close();
      });
      entry.append(el('small', '', cardSource(card, heading)));
      row.append(entry);
      list.append(row);
    }
    body.replaceChildren(el('p', '', label.help()));
    if (!profile) body.append(el('p', '', label.position()));
    body.append(controls);
    body.append(list.childElementCount ? list : el('p', '', history ? label.empty() : label.off()));
  }
  void render().catch(failed);
}
