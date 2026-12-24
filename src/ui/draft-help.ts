import { uiText } from '../lib/i18n';
import { DraftFullError } from '../lib/memo-drafts';

export const draftHelp = () =>
  uiText(
    '本文と編集中の添付画像はこの端末の一覧ごとに、最終編集から30日間、最大20件まで下書きに残ります。同期やバックアップには含みません。',
    'Each library keeps up to 20 drafts, including attached images, on this device for 30 days after editing. Drafts are not synced or backed up.',
  );

export const draftFailure = (error: unknown) =>
  error instanceof DraftFullError
    ? uiText(
        '下書きが20件あります。閉じる前に保存するか、ほかの下書きを整理してください。',
        'All 20 draft slots are in use. Save before closing or clear another draft.',
      )
    : uiText(
        '下書きを退避できません。閉じる前にメモを保存してください。',
        'Draft unavailable. Save the note before closing.',
      );
