import { Account, Address, Contract, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { STELLAR } from "@/lib/shared/stellar/network";

const READ_TIMEOUT_SECONDS = 30;
const CONFIRMATION_ATTEMPTS = 20;

/** Simulating a read needs a source address, and the network does not check that it exists. */
export const READER_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export const ledger = new rpc.Server(STELLAR.rpcUrl);

export type ReadFailure = "network" | "refused";

export const readContract = async (
  contractId: string,
  functionName: string,
  args: xdr.ScVal[],
): Promise<Outcome<unknown, ReadFailure>> => {
  const question = new TransactionBuilder(new Account(READER_ADDRESS, "0"), {
    fee: "100",
    networkPassphrase: STELLAR.passphrase,
  })
    .addOperation(new Contract(contractId).call(functionName, ...args))
    .setTimeout(READ_TIMEOUT_SECONDS)
    .build();

  try {
    const answer = await ledger.simulateTransaction(question);
    if (rpc.Api.isSimulationError(answer)) return fail("refused", answer.error);
    return answer.result
      ? succeed(scValToNative(answer.result.retval))
      : fail("refused", `${functionName} returned nothing`);
  } catch (error) {
    return fail("network", describeError(error));
  }
};

export type Confirmation = { hash: string; closedAt: Date; returnValue: unknown };
export type ConfirmationFailure = "network" | "failed" | "too-slow";

export const waitForConfirmation = async (hash: string): Promise<Outcome<Confirmation, ConfirmationFailure>> => {
  try {
    const result = await ledger.pollTransaction(hash, { attempts: CONFIRMATION_ATTEMPTS });
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return succeed({
        hash,
        closedAt: new Date(result.createdAt * 1000),
        returnValue: result.returnValue ? scValToNative(result.returnValue) : null,
      });
    }
    return result.status === rpc.Api.GetTransactionStatus.FAILED
      ? fail("failed", `Transaction ${hash} failed on the ledger`)
      : fail("too-slow", `Transaction ${hash} is not on the ledger yet`);
  } catch (error) {
    return fail("network", describeError(error));
  }
};

export const addressToScVal = (address: string) => Address.fromString(address).toScVal();
