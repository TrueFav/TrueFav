// 旧版はカード直下のサブフォルダーを読み飛ばす。存在だけは一覧から判定できるので、
// ピンを使っていない一覧ではDriveにもDropboxにも新しい問い合わせをしない。
export const pinFolder = 'pins-v1/';
export const pinDirectory = '/truefav/posts/' + pinFolder;
export const pinFile = 'state.json';
// 旧版の state.json には追加フィールドを入れない。検索語は許可した端末だけが読む別ファイル。
export const appearanceFile = 'appearance-v1.json';
export const searchFile = 'searches-v1.json';
export const pinFiles = [pinFile, appearanceFile, searchFile];
