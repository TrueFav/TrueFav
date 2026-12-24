import { savedWithUndo } from './save-undo';
import { showSaveDestination } from './save-destination';
import { UserError } from '../lib/user-error';
import { isAutomaticOutput, saveBookmark, setFileCache, type FileCache } from '../lib/client';
import { dropboxReferenceId, fileLink } from '../lib/file-links';
import { uiText } from '../lib/i18n';
import { cloudFileAccess } from '../lib/sync';
import { action, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { fileInput, fileSummary, withFile } from './file-data';
import type { LibraryView } from './library-state';
import { tagField } from './tag-editor';
import { handoffChoice, type FileHandoff } from './file-handoff';

type Picker = (options: { multiple: false }) => Promise<FileSystemFileHandle[]>;

// ファイル選択時の権限は自動出力先との照合にだけ使う。終わったら参照を残さない。
async function chooseUpload(fallback: HTMLInputElement, selected: (file: File) => void) {
  const picker = (window as Window & { showOpenFilePicker?: Picker }).showOpenFilePicker;
  if (!picker) return fallback.click();
  try {
    const [handle] = await picker.call(window, { multiple: false });
    if (!handle) return;
    if (await isAutomaticOutput(handle))
      throw new UserError(
        uiText(
          '自動保存先は選べません。別のファイルを選んでください。',
          'This file is an automatic output destination. Choose a different file.',
        ),
      );
    selected(await handle.getFile());
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
  }
}

function requireCloudLink(url: string, privateUpload = false) {
  const link = fileLink(url);
  if (!link || link.provider === 'local' || (!privateUpload && dropboxReferenceId(url)))
    throw new UserError(
      uiText(
        'クラウド上の個別ファイルへのHTTPSリンクを指定してください。',
        'Choose an HTTPS link to an individual cloud file.',
      ),
    );
}

export function addFileDialog(
  view: Pick<LibraryView, 'refresh'> & Partial<Pick<LibraryView, 'render'>>,
  openDialog = dialog,
  handoff?: FileHandoff,
) {
  const modal = openDialog(
    uiText('ファイルを追加', 'Add file'),
    uiText(
      'リンクとカードの内容は同期・バックアップの対象です。TrueFavはこの端末にファイル本体を保存しません。',
      'Links and card details are synced and backed up. TrueFav keeps no file copy on this device.',
    ),
  );
  const controller = new AbortController();
  showSaveDestination(modal.body);
  const signal = controller.signal;
  const access = cloudFileAccess();
  const dropbox = access?.provider === 'dropbox';
  let receipt: string | undefined;
  const form = el('form', 'bookmark-form cloud-file-form');
  form.id = 'cloud-file-form';

  const link = el('input', 'text-input');
  link.name = 'url';
  link.type = 'url';
  link.maxLength = 8192;
  link.placeholder = 'Google Drive · Dropbox · OneDrive';
  link.autocomplete = 'off';
  link.spellcheck = false;
  const linkRow = el('label', 'bookmark-field', uiText('クラウドのリンクを貼り付ける', 'Paste a cloud link'));
  linkRow.append(link);
  const title = el('input', 'text-input');
  title.name = 'title';
  title.maxLength = 2048;
  const memo = el('textarea', 'text-input');
  memo.name = 'memo';
  memo.rows = 2;
  memo.maxLength = 100000;

  const save = button('', 'button primary', undefined, 'check');
  save.type = 'submit';
  save.setAttribute('form', form.id);
  const status = el('p', 'field-hint');
  status.setAttribute('role', 'status');
  const picked = el('div', 'picked-file');
  let upload = false;
  let selection: File | undefined;

  function select(file?: File) {
    if (!modal.box.open) return;
    if (!title.value.trim() || title.value === selection?.name) title.value = file?.name ?? '';
    selection = file;
    picked.replaceChildren();
    if (file)
      picked.append(
        fileSummary(file.name, file.size),
        button(uiText('選択を解除', 'Clear selection'), 'button secondary', () => select()),
      );
    save.disabled = upload && !file;
  }

  const input = fileInput(select);
  const choose = button(
    '',
    'file-choice',
    () => {
      if (upload) void action(() => chooseUpload(input, select));
      else input.click();
    },
    'file',
  );
  const help = el('small');
  choose.append(help);
  const tabs = el('div', 'file-chooser');
  const byLink = button(uiText('クラウドのリンク', 'Cloud link'), 'file-mode', () => setMode(false), 'link');
  const byUpload = button(
    dropbox
      ? uiText('Dropboxにアップロード', 'Upload to Dropbox')
      : uiText('Driveにアップロード', 'Upload to Drive'),
    'file-mode',
    () => setMode(true),
    'upload',
  );
  const destination = el('div', 'file-details');
  const handoffPanel = handoff && handoffChoice(handoff);

  function setMode(toUpload: boolean) {
    // 「同じファイルを選ぶ」で渡した資料がモード変更だけで送信されることを防ぐ。
    if (upload !== toUpload) select();
    upload = toUpload;
    byLink.setAttribute('aria-pressed', String(!upload));
    byUpload.setAttribute('aria-pressed', String(upload));
    linkRow.hidden = link.disabled = upload;
    link.required = !upload;
    destination.hidden = !upload;
    if (handoffPanel) handoffPanel.hidden = upload;
    choose.querySelector('span')!.textContent = upload
      ? uiText('ファイルを選ぶ', 'Choose file')
      : uiText('表紙と検索情報を作る（任意）', 'Add cover and search data (optional)');
    help.textContent = upload
      ? dropbox
        ? uiText(
            '最大100 MiB。名前と内容が同じファイルは再利用します。',
            'Up to 100 MiB. Files with the same name and content are reused.',
          )
        : uiText(
            '最大100 MiB。同じ内容のファイルは再利用します。',
            'Up to 100 MiB. Identical files are reused.',
          )
      : uiText(
          'リンク先と同じファイルを選択。アップロードしません。',
          'Choose the same file as the link. No upload.',
        );
    save.querySelector('span')!.textContent = upload
      ? dropbox
        ? uiText('Dropboxに保存して登録', 'Save to Dropbox and add')
        : uiText('Driveに保存して登録', 'Save to Drive and add')
      : uiText('リンクを登録', 'Save link');
    save.disabled = upload && !selection;
  }
  if (access) {
    tabs.append(byLink, byUpload);
    if (dropbox) {
      destination.append(
        el(
          'strong',
          '',
          uiText(
            '保存先　{0} ／ Dropbox アプリフォルダー ／ TrueFav Originals',
            'Destination · {0} / Dropbox app folder / TrueFav Originals',
            access.address,
          ),
        ),
        el(
          'span',
          '',
          uiText(
            '共有リンクは作成しません。保存先や上位フォルダーをすでにリンクで共有している場合は、原本も見えることがあります。',
            'No sharing link is created. Existing links to this folder or its parents may give others access to the file.',
          ),
        ),
        el(
          'span',
          '',
          uiText(
            '保存したDropboxアカウントに接続すると、TrueFavから原本を取得できます。',
            'Connect to the same Dropbox account in TrueFav to retrieve the original.',
          ),
        ),
      );
    } else
      destination.textContent = uiText(
        '非公開の保存先　{0} ／ TrueFav Originals',
        'Private destination · {0} / TrueFav Originals',
        access.address,
      );
    form.append(tabs);
  }
  if (handoffPanel) form.append(handoffPanel);
  form.append(linkRow, destination, input, choose, picked);
  const myTags = tagField();
  for (const [label, field] of [
    [uiText('タイトル', 'Title'), title],
    [uiText('自分のメモ', 'My note'), memo],
  ] as const) {
    const row = el('label', 'bookmark-field', label);
    row.append(field);
    form.append(row);
    if (field === title) form.append(myTags.element);
  }
  if (!access)
    form.append(
      el(
        'p',
        'field-hint',
        uiText(
          'Google DriveまたはDropboxを同期先に設定すると、ここから原本を保存できます。',
          'Connect Google Drive or Dropbox for sync to upload original files here.',
        ),
      ),
    );
  form.append(status);
  setMode(false);
  modal.body.append(form);
  modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), save);
  modal.box.addEventListener(
    'close',
    () => {
      controller.abort();
      selection = undefined;
    },
    { once: true },
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (save.disabled || form.inert) return;
    // タグの入力に誤りがあるうちは原本の送信も始めない。
    const tags = myTags.read();
    if (!tags) return;
    const file = selection;
    const sending = upload && !receipt;
    let url = receipt ?? link.value.trim();
    const draft = {
      title: title.value.trim() || (upload && file ? file.name : ''),
      memo: memo.value,
      text: '',
      tags,
    };
    save.disabled = form.inert = true;
    status.textContent = sending
      ? dropbox
        ? uiText('Dropboxに保存中…', 'Saving to Dropbox…')
        : uiText('Driveに保存中…', 'Saving to Drive…')
      : uiText('確認中…', 'Checking file…');
    let missingCache = false;
    let created: Awaited<ReturnType<typeof saveBookmark>> | undefined;

    async function store(cache?: FileCache) {
      if (sending) {
        if (!file || !cache || !access)
          throw new UserError(
            dropbox
              ? uiText('Dropboxにもう一度接続してください。', 'Reconnect to Dropbox.')
              : uiText('Google Driveにもう一度接続してください。', 'Reconnect to Google Drive.'),
          );
        url = await access.upload(file, cache.sha256, signal);
        requireCloudLink(url, dropbox);
        // 原本だけ成功した場合は、再試行で送信しない。内部 ID を貼り付け用の URL にしない。
        if (dropbox) {
          receipt = url;
          tabs.hidden = choose.hidden = true;
          picked.replaceChildren(fileSummary(file.name, file.size));
          destination.textContent = uiText(
            '原本はDropboxに保存済みです。カードの登録だけを再試行できます。',
            'The file is in Dropbox. You can retry adding the card without uploading again.',
          );
          save.querySelector('span')!.textContent = uiText('カードを登録', 'Add file card');
        } else {
          link.value = url;
          setMode(false);
          select(file);
        }
        save.disabled = true;
      }
      signal.throwIfAborted();
      const post = await saveBookmark({ ...draft, url }, 'new');
      if (!upload && !sending) created = post;
      if (cache) {
        try {
          await setFileCache(post, cache);
        } catch {
          missingCache = true;
        }
      }
    }

    void action(async () => {
      try {
        if (!sending) requireCloudLink(url, !!receipt);
        if (file) await withFile(file, signal, undefined, store);
        else await store();
        modal.close();
        await view.refresh();
        view.render?.();
        if (missingCache)
          toast(
            uiText(
              'リンクは保存しました。表紙と検索情報はカードから作り直してください。',
              'Link saved. Rebuild the cover and search data from the card.',
            ),
            true,
          );
        else savedWithUndo(uiText('ファイルカードを保存しました', 'File card saved'), created, view.refresh);
      } catch (error) {
        if (!signal.aborted) throw error;
      } finally {
        form.inert = false;
        save.disabled = upload && !selection;
        status.textContent = '';
      }
    });
  });
}
