import { localDay } from '../lib/daily';
import {
  finishStep,
  goals,
  libraryMilestones,
  nextStep,
  progress,
  progressKey,
  saveProgress,
  type Goal,
  type Progress,
  type Step,
  type Surface,
} from '../lib/onboarding';
import { introText as text } from '../lib/onboarding-text';
import type { Favorite } from '../lib/types';
import { button, el, icon, type IconName } from './elements';
import { stylePicker, type StyleActions } from './onboarding-styles';

interface Actions extends StyleActions {
  search(): void;
  transfer(): void;
  profile?(): void;
  board?(): void;
  rediscover?(): void;
  videos?(): void;
}

interface Situation {
  cards: readonly Favorite[];
  eligible: boolean;
  visible: boolean;
  connected: boolean;
  query: string;
  matches: readonly Favorite[];
}

const symbols: Record<Goal, IconName> = {
  links: 'bookmark',
  notes: 'memo',
  social: 'heart',
  ai: 'sparkle',
  transfer: 'upload',
};

function suggestion(surface: Surface, goal?: Goal) {
  switch (goal) {
    case 'notes':
      return text.write();
    case 'transfer':
      return text.bring();
    case 'ai':
      return text.aiStart();
    case 'social':
      return surface === 'mobile'
        ? text.mobile()
        : surface === 'extension'
          ? text.postExtension()
          : text.postWeb();
    default:
      return text[surface]();
  }
}

// 選択で変わるのは案内だけ。実際の保存やアクセス許可は既存の画面から行う。
function purposePicker(surface: Surface, actions: Actions, settings: boolean, changed?: () => void) {
  const box = el('section', 'onboarding-welcome');
  const title = el(settings ? 'h3' : 'h2');
  const choices = el('div', 'onboarding-goals');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', text.title());
  const help = el('p', 'onboarding-multi', text.multi());
  const tip = el('p', 'onboarding-tip');
  tip.setAttribute('aria-live', 'polite');
  const skip = button(text.skip(), 'onboarding-skip', () => {
    saveProgress({ skipped: true });
    update();
    title.tabIndex = -1;
    title.focus();
  });
  const buttons = goals.map((goal) => {
    const control = button(
      text[goal](),
      'onboarding-goal',
      () => {
        const selected = progress().goals;
        const next = selected.includes(goal) ? selected.filter((item) => item !== goal) : [goal, ...selected];
        saveProgress({ goals: next });
        update();
        changed?.();
      },
      symbols[goal],
    );
    control.dataset.goal = goal;
    return control;
  });
  choices.append(...buttons);
  const styles = stylePicker(actions, settings);
  const next = el('div', 'onboarding-next');
  next.append(styles.panel);
  if (!settings) next.append(skip);
  box.append(title, help, choices, tip, next);
  function update() {
    const state = progress();
    const simple = !settings && state.skipped;
    choices.hidden = help.hidden = skip.hidden = simple;
    const primary = simple ? undefined : state.goals[0];
    box.dataset.primaryGoal = primary ?? '';
    title.textContent = simple ? text.plain() : text.title();
    buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(state.goals.includes(goals[i]))));
    tip.textContent = suggestion(surface, primary);
    styles.update(state.goals, simple);
  }
  update();
  return { box, update };
}

function guidance(surface: Surface, step: Step | 'found') {
  switch (step) {
    case 'search':
      return [text[`${surface}Saved`](), text.find(), text.search()];
    case 'found':
      return [text.found(), text.again()];
    case 'tags':
      return [text.tags(), text.tagTip()];
    case 'sync':
      return [text.sync(), text.syncTip(), text.sync()];
    case 'ai':
      return [text.ai(), text.aiTip(), text.connect()];
    case 'board':
      return [text.board(), text.boardTip(), text.board()];
    case 'rediscover':
      return [text.rediscover(), text.older(), text.rediscover()];
  }
}

function guideActions(actions: Actions, state: Progress, hasCards: boolean) {
  const list = el('div', 'onboarding-links');
  function link(label: string, run?: () => void, hint?: string) {
    if (!run) return;
    const row = el('div', 'onboarding-option');
    row.append(button(label, 'onboarding-link', run, 'arrow'));
    if (hint) row.append(el('p', '', hint));
    list.append(row);
  }
  const steps = el('ol', 'onboarding-progress');
  for (const [label, complete] of [
    [text.save(), hasCards],
    [text.search(), state.found],
  ] as const) {
    const step = el('li', '', label);
    if (complete) {
      step.classList.add('complete');
      step.prepend(icon('check'));
    }
    steps.append(step);
  }
  list.append(steps);
  link(text.url(), actions.bookmark);
  link(text.note(), actions.note);
  if (hasCards) link(text.search(), actions.search, text.find());
  link(text.setup(), actions.social);
  link(text.move(), actions.transfer);
  link(text.videos(), actions.videos);
  link(text.sync(), actions.sync, text.syncTip());
  link(text.profiles(), actions.profile, text.profileTip());
  link(text.connect(), actions.ai, text.aiTip());
  if (hasCards) link(text.board(), actions.board, text.boardTip());
  return list;
}

