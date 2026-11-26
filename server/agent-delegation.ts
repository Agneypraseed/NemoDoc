import { SPECIALIST_SYSTEM_RULES } from "../src/agent-prompts.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  runNotebookAgent,
  type AgentToolCall,
  type AgentToolDefinition,
  type ChatMessage,
} from "./agent-runner.ts";
import type { AgentDelegate, AgentRun, AgentTask } from "../src/agent-types.ts";
import type { TraceHandle, TraceSpanHandle } from "./trace-store.ts";
import { ToolAccessError } from "./agent-files.ts";
import {
  citationIssues,
  citationReferences,
  normalizeCitations,
} from "../src/lib/citations.ts";

export const delegationLimits = {
  agents: 4,
  batch: 3,
  calls: 6,
  mainCalls: 10,
  totalCalls: 34,
  tools: 40,
} as const;
export const delegationInput = z
  .object({
    agents: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(80),
            kind: z.enum(["researcher", "web_researcher"]),
            instructions: z.string().trim().min(1).max(3000),
          })
          .strict(),
      )
      .min(1)
      .max(delegationLimits.batch),
  })
  .strict();

export interface DelegatedExecution {
  agent: AgentDelegate;
  span?: TraceSpanHandle;
  tools: AgentToolDefinition[];
  retrieval: {
    searches: number;
    candidates: number;
    reads: number;
    failures: number;
  };
}

