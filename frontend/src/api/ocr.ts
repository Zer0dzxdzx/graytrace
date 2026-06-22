import type {
  ApiResponse,
  RawIntelImportRequest,
} from '../../../contracts/generated/types';

export interface OcrImagePayloadResult {
  payload: RawIntelImportRequest[];
  fileName: string;
  contentLength: number;
  ocrMode: string;
  warnings: string[];
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

function readErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.detail === 'string') {
      return record.detail;
    }
    const error = record.error;
    if (error && typeof error === 'object') {
      const message = (error as Record<string, unknown>).message;
      if (typeof message === 'string') {
        return message;
      }
    }
  }
  return fallback;
}

export async function uploadOcrImage(file: File): Promise<OcrImagePayloadResult> {
  const formData = new FormData();
  formData.append('image', file);

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/ocr/image`, {
      method: 'POST',
      body: formData,
    });
  } catch (err: unknown) {
    console.error('uploadOcrImage network error:', err);
    throw new Error('OCR 上传失败，请检查网络连接后重试');
  }

  if (!response.ok) {
    let message = `OCR 上传失败（${response.status}）`;
    try {
      message = readErrorMessage(await response.json(), message);
    } catch {
      // response body not JSON, use default message
    }
    throw new Error(message);
  }

  let env: ApiResponse<OcrImagePayloadResult>;
  try {
    env = await response.json();
  } catch (err: unknown) {
    console.error('uploadOcrImage JSON parse error:', err);
    throw new Error('OCR 结果解析失败，请稍后重试');
  }

  if (!env.ok) {
    throw new Error(readErrorMessage(env, 'OCR 上传失败，请稍后重试'));
  }
  return env.data;
}
