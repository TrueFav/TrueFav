import { MAX_IMAGES, type AttachedImage } from '../../lib/attachments';
import { uiText } from '../../lib/i18n';
import { markdownDetails } from '../../lib/markdown';
import {
  checkMarkdownSelection,
  markdownPath,
  markdownProperties,
  parseMarkdownFiles,
} from '../../lib/markdown-import';
import { prepareImage } from '../../ui/attachments';
import type { ImportedNote, MigrationSource } from './source';

const imageFile = /\.(?:jpe?g|png|webp|gif|avif|bmp)$/i;
const unsafe = /[:\\\p{Cc}\p{Bidi_Control}]/u;

// 選択されたファイルだけを照合する。同じ候補が複数あれば、順序で選ばない。
function imageIndex(files: File[]) {
  const paths = new Map<string, File | undefined>();
  const names = new Map<string, File | undefined>();
  for (const file of files) {
    const path = markdownPath(file)?.normalize('NFC');
    if (!path || unsafe.test(path) || /[\\/]/.test(file.name)) continue;
    const name = file.name.normalize('NFC');
    paths.set(path, paths.has(path) ? undefined : file);
    names.set(name, names.has(name) ? undefined : file);
  }
  return (source: string, note: string, kind: 'markdown' | 'wiki') => {
    if (!source || source.length > 2048) return;
    let path: string;
    try {
      const raw = source.split(/[?#]/, 1)[0];
      path = (kind === 'markdown' ? decodeURIComponent(raw) : raw).normalize('NFC');
    } catch {
      return;
    }
    if (!imageFile.test(path) || unsafe.test(path)) return;
    const directory = note.normalize('NFC').split('/').slice(0, -1);
    const parts = path.split('/');
    for (const part of parts) {
      if (!part) return;
      if (part === '..') {
        if (!directory.pop()) return;
      } else if (part !== '.') directory.push(part);
    }
    const relative = directory.join('/');
    if (paths.has(relative)) return paths.get(relative);
    // 通常の相対参照が切れていても、別のフォルダーの同名画像を取り込まない。
    if (kind === 'markdown') return;
    // 保管庫のルートからのパス、または Obsidian の一意な短い名前。
    if (parts.length === 1) return names.get(path);
    return paths.get(path);
  };
}

export const markdown: MigrationSource = {
  notices: () => [
    uiText(
      'ファイル名をタイトルにし、Markdownの本文、プロパティ、別名、相対パスを保存します。選んだファイルから参照される画像をメモごとに4枚まで添付します。外部の画像は取得しません。',
      'File names become titles. Markdown, properties, aliases and relative paths are kept. Only images linked from the selected files are attached, up to four per note. External images are never downloaded.',
    ),
  ],
  accept: '.md,.markdown,.jpg,.jpeg,.png,.webp,.gif,.avif,.bmp',
  multiple: true,
  noteFiles: { folderLabel: () => uiText('Markdownのフォルダーを選択', 'Choose a Markdown folder') },
  confirmTags: true,
  groupBy: 'files',
  label: () => uiText('Markdownを取り込む', 'Import Markdown'),
  hint: (supportsFolders = true) =>
    supportsFolders
      ? uiText(
          'UTF-8の.md・.markdownと画像、またはObsidianのフォルダーを選べます。1回に1,000ファイル、合計50 MBまでです。',
          'Choose UTF-8 .md or .markdown files and their images, or select an Obsidian folder. Up to 1,000 files and 50 MB in total.',
        )
      : uiText(
          'UTF-8の.md・.markdownと参照先の画像を一緒に選べます。1回に1,000ファイル、合計50 MBまでです。',
          'Choose UTF-8 .md or .markdown files together with their images. Up to 1,000 files and 50 MB in total.',
        ),
  async read(files) {
    // フォルダー内の無関係なファイルや隠しディレクトリは開かず、上限にも含めない。
    const inputs = files.filter(
      (file) =>
        !file.webkitRelativePath ||
        ((/\.(?:md|markdown)$/i.test(file.name) || imageFile.test(file.name)) && markdownPath(file)),
    );
    checkMarkdownSelection(inputs);
    const local = inputs.filter((file) => imageFile.test(file.name));
    const find = imageIndex(local);
    const parsed = await parseMarkdownFiles(inputs.filter((file) => !imageFile.test(file.name)));
    const converted = new Map<File, AttachedImage | undefined>();
    const notes: ImportedNote[] = [];
    for (const note of parsed.notes) {
      const { aliases, tags } = markdownProperties(note.body);
      const details = markdownDetails(note.body);
      const images: AttachedImage[] = [];
      const seen = new Set<string>();
      let skippedImages = 0;
      for (const { target: source, image: embedded, kind } of details.references) {
        if (!embedded || seen.has(source)) continue;
        seen.add(source);
        const file = find(source, note.fileName, kind);
        if (!file || images.length >= MAX_IMAGES) {
          skippedImages++;
          continue;
        }
        // 同じ画像の変換は一度だけ。壊れていてもメモ本文やほかの画像は残す。
        if (!converted.has(file)) converted.set(file, await prepareImage(file).catch(() => undefined));
        const image = converted.get(file);
        if (image) images.push({ data: image.data, source });
        else skippedImages++;
      }
      // ファイル単位とルート直下は従来と同じキー。別の階層にある同名メモは分ける。
      const identity = [note.originalTitle ?? note.title, note.body.trim()];
      if (note.fileName.includes('/')) identity.push(note.fileName);
      notes.push({
        ...note,
        identity,
        tags: [...new Set([...tags, ...details.tags])],
        notePath: note.fileName.length <= 2048 && !unsafe.test(note.fileName) ? note.fileName : undefined,
        noteAliases: aliases,
        images,
        skippedImages,
      });
    }
    const unused = local.filter((file) => !file.webkitRelativePath && !converted.has(file)).length;
    return { ...parsed, notes, skipped: parsed.skipped + unused };
  },
};
