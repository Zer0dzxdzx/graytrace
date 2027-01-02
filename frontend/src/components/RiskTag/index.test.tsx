import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import RiskTag from './index';

it('is red only for high risk', () => {
  render(
    <>
      <RiskTag level="high" />
      <RiskTag level="medium" />
      <RiskTag level="low" />
    </>,
  );
  expect(screen.getByText('高危')).toHaveClass('ui-tag', 'ui-tag--high');
  expect(screen.getByText('中危').className).toBe('ui-tag');
  expect(screen.getByText('低危').className).toBe('ui-tag');
});

it('writes medium and low without a frame in lists', () => {
  render(
    <>
      <RiskTag isInRow level="high" />
      <RiskTag isInRow level="medium" />
    </>,
  );
  expect(screen.getByText('高危')).toHaveClass('ui-tag--high');
  expect(screen.getByText('中危')).not.toHaveClass('ui-tag');
});
