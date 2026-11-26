import { z } from "zod";
import { visibleAnswer } from "../src/lib/visible-answer.ts";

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
