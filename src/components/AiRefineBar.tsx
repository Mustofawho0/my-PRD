import { useState } from 'react';
import { History, RotateCcw, Send, Sparkles, Square } from 'lucide-react';
import { QUICK_REFINE_ACTIONS, type RefineMode } from '../services/prdPrompts';
import type { PrdVersionSnapshot } from '../types/prd';

interface AiRefineBarProps {
  isGenerating: boolean;
  onStopGeneration: () => void;
  onRunRefine: (
    instruction: string,
    mode: RefineMode,
    actionLabel: string,
  ) => void;
  history: PrdVersionSnapshot[];
  onRestoreVersion: (snapshot: PrdVersionSnapshot) => void;
}

export function AiRefineBar({
  isGenerating,
  onStopGeneration,
  onRunRefine,
  history,
  onRestoreVersion,
}: AiRefineBarProps) {
  const [customInstruction, setCustomInstruction] = useState<string>('');
  const [mode, setMode] = useState<RefineMode>('append');
  const [showHistoryMenu, setShowHistoryMenu] = useState<boolean>(false);

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customInstruction.trim();
    if (!trimmed || isGenerating) return;
    onRunRefine(
      trimmed,
      mode,
      mode === 'append'
        ? 'Tambah Bagian AI'
        : mode === 'correct'
          ? 'Revisi Sebagian AI'
          : 'Revisi Penuh AI',
    );
    setCustomInstruction('');
  };

  return (
    <section
      aria-label='Asisten Revisi PRD AI'
      className='no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-3'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-2 min-w-0'>
          <Sparkles
            className='w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400'
            aria-hidden='true'
          />
          <h3 className='text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 leading-snug'>
            Asisten Co-Pilot PRD (Tambah Bagian / Pertajam Spesifikasi)
          </h3>
        </div>

        {/* Version History Undo Dropdown */}
        {history.length > 0 && (
          <div className='relative'>
            <button
              type='button'
              onClick={() => setShowHistoryMenu((prev) => !prev)}
              aria-expanded={showHistoryMenu}
              className='cursor-pointer inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1.5 sm:py-1 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
            >
              <History className='w-3.5 h-3.5 shrink-0' aria-hidden='true' />
              <span>Riwayat Versi ({history.length})</span>
            </button>

            {showHistoryMenu && (
              <div className='absolute right-0 mt-1.5 w-72 max-w-[calc(100vw-2rem)] z-30 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2 shadow-lg space-y-1'>
                <p className='px-2 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400'>
                  Pulihkan Versi Sebelumnya:
                </p>
                <div className='max-h-52 overflow-y-auto space-y-1'>
                  {history.map((snap) => (
                    <button
                      key={snap.id}
                      type='button'
                      onClick={() => {
                        onRestoreVersion(snap);
                        setShowHistoryMenu(false);
                      }}
                      className='cursor-pointer w-full flex items-center justify-between gap-2 px-2.5 py-2 sm:py-1.5 rounded-lg text-left text-xs hover:bg-teal-50 dark:hover:bg-teal-950/50 text-slate-800 dark:text-slate-200 transition-colors'
                    >
                      <div className='truncate'>
                        <span className='font-medium block truncate'>
                          {snap.label}
                        </span>
                        <span className='text-[10px] text-slate-500 dark:text-slate-400'>
                          {new Date(snap.timestamp).toLocaleTimeString(
                            'id-ID',
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            },
                          )}
                        </span>
                      </div>
                      <RotateCcw
                        className='w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400'
                        aria-hidden='true'
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Action Chips */}
      <div className='flex flex-wrap gap-1.5'>
        {QUICK_REFINE_ACTIONS.map((act) => (
          <button
            key={act.id}
            type='button'
            disabled={isGenerating}
            onClick={() => onRunRefine(act.prompt, act.mode, act.label)}
            className='cursor-pointer px-3 py-2 sm:py-1.5 rounded-lg text-xs font-medium text-left bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 hover:bg-teal-50 dark:hover:bg-teal-950/50 hover:border-teal-300 dark:hover:border-teal-700 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            {act.label}
          </button>
        ))}
      </div>

      {/* Custom Instruction Form */}
      <form
        onSubmit={handleSubmitCustom}
        className='flex flex-col sm:flex-row gap-2'
      >
        <label htmlFor='ai-refine-mode' className='sr-only'>
          Mode Revisi AI
        </label>
        <select
          id='ai-refine-mode'
          value={mode}
          onChange={(e) => setMode(e.target.value as RefineMode)}
          disabled={isGenerating}
          className='min-h-10 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600'
        >
          <option value='append'>Tambah Bagian Baru</option>
          <option value='correct'>Revisi Sebagian PRD</option>
          <option value='rewrite'>Revisi Seluruh PRD</option>
        </select>

        <label htmlFor='ai-custom-instruction' className='sr-only'>
          Instruksi revisi AI untuk PRD
        </label>
        <input
          id='ai-custom-instruction'
          type='text'
          value={customInstruction}
          onChange={(e) => setCustomInstruction(e.target.value)}
          disabled={isGenerating}
          placeholder={
            mode === 'append'
              ? "Ketik bagian baru yang ingin ditambahkan (mis. 'Tambahkan alur pembayaran QRIS & webhook notifikasi')..."
              : mode === 'correct'
                ? "Ketik bagian spesifik yang ingin dikoreksi (mis. 'Perbaiki Bab 4 User Stories' atau 'Ubah target latensi Bab 7 ke < 150 ms')..."
                : 'Ketik instruksi perombakan menyeluruh untuk seluruh dokumen PRD...'
          }
          className='flex-1 min-h-10 px-3.5 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600'
        />

        {isGenerating ? (
          <button
            type='button'
            onClick={onStopGeneration}
            className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600'
          >
            <Square className='w-3.5 h-3.5 fill-current' aria-hidden='true' />
            <span>Hentikan</span>
          </button>
        ) : (
          <button
            type='submit'
            disabled={!customInstruction.trim()}
            className='cursor-pointer inline-flex items-center justify-center gap-1.5 min-h-10 px-4 py-2 rounded-xl text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600'
          >
            <Send className='w-3.5 h-3.5' aria-hidden='true' />
            <span>Jalankan AI</span>
          </button>
        )}
      </form>
    </section>
  );
}
