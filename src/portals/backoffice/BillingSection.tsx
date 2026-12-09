import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ReceiptData, ReceiptModal } from '../../components/ReceiptModal';
import { ProofPreviewModal } from '../../components/ProofPreviewModal';
import { FeedbackBanner } from '../../components/FeedbackBanner';
import {
  formatDateID,
  formatRupiah,
  INVOICE_STATUS_META,
  PAYMENT_STATUS_META,
} from '../../lib/format';
import { CheckCircle2, Eye, Plus, Printer, RotateCcw, Search, ShieldAlert, XCircle } from 'lucide-react';

interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface BillingPayload {
  invoices: Array<{
    id: number;
    studentId: number;
    invoiceNumber: string;
    billingType: string;
    periodMonth: string;
    title: string;
    grossAmount: number;
    discountAmount: number;
    discountType: string;
    netAmount: number;
    paidAmount: number;
    balance: number;
    dueDate: string;
    status: string;
    liveStatus: string;
    studentName: string;
    studentNis: string;
    classId: number | null;
    className: string;
  }>;
  payments: Array<{
    id: number;
    studentId: number;
    receiptNumber: string;
    method: string;
    amount: number;
    paymentDate: string;
    proofReference: string;
    proofFileName: string | null;
    proofFileMime?: string | null;
    hasProofFile?: boolean;
    payerNote: string;
    status: string;
    rejectionReason: string | null;
    reversalReason: string | null;
    studentName: string;
    studentNis: string;
    className: string;
    allocations: Array<{ invoiceId: number; invoiceNumber: string; invoiceTitle: string; allocatedAmount: number }>;
  }>;
  pagination?: {
    invoices: PageMeta;
    payments: PageMeta;
  };
  classes: Array<{ id: number; name: string }>;
  students: Array<{ id: number; nis: string; fullName: string; className: string }>;
  schoolProfile: { bankAccountInfo: string } | null;
  permissions: {
    canGenerate: boolean;
    canVerify: boolean;
    canReverse: boolean;
  };
}

const SHOW_DEMO_CONTROLS = import.meta.env.VITE_ENABLE_DEMO_CONTROLS === 'true';

interface BillingSectionProps {
  membershipId: number;
  tenantName: string;
}

