import { journalFilterLabel, journalFilterTitle } from '../lib/journal-filter';
import type { Query } from '../lib/types';

export function createJournalFilter(value: Query['journal'], onChange?: (value: Query['journal']) => void) {
  const select = document.createElement('select');
  select.className = 'journal-filter';
  select.title = journalFilterTitle();
  select.setAttribute('aria-label', select.title);
  for (const mode of [undefined, 'include', 'only'] as const) {
    const option = document.createElement('option');
    option.value = mode ?? '';
    option.textContent = journalFilterLabel(mode);
    select.append(option);
  }
  select.value = value === 'include' || value === 'only' ? value : '';
  if (onChange)
    select.onchange = () => {
      const mode = select.value;
      onChange(mode === 'include' || mode === 'only' ? mode : undefined);
    };
  return select;
}
