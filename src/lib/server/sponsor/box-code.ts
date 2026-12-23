import { bytesToHex } from "@noble/hashes/utils.js";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { ledger } from "@/lib/shared/stellar/ledger";
import { SMART_ACCOUNT } from "@/lib/shared/stellar/network";

/** A box is a contract that runs the audited smart account code, so nobody can make us pay for their own code. */
export const checkIsBox = async (contractId: string): Promise<Outcome<string, "not-a-box">> => {
  try {
    const { executable } = await ledger.getContractInstance(contractId);
    const isBox =
      executable.type === "contractExecutableWasm" &&
      bytesToHex(executable.wasmHash.toBytes()) === SMART_ACCOUNT.wasmHash;
    return isBox ? succeed(contractId) : fail("not-a-box", `${contractId} runs other code`);
  } catch (error) {
    return fail("not-a-box", describeError(error));
  }
};
