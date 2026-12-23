import { describe, expect, test } from "bun:test";
import { hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import { Address, Asset, Contract, Keypair, nativeToScVal, Operation, xdr } from "@stellar/stellar-sdk";
import { readSponsoredCall } from "@/lib/server/sponsor/sponsored-call";
import { addressToScVal } from "@/lib/shared/stellar/ledger";
import { SEAL_CONTRACT_ID, SMART_ACCOUNT, STELLAR, TEST_DOLLAR_CONTRACT_ID } from "@/lib/shared/stellar/network";

const SOMEBODY = Keypair.random().publicKey();
const BOX_ID = new Asset("BOX", SOMEBODY).contractId(STELLAR.passphrase);

const encodeOperation = ({ body }: xdr.Operation) => {
  if (body.type !== "invokeHostFunction") throw new Error("not a contract call");
  return body.invokeHostFunctionOp.hostFunction.toXdr("base64");
};

const callContract = (contractId: string, functionName: string, ...args: xdr.ScVal[]) =>
  encodeOperation(new Contract(contractId).call(functionName, ...args));

const createContract = (wasmHash: Uint8Array) =>
  encodeOperation(Operation.createCustomContract({ address: Address.fromString(SOMEBODY), wasmHash }));

const approveAsSourceAccount = () =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(TEST_DOLLAR_CONTRACT_ID).toScAddress(),
          functionName: "transfer",
          args: [],
        }),
      ),
      subInvocations: [],
    }),
  }).toXdr("base64");

const seal = () => callContract(SEAL_CONTRACT_ID, "seal", nativeToScVal(randomBytes(32), { type: "bytes" }));
const transfer = () =>
  callContract(
    TEST_DOLLAR_CONTRACT_ID,
    "transfer",
    addressToScVal(BOX_ID),
    addressToScVal(SOMEBODY),
    nativeToScVal(1n, { type: "i128" }),
  );

describe("our fee payer pays for", () => {
  test.each([
    ["sealing a photo", seal()],
    ["moving test dollars", transfer()],
    ["creating a box", createContract(hexToBytes(SMART_ACCOUNT.wasmHash))],
  ])("%s", (_action, functionXdr) => {
    expect(readSponsoredCall(functionXdr, [])).toMatchObject({ ok: true, value: { changedBoxId: null } });
  });

  test("changing who has a key, once the box itself was checked", () => {
    expect(readSponsoredCall(callContract(BOX_ID, "add_context_rule"), [])).toMatchObject({
      ok: true,
      value: { changedBoxId: BOX_ID },
    });
  });
});

describe("our fee payer refuses", () => {
  test("to approve anything in its own name", () => {
    expect(readSponsoredCall(transfer(), [approveAsSourceAccount()])).toMatchObject({
      ok: false,
      reason: "signs-for-sponsor",
    });
  });

  test.each([
    ["another function of the dollar contract", callContract(TEST_DOLLAR_CONTRACT_ID, "approve")],
    ["another function of a box", callContract(BOX_ID, "upgrade")],
    ["another contract", callContract(BOX_ID, "seal")],
    ["creating a contract with other code", createContract(randomBytes(32))],
    ["uploading code", encodeOperation(Operation.uploadContractWasm({ wasm: randomBytes(64) }))],
  ])("%s", (_action, functionXdr) => {
    expect(readSponsoredCall(functionXdr, [])).toMatchObject({ ok: false, reason: "not-sponsored" });
  });

  test("a call it cannot read", () => {
    expect(readSponsoredCall("bm90IGEgY2FsbA==", [])).toMatchObject({ ok: false, reason: "unreadable" });
  });
});
