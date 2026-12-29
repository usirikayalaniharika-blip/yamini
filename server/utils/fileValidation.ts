import crypto from 'node:crypto';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import {
  RESUME_MAX_FILE_BYTES,
  type ResumeMimeType,
} from '../../shared/types.ts';

export const RESUMES_BUCKET = 'resumes';
export const MAX_RESUME_FILE_BYTES = RESUME_MAX_FILE_BYTES;
export const PDF_MIME: ResumeMimeType = 'application/pdf';
export const DOCX_MIME: ResumeMimeType =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Matches public.resume_versions.storage_path CHECK and storage.objects INSERT policy
 * in supabase/migrations/002_resume_intelligence.sql identically.
 */
export const STORAGE_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(pdf|docx)$/;

const MAX_DOCX_ENTRIES = 500;
const MAX_DOCX_SINGLE_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 100;
const MIN_PDF_BYTES = 64;
const MIN_DOCX_BYTES = 128;

const SUSPICIOUS_DOCX_ENTRY_PATTERNS: RegExp[] = [
  /vbaproject\.bin$/i,
  /\.xlsm$/i,
  /\.docm$/i,
  /\.exe$/i,
  /\.dll$/i,
  /\.js$/i,
  /\.vbs$/i,
  /\.ps1$/i,
  /\.bat$/i,
  /\.cmd$/i,
  /\.sh$/i,
  /(?:^|\/)activex\//i,
];

const DANGEROUS_XML_DECLARATION_REGEX = /<!(?:DOCTYPE|ENTITY)\b/i;

export interface ValidatedResumeFile {
  ext: 'pdf' | 'docx';
  mimeType: ResumeMimeType;
  fileSize: number;
  fileHash: string;
  sanitizedFilename: string;
}

export class FileValidationError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'FileValidationError';
    this.status = status;
    this.code = code;
  }
}

export function isLowercaseUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function isValidStoragePathForResume(
  storagePath: string,
  studentId: string,
  resumeId: string,
): boolean {
  const normStudent = studentId.toLowerCase();
  const normResume = resumeId.toLowerCase();
  if (!isLowercaseUuid(normStudent) || !isLowercaseUuid(normResume)) return false;
  if (storagePath.length > 512 || storagePath.includes('..')) return false;
  if (!STORAGE_PATH_REGEX.test(storagePath)) return false;
  return storagePath.startsWith(`${normStudent}/${normResume}/`);
}

/**
 * Removes directory components, control chars, and path separators from the
 * student-supplied filename while keeping a safe readable display name.
 */
export function sanitizeOriginalFilename(rawName: string, fallbackExt: 'pdf' | 'docx'): string {
  const base = rawName.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return `resume.${fallbackExt}`;
  }

  if (cleaned.length <= 255) {
    return cleaned;
  }

  const extSuffix = `.${fallbackExt}`;
  const lower = cleaned.toLowerCase();
  if (lower.endsWith(extSuffix)) {
    const stem = cleaned.slice(0, 255 - extSuffix.length).trim() || 'resume';
    return `${stem}${extSuffix}`;
  }
  return cleaned.slice(0, 255);
}

/**
 * Extracts strictly allowed extension from the filename (never trusts double tricks).
 */
export function extractAllowedExtension(rawName: string): 'pdf' | 'docx' | null {
  const base = rawName.split(/[\\/]/).pop()?.trim().toLowerCase() ?? '';
  if (!base || base.includes('\0')) return null;
  if (base.endsWith('.pdf')) return 'pdf';
  if (base.endsWith('.docx')) return 'docx';
  return null;
}

export function expectedMimeForExtension(ext: 'pdf' | 'docx'): ResumeMimeType {
  return ext === 'pdf' ? PDF_MIME : DOCX_MIME;
}

/**
 * Generates a non-predictable server-side storage path scoped strictly under
 * <student_uuid>/<resume_uuid>/<generated_filename>.(pdf|docx).
 */
export function buildResumeStoragePath(
  studentId: string,
  resumeId: string,
  ext: 'pdf' | 'docx',
): string {
  const normStudent = studentId.trim().toLowerCase();
  const normResume = resumeId.trim().toLowerCase();

  if (!isLowercaseUuid(normStudent) || !isLowercaseUuid(normResume)) {
    throw new FileValidationError(400, 'INVALID_IDENTIFIER', 'Invalid student or resume identifier.');
  }

  const generatedName = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const fullPath = `${normStudent}/${normResume}/${generatedName}`;

  if (!STORAGE_PATH_REGEX.test(fullPath) || fullPath.length > 512 || fullPath.includes('..')) {
    throw new FileValidationError(500, 'STORAGE_PATH_ERROR', 'Unable to generate a safe storage path.');
  }

  return fullPath;
}

