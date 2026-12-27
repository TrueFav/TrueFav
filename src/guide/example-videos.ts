// 動画を選ぶまでは画像と通常のリンクだけ。スクリプト無効時も直接再生できる。
export function setupExampleVideos() {
  const gallery = document.getElementById('quick-videos');
  if (!gallery) return;
  let current: HTMLVideoElement | undefined;
  for (const link of gallery.querySelectorAll<HTMLAnchorElement>('a.example-play')) {
    link.onclick = (event) => {
      if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
      const player = document.createElement('video');
      if (!player.canPlayType('video/mp4')) return;
      event.preventDefault();
      player.controls = true;
      player.playsInline = true;
      player.preload = 'none';
      player.poster = link.querySelector('img')!.src;
      const title =
        link.closest('article')?.getAttribute('aria-labelledby') ??
        link.closest('figure')?.querySelector('h3')?.id;
      if (title) player.setAttribute('aria-labelledby', title);
      player.onplay = () => {
        if (current !== player) current?.pause();
        current = player;
      };
      player.onerror = () => {
        // 読み込めなければ、通常のリンクで開き直せるようにする。
        const focused = document.activeElement === player;
        link.onclick = null;
        player.replaceWith(link);
        if (focused) link.focus({ preventScroll: true });
      };
      link.replaceWith(player);
      player.focus({ preventScroll: true });
      player.src = link.href;
      // 自動再生制限などで開始できない場合も標準の操作欄を残す。
      void player.play().catch(() => {});
    };
  }
  window.addEventListener('hashchange', () => {
    if (!gallery.getClientRects().length) current?.pause();
  });
}
