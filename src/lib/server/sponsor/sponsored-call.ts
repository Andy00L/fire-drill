import { Address, xdr } from "@stellar/stellar-sdk";
import { bytesToHex } from "@noble/hashes/utils.js";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { SEAL_CONTRACT_ID, SMART_ACCOUNT, TEST_DOLLAR_CONTRACT_ID } from "@/lib/shared/stellar/network";

export type SponsoredCall = {
  hostFunction: xdr.HostFunction;
  authorizations: xdr.SorobanAuthorizationEntry[];
  /** Set when the call changes the rules of a box, so that the caller can check it is one of ours. */
  changedBoxId: string | null;
};

export type SponsorRefusal = "unreadable" | "not-sponsored" | "signs-for-sponsor";

const BOX_CHANGES = new Set(["add_context_rule", "remove_context_rule"]);

const decodeCall = (functionXdr: string, authorizationXdrs: string[]): Outcome<Omit<SponsoredCall, "changedBoxId">, "unreadable"> => {
  try {
    return succeed({
      hostFunction: xdr.HostFunction.fromXdr(functionXdr, "base64"),
      authorizations: authorizationXdrs.map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64")),
    });
  } catch (error) {
    return fail("unreadable", describeError(error));
  }
};

const isBoxCreation = (hostFunction: xdr.HostFunction) => {
  if (hostFunction.type !== "hostFunctionTypeCreateContractV2") return false;
  const { executable } = hostFunction.createContractV2;
  return (
    executable.type === "contractExecutableWasm" && bytesToHex(executable.wasmHash.toBytes()) === SMART_ACCOUNT.wasmHash
  );
};

const describeInvocation = (hostFunction: xdr.HostFunction) => {
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") return null;
  const { contractAddress, functionName } = hostFunction.invokeContract;
  return { contractId: Address.fromScAddress(contractAddress).toString(), functionName: functionName.toString() };
};

/**
 * Decides whether our account pays for a call that a browser sent.
 *
 * Source-account credentials are refused because our signature on the transaction would approve them.
 */
export const readSponsoredCall = (
  functionXdr: string,
  authorizationXdrs: string[],
): Outcome<SponsoredCall, SponsorRefusal> => {
  const decoded = decodeCall(functionXdr, authorizationXdrs);
  if (!decoded.ok) return decoded;

  const { hostFunction, authorizations } = decoded.value;
  if (authorizations.some(({ credentials }) => credentials.type === "sorobanCredentialsSourceAccount")) {
    return fail("signs-for-sponsor", "The call asks the fee payer to approve something in its own name");
  }
  if (isBoxCreation(hostFunction)) return succeed({ ...decoded.value, changedBoxId: null });

  const invocation = describeInvocation(hostFunction);
  if (!invocation) return fail("not-sponsored", "Only calls to Fire Drill contracts are paid for");

  const { contractId, functionName } = invocation;
  const isSeal = contractId === SEAL_CONTRACT_ID && functionName === "seal";
  const isDollarTransfer = contractId === TEST_DOLLAR_CONTRACT_ID && functionName === "transfer";
  if (isSeal || isDollarTransfer) return succeed({ ...decoded.value, changedBoxId: null });
  if (BOX_CHANGES.has(functionName)) return succeed({ ...decoded.value, changedBoxId: contractId });
  return fail("not-sponsored", `${functionName} on ${contractId} is not paid for`);
};
