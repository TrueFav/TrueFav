import { helpTopic, normalizeSetting as normalize, settingSynonyms } from './settings-terms.ts';

// 正本は翻訳済みのガイド。アプリに含めるのは表示用の文字列と移動先だけ。
export type GuideEntry = {
  title: string;
  body: string;
  section: string;
  anchor: string;
  chapter?: string;
  targets?: Record<number, string>;
};

function text(node: Element) {
  return (node.textContent || '').replace(/\s+/g, ' ').trim();
}

function setAnchor(node: Element, fallback: string) {
  if (!node.id) node.id = fallback;
  return node.id;
}

function paragraph(anchor: string, index: number) {
  return anchor + '-p' + (index + 1);
}

// 設定検索のビルド時と、静的ガイドの表示時に同じ見出し・段落を処理する。
// 閉じた詳細の説明も検索する。目次・検索結果・ナビの文字列は取り込まない。
export function extractGuide(doc: Document) {
  const entries: GuideEntry[] = [];
  for (const root of doc.querySelectorAll('article#start,article#use-cases,.chapters > section[id]')) {
    const section = root.id;
    const chapter = root.getAttribute('aria-label') || text(root.querySelector('h2') || root);
    let number = 0;
    function add(node: Element, heading?: Element) {
      const anchor = setAnchor(node, 'guide-' + section + '-' + ++number);
      const title = heading ? text(heading) : chapter;
      const entry: GuideEntry = { title, body: '', section, anchor };
      if (chapter !== title) entry.chapter = chapter;
      entries.push(entry);
      return entry;
    }

    const lines = new Map<GuideEntry, string[]>();
    function append(entry: GuideEntry, block: Element) {
      const value = text(block);
      // 動画のリンクだけの行は、オフラインで読める手順にならない。
      if (!value || value.startsWith('▶')) return;
      const parts = lines.get(entry) ?? [];
      const id = paragraph(entry.anchor, parts.length);
      const target = setAnchor(block, id);
      if (id !== target) (entry.targets ??= {})[parts.length] = target;
      parts.push(value);
      lines.set(entry, parts);
    }

    function blocks(entry: GuideEntry, node: Element) {
      if (node.matches('p, li, aside')) append(entry, node);
      else if (node.matches('ol, ul, div')) for (const child of node.children) blocks(entry, child);
    }

    if (root.matches('article')) {
      for (const item of root.querySelectorAll('.guide-steps > li, #quick-videos > article')) {
        const entry = add(item, item.querySelector('h2') ?? undefined);
        for (const p of item.querySelectorAll('p')) append(entry, p);
      }
      const overview = add(root);
      for (const p of root.children) if (p.matches('p')) append(overview, p);
    } else {
      let current: GuideEntry | undefined;
      let overview: GuideEntry | undefined;
      for (const node of root.children) {
        if (node.matches('h2')) overview = current = add(root, node);
        else if (node.matches('h3')) current = add(node, node);
        else if (node.matches('details')) {
          const entry = add(node, node.querySelector('summary') ?? undefined);
          for (const child of node.children) blocks(entry, child);
        } else if (current) blocks(current, node);
      }
      // 導入文のない章は、小見出しを目次にして章名でも検索できるようにする。
      if (overview && !lines.has(overview)) {
        for (const heading of root.children) if (heading.matches('h3')) append(overview, heading);
      }
    }
    for (const [entry, parts] of lines) entry.body = parts.join('\n');
  }
  return entries.filter((entry) => entry.title && entry.body);
}

// 短い入力で関連の薄い単語まで拾わないよう、別名は語全体が一致する場合だけ展開する。
function alternatives(term: string) {
  // 設定では同じAI連携画面に集約されても、接続の手順は製品ごとに異なる。
  if (['chatgpt', 'claude', 'codex'].includes(term)) return [];
  return settingSynonyms.find((group) => group.includes(term)) ?? [];
}

// 「X」でpixivやDropbox、「AI」でemailを候補にしない。
function contains(value: string, term: string) {
  if (term === 'x') return /\bx\b/.test(value);
  if (term === 'ai') return /\bai\b/.test(value);
  return value.includes(term);
}

function excerpt(value: string, keywords: string[]) {
  const chars = Array.from(value);
  const width = 114;
  if (chars.length <= width) return value;
  const normalized = normalize(value);
  const first = keywords.map((word) => normalized.indexOf(word)).filter((n) => n >= 0);
  const start = first.length ? Array.from(normalized.slice(0, Math.min(...first))).length : 0;
  const from = Math.min(chars.length - width, Math.max(0, start - 22));
  return (
    (from ? '…' : '') + chars.slice(from, from + width).join('') + (from + width < chars.length ? '…' : '')
  );
}

function scoreEntry(entry: GuideEntry, query: string, terms: string[], anchors: string[]) {
  const title = normalize(entry.title);
  const chapter = normalize(entry.chapter || '');
  const lines = entry.body.split('\n');
  const body = normalize(entry.body);
  const explicit = anchors.includes(entry.anchor)
    ? undefined
    : Object.entries(entry.targets ?? {}).find(([, id]) => anchors.includes(id));
  const preferred = anchors.indexOf(explicit?.[1] ?? entry.anchor);
  const words: string[] = [];
  let score = 0;
  for (const term of terms) {
    if (contains(title, term)) score += 12;
    else if (contains(body, term)) score += 6;
    else if (contains(chapter, term)) continue;
    else {
      const other = alternatives(term).find((word) => title.includes(word) || body.includes(word));
      if (other) {
        score++;
        words.push(other);
      } else if (preferred < 0) return;
      continue;
    }
    words.push(term);
  }
  if (!score && preferred < 0) return;
  if (contains(title, query)) score += 20;
  if (title === query) score += 50;

  // 同じ段落に複数の語が現れたとき、その説明へ直接案内する。
  let line = 0;
  let best = 0;
  for (const [i, part] of lines.entries()) {
    const content = normalize(part);
    const matches = words.filter((word) => contains(content, word)).length;
    const weight = matches * 2 + Number(contains(content, query));
    if (weight > best) {
      best = weight;
      line = i;
    }
  }
  if (explicit) line = Number(explicit[0]);
  const target =
    explicit?.[1] ??
    (!best || contains(title, query)
      ? entry.anchor
      : (entry.targets?.[line] ?? paragraph(entry.anchor, line)));
  const priority = preferred < 0 ? 0 : anchors.length - preferred;
  return { entry, score: score + best, priority, target, line, words };
}

export function searchGuide(entries: readonly GuideEntry[], query: string, limit = 6) {
  const key = normalize(query).replace(/\s+/g, ' ');
  if (!key || limit <= 0) return [];
  const terms = [...new Set(key.split(' '))];
  const anchors = helpTopic(key)?.anchors ?? [];
  const seen = new Set<string>();
  return (
    entries
      .map((entry) => scoreEntry(entry, key, terms, anchors))
      .filter((result) => result !== undefined)
      .sort((a, b) => b.priority - a.priority || b.score - a.score)
      // 章の目次と小見出しの双方に一致しても、同じ移動先は一度だけ表示する。
      .filter(({ target }) => {
        if (seen.has(target)) return false;
        seen.add(target);
        return true;
      })
      .slice(0, limit)
      .map(({ entry, target, line, words }) => ({
        entry,
        target,
        line,
        snippet: excerpt(entry.body.split('\n')[line], words),
      }))
  );
}
