export type HttpStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 502 | 503;

export class HttpError extends Error {
  readonly status: HttpStatus;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: HttpStatus, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function readJsonBody<T>(req: Request, maxBytes = 32 * 1024): Promise<T> {
  const contentLength = req.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new HttpError(413, 'payload_too_large', 'Request payload is too large.');
  }
  const text = await req.text();
  if (text.length > maxBytes) {
    throw new HttpError(413, 'payload_too_large', 'Request payload is too large.');
  }
  if (!text.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body must be valid JSON.');
  }
}
