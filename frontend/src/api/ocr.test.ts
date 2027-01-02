import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadOcrMessages, type OcrMessagesResult } from './ocr';

const RESULT: OcrMessagesResult = {
  messages: [
    {
      index: 0,
      text: '加 ****kfmt',
      parts: [{ kind: 'masked', text: '****kfmt', other: null }],
      hide: [],
      read: [],
    },
  ],
  ocrMode: 'chi_sim-psm6+11',
  warnings: [],
};

const done = () => Response.json({ ok: true, data: RESULT, error: null });
const refused = (status: number, detail: string) => Response.json({ detail }, { status });
const busy = () => refused(429, 'OCR 正在处理其他图片，请稍后重试');

describe('uploadOcrMessages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('posts the pages as FormData, with the cookie, and returns the messages', async () => {
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(done());
    await expect(uploadOcrMessages(Uint8Array.of(1, 2, 3))).resolves.toEqual(RESULT);
    const [url, init] = send.mock.calls[0];
    expect(url).toBe('/api/ocr/messages');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(init!.headers).toBeUndefined();
    const file = (init!.body as FormData).get('image') as File;
    expect([file.type, file.size]).toEqual(['image/tiff', 3]);
  });

  it('passes on what the server said, with the status, so a missing program can be told apart', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(refused(503, '服务器 OCR 组件不可用'));
    await expect(uploadOcrMessages(Uint8Array.of(1))).rejects.toMatchObject({
      message: '服务器 OCR 组件不可用',
      status: 503,
    });
  });

  it('says in Chinese that the network is down', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(uploadOcrMessages(Uint8Array.of(1))).rejects.toThrow(
      '网络请求失败，请检查网络连接后重试',
    );
  });

  it('服务器正忙时过两秒再试，不用人再点一次', async () => {
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(done());
    const pending = uploadOcrMessages(Uint8Array.of(1));
    await vi.advanceTimersByTimeAsync(1900);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    await expect(pending).resolves.toEqual(RESULT);
  });

  it('一直忙就停下来告诉人，不会没完没了', async () => {
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => busy());
    const pending = expect(uploadOcrMessages(Uint8Array.of(1))).rejects.toThrow('请稍后重试');
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    expect(send).toHaveBeenCalledTimes(6);
  });
});
