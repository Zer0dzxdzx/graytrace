import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Toast from './index';

it('says what was done and offers the way back, without reading the key aloud', () => {
  const undo = vi.fn();
  render(
    <Toast text="材料 3 已确认风险" action={{ label: '撤销', onClick: undo, keyHint: 'Z' }} />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('材料 3 已确认风险');
  const button = screen.getByRole('button', { name: '撤销' });
  expect(button).toHaveAttribute('aria-keyshortcuts', 'Z');
  fireEvent.click(button);
  expect(undo).toHaveBeenCalledOnce();
});

it('has no button when there is nothing to do', () => {
  render(<Toast text="已复制" />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('leaves the reading aloud to a page that does it itself', () => {
  render(<Toast isSilent text="材料 3 已确认风险" />);
  expect(screen.getByText('材料 3 已确认风险')).toBeInTheDocument();
  expect(screen.queryByRole('status')).toBeNull();
});
