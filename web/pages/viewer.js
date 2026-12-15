// デモではブラウザで直接ファイルを開けるよう、接続用モジュールは必要なときだけ読み込む。
const element = (id) => document.getElementById(id);
const clientId = document.querySelector('meta[name="truefav-google-client"]').content;

function statusMessage(message, error = false) {
  element('status').textContent = message;
  element('status').toggleAttribute('data-error', error);
}

function display(card) {
  element('title').textContent = card?.title || '';
  element('memo').textContent = card?.memo || '';
  element('memo').hidden = !card?.memo;
  element('card').hidden = !card;
  const link = element('original');
  link.hidden = !card?.url;
  if (card?.url) link.href = card.url;
  else link.removeAttribute('href');
}

function preview() {
  element('guide').textContent = '架空のカードで、別の端末から届いたメモの見え方を試せます。';
  element('privacy').textContent =
    'このデモは Google に接続しません。カードの変更はページを閉じると消えます。';
  element('source').textContent = 'ファイルカードの見本';
  const button = element('simulate');
  button.hidden = false;

  function sample(updated) {
    display({
      title: '週末の散歩道.txt',
      memo: updated ? '午前 10 時に駅前で集合。帰りに港の喫茶店へ。' : '午前 10 時に駅前で集合。',
    });
    statusMessage(updated ? 'デモ · メモを更新しました' : 'デモ · Google Drive への接続なし');
    button.textContent = updated ? '最初のメモに戻す' : 'メモの更新を試す';
    button.onclick = () => sample(!updated);
  }
  sample(false);
}

if (!clientId) preview();
else if (!window.isSecureContext || location.protocol !== 'https:' || window.top !== window.self) {
  statusMessage('試験ページを HTTPS で直接開いてください。', true);
} else {
  import('./connect.js')
    .then(({ start }) => start({ clientId, element, display, statusMessage }))
    .catch(() => statusMessage('接続画面を読み込めませんでした。ページを再読み込みしてください。', true));
}
