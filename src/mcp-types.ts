import { z } from "zod";

export const mcpToolName = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/);
export const mcpGrantSchema = z
  .object({
    serverId: z.string().min(1).max(100),
    revision: z.string().min(1).max(100),
    toolNames: z.array(mcpToolName).min(1).max(40),
  })
  .strict();
export type McpGrant = z.infer<typeof mcpGrantSchema>;
export type McpKind = "arxiv" | "huggingface" | "custom";
export type McpAuth = "none" | "token" | "oauth";
export interface McpTool {
  name: string;
  description: string;
  inputSchema: { type: "object"; [key: string]: unknown };
}
export interface McpPublicConnection {
  id: string;
  name: string;
  kind: McpKind;
  endpoint: string;
  auth: McpAuth;
  hasCredential: boolean;
  clientId?: string;
  tested: boolean;
  revision: string;
  tools: McpTool[];
  permittedTools: string[];
}
export interface McpScopedTool extends McpTool {
  serverId: string;
  serverName: string;
  revision: string;
}
export interface McpEvidenceItem {
  level: "lead" | "metadata" | "abstract" | "full-text";
  title: string;
  uri: string;
  url?: string;
  revision?: string;
  entityId?: string;
  hubMetadata?: {
    license?: string[];
    languages?: string[];
    parameterCount?: number;
    paperIds?: string[];
    benchmarkResults?: {
      benchmark: string;
      language: string;
      split: string;
      metric: string;
      value: number;
    }[];
  };
  text: string;
  retrievedAt: number;
}
export interface McpResearchResult {
  items: McpEvidenceItem[];
}
