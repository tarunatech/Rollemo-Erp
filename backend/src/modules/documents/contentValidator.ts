import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ApiError } from '../../utils/ApiError.js';

export type SupportedDocumentExtension =
  | '.pdf'
  | '.docx'
  | '.xlsx'
  | '.csv'
  | '.txt'
  | '.png'
  | '.jpg'
  | '.jpeg'
  | '.webp'
  | '.dxf'
  | '.step'
  | '.stp';

export interface ApprovedFormatSpec {
  canonicalMime: string;
  acceptedClientMimes: readonly string[];
  description: string;
}

export const APPROVED_FORMAT_SPECS: Readonly<
  Record<SupportedDocumentExtension, ApprovedFormatSpec>
> = {
  '.pdf': {
    canonicalMime: 'application/pdf',
    acceptedClientMimes: ['application/pdf', 'application/octet-stream'],
    description: 'Engineering drawings, specifications, POs, and commercial attachments',
  },
  '.docx': {
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    acceptedClientMimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream',
    ],
    description: 'Technical specifications and quality/DFM notes',
  },
  '.xlsx': {
    canonicalMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    acceptedClientMimes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/octet-stream',
    ],
    description: 'BOM schedules, costing sheets, and dimensional inspection matrices',
  },
  '.csv': {
    canonicalMime: 'text/csv',
    acceptedClientMimes: ['text/csv', 'application/csv', 'text/plain', 'application/octet-stream'],
    description: 'Tabular part lists and parameter exports',
  },
  '.txt': {
    canonicalMime: 'text/plain',
    acceptedClientMimes: ['text/plain', 'application/octet-stream'],
    description: 'Plain-text engineering and CNC machine notes',
  },
  '.png': {
    canonicalMime: 'image/png',
    acceptedClientMimes: ['image/png', 'application/octet-stream'],
    description: 'Clean lossless part, CAD screenshot, and quality inspection images',
  },
  '.jpg': {
    canonicalMime: 'image/jpeg',
    acceptedClientMimes: ['image/jpeg', 'image/jpg', 'application/octet-stream'],
    description: 'Part and shop-floor inspection photographs',
  },
  '.jpeg': {
    canonicalMime: 'image/jpeg',
    acceptedClientMimes: ['image/jpeg', 'image/jpg', 'application/octet-stream'],
    description: 'Part and shop-floor inspection photographs',
  },
  '.webp': {
    canonicalMime: 'image/webp',
    acceptedClientMimes: ['image/webp', 'application/octet-stream'],
    description: 'Compressed inspection and reference photographs',
  },
  '.dxf': {
    canonicalMime: 'application/dxf',
    acceptedClientMimes: [
      'application/dxf',
      'image/vnd.dxf',
      'image/x-dxf',
      'text/plain',
      'application/octet-stream',
    ],
    description: '2D CAD interchange drawings (ASCII DXF)',
  },
  '.step': {
    canonicalMime: 'model/step',
    acceptedClientMimes: [
      'model/step',
      'application/step',
      'application/p21',
      'text/plain',
      'application/octet-stream',
    ],
    description: '3D CAD ISO-10303-21 Part 21 assembly/die models',
  },
  '.stp': {
    canonicalMime: 'model/step',
    acceptedClientMimes: [
      'model/step',
      'application/step',
      'application/p21',
      'text/plain',
      'application/octet-stream',
    ],
    description: '3D CAD ISO-10303-21 Part 21 assembly/die models',
  },
};

