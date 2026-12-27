import { profileSaved } from '../lib/profile-capture';
import { hasPostAuthor } from '../lib/social';
import { currentLanguage, uiText } from '../lib/i18n';
import { firstTagExamples } from '../lib/first-tags';
import { UserError, userErrorMessage } from '../lib/user-error';
import type { Annotations, Reviewable } from '../lib/types';
import { bodyLabel, postAuthor, postText } from '../lib/post-details';
import { xImageCount } from '../integrations/x/images';
import { thumbnailLabel, xImageLabel } from '../lib/attachment-labels';
import { savedSocialThumbnail } from '../lib/card-thumbnails';
import { isSocialThumbnailPage } from '../lib/page-image';
import { domainTag, isSiteTag } from '../lib/domain-tags';
import type { AuthorChoice } from '../lib/author-history';
import { authorEditor } from '../ui/author-editor';
import { attachmentEditor } from '../ui/attachments';
import { pageImageChoice } from '../ui/page-image-choice';
import { popoverStyle } from './popover-style';

// 重複なら通信失敗の案内や再試行は不要。保存済みカードの内容はサイト側へ渡さない。
export class SavedLinkNotice extends UserError {}

interface PopoverAPI {
  tags(): Promise<string[]>;
  authors?(query: string, excludeId: string, offset: number): Promise<AuthorChoice[]>;
  save(id: string, changes: Annotations): Promise<void>;
  confirm?(draft: Reviewable, changes: Annotations): Promise<void>;
  standalone?: boolean;
  profileName?: string;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function captureTitle(post: Reviewable): string {
  if (post.review) return uiText('TrueFavに保存しますか？', 'Save to TrueFav?');
  if (post.kind === 'post') return uiText('TrueFavのメインに保存しました', 'Saved to TrueFav’s main library');

  const source = post.social;
  if (source && hasPostAuthor(source.network)) {
    return source.author
      ? uiText('メインに投稿を保存しました', 'Post saved to Main')
      : uiText('メインに投稿のリンクのみ保存しました', 'Only the post link was saved to Main');
  }
  return uiText('メインに投稿のリンクを保存しました', 'Post link saved to Main');
}

// SNS上の表示は操作中のサイトの投稿に限定する。別プロファイルの受領通知には使わない。
function captureThumbnail(post: Reviewable, insideTrueFav: boolean) {
  if (!insideTrueFav && new URL(post.url).origin !== document.location.origin) return;
  return savedSocialThumbnail(post);
}

function appendThumbnail(panel: HTMLElement, url: string) {
  const frame = element('div', 'tf-social-thumb');
  const preview = element('img');
  preview.alt = '';
  preview.referrerPolicy = 'no-referrer';
  preview.decoding = 'async';
  preview.onerror = () => {
    preview.hidden = true;
  };
  preview.src = url;
  frame.append(preview, element('span', '', thumbnailLabel()));
  panel.append(frame);
  return frame;
}

function appendHeading(panel: HTMLElement, post: Reviewable | string, close: () => void, standalone = false) {
  const heading = element('div', 'heading');
  const heart = element('span', 'heart', '♥');
  heart.setAttribute('aria-hidden', 'true');

  const dismiss = element('button', 'close', '×');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', uiText('閉じる', 'Close'));
  dismiss.addEventListener('click', close);
  heading.append(heart, element('span', '', typeof post === 'string' ? post : captureTitle(post)), dismiss);
  panel.append(heading);

  if (typeof post === 'string') return;
  if (post.review) {
    panel.classList.add('review');
    const source = element('p', 'source', post.url);
    source.title = post.url;
    if (post.kind === 'bookmark' && post.title !== new URL(post.url).hostname) {
      panel.append(element('p', 'source', post.title));
    }
    panel.append(source);
    // 拡張機能の確認画面では、添付画像の欄にまとめて表示する。
    if (standalone) return;
  }

  // Xの投稿写真はサムネイルと分け、枚数だけを知らせる。
  const count = xImageCount(post);
  if (count) panel.append(element('p', 'linked-images', xImageLabel(count)));
}

function appendEditor(panel: HTMLElement, post: Reviewable, close: () => void, api: PopoverAPI) {
  const review = !!post.review;

  const authorLabel = element('label', '', uiText('投稿者名', 'Author'));
  const author = element('input');
  author.name = 'author';
  author.autocomplete = 'off';
  author.maxLength = 300;
  author.placeholder = uiText('表示名または @ユーザーネーム', 'Display name or @username');
  author.value = postAuthor(post);
  authorLabel.append(author);

  // 利用者が履歴を開いたときだけ候補を取得する。SNS 上では外部のアイコンを読み込まない。
  const { authors } = api;
  const history =
    authors &&
    (async (query: string, offset = 0) => (panel.isConnected ? authors(query, post.id, offset) : []));
  const profile = authorEditor(author, post, history, !api.standalone);

  const title = bodyLabel(post.url);
  const textLabel = element('label', '', title);
  const text = element('textarea');
  text.name = 'text';
  text.rows = 3;
  text.maxLength = 100000;
  text.placeholder = title + uiText('を入力（任意）', ' (optional)');
  text.value = postText(post);
  textLabel.append(text);

  const memoLabel = element('label', '', uiText('自分のメモ', 'My note'));
  const memo = element('textarea');
  memo.name = 'memo';
  memo.rows = post.review?.quote ? 5 : 2;
  memo.maxLength = 100000;
  memo.placeholder = uiText('覚えておきたいことをメモ（任意）', 'Add a note (optional)');
  memo.value = post.memo ?? '';
  memoLabel.append(memo);

  const selected = element('div', 'selected');
  selected.setAttribute('aria-label', uiText('付けたタグ', 'Added tags'));
  const input = element('input');
  input.type = 'text';
  input.name = 'tag';
  input.autocomplete = 'off';
  input.maxLength = 80;
  input.placeholder = uiText('タグを入力して Enter', 'Enter a tag and press Enter');
  input.setAttribute('aria-label', uiText('新しいタグ', 'New tag'));
  const suggestions = element('div', 'suggestions');
  suggestions.setAttribute('aria-label', uiText('タグの候補', 'Suggested tags'));

  const status = element(
    'p',
    'status',
    review && api.profileName
      ? uiText('保存先　{0}', 'Save to {0}', api.profileName)
      : review
        ? uiText(
            '保存先はメインです。保存するまで記録・同期されません。',
            'Destination: Main. Nothing is stored or synced until you save.',
          )
        : uiText('入力内容は自動保存されます', 'Changes save automatically'),
  );
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const footer = element('div', 'footer');
  const retry = element('button', 'retry', uiText('再試行', 'Retry'));
  retry.type = 'button';
  retry.hidden = true;
  const done = element('button', 'done', review ? uiText('保存する', 'Save') : uiText('完了', 'Done'));
  done.type = 'button';

  // 動画・静画は保存候補の時点で既にpageImageが付く。通常ページの未選択の候補とは区別する。
  const insideTrueFav = !!(api.standalone || api.profileName);
  const thumbnail = captureThumbnail(post, insideTrueFav);
  const candidate = insideTrueFav && post.kind === 'bookmark' && post.review?.pageImageCandidate;
  const image =
    review && thumbnail && post.kind === 'bookmark' && isSocialThumbnailPage(post.url)
      ? pageImageChoice(post.url, thumbnail, true)
      : candidate
        ? pageImageChoice(post.url, candidate)
        : undefined;
  const preview = image?.element ?? (thumbnail && appendThumbnail(panel, thumbnail));
  if (image) panel.append(image.element);
  panel.append(authorLabel, profile.element, textLabel, memoLabel, selected, input, suggestions);
  if (post.review?.quote && post.review.base) memo.scrollTop = memo.scrollHeight;

  // カードへの画像添付は拡張機能の確認画面だけで行う。
  const attachments =
    api.standalone && review
      ? attachmentEditor(panel, post.attachments, done, { linkedImages: xImageCount(post) })
      : undefined;
  if (attachments) panel.append(attachments.panel);
  if (preview && attachments) {
    const update = () => {
      preview.hidden = attachments.hasImages();
    };
    update();
    attachments.onImagesChange(update);
  }

  if (review) {
    const cancel = element('button', 'cancel', uiText('キャンセル', 'Cancel'));
    cancel.type = 'button';
    cancel.addEventListener('click', close);
    panel.append(status);
    footer.append(cancel, done);
  } else footer.append(status, retry, done);
  panel.append(footer);

  return {
    author,
    profile,
    text,
    memo,
    tagFields: { selected, input, suggestions, status },
    status,
    retry,
    done,
    attachments,
    image,
  };
}

// サイト名のタグも保存対象に含めるが、削除ボタンや入力候補には表示しない。
function bindTagEditor(
  { selected, input, suggestions, status }: ReturnType<typeof appendEditor>['tagFields'],
  post: Reviewable,
  onChange: (tags: string[]) => void,
) {
  const site = domainTag(post.url);
  const isSite = (tag: string) => isSiteTag(tag, site);
  let tags = [...post.tags];
  let candidates: string[] | undefined;

  const addTag = (tag: string) => {
    if (tags.length >= 32) {
      status.textContent = uiText('タグは32個まで付けられます', 'Up to 32 tags allowed');
      return;
    }

    tags.push(tag);
    input.value = '';
    render();
    onChange([...tags]);
  };

  const render = () => {
    selected.replaceChildren();
    for (const tag of tags) {
      if (isSite(tag)) continue;
      const chip = element('button', 'chip active', `${tag} ×`);
      chip.type = 'button';
      chip.setAttribute('aria-label', uiText('タグ「{0}」を外す', 'Remove tag “{0}”', tag));
      chip.addEventListener('click', () => {
        tags = tags.filter((t) => t !== tag);
        render();
        onChange([...tags]);
      });
      selected.append(chip);
    }

    suggestions.replaceChildren();
    const query = input.value.trim().toLocaleLowerCase();
    const example = firstTagExamples(candidates, tags, input.value, isSite);
    if (example) suggestions.append(element('span', 'example-hint', example.label));
    const matches = (example?.tags ?? candidates ?? []).filter(
      (tag) => !isSite(tag) && !tags.includes(tag) && tag.toLocaleLowerCase().includes(query),
    );
    for (const tag of matches.slice(0, 6)) {
      const chip = element('button', 'chip', `＋ ${tag}`);
      chip.type = 'button';
      chip.addEventListener('click', () => addTag(tag));
      suggestions.append(chip);
    }
  };

  const addInput = () => {
    const tag = input.value.trim().normalize('NFC');
    if (!tag || isSite(tag) || tags.includes(tag)) {
      input.value = '';
      return;
    }
    addTag(tag);
  };

  // 日本語の変換を確定する Enter では、まだタグを追加しない。
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addInput();
    }
  });
  input.addEventListener('input', render);
  render();

  return {
    addInput,
    setCandidates(values: string[]) {
      candidates = values;
      render();
    },
  };
}

