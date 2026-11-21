import {
  jsonRequestBody,
  sourceRequestBody,
  type SourceRequest,
} from "./request-body";

export async function apiJSON<T>(
  url: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return requestJSON(url, jsonRequestBody(body), signal);
}

export async function apiSourceJSON<T>(
  url: string,
  body: SourceRequest,
  signal?: AbortSignal,
): Promise<T> {
  return requestJSON(url, sourceRequestBody(body), signal);
}

async function requestJSON<T>(
  url: string,
  body?: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body,
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.error || "The request failed. Please try again.");
  return data as T;
}
