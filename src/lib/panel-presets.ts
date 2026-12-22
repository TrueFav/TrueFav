import { normalizeSidePanelSettings, panelTags, type SidePanelSettings } from './side-panel';

export const presetsKey = 'truefav:side-panel:presets';
export const presetLimit = 30;
export const presetNameLength = 48;
export const presetQueryLength = 512;

export interface PanelPreset {
  id: string;
  name: string;
  filters: SidePanelSettings;
  query: string;
}

export function presetName(text: string) {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

// 復元時に条件が欠落し、意図せず対象が広がることを防ぐ。
export function panelPresets(data: unknown): PanelPreset[] {
  if (data === undefined) return [];
  if (!Array.isArray(data) || data.length > presetLimit) throw Error();
  const ids = new Set<string>();
  const names = new Set<string>();
  return data.map(({ id, name, query, filters: raw }) => {
    const filters = normalizeSidePanelSettings(raw);
    if (
      typeof id !== 'string' ||
      !/^[a-z0-9-]{1,64}$/i.test(id) ||
      ids.has(id) ||
      typeof name !== 'string' ||
      !name ||
      name !== presetName(name) ||
      name.length > presetNameLength ||
      names.has(name.toLowerCase()) ||
      typeof query !== 'string' ||
      query.length > presetQueryLength ||
      raw?.mode !== filters.mode ||
      raw.network !== filters.network ||
      raw.tag !== filters.tag ||
      (raw.tags !== undefined &&
        (!Array.isArray(raw.tags) ||
          raw.tags.length !== panelTags(filters).length ||
          raw.tags.some((tag: unknown, i: number) => tag !== panelTags(filters)[i])))
    )
      throw Error();
    ids.add(id);
    names.add(name.toLowerCase());
    return { id, name, query, filters };
  });
}
