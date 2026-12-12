/**
 * Safe, zero-dependency, browser- and Node-compatible ZIP reader with strict
 * size, file-count, compression-ratio, path-traversal, and cancellation guards.
 *
 * Supports compression methods 0 (Stored) and 8 (Deflate via Web
 * `DecompressionStream('deflate-raw')`). Never executes archive contents.
 */

export interface ZipSafetyLimits {
  maxArchiveBytes: number;
  maxFileCount: number;
  maxSingleFileBytes: number;
  maxTotalUncompressedBytes: number;
  maxCompressionRatio: number;
}

export const USER_LIBRARY_LIMITS: ZipSafetyLimits = {
  maxArchiveBytes: 25 * 1024 * 1024, // 25 MB compressed archive / single upload cap
  maxFileCount: 500,
  maxSingleFileBytes: 25 * 1024 * 1024, // 25 MB per extracted file
  maxTotalUncompressedBytes: 80 * 1024 * 1024, // 80 MB total extracted payload
  maxCompressionRatio: 100,
};

export interface ExtractedZipFile {
  path: string;
  bytes: Uint8Array;
}

export interface ReadZipOptions {
  limits?: Partial<ZipSafetyLimits>;
  /** Optional filter to skip non-matching entries before decompression. */
  shouldExtract?: (normalizedPath: string) => boolean;
  signal?: AbortSignal;
  onProgress?: (extractedCount: number, totalCount: number) => void;
}

const SIG_EOCD = 0x06054b50;
const SIG_CD_HEADER = 0x02014b50;
const SIG_LOCAL_HEADER = 0x04034b50;
const MIN_RATIO_CHECK_COMPRESSED_BYTES = 1024;
const MIN_RATIO_CHECK_UNCOMPRESSED_BYTES = 64 * 1024;

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Import cancelled.');
  }
}

export function isZipBuffer(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

/**
 * Sanitizes a ZIP entry path and rejects path-traversal attempts.
 */
export function sanitizeArchiveEntryPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) {
    return null;
  }
  const segments = normalized.split('/');
  if (
    segments.some(
      (seg) => seg === '..' || seg === '.' || seg.includes('\0') || seg.includes(':'),
    )
  ) {
    throw new Error(`Unsafe file path in archive: "${rawPath}".`);
  }
  // Skip macOS Finder resource fork noise automatically
  if (segments[0] === '__MACOSX' || segments.some((s) => s.startsWith('._') || s === '.DS_Store')) {
    return null;
  }
  return segments.join('/');
}

