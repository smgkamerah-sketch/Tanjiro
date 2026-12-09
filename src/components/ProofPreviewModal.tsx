import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileText, Loader2, X } from 'lucide-react';
import { apiFetchBlob } from '../lib/api';

interface ProofPreviewModalProps {
  open: boolean;
  proofUrl: string | null;
  membershipId?: number | null;
  receiptNumber?: string;
  fileName?: string;
  onClose: () => void;
}

export const ProofPreviewModal: React.FC<ProofPreviewModalProps> = ({
  open,
  proofUrl,
  membershipId,
  receiptNumber,
  fileName,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !proofUrl) {
      setObjectUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);

    apiFetchBlob(proofUrl, { membershipId })
      .then(({ blob, contentType: mime }) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setContentType(mime);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat bukti transfer.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [open, proofUrl, membershipId]);

  const isPdf = contentType.includes('pdf');
  const isImage = contentType.startsWith('image/');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/45 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#E3EAF2] bg-white p-5 sm:p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E8EEF5] pb-3.5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#55657B]">Pratinjau Bukti Transfer</p>
                <h3 className="text-base font-bold text-[#172438] truncate mt-0.5">
                  {receiptNumber ? `${receiptNumber} · ` : ''}
                  {fileName || 'Berkas Bukti Transfer'}
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md p-1.5 text-[#55657B] hover:bg-[#F3F6FA] shrink-0"
                aria-label="Tutup pratinjau bukti"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4">
              {loading && (
                <div className="flex flex-col items-center justify-center py-14 text-sm text-[#55657B] gap-2">
                  <Loader2 className="h-5 w-5 animate-spin text-[#1B7A9E]" />
                  <span>Memuat dokumen bukti secara terautentikasi...</span>
                </div>
              )}

              {!loading && error && (
                <div className="rounded-lg border border-[#F1C5C9] bg-[#FDF2F3] px-4 py-3 text-sm text-[#A6313D]">
                  {error}
                </div>
              )}

              {!loading && !error && objectUrl && (
                <div className="rounded-xl border border-[#E3EAF2] bg-[#F7F9FC] p-2 sm:p-3 flex items-center justify-center">
                  {isImage ? (
                    <img
                      src={objectUrl}
                      alt={fileName || 'Bukti transfer'}
                      className="max-h-[60vh] w-auto rounded-lg object-contain"
                    />
                  ) : isPdf ? (
                    <iframe
                      src={objectUrl}
                      title={fileName || 'Dokumen PDF Bukti Transfer'}
                      className="h-[60vh] w-full rounded-lg border-0 bg-white"
                    />
                  ) : (
                    <div className="py-10 text-center space-y-2">
                      <FileText className="h-8 w-8 text-[#55657B] mx-auto" />
                      <p className="text-sm text-[#4B5B70]">Pratinjau tidak tersedia untuk format ini.</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-[#E8EEF5] pt-4">
              {objectUrl && (
                <a
                  href={objectUrl}
                  download={fileName || `bukti-${receiptNumber || 'transfer'}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-white px-3.5 py-2 text-xs font-semibold text-[#172438] hover:bg-[#F3F6FA]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh Berkas
                </a>
              )}
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={onClose}
                className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14617F]"
              >
                Tutup
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
