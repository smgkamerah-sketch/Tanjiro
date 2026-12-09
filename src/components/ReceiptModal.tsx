import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Printer, X } from 'lucide-react';
import { formatDateID, formatRupiah } from '../lib/format';

export interface ReceiptData {
  schoolName: string;
  receiptNumber: string;
  studentName: string;
  studentNis: string;
  className: string;
  method: string;
  paymentDate: string;
  proofReference: string;
  amount: number;
  status: string;
  payerNote: string;
  allocations?: Array<{ invoiceNumber: string; invoiceTitle: string; allocatedAmount: number }>;
}

interface ReceiptModalProps {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ receipt, onClose }) => {
  useEffect(() => {
    if (!receipt) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [receipt, onClose]);

  return (
    <AnimatePresence>
      {receipt && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg"
          >
            <div className="flex items-start justify-between border-b border-[#E8EEF5] pb-4">
              <div>
                <p className="text-xs font-medium text-[#55657B]">Kuitansi Pembayaran Resmi</p>
                <h3 className="text-lg font-bold text-[#172438] mt-0.5">{receipt.schoolName}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="no-print rounded-md p-1.5 text-[#55657B] hover:bg-[#F3F6FA]"
                aria-label="Tutup kuitansi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-y-3 gap-x-6 text-sm">
              <div>
                <p className="text-xs text-[#64748B]">Nomor Kuitansi</p>
                <p className="font-mono font-medium text-[#172438]">{receipt.receiptNumber}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Tanggal Bayar</p>
                <p className="font-medium text-[#172438]">{formatDateID(receipt.paymentDate)}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Nama Siswa</p>
                <p className="font-medium text-[#172438]">{receipt.studentName}</p>
                <p className="text-xs text-[#64748B] font-mono">NIS {receipt.studentNis} · Kelas {receipt.className}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Metode & Referensi</p>
                <p className="font-medium text-[#172438]">
                  {receipt.method === 'cash' ? 'Tunai (Loket Sekolah)' : 'Transfer Manual'}
                </p>
                <p className="text-xs text-[#64748B] font-mono">{receipt.proofReference || '-'}</p>
              </div>
            </div>

            {receipt.allocations && receipt.allocations.length > 0 && (
              <div className="mt-5 border-t border-[#E8EEF5] pt-4">
                <p className="text-xs font-semibold text-[#324358] mb-2">Rincian Alokasi Tagihan</p>
                <div className="space-y-1.5 text-sm">
                  {receipt.allocations.map((alloc, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <span className="text-[#4B5B70]">
                        {alloc.invoiceTitle} <span className="font-mono text-xs text-[#7C8B9E]">({alloc.invoiceNumber})</span>
                      </span>
                      <span className="font-mono tabular-nums font-medium text-[#172438]">
                        {formatRupiah(alloc.allocatedAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 flex items-center justify-between border-t border-[#E8EEF5] pt-4">
              <span className="text-sm font-semibold text-[#172438]">Total Diterima (Terverifikasi)</span>
              <span className="font-mono text-lg font-bold tabular-nums text-[#1E8255]">
                {formatRupiah(receipt.amount)}
              </span>
            </div>

            {receipt.payerNote && (
              <p className="mt-3 text-xs text-[#55657B]">Catatan: {receipt.payerNote}</p>
            )}

            <div className="no-print mt-6 flex items-center justify-end gap-2.5 border-t border-[#E8EEF5] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#D4DFEC] bg-white px-4 py-2 text-sm font-medium text-[#324358] hover:bg-[#F3F6FA] transition-colors"
              >
                Tutup
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F] transition-colors"
              >
                <Printer className="h-4 w-4" />
                Cetak / Simpan PDF
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
