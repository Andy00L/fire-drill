import { Operation, rpc, TransactionBuilder, type Keypair, type xdr } from "@stellar/stellar-sdk";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { ledger } from "@/lib/shared/stellar/ledger";
import { STELLAR } from "@/lib/shared/stellar/network";

const INCLUSION_FEE_STROOPS = "1000";
const LONGEST_WAIT_SECONDS = 60;
const HIGHEST_FEE_STROOPS = 100n * 10_000_000n;

export type SendFailure = "refused" | "too-expensive" | "unpaid-signature" | "busy" | "network";

const openAccount = async (keypair: Keypair) => {
  const address = keypair.publicKey();
  return ledger.getAccount(address).catch(() => ledger.requestAirdrop(address));
};

/** The top error only says that approval failed. The contract that refused puts its own code in an event. */
const describeRefusal = ({ error, events }: rpc.Api.SimulateTransactionErrorResponse) => {
  const contractCode = events
    .flatMap(({ event }) => event.body.v0.topics)
    .flatMap((topic) => (topic.type === "scvError" && topic.error.type === "sceContract" ? topic.error.contractCode : []))
    .at(0);
  return contractCode === undefined ? error : `Error(Contract, #${contractCode})`;
};

const isWorthRetrying = (response: rpc.Api.SendTransactionResponse) =>
  response.status === "TRY_AGAIN_LATER" ||
  (response.status === "ERROR" && response.errorResult?.result.type === "txBadSeq");

const sendFrom = async (
  payer: Keypair,
  hostFunction: xdr.HostFunction,
  authorizations: xdr.SorobanAuthorizationEntry[],
): Promise<Outcome<string, SendFailure>> => {
  const draft = new TransactionBuilder(await openAccount(payer), {
    fee: INCLUSION_FEE_STROOPS,
    networkPassphrase: STELLAR.passphrase,
  })
    .addOperation(Operation.invokeHostFunction({ func: hostFunction, auth: authorizations }))
    .setTimeout(LONGEST_WAIT_SECONDS)
    .build();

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

  transaction.sign(payer);
  const response = await ledger.sendTransaction(transaction);
  if (response.status === "PENDING" || response.status === "DUPLICATE") return succeed(response.hash);
  return isWorthRetrying(response)
    ? fail("busy", `${response.status} for ${response.hash}`)
    : fail("refused", response.errorResult?.toXdr("base64") ?? response.status);
};

/** Sends one contract call and returns its hash, without waiting for the ledger to close. */
export const sendAndPay = async (
  payers: Keypair[],
  hostFunction: xdr.HostFunction,
  authorizations: xdr.SorobanAuthorizationEntry[],
): Promise<Outcome<string, SendFailure>> => {
  let outcome: Outcome<string, SendFailure> = fail("busy", "No payer is free");
  for (const payer of payers) {
    outcome = await sendFrom(payer, hostFunction, authorizations).catch((error: unknown) =>
      fail("network", describeError(error)),
    );
    if (outcome.ok || outcome.reason !== "busy") return outcome;
  }
  return outcome;
};
