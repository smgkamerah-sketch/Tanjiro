import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { FeedbackBanner } from '../../components/FeedbackBanner';
import { DIST_STATUS_META, formatDateTimeID, formatRupiah } from '../../lib/format';
import { ArrowDownUp, Check, PackagePlus, Pencil, Plus, X } from 'lucide-react';

interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface DistributionData {
  items: Array<{
    id: number;
    code: string;
    name: string;
    category: string;
    sizeVariant: string;
    unitPrice: number;
    stockQty: number;
  }>;
  stockMovements: Array<{
    id: number;
    itemName: string;
    movementType: string;
    quantity: number;
    note: string;
    createdAt: string;
  }>;
  distributions: Array<{
    id: number;
    studentId: number;
    itemId: number;
    allocatedQty: number;
    takenQty: number;
    remainingQty: number;
    status: string;
    lastTakenAt: string | null;
    officerName: string | null;
    receiptNote: string | null;
    item: { id: number; name: string; sizeVariant: string; stockQty: number; category: string } | null;
    student: { id: number; nis: string; fullName: string } | null;
    className: string;
  }>;
  pagination?: PageMeta;
  students: Array<{ id: number; nis: string; fullName: string; className: string }>;
  classRecap: Array<{
    classId: number;
    className: string;
    totalAllocations: number;
    completed: number;
    partial: number;
    unclaimed: number;
  }>;
}

interface DistributionSectionProps {
  membershipId: number;
  canWrite: boolean;
  defaultOfficerName: string;
}

