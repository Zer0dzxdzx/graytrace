import { expect, it } from 'vitest';
import { SAMPLE } from '../components/RelationGraph/fixtures';
import { rankFindings } from './rank';

it('puts the higher level first even when its confidence is lower', () => {
  expect(rankFindings(SAMPLE.riskFindings).map((finding) => finding.id)).toEqual(['rf-2', 'rf-1']);
});
