import { checkedBatchTags } from '../lib/batch-tags';
import { applyBatchTags } from '../lib/client';
import { tagIcons, type TagAppearance } from '../lib/library-preferences';
import { reorderPins } from '../lib/pins';
import { inProfile } from '../lib/profile-context';
import { tagGroups } from '../lib/query';
import { planTagMerge, tagVariants } from '../lib/tag-organization';
import { uiText } from '../lib/i18n';
import { action, dialog, toast } from './dialogs';
import { button, el, icon, iconButton } from './elements';
import type { LibraryLayoutContext } from './library-layout-context';
import { library } from './library-state';
import { moved, drag } from './pin-order';
import { tagLabels as label } from './tag-labels';
import './styles/tag-organizer.css';

const palette = ['#c75a45', '#b87825', '#63904b', '#378888', '#4e76ba', '#9965b8', '#c45b8d'];
export function tagMark(style?: TagAppearance, fallback?: string) {
  const mark = el('span', 'tag-mark');
  const chosen = tagIcons.find((name) => name === style?.icon);
  if (chosen) mark.append(icon(chosen));
  const color = style?.color ?? fallback;
  if (color) mark.style.setProperty('--tag-color', color);
  return mark;
}

// 説明・候補は端末内で作る。接続も、カード情報のクリップボードへのコピーも行わない。
function aiAdvice() {
  const box = el('details', 'tag-advice');
  const prompt = el('textarea');
  prompt.readOnly = true;
  prompt.value = label.prompt();
  prompt.ariaLabel = label.ai();
  const copy = button(
    label.copy(),
    'button secondary',
    async () => {
      try {
        await navigator.clipboard.writeText(prompt.value);
        copy.textContent = label.copied();
      } catch {
        prompt.focus();
        prompt.select();
      }
    },
    'copy',
  );
  box.append(el('summary', '', label.ai()), el('p', '', label.promptHint()), prompt, copy);
  return box;
}

function appearancePanel(style: TagAppearance | undefined, set: (change: TagAppearance) => void) {
  const panel = el('div', 'tag-style');
  function group(title: string) {
    const list = el('div', 'tag-choices');
    list.setAttribute('role', 'group');
    list.ariaLabel = title;
    panel.append(el('strong', '', title), list);
    return list;
  }
  const colors = group(label.color());
  for (const color of ['', ...palette]) {
    const pick = button(color ? '' : label.auto(), 'tag-choice', () => set({ color: color || undefined }));
    pick.setAttribute('aria-pressed', String(color === (style?.color ?? '')));
    if (color) {
      pick.ariaLabel = color;
      pick.title = color;
      pick.append(tagMark({ color }));
    }
    colors.append(pick);
  }
  const icons = group(label.icon());
  for (const name of ['', ...tagIcons]) {
    const pick = button(name ? '' : label.auto(), 'tag-choice', () => set({ icon: name || undefined }));
    pick.setAttribute('aria-pressed', String(name === (style?.icon ?? '')));
    if (name) {
      pick.ariaLabel = name;
      pick.title = name;
      pick.append(tagMark({ icon: name, color: style?.color }));
    }
    icons.append(pick);
  }
  return panel;
}

