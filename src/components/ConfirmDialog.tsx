import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'primary';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  variant = 'danger',
  requireReason = false,
  reasonLabel = 'Alasan tindakan (dicatat di Audit Log)',
  reasonPlaceholder = 'Tuliskan alasan minimal 5 karakter...',
  loading = false,
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, loading, onCancel]);

  const canSubmit = !requireReason || reason.trim().length >= 5;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={() => {
            if (!loading) onCancel();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className={`h-5 w-5 shrink-0 ${variant === 'danger' ? 'text-[#C43E4B]' : 'text-[#1B7A9E]'}`} />
                <h3 className="text-base font-semibold text-[#172438]">{title}</h3>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={loading}
                className="rounded-md p-1 text-[#55657B] hover:bg-[#F3F6FA]"
                aria-label="Tutup dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-sm text-[#4B5B70] leading-relaxed">{description}</p>

            {requireReason && (
              <div className="mt-4">
                <label className="block text-xs font-medium text-[#324358] mb-1.5">{reasonLabel}</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  placeholder={reasonPlaceholder}
                  className="w-full rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] px-3 py-2 text-sm text-[#172438] focus:border-[#1B7A9E] focus:bg-white focus:outline-none"
                />
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onCancel}
                disabled={loading}
                className="rounded-lg border border-[#D4DFEC] bg-white px-4 py-2 text-sm font-medium text-[#324358] hover:bg-[#F3F6FA] transition-colors whitespace-nowrap"
              >
                Batal
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={loading || !canSubmit}
                onClick={() => {
                  onConfirm(reason.trim());
                  setReason('');
                }}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap disabled:opacity-50 ${
                  variant === 'danger'
                    ? 'bg-[#C43E4B] hover:bg-[#A6313D]'
                    : 'bg-[#1B7A9E] hover:bg-[#14617F]'
                }`}
              >
                {loading ? 'Memproses...' : confirmLabel}
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
