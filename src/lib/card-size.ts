export const cardRange = { min: 140, max: 540, step: 20 };

export interface CardAppearance {
  width?: number;
  author: boolean;
  title: boolean;
  tags: boolean;
}

// 保存データではなく、その端末の画面に合わせるための設定。古い値や壊れた値は項目ごとに無視する。
export function cardAppearance(value?: Partial<CardAppearance> | null): CardAppearance {
  const width = value?.width;
  const { min, max, step } = cardRange;
  return {
    width: typeof width === 'number' && width >= min && width <= max && !(width % step) ? width : undefined,
    author: value?.author === true,
    title: value?.title !== false,
    tags: value?.tags === true,
  };
}