export const DistributionSection: React.FC<DistributionSectionProps> = ({
  membershipId,
  canWrite,
  defaultOfficerName,
}) => {
  const [data, setData] = useState<DistributionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [subTab, setSubTab] = useState<'allocations' | 'inventory' | 'recap'>('allocations');
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Forms
  const [showAddItem, setShowAddItem] = useState(false);
  const [itemForm, setItemForm] = useState({
    code: '',
    name: '',
    category: 'buku' as 'buku' | 'seragam',
    sizeVariant: '',
    unitPrice: 150000,
    initialStock: 10,
  });

  const [editItemTarget, setEditItemTarget] = useState<DistributionData['items'][number] | null>(null);
  const [editItemForm, setEditItemForm] = useState({
    code: '',
    name: '',
    category: 'buku' as 'buku' | 'seragam',
    sizeVariant: '',
    unitPrice: 0,
  });

  const [stockModalItem, setStockModalItem] = useState<{ id: number; name: string; stockQty: number } | null>(null);
  const [stockForm, setStockForm] = useState({ movementType: 'in' as 'in' | 'out', quantity: 5, note: '' });

  const [showAllocate, setShowAllocate] = useState(false);
  const [allocForm, setAllocForm] = useState({ studentId: 0, itemId: 0, allocatedQty: 1 });

  const [handoverTarget, setHandoverTarget] = useState<DistributionData['distributions'][number] | null>(null);
  const [handoverForm, setHandoverForm] = useState({
    quantity: 1,
    officerName: defaultOfficerName,
    receiptNote: 'Diterima langsung di ruang distribusi sekolah',
  });

  useEffect(() => {
    if (!handoverTarget && !stockModalItem && !editItemTarget) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHandoverTarget(null);
        setStockModalItem(null);
        setEditItemTarget(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handoverTarget, stockModalItem, editItemTarget]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DistributionData>(`/api/school/distribution?page=${page}&limit=25`, { membershipId });
      setData(res);
      if (res.students.length > 0 && allocForm.studentId === 0) {
        setAllocForm((p) => ({ ...p, studentId: res.students[0].id }));
      }
      if (res.items.length > 0 && allocForm.itemId === 0) {
        setAllocForm((p) => ({ ...p, itemId: res.items[0].id }));
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat distribusi.' });
    } finally {
      setLoading(false);
    }
  }, [membershipId, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleUpdateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItemTarget) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/items/${editItemTarget.id}`, {
        method: 'PATCH',
        membershipId,
        body: editItemForm,
      });
      setFeedback({ type: 'success', text: `Master barang "${editItemForm.name}" berhasil diperbarui.` });
      setEditItemTarget(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui barang.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/items', { method: 'POST', membershipId, body: itemForm });
      setFeedback({ type: 'success', text: `Master barang "${itemForm.name}" berhasil ditambahkan.` });
      setShowAddItem(false);
      setItemForm({ code: '', name: '', category: 'buku', sizeVariant: '', unitPrice: 150000, initialStock: 10 });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal tambah barang.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModalItem) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/items/${stockModalItem.id}/stock`, {
        method: 'POST',
        membershipId,
        body: stockForm,
      });
      setFeedback({ type: 'success', text: `Mutasi stok "${stockModalItem.name}" berhasil dicatat.` });
      setStockModalItem(null);
      setStockForm({ movementType: 'in', quantity: 5, note: '' });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mutasi stok.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/distributions/allocate', {
        method: 'POST',
        membershipId,
        body: allocForm,
      });
      setFeedback({ type: 'success', text: 'Alokasi barang ke siswa berhasil dibuat.' });
      setShowAllocate(false);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengalokasikan barang.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverTarget) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/school/distributions/${handoverTarget.id}/handover`, {
        method: 'POST',
        membershipId,
        body: handoverForm,
      });
      setFeedback({
        type: 'success',
        text: `Serah terima ${handoverForm.quantity} unit "${handoverTarget.item?.name}" untuk ${handoverTarget.student?.fullName} berhasil dicatat. Stok otomatis diperbarui.`,
      });
      setHandoverTarget(null);
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Serah terima gagal.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />;
  if (!data) return null;

  const visibleDists = onlyIncomplete
    ? data.distributions.filter((d) => d.status !== 'completed')
    : data.distributions;

  return (
    <div className="space-y-5">
      <FeedbackBanner
        type={feedback?.type === 'success' ? 'ok' : 'err'}
        text={feedback?.text ?? null}
        onRetry={feedback?.type === 'error' ? loadData : undefined}
      />

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3EAF2] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1 w-fit">
          <button
            type="button"
            onClick={() => setSubTab('allocations')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              subTab === 'allocations' ? 'bg-white text-[#172438] shadow-xs' : 'text-[#55657B]'
            }`}
          >
            Distribusi Siswa ({data.pagination?.total ?? data.distributions.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('inventory')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              subTab === 'inventory' ? 'bg-white text-[#172438] shadow-xs' : 'text-[#55657B]'
            }`}
          >
            Master Barang & Stok ({data.items.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('recap')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              subTab === 'recap' ? 'bg-white text-[#172438] shadow-xs' : 'text-[#55657B]'
            }`}
          >
            Rekap per Kelas
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {subTab === 'allocations' && (
            <label className="inline-flex items-center gap-2 text-xs text-[#324358]">
              <input
                type="checkbox"
                checked={onlyIncomplete}
                onChange={(e) => setOnlyIncomplete(e.target.checked)}
                className="rounded border-[#CBD5E1] accent-[#1B7A9E]"
              />
              Hanya Daftar Belum Ambil / Sebagian
            </label>
          )}
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSubTab('allocations');
                  setShowAllocate((v) => !v);
                  setShowAddItem(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B7A9E] bg-white px-3 py-1.5 text-xs font-medium text-[#1B7A9E] hover:bg-[#EAF5F9]"
              >
                <Plus className="h-3.5 w-3.5" />
                Alokasi Siswa
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubTab('inventory');
                  setShowAddItem((v) => !v);
                  setShowAllocate(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#14617F]"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                Tambah Barang
              </button>
            </>
          )}
        </div>
      </div>

      {/* Add Allocation Form */}
      {showAllocate && canWrite && (
        <form onSubmit={handleAllocate} className="rounded-xl border border-[#E3EAF2] bg-white p-5 flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-[#324358] mb-1">Siswa</label>
            <select
              value={allocForm.studentId}
              onChange={(e) => setAllocForm({ ...allocForm, studentId: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
            >
              {data.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} (Kelas {s.className})
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-medium text-[#324358] mb-1">Buku / Seragam</label>
            <select
              value={allocForm.itemId}
              onChange={(e) => setAllocForm({ ...allocForm, itemId: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
            >
              {data.items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} ({it.sizeVariant}) — Stok {it.stockQty}
                </option>
              ))}
            </select>
          </div>
          <div className="w-28">
            <label className="block text-xs font-medium text-[#324358] mb-1">Jumlah</label>
            <input
              type="number"
              min={1}
              max={10}
              value={allocForm.allocatedQty}
              onChange={(e) => setAllocForm({ ...allocForm, allocatedQty: Number(e.target.value) })}
              className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F]"
          >
            Simpan Alokasi
          </button>
        </form>
      )}

      {/* Add Item Form */}
      {showAddItem && canWrite && (
        <form onSubmit={handleCreateItem} className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#172438]">Tambah Master Buku / Seragam</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Kode</label>
              <input
                required
                value={itemForm.code}
                onChange={(e) => setItemForm({ ...itemForm, code: e.target.value })}
                placeholder="SR-PR-M"
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#324358] mb-1">Nama Barang</label>
              <input
                required
                value={itemForm.name}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                placeholder="Seragam Pramuka Lengkap"
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Kategori</label>
              <select
                value={itemForm.category}
                onChange={(e) => setItemForm({ ...itemForm, category: e.target.value as 'buku' | 'seragam' })}
                className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
              >
                <option value="buku">Buku</option>
                <option value="seragam">Seragam</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Ukuran / Varian</label>
              <input
                required
                value={itemForm.sizeVariant}
                onChange={(e) => setItemForm({ ...itemForm, sizeVariant: e.target.value })}
                placeholder="Ukuran M / Paket 1"
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#324358] mb-1">Stok Awal</label>
              <input
                required
                type="number"
                min={0}
                value={itemForm.initialStock}
                onChange={(e) => setItemForm({ ...itemForm, initialStock: Number(e.target.value) })}
                className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F]"
            >
              Simpan Barang
            </button>
          </div>
        </form>
      )}

      {/* SubTab 1: Student Distributions */}
      {subTab === 'allocations' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                <tr>
                  <th className="px-5 py-3">Siswa & Kelas</th>
                  <th className="px-5 py-3">Barang & Stok Gudang</th>
                  <th className="px-5 py-3 text-right">Diambil / Alokasi</th>
                  <th className="px-5 py-3">Status & Bukti Serah Terima</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {visibleDists.map((d) => {
                  const st = DIST_STATUS_META[d.status] ?? { label: d.status, colorClass: 'text-[#4B5B70]' };
                  const stockQty = d.item?.stockQty ?? 0;
                  return (
                    <tr key={d.id} className="hover:bg-[#FAFCFE]">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#172438]">{d.student?.fullName ?? '-'}</p>
                        <p className="text-xs text-[#64748B] font-mono">
                          NIS {d.student?.nis} · Kelas {d.className}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#172438]">{d.item?.name ?? '-'}</p>
                        <p className="text-xs text-[#64748B]">
                          {d.item?.sizeVariant} · Stok tersedia:{' '}
                          <span className={`font-mono font-semibold ${stockQty < d.remainingQty ? 'text-[#C43E4B]' : 'text-[#172438]'}`}>
                            {stockQty}
                          </span>
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold text-[#172438]">
                        {d.takenQty} / {d.allocatedQty}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <p className={`font-semibold ${st.colorClass}`}>{st.label}</p>
                        {d.officerName && (
                          <p className="text-[#55657B]">
                            Petugas: {d.officerName} · {formatDateTimeID(d.lastTakenAt)}
                          </p>
                        )}
                        {d.receiptNote && <p className="text-[#64748B]">{d.receiptNote}</p>}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {canWrite && d.remainingQty > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setHandoverTarget(d);
                              setHandoverForm({
                                quantity: d.remainingQty,
                                officerName: defaultOfficerName,
                                receiptNote: 'Diserahkan kepada wali murid / siswa',
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1B7A9E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#14617F]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Serah Terima
                          </button>
                        ) : (
                          <span className="text-xs text-[#8B9BB0]">Selesai</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data.pagination && data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#EEF2F7] px-5 py-3 text-xs text-[#55657B]">
              <span>
                Halaman <strong className="font-mono text-[#172438]">{data.pagination.page}</strong> dari{' '}
                <strong className="font-mono text-[#172438]">{data.pagination.totalPages}</strong> ({data.pagination.total} distribusi)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1 font-medium text-[#172438] hover:bg-[#F3F6FA] disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SubTab 2: Inventory & Stock Movements */}
      {subTab === 'inventory' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7]">
              <h3 className="text-sm font-semibold text-[#172438]">Master Barang & Ketersediaan Stok</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                  <tr>
                    <th className="px-5 py-3">Kode & Nama Barang</th>
                    <th className="px-5 py-3">Ukuran</th>
                    <th className="px-5 py-3 text-right">Harga Satuan</th>
                    <th className="px-5 py-3 text-right">Stok</th>
                    <th className="px-5 py-3 text-right">Mutasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {data.items.map((it) => (
                    <tr key={it.id} className="hover:bg-[#FAFCFE]">
                      <td className="px-5 py-3">
                        <p className="font-medium text-[#172438]">{it.name}</p>
                        <p className="font-mono text-xs text-[#64748B]">
                          {it.code} · {it.category === 'buku' ? 'Buku' : 'Seragam'}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-xs text-[#4B5B70]">{it.sizeVariant}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-xs text-[#4B5B70]">
                        {formatRupiah(it.unitPrice)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold">
                        <span className={it.stockQty <= 2 ? 'text-[#C43E4B]' : 'text-[#172438]'}>
                          {it.stockQty}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {canWrite && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditItemTarget(it);
                                setEditItemForm({
                                  code: it.code,
                                  name: it.name,
                                  category: it.category === 'seragam' ? 'seragam' : 'buku',
                                  sizeVariant: it.sizeVariant,
                                  unitPrice: it.unitPrice,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D4DFEC] bg-white px-2.5 py-1 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA]"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setStockModalItem({ id: it.id, name: it.name, stockQty: it.stockQty })}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D4DFEC] bg-white px-2.5 py-1 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA]"
                            >
                              <ArrowDownUp className="h-3 w-3" />
                              Stok
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7]">
              <h3 className="text-sm font-semibold text-[#172438]">Riwayat Mutasi Stok Terbaru</h3>
            </div>
            <div className="divide-y divide-[#EEF2F7] max-h-[420px] overflow-y-auto">
              {data.stockMovements.map((m) => (
                <div key={m.id} className="px-5 py-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#172438]">{m.itemName}</span>
                    <span
                      className={`font-mono font-semibold ${
                        m.movementType === 'in' ? 'text-[#1E8255]' : 'text-[#C43E4B]'
                      }`}
                    >
                      {m.movementType === 'in' ? `+${m.quantity}` : `-${m.quantity}`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[#55657B]">{m.note}</p>
                  <p className="mt-0.5 text-[11px] text-[#8B9BB0] font-mono">{formatDateTimeID(m.createdAt)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SubTab 3: Per-Class Recap */}
      {subTab === 'recap' && (
        <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EEF2F7]">
            <h3 className="text-sm font-semibold text-[#172438]">Rekap Distribusi Buku & Seragam per Kelas</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
                <tr>
                  <th className="px-5 py-3">Kelas</th>
                  <th className="px-5 py-3 text-right">Total Alokasi</th>
                  <th className="px-5 py-3 text-right">Lengkap Diambil</th>
                  <th className="px-5 py-3 text-right">Diambil Sebagian</th>
                  <th className="px-5 py-3 text-right">Belum Diambil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {data.classRecap.map((r) => (
                  <tr key={r.classId}>
                    <td className="px-5 py-3 font-semibold text-[#172438]">Kelas {r.className}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">{r.totalAllocations}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-[#1E8255]">{r.completed}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-[#B86B11]">{r.partial}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-[#C43E4B]">{r.unclaimed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Handover Modal */}
      <AnimatePresence>
        {handoverTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={() => setHandoverTarget(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleHandover}
              className="max-h-[90vh] overflow-y-auto w-full max-w-md rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#172438]">Catat Serah Terima Barang</h3>
                  <p className="mt-1 text-xs text-[#55657B]">
                    {handoverTarget.student?.fullName} · {handoverTarget.item?.name} (Sisa alokasi:{' '}
                    <strong className="font-mono">{handoverTarget.remainingQty}</strong> · Stok gudang:{' '}
                    <strong className="font-mono">{handoverTarget.item?.stockQty ?? 0}</strong>)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHandoverTarget(null)}
                  className="rounded-md p-1 text-[#55657B] hover:bg-[#F3F6FA]"
                  aria-label="Tutup modal serah terima"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">
                  Jumlah Diserahkan (mendukung pengambilan sebagian; dicek terhadap stok)
                </label>
                <input
                  type="number"
                  min={1}
                  value={handoverForm.quantity}
                  onChange={(e) => setHandoverForm({ ...handoverForm, quantity: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Nama Petugas</label>
                <input
                  required
                  value={handoverForm.officerName}
                  onChange={(e) => setHandoverForm({ ...handoverForm, officerName: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Bukti / Catatan Serah Terima</label>
                <input
                  required
                  value={handoverForm.receiptNote}
                  onChange={(e) => setHandoverForm({ ...handoverForm, receiptNote: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setHandoverTarget(null)}
                  className="rounded-lg border border-[#D4DFEC] px-4 py-2 text-sm text-[#324358]"
                >
                  Batal
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting}
                  className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F]"
                >
                  {submitting ? 'Memproses...' : 'Simpan Serah Terima'}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stock Movement Modal */}
      <AnimatePresence>
        {stockModalItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={() => setStockModalItem(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleAdjustStock}
              className="max-h-[90vh] overflow-y-auto w-full max-w-md rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#172438]">Mutasi Stok: {stockModalItem.name}</h3>
                  <p className="text-xs text-[#55657B]">Stok saat ini: {stockModalItem.stockQty}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setStockModalItem(null)}
                  className="rounded-md p-1 text-[#55657B] hover:bg-[#F3F6FA]"
                  aria-label="Tutup modal stok"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Jenis Mutasi</label>
                  <select
                    value={stockForm.movementType}
                    onChange={(e) => setStockForm({ ...stockForm, movementType: e.target.value as 'in' | 'out' })}
                    className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
                  >
                    <option value="in">Stok Masuk (+)</option>
                    <option value="out">Stok Keluar (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Jumlah</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={stockForm.quantity}
                    onChange={(e) => setStockForm({ ...stockForm, quantity: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Catatan</label>
                <input
                  required
                  value={stockForm.note}
                  onChange={(e) => setStockForm({ ...stockForm, note: e.target.value })}
                  placeholder="Restok dari penerbit / konveksi"
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStockModalItem(null)}
                  className="rounded-lg border border-[#D4DFEC] px-4 py-2 text-sm text-[#324358]"
                >
                  Batal
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting}
                  className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F]"
                >
                  Simpan Stok
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit Inventory Item Modal */}
      <AnimatePresence>
        {editItemTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={() => setEditItemTarget(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#172438]/40 p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleUpdateItem}
              className="max-h-[90vh] overflow-y-auto w-full max-w-md rounded-xl border border-[#E3EAF2] bg-white p-6 shadow-lg space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#172438]">Edit Master Barang Inventori</h3>
                  <p className="text-xs text-[#55657B]">Perubahan stok tetap dilakukan melalui menu Mutasi Stok.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditItemTarget(null)}
                  className="rounded-md p-1 text-[#55657B] hover:bg-[#F3F6FA]"
                  aria-label="Tutup modal edit barang"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Kode Barang</label>
                  <input
                    required
                    value={editItemForm.code}
                    onChange={(e) => setEditItemForm({ ...editItemForm, code: e.target.value })}
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Kategori</label>
                  <select
                    value={editItemForm.category}
                    onChange={(e) =>
                      setEditItemForm({ ...editItemForm, category: e.target.value as 'buku' | 'seragam' })
                    }
                    className="w-full rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-sm"
                  >
                    <option value="buku">Buku</option>
                    <option value="seragam">Seragam</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#324358] mb-1">Nama Barang</label>
                <input
                  required
                  value={editItemForm.name}
                  onChange={(e) => setEditItemForm({ ...editItemForm, name: e.target.value })}
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Ukuran / Varian</label>
                  <input
                    required
                    value={editItemForm.sizeVariant}
                    onChange={(e) => setEditItemForm({ ...editItemForm, sizeVariant: e.target.value })}
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#324358] mb-1">Harga Satuan (Rp)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    step={1000}
                    value={editItemForm.unitPrice}
                    onChange={(e) => setEditItemForm({ ...editItemForm, unitPrice: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditItemTarget(null)}
                  className="rounded-lg border border-[#D4DFEC] px-4 py-2 text-sm text-[#324358]"
                >
                  Batal
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting}
                  className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-sm font-medium text-white hover:bg-[#14617F]"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Barang'}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
