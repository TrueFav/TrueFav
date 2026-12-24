// 旧版はカード直下のサブフォルダーを読み飛ばす。存在だけは一覧から判定できるので、
// ピンを使っていない一覧ではDriveにもDropboxにも新しい問い合わせをしない。
export const pinFolder = 'pins-v1/';
export const pinDirectory = '/truefav/posts/' + pinFolder;
export const pinFile = 'state.json';
