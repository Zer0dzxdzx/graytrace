import { ApiError, request } from './request';

/** text 照常显示；doubt 可能认错，other 是另一种读法；masked 是遮掉的号码 */
export interface OcrTextPart {
  kind: 'text' | 'doubt' | 'masked';
  text: string;
  other: string | null;
}

/** 坐标按上传的第 page 页算，从 1 数起 */
export interface OcrPageBox {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrMessage {
  index: number;
  text: string;
  parts: OcrTextPart[];
  hide: OcrPageBox[];
  read: OcrPageBox[];
}

export interface OcrMessagesResult {
  messages: OcrMessage[];
  ocrMode: string;
  warnings: string[];
}

/** 服务器一次只认一张图，正忙时回 429。隔两秒再问，问够几次还忙就告诉人 */
const BUSY_STATUS = 429;
const BUSY_WAIT_MS = 2000;
const BUSY_RETRIES = 5;

/** tiff：一条消息一页，先全部小字号，再全部大字号 */
export async function uploadOcrMessages(tiff: Uint8Array): Promise<OcrMessagesResult> {
  const body = new FormData();
  body.append('image', new File([tiff], 'messages.tif', { type: 'image/tiff' }));
  for (let attempt = 0; ; attempt++) {
    try {
      return await request<OcrMessagesResult>('认字', '/api/ocr/messages', {
        method: 'POST',
        body,
      });
    } catch (error) {
      const isBusy = error instanceof ApiError && error.status === BUSY_STATUS;
      if (!isBusy || attempt === BUSY_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
    }
  }
}
