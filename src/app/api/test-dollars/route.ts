import { z } from "zod";
import { readBody } from "@/lib/server/http/read-body";
import { checkIsBox } from "@/lib/server/sponsor/box-code";
import { giveTestDollars } from "@/lib/server/sponsor/test-dollars";

const requestSchema = z.object({ boxId: z.string().regex(/^C[A-Z2-7]{55}$/) });

export async function POST(request: Request) {
  const body = await readBody(request, requestSchema);
  if (!body.ok) return Response.json(body, { status: 400 });

  const box = await checkIsBox(body.value.boxId);
  if (!box.ok) return Response.json(box, { status: 403 });

  const gift = await giveTestDollars(box.value);
  if (!gift.ok) console.warn(`[giveTestDollars] ${gift.reason}: ${gift.detail.slice(0, 200)}`);
  return Response.json(gift, { status: gift.ok ? 200 : 503 });
}
