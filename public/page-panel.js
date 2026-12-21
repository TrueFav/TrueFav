// サイトから直接開けるのは空の枠だけ。拡張の分離環境から届いた一度限りの
// 合図を拡張側で確認するまで、一覧や検索、個人の設定を読み込まない。
if (window !== top && parent === top && !location.search && !location.hash) {
  window.addEventListener('message', async function connect(event) {
    if (event.source !== parent || event.ports.length !== 1) return;
    const quick = typeof event.data?.quickSearch === 'string';
    if (!quick && typeof event.data !== 'string') return;
    const [port] = event.ports;
    const accepted = await chrome.runtime
      .sendMessage(
        quick
          ? { type: 'truefav:quick-search:claim', ticket: event.data.quickSearch }
          : { type: 'truefav:page-panel:claim', ticket: event.data },
      )
      .catch(() => false);
    if (!accepted) return port.close();
    window.removeEventListener('message', connect);
    window.truefavSidebarPort = port;
    const script = document.createElement('script');
    if (quick) document.querySelector('link[rel=stylesheet]').href = 'quick-search.css';
    script.src = quick ? 'quick-search.js' : 'side-panel.js';
    document.head.append(script);
  });
}
