import JSZip from 'jszip';

export function makeMinimalPdfBuffer(label = 'VidyaGuide Test Resume'): Buffer {
  const body =
    `%PDF-1.4\n` +
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n` +
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n` +
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n` +
    `4 0 obj\n<< /Length ${label.length + 12} >>\nstream\nBT (${label}) Tj ET\nendstream\nendobj\n` +
    `trailer\n<< /Root 1 0 R >>\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

export async function makeMinimalDocxBuffer(options: {
  text?: string;
  includeMacro?: boolean;
  includeXxe?: boolean;
  includeTraversal?: boolean;
  omitDocumentXml?: boolean;
  customContentTypes?: string;
} = {}): Promise<Buffer> {
  const zip = new JSZip();
  const text = options.text ?? 'Ananya Rao - Software Engineer Resume';

  zip.file(
    '[Content_Types].xml',
    options.customContentTypes ??
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
        `</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `</Relationships>`,
  );

  if (!options.omitDocumentXml) {
    const xxePrefix = options.includeXxe
      ? `<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>`
      : '';
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8"?>${xxePrefix}` +
        `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body>` +
        `</w:document>`,
    );
  }

  if (options.includeMacro) {
    zip.file('word/vbaProject.bin', Buffer.from('macro-placeholder'));
  }

  if (options.includeTraversal) {
    zip.file('../evil.txt', Buffer.from('traversal'));
  }

  return await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
