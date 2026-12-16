import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import type { PrdDocument } from '../types/prd';
import { normalizePrdMarkdown, stripPrdPrefix } from './prdNormalizer';

export interface TocHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export function slugifyHeading(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

const markedInstance = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    heading({ text, depth }) {
      const cleanText = text.replace(/<[^>]+>/g, '');
      const id = slugifyHeading(cleanText);
      return `<h${depth} id="${id}">${text}</h${depth}>\n`;
    },
  },
});

export function renderSafeMarkdownHtml(markdownChunk: string): string {
  const rawHtml = markedInstance.parse(markdownChunk, { async: false }) as string;
  if (typeof DOMPurify.sanitize === 'function') {
    return DOMPurify.sanitize(rawHtml, {
      ADD_ATTR: ['id', 'target', 'rel'],
    });
  }
  // Safe fallback for non-DOM Node test environments
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

export function extractTocHeadings(markdown: string): TocHeading[] {
  if (!markdown) return [];

  // Strip fenced code blocks first so comments like `# step` inside code aren't treated as headings
  const withoutCode = markdown.replace(/```[\s\S]*?(```|$)/g, '');
  const lines = withoutCode.split(/\r?\n/);
  const headings: TocHeading[] = [];

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2?.[1]) {
      const text = h2[1].replace(/[*_`]/g, '').trim();
      headings.push({
        id: slugifyHeading(text),
        text,
        level: 2,
      });
      continue;
    }

    const h3 = line.match(/^###\s+(.+)$/);
    if (h3?.[1]) {
      const text = h3[1].replace(/[*_`]/g, '').trim();
      headings.push({
        id: slugifyHeading(text),
        text,
        level: 3,
      });
    }
  }

  return headings;
}

function toSafeFilename(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/^prd:\s*/i, '')
    .replace(/[^a-z0-9\s-]/gi, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return base || 'dokumen-prd';
}

function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportPrdAsMarkdown(doc: PrdDocument): void {
  const filename = `${toSafeFilename(doc.title)}.md`;
  triggerFileDownload(filename, doc.content, 'text/markdown;charset=utf-8');
}

export function exportPrdAsStandaloneHtml(doc: PrdDocument): void {
  const normalizedContent = normalizePrdMarkdown(doc.content);
  const bodyHtml = renderSafeMarkdownHtml(normalizedContent);

  const safeTitle = doc.title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const htmlDocument = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    body {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #0f172a;
      background: #f8fafc;
      margin: 0;
      padding: 2.5rem 1.25rem;
      line-height: 1.7;
    }
    main {
      max-width: 900px;
      margin: 0 auto;
      background: #ffffff;
      padding: 2.5rem 3rem;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
    }
    h1 { font-size: 1.9rem; border-bottom: 2px solid #0d9488; padding-bottom: 0.6rem; margin-top: 0; }
    h2 { font-size: 1.4rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.35rem; margin-top: 2rem; }
    h3 { font-size: 1.15rem; margin-top: 1.4rem; }
    p, li, blockquote { text-align: justify; text-justify: inter-word; }
    table { width: 100%; border-collapse: collapse; margin: 1.2rem 0; font-size: 0.92rem; }
    th, td { border: 1px solid #cbd5e1; padding: 0.6rem 0.8rem; text-align: left; }
    th { background: #f0fdfa; }
    blockquote { border-left: 4px solid #0d9488; margin: 1rem 0; padding: 0.6rem 1rem; background: #f0fdfa; }
    pre { background: #0f172a; color: #e2e8f0; padding: 1rem; border-radius: 8px; overflow-x: auto; font-family: 'JetBrains Mono', monospace; }
    code { font-family: 'JetBrains Mono', monospace; font-size: 0.88em; }
  </style>
</head>
<body>
  <main>
    ${bodyHtml}
  </main>
</body>
</html>`;

  const filename = `${toSafeFilename(doc.title)}.html`;
  triggerFileDownload(filename, htmlDocument, 'text/html;charset=utf-8');
}

export function exportWorkspaceBackupJson(docs: PrdDocument[]): void {
  const stamp = new Date().toISOString().slice(0, 10);
  const payload = JSON.stringify(
    {
      app: 'PRD Studio AI',
      version: 1,
      exportedAt: new Date().toISOString(),
      documents: docs,
    },
    null,
    2,
  );
  triggerFileDownload(`prd-studio-backup-${stamp}.json`, payload, 'application/json;charset=utf-8');
}

export function parseWorkspaceBackupJson(rawJson: string): PrdDocument[] {
  const parsed = JSON.parse(rawJson) as { documents?: unknown } | unknown[];
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray(parsed.documents)
      ? parsed.documents
      : null;

  if (!list || list.length === 0) {
    throw new Error('Format file backup JSON tidak valid atau tidak berisi dokumen PRD.');
  }

  return list
    .filter(
      (item): item is PrdDocument =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PrdDocument).id === 'string' &&
        typeof (item as PrdDocument).title === 'string' &&
        typeof (item as PrdDocument).content === 'string',
    )
    .map((doc) => {
      const normalizedContent = normalizePrdMarkdown(doc.content);
      const cleanTitle = stripPrdPrefix(doc.title) || 'Dokumen Tanpa Judul';
      return {
        ...doc,
        title: cleanTitle,
        content: normalizedContent,
        status: doc.status ?? 'draft',
        summary: doc.summary ?? '',
        createdAt: doc.createdAt ?? new Date().toISOString(),
        updatedAt: doc.updatedAt ?? new Date().toISOString(),
        history: Array.isArray(doc.history) ? doc.history : [],
      };
    });
}
