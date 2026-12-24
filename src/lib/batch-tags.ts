import { cardHeading } from './card-heading';
import { domainTag, isSiteTag } from './domain-tags';
import { uiText } from './i18n';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { normalizeTags } from './validation';

type Target = Pick<Favorite, 'id' | 'tags' | 'updatedAt'> & { site: string; label: string };
export type TagChange = { target: Target; added: string[]; removed: string[]; tags: string[] };

// 一括編集の開始時点を控える。添付画像や長い本文を確認用に複製しない。
export function tagSelection(posts: Favorite[], ids: ReadonlySet<string>) {
  const targets: Target[] = [];
  const counts = new Map<string, number>();
  for (const item of posts) {
    if (!ids.has(item.id) || item.deletedAt || item.trashedAt) continue;
    const site = domainTag(item.url);
    for (const tag of item.tags) {
      if (!isSiteTag(tag, site)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const text =
      item.kind === 'bookmark' ? cardHeading(item).title : item.text || item.author.name || item.url;
    targets.push({
      id: item.id,
      updatedAt: item.updatedAt,
      tags: [...item.tags],
      site,
      label: text.length > 100 ? text.slice(0, 100).replace(/[\uD800-\uDBFF]$/, '') + '…' : text,
    });
  }
  return { targets, counts: [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) };
}

export function planTagChanges(targets: Target[], additions: string[], remove: ReadonlySet<string>) {
  const add = normalizeTags(additions);
  const conflict = add.find((tag) => remove.has(tag));
  if (conflict)
    throw new UserError(
      uiText(
        '「{0}」を追加と解除の両方に指定しています。どちらかを外してください。',
        '“{0}” is marked for both adding and removing. Choose one action.',
        conflict,
      ),
    );

  let overLimit = 0;
  const changes = new Map<string, TagChange>();
  for (const target of targets) {
    // 同じ名前でも、あるカードでは保存元サイト、別のカードではマイタグになる。
    const personal = (tag: string) => !isSiteTag(tag, target.site);
    const removed = target.tags.filter((tag) => remove.has(tag) && personal(tag));
    const added = add.filter((tag) => !target.tags.includes(tag) && personal(tag));
    if (!added.length && !removed.length) continue;

    // 先に解除し、上限に達したカードでもタグを入れ替えられるようにする。
    const tags = target.tags.filter((tag) => !removed.includes(tag)).concat(added);
    if (tags.length > 32) overLimit++;
    changes.set(target.id, { target, added, removed, tags });
  }
  return { changes, overLimit };
}

// 変更対象が確認後に変わっていた場合、デモも実際の保存も全件中止する。
export function checkedBatchTags(item: Favorite | undefined, change: TagChange) {
  const { target } = change;
  if (
    !item ||
    item.deletedAt ||
    item.trashedAt ||
    item.id !== target.id ||
    item.updatedAt !== target.updatedAt ||
    item.tags.length !== target.tags.length ||
    item.tags.some((tag, i) => tag !== target.tags[i])
  ) {
    throw new UserError(
      uiText(
        '選んだカードが変更されました。保存せずに中止しました。一覧から選び直してください。',
        'A selected card changed. Nothing was saved. Select your cards again.',
      ),
    );
  }
  return normalizeTags(change.tags);
}
