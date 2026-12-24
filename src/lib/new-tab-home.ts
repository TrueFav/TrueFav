import { dailyModel } from './daily';
import { inProfile } from './profile-context';
import { quickLibrary } from './quick-search-results';
import type { Favorite } from './types';
import {
  homeKeys,
  homeOrder,
  homeOrderKey,
  isHomeSection,
  searchOnlyKey,
  selectedHomeSections,
  type HomeSection,
  type HomeTile,
  type NewTabHome,
} from './new-tab-layout';

function labels(values: readonly string[]) {
  return values.map((value) => value.replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean);
}

// 新しいタブを開いた人に見える範囲。本文による無題の補完や内部URL、カードIDの送信をしない。
export function homeTiles(posts: readonly Favorite[], selected: readonly HomeSection[]): HomeTile[] {
  const model = dailyModel(
    posts.filter((p) => !(p.kind === 'bookmark' && p.file)),
    undefined,
    selected,
  );
  return selected.map((section) => {
    if (section === 'journal') return { section, count: Number(!!model.journal), labels: [] };
    if (section === 'week') return { section, count: model.week.length, labels: [] };
    if (section === 'tasks')
      return {
        section,
        count: model.tasks.length,
        labels: labels(model.tasks.slice(0, 3).map((t) => t.label)),
      };
    const rows = section === 'reminders' ? [...model.due, ...model.upcoming] : model[section];
    return {
      section,
      count: rows.length,
      labels: labels(rows.slice(0, 3).map((p) => (p.kind === 'post' ? p.author.name : p.title))),
    };
  });
}

export async function allowedHomeSection(api: typeof chrome, section: unknown) {
  if (inProfile() || !isHomeSection(section)) return;
  const saved = await api.storage.local.get(homeKeys);
  if (selectedHomeSections(saved).includes(section)) return section;
}

export async function newTabHome(api: typeof chrome, read = quickLibrary): Promise<NewTabHome> {
  const hidden = { searchOnly: true, blocks: [] };
  if (inProfile()) return hidden;
  const saved = await api.storage.local.get(homeKeys);
  if (saved[searchOnlyKey] === true) return hidden;
  const selected = selectedHomeSections(saved);
  // 既定の状態ならデータベースに触れない。ピン留めには別途、従来の二つの許可が必要。
  if (!selected.length) return { searchOnly: false, blocks: [{ section: 'pins' }] };
  const tiles = homeTiles(await read(), selected);
  const latest = await api.storage.local.get(homeKeys);
  if (inProfile() || latest[searchOnlyKey] === true) return hidden;
  const enabled = selectedHomeSections(latest);
  const blocks: NewTabHome['blocks'] = [];
  for (const section of homeOrder(latest[homeOrderKey])) {
    if (section === 'pins') blocks.push({ section });
    else {
      const tile = tiles.find((t) => t.section === section);
      if (tile && enabled.includes(section)) blocks.push(tile);
    }
  }
  return { searchOnly: false, blocks };
}