export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Validates PDF header magic bytes, version marker, minimum length, and EOF trailer.
 */
export function validatePdfBuffer(buffer: Buffer): void {
  if (buffer.length < MIN_PDF_BYTES) {
    throw new FileValidationError(400, 'CORRUPTED_FILE', 'The uploaded PDF file appears empty or corrupted.');
  }

  // Must start strictly with %PDF-1.x or %PDF-2.x (blocks polyglot/junk prefixes)
  const header = buffer.subarray(0, 8).toString('latin1');
  if (!/^%PDF-[12]\.\d/.test(header)) {
    throw new FileValidationError(
      400,
      'INVALID_FILE_SIGNATURE',
      'The file content does not match a valid PDF document signature.',
    );
  }

  // Verify %%EOF marker exists near the end of the file (blocks truncated uploads)
  const tailStart = Math.max(0, buffer.length - 2048);
  const tail = buffer.subarray(tailStart).toString('latin1');
  if (!tail.includes('%%EOF')) {
    throw new FileValidationError(
      400,
      'CORRUPTED_FILE',
      'The uploaded PDF file appears incomplete or corrupted.',
    );
  }
}

async function readZipEntryBounded(
  entry: JSZip.JSZipObject,
  maxBytes: number,
): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      stream.removeAllListeners();
      reject(err);
    };

    const stream = entry.nodeStream();

    stream.on('data', (chunk: Buffer | Uint8Array) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        if ('destroy' in stream && typeof (stream as { destroy?: unknown }).destroy === 'function') {
          (stream as unknown as { destroy: () => void }).destroy();
        }
        fail(
          new FileValidationError(
            400,
            'SUSPICIOUS_FILE',
            'The uploaded DOCX archive exceeds safe expansion limits.',
          ),
        );
        return;
      }
      chunks.push(buf);
    });

    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    stream.on('error', () => {
      fail(
        new FileValidationError(
          400,
          'CORRUPTED_FILE',
          'The uploaded DOCX archive could not be safely read.',
        ),
      );
    });
  });
}

/**
 * Validates DOCX ZIP magic bytes, archive integrity, safe entry paths, anti-bomb
 * expansion bounds, required OOXML files, safe XML declarations, and readable
 * document content via mammoth.
 */
