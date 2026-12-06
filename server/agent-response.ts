import { randomUUID } from "node:crypto";
import { z } from "zod";
import { visibleAnswer } from "../src/lib/visible-answer.ts";
import type { AgentToolDefinition, ChatMessage } from "./agent-runner.ts";

const toolCall = z.object({
  id: z.string().min(1).max(200),
  type: z.literal("function"),
  function: z.object({
    name: z.string().max(100),
    arguments: z.string().max(70000),
  }),
});

function responseSchema(calls: z.ZodType<z.infer<typeof toolCall>[]>) {
  return z.object({
    id: z.string().max(200).optional(),
    model: z.string().max(300).optional(),
    usage: z
      .object({
        prompt_tokens: z.number().nonnegative().optional(),
        completion_tokens: z.number().nonnegative().optional(),
      })
      .optional(),
    choices: z
      .array(
        z.object({
          message: z.object({
            content: z.string().max(50000).transform(visibleAnswer).nullish(),
            tool_calls: calls.nullish(),
          }),
        }),
      )
      .min(1),
  });
}

const toolCalls = z.array(toolCall).max(6);
export const agentResponseSchema = responseSchema(toolCalls);

// A forced save turn offers one terminal operation. Providers can append
// repetitions or truncated tool markup after a valid first call. Discard the
// tail before dispatch and validate the first proposal normally.
export const modelSaveResponseSchema = responseSchema(
  z.preprocess(
    (calls) =>
      Array.isArray(calls) &&
      calls[0]?.function?.name === "save_model_comparison"
        ? [calls[0]]
        : calls,
    toolCalls,
  ),
);

type ToolProbe =
  { kind: "agent"; checkConnection: () => void } | { kind: "profile" };
type ProbeTurn = {
  messages: ChatMessage[];
  tools?: AgentToolDefinition[];
  tool_choice: "auto" | "none";
};

const probeArguments = z.object({ ok: z.literal(true) });

export async function probeFunctionTools(
  probe: ToolProbe,
  request: (turn: ProbeTurn) => Promise<unknown>,
) {
  const personal = probe.kind === "agent";
  const messages: ChatMessage[] = [
    {
      role: "user",
      content:
        "Call connection_probe with ok=true. After its tool result arrives, reply with only its receipt value.",
    },
  ];
  const first = agentResponseSchema.parse(
    await request({
      messages,
      tools: [
        {
          type: "function",
          function: {
            name: "connection_probe",
            description: "Confirm tool support. Call with ok=true.",
            parameters: {
              type: "object",
              required: ["ok"],
              ...(personal
                ? { properties: { ok: { type: "boolean" } } }
                : {
                    properties: { ok: { type: "boolean", const: true } },
                    additionalProperties: false,
                  }),
            },
          },
        },
      ],
      tool_choice: "auto",
    }),
  ).choices[0].message;
  const calls = first.tool_calls ?? [];
  const call = calls.find(
    ({ function: tool }) => tool.name === "connection_probe",
  );
  const schema = personal ? probeArguments : probeArguments.strict();
  if (!call || !schema.safeParse(JSON.parse(call.function.arguments)).success)
    throw new Error(
      personal
        ? "This model did not return the requested tool call. Choose an agent model with tool support."
        : "This model did not return the required tool call. Check its function-calling support.",
    );
  if (personal) probe.checkConnection();
  if (calls.length !== 1)
    throw new Error(
      personal
        ? "The model must return exactly one probe tool call."
        : "This model did not return the required tool call. Check its function-calling support.",
    );

  const receipt = randomUUID();
  const final = agentResponseSchema.parse(
    await request({
      messages: [
        ...messages,
        {
          role: "assistant",
          content: first.content ?? null,
          tool_calls: calls,
        },
        {
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ receipt }),
        },
      ],
      ...(personal ? { tools: [] } : {}),
      tool_choice: "none",
    }),
  ).choices[0].message;
  if (final.tool_calls?.length || final.content?.trim() !== receipt)
    throw new Error(
      personal
        ? "The model did not complete the tool-result round trip. Check its function-tool support."
        : "The model did not consume the tool result correctly. Choose a model with tool round-trip support.",
    );
  if (personal) probe.checkConnection();
}
