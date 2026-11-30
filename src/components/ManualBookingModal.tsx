import React, { useState } from 'react';
import { CalendarDays, Clock, MapPin, X } from 'lucide-react';
import type { Doctor, Slot } from '../types/clinic';
import { DoctorAvatar } from '../utils/doctorAssets';

interface ManualBookingModalProps {
  doctor: Doctor | null;
  slot: Slot | null;
  onClose: () => void;
  onConfirm: (payload: {
    phoneNumber: string;
    patientName: string;
    reason: string;
    doctorName: string;
    date: string;
    time: string;
  }) => Promise<void>;
}

export const ManualBookingModal: React.FC<ManualBookingModalProps> = ({
  doctor,
  slot,
  onClose,
  onConfirm,
}) => {
  const [phoneNumber, setPhoneNumber] = useState('');
  const [patientName, setPatientName] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!doctor || !slot) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber.trim()) {
      setError('Please enter your phone number to receive a visit token.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm({
        phoneNumber: phoneNumber.trim(),
        patientName: patientName.trim() || 'Walk-in Patient',
        reason: reason.trim() || 'General consultation',
        doctorName: doctor.name,
        date: slot.date,
        time: slot.time,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to book slot.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B3D61]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Appointment Slot"
    >
      <div className="w-full max-w-md overflow-hidden rounded-t-3xl border border-[#E2E8F0] bg-white shadow-2xl sm:rounded-2xl">
        {/* Mobile drag handle affordance */}
        <div className="flex justify-center pt-3 sm:hidden">
          <div className="h-1.5 w-10 rounded-full bg-[#CBD5E1]" />
        </div>

        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <DoctorAvatar doctor={doctor} sizeClass="h-12 w-12" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-[#0F172A] truncate">
                {doctor.name}
              </h3>
              <p className="text-xs font-medium text-[#0D7A6E]">
                {doctor.specialty} · ₹{doctor.consultationFee}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            aria-label="Close booking dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Selected Slot Summary Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[#E2E8F0] bg-[#E6F7F5]/65 px-5 py-3 text-xs text-[#0B3D61]">
          <span className="inline-flex items-center gap-1.5 font-mono font-medium tabular-nums">
            <CalendarDays className="h-3.5 w-3.5 text-[#0D7A6E]" />
            {slot.date}
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono font-medium tabular-nums">
            <Clock className="h-3.5 w-3.5 text-[#0D7A6E]" />
            {slot.time}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <MapPin className="h-3.5 w-3.5 text-[#0D7A6E]" />
            {doctor.room}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 pt-4 pb-6 sm:pb-5">
          {error && (
            <p className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
              {error}
            </p>
          )}

          <div>
            <label
              htmlFor="booking-phone"
              className="block text-xs font-semibold text-[#334155]"
            >
              Phone Number
            </label>
            <input
              id="booking-phone"
              type="tel"
              inputMode="tel"
              required
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="e.g. 9876543210"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2 font-mono text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D7A6E] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="booking-name"
              className="block text-xs font-semibold text-[#334155]"
            >
              Patient Name
            </label>
            <input
              id="booking-name"
              type="text"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="e.g. Aarav Mehta"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2 text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D7A6E] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="booking-reason"
              className="block text-xs font-semibold text-[#334155]"
            >
              Reason for Visit
            </label>
            <input
              id="booking-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Routine checkup or consultation"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2 text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D7A6E] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] px-4 py-2.5 text-sm font-medium text-[#475569] transition-colors hover:bg-[#F8FAFC] sm:w-auto sm:text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] w-full rounded-xl bg-gradient-to-r from-[#0B3D61] to-[#0D7A6E] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-50 sm:min-h-[44px] sm:w-auto"
            >
              {submitting ? 'Confirming...' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