const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_CD_BYTES = 5 * 1024 * 1024;
const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_COMPRESSION_RATIO = 100;
const MAX_CONTENT_TYPES_XML_BYTES = 512 * 1024;
const MAX_OOXML_CORE_XML_BYTES = 2 * 1024 * 1024;
const MAX_PNG_CHUNKS = 10_000;
const PNG_IEND_FULL_CHUNK = Buffer.from([
  0x00, 0x00, 0x00, 0x00,
  0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

const FORBIDDEN_OOXML_ENTRY_EXTENSIONS = /\.(exe|dll|bat|cmd|sh|ps1|js|mjs|vbs|vbe|scr|jar|msi|com|pif|bin)$/i;
const DISALLOWED_TEXT_MARKERS = /(<!doctype\s+html|<html\b|<script\b|<svg\b)/i;

export interface ContentValidationInput {
  filePath: string;
  fileSizeBytes: number;
  originalFilename: string;
  claimedMimeType?: string | null;
}

export interface ContentValidationResult {
  extension: SupportedDocumentExtension;
  canonicalMimeType: string;
}

export function sanitizeOriginalFilename(rawFilename: string): string {
  const baseName = path.posix
    .basename(rawFilename.replace(/\\/g, '/'))
    // Strip ASCII control chars & bidi override characters
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!baseName || baseName === '.' || baseName === '..') {
    throw ApiError.badRequest('A valid filename is required');
  }

  return baseName.slice(0, 255);
}

export function resolveSupportedExtension(filename: string): SupportedDocumentExtension {
  const ext = path.extname(filename).toLowerCase() as SupportedDocumentExtension;
  if (!ext || !Object.prototype.hasOwnProperty.call(APPROVED_FORMAT_SPECS, ext)) {
    throw ApiError.badRequest(`Unsupported or prohibited file extension: "${ext || 'none'}"`);
  }
  return ext;
}

async function readHeadAndTail(
  filePath: string,
  fileSizeBytes: number,
  headBytes = 4096,
  tailBytes = 4096,
): Promise<{ head: Buffer; tail: Buffer }> {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const headLen = Math.min(fileSizeBytes, headBytes);
    const head = Buffer.alloc(headLen);
    if (headLen > 0) {
      await fh.read(head, 0, headLen, 0);
    }

    const tailLen = Math.min(fileSizeBytes, tailBytes);
    const tail = Buffer.alloc(tailLen);
    if (tailLen > 0) {
      await fh.read(tail, 0, tailLen, Math.max(0, fileSizeBytes - tailLen));
    }

    return { head, tail };
  } finally {
    await fh.close();
  }
}

async function validatePdf(filePath: string, fileSizeBytes: number): Promise<void> {
  if (fileSizeBytes < 16) {
    throw ApiError.badRequest('Invalid PDF file: file is too small');
  }
  const { head, tail } = await readHeadAndTail(filePath, fileSizeBytes, 4096, 2048);
  const headText = head.toString('latin1');
  if (!/^%PDF-1\.[0-7]/.test(headText)) {
    throw ApiError.badRequest('Invalid PDF signature');
  }

  const tailText = tail.toString('latin1');
  if (!tailText.includes('%%EOF')) {
    throw ApiError.badRequest('Malformed PDF: missing %%EOF marker');
  }

  const combinedText = `${headText}\n${tailText}`;
  if (!/\bobj\b/.test(combinedText) && !/\/Root\b/.test(combinedText) && !/xref/.test(combinedText)) {
    throw ApiError.badRequest('Malformed PDF: missing PDF object structure');
  }
}

