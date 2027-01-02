import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useShortcuts, type Shortcuts } from './useShortcuts';

function Page({ keys }: { keys: Shortcuts }) {
  useShortcuts(keys);
  return (
    <>
      <textarea aria-label="原话" />
      <button type="button">按钮</button>
    </>
  );
}

it('runs the action of the key and takes the key away from the browser', () => {
  const one = vi.fn();
  render(<Page keys={{ 1: one }} />);
  expect(fireEvent.keyDown(document.body, { key: '1' })).toBe(false);
  expect(one).toHaveBeenCalledOnce();
  expect(fireEvent.keyDown(document.body, { key: '2' })).toBe(true);
});

it('works while a button has the focus, but not while typing, except for Esc', () => {
  const keys = { z: vi.fn(), Escape: vi.fn() };
  render(<Page keys={keys} />);
  fireEvent.keyDown(screen.getByRole('button'), { key: 'Z' });
  expect(keys.z).toHaveBeenCalledOnce();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'z' });
  expect(keys.z).toHaveBeenCalledOnce();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(keys.Escape).toHaveBeenCalledOnce();
});

it('counts a held key once, but lets arrows repeat', () => {
  const keys = { 1: vi.fn(), ArrowDown: vi.fn() };
  render(<Page keys={keys} />);
  for (const key of ['1', 'ArrowDown']) {
    fireEvent.keyDown(document.body, { key });
    fireEvent.keyDown(document.body, { key, repeat: true });
  }
  expect(keys[1]).toHaveBeenCalledOnce();
  expect(keys.ArrowDown).toHaveBeenCalledTimes(2);
});

it('takes Ctrl+Z as undo and leaves other combinations to the browser', () => {
  const keys = { z: vi.fn(), 1: vi.fn() };
  render(<Page keys={keys} />);
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  expect(keys.z).toHaveBeenCalledOnce();
  fireEvent.keyDown(document.body, { key: 'Z', shiftKey: true, ctrlKey: true });
  fireEvent.keyDown(document.body, { key: '1', ctrlKey: true });
  fireEvent.keyDown(document.body, { key: '1', altKey: true });
  fireEvent.keyDown(document.body, { key: '1', isComposing: true });
  expect(keys.z).toHaveBeenCalledOnce();
  expect(keys[1]).not.toHaveBeenCalled();
});

it('ignores a key that is switched off, and stops when the page is gone', () => {
  const one = vi.fn();
  const { rerender, unmount } = render(<Page keys={{ 1: undefined }} />);
  expect(fireEvent.keyDown(document.body, { key: '1' })).toBe(true);
  rerender(<Page keys={{ 1: one }} />);
  unmount();
  fireEvent.keyDown(document.body, { key: '1' });
  expect(one).not.toHaveBeenCalled();
});
