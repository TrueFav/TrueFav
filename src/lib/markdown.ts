type MarkdownKind = 'wiki' | 'markdown';

export interface MarkdownReference {
  target: string;
  kind: MarkdownKind;
  image: boolean;
  // 元の本文で source.slice(start, end) が target。改行、別名、画像サイズは書き換えない。
  start: number;
  end: number;
}

export interface MarkdownTable {
  // 元の本文の行頭から最終行の改行直前まで。rows[0] は見出し行。
  start: number;
  end: number;
  rows: string[][];
  align: ('left' | 'right' | 'center')[];
}

export interface MarkdownOptions {
  document?: Document;
  resolveLink?: (
    target: string,
    kind: MarkdownKind,
  ) => (() => void) | { open: () => void; label?: string } | undefined;
  resolveImage?: (target: string, kind: MarkdownKind, start: number, end: number) => string | undefined;
  openExternal?: (url: string) => void;
  onCheck?: (offset: number, checked: boolean) => void;
  onTable?: (table: HTMLTableElement, info: MarkdownTable) => void;
  onHeading?: (heading: HTMLHeadingElement, offset: number) => void;
}

// 書き出した HTML でも同じ処理を使う。外部の変数・モジュールを参照しない。
function markdownTools() {
  // 行内の記法を出現順に処理する。角括弧の中でさらに角括弧を探さず、
  // URL の丸括弧は 1 段までにして、閉じ記号のない長文の再走査を避ける。
  const tokens = [
    /\\[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]|`+|<!--|%%/,
    /!?\[\[([^[\]]+)\]\]/,
    /!?\[([^[\]]*)\]\(((?:[^()[\]]|\([^()[\]]*\))*)\)/,
    /<(https?:\/\/[^<>\s]+)>|<\/?[a-z][^<>]*>/,
    /(?<!\S)#([\p{L}\p{M}\p{N}_/-]+)/u,
    /(?<![\w@.-])(https?:\/\/[^\s<>"“”‘’、。！？「」『』【】〈〉《》（）［］，：；…]+)/,
    /\*+|_+|~~|==/,
  ]
    .map((token) => token.source)
    .join('|');

  function external(target: string) {
    if (!/^https?:\/\//i.test(target) || /[\s\\]/.test(target)) return;
    try {
      const url = new URL(target);
      if (!url.username && !url.password && !/(?:^|\.)truefav\.invalid\.?$/.test(url.hostname))
        return url.href;
    } catch {
      // 不正な URL も元の記述をテキストとして残す。
    }
  }

  // 表の表示と書き戻しで同じ境界を使う。コードと Wiki リンク内の縦線はそのまま残す。
  function tableMarkers(line: string, protectOpeners = false) {
    const positions: number[] = [];
    const pattern = /\\.|`+|\[\[[^[\]]*\]\]|\[(?=\[)|\|/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(line))) {
      const marker = match[0];
      if (marker === '|' || (protectOpeners && marker === '[')) positions.push(match.index);
      else if (marker[0] === '`') {
        const end = line.indexOf(marker, pattern.lastIndex);
        if (end !== -1) pattern.lastIndex = end + marker.length;
        else if (protectOpeners) {
          for (let i = match.index; i < pattern.lastIndex; i++) positions.push(i);
        }
      }
    }
    return positions;
  }

  // 先頭と末尾の縦線は省略できる。セル内のリンクは元の位置を保持する。
  function cells(line: string) {
    const parts: { text: string; offset: number }[] = [];
    let pos = 0;
    for (const boundary of tableMarkers(line)) {
      const part = line.slice(pos, boundary);
      if (pos || part.trim()) parts.push({ text: part.trimEnd(), offset: pos });
      pos = boundary + 1;
    }
    if (pos && line.slice(pos).trim()) parts.push({ text: line.slice(pos).trimEnd(), offset: pos });
    return parts;
  }

  // options がなければ DOM を使わず、参照・タグ・チェック欄の位置を読み取る。
  function read(
    source: string,
    options?: MarkdownOptions,
    taskAt?: (offset: number, label: string, line: number) => void,
  ) {
    const doc = options && (options.document ?? document);
    const root = doc?.createElement('div');
    if (root) root.className = 'markdown-body';
    const references: MarkdownReference[] = [];
    const tags = new Set<string>();
    const pattern = new RegExp(tokens, 'giu');
    const lines = source.split(/\r\n?|\n/);
    const offsets: number[] = [];
    let cursor = 0;
    for (const line of lines) {
      offsets.push(cursor);
      cursor += line.length;
      cursor += source.startsWith('\r\n', cursor) ? 2 : 1;
    }

    // 記号ばかりの長文で大量の要素を作らない。上限以降も原文のまま最後まで読めるようにする。
    const limit = 5000;
    let remaining = doc ? limit : Infinity;
    let images = 0;
    let skipTo = 0;
    const lastCommentEnd = source.lastIndexOf('-->');
    const lastPercent = source.lastIndexOf('%%');

    function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement | undefined, tag: K) {
      if (!parent) return;
      const el = parent.ownerDocument.createElement(tag);
      parent.append(el);
      remaining--;
      return el;
    }

    function link(
      raw: string,
      start: number,
      kind: MarkdownKind,
      target: string,
      label: string,
      image: boolean,
    ) {
      if (!target || target.length > 8192 || /[\\\p{Cc}\p{Bidi_Control}]/u.test(target)) return raw;
      // カード参照は Wiki リンク専用。URLとして開いたり、画像の参照元にしたりしない。
      const card = kind === 'wiki' && !image && /^truefav-card:[a-f0-9]{16}$/.test(target);
      const local = card || !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target);
      const end = start + target.length;
      if (local && !doc) references.push({ target, kind, image, start, end });
      if (!doc) return raw;
      if (image) {
        const size = kind === 'wiki' && /^(\d{1,4})(?:x(\d{1,4}))?$/.exec(label);
        const alt = (!size && label) || (local && target.split(/[?#]/, 1)[0].split('/').at(-1)) || '🖼';
        // 同じ画像の繰り返しでデータ URL が大量に複製されるのを避ける。以降も代替文字列は残す。
        const embed = local && ++images <= 64;
        const src = embed && options?.resolveImage?.(target, kind, start, end);
        // 本文にある URI を直接 src にしない。呼び出し元が解決した保存済みの画像に限定する。
        if (src && /^(?:blob:|data:image\/(?:jpeg|png|gif|webp|avif|bmp);base64,)/i.test(src)) {
          const img = doc.createElement('img');
          img.alt = alt;
          img.loading = 'lazy';
          img.decoding = 'async';
          if (size && Number(size[1])) img.width = Number(size[1]);
          if (size && Number(size[2])) img.height = Number(size[2]);
          img.src = src;
          return img;
        }
        const placeholder = doc.createElement('span');
        placeholder.className = 'markdown-image';
        placeholder.textContent = alt;
        if (embed) {
          placeholder.dataset.markdownImage = target;
          placeholder.dataset.markdownKind = kind;
          if (size && Number(size[1])) placeholder.dataset.width = size[1];
          if (size && Number(size[2])) placeholder.dataset.height = size[2];
        }
        return placeholder;
      }

      const url = !local && kind === 'markdown' && external(target);
      const action = local
        ? options?.resolveLink?.(target, kind)
        : url && options?.openExternal && (() => options.openExternal!(url));
      if (action) {
        const open = typeof action === 'function' ? action : action.open;
        const title = (typeof action === 'object' && action.label) || target;
        const button = doc.createElement('button');
        button.type = 'button';
        button.title = title;
        button.textContent = label || title;
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          open();
        });
        return button;
      }
      if (!url) return raw;
      const anchor = doc.createElement('a');
      anchor.textContent = label || target;
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.addEventListener('click', (event) => event.stopPropagation());
      return anchor;
    }

    function inline(parent: HTMLElement | undefined, text: string, offset: number) {
      const parts: (string | HTMLElement)[] = [];
      const stack: { marker: string; index: number }[] = [];
      pattern.lastIndex = 0;
      let pos = 0;
      let escapedImage = -1;
      let match: RegExpExecArray | null;
      while (remaining > 0 && (match = pattern.exec(text))) {
        remaining--;
        if (match.index > pos && parent) parts.push(text.slice(pos, match.index));
        const [raw, wiki, label, location, url, tag, plain] = match;
        const start = offset + match.index;
        let part: string | HTMLElement = raw;
        if (raw.startsWith('\\')) {
          part = raw.slice(1);
          // エスケープした画像の角括弧から通常のリンクを拾い直さない。
          if (part === '!') escapedImage = pattern.lastIndex;
        } else if (raw[0] === '`') {
          const end = text.indexOf(raw, pattern.lastIndex);
          if (end !== -1) {
            if (doc) {
              part = doc.createElement('code');
              part.textContent = text.slice(pattern.lastIndex, end);
            }
            pattern.lastIndex = end + raw.length;
          }
        } else if (raw === '<!--' || raw === '%%') {
          const close = raw === '%%' ? '%%' : '-->';
          if ((raw === '%%' ? lastPercent : lastCommentEnd) >= start + raw.length) {
            skipTo = source.indexOf(close, start + raw.length) + close.length;
            pattern.lastIndex = skipTo - offset;
            part = '';
          }
        } else if ((wiki || location !== undefined) && match.index !== escapedImage) {
          const image = raw[0] === '!';
          if (wiki) {
            const [name, alias = ''] = wiki.split('|', 2);
            // Obsidian では表内の別名の区切りを \| と書くこともある。
            const path = wiki.includes('|') && name.endsWith('\\') ? name.slice(0, -1) : name;
            const target = path.trim();
            part = link(
              raw,
              start + (image ? 3 : 2) + path.indexOf(target),
              'wiki',
              target,
              alias.trim(),
              image,
            );
          } else {
            const path = location
              .trim()
              .replace(/[ \t](?:"[^"]*"|'[^']*')$/, '')
              .trimEnd();
            const angle = path.startsWith('<') && path.endsWith('>');
            const target = angle ? path.slice(1, -1).trim() : path;
            const from = start + raw.length - 1 - location.length + location.indexOf(target);
            part = link(raw, from, 'markdown', target, label, image);
          }
        } else if (url) part = link(raw, start + 1, 'markdown', url, url, false);
        else if (plain) {
          let end = plain.length;
          while (end && /[,;!?:.]/.test(plain[end - 1])) end--;
          for (let i = stack.length - 1; i >= 0 && plain.endsWith(stack[i].marker, end); i--)
            end -= stack[i].marker.length;
          if (plain[end - 1] === ')') {
            let excess = plain.split(')').length - plain.split('(').length;
            while (excess-- > 0 && plain[end - 1] === ')') end--;
          }
          const href = plain.slice(0, end);
          pattern.lastIndex = match.index + end;
          part = link(href, start, 'markdown', href, href, false);
        } else if (tag && !doc && !/^\p{N}+$/u.test(tag)) tags.add(tag);
        else if (doc && /^(?:\*{1,3}|_{1,3}|~~|==)$/.test(raw)) {
          const before = text[match.index - 1] ?? '';
          const after = text[pattern.lastIndex] ?? '';
          const canClose = /\S/.test(before) && !(raw[0] === '_' && /\w/.test(after));
          const canOpen = /\S/.test(after) && !(raw[0] === '_' && /\w/.test(before));
          // 閉じ記号に出会うまでは通常の文字として残す。*** は太字と斜体の組み合わせ。
          while (part) {
            const top = stack.at(-1);
            if (canClose && top && part.startsWith(top.marker)) {
              stack.pop();
              const { marker, index } = top;
              const name =
                marker === '~~' ? 'del' : marker === '==' ? 'span' : marker.length === 1 ? 'em' : 'strong';
              const el = doc.createElement(name);
              if (name === 'span') el.className = 'markdown-highlight';
              for (const child of parts.splice(index + 1)) el.append(child);
              parts[index] = el;
              part = part.slice(marker.length);
            } else if (canOpen && stack.length < 8) {
              const marker = part.slice(0, 2);
              stack.push({ marker, index: parts.length });
              parts.push(marker);
              part = part.slice(marker.length);
            } else break;
          }
        }
        if (parent && part) parts.push(part);
        pos = pattern.lastIndex;
      }
      if (parent) {
        for (const part of parts) parent.append(part);
        if (pos < text.length) parent.append(text.slice(pos));
      }
    }

    let begin = 0;
    if (/^\uFEFF?---\s*$/.test(lines[0])) {
      const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
      if (end > 0 && lines.slice(1, end).some((line) => /^[^:\s][^:]*:/.test(line))) begin = end + 1;
    }
    let paragraph: HTMLElement | undefined;
    let quote: HTMLElement | undefined;
    const lists: { indent: number; ordered: boolean; list?: HTMLElement; last?: HTMLElement }[] = [];
    for (let i = begin; i < lines.length; i++) {
      const cut = Math.max(0, skipTo - offsets[i]);
      const line = lines[i].slice(cut);
      const offset = offsets[i] + cut;
      if (remaining <= 0) {
        add(root, 'p')?.append(source.slice(offset));
        break;
      }
      if (!line.trim()) {
        lists.length = 0;
        paragraph = quote = undefined;
        continue;
      }
      // 段落の続きやリストの子項目を、字下げによるコードと取り違えない。
      if ((i === begin || !lines[i - 1].trim()) && /^(?: {4}|\t)/.test(line)) {
        const code: string[] = [];
        while (i < lines.length && /^(?: {4}|\t)/.test(lines[i])) {
          code.push(lines[i].replace(/^(?: {4}|\t)/, ''));
          i++;
        }
        i--;
        add(add(root, 'pre'), 'code')?.append(code.join('\n'));
        continue;
      }
      const quoted = /^ {0,3}>[ \t]?/.exec(line);
      if (!!quote !== !!quoted) {
        paragraph = undefined;
        lists.length = 0;
        quote = quoted ? add(root, 'blockquote') : undefined;
      }
      const parent = quote ?? root;
      const value = quoted ? line.slice(quoted[0].length) : line;
      const base = offset + line.length - value.length;
      const item = /^([ \t]*)(?:[-+*]|(\d{1,9})[.)])(?:[ \t]+|$)/.exec(value);
      const rule = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(value);
      if (item && !rule) {
        paragraph = undefined;
        const indent = item[1].replaceAll('\t', '    ').length;
        const ordered = !!item[2];
        while (lists.length && lists.at(-1)!.indent > indent) lists.pop();
        if (lists.at(-1)?.indent === indent && lists.at(-1)!.ordered !== ordered) lists.pop();
        if (lists.at(-1)?.indent !== indent) {
          const list = add(lists.at(-1)?.last ?? parent, ordered ? 'ol' : 'ul');
          if (ordered && item[2] !== '1') list?.setAttribute('start', item[2]);
          lists.push({ indent, ordered, list });
        }
        const group = lists.at(-1)!;
        const li = (group.last = add(group.list, 'li'));
        let body = value.slice(item[0].length);
        const task = /^\[([ xX])\](?:[ \t]+|$)/.exec(body);
        if (task) {
          const index = base + item[0].length + 1;
          taskAt?.(index, body.slice(task[0].length), i + 1);
          const check = add(li, 'input');
          if (check) {
            li!.className = 'markdown-task';
            check.type = 'checkbox';
            check.checked = task[1] !== ' ';
            check.disabled = !options?.onCheck;
            if (options?.onCheck) check.dataset.taskOffset = String(index);
            check.setAttribute('aria-label', body.slice(task[0].length) || task[0]);
            check.addEventListener('click', (event) => event.stopPropagation());
            check.addEventListener('change', () => options?.onCheck?.(index, check.checked));
          }
          body = body.slice(task[0].length);
        }
        inline(li, body, base + value.length - body.length);
        continue;
      }
      lists.length = 0;
      const fence = /^ {0,3}(`{3,}|~{3,})/.exec(value);
      const heading = /^ {0,3}(#{1,6})(?:[ \t]+|$)/.exec(value);
      const separator =
        !quoted && value.includes('|') && lines[i + 1]?.includes('|') ? cells(lines[i + 1]) : [];
      const header = separator.length ? cells(value) : [];
      if (fence) {
        const code: string[] = [];
        while (++i < lines.length) {
          const line = quoted ? lines[i].replace(/^ {0,3}>[ \t]?/, '') : lines[i];
          const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
          if (close?.[1].startsWith(fence[1])) break;
          code.push(line);
        }
        add(add(parent, 'pre'), 'code')?.append(code.join('\n'));
      } else if (heading) {
        const node = add(parent, (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[heading[1].length - 1]);
        const title = value
          .slice(heading[0].length)
          .trimEnd()
          .replace(/[ \t]#+$/, '')
          .trimEnd();
        inline(node, title, base + heading[0].length);
        if (node) options?.onHeading?.(node, base + heading[0].length);
      } else if (rule) add(parent, 'hr');
      else if (
        separator.length &&
        separator.length === header.length &&
        separator.every((cell) => /^\s*:?-+:?$/.test(cell.text))
      ) {
        const table = add(add(parent, 'div'), 'table');
        if (table) table.parentElement!.className = 'markdown-table';
        const head = add(table, 'thead');
        const body = add(table, 'tbody');
        const align: MarkdownTable['align'] = separator.map(({ text }) =>
          text.endsWith(':') ? (text.trimStart().startsWith(':') ? 'center' : 'right') : 'left',
        );
        // 閲覧と参照の抽出にはセルの原文を複製しない。行途中に始まる表も読み取り専用。
        const rows: string[][] | undefined = options?.onTable && !cut ? [] : undefined;
        const row = (values: typeof header, first: boolean, start: number) => {
          const tr = add(first ? head : body, 'tr');
          if (values.length > remaining) {
            add(tr, first ? 'th' : 'td')?.append(values.map((cell) => cell.text).join('|'));
            remaining = 0;
            return;
          }
          rows?.push(values.map((cell) => cell.text.trimStart()));
          for (const [index, cell] of values.entries()) {
            const td = add(tr, first ? 'th' : 'td');
            if (td) td.className = 'markdown-' + (align[index] ?? 'left');
            const text = cell.text.trimStart();
            const pos = start + cell.offset + cell.text.length - text.length;
            if (pos >= skipTo) inline(td, text, pos);
          }
        };
        row(header, true, base);
        i++;
        while (remaining > 0 && lines[i + 1]?.includes('|')) {
          const line = lines[i + 1];
          if (/^ {0,3}(?:>|`{3,}|~{3,}|(?:#{1,6}|[-+*]|\d{1,9}[.)])[ \t])/.test(line)) break;
          const next = cells(line);
          if (!next.length) break;
          i++;
          row(next, false, offsets[i]);
        }
        const end = offsets[i] + lines[i].length;
        if (table && rows && remaining > 0 && skipTo <= end) {
          // 列の少ない行を空欄で埋める。部分表示の表や巨大な長方形になる表は書き換えない。
          const width = rows.reduce((max, row) => Math.max(max, row.length), align.length);
          if (width * rows.length <= limit) {
            for (const row of rows) while (row.length < width) row.push('');
            while (align.length < width) align.push('left');
            options?.onTable?.(table, { start: base, end, rows, align });
          }
        }
      } else {
        remaining--;
        if (paragraph) paragraph.append('\n');
        else paragraph = add(parent, 'p');
        inline(paragraph, value, base);
        continue;
      }
      paragraph = undefined;
    }
    return { root, references, tags };
  }

  function renderMarkdown(source: string, options: MarkdownOptions = {}) {
    return read(source, options).root!;
  }
  return { read, renderMarkdown, tableMarkers };
}

