import { localDay, shiftDay } from '../lib/daily';
import { changeDaily, type DailyPatch } from '../lib/daily-store';
import { dailyText as t } from '../lib/daily-text';
import { openedProfile } from '../lib/profile-context';
import { readingLabel } from '../lib/reading-labels';
import type { Favorite } from '../lib/types';
import { userErrorMessage } from '../lib/user-error';
import { beginButtonProgress } from './button-progress';
import { button, el } from './elements';
import './styles/daily.css';

export function dailyActions(post: Favorite, changed?: (saved: Favorite) => unknown) {
  const profile = openedProfile();
  const root = el('details', 'daily-actions');
  const summary = el('summary');
  const tools = el('div', 'daily-tools');
  const feedback = el('span', 'daily-help');
  feedback.setAttribute('role', 'status');
  function toggle(key: 'later' | 'resume') {
    const control = button(
      t(key),
      'daily-chip daily-' + key,
      () => void save(control, { [key]: !post.daily?.[key] }),
    );
    return control;
  }
  const later = toggle('later'),
    resume = toggle('resume');
  resume.title = t('resumeHelp');
  resume.setAttribute('aria-description', resume.title);
  const date = el('input', 'daily-date');
  date.type = 'date';
  const field = el('label', 'daily-field', t('date'));
  field.append(date);
  const apply = button(t('set'), 'daily-chip daily-apply', () => {
    if (date.reportValidity()) void save(apply, { remind: date.value });
  });
  date.required = true;
  const clear = button(t('dismiss'), 'daily-chip daily-clear', () => void save(clear, { remind: null }));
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
  async function save(control: HTMLButtonElement, patch: DailyPatch) {
    if (!root.isConnected || root.inert || profile !== openedProfile()) return;
    const finish = beginButtonProgress(control, readingLabel.saving());
    root.inert = true;
    feedback.textContent = '';
    try {
      post = await changeDaily(post, patch);
      if (profile !== openedProfile()) return;
      paint('remind' in patch);
      const { id, daily, savedAt, updatedAt } = post;
      root.dispatchEvent(
        new CustomEvent('truefav-daily-change', {
          bubbles: true,
          detail: { id, daily, savedAt, updatedAt },
        }),
      );
      await changed?.(post);
      if (profile === openedProfile()) feedback.textContent = patch.resume ? t('resumeHelp') : t('saved');
    } catch (error) {
      feedback.textContent = userErrorMessage(error, t('error'));
    } finally {
      root.inert = false;
      finish();
    }
  }
  paint();
  return root;
}
