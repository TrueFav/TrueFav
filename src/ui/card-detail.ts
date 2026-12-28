import { detailTarget } from '../lib/card-detail-target';
import {
  pageFor,
  rememberSelection,
  rememberPosition,
  restorePosition,
  type Page,
} from './card-detail-position';
import { cardDetailHistory } from '../lib/card-detail-history';
import { detailLabel as label } from '../lib/card-detail-labels';
import { cardHeading } from '../lib/card-heading';
import { uiText } from '../lib/i18n';
import { openedProfile } from '../lib/profile-context';
import type { Favorite } from '../lib/types';
import { detailRelations, detailTitle, readCard } from './card-detail-content';
import { detailEditor } from './card-detail-editor';
import { copyCardLink } from './copy-card-link';
import { action, dialog, toast } from './dialogs';
import { button, el, iconButton, icon } from './elements';
import { isDemo, library, memoEditors, type LibraryView } from './library-state';
import { installLinkReader, releaseMarkdown, type LinkOrigin } from './markdown-note';
import './styles/card-detail.css';
import { cardBrowser } from './card-browse';
import { readingSession } from './reading-position';

type Editor = ReturnType<typeof detailEditor>;
type Pin = (id: string, title: string) => HTMLButtonElement;
let pinButton: Pin;
let active: { refresh(): void; open(post: Favorite): void } | undefined;

export function setupCardDetails(view: LibraryView, pin: Pin) {
  pinButton = pin;
  installLinkReader((post, origin) => openCardDetail(post, view, origin));
  return () => active?.refresh();
}

function lookup(page: Page) {
  return detailTarget(library.posts, page);
}
// 同じURLを保存し直しても、削除前の下書きを開かない。
const editKey = ({ id, savedAt }: Page) => id + '|' + savedAt;

