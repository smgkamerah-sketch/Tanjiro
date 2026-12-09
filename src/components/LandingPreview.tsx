import React, { useState } from 'react';
import { CheckCircle2, Clock, PackageCheck, Receipt, Smartphone, AlertCircle } from 'lucide-react';

type PreviewTab = 'spp' | 'distribusi' | 'parent';

const SPP_ROWS = [
  {
    nis: '20260401',
    name: 'Aisyah Rahma Putri',
    kelas: '4A',
    neto: 'Rp 650.000',
    terbayar: 'Rp 650.000',
    status: 'Lunas',
    statusColor: 'text-[#1E8255]',
  },
  {
    nis: '20260408',
    name: 'Bima Pratama Wijaya',
    kelas: '4A',
    neto: 'Rp 650.000',
    terbayar: 'Rp 350.000',
    status: 'Cicilan (Partial)',
    statusColor: 'text-[#B86B11]',
  },
  {
    nis: '20260512',
    name: 'Nadia Kusuma Dewi',
    kelas: '5B',
    neto: 'Rp 650.000',
    terbayar: 'Rp 0',
    status: 'Menunggak',
    statusColor: 'text-[#C43E4B]',
  },
];

const DISTRIBUSI_ROWS = [
  {
    barang: 'Paket Buku Tematik Kelas 4',
    ukuran: 'Standar',
    stok: 14,
    terserah: '26 / 28 siswa',
    sisa: '2 belum ambil',
  },
  {
    barang: 'Seragam Olahraga SD',
    ukuran: 'M · L',
    stok: 9,
    terserah: '22 / 28 siswa',
    sisa: '6 belum ambil',
  },
  {
    barang: 'Seragam Batik Sekolah',
    ukuran: 'S · M · L',
    stok: 19,
    terserah: '28 / 28 siswa',
    sisa: 'Lengkap',
  },
];

const PARENT_CHILDREN = [
  {
    id: 'aisyah',
    name: 'Aisyah Rahma Putri',
    kelas: 'Kelas 4A · NIS 20260401',
    sppPeriode: 'Desember 2026',
    sppNominal: 'Rp 650.000',
    sppStatus: 'Lunas Terverifikasi',
    sppStatusColor: 'text-[#1E8255]',
    distribusi: 'Buku Tematik (Diterima) · Seragam Olahraga (Sebagian 1/2)',
    pengumuman: 'Pembagian rapor semester ganjil dilaksanakan Sabtu, 19 Desember 2026.',
  },
  {
    id: 'fathan',
    name: 'Fathan Malik Putra',
    kelas: 'Kelas 2B · NIS 20260214',
    sppPeriode: 'Desember 2026',
    sppNominal: 'Rp 600.000',
    sppStatus: 'Menunggu Verifikasi Bukti Transfer',
    sppStatusColor: 'text-[#B86B11]',
    distribusi: 'Buku Tematik (Diterima) · Seragam Batik (Menunggu Pengambilan)',
    pengumuman: 'Pengambilan seragam batik kelas 2B dibuka di ruang TU pukul 08.00–13.00.',
  },
];

