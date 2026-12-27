// 独立したメモは本文必須。投稿などに付けたメモは空欄で消せる。
export function setupMemoInput(
  input: HTMLTextAreaElement,
  original: string | undefined,
  required: boolean,
  submit?: () => void,
) {
  input.maxLength = 100000;
  input.required = required;
  input.value = original ?? '';

  if (submit) {
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || input.readOnly || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey))
        return;
      event.preventDefault();
      submit();
    });
  }
  return () => !required || !!input.value.trim();
}
