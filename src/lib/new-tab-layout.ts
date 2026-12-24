import { homeSections, type HomeSection, type HomeBlock } from './home-layout';
export { homeSections, homeOrder, isHomeSection, type HomeSection, type HomeBlock } from './home-layout';
import { newTabKey } from './side-panel';

export type HomeTile = { section: HomeSection; count: number; labels: string[] };
export type NewTabHome = { searchOnly: boolean; blocks: (HomeTile | { section: 'pins' })[] };

export const homeOrderKey = 'truefav:new-tab:home:order';
export const searchOnlyKey = 'truefav:new-tab:home:search-only';
export const homeKey = (section: HomeBlock) =>
  section === 'pins' ? newTabKey : 'truefav:new-tab:home:' + section;
export const homeKeys = [homeOrderKey, searchOnlyKey, ...homeSections.map(homeKey)];

export function selectedHomeSections(saved: Record<string, unknown>) {
  return saved[searchOnlyKey] === true ? [] : homeSections.filter((key) => saved[homeKey(key)] === true);
}