async function validatePng(filePath: string, fileSizeBytes: number): Promise<void> {
  if (fileSizeBytes < 45) {
    throw ApiError.badRequest('Invalid PNG file: file is too small');
  }

  const fh = await fs.promises.open(filePath, 'r');
  try {
    const header = Buffer.alloc(33);
    const { bytesRead: headRead } = await fh.read(header, 0, 33, 0);
    if (headRead < 33) {
      throw ApiError.badRequest('Invalid PNG file: file is too small');
    }

    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!header.subarray(0, 8).equals(sig)) {
      throw ApiError.badRequest('Invalid PNG signature');
    }

    const ihdrLen = header.readUInt32BE(8);
    const ihdrType = header.subarray(12, 16).toString('ascii');
    if (ihdrLen !== 13 || ihdrType !== 'IHDR') {
      throw ApiError.badRequest('Malformed PNG: missing IHDR header');
    }

    const width = header.readUInt32BE(16);
    const height = header.readUInt32BE(20);
    if (width === 0 || height === 0 || width > 100_000 || height > 100_000) {
      throw ApiError.badRequest('Malformed PNG: invalid image dimensions');
    }

    let offset = 8;
    let chunkCount = 0;
    let sawIend = false;
    const chunkHdr = Buffer.alloc(8);

    while (offset < fileSizeBytes) {
      chunkCount += 1;
      if (chunkCount > MAX_PNG_CHUNKS) {
        throw ApiError.badRequest('Malformed PNG: excessive chunk count');
      }
      if (offset + 12 > fileSizeBytes) {
        throw ApiError.badRequest('Malformed PNG: truncated chunk header');
      }

      const { bytesRead } = await fh.read(chunkHdr, 0, 8, offset);
      if (bytesRead < 8) {
        throw ApiError.badRequest('Malformed PNG: truncated chunk header');
      }

      const chunkLen = chunkHdr.readUInt32BE(0);
      const chunkType = chunkHdr.subarray(4, 8).toString('ascii');
      if (!/^[A-Za-z]{4}$/.test(chunkType)) {
        throw ApiError.badRequest('Malformed PNG: invalid chunk type');
      }

      const chunkTotal = 12 + chunkLen;
      if (offset + chunkTotal > fileSizeBytes) {
        throw ApiError.badRequest('Malformed PNG: chunk exceeds file bounds');
      }

      if (chunkType === 'IEND') {
        if (chunkLen !== 0) {
          throw ApiError.badRequest('Malformed PNG: invalid IEND chunk length');
        }
        const iendBuf = Buffer.alloc(12);
        await fh.read(iendBuf, 0, 12, offset);
        if (!iendBuf.equals(PNG_IEND_FULL_CHUNK)) {
          throw ApiError.badRequest('Malformed PNG: invalid IEND chunk CRC');
        }
        offset += chunkTotal;
        sawIend = true;
        break;
      }

      offset += chunkTotal;
    }

    if (!sawIend || offset !== fileSizeBytes) {
      throw ApiError.badRequest('Malformed PNG: missing or non-terminal IEND chunk');
    }
  } finally {
    await fh.close();
  }
}

async function validateJpeg(filePath: string, fileSizeBytes: number): Promise<void> {
  if (fileSizeBytes < 12) {
    throw ApiError.badRequest('Invalid JPEG file: file is too small');
  }
  const { head, tail } = await readHeadAndTail(filePath, fileSizeBytes, 64, 16);
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) {
    throw ApiError.badRequest('Invalid JPEG SOI signature');
  }
  if (tail[tail.length - 2] !== 0xff || tail[tail.length - 1] !== 0xd9) {
    throw ApiError.badRequest('Malformed JPEG: missing EOI marker');
  }
}

async function validateWebp(filePath: string, fileSizeBytes: number): Promise<void> {
  if (fileSizeBytes < 20) {
    throw ApiError.badRequest('Invalid WEBP file: file is too small');
  }
  const { head } = await readHeadAndTail(filePath, fileSizeBytes, 20, 0);
  if (
    head.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    head.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw ApiError.badRequest('Invalid WEBP container signature');
  }
  const riffPayloadSize = head.readUInt32LE(4);
  if (riffPayloadSize + 8 !== fileSizeBytes) {
    throw ApiError.badRequest('Malformed WEBP: inconsistent RIFF payload length');
  }
  const chunkTag = head.subarray(12, 16).toString('ascii');
  if (chunkTag !== 'VP8 ' && chunkTag !== 'VP8L' && chunkTag !== 'VP8X') {
    throw ApiError.badRequest('Malformed WEBP: unsupported bitstream chunk');
  }
}

interface TextStreamScanSummary {
  headText: string;
  tailText: string;
  hasNonWhitespace: boolean;
}

