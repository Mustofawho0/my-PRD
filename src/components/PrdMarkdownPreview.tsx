import { memo, useMemo, useState } from 'react';
import { BrainCircuit, ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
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
  return <div dangerouslySetInnerHTML={{ __html: safeHtml }} />;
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
        <div className="no-print mb-6 rounded-xl border border-teal-200 dark:border-teal-900/70 bg-teal-50/60 dark:bg-teal-950/30 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowReasoning((prev) => !prev)}
            aria-expanded={showReasoning || isThinking}
            className="cursor-pointer w-full flex items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 text-left text-xs font-semibold text-teal-900 dark:text-teal-200 hover:bg-teal-100/60 dark:hover:bg-teal-900/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {isThinking ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin text-teal-700 dark:text-teal-400" aria-hidden="true" />
              ) : (
                <BrainCircuit className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              )}
              <span className="leading-snug">
                {isThinking
                  ? 'Model AI sedang menganalisis arsitektur & kebutuhan produk (Reasoning)...'
                  : 'Proses Penalaran Model AI (DeepSeek / Qwen / Gemini Reasoning)'}
              </span>
            </span>
            {showReasoning || isThinking ? (
              <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          {(showReasoning || isThinking) && hasReasoning && (
            <div className="px-3.5 sm:px-4 py-3 border-t border-teal-200/70 dark:border-teal-900/60 text-xs text-slate-700 dark:text-slate-300 font-mono whitespace-pre-wrap break-words max-h-56 overflow-y-auto bg-white/70 dark:bg-slate-950/60">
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
            className="py-16 flex flex-col items-center justify-center gap-3 text-center text-sm text-teal-800 dark:text-teal-300"
          >
            <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <p className="font-medium">
              {streamStatusLabel || 'Sedang menyusun dokumen Anda, mohon tunggu sejenak...'}
            </p>
          </div>
        ) : (
          <div className="no-print py-16 text-center space-y-2 text-sm text-slate-500 dark:text-slate-400">
            <p className="font-semibold text-slate-700 dark:text-slate-300">
              Dokumen ini masih kosong
            </p>
            <p className="text-xs max-w-md mx-auto">
              Ketik ide produk pada kotak prompt di atas untuk membuat PRD lengkap secara otomatis, atau tulis langsung di tab Editor.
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
