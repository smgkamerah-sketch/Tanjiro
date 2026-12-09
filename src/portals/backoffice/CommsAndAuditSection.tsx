import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { formatDateTimeID } from '../../lib/format';
import { Bell, Send } from 'lucide-react';

interface CommsData {
  notifications: Array<{
    id: number;
    targetType: string;
    targetLabel: string;
    channel: string;
    category: string;
    title: string;
    message: string;
    createdAt: string;
  }>;
  classes: Array<{ id: number; name: string }>;
  canSend: boolean;
}

interface AuditLogRow {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  createdAt: string;
}

interface CommsAndAuditSectionProps {
  membershipId: number;
  mode: 'communications' | 'audit';
}

export const CommsAndAuditSection: React.FC<CommsAndAuditSectionProps> = ({ membershipId, mode }) => {
  const [comms, setComms] = useState<CommsData | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [annForm, setAnnForm] = useState({
    targetType: 'school' as 'school' | 'class',
    targetClassId: 0,
    title: '',
    message: '',
  });

  const [ticketForm, setTicketForm] = useState({ subject: '', message: '' });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'communications') {
        const res = await apiFetch<CommsData>('/api/school/communications', { membershipId });
        setComms(res);
        if (res.classes.length > 0 && annForm.targetClassId === 0) {
          setAnnForm((p) => ({ ...p, targetClassId: res.classes[0].id }));
        }
      } else {
        const res = await apiFetch<{ auditLogs: AuditLogRow[] }>('/api/school/audit-logs', { membershipId });
        setLogs(res.auditLogs);
      }
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memuat data.' });
    } finally {
      setLoading(false);
    }
  }, [membershipId, mode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/announcements', {
        method: 'POST',
        membershipId,
        body: {
          ...annForm,
          targetClassId: annForm.targetType === 'class' ? annForm.targetClassId : null,
        },
      });
      setFeedback({ type: 'success', text: 'Pengumuman In-App berhasil dipublikasikan ke Portal Wali, Guru, dan Siswa.' });
      setAnnForm((p) => ({ ...p, title: '', message: '' }));
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal kirim pengumuman.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunSppReminder = async (scheduleType: 'before_due' | 'after_due') => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        sentCount: number;
        skippedPaidOrCancelled: number;
        skippedDuplicate: number;
      }>('/api/school/reminders/spp', {
        method: 'POST',
        membershipId,
        body: { scheduleType },
      });
      setFeedback({
        type: 'success',
        text: `Reminder In-App pribadi diproses: ${res.sentCount} terkirim ke wali terkait · ${res.skippedPaidOrCancelled} dilewati (sudah lunas/dibatalkan) · ${res.skippedDuplicate} dilewati (cegah duplikat).`,
      });
      await loadData();
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim reminder.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/school/support-tickets', { method: 'POST', membershipId, body: ticketForm });
      setFeedback({ type: 'success', text: 'Tiket dukungan terkirim ke SaaS Owner Portal.' });
      setTicketForm({ subject: '', message: '' });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim tiket.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="h-64 rounded-xl border border-[#E3EAF2] bg-white animate-pulse" />;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-[#BCE3D0] bg-[#F1FAF5] text-[#186A45]'
              : 'border-[#F2C6CB] bg-[#FDF2F3] text-[#A6313D]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-semibold underline ml-4">
            Tutup
          </button>
        </div>
      )}

      {mode === 'communications' && comms && (
        <>
          {comms.canSend && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Announcement Composer */}
              <form
                onSubmit={handleSendAnnouncement}
                className="lg:col-span-7 rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-4"
              >
                <div>
                  <h2 className="text-sm font-semibold text-[#172438]">Buat Pengumuman Sekolah / Kelas (In-App)</h2>
                  <p className="text-xs text-[#55657B]">
                    Kanal MVP aktif: Notifikasi In-App. Integrasi WhatsApp resmi merupakan fase lanjutan dan belum diaktifkan.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <select
                    value={annForm.targetType}
                    onChange={(e) => setAnnForm({ ...annForm, targetType: e.target.value as 'school' | 'class' })}
                    className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                  >
                    <option value="school">Target: Seluruh Sekolah</option>
                    <option value="class">Target: Kelas Tertentu</option>
                  </select>
                  {annForm.targetType === 'class' && (
                    <select
                      value={annForm.targetClassId}
                      onChange={(e) => setAnnForm({ ...annForm, targetClassId: Number(e.target.value) })}
                      className="rounded-lg border border-[#D4DFEC] bg-white px-3 py-2 text-xs"
                    >
                      {comms.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          Kelas {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <input
                  required
                  value={annForm.title}
                  onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                  placeholder="Judul pengumuman..."
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
                <textarea
                  required
                  rows={3}
                  value={annForm.message}
                  onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
                  placeholder="Isi pengumuman untuk wali murid dan siswa..."
                  className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-medium text-white hover:bg-[#14617F]"
                >
                  <Send className="h-3.5 w-3.5" />
                  Kirim Pengumuman In-App
                </button>
              </form>

              {/* SPP Reminder Triggers */}
              <div className="lg:col-span-5 rounded-xl border border-[#E3EAF2] bg-white p-5 flex flex-col justify-between space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#172438]">Jadwal Reminder SPP Pribadi</h2>
                  <p className="mt-1 text-xs text-[#55657B] leading-relaxed">
                    Sesuai aturan bisnis PDD: sistem memeriksa saldo aktif sebelum mengirim, otomatis melewati tagihan
                    <strong> Lunas / Dibatalkan</strong>, mencegah pengiriman duplikat, dan mengirim secara
                    <strong> pribadi ke wali terkait</strong> (bukan grup kelas).
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRunSppReminder('before_due')}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#1B7A9E] bg-white px-4 py-2.5 text-xs font-semibold text-[#1B7A9E] hover:bg-[#EAF5F9] transition-colors"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Kirim Reminder Sebelum Jatuh Tempo (Belum Bayar / Cicilan)
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRunSppReminder('after_due')}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B7A9E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#14617F] transition-colors"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Kirim Reminder Sesudah Jatuh Tempo (Menunggak)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Delivery History */}
          <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7]">
              <h3 className="text-sm font-semibold text-[#172438]">Riwayat Pengiriman Notifikasi & Pengumuman In-App</h3>
            </div>
            <div className="divide-y divide-[#EEF2F7]">
              {comms.notifications.map((n) => (
                <div key={n.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span>
                      <strong className="text-[#1B7A9E]">{n.targetLabel}</strong> · Kanal: In-App · {n.category}
                    </span>
                    <span className="font-mono">{formatDateTimeID(n.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#172438]">{n.title}</p>
                  <p className="mt-0.5 text-xs text-[#4B5B70] leading-relaxed">{n.message}</p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {mode === 'audit' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E3EAF2] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7]">
              <h2 className="text-sm font-semibold text-[#172438]">Audit Log Operasional Sekolah</h2>
              <p className="text-xs text-[#55657B]">
                Mencatat setiap verifikasi pembayaran, penolakan bukti, reversal, generate tagihan, dan perubahan data penting.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#EEF2F7] bg-[#FAFCFE] font-semibold text-[#55657B]">
                  <tr>
                    <th className="px-5 py-3">Waktu</th>
                    <th className="px-5 py-3">Pengguna & Peran</th>
                    <th className="px-5 py-3">Aksi</th>
                    <th className="px-5 py-3">Entitas</th>
                    <th className="px-5 py-3">Alasan / Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-[#64748B]">
                        Belum ada catatan audit pada sekolah ini.
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#FAFCFE]">
                        <td className="px-5 py-3 font-mono text-[#64748B] whitespace-nowrap">
                          {formatDateTimeID(log.createdAt)}
                        </td>
                        <td className="px-5 py-3">
                          <span className="font-medium text-[#172438]">{log.actorEmail}</span>{' '}
                          <span className="text-[#64748B]">({log.actorRole})</span>
                        </td>
                        <td className="px-5 py-3 font-mono font-semibold text-[#1B7A9E]">{log.action}</td>
                        <td className="px-5 py-3 font-mono text-[#4B5B70]">
                          {log.entityType} #{log.entityId}
                        </td>
                        <td className="px-5 py-3 text-[#4B5B70]">{log.reason || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSubmitSupportTicket} className="rounded-xl border border-[#E3EAF2] bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#172438]">Hubungi Dukungan Platform SekolahHub</h3>
            <p className="text-xs text-[#55657B]">Kirim tiket pertanyaan langganan, upgrade kapasitas siswa, atau kendala teknis ke Owner SaaS.</p>
            <input
              required
              value={ticketForm.subject}
              onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
              placeholder="Subjek tiket dukungan..."
              className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={2}
              value={ticketForm.message}
              onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })}
              placeholder="Jelaskan kebutuhan sekolah Anda..."
              className="w-full rounded-lg border border-[#D4DFEC] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#1B7A9E] px-4 py-2 text-xs font-medium text-white hover:bg-[#14617F]"
            >
              Kirim Tiket Dukungan
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
