import { discardLegacyFile, loadLocalFile } from '../lib/client';
import { describeFile, fileSource } from '../lib/file-card';
import { fileLink } from '../lib/file-links';
import { uiText } from '../lib/i18n';
import type { Bookmark } from '../lib/types';
import { action, dialog } from './dialogs';
import { button, download, el, icon } from './elements';
import { fileSummary } from './file-data';
import { previewFile } from './file-preview';
import type { LibraryView } from './library-state';

type ReadHandle = FileSystemFileHandle & {
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
};

// ハンドルの操作は、開くボタンを押したときだけ行う。一覧の表示や同期で許可を求めない。
async function readOriginal(handle: ReadHandle) {
  try {
    if (handle.requestPermission && (await handle.requestPermission({ mode: 'read' })) !== 'granted') return;
    return await handle.getFile();
  } catch {
    return;
  }
}

function linkedCloudFile(post: Bookmark) {
  const url = post.fileCloudUrl;
  if (!post.file || !url) return;
  const cloud = fileLink(url);
  if (!cloud || cloud.provider === 'local') return;

  const link = el('a', 'file-cloud-open', uiText('クラウドで開く', 'Open in cloud'));
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.prepend(icon('cloud'));
  link.append(el('small', '', fileSource(cloud.provider)), icon('external'));
  return link;
}

export function openFileDialog(post: Bookmark, view: LibraryView) {
  const info = post.file;
  const modal = dialog(describeFile(post)?.title ?? post.title);
  modal.box.classList.add('file-dialog');
  const content = el('div', 'file-content');
  const close = button(uiText('閉じる', 'Close'), 'button secondary', modal.close);
  modal.footer.append(close);
  if (!info) {
    modal.body.append(
      el(
        'p',
        'field-hint',
        uiText(
          'このカードにファイル情報がありません。元ファイルを新しく追加してください。',
          'This card has no file details. Add the original as a new file.',
        ),
      ),
    );
    return;
  }
  const modified = new Date(info.modified).toLocaleString();
  const details = fileSummary(info.name, info.size, modified);
  const cloud = linkedCloudFile(post);
  if (cloud) modal.body.append(cloud);
  modal.body.append(details, content);

  function unavailable() {
    content.replaceChildren(
      el(
        'p',
        'field-hint',
        uiText('この端末に開ける旧ファイルがありません。', 'No previous file is available on this device.'),
      ),
    );
  }

  // 旧版のコピーが唯一の原本かもしれない。リンクを開いて確認した人だけが削除を選べる。
  if (!cloud)
    modal.body.append(
      el(
        'p',
        'field-hint',
        uiText(
          '元のファイルをクラウドに置き、カードの編集で「別の端末で開くリンク」を登録してください。',
          'Put the file in your cloud storage and add a link for other devices in Edit file details.',
        ),
      ),
    );

  function offerDiscard() {
    if (!cloud) return;
    const discard = button(
      uiText('旧コピー・参照を削除', 'Remove old copy or reference'),
      'button secondary',
      () => {
        if (
          !confirm(
            uiText(
              'クラウドで同じファイルを開けることを確認しましたか？ このブラウザの旧コピーまたは参照を完全に削除します。カードとクラウドのファイルは残ります。',
              'Did you open the same file in the cloud? Permanently remove the old copy or reference from this browser? The card and cloud file will remain.',
            ),
          )
        )
          return;
        void action(async () => {
          await discardLegacyFile(post);
          modal.close();
          await view.refresh();
          view.render();
        });
      },
      'trash',
    );
    modal.body.append(discard);
  }

  async function show(blob: Blob) {
    if (!modal.box.open) return;
    const save = button(
      uiText('ダウンロード', 'Download'),
      'button primary',
      () => download(blob, info!.name, 'application/octet-stream'),
      'download',
    );
    modal.footer.replaceChildren(close, save);
    await previewFile(blob, info!.name, content, modal.box);
  }

  void action(async () => {
    const source = await loadLocalFile(post);
    if (!modal.box.open) return;
    if (!source) return unavailable();
    offerDiscard();
    const mode = source instanceof Blob ? uiText('コピー', 'Copy') : uiText('参照', 'Linked');
    details.replaceWith(fileSummary(info.name, info.size, mode + ' · ' + modified));
    if (source instanceof Blob) return show(source);

    // 参照したファイルは後から差し替わることがある。現在の状態を確認して表示する。
    const open = button(
      uiText('元ファイルを読み込む', 'Read original file'),
      'button primary',
      () =>
        void action(async () => {
          open.disabled = true;
          const file = await readOriginal(source);
          if (!modal.box.open) return;
          if (!file || file.name !== info.name) return unavailable();
          content.replaceChildren();
          if (file.size !== info.size || file.lastModified !== info.modified)
            content.before(
              el(
                'p',
                'field-hint',
                uiText(
                  '保存後に変更されたファイルです。現在の内容を表示します。',
                  'This file has changed. Showing its current contents.',
                ),
              ),
            );
          await show(file);
        }),
      'file',
    );
    content.append(open);
  });
}
