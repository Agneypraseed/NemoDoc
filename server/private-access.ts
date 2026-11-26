import type { IncomingHttpHeaders } from "node:http";

// Both the production API and Vite's development proxy check the actual peer.
// A proxy's connection to the API is local even when its browser client is not.
export function privateRequestIsLocal(req: {
  headers: IncomingHttpHeaders;
  socket: { remoteAddress?: string };
}) {
  const host = URL.parse("http://" + req.headers.host);
  const origin = req.headers.origin ? URL.parse(req.headers.origin) : undefined;
  return (
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    ) &&
    !!host &&
    ["localhost", "127.0.0.1", "[::1]"].includes(host.hostname) &&
    (!req.headers.origin ||
      (!!origin &&
        ["http:", "https:"].includes(origin.protocol) &&
        origin.host === host.host)) &&
    !Object.keys(req.headers).some(
      (name) =>
        name === "forwarded" ||
        name === "via" ||
        name === "x-real-ip" ||
        name.startsWith("x-forwarded-"),
    ) &&
    req.headers["sec-fetch-site"] !== "cross-site"
  );
}
