import { p256 } from "@noble/curves/nist.js";
import {
  base64URLStringToBuffer,
  bufferToBase64URLString,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import { xdr } from "@stellar/stellar-sdk";
import { getCredentialIdFromSigner, WEBAUTHN_TIMEOUT_MS, type AuthDigestSigner, type ContractSigner } from "smart-account-kit";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";

export type PasskeyPrompt = {
  startRegistration: typeof startRegistration;
  startAuthentication: typeof startAuthentication;
};

export const DEVICE_PASSKEYS: PasskeyPrompt = { startRegistration, startAuthentication };

type TapRequest = { digest: Buffer; signers: ContractSigner[]; passkeys: PasskeyPrompt; rpId: string };

/** Soroban's secp256r1_verify refuses a high S value: https://stellar.org/protocol/cap-51 */
const compactSignature = (derSignature: Uint8Array) => {
  const signature = p256.Signature.fromBytes(derSignature, "der");
  const accepted = signature.hasHighS()
    ? new p256.Signature(signature.r, p256.Point.Fn.neg(signature.s))
    : signature;
  return accepted.toBytes("compact");
};

const decode = (text: string) => new Uint8Array(base64URLStringToBuffer(text));

const encodeTap = (parts: { authenticator_data: Uint8Array; client_data: Uint8Array; signature: Uint8Array }) =>
  Buffer.from(
    xdr.ScVal.scvMap(
      Object.entries(parts).map(
        ([field, bytes]) =>
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(field), val: xdr.ScVal.scvBytes(bytes) }),
      ),
    ).toXdr(),
  );

/** Asks the device for a fingerprint. The device picks whichever of these passkeys it holds. */
export const tapWithAnyOf = async ({
  digest,
  signers,
  passkeys,
  rpId,
}: TapRequest): Promise<Outcome<AuthDigestSigner, "not-tapped">> => {
  const signersByCredential = new Map(signers.map((signer) => [getCredentialIdFromSigner(signer), signer]));
  const credentialIds = [...signersByCredential.keys()].filter((credentialId) => credentialId !== null);
  try {
    const { id, response } = await passkeys.startAuthentication({
      optionsJSON: {
        challenge: bufferToBase64URLString(new Uint8Array(digest).buffer),
        rpId,
        userVerification: "required",
        timeout: WEBAUTHN_TIMEOUT_MS,
        allowCredentials: credentialIds.map((credentialId) => ({ id: credentialId, type: "public-key" })),
      },
    });
    const signer = signersByCredential.get(id);
    if (!signer) return fail("not-tapped", "This passkey has no key to the box");

    const tap = encodeTap({
      authenticator_data: decode(response.authenticatorData),
      client_data: decode(response.clientDataJSON),
      signature: compactSignature(decode(response.signature)),
    });
    return succeed({ signer, signAuthDigest: () => tap });
  } catch (error) {
    return fail("not-tapped", describeError(error));
  }
};
