import { createHash } from "node:crypto";

/** TID alphabet: base32-sortable, lowercase. */
const ALPHABET = "234567abcdefghijklmnopqrstuvwxyz";

/**
 * A 13-character record key. Real TIDs encode a timestamp; loom only needs a
 * stable, valid rkey for the memory phase, so this is random but well-formed.
 */
export function newRkey(random: () => number = Math.random): string {
  let key = "";
  for (let index = 0; index < 13; index++) {
    key += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return key;
}

/**
 * A CIDv1 (dag-cbor, sha2-256) for a record the memory repo wrote. The memory
 * repo does not track CIDs, so the index derives one from the record bytes; a
 * real PDS supplies the authoritative CID on publish.
 */
export function recordCid(record: unknown): string {
  const hash = createHash("sha256").update(JSON.stringify(record)).digest();
  const bytes = Buffer.concat([Buffer.from([0x01, 0x71, 0x12, 0x20]), hash]);
  return `b${base32(bytes)}`;
}

function base32(bytes: Uint8Array): string {
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += ALPHABET[(buffer << (5 - bits)) & 31];
  return output;
}
