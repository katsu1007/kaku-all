import { BinaryCursor } from './binary-cursor.js';

/** MFC's reserved invalid time32 marker used before a serialized time64 value. */
export const MFC_CTIME64_MARKER = 0x8000000a;

/**
 * Read CTime as archived by the observed MFC implementation. The MFC 8+ form
 * is DWORD marker + signed 64-bit Unix seconds; the legacy form is signed
 * 32-bit Unix seconds. This helper does not establish which writer a JWW file
 * used, and callers must still bound the surrounding record.
 */
export function readMfcCTime(cursor) {
  if (!(cursor instanceof BinaryCursor)) {
    throw new TypeError('readMfcCTime expects a BinaryCursor');
  }
  const fieldOffset = cursor.offset;
  const first = cursor.readUint32LE();
  if (first === MFC_CTIME64_MARKER) {
    return {
      encoding: 'marker32-time64',
      unixSeconds: cursor.readBigInt64LE(),
      bytesConsumed: cursor.offset - fieldOffset
    };
  }
  return {
    encoding: 'legacy-time32',
    unixSeconds: BigInt.asIntN(32, BigInt(first)),
    bytesConsumed: cursor.offset - fieldOffset
  };
}
