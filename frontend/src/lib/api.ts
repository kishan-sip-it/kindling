// The only way the UI talks to the API (spec §8): same-origin fetch with the
// session cookie, X-Kindling: 1 on unsafe methods (CSRF, spec §4.1), JSON in
// and out, and one error type, ApiError, carrying the server's error shape.

export type QueryParams = Record<string, string | string[] | number | undefined | null>;

export interface RequestOptions {
  /** Do not call the unauthorized handler on 401 (used by the session probe GET /api/me). */
  quiet401?: boolean;
  signal?: AbortSignal;
}

const GENERIC_MESSAGE = "Something went wrong on our side. Try again. If it keeps happening, quote this id.";
const NETWORK_MESSAGE = "Couldn't reach Kindling. Check your connection and try again.";
// A failed sign-in is a 401 too, but it is not an ended session.
const NO_SESSION_PATHS = ["/api/auth/login"];

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | null;
  readonly requestId: string | null;
  /** Seconds from the Retry-After header (429), else null. */
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    field: string | null = null,
    requestId: string | null = null,
    retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.field = field;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

type Handler = (() => void) | null;
let onUnauthorized: Handler = null;
let onPasswordChange: Handler = null;

/** Called once per 401 response (except sign-in and quiet requests). */
export function setUnauthorizedHandler(fn: Handler): void {
  onUnauthorized = fn;
}

/** Called on 403 password_change_required (spec §6.2.5): the app routes to /change-password. */
export function setPasswordChangeHandler(fn: Handler): void {
  onPasswordChange = fn;
}

export function buildUrl(path: string, params?: QueryParams): string {
  const url = new URL(path, window.location.origin);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== "") url.searchParams.append(key, String(item));
    }
  }
  return url.toString();
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 205) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  if ((response.headers.get("content-type") ?? "").includes("json")) {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
  return text;
}

interface ErrorBody {
  error?: { code?: string; message?: string; field?: string | null };
  request_id?: string;
}

function toApiError(response: Response, body: unknown): ApiError {
  const parsed = (body && typeof body === "object" ? body : {}) as ErrorBody;
  const requestId = parsed.request_id ?? response.headers.get("X-Request-ID");
  const err = parsed.error;
  const retryHeader = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
  const retryAfter = Number.isFinite(retryHeader) && retryHeader >= 0 ? retryHeader : null;
  if (err?.code) {
    return new ApiError(response.status, err.code, err.message ?? GENERIC_MESSAGE, err.field ?? null, requestId, retryAfter);
  }
  // Not our error shape (a proxy page, a crash): never show its text.
  const code = response.status >= 500 ? "internal" : `http_${response.status}`;
  return new ApiError(response.status, code, GENERIC_MESSAGE, null, requestId, retryAfter);
}

async function request<T>(method: string, path: string, body?: unknown, params?: QueryParams, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET" && method !== "HEAD") headers["X-Kindling"] = "1";
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(buildUrl(path, params), {
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "network", NETWORK_MESSAGE);
  }

  const data = await readBody(response);
  if (response.ok) return data as T;

  const error = toApiError(response, data);
  if (response.status === 401 && !opts.quiet401 && !NO_SESSION_PATHS.includes(path)) onUnauthorized?.();
  if (response.status === 403 && error.code === "password_change_required") onPasswordChange?.();
  throw error;
}

export const api = {
  get: <T>(path: string, params?: QueryParams, opts?: RequestOptions) => request<T>("GET", path, undefined, params, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>("POST", path, body, undefined, opts),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>("PATCH", path, body, undefined, opts),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>("PUT", path, body, undefined, opts),
  del: <T>(path: string, opts?: RequestOptions) => request<T>("DELETE", path, undefined, undefined, opts),
};