async function scanUtf8TextFileIncremental(
  filePath: string,
  fileSizeBytes: number,
  onWindow?: (windowText: string) => void,
): Promise<TextStreamScanSummary> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const fh = await fs.promises.open(filePath, 'r');
  const chunkSize = 64 * 1024;
  const buf = Buffer.alloc(chunkSize);
  const OVERLAP_CHARS = 256;
  const BOUNDARY_SLICE = 1024;

  let offset = 0;
  let headText = '';
  let tailText = '';
  let windowOverlap = '';
  let hasNonWhitespace = false;

  const processDecodedSegment = (segment: string): void => {
    if (!segment) return;
    if (!hasNonWhitespace && /\S/.test(segment)) {
      hasNonWhitespace = true;
    }
    if (headText.length < BOUNDARY_SLICE) {
      headText += segment.slice(0, BOUNDARY_SLICE - headText.length);
    }
    tailText = (tailText + segment).slice(-BOUNDARY_SLICE);

    const combinedWindow = windowOverlap + segment;
    if (DISALLOWED_TEXT_MARKERS.test(combinedWindow)) {
      throw ApiError.badRequest('HTML, SVG, and script payloads are not permitted');
    }
    if (onWindow) {
      onWindow(combinedWindow);
    }
    windowOverlap = combinedWindow.slice(-OVERLAP_CHARS);
  };

  try {
    while (offset < fileSizeBytes) {
      const toRead = Math.min(chunkSize, fileSizeBytes - offset);
      const { bytesRead } = await fh.read(buf, 0, toRead, offset);
      if (bytesRead === 0) break;
      const slice = buf.subarray(0, bytesRead);

      for (let i = 0; i < slice.length; i++) {
        const b = slice[i]!;
        if (b === 0x00 || (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d)) {
          throw ApiError.badRequest('Text file contains prohibited binary/control bytes');
        }
      }

      const decoded = decoder.decode(slice, { stream: offset + bytesRead < fileSizeBytes });
      processDecodedSegment(decoded);
      offset += bytesRead;
    }
    const trailing = decoder.decode();
    processDecodedSegment(trailing);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw ApiError.badRequest('Text file is not valid UTF-8 text');
  } finally {
    await fh.close();
  }

  return { headText, tailText, hasNonWhitespace };
}

async function validatePlainTextOrCsv(
  filePath: string,
  fileSizeBytes: number,
  kind: 'txt' | 'csv',
): Promise<void> {
  const { head } = await readHeadAndTail(filePath, fileSizeBytes, 512, 0);
  if (head.subarray(0, 2).toString('ascii') === 'MZ' || head.subarray(0, 4).toString('latin1') === '\x7fELF') {
    throw ApiError.badRequest('Executable binary payload rejected');
  }

  const summary = await scanUtf8TextFileIncremental(filePath, fileSizeBytes);
  if (!summary.hasNonWhitespace) {
    throw ApiError.badRequest('Text file contains no printable content');
  }

  const leadingTrimmed = summary.headText.trimStart();
  if (/^#!/.test(leadingTrimmed)) {
    throw ApiError.badRequest('HTML, SVG, and script payloads are not permitted');
  }

  if (kind === 'csv') {
    if (/^ISO-10303-21;/i.test(leadingTrimmed) || /^0\r?\nSECTION\r?\n2\r?\n/i.test(leadingTrimmed)) {
      throw ApiError.badRequest('File content appears to be CAD data rather than CSV');
    }
  }
}

async function validateDxf(filePath: string, fileSizeBytes: number): Promise<void> {
  let hasSectionHeader = false;
  let hasEndSec = false;

  const summary = await scanUtf8TextFileIncremental(filePath, fileSizeBytes, (windowText) => {
    const normalized = windowText.replace(/\r\n/g, '\n');
    if (
      !hasSectionHeader &&
      /(^|\n)\s*0\nSECTION\n\s*2\n(HEADER|CLASSES|TABLES|BLOCKS|ENTITIES|OBJECTS)\b/.test(normalized)
    ) {
      hasSectionHeader = true;
    }
    if (!hasEndSec && /(^|\n)\s*0\nENDSEC\b/.test(normalized)) {
      hasEndSec = true;
    }
  });

  if (/^#!/.test(summary.headText.trimStart())) {
    throw ApiError.badRequest('HTML, SVG, and script payloads are not permitted');
  }

  const tailNormalized = summary.tailText.replace(/\r\n/g, '\n').trimEnd();
  const hasEof = /(^|\n)\s*0\nEOF\s*$/.test(tailNormalized);
  if (!hasSectionHeader || !hasEndSec || !hasEof) {
    throw ApiError.badRequest('Invalid ASCII DXF structural markers');
  }
}

