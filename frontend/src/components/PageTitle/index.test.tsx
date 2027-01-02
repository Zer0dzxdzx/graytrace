import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { render as renderBare, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PageTitle from './index';

const render = (page: ReactNode) => renderBare(page, { wrapper: MemoryRouter });

it('writes the numbers beside the title, in red only where asked, and leaves out the zeros', () => {
  render(
    <PageTitle
      title="学习群引流"
      facts={[
        { n: 6, unit: '条材料' },
        { n: 0, unit: '条误报' },
        { n: 1, unit: '条高危', isRed: true },
      ]}
    />,
  );
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^学习群引流$/);
  expect(screen.getByText('条材料')).toHaveTextContent('6条材料');
  expect(screen.queryByText('条误报')).toBeNull();
  expect(screen.getByText('条高危')).toHaveClass('is-red');
  expect(screen.queryByText('已结案')).toBeNull();
});

it('draws no empty box when every number is zero', () => {
  const { container } = render(<PageTitle title="空" facts={[{ n: 0, unit: '条材料' }]} />);
  expect(container.querySelector('.ui-facts')).toBeNull();
});

it('marks a closed case with the time once the server has given one', () => {
  const closedAt = new Date(2026, 4, 21, 9, 5).toISOString();
  const { rerender } = render(<PageTitle title="学习群引流" closedAt={null} />);
  expect(screen.getByText('已结案')).toHaveTextContent(/^已结案$/);
  rerender(<PageTitle title="学习群引流" closedAt={closedAt} />);
  expect(screen.getByText('5 月 21 日 09:05')).toBeInTheDocument();
});
