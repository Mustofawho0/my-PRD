import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FilePlus2, Loader2 } from 'lucide-react';
import { renderSafeMarkdownHtml } from '../utils/markdownAndExport';
import { ensureDocumentTitleHeading } from '../utils/prdNormalizer';

interface PrdMarkdownPreviewProps {
  markdown: string;
  documentTitle?: string;
  reasoningContent?: string;
  isThinking?: boolean;
  isGenerating?: boolean;
  streamStatusLabel?: string;
}

const HtmlSegment = memo(function HtmlSegment({ content }: { content: string }) {
  const safeHtml = useMemo(() => renderSafeMarkdownHtml(content), [content]);
  const ref = useRef<HTMLDivElement>(null);

  // Setiap bab (h2) dan isinya mendapat satu warna penanda, sama dengan daftar isi.
  useLayoutEffect(() => {
    let chapter = -1;
    for (const el of ref.current?.children ?? []) {
      if (el.tagName === 'H2') chapter += 1;
      el.classList.add(`hue-${Math.max(chapter, 0) % 4}`);
    }
  }, [safeHtml]);

  return <div ref={ref} dangerouslySetInnerHTML={{ __html: safeHtml }} />;
});

export const PrdMarkdownPreview = memo(function PrdMarkdownPreview({
  markdown,
  documentTitle = '',
  reasoningContent,
  isThinking = false,
  isGenerating = false,
  streamStatusLabel = '',
}: PrdMarkdownPreviewProps) {
  const [showReasoning, setShowReasoning] = useState<boolean>(false);

  const hasContent = Boolean(markdown && markdown.trim().length > 0);
  const displayMarkdown = useMemo(() => {
    if (!hasContent) return '';
    return ensureDocumentTitleHeading(markdown, documentTitle);
  }, [hasContent, markdown, documentTitle]);
  const hasReasoning = Boolean(reasoningContent && reasoningContent.trim().length > 0);

  return (
    <div className="print-container">
      {(hasReasoning || isThinking) && (
        <div className="no-print mb-6 rounded-md border border-rule overflow-hidden">
          <button
            type="button"
            onClick={() => setShowReasoning((prev) => !prev)}
            aria-expanded={showReasoning || isThinking}
            className="cursor-pointer w-full flex items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 text-left text-sm font-semibold hover:bg-hover transition-colors"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {isThinking ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin text-soft" aria-hidden="true" />
              ) : null}
              <span className="leading-snug">
                {isThinking
                  ? 'AI sedang menganalisis kebutuhan produk...'
                  : 'Catatan penalaran AI'}
              </span>
            </span>
            {showReasoning || isThinking ? (
              <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          {(showReasoning || isThinking) && hasReasoning && (
            <div className="px-3.5 sm:px-4 py-3 border-t border-note-rule text-sm text-ink font-mono whitespace-pre-wrap break-words max-h-56 overflow-y-auto bg-paper">
              {reasoningContent}
            </div>
          )}
        </div>
      )}

      {!hasContent ? (
        isGenerating ? (
          <div
            role="status"
            aria-live="polite"
            className="py-16 flex flex-col items-center justify-center gap-3 text-center text-sm text-ink"
          >
            <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <p className="font-medium">
              {streamStatusLabel || 'Sedang menyusun dokumen Anda, mohon tunggu sejenak...'}
            </p>
          </div>
        ) : (
          <div className="no-print max-w-md space-y-2 text-soft">
            <FilePlus2 className="w-10 h-10 text-pen" strokeWidth={1.5} aria-hidden="true" />
            <p className="text-2xl font-bold tracking-tight text-ink">
              Dokumen ini masih kosong
            </p>
            <p>
              Tulis ide aplikasi di kolom paling atas lalu tekan Buat PRD. Mau menulis sendiri? Buka mode Tulis.
            </p>
          </div>
        )
      ) : (
        <article className="prd-prose">
          <HtmlSegment content={displayMarkdown} />
        </article>
      )}
    </div>
  );
});