async function validateStep(filePath: string, fileSizeBytes: number): Promise<void> {
  let hasHeader = false;
  let hasData = false;
  let hasEndSec = false;

  const summary = await scanUtf8TextFileIncremental(filePath, fileSizeBytes, (windowText) => {
    if (!hasHeader && /\bHEADER\s*;/.test(windowText)) hasHeader = true;
    if (!hasData && /\bDATA\s*;/.test(windowText)) hasData = true;
    if (!hasEndSec && /\bENDSEC\s*;/.test(windowText)) hasEndSec = true;
  });

  const headTrimmed = summary.headText.trimStart();
  const tailTrimmed = summary.tailText.trimEnd();
  if (
    !headTrimmed.startsWith('ISO-10303-21;') ||
    !hasHeader ||
    !hasData ||
    !hasEndSec ||
    !/END-ISO-10303-21\s*;\s*$/.test(tailTrimmed)
  ) {
    throw ApiError.badRequest('Invalid STEP Part 21 header or structural markers');
  }
}

interface CentralDirectoryEntry {
  entryName: string;
  generalPurposeBitFlag: number;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

async function boundedInflateZipEntry(
  fh: fs.promises.FileHandle,
  fileSizeBytes: number,
  entry: CentralDirectoryEntry,
  maxOutputBytes: number,
): Promise<Buffer> {
  const {
    entryName,
    generalPurposeBitFlag,
    compressionMethod,
    crc32,
    compressedSize,
    uncompressedSize,
    localHeaderOffset,
  } = entry;

  if (localHeaderOffset + 30 > fileSizeBytes) {
    throw ApiError.badRequest('Corrupt OOXML archive: invalid local header offset');
  }
  const lfh = Buffer.alloc(30);
  await fh.read(lfh, 0, 30, localHeaderOffset);
  if (lfh.readUInt32LE(0) !== 0x04034b50) {
    throw ApiError.badRequest('Corrupt OOXML archive: missing local header signature');
  }

  const lfhFlags = lfh.readUInt16LE(6);
  const lfhCompressionMethod = lfh.readUInt16LE(8);
  const lfhCrc32 = lfh.readUInt32LE(14);
  const lfhCompressedSize = lfh.readUInt32LE(18);
  const lfhUncompressedSize = lfh.readUInt32LE(22);
  const nameLen = lfh.readUInt16LE(26);
  const extraLen = lfh.readUInt16LE(28);
  const dataOffset = localHeaderOffset + 30 + nameLen + extraLen;

  if (dataOffset > fileSizeBytes) {
    throw ApiError.badRequest('Corrupt OOXML archive: invalid local header name/extra length');
  }
  const lfhNameBuf = Buffer.alloc(nameLen);
  if (nameLen > 0) {
    await fh.read(lfhNameBuf, 0, nameLen, localHeaderOffset + 30);
  }
  if (lfhNameBuf.toString('utf8') !== entryName) {
    throw ApiError.badRequest('Corrupt OOXML archive: local header filename mismatch');
  }

  if ((lfhFlags & 0x0001) !== 0 || (generalPurposeBitFlag & 0x0001) !== 0) {
    throw ApiError.badRequest('Encrypted OOXML entries are not permitted');
  }
  if (lfhCompressionMethod !== compressionMethod) {
    throw ApiError.badRequest('Corrupt OOXML archive: compression method mismatch');
  }

  const usesDataDescriptor = ((lfhFlags | generalPurposeBitFlag) & 0x0008) !== 0;
  if (!usesDataDescriptor) {
    if (
      lfhCrc32 !== crc32 ||
      lfhCompressedSize !== compressedSize ||
      lfhUncompressedSize !== uncompressedSize
    ) {
      throw ApiError.badRequest('Corrupt OOXML archive: local header and central directory disagree');
    }
  }

  if (compressedSize > maxOutputBytes || uncompressedSize > maxOutputBytes) {
    throw ApiError.badRequest(`OOXML entry "${entryName}" exceeds safety size limit`);
  }
  if (dataOffset + compressedSize > fileSizeBytes) {
    throw ApiError.badRequest('Corrupt OOXML archive: truncated entry payload');
  }

  const compressedBuf = Buffer.alloc(compressedSize);
  await fh.read(compressedBuf, 0, compressedSize, dataOffset);

  let outBuf: Buffer;
  if (compressionMethod === 0) {
    outBuf = compressedBuf;
  } else if (compressionMethod === 8) {
    outBuf = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let actualOut = 0;
      const inflate = zlib.createInflateRaw({ maxOutputLength: maxOutputBytes + 1 });

      inflate.on('data', (chunk: Buffer) => {
        actualOut += chunk.length;
        if (actualOut > maxOutputBytes) {
          inflate.destroy(ApiError.badRequest('OOXML archive triggered decompression limit'));
          return;
        }
        chunks.push(chunk);
      });
      inflate.on('error', (err) => {
        reject(
          err instanceof ApiError
            ? err
            : ApiError.badRequest('Corrupt or malicious OOXML compressed entry'),
        );
      });
      inflate.on('end', () => resolve(Buffer.concat(chunks)));
      inflate.end(compressedBuf);
    });
  } else {
    throw ApiError.badRequest('Unsupported OOXML ZIP compression method');
  }

  if (outBuf.length !== uncompressedSize || zlib.crc32(outBuf) >>> 0 !== crc32) {
    throw ApiError.badRequest(`Corrupt OOXML entry "${entryName}": CRC32 or length verification failed`);
  }

  return outBuf;
}