// 内部リンクは一つのダイアログの中で移動。呼び出し元の編集フォームはそのまま残す。
export function openCardDetail(first: Favorite, view: LibraryView, origin?: LinkOrigin) {
  if (active) return active.open(first);
  const initial = pageFor(first);
  if (!lookup(initial)) return toast(label.missing(), true);
  const owner = openedProfile();
  const stack = cardDetailHistory(initial);
  const editors = new Map<string, Editor>();
  const selection = new Map<Editor, ReturnType<typeof rememberSelection>>();
  const returnToInput = rememberSelection(origin?.input);
  const trigger = document.activeElement as HTMLElement | null;
  const returnCard = trigger?.closest('.post-card')?.querySelector<HTMLButtonElement>('.card-pin')?.value;
  const { box, body, footer, close } = dialog(label.details(), undefined, {
    stack: true,
    dismiss: requestClose,
  });
  box.classList.add('card-detail', 'markdown-reader');
  const reading = readingSession(box);
  const head = box.querySelector<HTMLElement>('.dialog-heading')!;
  const back = iconButton(label.back(), 'arrow', () => travel(-1));
  back.classList.add('detail-back');
  const forward = iconButton(label.forward(), 'arrow', () => travel(1));
  forward.classList.add('detail-forward');
  const closeButton = head.querySelector('button')!;
  const actions = el('div', 'detail-actions');
  const expand = iconButton(label.expand(), 'expand', () => {
    const full = box.classList.toggle('detail-full');
    expand.replaceChildren(icon(full ? 'shrink' : 'expand'));
    expand.title = full ? label.shrink() : label.expand();
    expand.setAttribute('aria-label', expand.title);
    expand.setAttribute('aria-pressed', String(full));
  });
  expand.classList.add('detail-expand');
  const nav = el('div', 'detail-nav');
  nav.append(back, forward);
  const heading = head.querySelector('h2')!;
  head.replaceChildren(nav, heading, actions, expand, closeButton);
  let busy = false;
  let showing: Favorite | undefined;
  let rendered: Editor | undefined;
  let snapshot = library.posts;
  const available = () => box.open && box.isConnected && owner === openedProfile() && !library.loadFailed;
  const browse = cardBrowser(box, (page) => {
    if (busy || !available() || rendered) return;
    if (origin?.id === page.id) return requestClose();
    remember();
    stack.replace(page);
    show(true);
  });
  function remember() {
    rememberPosition(stack.current, body);
    if (!rendered) browse.remember(stack.current);
    if (rendered) selection.set(rendered, rememberSelection(rendered.input));
  }
  function visit(post: Favorite) {
    if (busy || !available()) return;
    if (post.id === origin?.id) return requestClose();
    if (post.id === stack.current.id) return;
    remember();
    stack.visit(pageFor(post));
    show();
  }

  function travel(delta: 1 | -1) {
    if (busy) return;
    if (delta === -1 && !stack.canBack) return requestClose();
    if (delta === 1 && !stack.canForward) return;
    remember();
    if (delta === -1) stack.back();
    else stack.forward();
    show(true);
  }

  function requestClose() {
    if (busy) return;
    const changed = [...editors.values()].filter((editor) => editor.dirty());
    if (changed.length && !window.confirm(label.close(changed.length))) return;
    reading.stop();
    for (const editor of editors.values()) void editor.dispose();
    editors.clear();
    close();
  }

  function cancelEdit() {
    if (busy || !rendered) return;
    if (rendered.dirty() && !window.confirm(label.discard())) return;
    forgetEditor();
    show(true);
  }
  function forgetEditor() {
    if (!rendered) return;
    void rendered.dispose();
    selection.delete(rendered);
    editors.delete(editKey(stack.current));
    rendered = undefined;
  }

  function startEdit() {
    if (!available() || busy) return;
    const post = lookup(stack.current);
    if (!post) return show();
    if (hasOtherEditor(post)) return toast(label.editing(), true);
    remember();
    editors.set(editKey(stack.current), detailEditor(post, visit, commit, cancelEdit));
    show();
  }
  function commit() {
    if (!available() || !rendered || busy) return;
    const post = lookup(stack.current);
    if (!post) return show();
    const editor = rendered;
    busy = true;
    head.inert = body.inert = footer.inert = true;
    void action(async () => {
      try {
        if (!(await editor.submit(post))) return;
        editors.delete(editKey(stack.current));
        selection.delete(editor);
        rendered = undefined;
        if (isDemo) view.render();
        else await view.refresh();
        if (!available()) return;
        head.inert = body.inert = footer.inert = false;
        show();
        toast(label.saved());
      } finally {
        busy = false;
        head.inert = body.inert = footer.inert = false;
        if (!lookup(stack.current)) show();
      }
    });
  }
  function hasOtherEditor(post: Favorite) {
    return (
      post.id === origin?.id || [...memoEditors.values()].some((form) => form.dataset.itemId === post.id)
    );
  }

  function header(post: Favorite) {
    const pin = pinButton(post.id, cardHeading(post).title);
    const copy = iconButton(label.copy(), 'link', () => {
      if (!available()) return;
      void copyCardLink(post, copy).then((ok) => {
        if (ok && copy.isConnected) toast(label.copied());
      });
    });
    copy.classList.add('detail-copy');
    actions.replaceChildren();
    if (!rendered) {
      const edit = button(uiText('編集', 'Edit'), 'button secondary small detail-edit', startEdit, 'edit');
      actions.append(edit);
    }
    actions.append(pin, copy);
  }
  function show(restore = false) {
    reading.stop();
    if (!available()) {
      close();
      return;
    }
    const page = stack.current;
    const post = lookup(page);
    snapshot = library.posts;
    showing = post;
    if (!rendered) releaseMarkdown(body);
    rendered = post ? editors.get(editKey(page)) : undefined;
    back.disabled = !stack.canBack && !origin;
    forward.disabled = !stack.canForward;
    footer.replaceChildren();
    footer.hidden = !rendered;
    box.classList.toggle('detail-editing', !!rendered);
    if (!post) {
      actions.replaceChildren();
      heading.textContent = label.details();
      body.replaceChildren(el('p', 'detail-empty', label.missing()));
      return;
    }
    header(post);
    const main = el('section', 'detail-main');
    const title = detailTitle(post);
    const rail = detailRelations(post, visit);
    const layout = el('div', 'detail-layout');
    layout.append(main);
    if (rail.childElementCount) layout.append(rail);
    if (rendered) {
      heading.textContent = rendered.label;
      main.append(rendered.form);
      footer.append(rendered.actions);
    } else {
      heading.textContent = label.details();
      main.append(title, readCard(post, view, visit, hasOtherEditor(post)));
      const pager = browse.read(post);
      if (pager) {
        footer.hidden = false;
        footer.append(pager);
      }
    }
    body.replaceChildren(layout);
    const focused = restore ? restorePosition(page, body) : undefined;
    if (rendered) {
      const reset = selection.get(rendered);
      if (reset) {
        rendered.repaint();
        reset();
      } else rendered.input.focus({ preventScroll: true });
    } else {
      const target = focused ?? title.querySelector<HTMLElement>('h2') ?? title;
      target.focus({ preventScroll: true });
    }
    if (!restore) body.scrollTop = 0;
    if (!rendered && !isDemo) reading.start(post, body, body, !page.expanded);
  }
  function refresh() {
    if (!available()) {
      close();
      return;
    }
    if (busy) return;
    const current = lookup(stack.current);
    if (snapshot !== library.posts && (!current || !rendered)) {
      remember();
      show(true);
    } else if (current && showing) {
      // ピンの再描画時も本文・編集中のカーソルには触れない。
      const old = actions.querySelector('.card-pin');
      if (old) {
        const pin = pinButton(current.id, cardHeading(current).title);
        if (pin.getAttribute('aria-pressed') !== old.getAttribute('aria-pressed')) old.replaceWith(pin);
      }
    }
  }
  box.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (rendered) {
      if (!rendered.dismiss()) cancelEdit();
    } else if (stack.canBack) travel(-1);
    else requestClose();
  });
  box.addEventListener('keydown', (event) => {
    if (event.isComposing || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof HTMLElement && event.target.closest('input,textarea,[contenteditable]'))
      return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      travel(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  box.addEventListener(
    'close',
    () => {
      active = undefined;
      releaseMarkdown(body);
      for (const editor of editors.values()) releaseMarkdown(editor.form);
      editors.clear();
      selection.clear();
      if (returnToInput) returnToInput();
      else if (trigger && !trigger.isConnected) {
        const oldPin = document.querySelector<HTMLElement>(
          '.post-card .card-pin[value="' + CSS.escape(returnCard ?? initial.id) + '"]',
        );
        oldPin
          ?.closest('.post-card')
          ?.querySelector<HTMLElement>('.card-detail-open')
          ?.focus({ preventScroll: true });
      }
    },
    { once: true },
  );
  active = { refresh, open: visit };
  show();
}
