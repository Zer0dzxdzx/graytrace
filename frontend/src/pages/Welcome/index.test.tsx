import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const mockTimeline = {
  to: vi.fn().mockReturnThis(),
  from: vi.fn().mockReturnThis(),
  call: vi.fn((cb: () => void) => {
    if (cb) cb();
    return mockTimeline;
  }),
  set: vi.fn().mockReturnThis(),
};

vi.mock('gsap', () => ({
  default: {
    registerPlugin: vi.fn(),
    to: vi.fn(),
    set: vi.fn(),
    fromTo: vi.fn(),
    from: vi.fn(),
    timeline: vi.fn(() => mockTimeline),
    utils: {
      toArray: vi.fn(() => []),
    },
  },
}));

vi.mock('gsap/ScrollTrigger', () => ({
  ScrollTrigger: {
    create: vi.fn(),
  },
}));

vi.mock('@gsap/react', () => ({
  useGSAP: (fn: () => void) => {
    fn();
  },
}));

import WelcomePage from './index';

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="current-path" data-path={location.pathname} />;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <WelcomePage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe('WelcomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders hero title and subtitle', () => {
    renderPage();

    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toBeInTheDocument();
    // title uses &nbsp; for spaces in typewriter
    expect(h1.textContent).toBe('你好，我是 GrayTrace');

    const subtitle = document.querySelector('.welcome-hero__subtitle');
    expect(subtitle).toBeInTheDocument();
    expect(subtitle!.textContent).toBe('黑灰产情报研判智能体');
  });

  it('renders product mark and brand lockup in the top-left nav', () => {
    renderPage();

    expect(screen.getByAltText('GrayTrace 图标')).toBeInTheDocument();
    expect(document.querySelector('.welcome-nav__name')).toHaveTextContent('GrayTrace');
    expect(screen.getByText('黑灰产情报 Agent')).toBeInTheDocument();
  });

  it('renders correct stats numbers matching contracts before scroll animation', () => {
    renderPage();

    const nums = document.querySelectorAll('.stat-item__num');
    expect(nums[0]).toHaveTextContent('5');
    expect(nums[1]).toHaveTextContent('4');
    expect(nums[2]).toHaveTextContent('100%');
    expect(nums[0].getAttribute('data-target')).toBe('5');
    expect(nums[1].getAttribute('data-target')).toBe('4');
    expect(nums[2].getAttribute('data-target')).toBe('100');
    expect(nums[2].getAttribute('data-suffix')).toBe('%');
    expect(screen.getByText('风险类别')).toBeInTheDocument();
    expect(screen.getByText('Pipeline Agents')).toBeInTheDocument();
    expect(screen.getByText('证据支撑')).toBeInTheDocument();
  });

  it('CTA button navigates to /import on click', () => {
    renderPage();

    fireEvent.click(screen.getByText('进入系统'));
    expect(screen.getByTestId('current-path')).toHaveAttribute('data-path', '/import');
  });
});
