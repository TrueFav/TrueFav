import { publicationDate, safeUrl } from './validation';

type EnexNote = {
  title: string;
  body: string;
  tags: string[];
  created?: string;
  updated?: string;
  sourceUrl?: string;
  guid?: string;
};

type EnexImport = { notes: EnexNote[]; resources: number; encrypted: number; skipped: number };
type XmlReader = {
  open(path: string[], attributes: Map<string, string>): void;
  text(path: string[], value: string): void;
  close(path: string[]): void;
};

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' };
const enmlEntities: Record<string, string> = {
  nbsp: ' ',
  ensp: '\u2002',
  emsp: '\u2003',
  thinsp: '\u2009',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
};
const invalidChar = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u;

// 参照は一度だけ解く。ENML固有の未対応の文字名は原文を残す。
function decode(value: string, enml: boolean) {
  if (!value.includes('&')) return value;
  return value.replace(/&(?:([a-zA-Z][\w.-]*)|#(\d+)|#x([\da-fA-F]+));|&/g, (raw, name, dec, hex) => {
    if (raw === '&') throw new SyntaxError();
    if (name) {
      if (Object.hasOwn(entities, name)) return entities[name];
      if (enml) return Object.hasOwn(enmlEntities, name) ? enmlEntities[name] : raw;
      throw new SyntaxError();
    }

    const code = dec ? Number(dec) : parseInt(hex, 16);
    if (code > 0x10ffff) throw new SyntaxError();
    const character = String.fromCodePoint(code);
    if (invalidChar.test(character)) throw new SyntaxError();
    return character;
  });
}

// ENEXとその本文のXMLを順に読む。ページ要素を生成せず、DTDの取得・実体定義も行わない。
const declaration =
  /^\uFEFF?\s*(?:<\?xml\s+version\s*=\s*(["'])1\.0\1(?:\s+encoding\s*=\s*(["'])[a-zA-Z][\w.-]*\2)?(?:\s+standalone\s*=\s*(["'])(?:yes|no)\3)?\s*\?>)?/;