const tools = markdownTools();
export const renderMarkdown = tools.renderMarkdown;
export const markdownTableMarkers = tools.tableMarkers;
export function markdownDetails(source: string) {
  const { references, tags } = tools.read(source);
  return { references, tags };
}
export function uncheckedTasks(source: string) {
  const tasks: { label: string; offset: number }[] = [];
  if (source.includes('[ ]'))
    tools.read(source, undefined, (offset, label) => {
      if (source[offset] === ' ') tasks.push({ label, offset });
    });
  return tasks;
}

// 外部から行番号を指定する場合も、画面で操作できるチェック欄だけを対象にする。
export function markdownChecklist(source: string) {
  const tasks: { line: number; offset: number; checked: boolean }[] = [];
  tools.read(source, undefined, (offset, _label, line) =>
    tasks.push({ line, offset, checked: source[offset] !== ' ' }),
  );
  return tasks;
}

export function onlyChecklistChanges(before: string, after: string): boolean {
  if (before.length !== after.length || before === after) return false;

  // 本文の差分をすべて数え、元のメモで操作できるチェック欄の反転だけを差し引く。
  let differences = 0;
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) differences++;
  }
  tools.read(before, undefined, (offset) => {
    const next = after[offset];
    if (before[offset] === ' ' ? next === 'x' || next === 'X' : next === ' ') differences--;
  });
  return differences === 0;
}

export function markdownReferences(source: string) {
  return tools.read(source).references;
}

// tsx の関数名保持用ヘルパーは書き出した HTML では不要。本文などの可変データは含めない。
export const markdownScript = `const renderMarkdown = (() => { const __name = fn => fn; return (${markdownTools.toString()})().renderMarkdown; })();`;