function mergePanel(names: string[], commit: (plan: ReturnType<typeof planTagMerge>) => void) {
  const details = el('details', 'tag-merge');
  const variants = tagVariants(names);
  details.append(el('summary', '', label.merge() + (variants.length ? ' · ' + variants.length : '')));
  details.ontoggle = () => {
    if (!details.open || details.children.length > 1) return;
    const source = el('select'),
      target = el('select');
    const summary = el('p');
    const preview = el('ul');
    const submit = button('', 'button primary');
    if (variants.length) details.append(el('strong', '', label.variants()));
    for (const [first, ...others] of variants.slice(0, 12)) {
      for (const next of others.slice(0, 5)) {
        details.append(
          button(next + ' → ' + first, 'button secondary', () => {
            source.value = next;
            target.value = first;
            review();
          }),
        );
      }
    }
    for (const [field, title] of [
      [source, label.from()],
      [target, label.to()],
    ] as const) {
      const row = el('label', '', title);
      for (const tag of names) field.add(new Option(tag, tag));
      row.append(field);
      details.append(row);
      field.onchange = review;
    }
    details.append(summary, preview, el('p', '', label.shareWarning()), submit);
    source.value = variants[0]?.[1] ?? names[1];
    target.value = variants[0]?.[0] ?? names[0];
    review();
    function review() {
      const plan = planTagMerge(library.posts, source.value, target.value);
      summary.textContent =
        label.review(plan.changes.size) + (plan.skipped ? ' ' + label.skipped(plan.skipped) : '');
      preview.replaceChildren();
      let i = 0;
      for (const { target: card } of plan.changes.values()) {
        if (++i > 10) {
          preview.append(el('li', '', '…'));
          break;
        }
        preview.append(el('li', '', card.label));
      }
      submit.textContent = label.submit(source.value, target.value);
      submit.disabled = !plan.changes.size || !!plan.overLimit;
      submit.onclick = () => commit(plan);
    }
  };
  return details;
}

export function organizerButton(context: LibraryLayoutContext, demo: boolean, changed: () => Promise<void>) {
  const open = iconButton(
    label.title(),
    'edit',
    () =>
      void action(async () => {
        await context.refresh();
        if (open.isConnected) showOrganizer(context, demo, changed);
      }),
  );
  open.classList.add('organize-tags');
  open.setAttribute('aria-haspopup', 'dialog');
  return open;
}

