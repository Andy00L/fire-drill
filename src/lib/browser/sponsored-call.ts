import type { xdr } from "@stellar/stellar-sdk";
import { RelayerClient } from "smart-account-kit";
import { fail, type Outcome } from "@/lib/shared/outcome";
import { waitForConfirmation, type Confirmation, type ConfirmationFailure } from "@/lib/shared/stellar/ledger";

export type SponsoredCallFailure = ConfirmationFailure | "refused";

export const runSponsoredCall = async (
  sponsorUrl: string,
  hostFunction: xdr.HostFunction,
  authorizations: string[],
): Promise<Outcome<Confirmation, SponsoredCallFailure>> => {
  const answer = await new RelayerClient(sponsorUrl).send(hostFunction.toXdr("base64"), authorizations);
  return answer.success && answer.hash
    ? waitForConfirmation(answer.hash)
    : fail("refused", answer.error ?? "The fee payer gave no reason");
};
