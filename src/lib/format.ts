export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateID(value?: string | Date | null): string {
  if (!value) return '-';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeID(value?: string | Date | null): string {
  if (!value) return '-';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escapeCell = (cell: string | number | null | undefined) => {
    const str = cell === null || cell === undefined ? '' : String(cell);
    // Guard against spreadsheet formula injection
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];

  // UTF-8 BOM ensures Excel opens Indonesian characters cleanly
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const INVOICE_STATUS_META: Record<string, { label: string; colorClass: string }> = {
  paid: { label: 'Lunas', colorClass: 'text-[#1E8255]' },
  partial: { label: 'Cicilan', colorClass: 'text-[#B86B11]' },
  unpaid: { label: 'Belum Bayar', colorClass: 'text-[#4B5B70]' },
  overdue: { label: 'Menunggak', colorClass: 'text-[#C43E4B]' },
  cancelled: { label: 'Dibatalkan', colorClass: 'text-[#7C8B9E] line-through' },
};

export const PAYMENT_STATUS_META: Record<string, { label: string; colorClass: string }> = {
  verified: { label: 'Terverifikasi', colorClass: 'text-[#1E8255]' },
  pending_verification: { label: 'Menunggu Verifikasi', colorClass: 'text-[#B86B11]' },
  rejected: { label: 'Ditolak', colorClass: 'text-[#C43E4B]' },
  reversed: { label: 'Reversal (Koreksi)', colorClass: 'text-[#9A3412]' },
};

export const TENANT_STATUS_META: Record<string, { label: string; colorClass: string }> = {
  active: { label: 'Aktif', colorClass: 'text-[#1E8255]' },
  trial: { label: 'Masa Trial', colorClass: 'text-[#1B7A9E]' },
  grace_period: { label: 'Grace Period', colorClass: 'text-[#B86B11]' },
  read_only: { label: 'Baca-Saja (Read-Only)', colorClass: 'text-[#B86B11]' },
  suspended: { label: 'Ditangguhkan', colorClass: 'text-[#C43E4B]' },
};

export const DIST_STATUS_META: Record<string, { label: string; colorClass: string }> = {
  completed: { label: 'Lengkap Diambil', colorClass: 'text-[#1E8255]' },
  partial: { label: 'Diambil Sebagian', colorClass: 'text-[#B86B11]' },
  unclaimed: { label: 'Belum Diambil', colorClass: 'text-[#C43E4B]' },
};
