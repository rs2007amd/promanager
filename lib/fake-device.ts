import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

// A pretend phone for tests: makes passkeys and signs with them the way a real
// device does, with every part open to tampering.

type Json = number | string | Buffer | Map<number | string, Json>;

// The few parts of CBOR (RFC 8949) that passkeys use
function cbor(value: Json): Buffer {
  const head = (type: number, n: number) =>
    n < 24 ? Buffer.from([(type << 5) | n]) : n < 256 ? Buffer.from([(type << 5) | 24, n]) : Buffer.from([(type << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  return Buffer.concat([head(5, value.size), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest();

type Tamper = { origin?: string; rpID?: string; checkedPerson?: boolean; counter?: number };

export function fakeDevice(defaults: { origin: string; rpID: string }) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const rawId = randomBytes(16);
  const id = rawId.toString("base64url");
  const { x, y } = publicKey.export({ format: "jwk" });
  const base = { id, rawId: id, type: "public-key", clientExtensionResults: {} };

  const parts = (type: string, challenge: string, t: Tamper, attested?: Buffer) => {
    const { origin, rpID, checkedPerson = true, counter = 0 } = { ...defaults, ...t };
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter);
    // Present, person checked, new key included
    const flags = 0x01 | (checkedPerson ? 0x04 : 0) | (attested ? 0x40 : 0);
    return {
      client: Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })),
      authData: Buffer.concat([sha256(rpID), Buffer.from([flags]), count, ...(attested ? [attested] : [])]),
    };
  };

  return {
    id,
    create(challenge: string, tamper: Tamper = {}): string {
      const key = cbor(new Map<number, Json>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(x!, "base64url")], [-3, Buffer.from(y!, "base64url")]]));
      const attested = Buffer.concat([Buffer.alloc(16), Buffer.from([0, rawId.length]), rawId, key]);
      const { client, authData } = parts("webauthn.create", challenge, tamper, attested);
      const attestation = cbor(new Map<string, Json>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      return JSON.stringify({
        ...base,
        response: {
          clientDataJSON: client.toString("base64url"),
          attestationObject: attestation.toString("base64url"),
          transports: ["internal"],
        },
      });
    },
    confirm(challenge: string, tamper: Tamper = {}): string {
      const { client, authData } = parts("webauthn.get", challenge, tamper);
      return JSON.stringify({
        ...base,
        response: {
          clientDataJSON: client.toString("base64url"),
          authenticatorData: authData.toString("base64url"),
          signature: sign("sha256", Buffer.concat([authData, sha256(client)]), privateKey).toString("base64url"),
        },
      });
    },
  };
}
