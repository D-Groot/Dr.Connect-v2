import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarCheck2,
  CalendarX2,
  Download,
  Hand,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  Appointment,
  CallState,
  TranscriptEntry,
  TurnLatencyMetric,
} from '../types/clinic';
import { BrandLogo } from './BrandLogo';
import { VoiceWaveform } from './VoiceWaveform';

interface PhoneCallOverlayProps {
  open: boolean;
  minimized: boolean;
  callState: CallState;
  agentStatus: 'listening' | 'transcribing' | 'thinking' | 'speaking';
  elapsedSeconds: number;
  muted: boolean;
  speakerMuted: boolean;
  audioLevel: number;
  audioSource: 'mic' | 'agent' | 'idle';
  transcript: TranscriptEntry[];
  interimTranscript: string;
  bookingCard: { action: 'booked' | 'cancelled'; appointment: Appointment } | null;
  providers: { stt: string; tts: string; llm: string } | null;
  lastLatency: TurnLatencyMetric | null;
  errorMessage: string | null;
  selectedVoice: 'ritu' | 'shubh';
  onVoiceChange: (voice: 'ritu' | 'shubh') => void;
  onToggleMinimize: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onInterruptAgent: () => void;
  onEndCall: () => void;
  onStartNewCall: () => void;
  onCloseOverlay: () => void;
  onSendTextUtterance: (text: string) => void;
  onDownloadToken: (appointment: Appointment) => void;
  onDismissBookingCard: () => void;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const STARTER_PROMPTS = [
  'Book Cardiology slot today',
  'Is Dr. Sharma available tomorrow?',
  'Check my appointments',
];

export const PhoneCallOverlay: React.FC<PhoneCallOverlayProps> = ({
  open,
  minimized,
  callState,
  agentStatus,
  elapsedSeconds,
  muted,
  speakerMuted,
  audioLevel,
  audioSource,
  transcript,
  interimTranscript,
  bookingCard,
  providers,
  lastLatency,
  errorMessage,
  selectedVoice,
  onVoiceChange,
  onToggleMinimize,
  onToggleMute,
  onToggleSpeaker,
  onInterruptAgent,
  onEndCall,
  onStartNewCall,
  onCloseOverlay,
  onSendTextUtterance,
  onDownloadToken,
  onDismissBookingCard,
}) => {
  const [textInput, setTextInput] = useState('');
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const dismissTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDownloadedId(null);
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, [bookingCard?.appointment.id, bookingCard?.action]);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [transcript, interimTranscript, bookingCard]);

  if (!open) return null;

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || callState !== 'connected') return;
    onSendTextUtterance(trimmed);
    setTextInput('');
  };

  if (minimized) {
    return (
      <div className="fixed right-3 bottom-20 z-50 flex items-center gap-2.5 rounded-2xl border border-[#0B3D61]/20 bg-[#0B3D61] px-3.5 py-2.5 text-white shadow-2xl sm:right-5 sm:bottom-5 sm:gap-3 sm:px-4 sm:py-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white p-1.5">
          <BrandLogo variant="mark" className="h-7 w-7" />
        </div>
        <div className="min-w-[116px]">
          <p className="font-display text-sm font-semibold text-white">
            Dr.Connect
          </p>
          <p className="font-mono text-xs text-[#99F6E4] tabular-nums">
            {callState === 'ringing'
              ? 'Connecting...'
              : callState === 'connected'
              ? `Live · ${formatTimer(elapsedSeconds)}`
              : 'Ended'}
          </p>
        </div>
        {callState === 'connected' && (
          <button
            type="button"
            onClick={onToggleMute}
            className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
              muted
                ? 'bg-amber-400 text-[#0F172A]'
                : 'bg-white/12 text-white hover:bg-white/20'
            }`}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMinimize}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/12 text-white hover:bg-white/20"
          aria-label="Expand call view"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
        {callState !== 'ended' ? (
          <button
            type="button"
            onClick={onEndCall}
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#DC2626] text-white hover:bg-[#B91C1C]"
            aria-label="End call"
          >
            <PhoneOff className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onCloseOverlay}
            className="min-h-[44px] px-2.5 text-xs font-medium text-[#CCFBF1] hover:text-white"
          >
            Dismiss
          </button>
        )}
      </div>
    );
  }

  const statusText =
    callState === 'ringing'
      ? 'Connecting to Maya...'
      : callState === 'ended'
      ? `Call ended · ${formatTimer(elapsedSeconds)}`
      : agentStatus === 'speaking'
      ? 'Maya is speaking'
      : agentStatus === 'thinking'
      ? 'Checking doctor schedule...'
      : agentStatus === 'transcribing'
      ? 'Understanding your request...'
      : muted
      ? 'Microphone muted'
      : "I'm listening...";

  const showListeningHalo = transcript.length <= 1 && callState !== 'ended';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B3D61]/45 backdrop-blur-xs sm:items-center sm:justify-end sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Dr.Connect Voice Assistant"
    >
      <div className="flex h-dvh w-full flex-col overflow-hidden bg-white text-[#0F172A] shadow-2xl sm:h-[min(740px,92vh)] sm:max-w-[410px] sm:rounded-[28px] sm:border sm:border-[#E2E8F0]">
        {/* Top App Bar */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-white px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1">
              <BrandLogo variant="mark" className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-[15px] font-semibold tracking-tight text-[#0B3D61]">
                Dr.Connect
              </p>
              <p className="font-mono text-xs text-[#64748B] tabular-nums">
                {callState === 'connected'
                  ? `Live · ${formatTimer(elapsedSeconds)}`
                  : callState === 'ringing'
                  ? 'Ringing'
                  : 'Ended'}
                {providers ? ` · ${providers.tts}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={selectedVoice}
              onChange={(e) => onVoiceChange(e.target.value as 'ritu' | 'shubh')}
              aria-label="Voice persona"
              className="min-h-[38px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#0F172A] focus:border-[#0D7A6E] focus:outline-none"
            >
              <option value="ritu">Ritu</option>
              <option value="shubh">Shubh</option>
            </select>
            <button
              type="button"
              onClick={onToggleMinimize}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0B3D61]"
              aria-label="Minimize call screen"
              title="Minimize to corner"
            >
              <Minimize2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Dynamic Voice Listening Hero / Compact Waveform Bar */}
        <div className="border-b border-[#E2E8F0] bg-gradient-to-b from-[#E6F7F5]/60 to-white px-4 py-3 sm:px-5">
          {showListeningHalo && (
            <div className="mb-2 flex flex-col items-center pt-1">
              <div className="relative flex h-20 w-20 items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-[#14B8A6]/15" />
                <span className="absolute inset-2 rounded-full bg-[#14B8A6]/25" />
                <div
                  className={`relative flex h-12 w-12 items-center justify-center rounded-full shadow-sm transition-transform duration-150 ${
                    muted
                      ? 'bg-amber-500 text-white'
                      : 'bg-gradient-to-br from-[#0B3D61] to-[#0D7A6E] text-white'
                  }`}
                >
                  {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#0B3D61]">{statusText}</span>
            {callState === 'connected' && agentStatus === 'speaking' ? (
              <button
                type="button"
                onClick={onInterruptAgent}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#B8E6DF] bg-[#E6F7F5] px-2.5 py-1 text-[11px] font-semibold text-[#0B3D61] transition-colors hover:bg-[#D5F2EE]"
              >
                <Hand className="h-3 w-3" />
                Interrupt
              </button>
            ) : lastLatency ? (
              <span className="font-mono text-[11px] font-medium text-[#0D7A6E] tabular-nums">
                {lastLatency.ttfaMs}ms
              </span>
            ) : providers ? (
              <span className="font-mono text-[11px] text-[#64748B]">
                {providers.stt}
              </span>
            ) : null}
          </div>

          <div className="mt-1">
            <VoiceWaveform
              level={audioLevel}
              source={audioSource}
              callState={callState}
              tone="light"
            />
          </div>
        </div>

        {/* Error Notice */}
        {errorMessage && (
          <div className="border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs text-[#B91C1C]">
            {errorMessage}
          </div>
        )}

        {/* Compact Dismissible Appointment Confirmation Card */}
        {bookingCard && (
          <div className="mx-3.5 mt-2.5 rounded-2xl border border-[#B8E6DF] bg-[#E6F7F5]/70 px-3.5 py-2.5">
            {downloadedId === bookingCard.appointment.id ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0B3D61] truncate">
                  Pass {bookingCard.appointment.id} downloaded
                </span>
                <button
                  type="button"
                  onClick={onDismissBookingCard}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                >
                  <X className="h-3 w-3" />
                  Remove
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-2.5">
                <div
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    bookingCard.action === 'booked'
                      ? 'bg-[#0D7A6E] text-white'
                      : 'bg-[#DC2626] text-white'
                  }`}
                >
                  {bookingCard.action === 'booked' ? (
                    <CalendarCheck2 className="h-4 w-4" />
                  ) : (
                    <CalendarX2 className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0B3D61]">
                      {bookingCard.action === 'booked'
                        ? 'Appointment Confirmed'
                        : 'Appointment Cancelled'}
                    </p>
                    <button
                      type="button"
                      onClick={onDismissBookingCard}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-white hover:text-[#0F172A]"
                      aria-label="Remove appointment card"
                      title="Remove from chat"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="truncate text-[11px] font-medium text-[#334155]">
                    {bookingCard.appointment.doctorName} · {bookingCard.appointment.date} ·{' '}
                    {bookingCard.appointment.time}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#0D7A6E] tabular-nums">
                      {bookingCard.appointment.id} · {bookingCard.appointment.phoneNumber}
                    </span>
                    {bookingCard.action === 'booked' && (
                      <button
                        type="button"
                        onClick={() => {
                          onDownloadToken(bookingCard.appointment);
                          setDownloadedId(bookingCard.appointment.id);
                          if (dismissTimerRef.current !== null) {
                            window.clearTimeout(dismissTimerRef.current);
                          }
                          dismissTimerRef.current = window.setTimeout(() => {
                            dismissTimerRef.current = null;
                            onDismissBookingCard();
                          }, 1200);
                        }}
                        className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg bg-[#0B3D61] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#0D7A6E]"
                      >
                        <Download className="h-3 w-3" />
                        Download Pass
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Transcript Stream */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8FAFC] px-4 py-4">
          {transcript.length === 0 && !interimTranscript && (
            <div className="py-8 text-center text-xs text-[#64748B]">
              {callState === 'ringing'
                ? 'Dialing Dr.Connect...'
                : 'Speak naturally into your microphone or tap a suggestion below.'}
            </div>
          )}

          {transcript.map((item) => {
            if (item.speaker === 'tool') {
              return (
                <div
                  key={item.id}
                  className="mx-auto max-w-[92%] rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-center font-mono text-[11px] text-[#64748B]"
                >
                  {item.text}
                </div>
              );
            }

            const isCaller = item.speaker === 'caller';
            return (
              <div
                key={item.id}
                className={`flex flex-col ${isCaller ? 'items-end' : 'items-start'}`}
              >
                <span className="mb-1 text-[11px] font-medium text-[#64748B]">
                  {isCaller ? 'You' : 'Maya'}
                  {item.latency ? ` · ${item.latency.ttfaMs}ms` : ''}
                </span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    isCaller
                      ? 'rounded-br-sm bg-[#0B3D61] text-white'
                      : 'rounded-bl-sm border border-[#CBEBE7] bg-[#E6F7F5] text-[#0F172A]'
                  }`}
                >
                  {item.text}
                </div>
              </div>
            );
          })}

          {interimTranscript && (
            <div className="flex flex-col items-end">
              <span className="mb-1 text-[11px] font-medium text-[#0D7A6E]">
                You (speaking)
              </span>
              <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-[#14B8A6]/40 bg-[#E6F7F5] px-3.5 py-2 text-[13px] text-[#0B3D61]">
                {interimTranscript}
              </div>
            </div>
          )}

          {/* One-Tap Quick Voice/Text Suggestions when freshly connected */}
          {callState === 'connected' && transcript.length <= 1 && !interimTranscript && (
            <div className="pt-2">
              <p className="mb-2 text-[11px] font-medium text-[#64748B]">
                Try asking:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSendTextUtterance(prompt)}
                    className="min-h-[36px] rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-left text-xs font-medium text-[#0B3D61] transition-colors hover:border-[#0D7A6E] hover:bg-[#E6F7F5]"
                  >
                    &ldquo;{prompt}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={transcriptEndRef} />
        </div>

        {/* Type-to-Speak Bar */}
        {callState === 'connected' && (
          <form
            onSubmit={handleSubmitText}
            className="flex items-center gap-2 border-t border-[#E2E8F0] bg-white px-3.5 py-2.5"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Or type a message to Maya..."
              className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2 text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D7A6E] focus:bg-white focus:outline-none sm:text-xs"
            />
            <button
              type="submit"
              disabled={!textInput.trim()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B3D61] text-white transition-colors hover:bg-[#0D7A6E] disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}

        {/* Ergonomic Handset Controls */}
        <div className="flex items-center justify-around border-t border-[#E2E8F0] bg-white px-6 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {callState === 'ended' ? (
            <>
              <button
                type="button"
                onClick={onStartNewCall}
                className="flex min-h-[48px] items-center gap-2 rounded-full bg-gradient-to-r from-[#0B3D61] to-[#0D7A6E] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
              >
                <Phone className="h-4 w-4" />
                Call Again
              </button>
              <button
                type="button"
                onClick={onCloseOverlay}
                className="min-h-[48px] rounded-full border border-[#CBD5E1] px-6 py-2.5 text-sm font-semibold text-[#475569] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
              >
                Close
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onToggleMute}
                disabled={callState !== 'connected'}
                className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors disabled:opacity-40 ${
                  muted
                    ? 'bg-amber-500 text-white'
                    : 'bg-[#F1F5F9] text-[#0B3D61] hover:bg-[#E2E8F0]'
                }`}
                aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                title={muted ? 'Unmute' : 'Mute'}
              >
                {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={onEndCall}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-lg transition-transform hover:scale-105 hover:bg-[#B91C1C] active:scale-95"
                aria-label="End call"
                title="End Call"
              >
                <PhoneOff className="h-6 w-6" />
              </button>

              <button
                type="button"
                onClick={onToggleSpeaker}
                className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                  speakerMuted
                    ? 'bg-[#E2E8F0] text-[#64748B]'
                    : 'bg-[#F1F5F9] text-[#0B3D61] hover:bg-[#E2E8F0]'
                }`}
                aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                title={speakerMuted ? 'Speaker muted' : 'Speaker active'}
              >
                {speakerMuted ? (
                  <VolumeX className="h-5 w-5" />
                ) : (
                  <Volume2 className="h-5 w-5" />
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