const dtd = {
  'en-export':
    /^<!DOCTYPE\s+en-export\s+SYSTEM\s+(["'])https?:\/\/xml\.evernote\.com\/pub\/evernote-export\d*\.dtd\1\s*>$/,
  'en-note': /^<!DOCTYPE\s+en-note\s+SYSTEM\s+(["'])https?:\/\/xml\.evernote\.com\/pub\/enml\d*\.dtd\1\s*>$/,
};

function readXml(xml: string, root: keyof typeof dtd, reader: XmlReader) {
  if (invalidChar.test(xml)) throw new SyntaxError();
  const enml = root === 'en-note';
  const token =
    /[^<]+|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^<>]*>|<\/([a-zA-Z_][\w:.-]*)\s*>|<([a-zA-Z_][\w:.-]*)/y;
  const attribute = /\s+([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const end = /\s*(\/?)>/y;
  const path: string[] = [];
  let seenRoot = false,
    seenDtd = false;
  let pos = declaration.exec(xml)![0].length;

  while (pos < xml.length) {
    token.lastIndex = pos;
    const match = token.exec(xml);
    if (!match) throw new SyntaxError();
    const [raw, closing, opening] = match;
    pos = token.lastIndex;
    if (raw.startsWith('<!--')) {
      const comment = raw.slice(4, -3);
      if (comment.includes('--') || comment.endsWith('-')) throw new SyntaxError();
      continue;
    }
    if (raw.startsWith('<!DOCTYPE')) {
      if (seenRoot || seenDtd || !dtd[root].test(raw)) throw new SyntaxError();
      seenDtd = true;
      continue;
    }
    if (raw.startsWith('<![CDATA[')) {
      if (!path.length) throw new SyntaxError();
      reader.text(path, raw.slice(9, -3));
      continue;
    }
    if (!opening && !closing) {
      if (raw.includes(']]>') || (!path.length && raw.trim())) throw new SyntaxError();
      if (path.length) reader.text(path, decode(raw, enml));
      continue;
    }
    if (closing) {
      if (path.at(-1) !== closing) throw new SyntaxError();
      reader.close(path);
      path.pop();
      continue;
    }

    if (!path.length && (seenRoot || opening !== root)) throw new SyntaxError();
    if (path.length >= 256) throw new SyntaxError();
    seenRoot = true;
    path.push(opening);
    const attributes = new Map<string, string>();
    attribute.lastIndex = pos;
    let field;
    while ((field = attribute.exec(xml))) {
      if (attributes.has(field[1]) || attributes.size >= 256) throw new SyntaxError();
      attributes.set(field[1], decode(field[2] ?? field[3], enml));
      pos = attribute.lastIndex;
    }
    end.lastIndex = pos;
    const finish = end.exec(xml);
    if (!finish) throw new SyntaxError();
    pos = end.lastIndex;

    reader.open(path, attributes);
    if (finish[1]) {
      reader.close(path);
      path.pop();
    }
  }
  if (!seenRoot || path.length) throw new SyntaxError();
}

const block = /^(?:address|blockquote|div|h[1-6]|hr|li|ol|p|pre|table|tr|ul|dl|dt|dd)$/;
const omit = /^(?:en-crypt|en-media|script|style|head|iframe|object|embed|svg|template|noscript)$/;

function enmlName(path: string[]) {
  const tag = path.at(-1)!;
  return tag.slice(tag.lastIndexOf(':') + 1).toLowerCase();
}

function noteBody(enml: string, result: EnexImport) {
  const parts: string[] = [];
  let hidden = 0;
  let link: { depth: number; start: number; url: string } | undefined;
  function newline() {
    if (parts.at(-1) === '\t') parts.pop();
    if (parts.length && !parts.at(-1)!.endsWith('\n')) parts.push('\n');
  }

  readXml(enml, 'en-note', {
    open(path, attributes) {
      if (hidden) return;
      const name = enmlName(path);
      if (omit.test(name)) {
        if (name === 'en-crypt') result.encrypted++;
        hidden = path.length;
        return;
      }

      if (block.test(name)) newline();
      if (name === 'br') parts.push('\n');
      if (name === 'en-todo') parts.push(attributes.get('checked') === 'true' ? '[x] ' : '[ ] ');
      if (name === 'a' && !link) {
        const url = safeUrl(attributes.get('href'));
        if (url) link = { depth: path.length, start: parts.length, url };
      }
    },
    text(path, value) {
      if (hidden) return;
      // 整形用のインデントを除き、インライン要素間の改行と pre 内の空白を残す。
      if (!value.trim() && /[\r\n]/.test(value) && !path.includes('pre')) {
        if (parts.at(-1) !== '\t') newline();
        return;
      }
      parts.push(value.replace(/\r\n?/g, '\n'));
    },
    close(path) {
      if (hidden) {
        if (hidden === path.length) hidden = 0;
        return;
      }
      const name = enmlName(path);
      if (link?.depth === path.length) {
        const label = parts.slice(link.start).join('').trim();
        if (!label) parts.push(link.url);
        else if (safeUrl(label) !== link.url) parts.push(' (' + link.url + ')');
        link = undefined;
      }
      if (name === 'td' || name === 'th') parts.push('\t');
      if (block.test(name)) newline();
    },
  });
  return parts.join('').trim();
}

function noteTime(value?: string) {
  const iso = publicationDate(
    value?.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d(?:\.\d+)?)Z$/, '$1-$2-$3T$4:$5:$6Z'),
  );
  return iso?.endsWith('Z') ? iso : undefined;
}

export function parseEnex(text: string): EnexImport {
  const result: EnexImport = { notes: [], resources: 0, encrypted: 0, skipped: 0 };
  const fields = new Map<string, string>();
  const tags = new Set<string>();
  let parts: string[] | undefined;

  readXml(text, 'en-export', {
    open(path, attributes) {
      const name = path.at(-1)!;
      if (parts || (name === 'note' && path.length !== 2)) throw new SyntaxError();
      if (path.length === 2) {
        if (name !== 'note' || result.notes.length + result.skipped >= 50_000) throw new SyntaxError();
        fields.clear();
        tags.clear();
        if (attributes.has('guid')) fields.set('guid', attributes.get('guid')!);
      }

      // 本文中の en-media は同じ添付を何度も指せる。実体の resource だけを数える。
      if (path.length === 3 && name === 'resource') result.resources++;
      if (
        (path.length === 3 && /^(?:title|content|created|updated|guid|tag)$/.test(name)) ||
        (path.length === 4 && path[2] === 'note-attributes' && name === 'source-url')
      )
        parts = [];
    },
    text(path, value) {
      if (path.length < 3 && value.trim()) throw new SyntaxError();
      parts?.push(value);
    },
    close(path) {
      if (parts) {
        const name = path.at(-1)!;
        const value = parts.join('').trim();
        if (name === 'tag') {
          if (value) tags.add(value.normalize('NFC'));
        } else {
          if (fields.has(name)) throw new SyntaxError();
          fields.set(name, value);
        }
        parts = undefined;
      }
      if (path.length !== 2) return;

      const content = fields.get('content');
      const body = content ? noteBody(content, result) : '';
      const sourceUrl = safeUrl(fields.get('source-url'));
      if (!body && !sourceUrl) {
        result.skipped++;
        return;
      }

      const note: EnexNote = { title: fields.get('title') ?? '', body, tags: [...tags] };
      const created = noteTime(fields.get('created'));
      const updated = noteTime(fields.get('updated'));
      const guid = fields.get('guid')?.trim();
      if (created) note.created = created;
      if (updated) note.updated = updated;
      if (sourceUrl) note.sourceUrl = sourceUrl;
      if (guid) note.guid = guid;
      result.notes.push(note);
    },
  });
  return result;
}
