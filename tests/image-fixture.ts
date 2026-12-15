// Two opaque 8x8 WebP frames and one with transparency. No external URLs.
export const red =
  'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=';
export const blue =
  'UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoIAAgAAgA0JaACdLoAA5gA/vmTb/+QH/+QH/+QH/8gP+IXeyAwAA==';
export const alpha =
  'UklGRkgAAABXRUJQVlA4WAoAAAAQAAAABwAABwAAQUxQSAoAAAABB9C/iAhERP8DVlA4IBgAAAAwAQCdASoIAAgAAgA0JaQAA3AA/vuUAAA=';
export const attached = () => ({ images: [{ data: red }, { data: blue, share: true as const }], cover: 1 });
