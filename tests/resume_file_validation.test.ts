import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCX_MIME,
  FileValidationError,
  MAX_RESUME_FILE_BYTES,
  PDF_MIME,
  STORAGE_PATH_REGEX,
  buildResumeStoragePath,
  isValidStoragePathForResume,
  sanitizeOriginalFilename,
  validateResumeUpload,
} from '../server/utils/fileValidation.ts';
import { makeMinimalDocxBuffer, makeMinimalPdfBuffer } from './fixtures/resumeBuffers.ts';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const RESUME_ID = '22222222-2222-4222-8222-222222222222';

test('validateResumeUpload accepts valid PDF and computes lowercase SHA-256', async () => {
  const buffer = makeMinimalPdfBuffer();
  const result = await validateResumeUpload({
    originalname: 'folder/My_Resume.pdf',
    mimetype: PDF_MIME,
    buffer,
  });

  assert.equal(result.ext, 'pdf');
  assert.equal(result.mimeType, PDF_MIME);
  assert.equal(result.fileSize, buffer.length);
  assert.match(result.fileHash, /^[0-9a-f]{64}$/);
  assert.equal(result.sanitizedFilename, 'My_Resume.pdf');
});

test('validateResumeUpload accepts valid DOCX with required OOXML entries and readable text', async () => {
  const buffer = await makeMinimalDocxBuffer({ text: 'Backend Engineering Projects and Skills' });
  const result = await validateResumeUpload({
    originalname: 'resume_v1.docx',
    mimetype: DOCX_MIME,
    buffer,
  });

  assert.equal(result.ext, 'docx');
  assert.equal(result.mimeType, DOCX_MIME);
  assert.equal(result.fileSize, buffer.length);
  assert.match(result.fileHash, /^[0-9a-f]{64}$/);
});

test('validateResumeUpload rejects empty and oversized files', async () => {
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'empty.pdf',
        mimetype: PDF_MIME,
        buffer: Buffer.alloc(0),
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'EMPTY_FILE',
  );

  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'huge.pdf',
        mimetype: PDF_MIME,
        buffer: Buffer.alloc(MAX_RESUME_FILE_BYTES + 1, 0x25),
      }),
    (err: unknown) =>
      err instanceof FileValidationError && err.status === 413 && err.code === 'FILE_TOO_LARGE',
  );
});

test('validateResumeUpload rejects invalid extensions, MIME mismatches, and spoofed signatures', async () => {
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'script.exe',
        mimetype: 'application/octet-stream',
        buffer: makeMinimalPdfBuffer(),
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'INVALID_FILE_TYPE',
  );

  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'resume.pdf',
        mimetype: DOCX_MIME,
        buffer: makeMinimalPdfBuffer(),
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'INVALID_MIME_TYPE',
  );

  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'fake.pdf',
        mimetype: PDF_MIME,
        buffer: Buffer.from('MZ' + 'not-a-pdf'.repeat(20), 'latin1'),
      }),
    (err: unknown) =>
      err instanceof FileValidationError && err.code === 'INVALID_FILE_SIGNATURE',
  );

  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'truncated.pdf',
        mimetype: PDF_MIME,
        buffer: Buffer.from('%PDF-1.4\n' + 'no-eof-marker'.repeat(12), 'latin1'),
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'CORRUPTED_FILE',
  );

  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'fake.docx',
        mimetype: DOCX_MIME,
        buffer: Buffer.from('plain text masquerading as docx '.repeat(10), 'utf8'),
      }),
    (err: unknown) =>
      err instanceof FileValidationError && err.code === 'INVALID_FILE_SIGNATURE',
  );
});

test('validateResumeUpload rejects corrupted, macro-enabled, XXE, traversal, incomplete, and empty DOCX files', async () => {
  const macroDocx = await makeMinimalDocxBuffer({ includeMacro: true });
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'macro.docx',
        mimetype: DOCX_MIME,
        buffer: macroDocx,
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'SUSPICIOUS_FILE',
  );

  const xxeDocx = await makeMinimalDocxBuffer({ includeXxe: true });
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'xxe.docx',
        mimetype: DOCX_MIME,
        buffer: xxeDocx,
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'SUSPICIOUS_FILE',
  );

  const traversalDocx = await makeMinimalDocxBuffer({ includeTraversal: true });
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'traversal.docx',
        mimetype: DOCX_MIME,
        buffer: traversalDocx,
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'SUSPICIOUS_FILE',
  );

  const missingDocXml = await makeMinimalDocxBuffer({ omitDocumentXml: true });
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'missing.docx',
        mimetype: DOCX_MIME,
        buffer: missingDocXml,
      }),
    (err: unknown) =>
      err instanceof FileValidationError && err.code === 'INVALID_DOCX_STRUCTURE',
  );

  const emptyTextDocx = await makeMinimalDocxBuffer({ text: '   ' });
  await assert.rejects(
    () =>
      validateResumeUpload({
        originalname: 'blank.docx',
        mimetype: DOCX_MIME,
        buffer: emptyTextDocx,
      }),
    (err: unknown) => err instanceof FileValidationError && err.code === 'EMPTY_DOCUMENT',
  );
});

test('buildResumeStoragePath and sanitizeOriginalFilename enforce Phase A SQL regex and safety', () => {
  const pdfPath = buildResumeStoragePath(STUDENT_ID, RESUME_ID, 'pdf');
  const docxPath = buildResumeStoragePath(STUDENT_ID, RESUME_ID, 'docx');

  assert.match(pdfPath, STORAGE_PATH_REGEX);
  assert.match(docxPath, STORAGE_PATH_REGEX);
  assert.equal(isValidStoragePathForResume(pdfPath, STUDENT_ID, RESUME_ID), true);
  assert.equal(
    isValidStoragePathForResume(
      pdfPath,
      '99999999-9999-4999-8999-999999999999',
      RESUME_ID,
    ),
    false,
  );
  assert.equal(
    isValidStoragePathForResume(`${STUDENT_ID}/${RESUME_ID}/../escape.pdf`, STUDENT_ID, RESUME_ID),
    false,
  );
  assert.equal(sanitizeOriginalFilename('..\\..\\secret\u0000name.pdf', 'pdf'), 'secretname.pdf');
});
