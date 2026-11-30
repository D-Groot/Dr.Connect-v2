import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Phone,
  Search,
  XCircle,
} from 'lucide-react';
import type { Appointment } from '../types/clinic';

interface AppointmentsLedgerProps {
  appointments: Appointment[];
  highlightedAppointmentId: string | null;
  highlightAction: 'booked' | 'cancelled' | null;
  onCancelAppointment: (appointment: Appointment) => void;
  onDownloadToken: (appointment: Appointment) => void;
  cancellingId: string | null;
  compact?: boolean;
  onViewAll?: () => void;
}

export const AppointmentsLedger: React.FC<AppointmentsLedgerProps> = ({
  appointments,
  highlightedAppointmentId,
  highlightAction,
  onCancelAppointment,
  onDownloadToken,
  cancellingId,
  compact = false,
  onViewAll,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Confirmed' | 'Cancelled'>('All');

  const filtered = useMemo(() => {
    const list = appointments.filter((apt) => {
      if (statusFilter !== 'All' && apt.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          apt.patientName.toLowerCase().includes(q) ||
          apt.phoneNumber.toLowerCase().includes(q) ||
          apt.phoneNormalized.includes(q.replace(/\D/g, '')) ||
          apt.doctorName.toLowerCase().includes(q) ||
          apt.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return compact ? list.slice(0, 6) : list;
  }, [appointments, compact, query, statusFilter]);

  return (
    <section
      aria-label="Appointments"
      className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white"
    >
      <div className="flex flex-col gap-3 border-b border-[#E2E8F0] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center justify-between gap-3 sm:justify-start">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0F172A]">
              Appointments
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Live bookings matched by caller phone number
            </p>
          </div>
          {compact && onViewAll && appointments.length > 6 && (
            <button
              type="button"
              onClick={onViewAll}
              className="inline-flex min-h-[36px] items-center gap-0.5 whitespace-nowrap shrink-0 text-xs font-semibold text-[#0D7A6E] hover:underline"
            >
              View all ({appointments.length})
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:w-52">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Phone, patient, token..."
              className="min-h-[40px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-2 pr-3 pl-9 text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D7A6E] focus:bg-white focus:outline-none sm:text-xs"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F1F5F9] p-1 sm:flex sm:items-center">
            {(['All', 'Confirmed', 'Cancelled'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`min-h-[34px] whitespace-nowrap shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                  statusFilter === status
                    ? 'bg-white text-[#0B3D61] shadow-2xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile Touch Card List */}
      <div className="divide-y divide-[#E2E8F0] md:hidden">
        {filtered.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-[#64748B]">
            No appointments match your filter.
          </div>
        ) : (
          filtered.map((apt) => {
            const isHighlighted = highlightedAppointmentId === apt.id;
            const flashClass = isHighlighted
              ? highlightAction === 'cancelled'
                ? 'animate-row-cancelled'
                : 'animate-row-booked'
              : '';
            const isConfirmed = apt.status === 'Confirmed';

            return (
              <div key={apt.id} className={`space-y-3 p-4 ${flashClass}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-[#0F172A] truncate">
                      {apt.doctorName}
                    </p>
                    <p className="text-xs text-[#0D7A6E] font-medium">
                      {apt.specialty}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-xs font-semibold">
                    {isConfirmed ? (
                      <span className="inline-flex items-center gap-1 text-[#0D7A6E]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirmed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#DC2626]">
                        <XCircle className="h-3.5 w-3.5" />
                        Cancelled
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 text-xs text-[#475569]">
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <CalendarDays className="h-3.5 w-3.5 text-[#64748B]" />
                    {apt.date}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                    {apt.time}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Phone className="h-3.5 w-3.5 text-[#64748B]" />
                    {apt.phoneNumber}
                  </span>
                  <span className="truncate text-[#0F172A] font-medium">
                    {apt.patientName} · <span className="font-mono text-[#64748B]">{apt.id}</span>
                  </span>
                </div>

                {isConfirmed && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onDownloadToken(apt)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#B8E6DF] bg-[#E6F7F5] px-3 py-2 text-xs font-semibold text-[#0B3D61] transition-colors active:scale-[0.98]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Pass
                    </button>
                    <button
                      type="button"
                      disabled={cancellingId === apt.id}
                      onClick={() => onCancelAppointment(apt)}
                      className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#475569] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-50"
                    >
                      {cancellingId === apt.id ? 'Cancelling...' : 'Cancel'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop High-Density Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
              <th className="px-6 py-3 font-semibold">Token</th>
              <th className="px-4 py-3 font-semibold">Phone</th>
              <th className="px-4 py-3 font-semibold">Patient</th>
              <th className="px-4 py-3 font-semibold">Physician</th>
              <th className="px-4 py-3 font-semibold">Slot</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-6 py-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-10 text-center text-sm text-[#64748B]">
                  No appointments match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((apt) => {
                const isHighlighted = highlightedAppointmentId === apt.id;
                const flashClass = isHighlighted
                  ? highlightAction === 'cancelled'
                    ? 'animate-row-cancelled'
                    : 'animate-row-booked'
                  : '';

                return (
                  <tr
                    key={apt.id}
                    className={`transition-colors hover:bg-[#F8FAFC] ${flashClass}`}
                  >
                    <td className="whitespace-nowrap px-6 py-3 font-mono font-semibold text-[#0B3D61] tabular-nums">
                      {apt.id}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#334155] tabular-nums">
                      {apt.phoneNumber}
                    </td>
                    <td className="px-4 py-3 text-[#475569]">
                      <span className="font-semibold text-[#0F172A]">{apt.patientName}</span>
                      <span className="block max-w-[160px] truncate text-[11px] text-[#64748B]">
                        {apt.reason}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-[#0F172A]">{apt.doctorName}</span>
                      <span className="block text-[11px] text-[#64748B]">{apt.specialty}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[#334155] tabular-nums">
                      <span>{apt.date}</span>
                      <span className="mx-1 text-[#CBD5E1]">·</span>
                      <span>{apt.time}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">
                      {apt.status === 'Confirmed' ? (
                        <span className="inline-flex items-center gap-1 text-[#0D7A6E]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Confirmed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#DC2626]">
                          <XCircle className="h-3.5 w-3.5" />
                          Cancelled
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-right">
                      {apt.status === 'Confirmed' ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onDownloadToken(apt)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#B8E6DF] bg-[#E6F7F5] px-2.5 py-1.5 text-xs font-semibold text-[#0B3D61] transition-colors hover:bg-[#D5F2EE]"
                            title={`Download token pass for ${apt.id}`}
                          >
                            <Download className="h-3 w-3" />
                            Pass
                          </button>
                          <button
                            type="button"
                            disabled={cancellingId === apt.id}
                            onClick={() => onCancelAppointment(apt)}
                            className="rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-50"
                          >
                            {cancellingId === apt.id ? 'Cancelling...' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#94A3B8]">Closed</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
