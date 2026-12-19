export const storageSizeTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Storage breakdown': ['저장 공간 사용 내역', '存储空间使用明细', '儲存空間使用明細'],
  'Check storage': ['사용량 확인', '查看用量', '查看用量'],
  'Checking data on this device…': [
    '이 기기의 데이터 용량을 확인하는 중…',
    '正在统计此设备上的数据量…',
    '正在統計這台裝置上的資料量…',
  ],
  'Browser usage and quota are unavailable.': [
    '브라우저 사용량과 한도를 확인할 수 없습니다.',
    '无法获取浏览器的存储用量和上限。',
    '無法取得瀏覽器的儲存用量和上限。',
  ],
  'Browser estimate · {0} of {1} used ({2}%)': [
    '브라우저 추정치 · {1} 중 {0} 사용 중({2}%)',
    '浏览器估算用量 · {0} / {1}（{2}%）',
    '瀏覽器估計用量 · {0} / {1}（{2}%）',
  ],
  'Cards and notes (estimate)': ['카드 및 메모(추정치)', '卡片和笔记（估算）', '卡片和筆記（估計）'],
  'Attached images': ['첨부 이미지', '附图', '附圖'],
  'Article text and indexes': ['글 본문 및 색인', '文章正文和索引', '文章正文和索引'],
  'File covers and search data': ['파일 표지 및 검색 정보', '文件封面和搜索信息', '檔案封面和搜尋資訊'],
  'Includes Trash. Cards are estimated as JSON without attachments. Other sizes use recorded bytes. Bars show shares of the items measured. Browser usage also includes caches and other data.':
    [
      '휴지통도 포함합니다. 카드는 첨부 이미지를 제외한 JSON 크기로 추정하며 나머지는 저장 시 기록한 용량입니다. 막대는 집계된 항목 중 각 항목의 비율입니다. 브라우저 사용량에는 캐시 등도 포함됩니다.',
      '包含回收站。卡片按不含附图的 JSON 大小估算，其他项目按保存时记录的字节数统计。条形图显示各项在已统计数据中的占比。浏览器用量还包括缓存等数据。',
      '包含資源回收筒。卡片依不含附圖的 JSON 大小估算，其他項目採用儲存時記錄的位元組數。長條圖顯示各項在已統計資料中的占比。瀏覽器用量還包含快取等資料。',
    ],
};