async function validateOoxml(
  filePath: string,
  fileSizeBytes: number,
  expectedKind: 'docx' | 'xlsx',
): Promise<void> {
  if (fileSizeBytes < 64) {
    throw ApiError.badRequest('Invalid OOXML document: file is too small');
  }

  const fh = await fs.promises.open(filePath, 'r');
  try {
    const localSig = Buffer.alloc(4);
    await fh.read(localSig, 0, 4, 0);
    if (localSig.readUInt32LE(0) !== 0x04034b50) {
      throw ApiError.badRequest('Invalid OOXML archive signature');
    }

    const tailSize = Math.min(fileSizeBytes, 65_557);
    const tailOffset = fileSizeBytes - tailSize;
    const tail = Buffer.alloc(tailSize);
    await fh.read(tail, 0, tailSize, tailOffset);

    let eocdIndex = -1;
    for (let i = tailSize - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocdIndex = i;
        break;
      }
    }
    if (eocdIndex === -1) {
      throw ApiError.badRequest('Invalid OOXML archive: missing end-of-central-directory');
    }

    const diskNumber = tail.readUInt16LE(eocdIndex + 4);
    const cdDisk = tail.readUInt16LE(eocdIndex + 6);
    const diskEntryCount = tail.readUInt16LE(eocdIndex + 8);
    const entryCount = tail.readUInt16LE(eocdIndex + 10);
    const cdSize = tail.readUInt32LE(eocdIndex + 12);
    const cdOffset = tail.readUInt32LE(eocdIndex + 16);

    if (diskNumber !== 0 || cdDisk !== 0 || diskEntryCount !== entryCount) {
      throw ApiError.badRequest('Multi-disk ZIP archives are not permitted');
    }
    if (entryCount === 0 || entryCount > MAX_ZIP_ENTRIES) {
      throw ApiError.badRequest('OOXML archive entry count exceeds permitted safety bound');
    }
    if (cdSize === 0 || cdSize > MAX_ZIP_CD_BYTES || cdOffset + cdSize > tailOffset + eocdIndex) {
      throw ApiError.badRequest('Invalid OOXML central directory bounds');
    }

    const cdBuf = Buffer.alloc(cdSize);
    await fh.read(cdBuf, 0, cdSize, cdOffset);

    const exactEntryNames = new Set<string>();
    const normalizedEntryNames = new Set<string>();
    const requiredMeta = new Map<string, CentralDirectoryEntry>();
    let totalDeclaredUncompressed = 0;

    const primaryDocEntry = expectedKind === 'docx' ? 'word/document.xml' : 'xl/workbook.xml';
    const requiredSet = new Set(['[Content_Types].xml', '_rels/.rels', primaryDocEntry]);

    let pos = 0;
    let parsedEntries = 0;
    while (pos + 46 <= cdBuf.length && parsedEntries < entryCount) {
      if (cdBuf.readUInt32LE(pos) !== 0x02014b50) {
        throw ApiError.badRequest('Corrupt OOXML central directory header');
      }

      const generalPurposeBitFlag = cdBuf.readUInt16LE(pos + 8);
      const compressionMethod = cdBuf.readUInt16LE(pos + 10);
      const crc32 = cdBuf.readUInt32LE(pos + 16);
      const compressedSize = cdBuf.readUInt32LE(pos + 20);
      const uncompressedSize = cdBuf.readUInt32LE(pos + 24);
      const nameLen = cdBuf.readUInt16LE(pos + 28);
      const extraLen = cdBuf.readUInt16LE(pos + 30);
      const commentLen = cdBuf.readUInt16LE(pos + 32);
      const localHeaderOffset = cdBuf.readUInt32LE(pos + 42);

      if (pos + 46 + nameLen + extraLen + commentLen > cdBuf.length) {
        throw ApiError.badRequest('Truncated OOXML central directory entry');
      }

      const entryName = cdBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
      if (
        !entryName ||
        entryName.includes('\0') ||
        entryName.includes('\\') ||
        entryName.includes('//') ||
        entryName.startsWith('/') ||
        entryName.split('/').includes('..') ||
        entryName.split('/').includes('.')
      ) {
        throw ApiError.badRequest('OOXML archive contains unsafe path entry');
      }

      const normalizedName = entryName.toLowerCase();
      if (exactEntryNames.has(entryName) || normalizedEntryNames.has(normalizedName)) {
        throw ApiError.badRequest(`OOXML archive contains duplicate entry "${entryName}"`);
      }
      exactEntryNames.add(entryName);
      normalizedEntryNames.add(normalizedName);

      if (FORBIDDEN_OOXML_ENTRY_EXTENSIONS.test(entryName)) {
        throw ApiError.badRequest('OOXML archive contains prohibited embedded script/binary entry');
      }

      totalDeclaredUncompressed += uncompressedSize;
      if (totalDeclaredUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw ApiError.badRequest('OOXML archive exceeds maximum safe uncompressed size');
      }
      if (uncompressedSize > 65_536 && uncompressedSize / Math.max(compressedSize, 1) > MAX_ZIP_COMPRESSION_RATIO) {
        throw ApiError.badRequest('OOXML archive rejected due to suspicious compression ratio');
      }

      if (requiredSet.has(entryName)) {
        requiredMeta.set(entryName, {
          entryName,
          generalPurposeBitFlag,
          compressionMethod,
          crc32,
          compressedSize,
          uncompressedSize,
          localHeaderOffset,
        });
      }

      pos += 46 + nameLen + extraLen + commentLen;
      parsedEntries++;
    }

    if (parsedEntries !== entryCount || pos !== cdBuf.length) {
      throw ApiError.badRequest('Corrupt OOXML archive: central directory length or entry count mismatch');
    }

    for (const reqEntry of requiredSet) {
      if (!exactEntryNames.has(reqEntry) || !requiredMeta.has(reqEntry)) {
        throw ApiError.badRequest(
          `Invalid ${expectedKind.toUpperCase()} document: missing required entry "${reqEntry}"`,
        );
      }
    }

    const contentTypesBuf = await boundedInflateZipEntry(
      fh,
      fileSizeBytes,
      requiredMeta.get('[Content_Types].xml')!,
      MAX_CONTENT_TYPES_XML_BYTES,
    );
    const contentTypesText = contentTypesBuf.toString('utf8');
    if (!contentTypesText.includes('<Types')) {
      throw ApiError.badRequest('Malformed OOXML [Content_Types].xml');
    }
    const expectedMimeToken =
      expectedKind === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    if (!contentTypesText.includes(expectedMimeToken)) {
      throw ApiError.badRequest(
        `OOXML content types do not match ${expectedKind.toUpperCase()} specification`,
      );
    }

    const relsBuf = await boundedInflateZipEntry(
      fh,
      fileSizeBytes,
      requiredMeta.get('_rels/.rels')!,
      MAX_CONTENT_TYPES_XML_BYTES,
    );
    if (!relsBuf.toString('utf8').includes('<Relationships')) {
      throw ApiError.badRequest('Malformed OOXML _rels/.rels');
    }

    const primaryBuf = await boundedInflateZipEntry(
      fh,
      fileSizeBytes,
      requiredMeta.get(primaryDocEntry)!,
      MAX_OOXML_CORE_XML_BYTES,
    );
    const primaryText = primaryBuf.toString('utf8');
    if (expectedKind === 'docx') {
      if (!/(<w:document\b|<document\b)/.test(primaryText)) {
        throw ApiError.badRequest('Malformed DOCX word/document.xml');
      }
    } else if (!/<workbook\b/.test(primaryText)) {
      throw ApiError.badRequest('Malformed XLSX xl/workbook.xml');
    }
  } finally {
    await fh.close();
  }
}

