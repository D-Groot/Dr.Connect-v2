import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { Appointment, CallLog, Doctor, Slot } from '../types/clinic';

interface AnalyticsTrendsSectionProps {
  appointments: Appointment[];
  callLogs: CallLog[];
  doctors: Doctor[];
  slots: Slot[];
}

interface TooltipState {
  visible: boolean;
  x: number;
  y: number;
  title: string;
  lines: string[];
}

function formatDateShort(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((dt.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function classifyOutcome(outcome: string): 'Booked' | 'Cancelled' | 'Inquiry' {
  const lower = outcome.toLowerCase();
  if (lower.includes('booked')) return 'Booked';
  if (lower.includes('cancelled') || lower.includes('canceled')) return 'Cancelled';
  return 'Inquiry';
}

export const AnalyticsTrendsSection: React.FC<AnalyticsTrendsSectionProps> = ({
  appointments,
  callLogs,
  doctors,
  slots,
}) => {
  const [bookingView, setBookingView] = useState<'date' | 'specialty'>('date');
  const callChartContainerRef = useRef<HTMLDivElement | null>(null);
  const bookingChartContainerRef = useRef<HTMLDivElement | null>(null);
  const [callWidth, setCallWidth] = useState(460);
  const [bookingWidth, setBookingWidth] = useState(460);

  const [callTooltip, setCallTooltip] = useState<TooltipState>({
    visible: false,
    x: 0,
    y: 0,
    title: '',
    lines: [],
  });
  const [bookingTooltip, setBookingTooltip] = useState<TooltipState>({
    visible: false,
    x: 0,
    y: 0,
    title: '',
    lines: [],
  });

  useEffect(() => {
    const observers: ResizeObserver[] = [];
    if (callChartContainerRef.current) {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 120) {
            setCallWidth(Math.floor(entry.contentRect.width));
          }
        }
      });
      ro.observe(callChartContainerRef.current);
      observers.push(ro);
    }
    if (bookingChartContainerRef.current) {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 120) {
            setBookingWidth(Math.floor(entry.contentRect.width));
          }
        }
      });
      ro.observe(bookingChartContainerRef.current);
      observers.push(ro);
    }
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const callData = useMemo(() => {
    return [...callLogs]
      .slice(0, 10)
      .reverse()
      .map((log, idx) => ({
        id: log.id,
        label: log.id.replace('CALL-', '#'),
        index: idx + 1,
        durationSeconds: Math.max(1, log.durationSeconds),
        turns: log.transcript.filter((t) => t.speaker !== 'tool').length,
        category: classifyOutcome(log.outcome),
        outcome: log.outcome,
        callerPhone: log.callerPhone || 'No phone',
        avgTtfaMs: log.avgTtfaMs ?? null,
      }));
  }, [callLogs]);

  const callSummary = useMemo(() => {
    const counts = { Booked: 0, Cancelled: 0, Inquiry: 0 };
    let totalSec = 0;
    const latencyValues: number[] = [];
    for (const c of callLogs) {
      counts[classifyOutcome(c.outcome)] += 1;
      totalSec += c.durationSeconds;
      if (typeof c.avgTtfaMs === 'number') latencyValues.push(c.avgTtfaMs);
    }
    const avgSec = callLogs.length > 0 ? Math.round(totalSec / callLogs.length) : 0;
    const avgLatency =
      latencyValues.length > 0
        ? Math.round(latencyValues.reduce((s, v) => s + v, 0) / latencyValues.length)
        : null;
    return { ...counts, avgSec, total: callLogs.length, avgLatency };
  }, [callLogs]);

  const bookingSeries = useMemo(() => {
    if (bookingView === 'date') {
      const uniqueDates = Array.from(new Set(slots.map((s) => s.date))).sort();
      return uniqueDates.map((date) => {
        const daySlots = slots.filter((s) => s.date === date);
        const confirmed = appointments.filter(
          (a) => a.date === date && a.status === 'Confirmed'
        ).length;
        const cancelled = appointments.filter(
          (a) => a.date === date && a.status === 'Cancelled'
        ).length;
        const open = daySlots.filter((s) => !s.isBooked).length;
        return {
          key: date,
          label: formatDateShort(date),
          confirmed,
          cancelled,
          open,
        };
      });
    }

    const docSpecialtyMap = new Map<string, string>();
    for (const d of doctors) docSpecialtyMap.set(d.id, d.specialty);
    const specialties = Array.from(new Set(doctors.map((d) => d.specialty)));

    return specialties.map((spec) => {
      const specSlots = slots.filter((s) => docSpecialtyMap.get(s.doctorId) === spec);
      const confirmed = appointments.filter(
        (a) => a.specialty === spec && a.status === 'Confirmed'
      ).length;
      const cancelled = appointments.filter(
        (a) => a.specialty === spec && a.status === 'Cancelled'
      ).length;
      const open = specSlots.filter((s) => !s.isBooked).length;
      return {
        key: spec,
        label: spec.replace('General ', 'Gen. '),
        confirmed,
        cancelled,
        open,
      };
    });
  }, [appointments, bookingView, doctors, slots]);

  // D3 Call Patterns Chart
  useEffect(() => {
    const container = callChartContainerRef.current;
    if (!container) return;
    const svgEl = container.querySelector('svg');
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const height = 230;
    const margin = { top: 18, right: 16, bottom: 32, left: 42 };
    const innerWidth = Math.max(120, callWidth - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    svg.attr('viewBox', `0 0 ${callWidth} ${height}`);

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const maxDuration = Math.max(60, d3.max(callData, (d) => d.durationSeconds) || 60);

    const x = d3
      .scaleBand<string>()
      .domain(callData.length > 0 ? callData.map((d) => d.label) : ['#1', '#2', '#3'])
      .range([0, innerWidth])
      .padding(0.36);

    const y = d3.scaleLinear().domain([0, maxDuration]).nice().range([innerHeight, 0]);

    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickSize(-innerWidth)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .selectAll('line')
      .attr('stroke', '#ECEEED')
      .attr('stroke-dasharray', '3,3');

    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickFormat((val) => `${val}s`)
      )
      .call((sel) => sel.select('.domain').attr('stroke', '#D7DBD7'))
      .selectAll('text')
      .attr('fill', '#646B73')
      .style('font-size', '11px')
      .style('font-family', 'JetBrains Mono, monospace');

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(d3.axisBottom(x).tickSizeOuter(0))
      .call((sel) => sel.select('.domain').attr('stroke', '#D7DBD7'))
      .selectAll('text')
      .attr('fill', '#646B73')
      .style('font-size', '11px')
      .style('font-family', 'JetBrains Mono, monospace');

    if (callData.length === 0) {
      g.append('text')
        .attr('x', innerWidth / 2)
        .attr('y', innerHeight / 2)
        .attr('text-anchor', 'middle')
        .attr('fill', '#8C939B')
        .style('font-size', '12px')
        .text('Start a voice call to record duration & response latency');
      return;
    }

    const colorByCategory: Record<'Booked' | 'Cancelled' | 'Inquiry', string> = {
      Booked: '#0D7A6E',
      Cancelled: '#DC2626',
      Inquiry: '#0B3D61',
    };

    g.selectAll('.call-bar')
      .data(callData)
      .join('rect')
      .attr('class', 'call-bar')
      .attr('x', (d) => x(d.label) || 0)
      .attr('width', x.bandwidth())
      .attr('y', (d) => y(d.durationSeconds))
      .attr('height', (d) => Math.max(3, innerHeight - y(d.durationSeconds)))
      .attr('rx', 4)
      .attr('fill', (d) => colorByCategory[d.category])
      .attr('opacity', 0.9)
      .style('cursor', 'pointer')
      .on('mouseenter', function (_event, d) {
        d3.select(this).attr('opacity', 1);
        const barX = (x(d.label) || 0) + margin.left + x.bandwidth() / 2;
        const barY = y(d.durationSeconds) + margin.top;
        const lines = [
          `Duration: ${d.durationSeconds}s (${d.turns} turns)`,
          `Phone: ${d.callerPhone}`,
          d.outcome,
        ];
        if (d.avgTtfaMs !== null) {
          lines.push(`Avg Response: ${d.avgTtfaMs}ms`);
        }
        setCallTooltip({
          visible: true,
          x: barX,
          y: Math.max(18, barY - 10),
          title: `${d.id} · ${d.category}`,
          lines,
        });
      })
      .on('mouseleave', function () {
        d3.select(this).attr('opacity', 0.9);
        setCallTooltip((prev) => ({ ...prev, visible: false }));
      });
  }, [callData, callWidth]);

  // D3 Booking Trends Chart
  useEffect(() => {
    const container = bookingChartContainerRef.current;
    if (!container) return;
    const svgEl = container.querySelector('svg');
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const height = 230;
    const margin = { top: 18, right: 16, bottom: 32, left: 36 };
    const innerWidth = Math.max(120, bookingWidth - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    svg.attr('viewBox', `0 0 ${bookingWidth} ${height}`);

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const groups = bookingSeries.map((d) => d.label);
    const subKeys = ['confirmed', 'cancelled', 'open'] as const;
    const keyLabels: Record<(typeof subKeys)[number], string> = {
      confirmed: 'Confirmed',
      cancelled: 'Cancelled',
      open: 'Open Slots',
    };
    const keyColors: Record<(typeof subKeys)[number], string> = {
      confirmed: '#0D7A6E',
      cancelled: '#DC2626',
      open: '#0B3D61',
    };

    const x0 = d3
      .scaleBand<string>()
      .domain(groups)
      .range([0, innerWidth])
      .paddingInner(0.24);

    const x1 = d3
      .scaleBand<string>()
      .domain([...subKeys])
      .range([0, x0.bandwidth()])
      .padding(0.14);

    const maxVal = Math.max(
      4,
      d3.max(bookingSeries, (d) => Math.max(d.confirmed, d.cancelled, d.open)) || 4
    );
    const y = d3.scaleLinear().domain([0, maxVal]).nice().range([innerHeight, 0]);

    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(4)
          .tickSize(-innerWidth)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .selectAll('line')
      .attr('stroke', '#ECEEED')
      .attr('stroke-dasharray', '3,3');

    g.append('g')
      .call(d3.axisLeft(y).ticks(4).tickFormat(d3.format('d')))
      .call((sel) => sel.select('.domain').attr('stroke', '#D7DBD7'))
      .selectAll('text')
      .attr('fill', '#646B73')
      .style('font-size', '11px')
      .style('font-family', 'JetBrains Mono, monospace');

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(d3.axisBottom(x0).tickSizeOuter(0))
      .call((sel) => sel.select('.domain').attr('stroke', '#D7DBD7'))
      .selectAll('text')
      .attr('fill', '#4C535B')
      .style('font-size', '11px');

    const groupG = g
      .selectAll('.booking-group')
      .data(bookingSeries)
      .join('g')
      .attr('class', 'booking-group')
      .attr('transform', (d) => `translate(${x0(d.label) || 0},0)`);

    groupG
      .selectAll('rect')
      .data((d) =>
        subKeys.map((k) => ({
          key: k,
          value: d[k],
          parent: d,
        }))
      )
      .join('rect')
      .attr('x', (d) => x1(d.key) || 0)
      .attr('y', (d) => y(d.value))
      .attr('width', x1.bandwidth())
      .attr('height', (d) => Math.max(2, innerHeight - y(d.value)))
      .attr('rx', 3)
      .attr('fill', (d) => keyColors[d.key])
      .attr('opacity', (d) => (d.value === 0 ? 0.25 : 0.92))
      .style('cursor', 'pointer')
      .on('mouseenter', function (_event, d) {
        d3.select(this).attr('opacity', 1);
        const cx =
          (x0(d.parent.label) || 0) +
          (x1(d.key) || 0) +
          x1.bandwidth() / 2 +
          margin.left;
        const cy = y(d.value) + margin.top;
        setBookingTooltip({
          visible: true,
          x: cx,
          y: Math.max(18, cy - 10),
          title: `${d.parent.label} · ${keyLabels[d.key]}`,
          lines: [
            `Confirmed: ${d.parent.confirmed}`,
            `Cancelled: ${d.parent.cancelled}`,
            `Open Slots: ${d.parent.open}`,
          ],
        });
      })
      .on('mouseleave', function (_event, d) {
        d3.select(this).attr('opacity', d.value === 0 ? 0.25 : 0.92);
        setBookingTooltip((prev) => ({ ...prev, visible: false }));
      });
  }, [bookingSeries, bookingWidth]);

  return (
    <section
      aria-label="Analytics"
      className="grid gap-6 lg:grid-cols-2"
    >
      <div className="rounded-2xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0F172A]">
              Call Outcomes
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Duration &amp; session outcomes
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#475569] tabular-nums">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0D7A6E]" />
              Booked {callSummary.Booked}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#DC2626]" />
              Cancelled {callSummary.Cancelled}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0B3D61]" />
              Inquiry {callSummary.Inquiry}
            </span>
          </div>
        </div>

        <div className="relative px-3 pt-3 pb-4 sm:px-4" ref={callChartContainerRef}>
          <svg
            className="h-[230px] w-full overflow-visible"
            role="img"
            aria-label="Call patterns chart"
          />
          {callTooltip.visible && (
            <div
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl border border-[#0B3D61]/20 bg-[#0B3D61] px-3 py-2 text-[11px] text-white shadow-lg"
              style={{ left: callTooltip.x, top: callTooltip.y }}
            >
              <p className="font-semibold text-[#99F6E4]">{callTooltip.title}</p>
              {callTooltip.lines.map((line, i) => (
                <p key={i} className="font-mono text-slate-100 tabular-nums">
                  {line}
                </p>
              ))}
            </div>
          )}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-2 pt-2.5 font-mono text-[11px] text-[#64748B] tabular-nums">
            <span>Calls recorded: {callSummary.total}</span>
            <span>
              Avg length: {callSummary.avgSec}s
              {callSummary.avgLatency !== null
                ? ` · Avg TTFA: ${callSummary.avgLatency}ms`
                : ''}
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0F172A]">
              Schedule Capacity
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Confirmed, cancelled &amp; open slots
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
            <button
              type="button"
              onClick={() => setBookingView('date')}
              className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                bookingView === 'date'
                  ? 'bg-white text-[#0B3D61] shadow-2xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              By Date
            </button>
            <button
              type="button"
              onClick={() => setBookingView('specialty')}
              className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                bookingView === 'specialty'
                  ? 'bg-white text-[#0B3D61] shadow-2xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              By Specialty
            </button>
          </div>
        </div>

        <div className="relative px-3 pt-3 pb-4 sm:px-4" ref={bookingChartContainerRef}>
          <svg
            className="h-[230px] w-full overflow-visible"
            role="img"
            aria-label="Schedule capacity chart"
          />
          {bookingTooltip.visible && (
            <div
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl border border-[#0B3D61]/20 bg-[#0B3D61] px-3 py-2 text-[11px] text-white shadow-lg"
              style={{ left: bookingTooltip.x, top: bookingTooltip.y }}
            >
              <p className="font-semibold text-[#99F6E4]">{bookingTooltip.title}</p>
              {bookingTooltip.lines.map((line, i) => (
                <p key={i} className="font-mono text-slate-100 tabular-nums">
                  {line}
                </p>
              ))}
            </div>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-4 border-t border-[#E2E8F0] px-2 pt-2.5 font-mono text-[11px] text-[#475569] tabular-nums">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0D7A6E]" />
              Confirmed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#DC2626]" />
              Cancelled
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0B3D61]" />
              Open Slots
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
