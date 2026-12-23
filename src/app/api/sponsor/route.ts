import { z } from "zod";
import { readBody } from "@/lib/server/http/read-body";
import { checkIsBox } from "@/lib/server/sponsor/box-code";
import { drawPayers } from "@/lib/server/sponsor/payers";
import { sendAndPay } from "@/lib/server/sponsor/send";
import { readSponsoredCall } from "@/lib/server/sponsor/sponsored-call";
import type { Failure } from "@/lib/shared/outcome";

const requestSchema = z.object({ func: z.string(), auth: z.array(z.string()).max(4) });

/** The answer has the shape that RelayerClient in smart-account-kit reads. */
const refuse = (status: number, { reason, detail }: Failure<string>) => {
  console.warn(`[sponsorCall] ${reason}: ${detail.slice(0, 200)}`);
  return Response.json({ success: false, error: detail, errorCode: reason }, { status });
};

export async function POST(request: Request) {
  const body = await readBody(request, requestSchema);
  if (!body.ok) return refuse(400, body);

  const call = readSponsoredCall(body.value.func, body.value.auth);
  if (!call.ok) return refuse(403, call);

  if (call.value.changedBoxId) {
    const box = await checkIsBox(call.value.changedBoxId);
    if (!box.ok) return refuse(403, box);
  }

  const sent = await sendAndPay(drawPayers(), call.value.hostFunction, call.value.authorizations);
  return sent.ok
    ? Response.json({ success: true, data: { hash: sent.value, status: "confirmed" } })
    : refuse(sent.reason === "refused" ? 422 : 503, sent);
}
