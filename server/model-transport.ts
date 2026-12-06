import {
  notifyModelObserver,
  type ModelRequestObserver,
} from "./model-observer.ts";

export function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? { ...value } : {};
}

export function jsonItems(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export const modelChoices = (response: unknown) =>
  jsonItems(jsonRecord(response).choices);

export function modelText(choice: unknown) {
  const { content } = jsonRecord(jsonRecord(choice).message);
  return typeof content === "string" ? content : undefined;
}

interface ModelRequest {
  url: string;
  model: string;
  body: unknown;
  options: Pick<RequestInit, "headers" | "signal" | "redirect">;
  observer?: ModelRequestObserver;
  httpError: (status: number) => string;
  networkError?: string;
}

const requestIdHeaders = [
  "x-request-id",
  "request-id",
  "x-nvidia-request-id",
  "x-openai-request-id",
];

export async function fetchModelJSON(
  fetcher: typeof fetch,
  {
    url,
    model,
    body,
    options,
    observer,
    httpError,
    networkError,
  }: ModelRequest,
): Promise<unknown> {
  const reportError = (error: unknown) =>
    notifyModelObserver(() =>
      observer?.onError?.(
        error instanceof Error ? error.message : String(error),
        Date.now(),
      ),
    );
  await notifyModelObserver(() =>
    observer?.onRequest?.({ url, model, body, at: Date.now() }),
  );
  let response: Response;
  try {
    response = await fetcher(url, {
      ...options,
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch (error) {
    await reportError(error);
    throw networkError ? new Error(networkError) : error;
  }
  const { status } = response;
  const requestId = requestIdHeaders
    .map((name) => response.headers.get(name))
    .find((value): value is string => !!value);
  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    await notifyModelObserver(() =>
      observer?.onResponse?.({ status, requestId, errorBody, at: Date.now() }),
    );
    throw new Error(httpError(status));
  }
  try {
    const result: unknown = await response.json();
    const { choices, id, model, usage } = jsonRecord(result);
    const { finish_reason } = jsonRecord(jsonItems(choices)[0]);
    const { prompt_tokens, completion_tokens } = jsonRecord(usage);
    await notifyModelObserver(() =>
      observer?.onResponse?.({
        status,
        requestId,
        returnedModel: typeof model === "string" ? model : undefined,
        responseId: typeof id === "string" ? id : undefined,
        finishReason:
          typeof finish_reason === "string" ? finish_reason : undefined,
        usage,
        promptTokens:
          typeof prompt_tokens === "number" ? prompt_tokens : undefined,
        completionTokens:
          typeof completion_tokens === "number" ? completion_tokens : undefined,
        body: result,
        at: Date.now(),
      }),
    );
    return result;
  } catch (error) {
    await reportError(error);
    throw error;
  }
}
