// 管理画面と、外部ページから分離した保存確認画面の両方で使う。
export const authorEditorStyle = /* CSS */ `
  .tf-author {
    color: #614e42;
    font: 13px/1.5 system-ui, sans-serif;
    min-width: 0;
    margin-top: 7px;
    container-type: inline-size;
  }
  .tf-author [hidden] { display: none !important; }
  .tf-author-tools, .tf-history-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .tf-author-preview { display: flex; }
  .tf-portrait {
    width: 36px;
    height: 36px;
    flex: 0 0 36px;
    display: grid;
    place-items: center;
    position: relative;
    border-radius: 50%;
    overflow: hidden;
    font-weight: 650;
    color: #95513b;
    background: #f7e6da;
  }
  .tf-portrait img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    background: #f7e6da;
  }
  .tf-author button {
    font: inherit;
    font-size: 12px;
    font-weight: 550;
    color: #784128;
    border: 1px solid #e2cebd;
    border-radius: 8px;
    cursor: pointer;
    padding: 6px 9px;
    background: #fff;
    overflow-wrap: anywhere;
  }
  .tf-author .tf-avatar-reset { border-color: transparent; background: transparent; color: #975240; }
  .tf-author button:hover, .tf-author button[aria-expanded=true] { background: #fff0e5; }
  .tf-author :focus-visible { outline: 2px solid #bd573a; outline-offset: 1px; }
  .tf-author-status { font-size: 12px; color: #785f50; margin-top: 5px; }
  .tf-author-status:empty { display: none; }
  .tf-channel { margin-top: 10px; overflow-wrap: anywhere; }
  .tf-channel .tf-channel-confirm {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin-top: 6px;
    cursor: pointer;
  }
  .tf-channel-confirm input[type=checkbox] {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 2px 0 0;
    accent-color: #a54c36;
  }
  .tf-channel input[aria-invalid=true] { border-color: #ad382c; }
  .tf-history {
    margin-top: 9px;
    padding: 10px;
    border: 1px solid #eadccd;
    border-radius: 12px;
    background: #fffbf6;
  }
  .tf-author .tf-history-search {
    font: inherit;
    height: 36px;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 4px 10px;
    margin: 0;
    border: 1px solid #dbc7b4;
    border-radius: 8px;
    background: white;
    color: #42382f;
  }
  .tf-history-list {
    max-height: min(245px, 38vh);
    overflow: auto;
    overscroll-behavior: contain;
  }
  .tf-history-row {
    display: flex;
    gap: 3px;
    align-items: center;
    padding: 6px 3px;
    border-bottom: 1px solid #f0e6d9;
  }
  .tf-history-row:last-child { border: 0; }
  .tf-author .tf-history-pair {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    gap: 9px;
    padding: 5px;
    text-align: left;
    background: transparent;
    border: 0;
    color: #4c3932;
  }
  .tf-history-details { display: grid; min-width: 0; gap: 2px; }
  .tf-history-details strong { font-size: 13px; }
  .tf-history-details small { color: #79665b; font-size: 11px; }
  .tf-history-actions { flex-shrink: 0; gap: 4px; }
  .tf-history-actions button { padding: 5px 7px; font-size: 11px; }
  @container (max-width: 400px) {
    .tf-history-row { flex-direction: column; align-items: stretch; }
    .tf-history-actions { margin-left: 49px; }
    .tf-author-tools button { padding: 6px; }
  }
`;
