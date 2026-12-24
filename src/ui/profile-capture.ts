import { webext } from '../lib/extension';
import type { DetailVisit } from '../lib/library-visit';
import { listCardPins, onPinsChanged, setCardPin } from '../lib/pins';
import { serveProfileSearch } from '../lib/profile-search';
import { captureKey, captureDefault, listenForCaptures, profileSaved } from '../lib/profile-capture';
import { prepareCapture } from '../lib/profile-capture-draft';
import { tagSuggestions } from '../lib/query';
import { authorHistory } from '../lib/author-history';
import { commitReview, listLibraryPosts } from '../lib/repository';
import { SavedLinkError } from '../lib/saved-link';
import { uiText } from '../lib/i18n';
import { CapturePopover } from '../content/popover';
import type { Descriptor } from '../lib/profiles';
import { action, toast } from './dialogs';
import { button, el } from './elements';
import { library, web } from './library-state';

export function capturePreference(parent: HTMLElement, profile?: Descriptor) {
  if (web || !webext()?.storage?.local || !navigator.locks) return;
  const label = el('p', 'profile-caption');
  const set = button(
    '',
    'button secondary small',
    () =>
      void action(async () => {
        await webext().storage.local.set({ [captureKey]: profile?.id ?? '' });
        await refresh();
      }),
  );
  let revision = 0;
  const refresh = async () => {
    const ticket = ++revision;
    const id = await captureDefault();
    if (ticket !== revision) return;
    const selected = id === (profile?.id ?? '');
    label.textContent = selected
      ? uiText(
          'SNS・右クリック保存の既定の保存先です。',
          'Default destination for social and right-click saves.',
        )
      : uiText(
          '保存前の確認で、今回だけの保存先も選べます。',
          'You can also choose a destination for one save during review.',
        );
    set.textContent = profile
      ? uiText('この一覧を既定の保存先にする', 'Make this library the default')
      : uiText('既定の保存先をメインに戻す', 'Reset the default to Main');
    set.hidden = selected;
  };
  set.hidden = true;
  parent.append(label, set);
  const update = () =>
    void refresh().catch(() => {
      set.hidden = true;
      label.textContent = uiText('保存先を確認できません。', 'Could not check the destination.');
    });
  update();
  const sync = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && captureKey in changes) update();
  };
  const dialog = parent.closest('dialog');
  if (dialog) {
    webext().storage.onChanged.addListener(sync);
    dialog.addEventListener('close', () => webext().storage.onChanged.removeListener(sync), { once: true });
  }
}

export function receiveProfileCaptures(
  profile: Descriptor,
  available: () => boolean,
  lookup: (text: string) => void,
  openNote: (id: string) => boolean,
  openDetail: (target: DetailVisit) => boolean,
) {
  if (web || !navigator.locks) return;
  const owner = { id: profile.id, name: profile.name, session: crypto.randomUUID() };
  const busy = () => document.querySelector('dialog[open],#truefav-capture-panel');
  async function focus(text?: string, note?: string, detail?: DetailVisit) {
    if (!available() || busy()) return false;
    const tab = await webext().tabs.getCurrent();
    if (!tab?.id || !available()) return false;
    await webext().tabs.update(tab.id, { active: true });
    await webext().windows.update(tab.windowId, { focused: true });
    if (!available() || busy()) return false;
    if (detail) return openDetail(detail);
    if (note) return openNote(note);
    if (text) lookup(text);
    return true;
  }
  // 解除済みの一覧と同じ配列を使う。サイドバー用の二重読み込みや復号済みカードの複製を避ける。
  const search = serveProfileSearch(owner, available, async () => library.posts, focus, {
    list: listCardPins,
    set: setCardPin,
  });
  const stopPins = onPinsChanged(search.changed);
  const editor = new CapturePopover({
    profileName: profile.name,
    tags: async () => tagSuggestions(await listLibraryPosts()).slice(0, 100),
    authors: async (q, id, offset) => authorHistory(await listLibraryPosts(), q, id, offset, true),
    confirm: async (draft, changes) => {
      if (!available()) throw new Error('Profile closed');
      await commitReview(draft, changes, draft.review?.article);
      if (available()) toast(profileSaved(profile.name));
    },
    save: async () => {
      throw new Error('Review required');
    },
  });
  const stop = listenForCaptures(
    profile.id,
    available,
    async (input, preview) => {
      if (preview && busy()) return 'unavailable';
      try {
        const card = await prepareCapture(input, preview);
        if (!preview) return 'saved';
        if (!card.review || !(await focus()) || !available()) return 'unavailable';
        editor.showCapture(card, undefined, true);
        return 'review';
      } catch (error) {
        if (error instanceof SavedLinkError) return error.trashed ? 'trash' : 'duplicate';
        return 'failed';
      }
    },
    owner,
  );
  const release = () => {
    stopPins();
    search.stop();
    stop();
  };
  window.addEventListener('pagehide', release, { once: true });
  return { release, changed: search.changed };
}
