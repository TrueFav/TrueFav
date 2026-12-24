import { localDay, shiftDay } from '../lib/daily';
import { changeDaily, type DailyPatch } from '../lib/daily-store';
import { dailyText as t } from '../lib/daily-text';
import { openedProfile } from '../lib/profile-context';
import type { Favorite } from '../lib/types';
import { userErrorMessage } from '../lib/user-error';
import { button, el } from './elements';
import './styles/daily.css';

export function dailyActions(post: Favorite, changed?: (saved: Favorite) => unknown) {
  const profile = openedProfile();
  const root = el('details', 'daily-actions');
  const summary = el('summary');
  const tools = el('div', 'daily-tools');
  const feedback = el('span', 'daily-help');
  feedback.setAttribute('role', 'status');
  const toggle = (key: 'later' | 'resume') =>
    button(t(key), 'daily-chip daily-' + key, () => void save({ [key]: !post.daily?.[key] }));
  const later = toggle('later'),
    resume = toggle('resume');
  const date = el('input', 'daily-date');
  date.type = 'date';
  const field = el('label', 'daily-field', t('date'));
  field.append(date);
  const apply = button(t('set'), 'daily-chip daily-apply', () => {
    if (date.reportValidity()) void save({ remind: date.value });
  });
  date.required = true;
  const clear = button(t('dismiss'), 'daily-chip daily-clear', () => void save({ remind: null }));
  const dates = el('div', 'daily-tools');
  dates.append(field, apply, clear);
  tools.append(later, resume);
  root.append(summary, tools, dates, el('p', 'daily-help', t('remindHelp')), feedback);
  function paint(reset = false) {
    const flags = post.daily;
    const marks = [flags?.later && t('later'), flags?.resume && t('resume'), flags?.remind].filter(Boolean);
    summary.textContent = marks.length ? marks.join(' · ') : t('actions');
    later.setAttribute('aria-pressed', String(!!flags?.later));
    resume.setAttribute('aria-pressed', String(!!flags?.resume));
    clear.hidden = !flags?.remind;
    date.min = localDay();
    if (reset || date.value === date.defaultValue) {
      date.defaultValue = flags?.remind ?? shiftDay(date.min, 1);
      date.value = date.defaultValue;
    }
  }
  async function save(patch: DailyPatch) {
    if (!root.isConnected || root.inert || profile !== openedProfile()) return;
    root.inert = true;
    try {
      post = await changeDaily(post, patch);
      if (profile !== openedProfile()) return;
      paint('remind' in patch);
      feedback.textContent = t('saved');
      await changed?.(post);
    } catch (error) {
      feedback.textContent = userErrorMessage(error, t('error'));
    } finally {
      root.inert = false;
    }
  }
  paint();
  return root;
}
