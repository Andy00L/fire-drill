import { nativeToScVal } from "@stellar/stellar-sdk";
import { createExternalSigner, type ContractSigner } from "smart-account-kit";
import { z } from "zod";
import { fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { readContract, type ReadFailure } from "@/lib/shared/stellar/ledger";

const ruleSchema = z.object({
  signers: z.array(z.tuple([z.literal("External"), z.string(), z.instanceof(Uint8Array)])),
});

/** The box itself remembers which passkeys its friends hold, so a friend needs only the link and a finger. */
export const readFriendsOfBox = async (
  boxId: string,
  ruleId: number,
): Promise<Outcome<ContractSigner[], ReadFailure | "unknown-rule">> => {
  const rule = await readContract(boxId, "get_context_rule", [nativeToScVal(ruleId, { type: "u32" })]);
  if (!rule.ok) return rule;
  const parsed = ruleSchema.safeParse(rule.value);
  return parsed.success
    ? succeed(parsed.data.signers.map(([, verifierId, key]) => createExternalSigner(verifierId, key)))
    : fail("unknown-rule", parsed.error.message);
};
