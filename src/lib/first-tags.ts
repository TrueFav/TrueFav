import { uiText } from './i18n';

// 候補がまだ届かない場合や読み取りに失敗した場合は「未使用」と判断しない。
// 実際に選ぶまで、例は検索用の候補にも保存するタグにも加えない。
export function firstTagExamples(
  candidates: readonly string[] | undefined,
  selected: readonly string[],
  input: string,
  siteTag: (tag: string) => boolean,
) {
  if (candidates?.length !== 0 || input || selected.some((tag) => !siteTag(tag))) return;
  return {
    label: uiText('保存した理由をタグにしてみましょう', 'Try a tag for why you saved this'),
    tags: [
      uiText('行きたい', 'Places to go'),
      uiText('買いたい', 'Wish list'),
      uiText('参考資料', 'Reference'),
      uiText('試したい', 'Things to try'),
    ].filter((tag) => !siteTag(tag)),
  };
}
