import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SearchBox from './index';

function Page({ onFind }: { onFind: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <SearchBox
      label="找账号、群、链接"
      value={text}
      onChange={(next) => {
        setText(next);
        onFind(next);
      }}
    />
  );
}

it('searches on every letter', () => {
  const find = vi.fn();
  render(<Page onFind={find} />);
  const box = screen.getByRole('searchbox', { name: '找账号、群、链接' });
  fireEvent.change(box, { target: { value: 'wx' } });
  expect(find).toHaveBeenLastCalledWith('wx');
  expect(box).toHaveValue('wx');
});

it('waits for pinyin to become characters, showing what is being typed meanwhile', () => {
  const find = vi.fn();
  render(<Page onFind={find} />);
  const box = screen.getByRole<HTMLInputElement>('searchbox');
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  const type = (value: string, isComposing: boolean) => {
    setValue.call(box, value);
    fireEvent(box, new InputEvent('input', { bubbles: true, isComposing }));
  };
  fireEvent.compositionStart(box);
  type('fu', true);
  type("fu'li", true);
  expect(box).toHaveValue("fu'li");
  expect(find).not.toHaveBeenCalled();
  type('福利', true);
  fireEvent.compositionEnd(box);
  expect(find.mock.calls).toEqual([['福利']]);
  expect(box).toHaveValue('福利');
});
