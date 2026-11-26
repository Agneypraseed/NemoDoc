import type { CallToolResult } from "@modelcontextprotocol/client";
import { createHash } from "node:crypto";
import { z } from "zod";
import type {
  McpEvidenceItem,
  McpResearchResult,
} from "../../src/mcp-types.ts";
import { requirePublicHttps } from "./network.ts";

const record = z.object({
  title: z.string().trim().min(1).max(300),
  uri: z.string().optional(),
  url: z.string().optional(),
  text: z.string().optional(),
  excerpt: z.string().optional(),
  revision: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\x00-\x1f\x7f]+$/)
    .optional(),
  level: z
    .enum(["lead", "metadata", "abstract", "full-text"])
    .default("metadata"),
});
const limit = 10;
const sensitiveKey =
  /token|secret|credential|signature|password|api[_-]?key|^key$|^auth$|^code$|^sig$/i;

function safeURI(raw: string | undefined) {
  if (!raw || raw.length > 2048 || /[\x00-\x20\x7f\\]/.test(raw)) return;
  const u = URL.parse(raw);
  if (
    !u ||
    u.username ||
    u.password ||
    /^(?:http|file|data|javascript|blob|ftp|mailto):$/.test(u.protocol) ||
    [
      ...u.searchParams.keys(),
      ...new URLSearchParams(u.hash.slice(1)).keys(),
    ].some((key) => sensitiveKey.test(key))
  )
    return;
  if (u.protocol === "https:") {
    try {
      const address = new URL(u);
      address.hash = "";
      requirePublicHttps(address.href);
    } catch {
      return;
    }
  }
  return u.href;
}

function opensRecord(tool: string) {
  const words = tool
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return (
    words.some((word) =>
      ["get", "read", "open", "fetch", "retrieve", "download"].includes(word),
    ) &&
    !words.some((word) =>
      [
        "search",
        "list",
        "query",
        "browse",
        "lookup",
        "find",
        "discover",
        "suggest",
        "results",
      ].includes(word),
    )
  );
}

function snapshot(text: string) {
  return "sha256:" + createHash("sha256").update(text).digest("hex");
}

function recordList(value: unknown): unknown[] | undefined {
  if (
    value &&
    typeof value === "object" &&
    "items" in value &&
    Array.isArray(value.items)
  )
    return value.items;
}

function unclassifiedData(value: unknown) {
  // Keep unknown catalog data usable for follow-up searches without exposing
  // credential fields or unsafe links in a serialized copy of the response.
  return JSON.stringify(value, (key, entry: unknown) => {
    if (sensitiveKey.test(key)) return "[redacted]";
    if (
      typeof entry === "string" &&
      /^[a-z][a-z0-9+.-]*:/i.test(entry) &&
      !safeURI(entry)
    )
      return "[link omitted]";
    return entry;
  });
}

export function customEvidence(
  result: CallToolResult,
  server: { id: string; name: string },
  tool: string,
): McpResearchResult {
  const items: McpEvidenceItem[] = [];
  const retrievedAt = Date.now();
  let sourceCount = 0;
  function lead(text: string) {
    items.push({
      level: "lead",
      uri: "mcp:" + server.id + "/" + tool,
      title: server.name + " · " + tool,
      text: text.slice(0, 2000),
      retrievedAt,
    });
  }
  function addRecords(rows: unknown[]) {
    sourceCount += rows.length;
    for (const row of rows.slice(0, limit - items.length)) {
      const parsed = record.safeParse(row);
      if (parsed.success) {
        const r = parsed.data;
        const uri = safeURI(r.uri ?? r.url);
        const url = r.url === undefined ? undefined : safeURI(r.url);
        const text = r.text?.trim() ? r.text : r.excerpt;
        if (
          uri &&
          (r.url === undefined || url?.startsWith("https:")) &&
          text?.trim()
        ) {
          items.push({
            level: r.level,
            title: r.title,
            uri,
            url: uri.startsWith("https:") ? uri : url,
            revision: r.revision ?? snapshot(text),
            text: text.slice(0, 9000),
            retrievedAt,
          });
          continue;
        }
      }
      lead(
        "The catalog returned a record without a usable source identity or excerpt.",
      );
    }
  }

  const structuredRows = recordList(result.structuredContent);
  if (structuredRows) addRecords(structuredRows);
  for (const block of result.content.slice(0, limit)) {
    if (items.length === limit) break;
    if (block.type === "resource" && "text" in block.resource) {
      sourceCount++;
      const { text, mimeType } = block.resource;
      const uri = safeURI(block.resource.uri);
      if (uri && text.trim())
        items.push({
          level: /json|xml|csv/i.test(mimeType ?? "")
            ? "metadata"
            : "full-text",
          uri,
          url: uri.startsWith("https:") ? uri : undefined,
          title: (tool + " · " + uri).slice(0, 300),
          revision: snapshot(text),
          text: text.slice(0, 9000),
          retrievedAt,
        });
    } else if (block.type === "resource_link") {
      const uri = safeURI(block.uri);
      if (uri)
        items.push({
          level: "lead",
          uri,
          url: uri.startsWith("https:") ? uri : undefined,
          title: block.name.slice(0, 300),
          text: (block.description ?? block.name).slice(0, 1000),
          retrievedAt,
        });
    } else if (block.type === "text" && block.text.trim()) {
      const text = block.text.trimStart();
      if (text.startsWith("{") || text.startsWith("[")) {
        try {
          const data: unknown = JSON.parse(text);
          const rows = recordList(data);
          if (rows) {
            // Prefer the server's structuredContent over its serialized compatibility copy.
            if (!structuredRows) addRecords(rows);
          } else lead(unclassifiedData(data));
          continue;
        } catch {
          /* Ordinary text can also start with a brace. */
        }
      }
      lead(block.text);
    }
  }
  if (!items.length && result.structuredContent && !structuredRows)
    lead(unclassifiedData(result.structuredContent));
  const opened =
    opensRecord(tool) &&
    sourceCount === 1 &&
    result.content.length <= limit &&
    items.length < limit;
  for (const item of items) {
    if (!opened || item.level === "lead") {
      item.level = "lead";
      delete item.revision;
      item.text = item.text.slice(0, 2000);
    }
  }
  return { items };
}
