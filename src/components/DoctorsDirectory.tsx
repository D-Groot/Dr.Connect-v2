import React, { useMemo, useState } from 'react';
import {
  Award,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Search,
  SlidersHorizontal,
  Stethoscope,
  X,
} from 'lucide-react';
import type { Doctor, Slot } from '../types/clinic';
import { DoctorAvatar } from '../utils/doctorAssets';

interface DoctorsDirectoryProps {
  doctors: Doctor[];
  slots: Slot[];
  highlightedSlotId: string | null;
  onSelectSlot: (doctor: Doctor, slot: Slot) => void;
  compact?: boolean;
}

function formatDateOptionLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((dt.getTime() - today.getTime()) / 86400000);
  const formatted = dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  if (diffDays === 0) return `Today · ${formatted}`;
  if (diffDays === 1) return `Tomorrow · ${formatted}`;
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export const DoctorsDirectory: React.FC<DoctorsDirectoryProps> = ({
  doctors,
  slots,
  highlightedSlotId,
  onSelectSlot,
  compact = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('All');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showAllCompact, setShowAllCompact] = useState(false);

  const toggleExpanded = (doctorId: string) => {
    setExpandedIds((prev) => ({ ...prev, [doctorId]: !prev[doctorId] }));
  };

  const uniqueDates = useMemo(() => {
    const set = new Set(slots.map((s) => s.date));
    return Array.from(set).sort();
  }, [slots]);

  const [selectedDate, setSelectedDate] = useState<string>('');
  const activeDate = selectedDate || uniqueDates[0] || '';

  const specialties = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of doctors) {
      counts.set(d.specialty, (counts.get(d.specialty) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({
      name,
      count,
    }));
  }, [doctors]);

  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      if (specialtyFilter !== 'All' && doc.specialty !== specialtyFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          doc.name.toLowerCase().includes(q) ||
          doc.specialty.toLowerCase().includes(q) ||
          doc.room.toLowerCase().includes(q) ||
          doc.focusAreas.toLowerCase().includes(q) ||
          doc.bio.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [doctors, specialtyFilter, searchQuery]);

  const hasActiveFilter =
    specialtyFilter !== 'All' || searchQuery.trim().length > 0;

  const visibleDoctors =
    compact && !hasActiveFilter && !showAllCompact
      ? filteredDoctors.slice(0, 2)
      : filteredDoctors;

  const hiddenCount = filteredDoctors.length - visibleDoctors.length;

  return (
    <section
      aria-label="Physician Schedule"
      className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white"
    >
      {/* Header Row with Calendar Icon Date Picker (No Horizontal Sliding) */}
      <div className="flex flex-col gap-3 border-b border-[#E2E8F0] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-[#0F172A]">
            Physician Schedule
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Filter by specialization or pick a date to view open slots
          </p>
        </div>

        <div className="relative w-full sm:w-auto sm:min-w-[210px]">
          <CalendarDays className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#0D7A6E]" />
          <select
            aria-label="Select schedule date"
            value={activeDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="min-h-[42px] w-full appearance-none rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] py-2 pr-9 pl-9 text-xs font-semibold text-[#0B3D61] transition-colors focus:border-[#0D7A6E] focus:bg-white focus:outline-none"
          >
            {uniqueDates.map((dateStr) => (
              <option key={dateStr} value={dateStr}>
                {formatDateOptionLabel(dateStr)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
        </div>
      </div>

      {/* Filter-Based Search Toolbar (Zero Horizontal Sliding) */}
      <div className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 px-4 py-3 sm:px-6">
        <div className="grid gap-2.5 sm:grid-cols-12">
          {/* Search by doctor name or keyword */}
          <div className="relative sm:col-span-7">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search doctor name, room, or symptom..."
              aria-label="Search doctor or specialty"
              className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white py-2 pr-9 pl-9 text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D7A6E] focus:outline-none sm:text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                aria-label="Clear search text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Specialization Dropdown Filter */}
          <div className="relative sm:col-span-5">
            <SlidersHorizontal className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#0B3D61]" />
            <select
              aria-label="Filter by specialization"
              value={specialtyFilter}
              onChange={(e) => setSpecialtyFilter(e.target.value)}
              className="min-h-[42px] w-full appearance-none rounded-xl border border-[#E2E8F0] bg-white py-2 pr-9 pl-9 text-base font-medium text-[#0F172A] transition-colors focus:border-[#0D7A6E] focus:outline-none sm:text-xs"
            >
              <option value="All">
                All Specializations ({doctors.length})
              </option>
              {specialties.map((spec) => (
                <option key={spec.name} value={spec.name}>
                  {spec.name} ({spec.count})
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
          <span className="tabular-nums">
            Showing <strong className="font-semibold text-[#0F172A]">{visibleDoctors.length}</strong> of{' '}
            <strong className="font-semibold text-[#0F172A]">{filteredDoctors.length}</strong>{' '}
            {filteredDoctors.length === 1 ? 'physician' : 'physicians'}
          </span>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setSpecialtyFilter('All');
                setSearchQuery('');
              }}
              className="inline-flex min-h-[28px] items-center gap-1 font-semibold text-[#0D7A6E] hover:underline"
            >
              <X className="h-3.5 w-3.5" />
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Responsive Physician Roster (No Horizontal Overflow / Sliding) */}
      <div className="divide-y divide-[#E2E8F0]">
        {visibleDoctors.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#334155]">
              No physicians match your current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSpecialtyFilter('All');
                setSearchQuery('');
              }}
              className="mt-3 inline-flex min-h-[40px] items-center rounded-xl bg-[#E6F7F5] px-4 py-2 text-xs font-semibold text-[#0B3D61] hover:bg-[#D5F2EE]"
            >
              Show all physicians
            </button>
          </div>
        ) : (
          visibleDoctors.map((doc) => {
            const daySlots = slots.filter(
              (s) => s.doctorId === doc.id && s.date === activeDate
            );
            const openCount = daySlots.filter((s) => !s.isBooked).length;
            const isExpanded = Boolean(expandedIds[doc.id]);
            const profilePanelId = `doctor-profile-${doc.id}`;

            return (
              <div
                key={doc.id}
                className="px-4 py-4 transition-colors duration-150 hover:bg-[#F8FAFC]/80 sm:px-6"
              >
                <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <DoctorAvatar doctor={doc} sizeClass="h-12 w-12" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                          {doc.name}
                        </h3>
                        <span className="text-xs font-semibold text-[#0D7A6E]">
                          {doc.specialty}
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          · {doc.experienceYears}y
                        </span>
                      </div>

                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {doc.qualifications}
                        <span aria-hidden="true"> · </span>
                        {doc.room}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                          ₹{doc.consultationFee}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span
                          className={`font-semibold tabular-nums ${
                            openCount > 0 ? 'text-[#0D7A6E]' : 'text-[#94A3B8]'
                          }`}
                        >
                          {openCount} open
                        </span>
                      </p>

                      <button
                        type="button"
                        onClick={() => toggleExpanded(doc.id)}
                        aria-expanded={isExpanded}
                        aria-controls={profilePanelId}
                        className="mt-1 inline-flex min-h-[32px] items-center gap-1 text-xs font-medium text-[#475569] transition-colors hover:text-[#0B3D61]"
                      >
                        {isExpanded ? 'Hide profile' : 'Clinical profile'}
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Wrapped Touch-Friendly Time Slots (Zero Horizontal Sliding) */}
                  <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5 lg:justify-end">
                    {daySlots.map((slot) => {
                      const isHighlighted = highlightedSlotId === slot.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={slot.isBooked}
                          onClick={() => onSelectSlot(doc, slot)}
                          className={`min-h-[42px] sm:min-h-[36px] whitespace-nowrap rounded-xl sm:rounded-lg border px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors duration-150 ${
                            slot.isBooked
                              ? 'cursor-not-allowed border-[#E2E8F0] bg-[#F1F5F9] text-[#94A3B8] line-through'
                              : isHighlighted
                              ? 'border-[#0D7A6E] bg-[#E6F7F5] text-[#0B3D61] ring-2 ring-[#14B8A6]/30'
                              : 'border-[#CBD5E1] bg-white font-medium text-[#0F172A] hover:border-[#0B3D61] hover:bg-[#0B3D61] hover:text-white'
                          }`}
                          title={
                            slot.isBooked
                              ? 'Already booked'
                              : `Book ${doc.name} at ${slot.time}`
                          }
                        >
                          {slot.time}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isExpanded && (
                  <div
                    id={profilePanelId}
                    className="mt-3.5 border-t border-[#E2E8F0] pt-3.5 text-xs text-[#475569] sm:ml-[62px]"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex items-start gap-2">
                        <Stethoscope className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0D7A6E]" />
                        <div>
                          <p className="font-semibold text-[#0F172A]">Focus Areas</p>
                          <p className="mt-0.5 text-[#64748B]">
                            {doc.focusAreas || `${doc.specialty} · ${doc.qualifications}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <Award className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0D7A6E]" />
                        <div>
                          <p className="font-semibold text-[#0F172A]">Experience</p>
                          <p className="mt-0.5 text-[#64748B] tabular-nums">
                            {doc.experienceYears} years · {doc.qualifications}
                          </p>
                        </div>
                      </div>
                    </div>

                    <p className="mt-2.5 leading-relaxed text-[#475569]">{doc.bio}</p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Compact Expand / Collapse Footer (Reduces Screen Height Without Sliding) */}
      {compact && !hasActiveFilter && filteredDoctors.length > 2 && (
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-center sm:px-6">
          <button
            type="button"
            onClick={() => setShowAllCompact((prev) => !prev)}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-4 py-1.5 text-xs font-semibold text-[#0B3D61] transition-colors hover:border-[#0D7A6E] hover:bg-[#E6F7F5]"
          >
            {showAllCompact ? (
              <>
                Show fewer physicians
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Show all {filteredDoctors.length} physicians ({hiddenCount} more)
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
};
