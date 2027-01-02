import { expect, it } from 'vitest';
import { DRAFT_ID, isAt, routes } from './routes';

it('builds every address of the workbench', () => {
  expect(routes.work('c1')).toBe('/cases/c1');
  expect(routes.work('c1', { m: 3 })).toBe('/cases/c1?m=3');
  expect(routes.work('c1', { m: 3, view: 'list' })).toBe('/cases/c1?m=3&view=list');
  expect(routes.actions(DRAFT_ID)).toBe('/cases/draft/actions');
  expect(routes.report('c1')).toBe('/cases/c1/report');
  expect(routes.report('c1', 'section-003')).toBe('/cases/c1/report#section-003');
  expect(routes.sources()).toBe('/sources');
  expect(routes.sources('2026-06-07')).toBe('/sources?date=2026-06-07');
});

it('knows the page it is on, with or without a slash at the end', () => {
  expect(isAt(routes.work('c1'), '/cases/c1')).toBe(true);
  expect(isAt(routes.work('c1'), '/cases/c1/')).toBe(true);
  expect(isAt(routes.work('c1'), '/cases/c1/actions')).toBe(false);
  expect(isAt(routes.work('c1'), '/cases/c12')).toBe(false);
});

it('keeps an odd case id inside one path segment', () => {
  expect(routes.work('a/b?c')).toBe('/cases/a%2Fb%3Fc');
});
