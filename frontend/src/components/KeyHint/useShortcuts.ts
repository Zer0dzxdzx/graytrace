import { useEffect } from 'react';

/** 键名 → 要做的事。键名用 KeyboardEvent.key 的写法，字母写小写：'1'、'z'、'Escape'、'ArrowDown' */
export type Shortcuts = Record<string, (() => void) | undefined>;

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('input, textarea, select, [contenteditable]') !== null;

function keyOf({ key, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent): string | undefined {
  // Ctrl+Z 也是撤销，其余带 Ctrl 的留给浏览器
  if (altKey || shiftKey || ((ctrlKey || metaKey) && key.toLowerCase() !== 'z')) return undefined;
  return key.length === 1 ? key.toLowerCase() : key;
}

/** 整页的快捷键。正在打字时不管，只有 Esc 例外；按住不放只算一次，只有方向键例外。值是 undefined 的键当作没有。 */
export function useShortcuts(shortcuts: Shortcuts): void {
  useEffect(() => {
    function press(event: KeyboardEvent) {
      const key = keyOf(event);
      const run = key === undefined ? undefined : shortcuts[key];
      if (!run || event.defaultPrevented || event.isComposing) return;
      if (isTyping(event.target) && key !== 'Escape') return;
      if (event.repeat && !event.key.startsWith('Arrow')) return;
      event.preventDefault();
      run();
    }
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [shortcuts]);
}
