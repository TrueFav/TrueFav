import { selectionLinkText as t } from '../lib/selection-link-labels';
import {
  androidShareLimit,
  formatSelectionLinks,
  selectionLinks,
  type LinkFormat,
} from '../lib/selection-links';
import { dialog, toast } from './dialogs';
import { button, el } from './elements';
import { library, selected } from './library-state';

type LinkPresentation = {
  dialog?: (title: string) => ReturnType<typeof dialog>;
  chooseApp?: (text: string) => Promise<boolean>;
};

export function selectionLinksButton({ dialog: open = dialog, chooseApp }: LinkPresentation = {}) {
  const label = chooseApp
    ? t('リンクのコピー・共有', 'Copy or share links')
    : t('リンクをコピー', 'Copy links');
  const control = button(
    label,
    'button secondary small selection-links',
    () => {
      if (!control.isConnected || !selected.size) return;
      const links = selectionLinks(library.posts, selected);
      const modal = open(label);
      modal.box.classList.add('link-export');
      const count = t(
        '選択した{1}件のうちリンク{0}件',
        '{0} links from {1} selected cards',
        links.length,
        selected.size,
      );
      modal.body.append(el('strong', '', count));
      if (links.length < selected.size) {
        modal.body.append(
          el(
            'p',
            '',
            t(
              'ファイルへのリンクと、本文がURLだけのものを除くメモは対象外です。',
              'File links and notes other than single URLs are excluded.',
            ),
          ),
        );
      }
      if (!links.length) {
        modal.footer.remove();
        return;
      }

      const format = el('select', 'text-input');
      const options: Record<LinkFormat, string> = {
        url: t('URLのみ', 'URLs only'),
        title: t('タイトルとURL', 'Titles and URLs'),
        markdown: t('Markdownリンク', 'Markdown links'),
      };
      for (const [key, name] of Object.entries(options)) {
        const option = el('option', '', name);
        option.value = key;
        format.append(option);
      }
      const field = el('label', '', t('リンクの形式', 'Link format'));
      field.append(format);
      const preview = el('textarea', 'text-input');
      preview.readOnly = true;
      preview.rows = Math.min(10, Math.max(4, links.length));
      preview.ariaLabel = t('リンクのプレビュー', 'Preview links');
      const status = el('p');
      status.setAttribute('role', 'status');
      modal.body.append(field, preview, status);

      // 画面に出した内容だけを、押された操作に渡す。同期中でも新しいカードを混ぜない。
      const copy = button(t('コピー', 'Copy'), 'button primary', () => void send());
      const share =
        chooseApp && button(t('共有先を選ぶ', 'Choose app'), 'button secondary', () => void send(chooseApp));
      modal.footer.append(copy);
      if (share) modal.footer.append(share);

      let text = '';
      function update() {
        text = formatSelectionLinks(links, format.value as LinkFormat);
        preview.value = text;
        preview.scrollTop = 0;
        const tooLong = !!share && text.length > androidShareLimit;
        if (share) share.disabled = tooLong;
        status.textContent = tooLong
          ? t(
              '長すぎて共有できません。コピーするか、選ぶ件数を減らしてください。',
              'Too much text to share. Copy the links or select fewer cards.',
            )
          : '';
      }
      format.value = 'url';
      format.onchange = update;
      update();

      async function send(handoff?: LinkPresentation['chooseApp']) {
        if (copy.disabled || !modal.box.open || !text || (handoff && share?.disabled)) return;
        copy.disabled = format.disabled = true;
        if (share) share.disabled = true;
        try {
          if (handoff) {
            if (!(await handoff(text))) throw new Error('Share menu unavailable');
            return;
          }
          await navigator.clipboard.writeText(text);
          if (modal.box.open) {
            modal.close();
            toast(t('リンクを{0}件コピーしました', 'Copied {0} links', links.length));
          }
        } catch {
          if (!modal.box.open) return;
          status.textContent = handoff
            ? t(
                '共有画面を開けませんでした。リンクのコピーはできます。',
                'Could not open the share menu. You can still copy the links.',
              )
            : t('選択されたテキストを手動でコピーしてください。', 'Copy the selected text manually.');
          if (!handoff) {
            preview.focus();
            preview.select();
          }
        } finally {
          copy.disabled = format.disabled = false;
          if (share) share.disabled = text.length > androidShareLimit;
        }
      }
    },
    'copy',
  );
  return control;
}
