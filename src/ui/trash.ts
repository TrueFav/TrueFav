import { currentLanguage, uiText } from '../lib/i18n';
import { isNoteUrl } from '../lib/note';
import { TRASH_TTL, updateTrash } from '../lib/client';
import { postAuthor } from '../lib/post-details';
import type { Favorite } from '../lib/types';
import { action, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, sampleBodies, selected, type LibraryView } from './library-state';

export function createTrashView({ refresh, render }: LibraryView, sidebar: HTMLElement) {
  let trashView: (() => void) | undefined;

  async function applyTrash(items: Favorite[], op: 'move' | 'restore' | 'purge') {
    if (!isDemo) {
      const count = await updateTrash(items, op);
      await refresh();
      return count;
    }

    // デモでは配列を入れ替えるだけで移動と復元を再現し、完全削除のときだけ本文も捨てる。
    const ids = new Set(items.map((item) => item.id));
    if (op === 'move') {
      library.posts = library.posts.filter((post) => !ids.has(post.id));
      library.trash.push(...items.map((post) => ({ ...post, trashedAt: new Date().toISOString() })));
    } else {
      library.trash = library.trash.filter((post) => !ids.has(post.id));
      if (op === 'restore') library.posts = library.posts.concat(items.map(({ trashedAt, ...item }) => item));
      else
        for (const id of ids) {
          library.indexes.delete(id);
          sampleBodies.delete(id);
        }
    }

    render();
    return items.length;
  }

  async function deleteSelected(ids: string[]) {
    const wanted = new Set(ids);
    const items = library.posts.filter((item) => wanted.has(item.id));

    const modal = dialog(
      uiText('{0}件をゴミ箱に移しますか？', 'Move to trash? ({0})', items.length),
      uiText(
        '30日以内に復元できます。各SNSのいいねやブックマークはそのままです。',
        'You can restore these items for 30 days. Likes and bookmarks on the original sites won’t change.',
      ),
    );
    modal.body.append(
      el(
        'p',
        '',
        uiText(
          'ゴミ箱への移動と復元は、同じ保存先のほかの端末にも反映されます。',
          'Moving and restoring items also affects other devices connected to the same storage.',
        ),
      ),
    );

    const move = button(
      uiText('ゴミ箱に移す', 'Move to trash'),
      'button danger',
      () =>
        void action(async () => {
          move.disabled = true;
          try {
            const count = await applyTrash(items, 'move');
            ids.forEach((id) => selected.delete(id));
            modal.close();
            toast(uiText('{0}件をゴミ箱に移しました', 'Moved to trash: {0}', count));
          } finally {
            move.disabled = false;
          }
        }),
      'trash',
    );

    modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), move);
  }

  function openTrash() {
    sidebar.classList.remove('open');
    const modal = dialog(
      uiText('ゴミ箱', 'Trash'),
      uiText(
        '移動から30日後に自動で完全削除します。ゴミ箱の内容は同期されますが、検索やバックアップには含まれません。',
        'Items are permanently deleted after 30 days. Trash syncs across devices and is excluded from searches and backups.',
      ),
    );

    const list = el('div', 'trash-list');
    let limit = 40;
    let busy = false;

    const apply = (items: Favorite[], op: 'restore' | 'purge') =>
      void action(async () => {
        if (busy || !items.length) return;
        if (
          op === 'purge' &&
          !window.confirm(
            uiText(
              '{0}件を完全に削除しますか？ 同期先にも反映され、元に戻せません。',
              'Permanently delete the selected items ({0})? This also deletes synced copies and cannot be undone.',
              items.length,
            ),
          )
        )
          return;

        busy = true;
        try {
          const count = await applyTrash(items, op);
          toast(
            op === 'restore'
              ? uiText('{0}件を復元しました', 'Restored: {0}', count)
              : uiText('{0}件を完全に削除しました', 'Permanently deleted: {0}', count),
          );
        } finally {
          busy = false;
        }
      });

    // 一覧は40件ずつ表示する。一括操作はまだ表示していない分も対象にする。
    const empty = button(
      uiText('ゴミ箱を空にする', 'Empty trash'),
      'button danger-quiet small',
      () => apply(library.trash, 'purge'),
      'trash',
    );
    const all = button(uiText('すべて復元', 'Restore all'), 'button secondary small', () =>
      apply(library.trash, 'restore'),
    );

    const draw = () => {
      if (!modal.box.open) return;
      list.replaceChildren();
      empty.disabled = all.disabled = !library.trash.length;
      if (!library.trash.length)
        list.append(el('p', 'panel-description', uiText('ゴミ箱は空です。', 'Trash is empty.')));

      const sorted = [...library.trash].sort((a, b) => b.trashedAt!.localeCompare(a.trashedAt!));
      for (const item of sorted.slice(0, limit)) {
        const row = el('div', 'trash-row');
        const label = item.kind === 'bookmark' ? item.title : postAuthor(item);
        const expires = new Date(Date.parse(item.trashedAt!) + TRASH_TTL).toLocaleDateString(
          currentLanguage(),
        );

        const details = el('div', 'trash-details');
        const url = isNoteUrl(item.url) ? '' : item.url;
        if (label) details.append(el('strong', '', label));
        details.append(
          el(
            'p',
            '',
            (item.text || item.memo || (item.kind === 'bookmark' && item.file?.name) || url).slice(0, 160),
          ),
          el('small', '', uiText('{0} に完全削除', 'Permanently deleted on {0}', expires)),
        );
        details.title = item.kind === 'bookmark' && item.file ? item.file.name : url;

        const controls = el('div', 'trash-controls');
        controls.append(
          button(uiText('復元', 'Restore'), 'button secondary small', () => apply([item], 'restore')),
          button(uiText('完全に削除', 'Delete forever'), 'button danger-quiet small', () =>
            apply([item], 'purge'),
          ),
        );
        row.append(details, controls);
        list.append(row);
      }

      if (library.trash.length > limit)
        list.append(
          button(uiText('さらに表示', 'Show more'), 'button secondary small', () => {
            limit += 40;
            draw();
          }),
        );
    };

    modal.body.append(list);
    modal.footer.classList.add('trash-footer');
    modal.footer.append(empty, all, button(uiText('閉じる', 'Close'), 'button primary small', modal.close));

    // 同期で一覧が変わったら、開いているゴミ箱も描き直す。
    trashView = draw;
    modal.box.addEventListener('close', () => {
      // 別のゴミ箱を開き直した場合は、新しい画面の更新処理を残す。
      if (trashView === draw) trashView = undefined;
    });
    draw();
  }

  return { openTrash, deleteSelected, refreshTrash: () => trashView?.() };
}