function showOrganizer(context: LibraryLayoutContext, demo: boolean, changed: () => Promise<void>) {
  const modal = dialog(label.title(), undefined, { stack: true });
  modal.box.classList.add('tag-organizer');
  const rows = tagGroups(library.posts).tags;
  const names = rows.map((r) => r.tag);
  const counts = new Map(rows.map((r) => [r.tag, r.count]));
  let edit: string | undefined;
  let limit = 60;
  const find = el('input', 'tag-find');
  find.type = 'search';
  find.ariaLabel = find.placeholder = label.find();
  find.hidden = names.length <= 12;
  find.oninput = () => {
    limit = 60;
    draw();
  };
  const list = el('div', 'tag-organizer-list');
  const reset = button(label.count(), 'button secondary', () => run(() => context.store.setOrder([])));
  const unused = el('details', 'tag-unused');
  if (!demo) {
    const sync = el('input');
    sync.type = 'checkbox';
    sync.checked = context.preferences().syncSearches;
    const choice = el('label', 'search-sync-option');
    const hint = el('p', '', label.syncHint());
    hint.id = 'sync-search-hint';
    sync.setAttribute('aria-describedby', hint.id);
    choice.append(sync, label.sync());
    sync.onchange = () =>
      run(async () => {
        try {
          await context.store.setSyncSearches(sync.checked);
        } catch (error) {
          sync.checked = !sync.checked;
          throw error;
        }
      });
    modal.body.append(choice, hint);
  }
  if (!demo && !inProfile()) modal.body.append(aiAdvice());
  if (names.length >= 2)
    modal.body.append(
      mergePanel(names, ({ changes }) =>
        run(async () => {
          if (demo) {
            library.posts = library.posts.map((post) => {
              const change = changes.get(post.id);
              return change ? { ...post, tags: checkedBatchTags(post, change) } : post;
            });
            library.searched = '';
          } else await applyBatchTags(changes);
          modal.setDismissible(true);
          modal.close();
          await changed();
          toast(uiText('{0}件のタグを変更しました', 'Updated tags on {0} cards', changes.size));
        }),
      ),
    );
  if (rows.length) modal.body.append(el('p', '', label.intro()), find, list);
  if (!demo) modal.body.append(unused, el('p', '', label.info()));
  modal.footer.append(reset, button(label.close(), 'button primary', modal.close));
  draw();

  function run(task: () => Promise<unknown>, focus?: string) {
    if (modal.body.inert) return;
    modal.body.inert = modal.footer.inert = true;
    modal.setDismissible(false);
    void action(async () => {
      try {
        await task();
        await context.refresh();
      } finally {
        modal.setDismissible(true);
        modal.body.inert = modal.footer.inert = false;
        if (modal.box.open) draw(focus);
      }
    });
  }

  function draw(focus?: string) {
    const { tags, order } = context.preferences();
    const pinned = context.shortcuts().pinned;
    const fixed = new Set(pinned);
    const unassigned = [...new Set([...order, ...tags.keys()])].filter(
      (name) => !counts.has(name) && !fixed.has(name),
    );
    unused.hidden = !unassigned.length;
    if (!unused.hidden) {
      const detail = el('p', '', unassigned.join(' · '));
      unused.replaceChildren(
        el('summary', '', label.unused() + ' · ' + unassigned.length),
        detail,
        el('p', '', label.keep()),
        button(label.clearUnused(), 'button secondary', () =>
          run(() => context.store.forgetTags(unassigned)),
        ),
      );
    }
    const rest = context
      .order(rows)
      .map((r) => r.tag)
      .filter((tag) => !fixed.has(tag));
    const term = find.value.trim().normalize('NFKC').toLowerCase();
    const matches = (name: string) => !term || name.normalize('NFKC').toLowerCase().includes(term);
    const fixedMatches = pinned.filter(matches);
    const others = rest.filter(matches);
    const shown = [...fixedMatches, ...others];
    reset.hidden = !order.length;
    list.replaceChildren();
    let selected: HTMLButtonElement | undefined;
    for (const name of shown.slice(0, limit)) {
      const locked = fixed.has(name);
      const all = locked ? pinned : rest;
      const line = el('div', 'organize-tag-row');
      line.dataset.group = locked ? 'pin' : 'tag';
      line.dataset.tag = name;
      const style = tags.get(name);
      const handle = el('span', 'tag-grip', '⠿');
      handle.title = uiText('ドラッグで並べ替え', 'Drag to reorder');
      handle.setAttribute('aria-hidden', 'true');
      const move = (to: string) => {
        const next = moved(all, name, to);
        run(async () => {
          if (locked) await reorderPins('tag', next);
          else await context.store.setOrder(next);
        }, name);
      };
      const selectable = locked ? fixedMatches : others;
      const index = selectable.indexOf(name);
      const up = button('↑', 'tag-move', () => move(selectable[index - 1]));
      const down = button('↓', 'tag-move', () => move(selectable[index + 1]));
      up.ariaLabel = label.up() + ' · ' + name;
      down.ariaLabel = label.down() + ' · ' + name;
      up.disabled = index === 0 || (locked && demo);
      down.disabled = index === selectable.length - 1 || (locked && demo);
      if (!up.disabled || !down.disabled)
        drag(
          handle,
          () => list,
          '[data-group="' + line.dataset.group + '"]',
          (target) => move(target.dataset.tag!),
        );
      else handle.style.visibility = 'hidden';
      const select = button(name, 'tag-pick', () => {
        edit = edit === name ? undefined : name;
        draw(name);
      });
      select.setAttribute('aria-expanded', String(edit === name));
      select.prepend(tagMark(style));
      if (locked) select.append(icon('pin'));
      select.append(el('small', '', String(counts.get(name) ?? 0)));
      if (name === focus) selected = select;
      line.append(handle, select, up, down);
      list.append(line);
      if (edit === name)
        list.append(appearancePanel(style, (patch) => run(() => context.store.setTag(name, patch), name)));
    }
    if (shown.length > limit)
      list.append(
        button(label.more(), 'button secondary', () => {
          limit += 60;
          draw();
        }),
      );
    selected?.focus({ preventScroll: true });
  }
}