export async function validateDocxBuffer(buffer: Buffer): Promise<void> {
  if (buffer.length < MIN_DOCX_BYTES) {
    throw new FileValidationError(400, 'CORRUPTED_FILE', 'The uploaded DOCX file appears empty or corrupted.');
  }

  // Standard ZIP local file header signature: PK\x03\x04
  if (
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new FileValidationError(
      400,
      'INVALID_FILE_SIGNATURE',
      'The file content does not match a valid DOCX document signature.',
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  } catch {
    throw new FileValidationError(
      400,
      'CORRUPTED_FILE',
      'The uploaded DOCX file is corrupted or is not a valid ZIP archive.',
    );
  }

  const entries = Object.values(zip.files);
  if (entries.length === 0 || entries.length > MAX_DOCX_ENTRIES) {
    throw new FileValidationError(
      400,
      'SUSPICIOUS_FILE',
      'The uploaded DOCX file contains an invalid number of archive entries.',
    );
  }

  let hasContentTypes = false;
  let hasRootRels = false;
  let hasDocumentXml = false;

  for (const entry of entries) {
    const name = entry.name;

    if (
      name.includes('\0') ||
      name.includes('..') ||
      name.startsWith('/') ||
      name.includes('\\')
    ) {
      throw new FileValidationError(
        400,
        'SUSPICIOUS_FILE',
        'The uploaded DOCX archive contains unsafe file paths.',
      );
    }

    if (SUSPICIOUS_DOCX_ENTRY_PATTERNS.some((pattern) => pattern.test(name))) {
      throw new FileValidationError(
        400,
        'SUSPICIOUS_FILE',
        'Macro-enabled or executable content inside DOCX files is not allowed.',
      );
    }

    if (name === '[Content_Types].xml') hasContentTypes = true;
    if (name === '_rels/.rels') hasRootRels = true;
    if (name === 'word/document.xml') hasDocumentXml = true;
  }

  if (!hasContentTypes || !hasRootRels || !hasDocumentXml) {
    throw new FileValidationError(
      400,
      'INVALID_DOCX_STRUCTURE',
      'The uploaded file is missing required DOCX document components.',
    );
  }

  // Stream-validate uncompressed byte budgets across all non-directory entries
  // (defends against forged central-directory headers / zip bombs).
  let totalUncompressed = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    const remainingBudget = Math.min(
      MAX_DOCX_SINGLE_ENTRY_BYTES,
      MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES - totalUncompressed,
    );
    if (remainingBudget < 0) {
      throw new FileValidationError(
        400,
        'SUSPICIOUS_FILE',
        'The uploaded DOCX archive exceeds safe expansion limits.',
      );
    }
    const content = await readZipEntryBounded(entry, remainingBudget);
    totalUncompressed += content.length;

    if (totalUncompressed > MAX_DOCX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new FileValidationError(
        400,
        'SUSPICIOUS_FILE',
        'The uploaded DOCX archive exceeds safe expansion limits.',
      );
    }

    if (entry.name.toLowerCase().endsWith('.xml') || entry.name.toLowerCase().endsWith('.rels')) {
      const xmlText = content.toString('utf8');
      if (DANGEROUS_XML_DECLARATION_REGEX.test(xmlText)) {
        throw new FileValidationError(
          400,
          'SUSPICIOUS_FILE',
          'The uploaded DOCX file contains disallowed XML declarations.',
        );
      }
    }

    if (entry.name === '[Content_Types].xml') {
      const ctText = content.toString('utf8');
      if (/macroenabled/i.test(ctText)) {
        throw new FileValidationError(
          400,
          'SUSPICIOUS_FILE',
          'Macro-enabled Word documents are not allowed.',
        );
      }
      if (!ctText.includes('wordprocessingml')) {
        throw new FileValidationError(
          400,
          'INVALID_DOCX_STRUCTURE',
          'The uploaded ZIP archive is not a Word (DOCX) document.',
        );
      }
    }

    if (entry.name === 'word/document.xml') {
      const docXml = content.toString('utf8');
      if (!docXml.includes('<w:document') && !docXml.includes(':document')) {
        throw new FileValidationError(
          400,
          'INVALID_DOCX_STRUCTURE',
          'The uploaded DOCX document body is invalid.',
        );
      }
    }
  }

  if (buffer.length > 0 && totalUncompressed / buffer.length > MAX_COMPRESSION_RATIO) {
    throw new FileValidationError(
      400,
      'SUSPICIOUS_FILE',
      'The uploaded DOCX archive has an unsafe compression ratio.',
    );
  }

  // Confirm mammoth can parse the document and that it contains readable text
  let extractedText = '';
  try {
    const result = await mammoth.extractRawText({ buffer });
    extractedText = (result.value ?? '').trim();
  } catch {
    throw new FileValidationError(
      400,
      'CORRUPTED_FILE',
      'The uploaded DOCX document could not be parsed.',
    );
  }

  if (extractedText.length === 0) {
    throw new FileValidationError(
      400,
      'EMPTY_DOCUMENT',
      'The uploaded DOCX file does not contain readable text.',
    );
  }
}

export async function validateResumeUpload(input: {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}): Promise<ValidatedResumeFile> {
  if (!input.buffer || input.buffer.length === 0) {
    throw new FileValidationError(400, 'EMPTY_FILE', 'The uploaded file is empty.');
  }

  if (input.buffer.length > MAX_RESUME_FILE_BYTES) {
    throw new FileValidationError(
      413,
      'FILE_TOO_LARGE',
      'Resume file exceeds the maximum allowed size of 10 MB.',
    );
  }

  const ext = extractAllowedExtension(input.originalname);
  if (!ext) {
    throw new FileValidationError(
      400,
      'INVALID_FILE_TYPE',
      'Only PDF (.pdf) and Word (.docx) resume files are allowed.',
    );
  }

  const expectedMime = expectedMimeForExtension(ext);
  const declaredMime = (input.mimetype ?? '').trim().toLowerCase();
  if (declaredMime !== expectedMime) {
    throw new FileValidationError(
      400,
      'INVALID_MIME_TYPE',
      `File type mismatch: .${ext} files must be uploaded with MIME type ${expectedMime}.`,
    );
  }

  if (ext === 'pdf') {
    validatePdfBuffer(input.buffer);
  } else {
    await validateDocxBuffer(input.buffer);
  }

  const sanitizedFilename = sanitizeOriginalFilename(input.originalname, ext);
  const fileHash = computeSha256Hex(input.buffer);

  return {
    ext,
    mimeType: expectedMime,
    fileSize: input.buffer.length,
    fileHash,
    sanitizedFilename,
  };
}
