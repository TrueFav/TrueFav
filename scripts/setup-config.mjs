import { constants, copyFileSync } from 'node:fs';

// Git から初めて取得したときだけ設定を作る。設定済みの端末では上書きしない。
try {
  copyFileSync(
    new URL('../truefav.config.example.json', import.meta.url),
    new URL('../truefav.config.json', import.meta.url),
    constants.COPYFILE_EXCL,
  );
  console.log('空の truefav.config.json を作成しました。');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('既存の truefav.config.json をそのまま使います。');
}
