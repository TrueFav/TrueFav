import type { TranslationTable } from './table';

export const libraryReviewMessages = {
  'Reported gone': ['삭제되었다는 응답', '服务器报告资源已移除', '伺服器回報資源已移除'],
  'Not found. The address or visibility may have changed.': [
    '찾을 수 없습니다. 주소나 공개 범위가 변경되었을 수 있습니다.',
    '未找到。地址或可见范围可能已改变。',
    '找不到。網址或公開範圍可能已變更。',
  ],
  'Sign-in or access approval may be required.': [
    '로그인 또는 접근 권한이 필요할 수 있습니다.',
    '可能需要登录或获取访问权限。',
    '可能需要登入或取得存取權限。',
  ],
  'Too many requests. Try again later.': [
    '요청이 너무 많습니다. 잠시 후 다시 시도하세요.',
    '请求过多，请稍后重试。',
    '要求過多，請稍後再試。',
  ],
  'The service may be temporarily unavailable.': [
    '서비스를 일시적으로 이용할 수 없을 수 있습니다.',
    '服务可能暂时不可用。',
    '服務可能暫時無法使用。',
  ],
  'This site does not support this check.': [
    '이 사이트는 이 확인 방식을 지원하지 않습니다.',
    '此网站不支持此检查方式。',
    '此網站不支援這種檢查方式。',
  ],
  'No readable response. Check the connection, redirects or browser restrictions.': [
    '응답을 읽을 수 없습니다. 연결, 리디렉션 또는 브라우저 제한을 확인하세요.',
    '无法读取响应。请检查连接、重定向或浏览器限制。',
    '無法讀取回應。請檢查連線、重新導向或瀏覽器限制。',
  ],
  'Title match': ['제목 일치', '标题匹配', '標題符合'],
  'Text match': ['본문 일치', '正文匹配', '內文符合'],
  'Note match': ['메모 일치', '笔记匹配', '筆記符合'],
  'Article match': ['기사 본문 일치', '文章正文匹配', '文章內文符合'],
  'Tag match': ['태그 일치', '标签匹配', '標籤符合'],
  'Author match': ['작성자 일치', '作者匹配', '作者符合'],
  'URL match': ['URL 일치', '网址匹配', '網址符合'],
  'Manage drafts and offline copies on this device. Browse matching cards in order and see where your search terms matched.':
    [
      '기기의 초안과 오프라인 사본을 관리하세요. 검색 결과를 순서대로 읽고 검색어와 일치하는 위치를 확인할 수 있습니다.',
      '管理此设备上的草稿和离线副本。按顺序浏览搜索结果，查看匹配的位置。',
      '管理此裝置上的草稿和離線副本。依序瀏覽搜尋結果，查看符合的位置。',
    ],
} as const satisfies TranslationTable;
