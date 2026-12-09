import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { exportToCsv, formatRupiah } from '../../lib/format';
import { FeedbackBanner } from '../../components/FeedbackBanner';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';

interface DashboardData {
  tenant: { id: number; name: string; jenjang: string; status: string } | null;
  subscription: {
    sub: { status: string; currentPeriodEnd: string };
    plan: { name: string; maxStudents: number };
  } | null;
  activeAcademicYear: { id: number; name: string } | null;
  filters: {
    classes: Array<{ id: number; name: string; gradeLevel: string }>;
    periods: string[];
  };
  metrics: {
    activeStudents: number;
    activeEmployees: number;
    totalNetNominal: number;
    verifiedAllocatedNominal: number;
    remainingNominal: number;
    collectionRateNominal: number;
    pendingVerificationCount: number;
    pendingTransferNominal: number;
    invoiceCounts: { total: number; paid: number; partial: number; unpaid: number; overdue: number };
    studentSettlement: { lunas: number; belumBayar: number; menunggak: number; sebagian: number };
    distributionIncompleteCount: number;
    lowStockItemsCount: number;
  };
  classBreakdown: Array<{
    classId: number;
    className: string;
    studentCount: number;
    invoiceCount: number;
    netNominal: number;
    verifiedNominal: number;
    remainingNominal: number;
    collectionRate: number;
    overdueInvoices: number;
    incompleteDistributions: number;
  }>;
}

interface DashboardSectionProps {
  membershipId: number;
  onNavigateTab: (tab: string) => void;
}

