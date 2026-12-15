import zlib from "node:zlib";

export interface ImportedProjectFile {
  path: string;
  data: Buffer;
}

const SKIP_PATH_SEGMENTS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".vercel",
  ".turbo",
  "dist",
  "build",
  "out",
  "coverage",
  "__MACOSX",
  ".cache",
  ".idea",
  ".vscode",
]);

const SKIP_EXACT_FILES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  ".DS_Store",
  "Thumbs.db",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
]);

const MAX_FILES = 400;
const MAX_SINGLE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB per file
const MAX_TOTAL_UNCOMPRESSED_BYTES = 15 * 1024 * 1024; // 15 MB total

export function isAllowedProjectRelativePath(rawPath: string): string | null {
  const normalized = rawPath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^\.\//, "")
    .trim();

  if (!normalized || normalized.endsWith("/") || normalized.includes("..")) {
    return null;
  }

  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) return null;

  for (const seg of segments) {
    if (SKIP_PATH_SEGMENTS.has(seg)) return null;
  }

  const fileName = segments[segments.length - 1];
  if (
    SKIP_EXACT_FILES.has(fileName) ||
    fileName.startsWith(".env.") ||
    fileName.endsWith(".db-journal") ||
    fileName.endsWith(".log")
  ) {
    return null;
  }

  return segments.join("/");
}

/**
 * Strips a single common wrapper folder (e.g. `my-app/package.json` -> `package.json`)
 * when all uploaded files share the same root directory.
 */
export function stripCommonRootFolder(
  files: ImportedProjectFile[]
): ImportedProjectFile[] {
  if (files.length === 0) return files;
  const firstSegments = files.map((f) => f.path.split("/")[0]);
  const allHaveSubpath = files.every((f) => f.path.includes("/"));
  const candidate = firstSegments[0];

  if (
    allHaveSubpath &&
    candidate &&
    firstSegments.every((seg) => seg === candidate)
  ) {
    const prefix = `${candidate}/`;
    return files
      .map((f) => ({
        path: f.path.slice(prefix.length),
        data: f.data,
      }))
      .filter((f) => Boolean(f.path));
  }
  return files;
}

/**
 * Pure-Node ZIP archive parser (supports Stored method 0 & Deflate method 8)
 * with strict path sanitization and size caps.
 */
export function extractFilesFromZipBuffer(
  zipBuf: Buffer
): ImportedProjectFile[] {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of buffer
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65_557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid or corrupted ZIP archive (EOCD header not found).");
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const rawFiles: ImportedProjectFile[] = [];
  let cursor = cdOffset;
  let totalBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuf.length) break;
    if (zipBuf.readUInt32LE(cursor) !== 0x02014b50) break;

    const method = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const fileNameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const rawName = zipBuf
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString("utf8");
    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (rawName.endsWith("/")) continue;
    if (uncompressedSize > MAX_SINGLE_FILE_BYTES) continue;

    // Inspect local file header to find actual compressed data offset
    if (
      localHeaderOffset + 30 > zipBuf.length ||
      zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      continue;
    }
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuf.length) continue;

    const compressedSlice = zipBuf.subarray(dataStart, dataEnd);
    let content: Buffer;
    if (method === 0) {
      content = Buffer.from(compressedSlice);
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressedSlice);
    } else {
      continue; // Skip unsupported legacy compression methods
    }

    totalBytes += content.length;
    if (totalBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error(
        "Uncompressed project exceeds 15 MB limit. Remove node_modules, .next, or large media files before uploading."
      );
    }

    rawFiles.push({ path: rawName, data: content });
  }

  // Strip common wrapper folder first (e.g. `my-app/src/...`), then sanitize every path
  const unwrapped = stripCommonRootFolder(rawFiles);
  const cleaned: ImportedProjectFile[] = [];
  const seen = new Set<string>();

  for (const f of unwrapped) {
    const safePath = isAllowedProjectRelativePath(f.path);
    if (!safePath || seen.has(safePath)) continue;
    seen.add(safePath);
    cleaned.push({ path: safePath, data: f.data });
    if (cleaned.length >= MAX_FILES) break;
  }

  return cleaned;
}

/**
 * Pure-Node POSIX USTAR `.tar.gz` builder matching `tar -xzf` inside E2B sandboxes.
 * Produces a valid gzipped tarball ready to upload directly to Supabase `project-snapshots`.
 */
export function buildTarGzSnapshot(files: ImportedProjectFile[]): Buffer {
  const chunks: Buffer[] = [];

  for (const file of files) {
    const cleanPath = file.path.replace(/^\/+/, "");
    // USTAR splits paths > 100 chars across prefix (155 bytes) + name (100 bytes)
    let namePart = cleanPath;
    let prefixPart = "";
    if (Buffer.byteLength(cleanPath, "utf8") > 100) {
      const slashIdx = cleanPath.lastIndexOf("/");
      if (slashIdx > 0 && slashIdx <= 155) {
        prefixPart = cleanPath.slice(0, slashIdx);
        namePart = cleanPath.slice(slashIdx + 1);
      }
      if (Buffer.byteLength(namePart, "utf8") > 100) {
        // Skip paths exceeding USTAR 255-byte limit
        continue;
      }
    }

    const header = Buffer.alloc(512, 0);
    header.write(namePart, 0, 100, "utf8");
    header.write("0000644\0", 100, 8, "ascii"); // file mode
    header.write("0000000\0", 108, 8, "ascii"); // uid
    header.write("0000000\0", 116, 8, "ascii"); // gid
    const sizeOctal = file.data.length.toString(8).padStart(11, "0") + "\0";
    header.write(sizeOctal, 124, 12, "ascii");
    const mtimeOctal =
      Math.floor(Date.now() / 1000)
        .toString(8)
        .padStart(11, "0") + "\0";
    header.write(mtimeOctal, 136, 12, "ascii");
    // Fill checksum field with 8 spaces before computing checksum
    header.fill(0x20, 148, 156);
    header.write("0", 156, 1, "ascii"); // regular file typeflag
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    if (prefixPart) {
      header.write(prefixPart, 345, 155, "utf8");
    }

    let checksum = 0;
    for (let i = 0; i < 512; i++) {
      checksum += header[i];
    }
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");

    chunks.push(header);
    chunks.push(file.data);

    const remainder = file.data.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }

  // TAR end-of-archive marker: two 512-byte zero blocks
  chunks.push(Buffer.alloc(1024, 0));

  const tarBuffer = Buffer.concat(chunks);
  return zlib.gzipSync(tarBuffer, { level: 6 });
}
