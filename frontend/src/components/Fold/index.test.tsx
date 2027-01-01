import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import Fold from './index';
import { fakeMotion } from '../Marks/fakeMotion';

let motion: ReturnType<typeof fakeMotion> | undefined;
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100, height: 100 } as DOMRect);
});
afterEach(() => {
  motion?.remove();
  motion = undefined;
  vi.restoreAllMocks();
});

const page = (open: boolean, text = '证据详情') => <Fold open={open} className="panel">{open ? text : null}</Fold>;
const clip = () => motion!.running().map(({ frames }) => frames.clipPath).filter(Boolean);

describe('Fold', () => {
  it('opens and closes at once where nothing can move', () => {
    const { container, rerender } = render(page(false));
    expect(container).toBeEmptyDOMElement();
    rerender(page(true));
    expect(screen.getByText('证据详情')).toHaveClass('panel');
    rerender(page(false));
    expect(container).toBeEmptyDOMElement();
  });

  it('opens and closes at once under reduced motion', () => {
    motion = fakeMotion({ reduced: true });
    const { container, rerender } = render(page(false));
    rerender(page(true));
    expect(screen.getByText('证据详情')).toBeInTheDocument();
    rerender(page(false));
    expect(container).toBeEmptyDOMElement();
    expect(motion.played).toHaveLength(0);
  });

  it('shows what is already open when the page loads, without moving', () => {
    motion = fakeMotion();
    render(page(true));
    expect(screen.getByText('证据详情')).toBeInTheDocument();
    expect(motion.played).toHaveLength(0);
  });

  it('keeps the content until it has finished closing', () => {
    motion = fakeMotion();
    const { container, rerender } = render(page(true));
    rerender(page(false));
    expect(screen.getByText('证据详情')).toBeInTheDocument();
    motion.finish();
    expect(container).toBeEmptyDOMElement();
  });

  it('turns back from where it is when clicked again, leaving one animation and the last state', () => {
    motion = fakeMotion();
    const { rerender } = render(page(false));
    rerender(page(true));
    motion.running()[0].progress = 0.4;
    rerender(page(false));
    expect(clip()).toEqual([['inset(0 0 60% 0)', 'inset(0 0 100% 0)']]);
    motion.running()[0].progress = 0.5;
    rerender(page(true));
    expect(clip()).toEqual([['inset(0 0 80% 0)', 'inset(0 0 0% 0)']]);
    motion.finish();
    expect(screen.getByText('证据详情')).toBeInTheDocument();
    expect(motion.running()).toHaveLength(0);
  });

  it('carries on with the new height when the content arrives half way', () => {
    motion = fakeMotion();
    const { rerender } = render(page(false));
    rerender(page(true, '正在加载…'));
    motion.running()[0].progress = 0.5;
    vi.mocked(Element.prototype.getBoundingClientRect).mockReturnValue({ top: 0, bottom: 200, height: 200 } as DOMRect);
    rerender(page(true));
    expect(clip()).toEqual([['inset(0 0 75% 0)', 'inset(0 0 0% 0)']]);
  });
});
