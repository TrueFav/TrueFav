import { phixivAvailable } from '../lib/phixiv';
import { phixiv } from './phixiv';

// 本体は通常プレビューを常に用意する。追加の表紙がなくても表示や編集を続行できる。
export interface ArtworkPreview {
  failedImages?: Set<string>;
  resolve(frame: HTMLElement, show: (url?: string) => void): void;
  recover?(frame: HTMLElement, show: (url?: string) => void): void;
  fallback(src?: string): HTMLElement | undefined;
}

export interface ArtworkCovers {
  revision?(): number;
  setting(renderGrid: () => void, toast: (message: string) => void): HTMLElement;
  watch(grid: HTMLElement, renderGrid: () => void, toast: (message: string) => void): void;
  preview(
    id: string,
    url: string,
    previewUrl?: string,
    source?: string,
    choose?: () => HTMLElement,
  ): ArtworkPreview | undefined;
  release(container: HTMLElement): void;
}

// 画像を表示する端末に固有なのは作品番号からメタデータを読む部分だけ。
export type ArtworkStatusReader = (
  id: string,
  signal: AbortSignal,
) => Promise<{ status: number; retryAfter?: string; data?: unknown }>;

interface ArtworkPlugin {
  deviceLookup?: {
    start(
      frame: HTMLElement,
      id: string,
      enabled: () => boolean,
      show: (url?: string) => void,
      read: ArtworkStatusReader,
    ): () => void;
    clear(): void;
  };
  covers: ArtworkCovers;
  mcp: {
    fieldLabel(): string;
    notice(): string;
    trainingNotice(): string;
    resetNotice(): string;
    permissionControl(
      target: { name: string; kind: 'cloud' | 'local' },
      artwork: { permitted: boolean; enabled: boolean; imageEnabled: boolean },
      change: (permitted: boolean) => void,
    ): HTMLElement;
    imageLabel(): string;
    imageNotice(): string;
    imageUnavailable(): string;
    unsupported(): string;
    addViewingOption(
      options: HTMLElement,
      hints: HTMLElement,
      kind: 'mcp' | 'remote',
      state?: { phixiv?: true; phixivImages?: true },
      editable?: boolean,
    ): () => { phixiv: true; phixivImages?: true } | undefined;
  };
}

// ブラウザ専用の登録表。共通の閲覧リンクを外した版では設定も照会も無効になる。
const plugins: { phixiv?: ArtworkPlugin } = {
  phixiv,
};
export const phixivPlugin = phixivAvailable ? plugins.phixiv : undefined;
export const artworkCovers = phixivPlugin?.covers;
