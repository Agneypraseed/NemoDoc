import { z } from "zod";

export const pdfQuestionsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(5)
      .max(180)
      .regex(/^[^\r\n]+[?？؟]$/u),
  )
  .min(5)
  .max(6);
