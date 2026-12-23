import type { z } from "zod";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";

const LONGEST_BODY_CHARACTERS = 100_000;

export const readBody = async <Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<Outcome<z.infer<Schema>, "too-long" | "malformed">> => {
  const text = await request.text();
  if (text.length > LONGEST_BODY_CHARACTERS) return fail("too-long", `The request has ${text.length} characters`);
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? succeed(parsed.data) : fail("malformed", parsed.error.message);
  } catch (error) {
    return fail("malformed", describeError(error));
  }
};
