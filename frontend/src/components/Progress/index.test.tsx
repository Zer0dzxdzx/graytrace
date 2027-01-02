import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Progress from './index';

const part = (container: HTMLElement) =>
  container.querySelector('i')!.style.getPropertyValue('--part');

it('writes done and total, and draws the line as far', () => {
  const { container } = render(<Progress done={2} total={5} />);
  expect(screen.getByText('已处理 2 / 5')).toBeInTheDocument();
  expect(part(container)).toBe('0.4');
});

it('is full when there was nothing to do', () => {
  const { container } = render(<Progress label="已核对" done={0} total={0} />);
  expect(screen.getByText('已核对 0 / 0')).toBeInTheDocument();
  expect(part(container)).toBe('1');
});
