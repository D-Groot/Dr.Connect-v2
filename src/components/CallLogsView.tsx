import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Phone } from 'lucide-react';
import type { CallLog } from '../types/clinic';

interface CallLogsViewProps {
  callLogs: CallLog[];
  onStartCall: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export const CallLogsView: React.FC<CallLogsViewProps> = ({
  callLogs,
  onStartCall,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    callLogs[0]?.id || null
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const activeLog = useMemo(() => {
    if (callLogs.length === 0) return null;
    return callLogs.find((c) => c.id === selectedId) || callLogs[0];
  }, [callLogs, selectedId]);

  return (
    <section
      aria-label="Call History"
      className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-[#0F172A]">
            Call History
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Recorded calls, spoken phone numbers, and verified response times
          </p>
        </div>

        <button
          type="button"
          onClick={onStartCall}
          className="min-h-[40px] whitespace-nowrap shrink-0 flex items-center gap-1.5 rounded-xl bg-[#0B3D61] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D7A6E]"
        >
          <Phone className="h-3.5 w-3.5" />
          New Call
        </button>
      </div>

      {callLogs.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <p className="text-sm font-semibold text-[#334155]">
            No voice calls recorded yet
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Start a call to inspect its live transcript and latency breakdown here.
          </p>
          <button
            type="button"
            onClick={onStartCall}
            className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0B3D61] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D7A6E]"
          >
            <Phone className="h-3.5 w-3.5" />
            Talk to Book
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12">
          {/* Left Master Call List */}
          <div
            className={`divide-y divide-[#E2E8F0] lg:col-span-5 lg:block lg:max-h-[600px] lg:overflow-y-auto lg:border-r lg:border-[#E2E8F0] ${
              mobileDetailOpen ? 'hidden' : 'block'
            }`}
          >
            {callLogs.map((log) => {
              const selected = activeLog?.id === log.id;
              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(log.id);
                    setMobileDetailOpen(true);
                  }}
                  className={`flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors sm:px-6 ${
                    selected ? 'bg-[#E6F7F5]/75' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#0F172A]">
                      {log.outcome}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
                      {log.id}
                      <span className="mx-1.5 text-[#CBD5E1]">·</span>
                      {log.callerPhone ? log.callerPhone : 'No phone'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right font-mono text-[11px] tabular-nums">
                      <div className="text-[#334155] font-medium">
                        {formatDuration(log.durationSeconds)}
                      </div>
                      {typeof log.avgTtfaMs === 'number' ? (
                        <div
                          className={
                            log.avgTtfaMs < 1500
                              ? 'font-semibold text-[#0D7A6E]'
                              : 'font-semibold text-[#B45309]'
                          }
                        >
                          {log.avgTtfaMs}ms avg
                        </div>
                      ) : (
                        <div className="text-[#94A3B8]">
                          {new Date(log.startedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      )}
                    </div>
                    <ChevronRight className="h-4 w-4 text-[#94A3B8] lg:hidden" />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Detail Transcript & Latency Pane */}
          {activeLog && (
            <div
              className={`flex flex-col lg:col-span-7 lg:flex lg:max-h-[600px] ${
                mobileDetailOpen ? 'flex' : 'hidden'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs sm:px-6">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0B3D61] lg:hidden"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    All Calls
                  </button>
                  <span className="font-mono text-[#334155] tabular-nums">
                    {activeLog.id} · {activeLog.sttProvider} / {activeLog.ttsProvider}
                  </span>
                </div>
                {typeof activeLog.avgTtfaMs === 'number' && (
                  <div className="font-mono font-semibold text-[#0D7A6E] tabular-nums">
                    Avg Response: {activeLog.avgTtfaMs}ms
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
                {activeLog.transcript.map((item) => {
                  if (item.speaker === 'tool') {
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-[11px] text-[#475569]"
                      >
                        <span className="font-semibold text-[#0B3D61]">
                          {item.toolEvent?.name || 'Tool'}
                        </span>
                        <span className="mx-1.5 text-[#CBD5E1]">·</span>
                        <span>{item.text}</span>
                      </div>
                    );
                  }

                  const isCaller = item.speaker === 'caller';
                  return (
                    <div key={item.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                        <span className="font-semibold text-[#334155]">
                          {isCaller ? 'Caller' : 'Maya'}
                        </span>
                        <span className="font-mono tabular-nums">
                          {item.latency
                            ? `${item.latency.ttfaMs}ms (STT ${item.latency.sttMs} · LLM ${item.latency.llmMs} · TTS ${item.latency.ttsMs}) · `
                            : ''}
                          {new Date(item.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                      <p
                        className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          isCaller
                            ? 'bg-[#0B3D61] text-white'
                            : 'border border-[#CBEBE7] bg-[#E6F7F5] text-[#0F172A]'
                        }`}
                      >
                        {item.text}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
