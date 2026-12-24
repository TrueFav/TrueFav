import { dailyText } from '../lib/daily-text';
import { currentLanguage, uiText } from '../lib/i18n';
import { isHomeSection, type HomeSection, type HomeTile } from '../lib/new-tab-layout';
import { el, icon, type IconName } from './elements';

const marks: Record<HomeSection, IconName> = {
  journal: 'memo',
  tasks: 'check',
  later: 'bookmark',
  resume: 'play',
  reminders: 'history',
  discover: 'sparkle',
  week: 'grid',
};

function emptyLabel(section: Exclude<HomeSection, 'journal' | 'week'>) {
  switch (section) {
    case 'tasks':
      return uiText('未完了の項目はありません', 'No unfinished tasks');
    case 'resume':
      return uiText('カードの詳細で続きを指定できます', 'Choose Continue in card details');
    case 'later':
      return uiText('あとで見るカードはありません', 'No cards saved for later');
    case 'discover':
      return uiText('保存から1週間後にここに表示します', 'Cards appear here after a week');
    case 'reminders':
      return uiText('再表示の予定はありません', 'No reminders set');
  }
}

export function homeTile({ section, count, labels }: HomeTile, open: (key: HomeSection) => void) {
  if (!isHomeSection(section) || !Number.isSafeInteger(count) || count < 0 || !Array.isArray(labels)) return;
  const tile = el('button', 'home-tile');
  tile.type = 'button';
  tile.dataset.section = section;
  const title = el('span', 'home-title');
  title.append(icon(marks[section]), el('b', '', dailyText(section)));
  if (section === 'journal') {
    const date = new Intl.DateTimeFormat(currentLanguage(), {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    }).format(new Date());
    title.append(el('span', 'home-date', date));
  }
  if (section !== 'journal' && section !== 'week') title.append(el('span', 'home-count', String(count)));
  title.append(icon('chevron'));
  tile.append(title);

  if (section === 'journal') {
    const label = count
      ? uiText('今日のメモを開く', 'Open today’s note')
      : uiText('今日のメモを書く', 'Write today’s note');
    tile.append(el('span', 'home-action', label));
  } else if (section === 'week') {
    tile.append(
      el('span', 'home-action', uiText('直近7日間に{0}件を保存', '{0} saved in the last 7 days', count)),
    );
  } else if (!labels.length) {
    tile.append(
      el('span', 'home-empty', count ? uiText('TrueFavで開く', 'Open in TrueFav') : emptyLabel(section)),
    );
  } else {
    for (const text of labels.slice(0, 3)) {
      if (typeof text !== 'string') continue;
      const row = el('span', 'home-label', text);
      row.dir = 'auto';
      tile.append(row);
    }
  }
  tile.onclick = () => open(section);
  return tile;
}
