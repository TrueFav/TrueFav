// 呼び出し側のChrome拡張にコピーして、サービスワーカーかポップアップから使う。
// 利用者の操作に応じて呼ぶ。宛先はストア版、開発版で試すときだけIDを指定する。
export async function openTrueFavSidebar(trueFavId = 'fccbmenenimjnpoimmbdpjmdbelmikeo') {
  try {
    return (await chrome.runtime.sendMessage(trueFavId, 'truefav.sidebar.open')) === true;
  } catch {
    // 未インストール・未対応・無応答の場合は自動で再試行しない。
    return false;
  }
}
