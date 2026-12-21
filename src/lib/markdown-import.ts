import { uiText } from './i18n';
import { checkLocalFileFormat } from './local-file-formats';
import { UserError } from './user-error';

interface MarkdownNote {
  title: string;
  originalTitle?: string;
  body: string;
  fileName: string;
  updated?: string;
}

const memoLimit = 100_000;

// Notion以外のメモの識別子を誤って外さないよう、先頭の見出しと照合する。
function notionPageTitle(fileName: string, body: string) {
  const id = / [0-9a-f]{32}\.md$/i.exec(fileName);
  if (!id) return;
  const name = fileName.slice(0, id.index).trim();
  if (!name || name === '.' || name === '..') return;
  const [firstLine] = body.split('\n', 1);
  if (firstLine.startsWith('# ') && firstLine.slice(2).trim() === name) return name;
}

export async function parseMarkdownFiles(files: readonly File[]) {
  // 選択全体の上限は、最初のファイルを開く前に確かめる。
  if (files.length > 1000 || files.reduce((sum, file) => sum + file.size, 0) > 50_000_000)
    throw new UserError(
      uiText(
        'Markdownファイルは1回に1,000件まで、合計50 MB以内で選んでください。',
        'Select up to 1,000 Markdown files totaling no more than 50 MB.',
      ),
    );

  const notes: MarkdownNote[] = [];
  let skipped = 0;
  let oversized = 0;
  for (const file of files) {
    const fileName = file.name;
    const suffix = /\.(?:md|markdown)$/i.exec(fileName);
    const title = suffix && fileName.slice(0, suffix.index).trim();
    if (/[\\/\p{Cc}\p{Bidi_Control}]/u.test(fileName) || !title || title === '.' || title === '..') {
      skipped++;
      continue;
    }

    // UTF-16の1単位につきUTF-8で最大3バイト。先頭のBOMは文字数に含めない。
    if (title.length > 2048 || file.size > memoLimit * 3 + 3) {
      oversized++;
      continue;
    }
    let body: string;
    try {
      // 改名したTrueFavの同期記録などを誤って共有対象のメモにしない。
      await checkLocalFileFormat(file);
      const decoder = new TextDecoder('utf-8', { fatal: true });
      body = decoder.decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n');
    } catch {
      // 読み込みエラーに含まれ得る端末のパスは返さない。他のファイルは続ける。
      skipped++;
      continue;
    }

    // YAML、内部リンク、画像やHTMLの記述も解釈せず、本文の一部として扱う。
    if (!body.trim() || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(body)) {
      skipped++;
      continue;
    }
    if (body.length > memoLimit) {
      oversized++;
      continue;
    }
    const note: MarkdownNote = { title, body, fileName };
    const pageTitle = notionPageTitle(fileName, body);
    if (pageTitle) {
      // 旧版と同じファイルを再度選んだときの重複判定には整形前の名前を使う。
      note.originalTitle = title;
      note.title = pageTitle;
    }
    const modified = new Date(file.lastModified);
    if (modified.getTime() > 0) note.updated = modified.toISOString();
    notes.push(note);
  }
  return { notes, skipped, oversized };
}
