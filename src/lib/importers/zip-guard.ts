/**
 * Upload safety for .xlsx (zip) files, checked BEFORE the workbook is decompressed:
 * the central directory declares every entry's compressed / uncompressed size, so a zip bomb
 * (small file expanding to gigabytes) or an archive with thousands of entries is refused up front.
 * Pure: no I/O.
 */

export const MAX_UNCOMPRESSED_BYTES = 300 * 1024 * 1024;
export const MAX_COMPRESSION_RATIO = 200;
export const MAX_ZIP_ENTRIES = 2_000;

export interface ZipSummary {
  entries: number;
  compressedBytes: number;
  uncompressedBytes: number;
  names: string[];
}

export type ZipCheck = { ok: true; summary: ZipSummary } | { ok: false; reason: string };

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;

/** Reads the zip central directory (no decompression). */
export function readZipDirectory(bytes: Uint8Array): ZipSummary | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: 22 bytes + comment (≤ 65,535) at the end of the file.
  const min = Math.max(0, bytes.byteLength - 22 - 65_535);
  let eocd = -1;
  for (let i = bytes.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const total = view.getUint16(eocd + 10, true);
  const dirSize = view.getUint32(eocd + 12, true);
  const dirOffset = view.getUint32(eocd + 16, true);
  // ZIP64 markers (0xFFFF / 0xFFFFFFFF) are not expected in an Excel workbook under the size limit.
  if (total === 0xffff || dirOffset === 0xffffffff || dirOffset + dirSize > bytes.byteLength) return null;
  let p = dirOffset;
  const summary: ZipSummary = { entries: 0, compressedBytes: 0, uncompressedBytes: 0, names: [] };
  for (let n = 0; n < total; n++) {
    if (p + 46 > bytes.byteLength || view.getUint32(p, true) !== CENTRAL_SIGNATURE) return null;
    const compressed = view.getUint32(p + 20, true);
    const uncompressed = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) return null;
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    summary.entries++;
    summary.compressedBytes += compressed;
    summary.uncompressedBytes += uncompressed;
    if (summary.names.length < MAX_ZIP_ENTRIES) summary.names.push(name);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return summary;
}

export function checkXlsxArchive(bytes: Uint8Array): ZipCheck {
  const summary = readZipDirectory(bytes);
  if (!summary) return { ok: false, reason: "The file is not a valid .xlsx archive (damaged or unsupported zip structure)." };
  if (summary.entries > MAX_ZIP_ENTRIES) return { ok: false, reason: `The workbook has ${summary.entries} internal parts (limit ${MAX_ZIP_ENTRIES}).` };
  if (!summary.names.includes("[Content_Types].xml") || !summary.names.some((n) => n.startsWith("xl/"))) {
    return { ok: false, reason: "The zip file is not an Excel workbook (no [Content_Types].xml / xl/ parts)." };
  }
  if (summary.names.some((n) => n.includes("..") || n.startsWith("/") || n.includes("\\"))) {
    return { ok: false, reason: "The workbook contains an invalid part name." };
  }
  if (summary.uncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
    return { ok: false, reason: `The workbook expands to ${Math.round(summary.uncompressedBytes / 1024 / 1024)} MB (limit ${MAX_UNCOMPRESSED_BYTES / 1024 / 1024} MB).` };
  }
  if (summary.compressedBytes > 0 && summary.uncompressedBytes / summary.compressedBytes > MAX_COMPRESSION_RATIO && summary.uncompressedBytes > 10 * 1024 * 1024) {
    return { ok: false, reason: "The workbook has an abnormal compression ratio and was refused." };
  }
  return { ok: true, summary };
}
