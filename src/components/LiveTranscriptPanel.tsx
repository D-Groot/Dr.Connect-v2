import React, { useEffect, useRef } from 'react';
import { ArrowRight, Mic } from 'lucide-react';
import type {
  CallState,
  PipelineCapabilities,
  TranscriptEntry,
  TurnLatencyMetric,
} from '../types/clinic';

interface LiveTranscriptPanelProps {
  callState: CallState;
  transcript: TranscriptEntry[];
  interimTranscript: string;
  capabilities: PipelineCapabilities | null;
  selectedVoice: 'ritu' | 'shubh';
  lastLatency: TurnLatencyMetric | null;
  onVoiceChange: (voice: 'ritu' | 'shubh') => void;
  onStartCall: () => void;
  onOpenCallScreen: () => void;
}

export const LiveTranscriptPanel: React.FC<LiveTranscriptPanelProps> = ({
  callState,
  transcript,
  interimTranscript,
  capabilities,
  selectedVoice,
  lastLatency,
  onVoiceChange,
  onStartCall,
  onOpenCallScreen,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [transcript, interimTranscript]);

  const activeStt = capabilities?.deepgram
    ? 'Deepgram Nova-3'
    : capabilities?.sarvam
    ? 'Sarvam Saaras v4'
    : 'Gemini Transcribe';
  const activeTts = capabilities?.sarvam ? 'Sarvam Bulbul v3' : 'Gemini TTS';
  const isLive = callState === 'connected' || callState === 'ringing';

  return (
    <aside className="flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
      {/* Clinical Navy-Teal Voice Header */}
      <div className="bg-gradient-to-br from-[#0B3D61] to-[#0D7A6E] px-5 py-4 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold tracking-tight text-white">
              Dr.Connect Voice
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-[#CCFBF1]">
              {activeStt} · {activeTts}
            </p>
          </div>

          <button
            type="button"
            onClick={isLive ? onOpenCallScreen : onStartCall}
            className="min-h-[38px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0B3D61] shadow-2xs transition-colors hover:bg-[#E6F7F5]"
          >
            <Mic className="h-3.5 w-3.5 text-[#0D7A6E]" />
            {isLive ? 'Open Call' : 'Talk to Book'}
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-3 text-xs">
          <label htmlFor="desk-voice-select" className="text-[#CCFBF1]">
            Assistant Voice
          </label>
          <select
            id="desk-voice-select"
            value={selectedVoice}
            onChange={(e) => onVoiceChange(e.target.value as 'ritu' | 'shubh')}
            className="min-h-[34px] rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-medium text-white focus:border-white focus:outline-none"
          >
            <option value="ritu" className="text-[#0F172A]">Maya · Ritu</option>
            <option value="shubh" className="text-[#0F172A]">Maya · Shubh</option>
          </select>
        </div>
      </div>

      {/* Measured Response Latency Strip */}
      {lastLatency && (
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-2 font-mono text-[11px] tabular-nums">
          <span className="text-[#64748B]">Last response</span>
          <span
            className={
              lastLatency.ttfaMs < 1500
                ? 'font-semibold text-[#0D7A6E]'
                : 'font-semibold text-[#B45309]'
            }
          >
            {lastLatency.ttfaMs}ms (LLM {lastLatency.llmMs} · TTS {lastLatency.ttsMs})
          </span>
        </div>
      )}

      {/* Transcript Stream */}
      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 min-h-[320px] max-h-[520px]">
        {transcript.length === 0 && !interimTranscript ? (
          <div className="space-y-4 py-1">
            <p className="text-xs leading-relaxed text-[#475569]">
              Speak naturally to check doctor schedules, book an appointment, or cancel by spoken phone number.
            </p>
            <div className="space-y-3 border-t border-[#E2E8F0] pt-3.5 text-xs text-[#64748B]">
              <p className="font-semibold text-[#0F172A]">Example prompts</p>
              <div className="space-y-2.5 leading-relaxed">
                <p>
                  <span className="font-semibold text-[#0B3D61]">Book visit:</span>{' '}
                  &ldquo;Do you have Cardiology slots today? My number is 98112 34567.&rdquo;
                </p>
                <p>
                  <span className="font-semibold text-[#0B3D61]">Nearest option:</span>{' '}
                  &ldquo;Is Dr. Sharma available, or do you have a General Therapist?&rdquo;
                </p>
                <p>
                  <span className="font-semibold text-[#0B3D61]">Cancel visit:</span>{' '}
                  &ldquo;Cancel my appointment under 98765 43210.&rdquo;
                </p>
              </div>
            </div>
          </div>
        ) : (
          <>
            {transcript.map((entry) => {
              if (entry.speaker === 'tool') {
                return (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-[11px] text-[#475569]"
                  >
                    <span className="font-semibold text-[#0B3D61]">
                      {entry.toolEvent?.name}
                    </span>
                    <span className="mx-1.5 text-[#CBD5E1]">·</span>
                    <span>{entry.text}</span>
                  </div>
                );
              }

              const isCaller = entry.speaker === 'caller';
              return (
                <div key={entry.id} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                    <span className="font-semibold text-[#334155]">
                      {isCaller ? 'Caller' : 'Maya'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {entry.latency ? `${entry.latency.ttfaMs}ms · ` : ''}
                      {new Date(entry.timestamp).toLocaleTimeString([], {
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
                    {entry.text}
                  </p>
                </div>
              );
            })}

            {interimTranscript && (
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-[#0D7A6E]">
                  Caller (speaking)
                </div>
                <p className="rounded-xl border border-[#14B8A6]/40 bg-[#E6F7F5] px-3.5 py-2.5 text-xs text-[#0B3D61]">
                  {interimTranscript}
                </p>
              </div>
            )}
          </>
        )}
        <div ref={bottomRef} />
      </div>
    </aside>
  );
};
