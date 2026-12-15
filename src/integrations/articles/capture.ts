import { ARTICLE_LIMIT, extractArticle } from '../../lib/article';
import { articleDigest, prepareArticle } from '../../lib/article-search';
import { sitePermission } from '../../lib/bookmark';
import { webext } from '../../lib/extension';
import { replaceOnRevisit, revisitTarget } from '../../lib/repository';
import type { ArticleCapture, ArticleFrame } from './contract';

// 再訪時は対象URLも渡し、ページ内で読み込み完了とURLの一致を確かめてから本文を読む。
async function read(tabId: number, expectedUrl?: string): Promise<ArticleFrame | undefined> {
  const [frame] = await webext().scripting.executeScript({
    target: { tabId },
    func: extractArticle,
    args: expectedUrl ? [ARTICLE_LIMIT, expectedUrl] : [ARTICLE_LIMIT],
  });
  if (frame?.result) return { documentId: frame.documentId, result: frame.result };
}

async function revisit(tabId: number, url: string, signal: AbortSignal) {
  const target = await revisitTarget(url);
  if (!target || signal.aborted || !(await webext().permissions.contains(sitePermission(url)))) return;

  async function sample() {
    if (signal.aborted) return;
    const frame = await read(tabId, url);
    if (!signal.aborted && frame?.result.url === url) return frame;
  }

  // 本文が前回の6割に満たない場合は、読み込みの途中かもしれないので更新を見送る。
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const first = await sample();
  if (!first || first.result.text.length < target.length * 0.6) return;
  if (target.previous?.digest === (await articleDigest(first.result.text, first.result.truncated))) return;

  // 変化があれば時間を置き、同じ文書で本文と切り詰めの有無が安定したか確認する。
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const second = await sample();
  if (
    !second ||
    first.documentId !== second.documentId ||
    first.result.text !== second.result.text ||
    first.result.truncated !== second.result.truncated
  )
    return;

  // 保存直前に本体が設定と版を再確認し、途中で行われた編集や削除を優先する。
  const item = await prepareArticle(target.id, second.result);
  if (!signal.aborted) await replaceOnRevisit(target, item);
}

export const articleCapture: ArticleCapture = { read, revisit };
