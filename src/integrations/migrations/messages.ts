import type { TranslationTable } from '../../lib/messages/table';

export const importMessages: TranslationTable = {
  'Choose a Markdown folder': ['Markdown 폴더 선택', '选择 Markdown 文件夹', '選擇 Markdown 資料夾'],
  'Choose UTF-8 .md or .markdown files together with their images. Up to 1,000 files and 50 MB in total.': [
    'UTF-8 .md 또는 .markdown 파일과 해당 이미지를 함께 선택하세요. 한 번에 최대 1,000개, 총 50MB입니다.',
    '请选择 UTF-8 编码的 .md 或 .markdown 文件及其图片。每次最多 1,000 个文件，合计 50 MB。',
    '請選擇 UTF-8 編碼的 .md 或 .markdown 檔案和圖片。每次最多 1,000 個檔案，合計 50 MB。',
  ],
  'Choose UTF-8 .md or .markdown files and their images, or select an Obsidian folder. Up to 1,000 files and 50 MB in total.':
    [
      'UTF-8 .md 또는 .markdown 파일과 이미지를 선택하거나 Obsidian 폴더를 선택하세요. 한 번에 최대 1,000개, 총 50MB입니다.',
      '选择 UTF-8 编码的 .md 或 .markdown 文件及图片，或选择 Obsidian 文件夹。每次最多 1,000 个文件，合计 50 MB。',
      '選擇 UTF-8 編碼的 .md 或 .markdown 檔案和圖片，或選擇 Obsidian 資料夾。每次最多 1,000 個檔案，合計 50 MB。',
    ],
  'File names become titles. Markdown, properties, aliases and relative paths are kept. Only images linked from the selected files are attached, up to four per note. External images are never downloaded.':
    [
      '파일 이름이 제목이 됩니다. Markdown, 속성, 별칭과 상대 경로를 유지합니다. 선택한 파일에서 연결한 이미지만 메모당 최대 4개 첨부합니다. 외부 이미지는 내려받지 않습니다.',
      '文件名用作标题。保留 Markdown、属性、别名和相对路径。每条笔记最多附加 4 张所选文件引用的本地图片，不下载外部图片。',
      '檔名用作標題。保留 Markdown、屬性、別名和相對路徑。每則筆記最多附加 4 張所選檔案引用的本機圖片，不下載外部圖片。',
    ],
  'Attaching {0} local images. Skipping {1} missing, unsupported or excess images.': [
    '로컬 이미지 {0}개를 첨부합니다. 찾을 수 없거나 지원하지 않거나 한도를 넘은 이미지 {1}개는 건너뜁니다.',
    '将附加 {0} 张本地图片。已跳过 {1} 张缺失、不支持或超出限制的图片。',
    '將附加 {0} 張本機圖片。已略過 {1} 張遺失、不支援或超出限制的圖片。',
  ],
  'The ZIP file is too large. Use JSONL for a backup.': [
    'ZIP 파일이 너무 큽니다. JSONL로 백업하세요.',
    'ZIP 文件太大。请用 JSONL 备份。',
    'ZIP 檔案太大。請用 JSONL 備份。',
  ],
};