export class CapturePopover {
  private closeCurrent?: () => void;

  constructor(private api: PopoverAPI) {}

  close() {
    this.closeCurrent?.();
    this.closeCurrent = undefined;
  }

  private frame(anchor?: Element, onClose?: () => void) {
    this.close();

    const host = element('div');
    host.id = 'truefav-capture-panel';
    Object.assign(host.style, {
      position: 'fixed',
      zIndex: '2147483647',
      display: 'block',
      width: '320px',
      maxWidth: 'calc(100vw - 24px)',
    });
    if (this.api.standalone) Object.assign(host.style, { inset: '0', width: '100%', maxWidth: 'none' });

    // サイト側のスタイルが入力欄やボタンに影響しないよう、パネルを Shadow DOM に配置する。
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = element('style');
    style.textContent = popoverStyle;
    const panel = element('div', 'panel');
    if (this.api.standalone) panel.classList.add('standalone');
    panel.setAttribute('role', 'dialog');
    panel.lang = currentLanguage();
    panel.setAttribute('aria-label', uiText('TrueFavに保存', 'Save to TrueFav'));
    shadow.append(style, panel);
    (this.api.profileName ? document.body : document.documentElement).append(host);

    let open = true;
    const place = () => {
      if (this.api.standalone) return;
      const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : undefined;
      const width = host.getBoundingClientRect().width || 320;
      const height = host.getBoundingClientRect().height || 250;
      const left = rect
        ? Math.max(12, Math.min(innerWidth - width - 12, rect.left - width / 2 + rect.width / 2))
        : Math.max(12, innerWidth - width - 20);
      const top = Math.max(12, Math.min(innerHeight - height - 12, rect ? rect.bottom + 10 : 24));
      host.style.left = `${left}px`;
      host.style.top = `${top}px`;
    };

    const onOutside = (event: Event) => {
      if (!event.composedPath().includes(host)) close();
    };
    const onEscape = (event: KeyboardEvent) => {
      // 履歴を検索中の Escape は、下書きを残して履歴だけを閉じる。
      if (shadow.activeElement?.closest('.tf-history')) return;
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) close();
    };

