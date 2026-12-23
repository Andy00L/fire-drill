import { Operation, rpc, type Keypair, type xdr } from "@stellar/stellar-sdk";
import { draftFrom, signAndLand, type LandingFailure } from "@/lib/server/sponsor/land";
import { describeError, fail, type Outcome } from "@/lib/shared/outcome";
import { ledger } from "@/lib/shared/stellar/ledger";

const HIGHEST_FEE_STROOPS = 100n * 10_000_000n;

export type SendFailure = LandingFailure | "too-expensive" | "unpaid-signature";

/** The top error only says that approval failed. The contract that refused puts its own code in an event. */
const describeRefusal = ({ error, events }: rpc.Api.SimulateTransactionErrorResponse) => {
  const contractCode = events
    .flatMap(({ event }) => event.body.v0.topics)
    .flatMap((topic) => (topic.type === "scvError" && topic.error.type === "sceContract" ? topic.error.contractCode : []))
    .at(0);
  return contractCode === undefined ? error : `Error(Contract, #${contractCode})`;
};

const sendFrom = async (
  payer: Keypair,
  hostFunction: xdr.HostFunction,
  authorizations: xdr.SorobanAuthorizationEntry[],
): Promise<Outcome<string, SendFailure>> => {
  const { draft, lastLedger } = await draftFrom(payer, [
    Operation.invokeHostFunction({ func: hostFunction, auth: authorizations }),
  ]);

  const simulation = await ledger.simulateTransaction(draft, undefined, "enforce");
  if (rpc.Api.isSimulationError(simulation)) return fail("refused", describeRefusal(simulation));
  if (BigInt(simulation.minResourceFee) > HIGHEST_FEE_STROOPS) {
    return fail("too-expensive", `The network asks ${simulation.minResourceFee} stroops`);
  }

  const transaction = rpc.assembleTransaction(draft, simulation).build();
  const [operation] = transaction.operations;
  const attachedAuthorizations = operation?.type === "invokeHostFunction" ? (operation.auth ?? []) : [];
  if (attachedAuthorizations.length !== authorizations.length) {
    return fail("unpaid-signature", "The call needs an approval that was not sent with it");
  }

  return signAndLand({ payer, transaction, lastLedger });
};

/** Runs one contract call and returns its hash once the ledger has it. */
export const sendAndPay = async (
  payers: Keypair[],
  hostFunction: xdr.HostFunction,
  authorizations: xdr.SorobanAuthorizationEntry[],
): Promise<Outcome<string, SendFailure>> => {
  let outcome: Outcome<string, SendFailure> = fail("not-landed", "No payer is free");
  for (const payer of payers) {
    outcome = await sendFrom(payer, hostFunction, authorizations).catch((error: unknown) =>
      fail("network", describeError(error)),
    );
    if (outcome.ok || outcome.reason !== "not-landed") return outcome;
  }
  return outcome;
};
