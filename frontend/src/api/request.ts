import type { ApiResponse } from '../../../contracts/generated/types';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

/** message 直接给人看。status 是 HTTP 状态码，0 表示没连上服务器。 */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** 服务器写给人看的那句话。框架自带的英文说明（比如 Not Found）不算。 */
function saidByServer(body: unknown): string | null {
  const { detail, error } = (body ?? {}) as {
    detail?: unknown;
    error?: { message?: unknown } | null;
  };
  const text = typeof detail === 'string' ? detail : error?.message;
  return typeof text === 'string' && /[\u4e00-\u9fff]/.test(text) ? text : null;
}

async function readBody<T>(response: Response): Promise<ApiResponse<T> | null> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** 请求后端，拆掉信封，只返回 data。name 写在报错里：「案件请求失败（500）」。 */
export async function request<T>(name: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    // 访客的 cookie 跨端口也要带上，案件才认得出是谁的
    response = await fetch(`${BASE_URL}${path}`, { ...init, credentials: 'include' });
  } catch {
    throw new ApiError('网络请求失败，请检查网络连接后重试', 0);
  }

  const body = await readBody<T>(response);
  if (!response.ok) {
    throw new ApiError(
      saidByServer(body) ?? `${name}请求失败（${response.status}）`,
      response.status,
    );
  }
  if (!body) throw new ApiError(`${name}结果解析失败，请稍后重试`, response.status);
  if (!body.ok)
    throw new ApiError(saidByServer(body) ?? `${name}请求失败，请稍后重试`, response.status);
  return body.data;
}

/** 带 JSON 的请求。 */
export function withJson(method: 'POST' | 'PATCH', data: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
}
