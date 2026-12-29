import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import {
  DOCX_MIME,
  MAX_RESUME_FILE_BYTES,
  PDF_MIME,
  validateDocxBuffer,
  validatePdfBuffer,
} from '../utils/fileValidation.ts';
import type { ResumeMimeType } from '../../shared/types.ts';

export const MAX_EXTRACTED_CHARS = 32_000;
export const MIN_EXTRACTED_CHARS = 40;
export const MAX_PDF_PAGES = 20;

export class DocumentExtractionError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'DocumentExtractionError';
    this.status = status;
    this.code = code;
  }
}

export interface ExtractedResumeText {
  text: string;
  sourceType: 'pdf' | 'docx';
  extractedChars: number;
  truncated: boolean;
  pageCount?: number;
}

/**
 * Strips non-printable ASCII control chars while preserving readable newlines
 * and collapsing excessive blank lines.
 */
export function normalizeExtractedResumeText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function finalizeText(
  raw: string,
  sourceType: 'pdf' | 'docx',
  pageCount?: number,
): ExtractedResumeText {
  const normalized = normalizeExtractedResumeText(raw);

  if (normalized.length < MIN_EXTRACTED_CHARS) {
    if (sourceType === 'pdf') {
      throw new DocumentExtractionError(
        422,
        'SCANNED_PDF_NO_TEXT',
        'No readable text could be extracted from this PDF. It may be a scanned or image-only document. Please upload a text-based PDF or DOCX resume.',
      );
    }
    throw new DocumentExtractionError(
      422,
      'EMPTY_DOCUMENT_TEXT',
      'Not enough readable text could be extracted from this DOCX resume. Please check the file contents and re-upload.',
    );
  }

  const truncated = normalized.length > MAX_EXTRACTED_CHARS;
  const bounded = truncated ? normalized.slice(0, MAX_EXTRACTED_CHARS) : normalized;

  return {
    text: bounded,
    sourceType,
    extractedChars: normalized.length,
    truncated,
    ...(pageCount !== undefined ? { pageCount } : {}),
  };
}

/**
 * Extracts readable text from a validated PDF or DOCX buffer retrieved from
 * private Supabase Storage. Enforces page, byte, and output-character limits.
 */
export async function extractResumeText(
  buffer: Buffer,
  fileType: ResumeMimeType,
): Promise<ExtractedResumeText> {
  if (!buffer || buffer.length === 0) {
    throw new DocumentExtractionError(
      422,
      'EMPTY_DOCUMENT_TEXT',
      'The stored resume file is empty and cannot be analyzed.',
    );
  }

  if (buffer.length > MAX_RESUME_FILE_BYTES) {
    throw new DocumentExtractionError(
      413,
      'FILE_TOO_LARGE',
      'The stored resume file exceeds the 10 MB processing limit.',
    );
  }

  if (fileType === PDF_MIME) {
    try {
      validatePdfBuffer(buffer);
    } catch {
      throw new DocumentExtractionError(
        422,
        'INVALID_DOCUMENT',
        'The stored PDF file could not be validated for text extraction.',
      );
    }

    let pdfDoc: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
    try {
      pdfDoc = await getDocumentProxy(new Uint8Array(buffer));
      const numPages = pdfDoc.numPages;

      if (numPages <= 0) {
        throw new DocumentExtractionError(
          422,
          'INVALID_DOCUMENT',
          'The PDF document does not contain any pages.',
        );
      }

      if (numPages > MAX_PDF_PAGES) {
        throw new DocumentExtractionError(
          422,
          'DOCUMENT_TOO_LONG',
          `This PDF has ${numPages} pages, which exceeds the ${MAX_PDF_PAGES}-page analysis limit.`,
        );
      }

      const result = await extractText(pdfDoc, { mergePages: true });
      const text = Array.isArray(result.text) ? result.text.join('\n') : String(result.text ?? '');
      return finalizeText(text, 'pdf', numPages);
    } catch (err) {
      if (err instanceof DocumentExtractionError) throw err;
      throw new DocumentExtractionError(
        422,
        'DOCUMENT_EXTRACTION_FAILED',
        'Unable to extract readable text from this PDF. It may be corrupted, encrypted, or image-only.',
      );
    } finally {
      if (pdfDoc && 'destroy' in pdfDoc) {
        const destroyFn = (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy;
        if (typeof destroyFn === 'function') {
          await destroyFn.call(pdfDoc).catch(() => undefined);
        }
      }
    }
  }

  if (fileType === DOCX_MIME) {
    try {
      await validateDocxBuffer(buffer);
    } catch {
      throw new DocumentExtractionError(
        422,
        'INVALID_DOCUMENT',
        'The stored DOCX file failed structure validation before analysis.',
      );
    }

    try {
      const result = await mammoth.extractRawText({ buffer });
      return finalizeText(result.value ?? '', 'docx');
    } catch (err) {
      if (err instanceof DocumentExtractionError) throw err;
      throw new DocumentExtractionError(
        422,
        'DOCUMENT_EXTRACTION_FAILED',
        'Unable to extract readable text from this DOCX resume.',
      );
    }
  }

  throw new DocumentExtractionError(
    400,
    'INVALID_FILE_TYPE',
    'Unsupported resume file format for analysis.',
  );
}