export function createOnboarding(surface: Surface, actions: Actions) {
  const panel = el('aside', 'onboarding-hint');
  panel.hidden = true;
  panel.setAttribute('aria-live', 'polite');
  const welcome = purposePicker(surface, actions, false);
  let returning = progress().started;
  let last: Situation | undefined;
  let shown: Step | 'found' | undefined;
  let dismissedAt = -1;
  let day = '';
  let stats: ReturnType<typeof libraryMilestones> | undefined;

  function hide() {
    panel.hidden = true;
    shown = undefined;
    panel.replaceChildren();
    delete panel.dataset.tip;
  }
  function close(step: Step | 'found') {
    if (step !== 'found') finishStep(step);
    dismissedAt = last?.cards.length ?? 0;
    hide();
  }
  function show(step: Step | 'found') {
    panel.hidden = false;
    if (step === shown) return;
    shown = step;
    const [heading, detail, label] = guidance(surface, step);
    const copy = el('div', 'onboarding-copy');
    if (heading !== label) copy.append(el('strong', '', heading));
    copy.append(el('p', '', detail));
    const dismiss = button('', 'onboarding-close', () => close(step), 'close');
    dismiss.setAttribute('aria-label', text.dismiss());
    panel.replaceChildren(copy);
    const action = step === 'tags' || step === 'found' ? undefined : actions[step];
    if (label && action) {
      const go = button(
        label,
        'onboarding-action',
        () => {
          // 検索欄へ移動しただけでは完了にしない。
          if (step !== 'search') close(step);
          action();
        },
        step === 'search' ? 'search' : 'arrow',
      );
      go.dataset.step = step;
      panel.append(go);
    }
    panel.append(dismiss);
    panel.dataset.tip = step;
  }

  function update(input: Situation) {
    const previous = last;
    last = input;
    if (input.cards !== previous?.cards) stats = undefined;
    if (!input.eligible || !input.visible || !input.cards.length) return hide();
    const state = progress();
    if (state.skipped || !state.started) return hide();
    if (input.query.trim()) {
      if (!input.matches.length) return hide();
      if (shown === 'found') return;
      if (state.found) return hide();
      const guiding = shown === 'search' || (!state.done.includes('search') && input.cards.length < 3);
      saveProgress({ found: true, done: [...new Set<Step>([...state.done, 'search'])] });
      if (!guiding) return hide();
      return show('found');
    }
    if (shown === 'found') return close('found');
    if (dismissedAt === input.cards.length) return hide();
    const today = localDay();
    if (!stats || today !== day) {
      day = today;
      stats = libraryMilestones(input.cards, day);
    }
    const step = nextStep(
      state,
      stats,
      returning,
      (key) => key === 'tags' || (!!actions[key] && (key !== 'sync' || !input.connected)),
    );
    if (!step) return hide();
    show(step);
  }
  function guide() {
    const root = el('div', 'onboarding-guide');
    const picker = purposePicker(surface, actions, true, welcome.update);
    const status = el('p', 'onboarding-status');
    status.setAttribute('role', 'status');
    const controls = el('div', 'onboarding-controls');
    const again = button(
      text.restart(),
      'onboarding-restart',
      () => {
        saveProgress({ started: !!last?.cards.length, skipped: false, found: false, done: [] });
        returning = false;
        dismissedAt = -1;
        welcome.update();
        if (last) update(last);
        status.textContent = text.resumed();
        refresh();
      },
      'refresh',
    );
    const stop = button(text.stop(), 'onboarding-stop', () => {
      saveProgress({ skipped: true });
      welcome.update();
      hide();
      status.textContent = '';
      refresh();
      again.focus();
    });
    function refresh() {
      stop.hidden = progress().skipped;
      links.replaceChildren(guideActions(actions, progress(), !!last?.cards.length));
    }
    const links = el('div');
    controls.append(again, stop);
    root.append(picker.box, controls, status, links);
    refresh();
    return root;
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== progressKey && event.key !== null) return;
    welcome.update();
    if (last) update(last);
  });
  return { welcome: welcome.box, panel, update, guide };
}