export const DashboardSection: React.FC<DashboardSectionProps> = ({ membershipId, onNavigateTab }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState<string>('');
  const [periodFilter, setPeriodFilter] = useState<string>('all');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (classFilter) qs.set('classId', classFilter);
      if (periodFilter && periodFilter !== 'all') qs.set('periodMonth', periodFilter);
      const res = await apiFetch<DashboardData>(`/api/school/dashboard?${qs.toString()}`, { membershipId });
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat laporan dashboard.');
    } finally {
      setLoading(false);
    }
  }, [membershipId, classFilter, periodFilter]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleExportSppReport = () => {
    if (!data) return;
    exportToCsv(
      `laporan-spp-${data.tenant?.name.toLowerCase().replace(/\s+/g, '-') ?? 'sekolah'}-${periodFilter}.csv`,
      [
        'Kelas',
        'Jumlah Siswa',
        'Jumlah Tagihan',
        'Tagihan Neto (Rp)',
        'Penerimaan Terverifikasi (Rp)',
        'Sisa Tagihan (Rp)',
        'Collection Rate Nominal (%)',
        'Tagihan Menunggak',
        'Distribusi Belum Selesai',
      ],
      data.classBreakdown.map((row) => [
        row.className,
        row.studentCount,
        row.invoiceCount,
        row.netNominal,
        row.verifiedNominal,
        row.remainingNominal,
        row.collectionRate,
        row.overdueInvoices,
        row.incompleteDistributions,
      ])
    );
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <FeedbackBanner
        type="err"
        text={error || 'Tidak dapat memuat ringkasan sekolah.'}
        onRetry={loadDashboard}
      />
    );
  }

  const m = data.metrics;

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3EAF2] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs text-[#64748B]">
            Tahun Ajaran Aktif: <strong className="text-[#172438]">{data.activeAcademicYear?.name ?? '-'}</strong>
            {' · '}Paket: <strong className="text-[#172438]">{data.subscription?.plan.name ?? '-'}</strong>
            {' · '}Kapasitas:{' '}
            <span className="font-mono tabular-nums font-medium text-[#172438]">
              {m.activeStudents}/{data.subscription?.plan.maxStudents ?? 0}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter Kelas"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438] focus:border-[#1B7A9E] focus:outline-none"
          >
            <option value="">Semua Kelas</option>
            {data.filters.classes.map((c) => (
              <option key={c.id} value={c.id}>
                Kelas {c.name} ({c.gradeLevel})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Periode"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438] focus:border-[#1B7A9E] focus:outline-none"
          >
            <option value="all">Semua Periode</option>
            {data.filters.periods.map((p) => (
              <option key={p} value={p}>
                Periode {p}
              </option>
            ))}
          </select>

          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            onClick={handleExportSppReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEC] bg-white px-3 py-1.5 text-xs font-medium text-[#172438] hover:bg-[#F3F6FA] transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Ekspor Laporan CSV
          </motion.button>
        </div>
      </div>

      {/* Primary Financial KPI Row (PDD §04: strictly separate Nominal, Verified, Remaining, Collection Rate) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="rounded-xl border border-[#E3EAF2] bg-white p-5 transition-shadow hover:shadow-sm"
        >
          <p className="text-xs font-medium text-[#55657B]">Tagihan Neto (Periode Terpilih)</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#172438]">
            {formatRupiah(m.totalNetNominal)}
          </p>
          <p className="mt-1.5 text-xs text-[#64748B] font-mono tabular-nums">
            {m.invoiceCounts.total} lembar tagihan aktif
          </p>
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="rounded-xl border border-[#E3EAF2] bg-white p-5 transition-shadow hover:shadow-sm"
        >
          <p className="text-xs font-medium text-[#55657B]">Penerimaan Terverifikasi</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#1E8255]">
            {formatRupiah(m.verifiedAllocatedNominal)}
          </p>
          <p className="mt-1.5 text-xs text-[#55657B]">
            Collection rate nominal:{' '}
            <strong className="font-mono tabular-nums text-[#1E8255]">{m.collectionRateNominal}%</strong>
          </p>
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="rounded-xl border border-[#E3EAF2] bg-white p-5 transition-shadow hover:shadow-sm"
        >
          <p className="text-xs font-medium text-[#55657B]">Sisa Tagihan Belum Lunas</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#C43E4B]">
            {formatRupiah(m.remainingNominal)}
          </p>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {m.invoiceCounts.overdue} menunggak · {m.invoiceCounts.partial} cicilan · {m.invoiceCounts.unpaid} belum bayar
          </p>
        </motion.div>

        <motion.div
          whileHover={{ y: -2 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="rounded-xl border border-[#E3EAF2] bg-white p-5 transition-shadow hover:shadow-sm"
        >
          <p className="text-xs font-medium text-[#55657B]">Bukti Transfer Pending (Belum Dihitung)</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#B86B11]">
            {formatRupiah(m.pendingTransferNominal)}
          </p>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {m.pendingVerificationCount} bukti menunggu cek bendahara
          </p>
        </motion.div>
      </div>

      {/* Secondary Row: Separate Student Settlement Status + Operational Metrics */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Per-Student Settlement & Operational Summary */}
        <div className="lg:col-span-5 rounded-xl border border-[#E3EAF2] bg-white p-5 flex flex-col justify-between space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#172438]">
              Status Pelunasan Per Siswa (Terpisah dari Jumlah Tagihan)
            </h2>
            <p className="mt-1 text-xs text-[#55657B]">
              Total siswa aktif: <span className="font-mono font-semibold text-[#172438]">{m.activeStudents}</span> · Guru & pegawai:{' '}
              <span className="font-mono font-semibold text-[#172438]">{m.activeEmployees}</span>
            </p>

            <div className="mt-4 divide-y divide-[#EEF2F7] text-sm">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4B5B70]">Siswa Lunas Penuh</span>
                <span className="font-mono tabular-nums font-semibold text-[#1E8255]">
                  {m.studentSettlement.lunas} siswa
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4B5B70]">Siswa Cicilan (Belum Lewat Tempo)</span>
                <span className="font-mono tabular-nums font-semibold text-[#B86B11]">
                  {m.studentSettlement.sebagian} siswa
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4B5B70]">Siswa Belum Bayar (Belum Lewat Tempo)</span>
                <span className="font-mono tabular-nums font-semibold text-[#4B5B70]">
                  {m.studentSettlement.belumBayar} siswa
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4B5B70]">Siswa Menunggak (Lewat Jatuh Tempo)</span>
                <span className="font-mono tabular-nums font-semibold text-[#C43E4B]">
                  {m.studentSettlement.menunggak} siswa
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-[#EEF2F7] pt-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#55657B]">Distribusi Buku & Seragam Belum Selesai</p>
              <p className="mt-0.5 text-sm font-semibold text-[#172438] font-mono tabular-nums">
                {m.distributionIncompleteCount} alokasi · {m.lowStockItemsCount} item stok menipis
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('distribution')}
              className="text-xs font-semibold text-[#1B7A9E] hover:underline whitespace-nowrap"
            >
              Lihat Distribusi
            </button>
          </div>
        </div>

        {/* Chart: Verified vs Remaining Nominal per Class */}
        <div className="lg:col-span-7 rounded-xl border border-[#E3EAF2] bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#172438]">
                Realisasi Penerimaan vs Sisa Tagihan per Kelas
              </h2>
              <p className="text-xs text-[#55657B]">
                Hanya menghitung pembayaran yang sudah diverifikasi bendahara
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.classBreakdown} margin={{ top: 8, right: 12, left: 10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8EEF5" vertical={false} />
                <XAxis dataKey="className" tick={{ fill: '#55657B', fontSize: 12 }} axisLine={{ stroke: '#E3EAF2' }} />
                <YAxis
                  tick={{ fill: '#55657B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}rb`}
                />
                <Tooltip
                  formatter={(value: unknown) => formatRupiah(Number(value))}
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: '#E3EAF2',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="verifiedNominal" name="Penerimaan Terverifikasi" fill="#1B7A9E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="remainingNominal" name="Sisa Tagihan" fill="#E39B4B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Per-Class Detailed SPP & Distribution Table */}
      <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEF2F7]">
          <h2 className="text-sm font-semibold text-[#172438]">Rekap Keuangan & Distribusi per Kelas</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] text-xs font-semibold text-[#55657B]">
              <tr>
                <th className="px-5 py-3">Kelas</th>
                <th className="px-5 py-3 text-right">Siswa</th>
                <th className="px-5 py-3 text-right">Tagihan</th>
                <th className="px-5 py-3 text-right">Tagihan Neto</th>
                <th className="px-5 py-3 text-right">Terverifikasi</th>
                <th className="px-5 py-3 text-right">Sisa Saldo</th>
                <th className="px-5 py-3 text-right">Collection Rate</th>
                <th className="px-5 py-3 text-right">Distribusi Belum Selesai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7]">
              {data.classBreakdown.map((row) => (
                <tr key={row.classId} className="hover:bg-[#FAFCFE]">
                  <td className="px-5 py-3 font-semibold text-[#172438]">Kelas {row.className}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#4B5B70]">{row.studentCount}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#4B5B70]">{row.invoiceCount}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#172438]">
                    {formatRupiah(row.netNominal)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums font-medium text-[#1E8255]">
                    {formatRupiah(row.verifiedNominal)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#C43E4B]">
                    {formatRupiah(row.remainingNominal)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#1B7A9E]">
                    {row.collectionRate}%
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-[#55657B]">
                    {row.incompleteDistributions}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
