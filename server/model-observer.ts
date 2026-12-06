import type { TraceSpanHandle } from "./trace-store.ts";

export interface ModelRequestDetails {
  url: string;
  model: string;
  body: unknown;
  at: number;
}

export interface ModelResponseDetails {
  status: number;
  requestId?: string;
  returnedModel?: string;
  responseId?: string;
  finishReason?: string;
  usage?: unknown;
  promptTokens?: number;
  completionTokens?: number;
  body?: unknown;
  errorBody?: string;
  at: number;
}

export interface ModelRequestObserver {
  onRequest?(details: ModelRequestDetails): unknown | Promise<unknown>;
  onResponse?(details: ModelResponseDetails): unknown | Promise<unknown>;
  onError?(error: string, at: number): unknown | Promise<unknown>;
}

export function traceModelObserver(
  span: Pick<TraceSpanHandle, "event"> | undefined,
  onReturnedModel?: (model: string | undefined) => void,
): ModelRequestObserver | undefined {
  if (!span) return;
  return {
    onRequest: ({ url, model, body, at }) =>
      span.event("model.request", {
        url,
        model,
        configuredModel: model,
        request: body,
        requestedAt: at,
      }),
    onResponse: ({ status, body, at, ...response }) => {
      onReturnedModel?.(response.returnedModel);
      return span.event("model.response", {
        ...response,
        httpStatus: status,
        response: body,
        at,
      });
    },
    onError: (error) => span.event("model.error", { error }),
  };
}

export async function notifyModelObserver(
  callback: (() => unknown | Promise<unknown>) | undefined,
) {
  try {
    await callback?.();
  } catch {
    // Observability failure is recorded by the trace spool and must not hide
    // the result of a provider request.
  }
}
