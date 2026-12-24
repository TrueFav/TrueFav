import { UserError } from '../../lib/user-error';
import Papa from 'papaparse';
import { uiText } from '../../lib/i18n';
import { noteKey, noteUrl } from '../../lib/note-url';
import type { TransferFormat } from './format';

export const csvFormat: TransferFormat = {
  label: 'CSV',
  extension: 'csv',
  mimeType: 'text/csv;charset=utf-8',

  encode(posts) {
    const rows = posts.map((p) => {
      const page = p.kind === 'bookmark';
      const key = noteKey(p.url);
      return {
        tweet_id: page ? '' : p.id,
        user_screen_name: page ? '' : p.author.handle,
        user_name: page ? '' : p.author.name,
        user_profile_image_url: page ? '' : (p.author.avatarUrl ?? ''),

        text: p.text,
        created_at: p.postedAt ?? '',
        saved_at: p.savedAt,
        updated_at: p.updatedAt,
        publication_cleared: page && p.postedAtCleared ? '1' : '',

        expanded_urls_str: page ? '' : p.links.join(' '),
        media_str: page ? '' : p.media.map((m) => m.url).join(' '),
        tags: p.tags.join(' '),

        // 空白を含むタグや画像の詳細まで復元できるよう、元の配列も残す。
        tags_json: JSON.stringify(p.tags),
        media_json: JSON.stringify(page ? [] : p.media),

        kind: p.kind,
        bookmark_id: page ? p.id : '',
        page_url: page && !key ? p.url : '',
        note_key: key ?? '',
        page_title: page ? p.title : '',
        page_image_json: page && p.pageImage !== undefined ? JSON.stringify(p.pageImage) : '',

        memo_json: p.memo ? JSON.stringify(p.memo) : '',
        attachments_json: p.attachments ? JSON.stringify(p.attachments) : '',
        daily_json: p.daily ? JSON.stringify(p.daily) : '',
        author_override_json: p.authorOverride === undefined ? '' : JSON.stringify(p.authorOverride),
        avatar_override_json: p.avatarOverride ? JSON.stringify(p.avatarOverride) : '',
        text_edited: p.textEdited ? '1' : '',

        post_source: page ? '' : p.source,
        social_actions: page ? (p.social?.actions.join(' ') ?? '') : '',
        social_network: page ? (p.social?.network ?? '') : '',
        social_author_json: page && p.social?.author ? JSON.stringify(p.social.author) : '',
        text_links_json: page || !p.textLinks ? '' : JSON.stringify(p.textLinks),
        pixiv_json: page && p.pixiv ? JSON.stringify(p.pixiv) : '',
        nico_author_json: page && p.nicoAuthor ? JSON.stringify(p.nicoAuthor) : '',
        nico_tags_json: page && p.nicoTags ? JSON.stringify(p.nicoTags) : '',
        instagram_json: page && p.instagram ? JSON.stringify(p.instagram) : '',
        youtube_channel_json: page && p.youtubeChannel !== undefined ? JSON.stringify(p.youtubeChannel) : '',
        // 本体や読み取り権限は端末内に残し、再登録に必要な情報だけを書き出す。
        file_json: page && p.file ? JSON.stringify(p.file) : '',
        file_cloud_url: page ? (p.fileCloudUrl ?? '') : '',
      };
    });

    // 表計算ソフトで日本語が文字化けしたり、本文が数式として実行されたりするのを防ぐ。
    return '\uFEFF' + Papa.unparse(rows, { escapeFormulae: true, newline: '\r\n' });
  },

  decode(text) {
    // 桁数の多い投稿 ID を丸めないよう、すべての列を文字列で読み取る。
    const result = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: false,
    });

    if (!result.meta.fields?.includes('tweet_id'))
      throw new UserError(
        uiText(
          'このCSVの列を認識できません。TrueFav、Raindrop.io、PocketのCSVを選んでください。Notionは「NotionのCSVを取り込む」から列を選べます。',
          'Unrecognized CSV columns. Choose a CSV from TrueFav, Raindrop.io or Pocket. For Notion, use “Import Notion CSV” to choose columns.',
        ),
      );
    if (result.errors.length)
      throw new UserError(
        uiText('CSVの列数または引用符が正しくありません。', 'Invalid CSV fields or quotes.'),
      );

    // 列の崩れはファイル全体のエラー。個別の値が壊れている場合はその行だけ飛ばす。
    return result.data.map((row) => {
      try {
        const now = new Date().toISOString(),
          urls = (s: string | undefined) => (s ?? '').split(/\s+/).filter(Boolean);
        const memo = row.memo_json ? JSON.parse(row.memo_json) : undefined;
        const edits = {
          authorOverride: row.author_override_json ? JSON.parse(row.author_override_json) : undefined,
          avatarOverride: row.avatar_override_json ? JSON.parse(row.avatar_override_json) : undefined,
          textEdited: row.text_edited === '1',
          attachments: row.attachments_json ? JSON.parse(row.attachments_json) : undefined,
          daily: row.daily_json ? JSON.parse(row.daily_json) : undefined,
        };

        if (row.note_key && row.page_url) return;
        if (row.kind === 'bookmark')
          return {
            kind: 'bookmark',
            id: row.bookmark_id,
            url: row.note_key ? noteUrl(row.note_key) : row.page_url,
            pageImage: row.page_image_json ? JSON.parse(row.page_image_json) : undefined,
            title: row.page_title.replace(/^'(?=[=+@\-\t\r])/, ''),
            memo,
            ...edits,
            postedAtCleared: row.publication_cleared === '1',

            pixiv: row.pixiv_json ? JSON.parse(row.pixiv_json) : undefined,
            nicoAuthor: row.nico_author_json ? JSON.parse(row.nico_author_json) : undefined,
            nicoTags: row.nico_tags_json ? JSON.parse(row.nico_tags_json) : undefined,
            instagram: row.instagram_json ? JSON.parse(row.instagram_json) : undefined,
            youtubeChannel: row.youtube_channel_json ? JSON.parse(row.youtube_channel_json) : undefined,
            file: row.file_json ? JSON.parse(row.file_json) : undefined,
            fileCloudUrl: row.file_cloud_url || undefined,
            social: {
              network: row.social_network,
              actions: urls(row.social_actions),
              author: row.social_author_json ? JSON.parse(row.social_author_json) : undefined,
            },

            text: row.text.replace(/^'(?=[=+@\-\t\r])/, ''),
            postedAt: row.created_at,
            tags: JSON.parse(row.tags_json),
            savedAt: row.saved_at || now,
            updatedAt: row.updated_at || now,
          };

        // 書き出し時に @ や数式の先頭へ足した引用符は、本文を編集した行や
        // リンク位置を記録した行で取り除き、文字の位置がずれないようにする。
        const text =
          row.text_links_json || edits.textEdited
            ? row.text.replace(/^'(?=[=+@\-\t\r])/, '')
            : (row.text ?? '');

        return {
          kind: 'post',
          id: row.tweet_id,
          text,
          memo,
          ...edits,
          textLinks: row.text_links_json ? JSON.parse(row.text_links_json) : undefined,

          author: {
            handle: row.user_screen_name,
            name: row.user_name,
            avatarUrl: row.user_profile_image_url,
          },

          postedAt: row.created_at || null,
          savedAt: row.saved_at || now,
          updatedAt: row.updated_at || now,
          source: row.post_source || 'import',

          // 古い CSV に JSON 列がなければ、空白区切りの列を使う。
          links: urls(row.expanded_urls_str || row.urls_str),
          tags: row.tags_json ? JSON.parse(row.tags_json) : urls(row.tags),
          media: row.media_json
            ? JSON.parse(row.media_json)
            : urls(row.media_str).map((url) => ({
                type: /\.mp4(?:\?|$)/i.test(url) ? 'video' : 'image',
                url,
              })),
        };
      } catch {
        return null;
      }
    });
  },
};
