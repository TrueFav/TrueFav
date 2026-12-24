import { UserError } from '../lib/user-error';
import { clearFileCache, findFileByDigest, loadFileCache, setFileCache, type FileCache } from '../lib/client';
import { cacheTarget } from '../lib/file-cache';
import { fileFormat, fileSize } from '../lib/file-card';
import { deriveFile, identifyFile } from '../lib/file-derivatives';
import { fileType } from '../lib/file-links';
import { uiText } from '../lib/i18n';
import { cloudFileAccess } from '../lib/sync';
import type { Bookmark } from '../lib/types';
import { action, dialog, toast } from './dialogs';
import { button, el, icon } from './elements';
import type { LibraryView } from './library-state';

export function fileSummary(name: string, size: number, mode?: string) {
  const line = el('div', 'file-details');
  line.append(
    icon('file'),
    el('strong', '', name),
    el('span', '', [fileFormat(fileType(name)), fileSize(size), mode].filter(Boolean).join(' · ')),
  );
  return line;
}

// 同じ内容を別タブから同時に選んでも、最初の保存を待ってから重複を確かめる。
export async function withFile(
  file: File,
  signal: AbortSignal,
  post: Bookmark | undefined,
  save: (cache: FileCache) => Promise<void>,
) {
  const identity = await identifyFile(file);
  signal.throwIfAborted();
  const run = async () => {
    const other = await findFileByDigest(identity.sha256);
    if (other && other.id !== post?.id)
      throw new UserError(
        other.trashedAt
          ? uiText(
              'このファイルはゴミ箱にあります。先にカードを復元してください。',
              'This file is in the trash. Restore its card first.',
            )
          : uiText(
              'このファイルは保存済みです。既存のカードを開いてください。',
              'This file is already saved. Open its existing card.',
            ),
      );
    const data = await deriveFile(file, identity, signal);
    signal.throwIfAborted();
    await save(data);
  };
  if (navigator.locks) await navigator.locks.request('truefav-file-' + identity.sha256, { signal }, run);
  else await run();
}

export function fileInput(onPick: (file: File) => void) {
  const input = el('input');
  input.type = 'file';
  input.hidden = true;
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) onPick(file);
  });
  return input;
}

export const dataTitle = () => uiText('表紙と検索情報', 'Cover and search data');

export function manageFileData(
  post: Bookmark,
  view: Pick<LibraryView, 'refresh' | 'render'>,
  openDialog = dialog,
) {
  const url = cacheTarget(post);
  if (!url) return;
  const modal = openDialog(
    dataTitle(),
    uiText(
      'この端末だけで使います。原本や本文は保存しません。ファイルの更新後は作り直してください。',
      'Only on this device. The original and full text are not kept. Rebuild after changes.',
    ),
  );
  const controller = new AbortController();
  const signal = controller.signal;
  modal.box.addEventListener('close', () => controller.abort(), { once: true });
  const current = el('div');
  const choices = el('div', 'file-chooser');
  const state = el('p', 'field-hint');
  state.setAttribute('role', 'status');
  const input = fileInput((file) => build(async () => file));
  const local = button(
    uiText('同じファイルを選ぶ', 'Select the same file'),
    'file-choice',
    () => input.click(),
    'file',
  );
  local.append(el('small', '', uiText('アップロードしません', 'No upload')));
  choices.append(input, local);
  const access = cloudFileAccess();
  if (access?.canRead(url)) {
    const dropbox = access.provider === 'dropbox';
    const rebuild = button(
      dropbox ? uiText('Dropboxから作成', 'Build from Dropbox') : uiText('Driveから作成', 'Build from Drive'),
      'file-choice',
      () => build(() => access.read(url, signal)),
      'cloud',
    );
    rebuild.append(
      el(
        'small',
        '',
        access.address +
          ' · ' +
          (dropbox
            ? 'TrueFav Originals · 100 MiB'
            : uiText('読取許可のあるファイルのみ · 最大16 MiB', 'Authorized files only · Up to 16 MiB')),
      ),
    );
    choices.append(rebuild);
  }
  modal.body.append(
    current,
    choices,
    state,
    el(
      'p',
      'field-hint',
      uiText(
        '表紙はPDF・画像（16 MiBまで）。検索はPDFの先頭30ページ、テキストの先頭1 MiBから最大10万字が対象です。',
        'Covers for PDFs and images up to 16 MiB. Search up to 100,000 characters from 30 PDF pages or 1 MiB of text.',
      ),
    ),
  );
  const clear = button(
    uiText('この端末から消す', 'Clear on this device'),
    'button secondary',
    () =>
      void action(async () => {
        await clearFileCache(post);
        await finish();
      }),
    'trash',
  );
  clear.hidden = true;
  modal.footer.append(clear, button(uiText('閉じる', 'Close'), 'button secondary', modal.close));
  void action(async () => {
    const data = await loadFileCache(post);
    if (!data || !modal.box.open) return;
    const contents = [
      data.thumbnail && uiText('表紙', 'Cover'),
      data.terms && uiText('本文検索', 'Full-text search'),
    ].filter(Boolean);
    current.append(
      fileSummary(data.name, data.size, contents.join(' · ') || uiText('名前のみ', 'Name only')),
    );
    clear.hidden = false;
  });

  async function finish() {
    modal.close();
    await view.refresh();
    view.render();
    toast(uiText('表紙と検索情報を更新しました', 'Cover and search data updated'));
  }
  function build(read: () => Promise<File>) {
    if (choices.inert) return;
    choices.inert = true;
    clear.disabled = true;
    state.textContent = uiText('確認中…', 'Checking file…');
    void action(async () => {
      try {
        const file = await read();
        await withFile(file, signal, post, (data) => setFileCache(post, data));
        await finish();
      } catch (error) {
        if (!signal.aborted) throw error;
      } finally {
        choices.inert = false;
        clear.disabled = false;
        state.textContent = '';
      }
    });
  }
}
