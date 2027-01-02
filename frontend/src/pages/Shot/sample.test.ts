import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { OcrMessagesResult } from '../../api/ocr';

it('ships a recorded answer that holds no full number and one real doubt with another reading', () => {
  const { messages }: OcrMessagesResult = JSON.parse(
    readFileSync('public/sample/chat.json', 'utf8'),
  );
  const written = JSON.stringify(messages);
  for (const account of ['demo7788', '13800001234']) expect(written).not.toContain(account);
  expect(
    messages.flatMap(({ parts }) => parts.filter(({ kind, other }) => kind === 'doubt' && other)),
  ).toHaveLength(1);
  // 两个号都要有地方可以涂黑
  expect(messages.filter(({ hide }) => hide.length > 0)).toHaveLength(2);
});
