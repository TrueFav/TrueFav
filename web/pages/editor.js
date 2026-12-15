import { matchesUpload, readEditableCard, sameFile, saveMemo, validMemo } from './memo.js';

function sameVersion(a, b) {
  return sameFile(a, b) && a.version === b.version && a.checksum === b.checksum;
}

export function createEditor({ element, display, statusMessage, run }) {
  const heading = 'メモの同期テスト';
  document.title = heading + ' · TrueFav';
  document.querySelector('h1').textContent = heading;
  element('guide').textContent =
    '試験カードのメモを編集できます。画面の表示中は約 30 秒ごとに更新を確認します。';
  element('access-note').textContent =
    'Google の許可にはファイルの編集が含まれます。この画面で変更できるのは試験カードのメモだけです。原本は変更しません。';
  element('privacy').textContent +=
    '「メモを保存」「前のメモに戻す」を押したときだけ、メモの変更を Google Drive に送ります。';

  // 固定の操作欄だけを組み立てる。Drive のメモは textarea の value で扱う。
  const panel = document.createElement('div');
  panel.id = 'memo-editor';
  panel.hidden = true;
  panel.innerHTML = `
    <button id="edit-memo">メモを編集</button>
    <button id="undo-memo" class="secondary">前のメモに戻す</button>
    <div id="memo-fields" hidden>
      <label for="memo-draft">メモの下書き</label>
      <textarea id="memo-draft" rows="4" autocomplete="off" spellcheck="false" aria-describedby="memo-help"></textarea>
      <p class="note" id="memo-help" aria-live="polite"></p>
      <div class="memo-actions">
        <button id="cancel-memo" class="secondary">キャンセル</button>
        <button id="save-memo">メモを保存</button>
      </div>
    </div>
    <button id="reload-memo">最新のメモを取得</button>
  `;
  element('card').after(panel);

  const edit = element('edit-memo');
  const undo = element('undo-memo');
  const fields = element('memo-fields');
  const draft = element('memo-draft');
  const cancel = element('cancel-memo');
  const save = element('save-memo');
  const reload = element('reload-memo');

  let card;
  let base; // 下書きの編集を始めた時点のカード
  let restore; // 自分が保存した版と、その直前のメモ
  let pending; // 送信した内容の照合値。再取得に失敗しても、確認できるまでは残す。
  let busy;
  let paused = false;
  let review = false;

  function render() {
    const text = draft.value.trim();
    const invalid = !validMemo(draft.value);
    panel.hidden = !card && !base && !paused;
    fields.hidden = !base;
    edit.hidden = !card || !!base || paused;
    undo.hidden = edit.hidden || !sameVersion(restore?.saved, card);
    reload.hidden = !paused;

    // 定期確認中にも入力を続けられるようにする。保存中には入力の行き違いを防ぐ。
    edit.disabled = undo.disabled = cancel.disabled = reload.disabled = !!busy;
    draft.readOnly = busy === 'save';
    save.disabled = !!busy || paused || review || invalid || !sameVersion(base, card) || text === card?.memo;
    save.textContent = busy === 'save' ? '保存中…' : 'メモを保存';
    draft.setAttribute('aria-invalid', String(invalid));

    let help = '下書きは接続を終了すると消えます。空にして保存するとメモを消せます。';
    if (draft.value.length > 1024) help = 'メモが長すぎます。1024 文字以内にしてください。';
    else if (invalid) help = '使えない文字が含まれています。入力内容を確認してください。';
    else if (paused) help = '下書きは残っています。最新のメモを取得して確認してください。';
    else if (review && text === card?.memo)
      help = '下書きと最新のメモは同じです。キャンセルで編集を閉じられます。';
    else if (review) help = '最新のメモと下書きを見比べてください。下書きを編集すると保存できます。';
    if (element('memo-help').textContent !== help) element('memo-help').textContent = help;
  }

  function clearDraft() {
    base = undefined;
    draft.value = '';
    review = false;
  }

  edit.onclick = () => {
    if (!card || busy || paused || base) return;
    base = card;
    draft.value = card.memo;
    statusMessage('メモを編集中です');
    render();
    draft.focus();
  };
  draft.oninput = () => {
    if (!paused && review) {
      review = false;
      statusMessage('メモを編集中です');
    }
    render();
  };
  cancel.onclick = () => {
    if (busy || !base) return;
    clearDraft();
    render();
    if (!paused) statusMessage('編集をキャンセルしました');
    (paused ? reload : edit).focus();
  };
  save.onclick = () => {
    render();
    if (!save.disabled && base) run('save');
  };
  undo.onclick = () => {
    if (!busy && !paused && !base && sameVersion(restore?.saved, card)) run('undo');
  };
  reload.onclick = () => {
    if (paused && !busy) run('reload');
  };

  function request(options, action) {
    busy = action;
    render();
    if (action === 'save' || action === 'undo') {
      const saving = action === 'save';
      statusMessage(saving ? 'メモを保存しています…' : '前のメモに戻しています…');
      const before = saving ? base : restore.saved;
      const text = saving ? draft.value : restore.memo;

      // 送信前の確認で止まった場合、同じ文面が後から届いても自分の保存とみなさない。
      return saveMemo(options, before, text, (checksum) => {
        pending = { action, checksum };
      });
    }
    if (action === 'reload') statusMessage('最新のメモを確認しています…');
    return readEditableCard(options);
  }

  function finishWrite(previous, action, recovered) {
    const saved = action === 'save';
    // 戻せるのは読み戻しまで成功した直前の保存だけ。取り消しを再度取り消すことはしない。
    const original = restore?.original ?? previous.memo;
    restore = saved && card.memo !== original ? { saved: card, memo: previous.memo, original } : null;

    // 通信が戻るまでに書き足した下書きは、送信済みの版に続けて編集できるようにする。
    if (recovered && base && draft.value.trim() !== card.memo) {
      base = card;
      statusMessage('メモの保存を確認しました。その後の下書きはまだ保存されていません。');
      return;
    }

    clearDraft();
    if (saved) statusMessage(recovered ? 'メモの保存を確認しました' : 'メモを保存しました');
    else statusMessage(recovered ? '前のメモへの復元を確認しました' : '前のメモに戻しました');
  }

  function received(next, action) {
    const previous = card;
    paused = false;
    card = next;
    display(card);
    if (card) element('memo').hidden = false;

    // 保存の応答が届かなかった場合は、再取得した内容から結果を判定する。再送はしない。
    const recovered = action === 'reload' && pending && matchesUpload(previous, card, pending.checksum);
    const applied = recovered ? pending.action : action;
    pending = undefined;
    if (applied === 'save' || applied === 'undo') return finishWrite(previous, applied, recovered);

    // 更新を見つけても入力欄は置き換えない。別ファイルには下書きを引き継がない。
    if (!sameVersion(restore?.saved, card)) restore = null;
    if (base && action === 'reload' && sameFile(base, card)) {
      // 版が変わっていなければ、入力し直さずに手動で再試行できる。
      // すでに別の版を確認中だった場合は、通信断を挟んでも保存を有効にしない。
      review ||= !sameVersion(base, card);
      base = card;
      statusMessage('最新のメモを取得しました');
    } else if (base && !sameVersion(base, card)) {
      paused = true;
      const message = sameFile(base, card)
        ? '別の端末でメモが更新されました。最新のメモを取得してください。'
        : '元の試験カードが見つかりません。下書きは別のカードには保存できません。';
      statusMessage(message, true);
    } else if (!base) {
      statusMessage(card ? '試験カードを受信しました' : 'カードの到着を待っています…');
    }
  }

  function failed(error, action) {
    // 拒否された書き込みを、再取得時に自分の更新と取り違えない。
    if ((action === 'save' || action === 'undo') && [409, 412, 422].includes(error.status)) {
      pending = undefined;
    }
    if (error.status === 422 && action === 'save') {
      statusMessage('メモの長さと内容を確認してください。', true);
      return;
    }

    // 通信が切れても Drive 側では保存済みかもしれない。自動再送や古い版での上書きを防ぐ。
    paused = true;
    display(null);
    let message = '取得できませんでした。試験コードと接続先を確認してください。';
    if (error.status === 409 || error.status === 412)
      message = '別の端末で更新されました。最新のメモを取得してください。';
    else if (action === 'save' || action === 'undo')
      message = '保存結果を確認できませんでした。最新のメモを取得してください。';
    statusMessage(message, true);
  }

  return {
    request,
    received,
    failed,
    get paused() {
      return paused;
    },
    idle() {
      busy = undefined;
      render();
    },
    reset() {
      card = restore = pending = busy = undefined;
      paused = false;
      clearDraft();
      render();
    },
  };
}
