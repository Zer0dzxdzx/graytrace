import { describe, it, expect, vi, beforeEach } from 'vitest';
import { uploadOcrImage } from './ocr';
import type { ApiResponse } from '../../../contracts/generated/types';
import type { OcrImagePayloadResult } from './ocr';

function mockOkResponse<T>(data: T): ApiResponse<T> {
  return { ok: true as const, data, error: null };
}

const mockResult: OcrImagePayloadResult = {
  fileName: 'shot.png',
  contentLength: 12,
  ocrMode: 'chi_sim+eng-psm6',
  warnings: [],
  payload: [
    {
      content: '截图文字：联系 **** 进群',
      sourceType: 'desensitized',
      createdAt: '2026-06-09T00:00:00Z',
    },
  ],
};

describe('uploadOcrImage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('posts image as FormData and returns masked payload', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(mockResult)),
    } as Response);
    const file = new File(['image-bytes'], 'shot.png', { type: 'image/png' });

    const data = await uploadOcrImage(file);

    expect(data).toEqual(mockResult);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/ocr/image');
    expect(init!.method).toBe('POST');
    expect(init!.headers).toBeUndefined();
    expect(init!.body).toBeInstanceOf(FormData);
    expect((init!.body as FormData).get('image')).toBe(file);
  });

  it('throws backend detail on OCR HTTP error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 413,
      json: () => Promise.resolve({ detail: '图片文件不能超过 5MB' }),
    } as Response);
    const file = new File(['image-bytes'], 'large.png', { type: 'image/png' });

    await expect(uploadOcrImage(file)).rejects.toThrow('图片文件不能超过 5MB');
  });

  it('throws Chinese message on network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('NetworkError'));
    const file = new File(['image-bytes'], 'shot.png', { type: 'image/png' });

    await expect(uploadOcrImage(file)).rejects.toThrow('OCR 上传失败，请检查网络连接后重试');
  });
});
