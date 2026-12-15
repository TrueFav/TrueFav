import { cloudDisplayTitle } from './cloud-file';
import { fileExtension, fileLink, fileType, type FileLink } from './file-links';
import { uiText } from './i18n';
import type { Bookmark } from './types';

// 既存のブックマークも再保存せず判別する。共有キーを含むURLをタイトルとして表示しない。
export function describeFile(page: Bookmark) {
  const link = fileLink(page.url);
  if (!link) return;

  const local = link.provider === 'local';
  let savedTitle = page.title;
  if (!local) savedTitle = cloudDisplayTitle(page.url, page.title, link);
  else if (page.title === new URL(page.url).hostname || page.title === page.url) savedTitle = '';

  // Drive の共有 URL にはファイル名がない。保存したタブ名に既知の拡張子があれば補う。
  // Docs や Sheets のように URL で形式が確定していれば、タイトルで上書きしない。
  let name = page.file?.name ?? link.name;
  if (!local && !name && savedTitle) {
    const type = fileType(savedTitle);
    if (type !== 'other' && (link.type === 'other' || type === link.type)) name = savedTitle;
  }

  const type = name && link.type === 'other' ? fileType(name) : link.type;
  const extension = name && fileExtension(name);
  const source = fileSource(link.provider);
  const format = fileFormat(type);
  const label = extension?.toUpperCase() || format;
  const title = savedTitle || name || source + ' · ' + format;

  return {
    source,
    title,
    name,
    type,
    label,
    format,
    local,
    provider: link.provider,
  };
}

export function fileSource(provider: FileLink['provider']) {
  switch (provider) {
    case 'drive':
      return 'Google Drive';
    case 'dropbox':
      return 'Dropbox';
    case 'onedrive':
      return 'OneDrive';
    case 'local':
      return uiText('この端末', 'This device');
  }
}

export function fileFormat(type: FileLink['type']) {
  switch (type) {
    case 'pdf':
      return 'PDF';
    case 'image':
      return uiText('画像', 'Images');
    case 'document':
      return uiText('文書', 'Document');
    case 'sheet':
      return uiText('表計算', 'Spreadsheet');
    case 'slides':
      return uiText('スライド', 'Presentation');
    case 'text':
      return uiText('テキスト', 'Text');
    case 'video':
      return uiText('動画', 'Videos');
    case 'audio':
      return uiText('音声', 'Audio');
    case 'archive':
      return uiText('圧縮ファイル', 'Archive');
    case 'other':
      return uiText('ファイル', 'Files');
  }
}

export function fileSize(size: number) {
  if (size < 1024) return size + ' B';
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  const index = Math.min(units.length, Math.floor(Math.log2(size) / 10));
  const rounded = Number((size / 1024 ** index).toFixed(1));
  return rounded.toLocaleString() + ' ' + units[index - 1];
}
