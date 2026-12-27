import {
  combineAppearances,
  mergeAppearances,
  parseAppearances,
  readAppearances,
  searchSyncEnabled,
  type AppearanceState,
} from './library-preferences';
import {
  combineSearches,
  mergeSearchState,
  parseSearches,
  readSearchState,
  type SearchState,
} from './saved-search-sync';
import { appearanceFile, searchFile } from './pin-path';

export interface PreferenceFile<T> {
  name: string;
  profileSuffix: string;
  enabled?: () => Promise<boolean>;
  read: () => Promise<T | undefined>;
  has: (state: T) => boolean;
  parse: (data: unknown) => T;
  merge: (remote: T) => Promise<unknown>;
  combine: (local: T, remote: T) => T;
}
export const appearances: PreferenceFile<AppearanceState> = {
  name: appearanceFile,
  profileSuffix: '.views',
  read: readAppearances,
  has: (state) => !!(state.tags.length || state.order),
  parse: parseAppearances,
  merge: mergeAppearances,
  combine: combineAppearances,
};

export const searches: PreferenceFile<SearchState> = {
  name: searchFile,
  profileSuffix: '.searches',
  enabled: () => searchSyncEnabled(),
  read: readSearchState,
  has: (state) => state.entries.length > 0,
  parse: parseSearches,
  merge: mergeSearchState,
  combine: combineSearches,
};
