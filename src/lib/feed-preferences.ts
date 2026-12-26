import { getMeta, setMeta } from './repository-state';
import { socialInfo, type CaptureService } from './social';
import { normalizeTags } from './validation';
import { requireMain } from './feed-session';

type Preferences = {
  tags: Partial<Record<CaptureService, string[]>>;
  lookup: boolean;
};
const key = 'truefav:feed-preferences-v1';

export async function feedPreferences(): Promise<Preferences> {
  requireMain();
  const data = await getMeta<Preferences>(key);
  const tags: Preferences['tags'] = {};
  for (const site of Object.keys(socialInfo) as CaptureService[]) {
    const values = data?.tags?.[site];
    if (Array.isArray(values)) tags[site] = normalizeTags(values);
  }
  return { tags, lookup: data?.lookup === true };
}

export async function saveFeedPreferences(preferences: Preferences) {
  requireMain();
  await setMeta(key, preferences);
}
