import { nativeToScVal } from "@stellar/stellar-sdk";
import { succeed, type Outcome } from "@/lib/shared/outcome";
import { readContract, type ReadFailure } from "@/lib/shared/stellar/ledger";
import { SEAL_CONTRACT_ID } from "@/lib/shared/stellar/network";

/** Asks the network itself when a fingerprint was sealed. It needs no account and no server of ours. */
export const readSealDate = async (fingerprint: Uint8Array): Promise<Outcome<Date | null, ReadFailure>> => {
  const answer = await readContract(SEAL_CONTRACT_ID, "sealed_at", [nativeToScVal(fingerprint, { type: "bytes" })]);
  if (!answer.ok) return answer;
  return succeed(typeof answer.value === "bigint" ? new Date(Number(answer.value) * 1000) : null);
};