/** Specialists are ordinary SDK agents exposed to the main agent as a bounded tool. */
export async function delegateAgents(
  input: z.infer<typeof delegationInput>,
  context: {
    task: AgentTask;
    run: AgentRun;
    tools: AgentToolDefinition[];
    sources: { id: string; name: string; pages: number }[];
    files: unknown[];
    signal: AbortSignal;
    trace?: TraceHandle;
    parentSpanId?: string;
    check: () => void;
    persist: () => void;
    request: (
      messages: ChatMessage[],
      tools: AgentToolDefinition[],
      execution: DelegatedExecution,
      finalTurn: boolean,
    ) => Promise<unknown>;
    executeTool: (
      call: AgentToolCall,
      execution: DelegatedExecution,
    ) => Promise<unknown>;
  },
) {
  context.check();
  if (!context.task.allowDelegation)
    throw new ToolAccessError(
      "Specialist agents were not enabled for this task.",
    );
  if (
    (context.run.agents?.length ?? 0) + input.agents.length >
    delegationLimits.agents
  )
    throw new ToolAccessError(
      "This run can use at most four specialist agents.",
    );
  if (
    input.agents.some((agent) => agent.kind === "web_researcher") &&
    !context.task.allowWeb &&
    !context.task.mcpSources?.length
  )
    throw new ToolAccessError("Web research was not enabled for this task.");
  if (
    input.agents.some((agent) => agent.kind === "researcher") &&
    !context.sources.length &&
    !context.files.length &&
    !context.task.mcpSources?.length
  )
    throw new ToolAccessError(
      "A notebook researcher needs a selected source or file. Use a web researcher for public web tasks.",
    );

  // Reserve the whole batch before starting work so concurrent calls cannot exceed the cap.
  const agents = input.agents.map((assignment): AgentDelegate => ({
    id: randomUUID(),
    name: assignment.name,
    kind: assignment.kind,
    assignment: assignment.instructions,
    instructions:
      (assignment.kind === "web_researcher"
        ? context.task.agentInstructions?.webResearcher
        : context.task.agentInstructions?.researcher) || "",
    status: "running",
    startedAt: Date.now(),
    model: context.run.connection.model,
    citationIds: [],
    calls: 0,
  }));
  (context.run.agents ??= []).push(...agents);
  context.persist();
  const results = await Promise.all(
    agents.map(async (agent) => {
      const permittedNames =
        agent.kind === "web_researcher"
          ? ["search_web", "read_web"]
          : ["search_sources", "read_passage", "list_files", "read_file"];
      const tools = context.tools.filter(
        (tool) =>
          permittedNames.includes(tool.function.name) ||
          tool.function.name.startsWith("mcp_"),
      );
      let span: TraceSpanHandle | undefined;
      try {
        context.check();
        span = await context.trace?.span(agent.name, "agent", {
          parentSpanId: context.parentSpanId,
          attributes: {
            agentId: agent.id,
            kind: agent.kind,
            assignment: agent.assignment,
            instructions: agent.instructions,
            configuredModel: agent.model,
            notebookId: context.task.notebookId,
          },
        });
        agent.spanId = span?.spanId;
        await span?.event("agent.started", {
          agentId: agent.id,
          name: agent.name,
          assignment: agent.assignment,
          kind: agent.kind,
        });
        context.persist();
        const execution: DelegatedExecution = {
          agent,
          span,
          tools,
          retrieval: { searches: 0, candidates: 0, reads: 0, failures: 0 },
        };
        const messages: ChatMessage[] = [
          {
            role: "system",
            content:
              `You are ${agent.name}, a read-only ${agent.kind === "web_researcher" ? "public web researcher" : "notebook researcher"} assisting NemoDoc's main agent. ` +
              SPECIALIST_SYSTEM_RULES +
              (agent.kind === "researcher"
                ? "Permitted sources: " +
                  JSON.stringify(context.sources) +
                  "\nSelected files: " +
                  JSON.stringify(context.files)
                : "Use only the public sources granted for this assignment.") +
              (context.task.mcpSources?.length
                ? " Research server search leads are not evidence. Read original records with the approved tools before citing them, and describe their evidence level accurately."
                : ""),
          },
          { role: "user", content: agent.assignment },
        ];
        let correctingCitations = false;
        await runNotebookAgent({
          name: agent.name,
          roleInstructions: agent.instructions,
          messages,
          tools,
          maxCalls: delegationLimits.calls,
          signal: context.signal,
          limitMessage: () => `${agent.name} reached its six-call limit.`,
          request: (attempt) =>
            context.request(
              messages,
              tools,
              execution,
              correctingCitations || attempt >= delegationLimits.calls,
            ),
          executeTool: (call) => context.executeTool(call, execution),
          accept: async (message, attempt) => {
            context.check();
            if (
              !agent.citationIds.length &&
              execution.retrieval.searches &&
              !execution.retrieval.candidates &&
              !execution.retrieval.failures
            ) {
              // Only actual empty retrieval can produce this outcome. Never trust an
              // uncited model answer as proof that research succeeded.
              agent.noEvidence = true;
              agent.answer =
                "The completed searches returned no usable evidence for this assignment.";
              await span?.event("retrieval.empty", {
                ...execution.retrieval,
                agentId: agent.id,
              });
              return true;
            }
            if (!agent.citationIds.length && execution.retrieval.failures)
              throw new Error(
                "No supporting evidence could be read. One or more retrieval requests failed; inspect this agent's tool steps for the provider or page error.",
              );
            const evidence = context.run.citations
              .filter((citation) => agent.citationIds.includes(citation.id))
              .map((citation) => ({
                id: citation.id,
                page: citation.kind ? undefined : citation.page,
              }));
            const content = normalizeCitations(
              (message.content ?? "")
                .replace(/<think>[\s\S]*?<\/think>/g, "")
                .trim(),
              evidence,
            );
            const refs = citationReferences(content, evidence);
            const valid =
              !!content &&
              refs.length > 0 &&
              !citationIssues(content, evidence).length &&
              refs.every((id) => agent.citationIds.includes(id));
            await span?.event("citation.validation", {
              valid,
              citationIds: refs,
              knownCitationIds: agent.citationIds,
            });
            if (
              content &&
              evidence.length &&
              !refs.length &&
              !correctingCitations &&
              attempt < delegationLimits.calls
            ) {
              correctingCitations = true;
              const labels = evidence.map(({ id, page }) =>
                page === undefined ? `[${id}]` : `[${id}] (page ${page})`,
              );
              messages.push(
                { role: "assistant", content },
                {
                  role: "user",
                  content:
                    "Your findings contain no numeric evidence citations. Revise the findings using only your own tool results. " +
                    "Place the matching bracketed ID beside each supported claim and remove unsupported claims. " +
                    "The IDs you retrieved are " +
                    labels.join(", ") +
                    ".",
                },
              );
              return false;
            }
            if (!valid)
              throw new Error(
                "The specialist did not return an answer supported by evidence it retrieved.",
              );
            agent.answer = content;
            agent.citationIds = refs;
            return true;
          },
        });
        context.check();
        agent.status = "completed";
        await span?.event("agent.completed", {
          agentId: agent.id,
          answer: agent.answer,
          noEvidence: agent.noEvidence,
          citationIds: agent.citationIds,
        });
        await span?.finish("completed", {
          citationIds: agent.citationIds,
          modelCalls: agent.calls,
        });
        return {
          agentId: agent.id,
          name: agent.name,
          status: agent.status,
          answer: agent.answer,
          noEvidence: agent.noEvidence,
          citations: context.run.citations.filter((c) =>
            agent.citationIds.includes(c.id),
          ),
        };
      } catch (error) {
        agent.status = context.signal.aborted ? "interrupted" : "failed";
        agent.error = context.signal.aborted
          ? "The run was stopped."
          : (error as Error).message;
        await span?.event("agent.failed", {
          agentId: agent.id,
          error: agent.error,
          citations: context.run.citations.filter((c) =>
            agent.citationIds.includes(c.id),
          ),
        });
        await span?.finish(
          agent.status,
          { modelCalls: agent.calls },
          agent.error,
        );
        return {
          agentId: agent.id,
          name: agent.name,
          status: agent.status,
          error: agent.error,
          citations: context.run.citations.filter((c) =>
            agent.citationIds.includes(c.id),
          ),
        };
      } finally {
        agent.finishedAt = Date.now();
        context.persist();
      }
    }),
  );
  context.check();
  return { agents: results };
}
