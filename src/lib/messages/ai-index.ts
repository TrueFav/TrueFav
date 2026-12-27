import type { TranslationTable } from './table';

export const aiIndexMessages: TranslationTable = {
  'Search index': ['검색 색인', '搜索索引', '搜尋索引'],
  'Start with a few cards selected by tag. Supported servers split a large index into up to 8 files and use a catalog to load only the files needed. The selection of shared cards stays the same.':
    [
      '먼저 태그로 카드 몇 개를 선택해 보세요. 지원하는 서버에서는 큰 색인을 최대 8개 파일로 나눕니다. 목차를 이용해 필요한 파일만 불러옵니다. 공유하는 카드 범위는 바뀌지 않습니다.',
      '请先用标签选少量卡片试用。在支持此功能的服务器上，大型索引会拆分为最多 8 个文件。系统通过目录仅加载所需的文件。共享卡片的范围不变。',
      '請先用標籤選取少量卡片試用。在支援此功能的伺服器上，大型索引會分割成最多 8 個檔案。系統透過目錄只載入所需的檔案。分享卡片的範圍不變。',
    ],
  'Search catalog': ['색인 목차', '索引目录', '索引目錄'],
  '{0} ({1} files)': ['{0} (파일 {1}개)', '{0}（{1} 个文件）', '{0}（{1} 個檔案）'],
  'Card details': ['카드 상세 정보', '卡片详情', '卡片詳細資料'],
  'Split search data into files': [
    '검색 데이터를 여러 파일에 나눠 저장',
    '分文件存储搜索数据',
    '分檔儲存搜尋資料',
  ],
  'Include full notes in details': [
    '상세 정보에 메모 전문 포함',
    '详情中包含完整笔记',
    '詳細資料包含完整筆記',
  ],
  'Include captured article text in details': [
    '상세 정보에 저장된 기사 본문 포함',
    '详情中包含已获取的文章正文',
    '詳細資料包含已擷取的文章內文',
  ],
  'The index or details exceed the limit. Narrow the tag or share less content.': [
    '색인 또는 상세 정보가 한도를 초과했습니다. 태그나 공유 내용을 줄이세요.',
    '索引或详情超过限制。请缩小标签范围或减少共享内容。',
    '索引或詳細資料超過限制。請縮小標籤範圍或減少分享內容。',
  ],
  '{0} ({1} of 8 files)': ['{0} (파일 8개 중 {1}개)', '{0}（{1} / 8 个文件）', '{0}（{1} / 8 個檔案）'],
  'Could not verify split storage support. Turn off split storage or check the server.': [
    '분할 저장 지원 여부를 확인할 수 없습니다. 분할 저장을 끄거나 서버를 확인하세요.',
    '无法确认分文件存储支持情况。请关闭该选项或检查服务器。',
    '無法確認分檔儲存支援狀態。請關閉該選項或檢查伺服器。',
  ],
  'Regular search covers the first 240 characters of each post, summary and permitted note. On supported servers, ask AI to search one field at a time (post or summary, note, or article text). It can search the entire shared portion of that field.':
    [
      '기본 검색은 게시물·요약과 공유를 허용한 메모의 처음 240자까지 검색합니다. 지원하는 서버에서는 게시물·요약, 메모, 글 본문 중 하나를 지정해 AI에 검색을 요청하면 그 항목의 공유된 부분 전체를 검색합니다.',
      '普通搜索仅检索帖子、摘要和已获准共享的笔记各自的前 240 个字符。在支持此功能的服务器上，您可以让 AI 指定搜索帖子或摘要、笔记、文章正文中的一项，检索该项已共享的全部内容。',
      '一般搜尋只會搜尋貼文、摘要和允許分享的筆記各自的前 240 個字元。在支援此功能的伺服器上，您可以請 AI 搜尋貼文或摘要、筆記、文章正文其中一項，搜尋該欄位已分享的全部內容。',
    ],
  'Search covers the first 2,000 characters of each post, summary and permitted note. Article text is excluded.':
    [
      '게시물·요약과 공유를 허용한 메모의 처음 2,000자까지 검색합니다. 글 본문은 검색에서 제외됩니다.',
      '可搜索帖子、摘要和已获准共享的笔记各自的前 2,000 个字符。文章正文不在搜索范围内。',
      '可搜尋貼文、摘要和允許分享的筆記各自的前 2,000 個字元。搜尋範圍不包括文章正文。',
    ],
  'By default, up to 2,000 characters of each post, summary and permitted note are shared. The index is limited to 4 MiB in total, plus up to 8 detail files of 4 MiB each.':
    [
      '기본적으로 게시물·요약과 허용한 메모는 처음 2,000자까지 공유합니다. 색인은 총 4 MiB, 상세 파일은 파일당 4 MiB로 최대 8개까지 가능합니다.',
      '默认共享帖子、摘要和获准共享的笔记各自的前 2,000 个字符。索引总大小上限为 4 MiB，另有最多 8 个详情文件，每个上限为 4 MiB。',
      '預設分享貼文、摘要和允許分享的筆記各自的前 2,000 個字元。索引總大小上限為 4 MiB，另有最多 8 個詳細資料檔，每個上限為 4 MiB。',
    ],
  'Over 4 MiB. Choose a narrower tag or exclude notes or files.': [
    '4 MiB를 초과했습니다. 태그 범위를 좁히거나 메모 또는 파일을 제외하세요.',
    '超过 4 MiB。请选择范围更小的标签，或排除笔记或文件。',
    '超過 4 MiB。請選擇範圍更小的標籤，或排除筆記或檔案。',
  ],
  'Cloud search data': ['클라우드 검색 데이터', '云端搜索数据', '雲端搜尋資料'],
  'Last shared / total': ['최근 공유 / 전체', '上次共享 / 总计', '上次分享 / 總計'],
  'Storage used': ['사용한 용량', '已用容量', '已用容量'],
  'Last shared': ['마지막 업데이트', '上次更新', '上次更新'],
  'Search until': ['검색 만료일', '搜索截止时间', '搜尋截止時間'],
  'Nothing was uploaded. The search index exceeds 4 MiB. Narrow the selection using a personal tag.': [
    '검색 데이터가 4 MiB를 초과해 전송하지 않았습니다. 내 태그로 범위를 좁히세요.',
    '搜索数据超过 4 MiB，未上传。请使用个人标签缩小范围。',
    '搜尋資料超過 4 MiB，未上傳。請使用個人標籤縮小範圍。',
  ],
  'Estimated index size': ['예상 색인 크기', '索引大小（估算）', '索引大小（估算）'],
  'Large shares may time out even within the storage limits. If updates or searches fail, narrow the tag selection or exclude full notes or articles.':
    [
      '용량 제한 이내라도 서버 처리 시간이 초과될 수 있습니다. 업데이트나 검색에 실패하면 태그로 범위를 좁히거나 메모 전문과 기사 본문을 제외하세요.',
      '即使在容量限制内，服务器处理也可能超时。若更新或搜索失败，请用标签缩小范围，或排除完整笔记或文章正文。',
      '即使在容量限制內，伺服器處理也可能逾時。若更新或搜尋失敗，請用標籤縮小範圍，或排除完整筆記或文章內文。',
    ],
};