export const BillingSection: React.FC<BillingSectionProps> = ({ membershipId, tenantName }) => {
  const [data, setData] = useState<BillingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'invoices' | 'payments'>('invoices');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Forms
  const [showGenerate, setShowGenerate] = useState(false);
  const [genForm, setGenForm] = useState({
    mode: 'class' as 'class' | 'student',
    classId: 0,
    studentId: 0,
    billingType: 'SPP' as 'SPP' | 'Uang Gedung' | 'Kegiatan' | 'Buku' | 'Seragam',
    periodMonth: '2027-01',
    title: 'SPP Bulan Januari 2027',
    grossAmount: 650000,
    discountAmount: 0,
    discountType: 'none' as 'none' | 'potongan' | 'beasiswa' | 'dispensasi',
    dueDate: '2027-01-15',
  });

  const [showRecordPayment, setShowRecordPayment] = useState(false);
  const [payStudentId, setPayStudentId] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'manual_transfer'>('cash');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [allocAmounts, setAllocAmounts] = useState<Record<number, number>>({});

  const [invoicePage, setInvoicePage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);

  // Critical Action Modals
  const [rejectModal, setRejectModal] = useState<{ id: number; receiptNumber: string } | null>(null);
  const [reverseModal, setReverseModal] = useState<{ id: number; receiptNumber: string; amount: number } | null>(null);
  const [cancelInvModal, setCancelInvModal] = useState<{ id: number; invoiceNumber: string } | null>(null);
  const [receiptModal, setReceiptModal] = useState<ReceiptData | null>(null);
  const [proofPreview, setProofPreview] = useState<{ paymentId: number; receiptNumber: string; fileName: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        invoicePage: String(invoicePage),
        paymentPage: String(paymentPage),
        limit: '25',
      });
      const res = await apiFetch<BillingPayload>(`/api/school/billing?${qs.toString()}`, { membershipId });
      setData(res);
      if (res.classes.length > 0 && genForm.classId === 0) {
        setGenForm((p) => ({ ...p, classId: res.classes[0].id }));
      }
      if (res.students.length > 0 && genForm.studentId === 0) {
        setGenForm((p) => ({ ...p, studentId: res.students[0].id }));
        setPayStudentId(res.students[0].id);
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat data billing.' });
    } finally {
      setLoading(false);
    }
  }, [membershipId, invoicePage, paymentPage]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleGenerateInvoices = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ createdCount: number; skippedDuplicates: number }>('/api/school/invoices/generate', {
        method: 'POST',
        membershipId,
        body: {
          ...genForm,
          classId: genForm.mode === 'class' ? genForm.classId : undefined,
          studentId: genForm.mode === 'student' ? genForm.studentId : undefined,
        },
      });
      setFeedback({
        type: 'success',
        text: `Berhasil membuat ${res.createdCount} tagihan baru${res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} siswa dilewati karena sudah memiliki tagihan periode sama)` : ''}.`,
      });
      setShowGenerate(false);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal membuat tagihan.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const allocations = Object.entries(allocAmounts)
      .filter(([, amt]) => amt > 0)
      .map(([invoiceId, allocatedAmount]) => ({ invoiceId: Number(invoiceId), allocatedAmount }));

    if (allocations.length === 0) {
      setFeedback({ type: 'error', text: 'Masukkan nominal alokasi pada minimal satu tagihan terbuka.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/payments/record', {
        method: 'POST',
        membershipId,
        body: {
          studentId: payStudentId,
          method: payMethod,
          paymentDate: payDate,
          proofReference: payRef,
          payerNote: payNote,
          verifyImmediately: true,
          allocations,
        },
      });
      setFeedback({ type: 'success', text: 'Pembayaran dicatat, diverifikasi, dan saldo tagihan diperbarui.' });
      setShowRecordPayment(false);
      setAllocAmounts({});
      setPayRef('');
      setPayNote('');
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mencatat pembayaran.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPayment = async (paymentId: number) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/payments/${paymentId}/verify`, { method: 'POST', membershipId });
      setFeedback({ type: 'success', text: 'Bukti transfer diverifikasi! Saldo tagihan otomatis berkurang dan kuitansi aktif.' });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal verifikasi pembayaran.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectPayment = async (reason: string) => {
    if (!rejectModal) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/payments/${rejectModal.id}/reject`, {
        method: 'POST',
        membershipId,
        body: { reason },
      });
      setFeedback({
        type: 'success',
        text: `Bukti ${rejectModal.receiptNumber} ditolak. Wali murid menerima notifikasi pribadi untuk mengajukan ulang.`,
      });
      setRejectModal(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menolak bukti.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReversePayment = async (reason: string) => {
    if (!reverseModal) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/payments/${reverseModal.id}/reverse`, {
        method: 'POST',
        membershipId,
        body: { reason },
      });
      setFeedback({
        type: 'success',
        text: `Reversal ${reverseModal.receiptNumber} berhasil. Saldo tagihan dikembalikan dan dicatat di Audit Log.`,
      });
      setReverseModal(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memproses reversal.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelInvoice = async (reason: string) => {
    if (!cancelInvModal) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/invoices/${cancelInvModal.id}/cancel`, {
        method: 'POST',
        membershipId,
        body: { reason },
      });
      setFeedback({ type: 'success', text: `Tagihan ${cancelInvModal.invoiceNumber} dibatalkan secara sah.` });
      setCancelInvModal(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal membatalkan tagihan.' });
    } finally {
      setSubmitting(false);
    }
  };

  // RBAC test for non-treasurer roles (e.g. School Admin attempting payment verification)
  const testUnauthorizedVerify = async () => {
    const pending = data?.payments.find((p) => p.status === 'pending_verification');
    const targetId = pending?.id ?? 1;
    try {
      await apiFetch(`/api/school/payments/${targetId}/verify`, { method: 'POST', membershipId });
      setFeedback({ type: 'error', text: 'Peringatan: aksi berhasil tanpa izin bendahara!' });
    } catch (err: unknown) {
      setFeedback({
        type: 'success',
        text: `RBAC Server Terverifikasi (403 Ditolak): ${err instanceof Error ? err.message : 'Akses ditolak'}`,
      });
    }
  };

  if (loading) {
    return <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />;
  }

  if (!data) return null;

  const filteredInvoices = data.invoices.filter((inv) => {
    const q = search.toLowerCase();
    const matchQ =
      !q ||
      inv.studentName.toLowerCase().includes(q) ||
      inv.studentNis.includes(q) ||
      inv.invoiceNumber.toLowerCase().includes(q) ||
      inv.title.toLowerCase().includes(q);
    const matchSt = statusFilter === 'all' || inv.liveStatus === statusFilter;
    return matchQ && matchSt;
  });

  const filteredPayments = data.payments.filter((pay) => {
    const q = search.toLowerCase();
    const matchQ =
      !q ||
      pay.studentName.toLowerCase().includes(q) ||
      pay.receiptNumber.toLowerCase().includes(q) ||
      pay.proofReference.toLowerCase().includes(q);
    const matchSt = statusFilter === 'all' || pay.status === statusFilter;
    return matchQ && matchSt;
  });

  const openStudentInvoices = data.invoices.filter(
    (inv) => inv.studentId === payStudentId && inv.liveStatus !== 'paid' && inv.liveStatus !== 'cancelled'
  );

  const pendingCount = data.payments.filter((p) => p.status === 'pending_verification').length;

  const invPageMeta = data.pagination?.invoices;
  const payPageMeta = data.pagination?.payments;

  return (
    <div className="space-y-5">
      <FeedbackBanner
        type={feedback?.type === 'success' ? 'ok' : 'err'}
        text={feedback?.text ?? null}
        onRetry={feedback?.type === 'error' ? loadData : undefined}
      />

      {/* Separation of Duties Notice when non-treasurer views Billing */}
      {!data.permissions.canVerify && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#D4DFEC] bg-white px-5 py-4">
          <div className="flex items-start gap-2.5 text-xs text-[#4B5B70]">
            <ShieldAlert className="h-4 w-4 text-[#1B7A9E] shrink-0 mt-0.5" />
            <p>
              <strong className="text-[#172438]">Mode Pemantauan (Pemisahan Wewenang PDD):</strong> Sesuai
              aturan akses, peran Anda tidak berwenang memverifikasi pembayaran atau melakukan reversal.
              Beralihlah ke peran <strong>Bendahara</strong> untuk mengelola transaksi keuangan.
            </p>
          </div>
          {SHOW_DEMO_CONTROLS && (
            <button
              type="button"
              onClick={testUnauthorizedVerify}
              className="rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] px-3 py-1.5 text-xs font-medium text-[#172438] hover:bg-[#F1F5F9] whitespace-nowrap shrink-0"
            >
              Uji Blokir RBAC di Server
            </button>
          )}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3EAF2] bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1 w-fit">
          <button
            type="button"
            onClick={() => {
              setSubTab('invoices');
              setStatusFilter('all');
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'invoices' ? 'bg-white text-[#172438] shadow-xs' : 'text-[#55657B] hover:text-[#172438]'
            }`}
          >
            Daftar Tagihan ({invPageMeta?.total ?? data.invoices.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('payments');
              setStatusFilter('all');
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'payments' ? 'bg-white text-[#172438] shadow-xs' : 'text-[#55657B] hover:text-[#172438]'
            }`}
          >
            Pembayaran & Verifikasi ({payPageMeta?.total ?? data.payments.length}
            {pendingCount > 0 ? ` · ${pendingCount} pending` : ''})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[#7C8B9E]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari siswa, NIS, no. tagihan..."
              className="rounded-lg border border-[#D4DFEC] bg-[#FAFCFE] pl-8 pr-3 py-1.5 text-xs text-[#172438] focus:border-[#1B7A9E] focus:bg-white focus:outline-none w-52"
            />
          </div>

          <select
            aria-label="Filter Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438]"
          >
            <option value="all">Semua Status</option>
            {subTab === 'invoices' ? (
              <>
                <option value="overdue">Menunggak</option>
                <option value="unpaid">Belum Bayar</option>
                <option value="partial">Cicilan</option>
                <option value="paid">Lunas</option>
                <option value="cancelled">Dibatalkan</option>
              </>
            ) : (
              <>
                <option value="pending_verification">Menunggu Verifikasi</option>
                <option value="verified">Terverifikasi</option>
                <option value="rejected">Ditolak</option>
                <option value="reversed">Reversal</option>
              </>
            )}
          </select>

          {data.permissions.canGenerate && (
            <button
              type="button"
              onClick={() => {
                setShowGenerate((v) => !v);
                setShowRecordPayment(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#14617F] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Generate Tagihan
            </button>
          )}
          {data.permissions.canVerify && (
            <button
              type="button"
              onClick={() => {
                setShowRecordPayment((v) => !v);
                setShowGenerate(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B7A9E] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1B7A9E] hover:bg-[#EAF5F9] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Catat Tunai / Transfer
            </button>
          )}
        </div>
      </div>

      {/* Generate Invoice Form */}
      {showGenerate && data.permissions.canGenerate && (
        <form onSubmit={handleGenerateInvoices} className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EEF2F7] pb-3">
            <div>
              <h3 className="text-base font-semibold text-[#172438]">Generate Tagihan Sekolah</h3>
              <p className="text-xs text-[#55657B]">
                Otomatis mencegah tagihan duplikat untuk siswa, jenis, dan periode yang sama. Tagihan lama tidak berubah jika tarif baru berlaku.
              </p>
            </div>
            <button type="button" onClick={() => setShowGenerate(false)} className="text-xs text-[#55657B]">
              Tutup
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Target Generate</label>
              <select
                value={genForm.mode}
                onChange={(e) => setGenForm({ ...genForm, mode: e.target.value as 'class' | 'student' })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="class">Massal per Kelas</option>
                <option value="student">Individual per Siswa</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">
                {genForm.mode === 'class' ? 'Pilih Kelas' : 'Pilih Siswa'}
              </label>
              {genForm.mode === 'class' ? (
                <select
                  value={genForm.classId}
                  onChange={(e) => setGenForm({ ...genForm, classId: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
                >
                  {data.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={genForm.studentId}
                  onChange={(e) => setGenForm({ ...genForm, studentId: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
                >
                  {data.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.nis} · {s.className})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Jenis Tagihan</label>
              <select
                value={genForm.billingType}
                onChange={(e) => setGenForm({ ...genForm, billingType: e.target.value as typeof genForm.billingType })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="SPP">SPP</option>
                <option value="Uang Gedung">Uang Gedung</option>
                <option value="Kegiatan">Kegiatan</option>
                <option value="Buku">Buku</option>
                <option value="Seragam">Seragam</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Periode (YYYY-MM)</label>
              <input
                required
                value={genForm.periodMonth}
                onChange={(e) => setGenForm({ ...genForm, periodMonth: e.target.value })}
                placeholder="2027-01"
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#324358] mb-1">Judul Tagihan</label>
              <input
                required
                value={genForm.title}
                onChange={(e) => setGenForm({ ...genForm, title: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Nominal Bruto (Rp)</label>
              <input
                required
                type="number"
                min={1000}
                step={5000}
                value={genForm.grossAmount}
                onChange={(e) => setGenForm({ ...genForm, grossAmount: Number(e.target.value) })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Jatuh Tempo</label>
              <input
                required
                type="date"
                value={genForm.dueDate}
                onChange={(e) => setGenForm({ ...genForm, dueDate: e.target.value })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Jenis Potongan</label>
              <select
                value={genForm.discountType}
                onChange={(e) => setGenForm({ ...genForm, discountType: e.target.value as typeof genForm.discountType })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="none">Tanpa Potongan</option>
                <option value="potongan">Potongan Saudara / Khusus</option>
                <option value="beasiswa">Beasiswa</option>
                <option value="dispensasi">Dispensasi</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Nominal Potongan (Rp)</label>
              <input
                type="number"
                min={0}
                step={5000}
                value={genForm.discountAmount}
                onChange={(e) => setGenForm({ ...genForm, discountAmount: Number(e.target.value) })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#EEF2F7] pt-4">
            <p className="text-xs text-[#55657B]">
              Tagihan Neto:{' '}
              <strong className="font-mono text-sm text-[#172438]">
                {formatRupiah(Math.max(0, genForm.grossAmount - genForm.discountAmount))}
              </strong>
            </p>
            <motion.button
              type="submit"
              whileTap={{ scale: 0.98 }}
              disabled={submitting}
              className="rounded-lg bg-[#1B7A9E] px-5 py-2 text-sm font-medium text-white hover:bg-[#14617F] disabled:opacity-50"
            >
              {submitting ? 'Membuat...' : 'Generate Tagihan Sekarang'}
            </motion.button>
          </div>
        </form>
      )}

      {/* Record Cash / Manual Transfer Payment with Multi-Invoice Allocation */}
      {showRecordPayment && data.permissions.canVerify && (
        <form onSubmit={handleRecordPayment} className="rounded-xl border border-[#E3EAF2] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EEF2F7] pb-3">
            <div>
              <h3 className="text-base font-semibold text-[#172438]">Catat Pembayaran Tunai / Transfer Manual</h3>
              <p className="text-xs text-[#55657B]">
                Mendukung cicilan maupun alokasi satu pembayaran ke beberapa tagihan siswa sekaligus.
              </p>
            </div>
            <button type="button" onClick={() => setShowRecordPayment(false)} className="text-xs text-[#55657B]">
              Tutup
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Siswa</label>
              <select
                value={payStudentId}
                onChange={(e) => {
                  setPayStudentId(Number(e.target.value));
                  setAllocAmounts({});
                }}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                {data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.className})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Metode</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'cash' | 'manual_transfer')}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="cash">Tunai di Loket Sekolah</option>
                <option value="manual_transfer">Transfer Bank Manual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Tanggal Bayar</label>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">No. Referensi / Slip</label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="TUNAI-LOKET / TRF-BSI-..."
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {/* Open Invoices Allocation Picker */}
          <div className="border-t border-[#EEF2F7] pt-4">
            <p className="text-xs font-semibold text-[#324358] mb-2">Alokasi ke Tagihan Terbuka Siswa</p>
            {openStudentInvoices.length === 0 ? (
              <p className="text-xs text-[#1E8255]">Seluruh tagihan siswa ini sudah lunas.</p>
            ) : (
              <div className="divide-y divide-[#EEF2F7]">
                {openStudentInvoices.map((inv) => (
                  <div key={inv.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-[#172438]">
                        {inv.title} <span className="font-mono text-xs text-[#64748B]">({inv.invoiceNumber})</span>
                      </p>
                      <p className="text-xs text-[#55657B]">
                        Sisa saldo: <strong className="font-mono text-[#C43E4B]">{formatRupiah(inv.balance)}</strong> · Jatuh tempo {formatDateID(inv.dueDate)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={inv.balance}
                        step={5000}
                        value={allocAmounts[inv.id] ?? ''}
                        onChange={(e) => setAllocAmounts({ ...allocAmounts, [inv.id]: Number(e.target.value) })}
                        placeholder="Nominal alokasi"
                        className="w-40 rounded-lg border border-[#D4DFEC] px-3 py-1.5 text-sm font-mono text-right"
                      />
                      <button
                        type="button"
                        onClick={() => setAllocAmounts({ ...allocAmounts, [inv.id]: inv.balance })}
                        className="rounded-lg border border-[#D4DFEC] px-2.5 py-1.5 text-xs text-[#1B7A9E] hover:bg-[#EAF5F9] whitespace-nowrap"
                      >
                        Lunasi
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#EEF2F7] pt-4">
            <input
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder="Catatan kuitansi (opsional, misal: Cicilan tahap 2)..."
              className="flex-1 rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
            />
            <motion.button
              type="submit"
              whileTap={{ scale: 0.98 }}
              disabled={submitting || openStudentInvoices.length === 0}
              className="rounded-lg bg-[#1E8255] px-5 py-2 text-sm font-medium text-white hover:bg-[#166843] disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? 'Menyimpan...' : 'Simpan & Terbitkan Kuitansi'}
            </motion.button>
          </div>
        </form>
      )}

      {/* Table View: Invoices */}
      {subTab === 'invoices' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                <tr>
                  <th className="px-5 py-3">No. Tagihan & Siswa</th>
                  <th className="px-5 py-3">Jenis & Periode</th>
                  <th className="px-5 py-3 text-right">Neto</th>
                  <th className="px-5 py-3 text-right">Terverifikasi</th>
                  <th className="px-5 py-3 text-right">Sisa Saldo</th>
                  <th className="px-5 py-3">Status & Jatuh Tempo</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#64748B]">
                      Tidak ada tagihan yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const st = INVOICE_STATUS_META[inv.liveStatus] ?? { label: inv.liveStatus, colorClass: 'text-[#4B5B70]' };
                    return (
                      <tr key={inv.id} className="hover:bg-[#FAFCFE]">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-[#172438]">
                            {inv.studentName} <span className="text-xs text-[#64748B]">· Kelas {inv.className}</span>
                          </p>
                          <p className="font-mono text-xs text-[#64748B]">{inv.invoiceNumber}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="text-[#172438]">{inv.title}</p>
                          <p className="text-xs text-[#64748B]">
                            {inv.billingType} · {inv.periodMonth}
                            {inv.discountAmount > 0 ? ` · ${inv.discountType} -${formatRupiah(inv.discountAmount)}` : ''}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#172438]">
                          {formatRupiah(inv.netAmount)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#1E8255]">
                          {formatRupiah(inv.paidAmount)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold text-[#172438]">
                          {formatRupiah(inv.balance)}
                        </td>
                        <td className="px-5 py-3.5">
                          <p className={`text-xs font-semibold ${st.colorClass}`}>{st.label}</p>
                          <p className="text-xs text-[#64748B] font-mono">Tempo: {formatDateID(inv.dueDate)}</p>
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {data.permissions.canGenerate && inv.paidAmount === 0 && inv.liveStatus !== 'cancelled' ? (
                            <button
                              type="button"
                              onClick={() => setCancelInvModal({ id: inv.id, invoiceNumber: inv.invoiceNumber })}
                              className="text-xs font-medium text-[#C43E4B] hover:underline"
                            >
                              Batalkan
                            </button>
                          ) : (
                            <span className="text-xs text-[#8B9BB0]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {invPageMeta && invPageMeta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#EEF2F7] px-5 py-3 text-xs text-[#55657B]">
              <span>
                Halaman <strong className="font-mono text-[#172438]">{invPageMeta.page}</strong> dari{' '}
                <strong className="font-mono text-[#172438]">{invPageMeta.totalPages}</strong> ({invPageMeta.total} tagihan)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={invoicePage <= 1}
                  onClick={() => setInvoicePage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={invoicePage >= invPageMeta.totalPages}
                  onClick={() => setInvoicePage((p) => p + 1)}
                  className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Table View: Payments & Verification Queue */}
      {subTab === 'payments' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                <tr>
                  <th className="px-5 py-3">Kuitansi & Siswa</th>
                  <th className="px-5 py-3">Metode & Bukti</th>
                  <th className="px-5 py-3 text-right">Nominal</th>
                  <th className="px-5 py-3">Status Pembayaran</th>
                  <th className="px-5 py-3 text-right">Tindakan Bendahara</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {filteredPayments.map((pay) => {
                  const pSt = PAYMENT_STATUS_META[pay.status] ?? { label: pay.status, colorClass: 'text-[#4B5B70]' };
                  return (
                    <tr key={pay.id} className="hover:bg-[#FAFCFE]">
                      <td className="px-5 py-3.5">
                        <p className="font-mono text-xs font-semibold text-[#172438]">{pay.receiptNumber}</p>
                        <p className="text-sm font-medium text-[#172438]">
                          {pay.studentName} <span className="text-xs text-[#64748B]">· Kelas {pay.className}</span>
                        </p>
                        <p className="text-xs text-[#64748B]">
                          {pay.allocations.map((a) => `${a.invoiceNumber} (${formatRupiah(a.allocatedAmount)})`).join(', ')}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#4B5B70]">
                        <p className="font-medium text-[#172438]">
                          {pay.method === 'cash' ? 'Tunai' : 'Transfer Manual'} · {formatDateID(pay.paymentDate)}
                        </p>
                        <p className="font-mono text-[#55657B]">Ref: {pay.proofReference || '-'}</p>
                        {pay.proofFileName && (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="text-[#1B7A9E]">Lampiran: {pay.proofFileName}</span>
                            {pay.hasProofFile && (
                              <button
                                type="button"
                                onClick={() =>
                                  setProofPreview({
                                    paymentId: pay.id,
                                    receiptNumber: pay.receiptNumber,
                                    fileName: pay.proofFileName || `bukti-${pay.receiptNumber}`,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-[#CBE0EE] bg-[#F2F9FC] px-2 py-0.5 text-[11px] font-semibold text-[#1B7A9E] hover:bg-[#E4F3F9]"
                              >
                                <Eye className="h-3 w-3" />
                                Lihat Bukti
                              </button>
                            )}
                          </div>
                        )}
                        {pay.payerNote && <p className="mt-0.5 text-[#64748B]">"{pay.payerNote}"</p>}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold text-[#172438]">
                        {formatRupiah(pay.amount)}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <p className={`font-semibold ${pSt.colorClass}`}>{pSt.label}</p>
                        {pay.rejectionReason && (
                          <p className="mt-1 text-[#C43E4B] max-w-xs">Alasan tolak: {pay.rejectionReason}</p>
                        )}
                        {pay.reversalReason && (
                          <p className="mt-1 text-[#9A3412] max-w-xs">Alasan reversal: {pay.reversalReason}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {pay.status === 'pending_verification' && data.permissions.canVerify && (
                            <>
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.98 }}
                                disabled={submitting}
                                onClick={() => handleVerifyPayment(pay.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#1E8255] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#166843]"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Verifikasi
                              </motion.button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => setRejectModal({ id: pay.id, receiptNumber: pay.receiptNumber })}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#F2C6CB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#C43E4B] hover:bg-[#FDF2F3]"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Tolak
                              </button>
                            </>
                          )}
                          {pay.status === 'verified' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setReceiptModal({
                                    schoolName: tenantName,
                                    receiptNumber: pay.receiptNumber,
                                    studentName: pay.studentName,
                                    studentNis: pay.studentNis,
                                    className: pay.className,
                                    method: pay.method,
                                    paymentDate: pay.paymentDate,
                                    proofReference: pay.proofReference,
                                    amount: pay.amount,
                                    status: pay.status,
                                    payerNote: pay.payerNote,
                                    allocations: pay.allocations,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D4DFEC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA]"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Kuitansi
                              </button>
                              {data.permissions.canReverse && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReverseModal({ id: pay.id, receiptNumber: pay.receiptNumber, amount: pay.amount })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#F2C6CB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#C43E4B] hover:bg-[#FDF2F3]"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  Reversal
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {payPageMeta && payPageMeta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#EEF2F7] px-5 py-3 text-xs text-[#55657B]">
              <span>
                Halaman <strong className="font-mono text-[#172438]">{payPageMeta.page}</strong> dari{' '}
                <strong className="font-mono text-[#172438]">{payPageMeta.totalPages}</strong> ({payPageMeta.total} transaksi)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={paymentPage <= 1}
                  onClick={() => setPaymentPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={paymentPage >= payPageMeta.totalPages}
                  onClick={() => setPaymentPage((p) => p + 1)}
                  className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!rejectModal}
        title={`Tolak Bukti Transfer ${rejectModal?.receiptNumber ?? ''}`}
        description="Bukti yang ditolak tidak mengurangi saldo tagihan. Alasan penolakan akan dikirim ke Portal Wali agar wali murid dapat mengunggah ulang bukti yang benar."
        confirmLabel="Tolak Bukti Transfer"
        variant="danger"
        requireReason
        loading={submitting}
        onCancel={() => setRejectModal(null)}
        onConfirm={handleRejectPayment}
      />

      <ConfirmDialog
        open={!!reverseModal}
        title={`Koreksi Reversal ${reverseModal?.receiptNumber ?? ''}`}
        description={`Tindakan ini akan membalikkan pembayaran sebesar ${reverseModal ? formatRupiah(reverseModal.amount) : ''}, mengembalikan saldo tagihan siswa, dan mencatat audit log permanen.`}
        confirmLabel="Konfirmasi Reversal"
        variant="danger"
        requireReason
        reasonLabel="Alasan koreksi reversal (wajib untuk audit)"
        loading={submitting}
        onCancel={() => setReverseModal(null)}
        onConfirm={handleReversePayment}
      />

      <ConfirmDialog
        open={!!cancelInvModal}
        title={`Batalkan Tagihan ${cancelInvModal?.invoiceNumber ?? ''}`}
        description="Tagihan yang dibatalkan tidak lagi dihitung dalam total tagihan neto maupun reminder SPP."
        confirmLabel="Batalkan Tagihan"
        variant="danger"
        requireReason
        loading={submitting}
        onCancel={() => setCancelInvModal(null)}
        onConfirm={handleCancelInvoice}
      />

      <ReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />

      <ProofPreviewModal
        open={!!proofPreview}
        proofUrl={proofPreview ? `/api/school/payments/${proofPreview.paymentId}/proof` : null}
        membershipId={membershipId}
        receiptNumber={proofPreview?.receiptNumber}
        fileName={proofPreview?.fileName}
        onClose={() => setProofPreview(null)}
      />
    </div>
  );
};