export async function validateUploadedContent(
  input: ContentValidationInput,
): Promise<ContentValidationResult> {
  if (input.fileSizeBytes <= 0) {
    throw ApiError.badRequest('Uploaded file must not be empty');
  }

  const sanitizedName = sanitizeOriginalFilename(input.originalFilename);
  const ext = resolveSupportedExtension(sanitizedName);
  const spec = APPROVED_FORMAT_SPECS[ext];

  if (input.claimedMimeType) {
    const claimed = input.claimedMimeType.split(';')[0]?.trim().toLowerCase();
    if (claimed && !spec.acceptedClientMimes.includes(claimed)) {
      throw ApiError.badRequest(
        `Claimed MIME type "${claimed}" does not match file extension "${ext}"`,
      );
    }
  }

  switch (ext) {
    case '.pdf':
      await validatePdf(input.filePath, input.fileSizeBytes);
      break;
    case '.png':
      await validatePng(input.filePath, input.fileSizeBytes);
      break;
    case '.jpg':
    case '.jpeg':
      await validateJpeg(input.filePath, input.fileSizeBytes);
      break;
    case '.webp':
      await validateWebp(input.filePath, input.fileSizeBytes);
      break;
    case '.docx':
      await validateOoxml(input.filePath, input.fileSizeBytes, 'docx');
      break;
    case '.xlsx':
      await validateOoxml(input.filePath, input.fileSizeBytes, 'xlsx');
      break;
    case '.txt':
      await validatePlainTextOrCsv(input.filePath, input.fileSizeBytes, 'txt');
      break;
    case '.csv':
      await validatePlainTextOrCsv(input.filePath, input.fileSizeBytes, 'csv');
      break;
    case '.dxf':
      await validateDxf(input.filePath, input.fileSizeBytes);
      break;
    case '.step':
    case '.stp':
      await validateStep(input.filePath, input.fileSizeBytes);
      break;
  }

  return {
    extension: ext,
    canonicalMimeType: spec.canonicalMime,
  };
}