    const close = () => {
      if (!open) return;
      open = false;
      host.remove();
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onEscape, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      resizeObserver.disconnect();

      if (this.closeCurrent === close) this.closeCurrent = undefined;
      onClose?.();
      if (this.api.standalone) window.close();
    };

    const resizeObserver = new ResizeObserver(place);
    resizeObserver.observe(panel);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEscape, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);

    // 編集中にサイトのショートカットを発動させず、表示時のフォーカスは移動しない。
    panel.addEventListener('keydown', (event) => event.stopPropagation());
    panel.addEventListener('click', (event) => event.stopPropagation());

    this.closeCurrent = close;
    place();
    return { panel, close, isOpen: () => open };
  }

  showReceipt(receipt: import('../lib/profile-capture').CaptureReceipt, anchor?: Element) {
    this.notice(
      receipt.routed === 'review'
        ? uiText('TrueFavで保存先と内容を確認してください。', 'Review the destination and item in TrueFav.')
        : profileSaved(receipt.name),
      anchor,
    );
  }

  private notice(message: Reviewable | string, anchor?: Element) {
    let onClose: (() => void) | undefined;
    const { panel, close, isOpen } = this.frame(anchor, () => onClose?.());
    appendHeading(panel, message, close);
    if (typeof message !== 'string') {
      const thumbnail = captureThumbnail(message, false);
      if (thumbnail) appendThumbnail(panel, thumbnail);
    }

    // 通知にポインターやキーボードのフォーカスがある間だけ自動で閉じるのを止める。
    let hovered = false;
    let focused = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (isOpen() && !hovered && !focused) timer = setTimeout(close, 2400);
    };
    onClose = () => clearTimeout(timer);
    const pointer = (event: PointerEvent) => {
      hovered = event.type === 'pointerenter';
      schedule();
    };
    const focus = (event: FocusEvent) => {
      focused = event.type === 'focusin';
      schedule();
    };
    panel.addEventListener('pointerenter', pointer);
    panel.addEventListener('pointerleave', pointer);
    panel.addEventListener('pointercancel', pointer);
    panel.addEventListener('focusin', focus);
    panel.addEventListener('focusout', focus);
    schedule();
  }

  showCapture(post: Reviewable, anchor: Element | undefined, prompt: boolean) {
    const review = !!post.review;
    if (!review && !prompt) return this.notice(post, anchor);
    let onClose: (() => void) | undefined;
    const { panel, close, isOpen } = this.frame(anchor, () => onClose?.());
    appendHeading(panel, post, close, this.api.standalone);

    const { author, profile, text, memo, tagFields, status, retry, done, attachments, image } = appendEditor(
      panel,
      post,
      close,
      this.api,
    );

    let pending: Annotations = {};
    let saving = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hasChanges = () => Object.keys(pending).length > 0;

    // 保存済みの投稿では変更のある項目を順に送信する。確認中の下書きは送信しない。
    const flush = async () => {
      clearTimeout(timer);
      if (review || saving || !hasChanges()) return;

      // アイコンの変換中はタグや文章だけを先に確定しない。
      if (profile.busy() && isOpen()) {
        timer = setTimeout(flush, 500);
        return;
      }

      // 送信する分を切り離し、保存中に入力された内容は次の送信に残す。
      const changes = pending;
      pending = {};
      saving = true;
      status.classList.remove('error');
      status.textContent = uiText('保存中…', 'Saving…');
      retry.hidden = true;

      try {
        await this.api.save(post.id, changes);
        status.textContent = uiText('メインに保存しました', 'Saved to Main');
      } catch (error) {
        // 失敗した項目を戻す。同じ欄を再編集していたら、新しい入力を優先する。
        const newer = hasChanges();
        pending = { ...changes, ...pending };
        if (!newer) {
          status.classList.add('error');
          status.textContent = uiText('保存できませんでした', 'Couldn’t save');
          retry.hidden = false;

          if (!isOpen() && !document.getElementById('truefav-capture-panel')) {
            this.showError(
              error,
              () => this.api.save(post.id, pending),
              anchor,
              uiText('入力内容を保存できませんでした', 'Couldn’t save changes'),
            );
          }
          return;
        }
      } finally {
        saving = false;
      }

      if (hasChanges()) void flush();
    };
    if (!review) onClose = flush;

    const tagEditor = bindTagEditor(tagFields, post, (tags) => {
      pending.tags = tags;
      if (!review) void flush();
    });

    // 履歴の選択で投稿者名とアイコンが同時に変わったら、文章の編集と同様にまとめて送る。
    const scheduleSave = () => {
      if (review) return;
      status.textContent = uiText('保存中…', 'Saving…');
      clearTimeout(timer);
      timer = setTimeout(flush, 500);
    };

    profile.element.addEventListener('avatar-change', () => {
      if (review) return;
      const avatar = profile.change();
      if (avatar === undefined) return;
      pending.avatarOverride = avatar;
      scheduleSave();
    });

    for (const [key, field] of [
      ['authorOverride', author],
      ['text', text],
      ['memo', memo],
    ] as const) {
      const queue = () => {
        pending[key] = field.value;
        scheduleSave();
      };

      field.addEventListener('input', (event) => {
        if (!(event as InputEvent).isComposing) queue();
      });
      field.addEventListener('compositionend', queue);

      field.addEventListener('keydown', (event) => {
        const keypress = event as KeyboardEvent;
        if (
          !review &&
          !keypress.isComposing &&
          keypress.keyCode !== 229 &&
          keypress.key === 'Enter' &&
          (keypress.ctrlKey || keypress.metaKey)
        ) {
          event.preventDefault();
          done.click();
        }
      });
    }

    done.addEventListener('click', async () => {
      if (saving || done.disabled || profile.busy() || !isOpen()) return;
      tagEditor.addInput();
      if (!review) {
        close();
        return;
      }

      // 上限に達して追加できないタグが残った場合は、確認画面を閉じずに修正を待つ。
      if (tagFields.input.value.trim()) return;
      if (profile.channel?.valid() === false) return;
      const channel = profile.channel?.change();
      if (channel !== undefined) pending.youtubeChannel = channel;
      else delete pending.youtubeChannel;

      // 未確定の日本語入力も含めて、確定ボタンを押した時点の内容を読み直す。
      for (const [key, field, original] of [
        ['authorOverride', author, postAuthor(post)],
        ['text', text, postText(post)],
        ['memo', memo, post.memo ?? ''],
      ] as const) {
        // 引用の追記時、textareaの改行変換だけで既存のメモや説明を書き換えない。
        if (field.value !== (post.review?.quote ? original.replace(/\r\n?/g, '\n') : original))
          pending[key] = field.value;
        else delete pending[key];
      }

      const avatar = profile.change();
      if (avatar !== undefined) pending.avatarOverride = avatar;
      else delete pending.avatarOverride;

      saving = true;
      panel.inert = true;
      done.disabled = true;
      status.classList.remove('error');
      status.textContent = uiText('保存中…', 'Saving…');

      try {
        if (!this.api.confirm)
          throw new UserError(
            uiText(
              '保存できません。入力内容を控えてからページを開き直してください。',
              'Couldn’t save. Copy your edits before reopening the page.',
            ),
          );
        const draft =
          image && post.kind === 'bookmark'
            ? { ...post, pageImage: image.element.hidden ? '' : (image.value() ?? post.pageImage) }
            : post;
        await this.api.confirm(draft, { ...pending, ...attachments?.changes() });
        close();
      } catch (error) {
        saving = false;
        panel.inert = false;
        done.disabled = false;
        status.classList.add('error');
        status.textContent = userErrorMessage(
          error,
          uiText('保存できませんでした。もう一度お試しください。', 'Couldn’t save. Try again.'),
        );
      }
    });
    retry.addEventListener('click', flush);

    void this.api
      .tags()
      .then((result) => {
        if (isOpen()) tagEditor.setCandidates(result);
      })
      .catch(() => {});
  }

  showError(
    error: unknown,
    retrySave: () => Promise<void>,
    anchor?: Element,
    message = uiText('投稿を保存できませんでした', 'Couldn’t save the post'),
  ) {
    if (error instanceof SavedLinkNotice) return this.notice(error.message, anchor);
    const { panel, close } = this.frame(anchor);
    panel.append(element('div', 'heading', 'TrueFav'), element('p', 'status error', message));
    panel.append(
      element(
        'p',
        'muted',
        uiText(
          '拡張機能を更新した後は、開いているページも再読み込みしてください。',
          'Reload your open pages after updating the extension.',
        ),
      ),
    );

    const footer = element('div', 'footer');
    const dismiss = element('button', '', uiText('閉じる', 'Close'));
    dismiss.type = 'button';
    dismiss.addEventListener('click', close);

    const retry = element('button', 'done', uiText('再試行', 'Retry'));
    retry.type = 'button';
    retry.addEventListener('click', async () => {
      retry.disabled = true;
      retry.textContent = uiText('保存中…', 'Saving…');
      try {
        await retrySave();
        close();
      } catch {
        retry.disabled = false;
        retry.textContent = uiText('もう一度試す', 'Try again');
      }
    });

    footer.append(dismiss, retry);
    panel.append(footer);
  }
}
