// Typed fetch layer over the FastAPI backend. By default the base is the relative "/api"
// prefix (dev: Vite proxies /api → :8001; prod behind a single origin). Static hosts whose
// API lives on another origin set VITE_API_BASE_URL (e.g. https://api.example.com).
import { supabase } from "@/lib/supabase";

/** Absolute-or-relative URL for an API path (path given without the "/api" prefix). */
export function apiUrl(path: string): string {
  const origin = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
  return `${origin}/api${path}`;
}

/**
 * Absolute URL for an in-app path, including the deploy base path (e.g. /digicon/ on
 * GitHub Pages). Use it for links that leave the router: share URLs, Stripe return URLs,
 * Supabase email redirects.
 */
export function appUrl(path: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const joined = `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
  return new URL(joined, window.location.origin).href;
}

/** FastAPI puts a human-readable reason in `detail` when it is a plain string. */
function detailMessage(body: unknown): string | null {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(detailMessage(body) ?? `request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

type JsonBody = unknown;

export type RequestOptions = {
  /** Abort the request after this many milliseconds (rejects with a TimeoutError). */
  timeoutMs?: number;
};

async function request<T>(
  method: string,
  path: string,
  body?: JsonBody,
  options: RequestOptions = {},
): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers = new Headers();
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new ApiError(res.status, errBody);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const apiGet = <T>(path: string, options?: RequestOptions) =>
  request<T>("GET", path, undefined, options);
export const apiPost = <T>(path: string, body?: JsonBody) => request<T>("POST", path, body ?? null);
export const apiPut = <T>(path: string, body?: JsonBody) => request<T>("PUT", path, body ?? null);
export const apiPatch = <T>(path: string, body?: JsonBody) => request<T>("PATCH", path, body ?? null);
export const apiDelete = <T>(path: string) => request<T>("DELETE", path);
