import { readTestCard } from './drive.js';

const scope = 'https://www.googleapis.com/auth/drive.file';
const expired = '接続の期限が切れました。もう一度接続してください。';

// Google のコードを取得するのは利用者が接続を選んだ後だけ。
// スマホでも認証画面を直接タップで開けるよう、準備と認証を分ける。
function loadGoogle() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.referrerPolicy = 'strict-origin';
    script.onload = () => resolve(window.google?.accounts?.oauth2);
    script.onerror = reject;
    document.head.append(script);
  });
}

export async function start({ clientId, element, display, statusMessage }) {
  const code = element('code');
  const button = element('connect');
  const stop = element('stop');
  const last = element('last');
  let googleAuth;
  let session;
  let timer;
  let expiry;

  element('guide').textContent = 'この画面を表示中、約 30 秒ごとに試験用のカードを 1 件確認します。';
  element('source').textContent = 'Google Drive · 試験用';
  element('privacy').textContent =
    '認証の準備を始めると Google に接続します。試験コードは Drive のフォルダー検索に使います。カードと認証情報を端末の保存領域や GitHub に記録しません。接続の終了で表示を消し、自動確認を止めます。Google 側の許可は残ります。';

  // 閲覧版には編集モジュールを配信しない。認証を始める前に、この版でできる操作を案内する。
  const editable = document.querySelector('meta[name="truefav-memo-edit"][content="enabled"]');
  const editor = editable
    ? (await import('./editor.js')).createEditor({ element, display, statusMessage, run: refresh })
    : null;
  element('setup').hidden = false;
  statusMessage('Google Drive に未接続です');

  // 終了後に届いた認証結果や取得結果で画面を復元しない。
  function finish(message, error = false) {
    clearTimeout(timer);
    clearTimeout(expiry);
    if (session) {
      session.request?.abort();
      session.token = session.code = '';
    }
    session = undefined;
    editor?.reset();
    display(null);
    last.hidden = stop.hidden = true;
    last.textContent = code.value = '';
    element('setup').hidden = false;
    button.disabled = false;
    statusMessage(message, error);
  }

  // 手動の操作と定期確認を同時に走らせない。自動で行うのは読み取りだけ。
  async function refresh(action = 'poll') {
    clearTimeout(timer);
    const current = session;
    if (!current?.token || current.busy || document.hidden) return;
    if (Date.now() >= current.expires) return finish(expired, true);
    if (action === 'poll' && editor?.paused) return;

    current.busy = true;
    const request = new AbortController();
    current.request = request;
    const timeout = setTimeout(() => request.abort(), 20000);
    try {
      const options = { token: current.token, code: current.code, signal: request.signal };
      const card = editor ? await editor.request(options, action) : await readTestCard(options);
      if (session !== current) return;
      if (Date.now() >= current.expires) return finish(expired, true);

      if (editor) editor.received(card, action);
      else {
        display(card);
        statusMessage(card ? '試験カードを受信しました' : 'カードの到着を待っています…');
      }
      last.textContent = '最終確認　' + new Date().toLocaleTimeString('ja-JP');
      last.hidden = false;
    } catch (error) {
      if (session !== current) return;
      if (error.status === 401 || Date.now() >= current.expires) return finish(expired, true);
      if (editor) return editor.failed(error, action);
      const retry = '取得を停止しました。試験コード・接続先・フォルダーの共有設定を確認してください。';
      finish(retry, true);
    } finally {
      clearTimeout(timeout);
      if (session === current) {
        current.request = undefined;
        current.busy = false;
        editor?.idle();
        if (!document.hidden && !editor?.paused) timer = setTimeout(refresh, 30000);
      }
    }
  }

  function authorize() {
    const current = { code: code.value.toLowerCase() };
    session = current;
    element('setup').hidden = true;
    stop.hidden = false;
    statusMessage('Google の許可を待っています…');

    function failed() {
      if (session === current && !current.token) finish('Google の接続を確認できませんでした。', true);
    }

    function authorized(response) {
      if (session !== current || current.token) return;
      const lifetime = Number(response?.expires_in);
      if (
        response?.error ||
        response?.scope !== scope ||
        response.token_type?.toLowerCase() !== 'bearer' ||
        !response.access_token ||
        !Number.isFinite(lifetime) ||
        lifetime <= 0
      )
        return failed();

      current.token = response.access_token;
      const duration = Math.min(lifetime, 3600) * 1000;
      current.expires = Date.now() + duration;
      expiry = setTimeout(() => finish(expired, true), duration);
      statusMessage('試験フォルダーを確認中です…');
      refresh();
    }

    try {
      const client = googleAuth.initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        prompt: 'select_account',
        callback: authorized,
        error_callback: failed,
      });
      client.requestAccessToken();
    } catch {
      failed();
    }
  }

  button.onclick = async () => {
    if (!code.reportValidity()) return;
    if (googleAuth) return authorize();

    button.disabled = true;
    statusMessage('認証画面を準備しています…');
    try {
      googleAuth = await loadGoogle();
      if (!googleAuth?.initTokenClient) throw new Error();
      statusMessage('接続の準備ができました');
      button.textContent = 'Google Drive に接続する';
    } catch {
      googleAuth = undefined;
      statusMessage('Google の認証画面を準備できませんでした。通信環境を確認してください。', true);
    } finally {
      button.disabled = false;
    }
  };

  stop.onclick = () => finish('接続を終了しました');
  window.addEventListener('pagehide', () => finish('接続を終了しました'));
  document.addEventListener('visibilitychange', () => refresh());
}
