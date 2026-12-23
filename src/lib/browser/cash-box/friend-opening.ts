import {
  Account,
  Address,
  Contract,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import {
  computeEntryAuthDigest,
  getCredentialIdFromSigner,
  LEDGERS_PER_DAY,
  parseSignerScVal,
  signAuthEntryWithSigners,
  type ContractSigner,
} from "smart-account-kit";
import { z } from "zod";
import { tapWithAnyOf, type PasskeyPrompt } from "@/lib/browser/cash-box/passkey-tap";
import { runSponsoredCall } from "@/lib/browser/sponsored-call";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { addressToScVal, ledger, READER_ADDRESS } from "@/lib/shared/stellar/ledger";
import { centsToUnits, SMART_ACCOUNT, STELLAR, TEST_DOLLAR_CONTRACT_ID, unitsToCents } from "@/lib/shared/stellar/network";

/** What an authorization really pays, read from the bytes that get signed. */
export type Opening = {
  boxId: string;
  recipient: string;
  cents: number;
  signedBy: string[];
  hostFunction: xdr.HostFunction;
};

const transferSchema = z.tuple([z.string(), z.string(), z.bigint()]);

const findBoxCredentials = (credentials: xdr.SorobanCredentials) => {
  switch (credentials.type) {
    case "sorobanCredentialsAddress":
      return credentials.address;
    case "sorobanCredentialsAddressV2":
      return credentials.addressV2;
    default:
      return null;
  }
};

const readSigners = (signature: xdr.ScVal): ContractSigner[] => {
  if (signature.type !== "scvMap") return [];
  const signers = signature.map?.find(({ key }) => key.type === "scvSymbol" && key.sym.toString() === "signers")?.val;
  return signers?.type === "scvMap" ? (signers.map ?? []).map(({ key }) => parseSignerScVal(key)) : [];
};

export const readOpening = (authorization: string): Outcome<Opening, "not-a-payment"> => {
  try {
    const { credentials, rootInvocation } = xdr.SorobanAuthorizationEntry.fromXdr(authorization, "base64");
    const approved = rootInvocation.function;
    const box = findBoxCredentials(credentials);
    if (!box) return fail("not-a-payment", `Unexpected credentials: ${credentials.type}`);
    if (approved.type !== "sorobanAuthorizedFunctionTypeContractFn" || rootInvocation.subInvocations.length > 0) {
      return fail("not-a-payment", "The request does more than one thing");
    }

    const { contractAddress, functionName, args } = approved.contractFn;
    const contractId = Address.fromScAddress(contractAddress).toString();
    if (contractId !== TEST_DOLLAR_CONTRACT_ID || functionName.toString() !== "transfer") {
      return fail("not-a-payment", `The request calls ${functionName.toString()} on ${contractId}`);
    }

    const [boxId, recipient, units] = transferSchema.parse(args.map((argument) => scValToNative(argument)));
    if (Address.fromScAddress(box.address).toString() !== boxId) {
      return fail("not-a-payment", "The request is signed for another box");
    }
    return succeed({
      boxId,
      recipient,
      cents: unitsToCents(units),
      signedBy: readSigners(box.signature).flatMap((signer) => getCredentialIdFromSigner(signer) ?? []),
      hostFunction: xdr.HostFunction.hostFunctionTypeInvokeContract(approved.contractFn),
    });
  } catch (error) {
    return fail("not-a-payment", describeError(error));
  }
};

type Payment = { boxId: string; recipient: string; cents: number };

/** Prepares a payment out of a box. Nobody has signed it yet. */
export const draftOpening = async ({ boxId, recipient, cents }: Payment): Promise<Outcome<string, "network" | "refused">> => {
  const question = new TransactionBuilder(new Account(READER_ADDRESS, "0"), {
    fee: "100",
    networkPassphrase: STELLAR.passphrase,
  })
    .addOperation(
      new Contract(TEST_DOLLAR_CONTRACT_ID).call(
        "transfer",
        addressToScVal(boxId),
        addressToScVal(recipient),
        nativeToScVal(centsToUnits(cents), { type: "i128" }),
      ),
    )
    .setTimeout(30)
    .build();

  try {
    const simulation = await ledger.simulateTransaction(question, undefined, "record");
    if (rpc.Api.isSimulationError(simulation)) return fail("refused", simulation.error);
    const [authorization] = simulation.result?.auth ?? [];
    return authorization ? succeed(authorization.toXdr("base64")) : fail("refused", "The payment needs no approval");
  } catch (error) {
    return fail("network", describeError(error));
  }
};

type Signing = {
  authorization: string;
  ruleId: number;
  signers: ContractSigner[];
  passkeys: PasskeyPrompt;
  rpId: string;
};

const findExpiration = async (authorization: string) => {
  const { credentials } = xdr.SorobanAuthorizationEntry.fromXdr(authorization, "base64");
  const setByFirstFriend = findBoxCredentials(credentials)?.signatureExpirationLedger;
  return setByFirstFriend || (await ledger.getLatestLedger()).sequence + LEDGERS_PER_DAY;
};

/** Adds one friend's fingerprint. The request stays valid for a day after the first one. */
export const signOpening = async ({
  authorization,
  ruleId,
  signers,
  passkeys,
  rpId,
}: Signing): Promise<Outcome<string, "not-tapped" | "not-signed">> => {
  try {
    const expiration = await findExpiration(authorization);
    const { authDigest } = computeEntryAuthDigest(
      STELLAR.passphrase,
      authorization,
      expiration,
      [ruleId],
      SMART_ACCOUNT.digestScheme,
    );
    const tap = await tapWithAnyOf({ digest: authDigest, signers, passkeys, rpId });
    if (!tap.ok) return tap;
    return succeed(
      await signAuthEntryWithSigners(authorization, [tap.value], {
        networkPassphrase: STELLAR.passphrase,
        authDigestScheme: SMART_ACCOUNT.digestScheme,
        contextRuleIds: [ruleId],
        expiration,
      }),
    );
  } catch (error) {
    return fail("not-signed", describeError(error));
  }
};

export const payOpening = async (sponsorUrl: string, authorization: string) => {
  const opening = readOpening(authorization);
  return opening.ok ? runSponsoredCall(sponsorUrl, opening.value.hostFunction, [authorization]) : opening;
};
