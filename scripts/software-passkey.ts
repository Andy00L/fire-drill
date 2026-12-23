import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { PasskeyPrompt } from "@/lib/browser/cash-box/passkey-tap";

/** The fixed bytes before the 65-byte point in a P-256 SubjectPublicKeyInfo: https://www.rfc-editor.org/rfc/rfc5480 */
const SPKI_PREFIX = hexToBytes("3059301306072a8648ce3d020106082a8648ce3d030107034200");
const USER_PRESENT_AND_VERIFIED = 0b0000_0101;

const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** Answers like a phone with a fingerprint sensor, so that the rehearsal can run without one. */
export const createSoftwarePasskey = (origin: string): PasskeyPrompt => {
  const secretKeys = new Map<string, Uint8Array>();
  const describeClient = (type: string, challenge: string) =>
    utf8ToBytes(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const describeDevice = (rpId: string) =>
    concatBytes(sha256(utf8ToBytes(rpId)), Uint8Array.of(USER_PRESENT_AND_VERIFIED, 0, 0, 0, 0));

  return {
    startRegistration: async ({ optionsJSON }) => {
      const { secretKey, publicKey } = p256.keygen();
      const credentialId = encode(randomBytes(16));
      secretKeys.set(credentialId, secretKey);
      return {
        id: credentialId,
        rawId: credentialId,
        type: "public-key",
        clientExtensionResults: {},
        response: {
          clientDataJSON: encode(describeClient("webauthn.create", optionsJSON.challenge)),
          attestationObject: "",
          transports: ["internal"],
          publicKeyAlgorithm: -7,
          publicKey: encode(concatBytes(SPKI_PREFIX, p256.Point.fromBytes(publicKey).toBytes(false))),
        },
      };
    },

    startAuthentication: async ({ optionsJSON }) => {
      const credentialId = optionsJSON.allowCredentials?.map(({ id }) => id).find((id) => secretKeys.has(id));
      const secretKey = credentialId ? secretKeys.get(credentialId) : undefined;
      if (!credentialId || !secretKey) throw new DOMException("No matching passkey on this device", "NotAllowedError");

      const clientData = describeClient("webauthn.get", optionsJSON.challenge);
      const authenticatorData = describeDevice(optionsJSON.rpId ?? "");
      const signature = p256.sign(concatBytes(authenticatorData, sha256(clientData)), secretKey, {
        lowS: false,
        format: "der",
      });
      return {
        id: credentialId,
        rawId: credentialId,
        type: "public-key",
        clientExtensionResults: {},
        response: {
          clientDataJSON: encode(clientData),
          authenticatorData: encode(authenticatorData),
          signature: encode(signature),
        },
      };
    },
  };
};
