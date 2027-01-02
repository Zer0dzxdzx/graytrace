import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LongText from './index';

/** 内容有多高、露出来多高 */
function heights(content: number, shown: number) {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(content);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(shown);
}

describe('LongText', () => {
  afterEach(() => vi.restoreAllMocks());

  it('offers nothing to open when everything fits', () => {
    heights(80, 80);
    render(<LongText>今晚打球吗？</LongText>);
    expect(screen.getByText('今晚打球吗？')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the rest of a long text and folds it again', () => {
    heights(900, 120);
    render(<LongText>老师今晚统一拉群。</LongText>);
    const text = screen.getByText('老师今晚统一拉群。');
    const button = screen.getByRole('button', { name: '看全文' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    expect(text).toHaveClass('is-open');
    fireEvent.click(screen.getByRole('button', { name: '收起', expanded: true }));
    expect(text).not.toHaveClass('is-open');
    expect(screen.getByRole('button', { name: '看全文' })).toBeInTheDocument();
  });
});
