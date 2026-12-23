import { Contract, nativeToScVal } from "@stellar/stellar-sdk";
import { runSponsoredCall, type SponsoredCallFailure } from "@/lib/browser/sponsored-call";
import { fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { SEAL_CONTRACT_ID } from "@/lib/shared/stellar/network";

export type Seal = { sealedAt: Date; hash: string };

/** Puts a fingerprint on the ledger. Sealing the same one again gives back its first date. */
export const sealFingerprint = async (
  sponsorUrl: string,
  fingerprint: Uint8Array,
): Promise<Outcome<Seal, SponsoredCallFailure>> => {
  const call = new Contract(SEAL_CONTRACT_ID).call("seal", nativeToScVal(fingerprint, { type: "bytes" }));
  const operation = call.body;
  if (operation.type !== "invokeHostFunction") return fail("refused", "The seal call could not be written");

  const sealed = await runSponsoredCall(sponsorUrl, operation.invokeHostFunctionOp.hostFunction, []);
  if (!sealed.ok) return sealed;
  const { returnValue, hash } = sealed.value;
  return typeof returnValue === "bigint"
    ? succeed({ sealedAt: new Date(Number(returnValue) * 1000), hash })
    : fail("refused", "The ledger gave no date");
};
