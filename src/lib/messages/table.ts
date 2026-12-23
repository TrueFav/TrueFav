// 英語の画面文言をキーに、韓国語、簡体字、繁体字の順で登録する。
export type TranslationTable = Readonly<Record<string, readonly [string, string, string]>>;