async function inflateRawWithLimit(
  compressed: Uint8Array,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  checkAborted(signal);
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'This browser does not support native ZIP decompression (DecompressionStream). Please extract the ZIP on your device and select the .json files directly.',
    );
  }

  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  // Feed input asynchronously so backpressure works cleanly on large streams
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer
    .write(copy)
    .then(() => writer.close())
    .catch(() => {
      // Handled when reader errors or aborts
    });

  const onAbort = (): void => {
    void reader.cancel().catch(() => undefined);
    void writer.abort().catch(() => undefined);
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  const chunks: Uint8Array[] = [];
  let totalRead = 0;

  try {
    while (true) {
      checkAborted(signal);
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totalRead += value.byteLength;
        if (totalRead > maxBytes) {
          await reader.cancel().catch(() => undefined);
          await writer.abort().catch(() => undefined);
          throw new Error(
            `Archive entry exceeded the ${Math.round(maxBytes / (1024 * 1024))} MB uncompressed safety limit.`,
          );
        }
        chunks.push(value);
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await writePromise;
  }

  const out = new Uint8Array(totalRead);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65_557);
  for (let i = byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === byteLength) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Reads and safely extracts files from a ZIP archive buffer while enforcing all
 * size, entry-count, zip-bomb, path-safety, and cancellation guards.
 */
export async function readZipEntriesSafely(
  buffer: ArrayBuffer | Uint8Array,
  options: ReadZipOptions = {},
): Promise<ExtractedZipFile[]> {
  const limits: ZipSafetyLimits = {
    ...USER_LIBRARY_LIMITS,
    ...options.limits,
  };
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  checkAborted(options.signal);

  if (bytes.byteLength > limits.maxArchiveBytes) {
    throw new Error(
      `Archive size (${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB) exceeds the ${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB safety limit.`,
    );
  }

  if (bytes.byteLength < 22 || !isZipBuffer(bytes)) {
    throw new Error('File is not a valid ZIP archive.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(view, bytes.byteLength);
  if (eocdOffset < 0) {
    throw new Error('ZIP archive is corrupted or missing its central directory.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported. Please use a standard ZIP archive under 25 MB.');
  }

  if (totalEntries > limits.maxFileCount) {
    throw new Error(
      `Archive contains ${totalEntries} entries, exceeding the safety limit of ${limits.maxFileCount} files.`,
    );
  }

  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error('ZIP central directory bounds are invalid.');
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const extracted: ExtractedZipFile[] = [];
  let totalUncompressedBytes = 0;
  const cdEnd = cdOffset + cdSize;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    checkAborted(options.signal);

    if (cursor + 46 > cdEnd || view.getUint32(cursor, true) !== SIG_CD_HEADER) {
      throw new Error('ZIP central directory header is malformed.');
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    const nextCursor = nameEnd + extraLen + commentLen;
    if (nameEnd > cdEnd || nextCursor > cdEnd) {
      throw new Error('ZIP entry filename extends past archive end.');
    }

    const rawName = decoder.decode(bytes.subarray(nameStart, nameEnd));
    cursor = nextCursor;

    const cleanPath = sanitizeArchiveEntryPath(rawName);
    if (!cleanPath) {
      continue;
    }

    if (options.shouldExtract && !options.shouldExtract(cleanPath)) {
      continue;
    }

    if ((flags & 0x0001) !== 0) {
      throw new Error(
        `Encrypted ZIP entry "${cleanPath}" is not supported. Please provide an unencrypted archive.`,
      );
    }

    if (uncompressedSize > limits.maxSingleFileBytes) {
      throw new Error(
        `Archive file "${cleanPath}" (${(uncompressedSize / (1024 * 1024)).toFixed(1)} MB) exceeds the ${Math.round(limits.maxSingleFileBytes / (1024 * 1024))} MB per-file limit.`,
      );
    }

    if (
      (compressedSize >= MIN_RATIO_CHECK_COMPRESSED_BYTES ||
        uncompressedSize > MIN_RATIO_CHECK_UNCOMPRESSED_BYTES) &&
      (compressedSize === 0 || uncompressedSize / compressedSize > limits.maxCompressionRatio)
    ) {
      throw new Error(
        `Archive file "${cleanPath}" exceeded the maximum compression ratio safety guard (${limits.maxCompressionRatio}x).`,
      );
    }

    if (totalUncompressedBytes + uncompressedSize > limits.maxTotalUncompressedBytes) {
      throw new Error(
        `Total uncompressed archive size exceeds the ${Math.round(limits.maxTotalUncompressedBytes / (1024 * 1024))} MB safety limit.`,
      );
    }

    if (
      localHeaderOffset + 30 > bytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== SIG_LOCAL_HEADER
    ) {
      throw new Error(`Invalid local ZIP header for "${cleanPath}".`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Compressed data for "${cleanPath}" is truncated.`);
    }

    const slice = bytes.subarray(dataStart, dataEnd);
    const remainingBudget = Math.min(
      limits.maxSingleFileBytes,
      limits.maxTotalUncompressedBytes - totalUncompressedBytes,
    );

    let fileBytes: Uint8Array;
    if (method === 0) {
      if (slice.byteLength > remainingBudget) {
        throw new Error(`Archive file "${cleanPath}" exceeds uncompressed safety limits.`);
      }
      fileBytes = new Uint8Array(slice.byteLength);
      fileBytes.set(slice);
    } else if (method === 8) {
      fileBytes = await inflateRawWithLimit(slice, remainingBudget, options.signal);
      if (
        (compressedSize >= MIN_RATIO_CHECK_COMPRESSED_BYTES ||
          fileBytes.byteLength > MIN_RATIO_CHECK_UNCOMPRESSED_BYTES) &&
        (compressedSize === 0 || fileBytes.byteLength / compressedSize > limits.maxCompressionRatio)
      ) {
        throw new Error(
          `Archive file "${cleanPath}" exceeded the maximum compression ratio safety guard (${limits.maxCompressionRatio}x).`,
        );
      }
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${method}) for "${cleanPath}". Only Stored and Deflate entries are supported.`,
      );
    }

    if (crc32(fileBytes) !== expectedCrc) {
      throw new Error(`ZIP entry "${cleanPath}" failed CRC-32 integrity verification.`);
    }

    totalUncompressedBytes += fileBytes.byteLength;
    extracted.push({ path: cleanPath, bytes: fileBytes });
    options.onProgress?.(i + 1, totalEntries);
  }

  return extracted;
}

// ---------------------------------------------------------------------------
// Minimal CRC-32 + Stored ZIP builder (used for deterministic testing & export)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds an uncompressed (Stored) ZIP archive from in-memory path/content pairs.
 */
export function buildStoredZipArchive(
  files: ReadonlyArray<{ path: string; content: string | Uint8Array }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const dataBytes =
      typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, SIG_LOCAL_HEADER, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, SIG_CD_HEADER, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);

    cdParts.push(cdHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, SIG_EOCD, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const totalSize = offset + cdSize + eocd.length;
  const result = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}
