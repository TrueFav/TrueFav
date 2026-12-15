import type { TransferFormat } from './format';
import { jsonFormat } from './json';
import { csvFormat } from './csv';

// カードの入出力形式を表示順に並べる。空でも本体の JSONL バックアップと復元は使える。
export const transferFormats: readonly TransferFormat[] = [jsonFormat, csvFormat];
