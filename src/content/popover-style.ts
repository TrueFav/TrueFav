// Shadow DOM 内で使うため、ホストページの CSS とは独立した文字列として読み込む。
export const popoverStyle = /* CSS */ `
  :host {
    all: initial;
    color-scheme: light;
  }
  * {
    box-sizing: border-box;
  }
  .panel {
    width: 320px;
    max-width: calc(100vw - 24px);
    max-height: calc(100dvh - 24px);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 18px;
    border: 1px solid #f0dcd4;
    border-radius: 18px;
    background: #fffdf9;
    color: #413c3a;
    box-shadow: 0 12px 48px #49372d24;
    font: 13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans JP",sans-serif;
  }
  .heading {
    display: flex;
    align-items: center;
    gap: 9px;
    font-weight: 750;
    font-size: 15px;
  }
  .heart {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 9px;
    background: #fde9df;
    color: #d8694e;
  }
  .close {
    margin-left: auto;
    width: 27px;
    height: 27px;
    font-size: 20px;
    color: #8c827c;
  }
  button {
    border: 0;
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: pointer;
    border-radius: 8px;
  }
  button:focus-visible, input:focus-visible, textarea:focus-visible {
    outline: 2px solid #c75f43;
    outline-offset: 3px;
  }
  button:hover {
    background: #f5ede7;
  }
  p {
    margin: 9px 0;
  }
  .muted {
    color: #82756f;
    font-size: 12px;
  }
  .selected, .suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .selected:empty, .suggestions:empty {
    display: none;
  }
  .example-hint {
    flex-basis: 100%;
    font-size: 13px;
  }
  .chip {
    max-width: 100%;
    overflow-wrap: anywhere;
    padding: 4px 9px;
    font-size: 12px;
    border: 1px solid #e9e0d8;
    background: #fff;
  }
  .chip.active {
    color: #a94d36;
    background: #feeee4;
    border-color: #f3ceb9;
  }
  input, textarea {
    display: block;
    width: 100%;
    min-width: 0;
    margin-top: 8px;
    border: 1px solid #dfd5cd;
    border-radius: 9px;
    padding: 8px 10px;
    color: #413c3a;
    background: #fff;
    font: inherit;
  }
  label {
    display: block;
    margin-top: 12px;
    font-size: 12px;
    font-weight: 650;
  }
  label input, textarea {
    margin-top: 4px;
    font-size: 13px;
    font-weight: 400;
  }
  textarea {
    resize: vertical;
    min-height: 58px;
  }
  textarea[name="memo"] {
    background: #fffaf0;
  }
  .status {
    min-height: 20px;
    margin: 0;
    font-size: 12px;
    color: #786b65;
  }
  .status.error {
    color: #ad382c;
  }
  .footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 10px;
  }
  .done {
    padding: 7px 13px;
    font-weight: 700;
    color: #fff;
    background: #be6147;
  }
  .done:hover {
    background: #a6513a;
  }
  .retry {
    color: #a54c36;
    text-decoration: underline;
  }
  .source {
    margin: 8px 0 0;
    color: #786b65;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .linked-images {
    margin: 6px 0 0;
    color: #68534a;
    overflow-wrap: anywhere;
  }
  .tf-social-thumb:not([hidden]) {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 8px;
    color: #68534a;
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .tf-social-thumb img {
    object-fit: contain;
    width: 92px;
    height: 58px;
    border-radius: 6px;
    background: #f2ebe5;
  }
  .review .footer {
    position: sticky;
    bottom: -18px;
    padding: 10px 0 14px;
    margin-bottom: -14px;
    background: #fffdf9;
    border-top: 1px solid #efe5df;
  }
  .review .footer button {
    flex: 1;
    padding: 9px 4px;
  }
  .cancel {
    border: 1px solid #dfd5cd;
  }
  .review .status {
    margin-top: 10px;
  }
  .standalone {
    width: 100%;
    max-width: none;
    max-height: 100dvh;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
  button:disabled {
    opacity: .65;
    cursor: wait;
  }
`;
