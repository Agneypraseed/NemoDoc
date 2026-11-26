import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent } from "undici";
import { publicAddress } from "../workspace/web-research.ts";

export function requirePublicHttps(value: string) {
  const url = URL.parse(value);
  const host = url?.hostname.replace(/^\[|\]$/g, "") ?? "";
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    (!isIP(host) &&
      (!host.includes(".") ||
        /(?:^|\.)(?:localhost|local|internal)\.?$/i.test(host))) ||
    (isIP(host) && !publicAddress(host))
  )
    throw new Error("Use a public HTTPS address without embedded credentials.");
  return url;
}

// Validate the exact DNS addresses used for each socket, including reconnects.
const dispatcher = new Agent({
  maxResponseSize: 2_000_000,
  connect: {
    lookup(hostname, options, callback) {
      void lookup(hostname, { all: true })
        .then((addresses) => {
          const compatible = addresses.filter(
            (a) => !options.family || a.family === options.family,
          );
          if (
            !compatible.length ||
            addresses.some((a) => !publicAddress(a.address))
          )
            throw new Error(
              "MCP connections require a public network address.",
            );
          if (options.all) callback(null, compatible);
          else callback(null, compatible[0].address, compatible[0].family);
        })
        .catch((error: Error) => callback(error, "", 0));
    },
  },
});

export class McpHttpError extends Error {
  constructor(readonly status: number) {
    super(
      status === 401 || status === 403
        ? "MCP authentication was rejected. Check the token or sign in again."
        : status === 429
          ? "MCP provider rate limit reached. Try again later."
          : "MCP server returned HTTP " + status + ".",
    );
  }
}
export function mcpFetch(
  fetcher: typeof fetch,
  signal: AbortSignal,
  onStatus?: (status: number) => void,
): typeof fetch {
  return async (input, init) => {
    const url = requirePublicHttps(
      input instanceof Request ? input.url : String(input),
    );
    const signals = [signal, AbortSignal.timeout(30_000)];
    if (init?.signal) signals.push(init.signal);
    const response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.any(signals),
      dispatcher,
    } as RequestInit);
    onStatus?.(response.status);
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new Error(
        "The MCP endpoint redirected the request. Configure its final HTTPS address.",
      );
    }
    // Also bound decoded bytes, including compressed and event-stream responses.
    if (!response.body) return response;
    let bytes = 0;
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          if (bytes > 2_000_000)
            throw new Error("The MCP response exceeds the size limit.");
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(body, {
      status: response.status,
      headers: response.headers,
      statusText: response.statusText,
    });
  };
}