export const LandingPreview: React.FC = () => {
  const [activeTab, setActiveTab] = useState<PreviewTab>('spp');
  const [selectedChildId, setSelectedChildId] = useState<string>('aisyah');

  const activeChild =
    PARENT_CHILDREN.find((c) => c.id === selectedChildId) ?? PARENT_CHILDREN[0];

  return (
    <div className="rounded-2xl border border-[#DCE5F0] bg-white shadow-[0_18px_48px_-28px_rgba(23,36,56,0.16)] overflow-hidden">
      {/* Window chrome + tenant context */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EEF5] bg-[#F8FAFD] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#D4DFEC]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#D4DFEC]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#D4DFEC]" />
          </div>
          <span className="ml-1 truncate font-mono text-xs text-[#55657B]">
            sdit-cahaya-nusantara · Pratinjau Ruang Kerja
          </span>
        </div>

        {/* Interactive module switcher */}
        <div className="inline-flex rounded-lg border border-[#DCE5F0] bg-white p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('spp')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
              activeTab === 'spp'
                ? 'bg-[#EAF5F9] text-[#14617F]'
                : 'text-[#55657B] hover:text-[#172438]'
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>Laporan SPP</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('distribusi')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
              activeTab === 'distribusi'
                ? 'bg-[#EAF5F9] text-[#14617F]'
                : 'text-[#55657B] hover:text-[#172438]'
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" />
            <span>Distribusi</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('parent')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
              activeTab === 'parent'
                ? 'bg-[#EAF5F9] text-[#14617F]'
                : 'text-[#55657B] hover:text-[#172438]'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Parent Portal</span>
          </button>
        </div>
      </div>

      {/* Preview Body */}
      <div className="p-5 sm:p-6">
        {activeTab === 'spp' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-[#1B7A9E]">
                  Backoffice Bendahara · Periode Desember 2026
                </p>
                <h3 className="mt-0.5 text-base font-bold text-[#172438]">
                  Ringkasan Penerimaan & Verifikasi SPP
                </h3>
              </div>
              <span className="text-xs text-[#64748B] tabular-nums">
                214 siswa aktif · 214 tagihan
              </span>
            </div>

            {/* PDD §04 strict separation: Nominal vs Student counts vs Pending */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E8EEF5] bg-[#FAFBFD] p-3.5">
                <p className="text-[11px] font-medium text-[#55657B]">Penerimaan Terverifikasi</p>
                <p className="mt-1 font-mono text-base font-bold text-[#172438] tabular-nums">
                  Rp 114.200.000
                </p>
                <p className="mt-0.5 text-[11px] text-[#1E8255] tabular-nums">
                  Collection rate 82,4%
                </p>
              </div>
              <div className="rounded-xl border border-[#E8EEF5] bg-[#FAFBFD] p-3.5">
                <p className="text-[11px] font-medium text-[#55657B]">Sisa Tagihan Neto</p>
                <p className="mt-1 font-mono text-base font-bold text-[#172438] tabular-nums">
                  Rp 24.350.000
                </p>
                <p className="mt-0.5 text-[11px] text-[#55657B] tabular-nums">
                  174 lunas · 24 cicilan · 16 tunggak
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl border border-[#F1E4D1] bg-[#FDF9F3] p-3.5">
                <p className="text-[11px] font-medium text-[#8C5410]">Bukti Transfer Pending</p>
                <p className="mt-1 font-mono text-base font-bold text-[#B86B11] tabular-nums">
                  4 transaksi
                </p>
                <p className="mt-0.5 text-[11px] text-[#8C5410]">
                  Terpisah dari penerimaan
                </p>
              </div>
            </div>

            {/* Clean tabular preview */}
            <div className="overflow-x-auto rounded-xl border border-[#E8EEF5]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E8EEF5] bg-[#F8FAFD] text-[#55657B]">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Siswa</th>
                    <th className="px-3 py-2.5 font-medium">Tagihan Neto</th>
                    <th className="px-3 py-2.5 font-medium">Terverifikasi</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {SPP_ROWS.map((row) => (
                    <tr key={row.nis} className="bg-white">
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-[#172438]">{row.name}</p>
                        <p className="font-mono text-[11px] text-[#64748B]">
                          {row.nis} · Kelas {row.kelas}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#324358] tabular-nums">
                        {row.neto}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#172438] tabular-nums">
                        {row.terbayar}
                      </td>
                      <td className={`px-3.5 py-2.5 text-right font-semibold ${row.statusColor}`}>
                        {row.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-start gap-2 text-xs text-[#55657B]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B7A9E]" />
              <span>
                Koreksi pembayaran menggunakan mekanisme reversal beralasan dan tercatat di audit log.
              </span>
            </div>
          </div>
        )}

        {activeTab === 'distribusi' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-[#1B7A9E]">
                  Petugas Distribusi · Tahun Ajaran 2026/2027
                </p>
                <h3 className="mt-0.5 text-base font-bold text-[#172438]">
                  Stok & Serah Terima Buku dan Seragam
                </h3>
              </div>
              <span className="text-xs text-[#64748B]">Validasi batas stok & alokasi aktif</span>
            </div>

            <div className="divide-y divide-[#EEF2F7] rounded-xl border border-[#E8EEF5]">
              {DISTRIBUSI_ROWS.map((item) => (
                <div
                  key={item.barang}
                  className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#172438]">{item.barang}</p>
                    <p className="text-xs text-[#55657B]">
                      Ukuran {item.ukuran} · Sisa stok gudang:{' '}
                      <span className="font-mono font-semibold text-[#172438] tabular-nums">
                        {item.stok} unit
                      </span>
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="font-mono text-xs font-semibold text-[#172438] tabular-nums">
                      {item.terserah}
                    </p>
                    <p
                      className={`text-xs font-medium ${
                        item.sisa === 'Lengkap' ? 'text-[#1E8255]' : 'text-[#B86B11]'
                      }`}
                    >
                      {item.sisa}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#F4F8FB] p-3.5 text-xs text-[#3D5066]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1E8255]" />
              <span>
                Mendukung pengambilan sebagian, bukti serah terima bertanggal & nama petugas, serta
                pengiriman reminder in-app otomatis bagi siswa yang belum mengambil.
              </span>
            </div>
          </div>
        )}

        {activeTab === 'parent' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#1B7A9E]">
                  Parent Portal (Mobile-First) · Relasi Terverifikasi Sekolah
                </p>
                <h3 className="mt-0.5 text-base font-bold text-[#172438]">
                  Pantau Tagihan & Informasi Anak
                </h3>
              </div>

              <div className="inline-flex rounded-lg border border-[#DCE5F0] bg-[#F8FAFD] p-0.5 text-xs">
                {PARENT_CHILDREN.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setSelectedChildId(child.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      activeChild.id === child.id
                        ? 'bg-white text-[#172438] shadow-xs'
                        : 'text-[#55657B] hover:text-[#172438]'
                    }`}
                  >
                    {child.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#E8EEF5] bg-[#FAFBFD] p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E8EEF5] pb-3">
                <div>
                  <p className="text-sm font-bold text-[#172438]">{activeChild.name}</p>
                  <p className="font-mono text-xs text-[#55657B]">{activeChild.kelas}</p>
                </div>
                <span className={`text-xs font-semibold ${activeChild.sppStatusColor}`}>
                  {activeChild.sppStatus}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium text-[#55657B]">
                    Tagihan SPP · {activeChild.sppPeriode}
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#172438] tabular-nums">
                    {activeChild.sppNominal}
                  </p>
                  <p className="mt-1 text-xs text-[#55657B]">
                    Transfer manual ke rekening sekolah lalu unggah bukti untuk diverifikasi bendahara.
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#55657B]">Status Buku & Seragam</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#324358]">
                    {activeChild.distribusi}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-[#E8EEF5] bg-white p-3.5 text-xs text-[#4B5B70]">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#1B7A9E]" />
              <div>
                <p className="font-semibold text-[#172438]">Pengumuman Sekolah</p>
                <p className="mt-0.5">{activeChild.pengumuman}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
