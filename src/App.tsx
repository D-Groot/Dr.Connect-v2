import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Home,
  Mic,
  Phone,
  PhoneCall,
  Stethoscope,
  X,
} from 'lucide-react';
import { AnalyticsTrendsSection } from './components/AnalyticsTrendsSection';
import { AppointmentsLedger } from './components/AppointmentsLedger';
import { BrandLogo } from './components/BrandLogo';
import { CallLogsView } from './components/CallLogsView';
import { DoctorsDirectory } from './components/DoctorsDirectory';
import { LiveTranscriptPanel } from './components/LiveTranscriptPanel';
import { ManualBookingModal } from './components/ManualBookingModal';
import { PhoneCallOverlay } from './components/PhoneCallOverlay';
import type {
  Appointment,
  BootstrapPayload,
  CallLog,
  CallState,
  Doctor,
  PipelineCapabilities,
  Slot,
  TranscriptEntry,
  TurnLatencyMetric,
} from './types/clinic';
import { VoiceAudioEngine } from './utils/audioEngine';
import { downloadAppointmentToken } from './utils/downloadToken';

type NavTab = 'home' | 'doctors' | 'appointments' | 'calls' | 'analytics';

const DESKTOP_NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'doctors', label: 'Doctors' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'calls', label: 'Call History' },
  { id: 'analytics', label: 'Analytics' },
];

const MOBILE_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'doctors', label: 'Doctors', icon: Stethoscope },
  { id: 'appointments', label: 'Bookings', icon: CalendarDays },
  { id: 'calls', label: 'Calls', icon: PhoneCall },
];

function buildWsUrl(path: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [callLogs, setCallLogs] = useState<CallLog[]>([]);
  const [capabilities, setCapabilities] = useState<PipelineCapabilities | null>(null);

  const [highlightedAppointmentId, setHighlightedAppointmentId] = useState<string | null>(null);
  const [highlightAction, setHighlightAction] = useState<'booked' | 'cancelled' | null>(null);
  const [highlightedSlotId, setHighlightedSlotId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [manualBookingTarget, setManualBookingTarget] = useState<{
    doctor: Doctor;
    slot: Slot;
  } | null>(null);
  const [lastBookedAppointment, setLastBookedAppointment] = useState<Appointment | null>(null);

  // Voice call state
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneMinimized, setPhoneMinimized] = useState(false);
  const [callState, setCallState] = useState<CallState>('idle');
  const [agentStatus, setAgentStatus] = useState<
    'listening' | 'transcribing' | 'thinking' | 'speaking'
  >('listening');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [audioSource, setAudioSource] = useState<'mic' | 'agent' | 'idle'>('idle');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [bookingCard, setBookingCard] = useState<{
    action: 'booked' | 'cancelled';
    appointment: Appointment;
  } | null>(null);
  const [callProviders, setCallProviders] = useState<{
    stt: string;
    tts: string;
    llm: string;
  } | null>(null);
  const [lastLatency, setLastLatency] = useState<TurnLatencyMetric | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [selectedVoice, setSelectedVoice] = useState<'ritu' | 'shubh'>('ritu');

  const voiceWsRef = useRef<WebSocket | null>(null);
  const audioEngineRef = useRef<VoiceAudioEngine | null>(null);
  const speakerMutedRef = useRef(false);
  const callReadyRef = useRef(false);
  const agentStatusRef = useRef<'listening' | 'transcribing' | 'thinking' | 'speaking'>('listening');
  const callTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    agentStatusRef.current = agentStatus;
  }, [agentStatus]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    if (speakerMuted) {
      audioEngineRef.current?.stopThinkingTone();
      audioEngineRef.current?.stopAgentPlayback(false);
    }
  }, [speakerMuted]);

  useEffect(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    if (
      callState === 'connected' &&
      !speakerMuted &&
      (agentStatus === 'thinking' || agentStatus === 'transcribing')
    ) {
      engine.startThinkingTone();
    } else {
      engine.stopThinkingTone();
    }
  }, [agentStatus, callState, speakerMuted]);

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap');
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = (await res.json()) as BootstrapPayload;
      setDoctors(data.doctors);
      setSlots(data.slots);
      setAppointments(data.appointments);
      setCallLogs(data.callLogs);
      setCapabilities(data.capabilities);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load clinic schedule.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchBootstrap();
  }, [fetchBootstrap]);

  const triggerHighlight = useCallback(
    (appointmentId: string, slotId: string, action: 'booked' | 'cancelled') => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
      setHighlightedAppointmentId(appointmentId);
      setHighlightAction(action);
      setHighlightedSlotId(slotId);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedAppointmentId(null);
        setHighlightAction(null);
        setHighlightedSlotId(null);
      }, 3200);
    },
    []
  );

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(buildWsUrl('/ws/dashboard'));
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            payload: Record<string, unknown>;
          };
          if (msg.type === 'appointments:changed') {
            const action = msg.payload.action as 'booked' | 'cancelled';
            const apt = msg.payload.appointment as Appointment | undefined;
            void fetchBootstrap();
            if (apt) {
              triggerHighlight(apt.id, apt.slotId, action);
            }
          } else if (msg.type === 'call_logs:updated') {
            void fetchBootstrap();
          }
        } catch {
          // Ignore malformed WS events
        }
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [fetchBootstrap, triggerHighlight]);

  const cleanupCallResources = useCallback(() => {
    callReadyRef.current = false;
    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    if (audioEngineRef.current) {
      audioEngineRef.current.destroy();
      audioEngineRef.current = null;
    }
    if (voiceWsRef.current) {
      try {
        if (voiceWsRef.current.readyState === WebSocket.OPEN) {
          voiceWsRef.current.send(JSON.stringify({ type: 'end_call' }));
        }
        voiceWsRef.current.close();
      } catch {
        // Ignore
      }
      voiceWsRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cleanupCallResources();
  }, [cleanupCallResources]);

  const startVoiceCall = useCallback(async () => {
    cleanupCallResources();
    setPhoneOpen(true);
    setPhoneMinimized(false);
    setCallState('ringing');
    setAgentStatus('listening');
    setElapsedSeconds(0);
    setMuted(false);
    setTranscript([]);
    setInterimTranscript('');
    setBookingCard(null);
    setLastLatency(null);
    setCallError(null);
    setCallProviders(null);

    const engine = new VoiceAudioEngine({
      onAudioLevel: (level, source) => {
        setAudioLevel(level);
        setAudioSource(source);
      },
      onPcmChunk: (pcm16) => {
        const ws = voiceWsRef.current;
        if (callReadyRef.current && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(pcm16);
        }
      },
      onSpeechStart: () => {
        const ws = voiceWsRef.current;
        if (callReadyRef.current && ws && ws.readyState === WebSocket.OPEN) {
          if (agentStatusRef.current === 'speaking') {
            ws.send(JSON.stringify({ type: 'barge_in' }));
            engine.stopAgentPlayback(false);
          } else {
            ws.send(JSON.stringify({ type: 'speech_start' }));
          }
        }
      },
      onSpeechEnd: () => {
        const ws = voiceWsRef.current;
        if (callReadyRef.current && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'speech_end' }));
        }
      },
      onAgentPlaybackEnd: () => {
        setAgentStatus((prev) => (prev === 'speaking' ? 'listening' : prev));
      },
      onMicError: (msg) => {
        setCallError(
          `Microphone unavailable (${msg}). You can still type messages below.`
        );
      },
    });

    audioEngineRef.current = engine;
    engine.startRingback();

    const micPromise = engine.startMicrophone();
    const ws = new WebSocket(buildWsUrl('/ws/voice'));
    voiceWsRef.current = ws;

    ws.onopen = async () => {
      await micPromise;
      window.setTimeout(() => {
        if (voiceWsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
        engine.stopRingback();
        ws.send(JSON.stringify({ type: 'start_call', speaker: selectedVoice }));
      }, 650);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          providers?: { stt: string; tts: string; llm: string };
          entry?: TranscriptEntry;
          text?: string;
          audioBase64?: string;
          isFirstChunk?: boolean;
          metric?: TurnLatencyMetric;
          state?: 'listening' | 'transcribing' | 'thinking' | 'speaking';
          action?: 'booked' | 'cancelled';
          appointment?: Appointment;
          message?: string;
        };

        if (msg.type === 'call_ready') {
          callReadyRef.current = true;
          setCallState('connected');
          if (msg.providers) setCallProviders(msg.providers);
          if (callTimerRef.current !== null) {
            window.clearInterval(callTimerRef.current);
          }
          callTimerRef.current = window.setInterval(() => {
            setElapsedSeconds((s) => s + 1);
          }, 1000);
        } else if (msg.type === 'transcript_entry' && msg.entry) {
          setTranscript((prev) => [...prev, msg.entry!]);
        } else if (msg.type === 'interim_transcript') {
          setInterimTranscript(msg.text || '');
        } else if (msg.type === 'turn_latency' && msg.metric) {
          setLastLatency(msg.metric);
        } else if (msg.type === 'agent_state' && msg.state) {
          setAgentStatus(msg.state);
        } else if (msg.type === 'agent_audio' && msg.audioBase64) {
          if (!speakerMutedRef.current) {
            void engine.playBase64Audio(
              msg.audioBase64,
              msg.isFirstChunk !== false
            );
          } else {
            setAgentStatus('listening');
          }
        } else if (msg.type === 'stop_audio') {
          engine.stopAgentPlayback(false);
        } else if (msg.type === 'booking_card' && msg.action && msg.appointment) {
          setBookingCard({ action: msg.action, appointment: msg.appointment });
          void fetchBootstrap();
          triggerHighlight(msg.appointment.id, msg.appointment.slotId, msg.action);
        } else if (msg.type === 'error' && msg.message) {
          setCallError(msg.message);
        }
      } catch {
        // Ignore parse errors
      }
    };

    ws.onerror = () => {
      engine.stopRingback();
      setCallError('Voice connection encountered an error.');
    };

    ws.onclose = () => {
      engine.stopRingback();
      setCallState((prev) => (prev === 'idle' ? 'idle' : 'ended'));
      if (callTimerRef.current !== null) {
        window.clearInterval(callTimerRef.current);
        callTimerRef.current = null;
      }
    };
  }, [cleanupCallResources, fetchBootstrap, selectedVoice, triggerHighlight]);

  const endVoiceCall = useCallback(() => {
    audioEngineRef.current?.playHangupTone();
    cleanupCallResources();
    setCallState('ended');
    setAudioLevel(0);
    setAudioSource('idle');
    setInterimTranscript('');
    void fetchBootstrap();
  }, [cleanupCallResources, fetchBootstrap]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioEngineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleInterruptAgent = useCallback(() => {
    const ws = voiceWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'barge_in' }));
    }
    audioEngineRef.current?.stopAgentPlayback(false);
    setAgentStatus('listening');
  }, []);

  const handleSendTextUtterance = useCallback((text: string) => {
    const ws = voiceWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      audioEngineRef.current?.stopAgentPlayback(false);
      ws.send(JSON.stringify({ type: 'user_text', text }));
    }
  }, []);

  const handleVoiceChange = useCallback((voice: 'ritu' | 'shubh') => {
    setSelectedVoice(voice);
    const ws = voiceWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'set_voice', speaker: voice }));
    }
  }, []);

  const handleManualBook = async (payload: {
    phoneNumber: string;
    patientName: string;
    reason: string;
    doctorName: string;
    date: string;
    time: string;
  }) => {
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { appointment?: Appointment; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Booking failed');
    }
    await fetchBootstrap();
    if (data.appointment) {
      setLastBookedAppointment(data.appointment);
      triggerHighlight(data.appointment.id, data.appointment.slotId, 'booked');
    }
  };

  const handleDownloadToken = useCallback(
    (appointment: Appointment) => {
      const doctor = doctors.find((d) => d.id === appointment.doctorId);
      void downloadAppointmentToken(appointment, doctor);
    },
    [doctors]
  );

  const handleCancelAppointment = async (apt: Appointment) => {
    setCancellingId(apt.id);
    try {
      const res = await fetch(`/api/appointments/${encodeURIComponent(apt.id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await fetchBootstrap();
        triggerHighlight(apt.id, apt.slotId, 'cancelled');
      }
    } finally {
      setCancellingId(null);
    }
  };

  const metrics = useMemo(() => {
    const openSlots = slots.filter((s) => !s.isBooked).length;
    const confirmedCount = appointments.filter((a) => a.status === 'Confirmed').length;
    const latencyList = callLogs
      .map((c) => c.avgTtfaMs)
      .filter((v): v is number => typeof v === 'number');
    const avgTtfaMs =
      latencyList.length > 0
        ? Math.round(latencyList.reduce((a, b) => a + b, 0) / latencyList.length)
        : null;
    return {
      doctorsCount: doctors.length,
      openSlots,
      confirmedCount,
      callsCount: callLogs.length,
      avgTtfaMs,
    };
  }, [appointments, callLogs, doctors.length, slots]);

  const latestTranscript = useMemo(() => {
    if (transcript.length > 0 || callState === 'ringing' || callState === 'connected') {
      return transcript;
    }
    return callLogs[0]?.transcript || [];
  }, [callLogs, callState, transcript]);

  const displayedLatency = useMemo(() => {
    if (lastLatency) return lastLatency;
    const recent = callLogs[0]?.latencies;
    if (recent && recent.length > 0) return recent[recent.length - 1];
    return null;
  }, [callLogs, lastLatency]);

  const clinicDateLabel = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    []
  );

  const isLiveCall = callState === 'connected' || callState === 'ringing';
  const callTimerLabel =
    callState === 'ringing'
      ? 'Connecting...'
      : `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`;

  const handleOpenOrStartCall = () => {
    if (isLiveCall) {
      setPhoneOpen(true);
      setPhoneMinimized(false);
    } else {
      void startVoiceCall();
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-4 px-4 sm:px-6 md:h-16 md:gap-8 lg:px-8">
          {/* Zone 1: Uploaded Dr.Connect Brand Logo */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            aria-label="Dr.Connect Home"
            className="flex items-center whitespace-nowrap shrink-0 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D7A6E]"
          >
            <BrandLogo variant="full" className="h-9 sm:h-10 md:h-11" />
          </button>

          {/* Zone 2: Clean Typography Desktop Navigation */}
          <nav
            className="hidden md:flex items-center gap-7"
            aria-label="Primary navigation"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-[#0B3D61] font-semibold'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-[#0D7A6E]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleOpenOrStartCall}
              className="min-h-[40px] whitespace-nowrap shrink-0 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B3D61] to-[#0D7A6E] px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-opacity hover:opacity-95 sm:px-4"
            >
              <Phone className="h-3.5 w-3.5" />
              <span className="font-mono tabular-nums">
                {isLiveCall ? `Live · ${callTimerLabel}` : 'Talk to Book'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1380px] flex-1 space-y-5 px-4 pt-4 pb-24 sm:space-y-6 sm:px-6 sm:pt-6 md:pb-10 lg:px-8">
        {loadError && (
          <div className="flex items-center justify-between rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
            <span>Unable to sync clinic data: {loadError}</span>
            <button
              type="button"
              onClick={() => void fetchBootstrap()}
              className="min-h-[36px] px-2 font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}

        {lastBookedAppointment && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B8E6DF] bg-[#E6F7F5] px-4 py-3 text-xs text-[#0F172A] sm:px-5">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0D7A6E]" />
              <span>
                Booking confirmed for{' '}
                <strong className="font-semibold">{lastBookedAppointment.patientName}</strong>{' '}
                with <strong className="font-semibold">{lastBookedAppointment.doctorName}</strong> (
                {lastBookedAppointment.date} · {lastBookedAppointment.time}) — Token{' '}
                <span className="font-mono font-semibold text-[#0B3D61]">
                  {lastBookedAppointment.id}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadToken(lastBookedAppointment)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#0B3D61] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0D7A6E]"
              >
                <Download className="h-3.5 w-3.5" />
                Download Pass
              </button>
              <button
                type="button"
                onClick={() => setLastBookedAppointment(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#475569] hover:bg-white hover:text-[#0F172A]"
                aria-label="Dismiss booking banner"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Home View: Voice-First Hero + Dynamic Metrics + Schedule Workspace */}
        {activeTab === 'home' && (
          <>
            {/* Voice-First Hero Card */}
            <section
              aria-label="Voice Appointment Assistant"
              className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B3D61] via-[#0C5768] to-[#0D7A6E] p-5 text-white shadow-sm sm:p-7"
            >
              <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-xl space-y-2">
                  <p className="font-mono text-xs text-[#99F6E4] tabular-nums">
                    {clinicDateLabel} · Instant Voice Scheduling
                  </p>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-white text-balance sm:text-3xl">
                    Book Appointments with Your Voice
                  </h1>
                  <p className="text-sm leading-relaxed text-[#E2E8F0]">
                    Speak naturally to check open doctor slots, book a visit, or cancel using your phone number.
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={handleOpenOrStartCall}
                    className="min-h-[50px] inline-flex items-center justify-between gap-4 rounded-2xl bg-white px-5 py-3 text-left text-[#0B3D61] shadow-md transition-transform hover:bg-[#E6F7F5] active:scale-[0.99]"
                  >
                    <span className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E6F7F5] text-[#0D7A6E]">
                        <Mic className="h-4 w-4" />
                      </span>
                      <span>
                        <span className="block font-display text-sm font-bold text-[#0B3D61]">
                          {isLiveCall ? `Resume Live Call (${callTimerLabel})` : 'Talk to Book'}
                        </span>
                        <span className="block text-[11px] text-[#64748B]">
                          Maya · {selectedVoice === 'ritu' ? 'Ritu' : 'Shubh'} voice
                        </span>
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#0D7A6E]" />
                  </button>
                </div>
              </div>
            </section>

            {/* Mobile 2x2 Quick Action Thumb Grid */}
            <div className="grid grid-cols-2 gap-3 md:hidden">
              <button
                type="button"
                onClick={handleOpenOrStartCall}
                className="flex min-h-[68px] flex-col items-start justify-center gap-1 rounded-2xl border border-[#B8E6DF] bg-[#E6F7F5] p-3.5 text-left transition-colors active:scale-[0.98]"
              >
                <Mic className="h-4 w-4 text-[#0D7A6E]" />
                <span className="font-display text-xs font-semibold text-[#0B3D61]">
                  Voice Booking
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('doctors')}
                className="flex min-h-[68px] flex-col items-start justify-center gap-1 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left transition-colors active:scale-[0.98]"
              >
                <Stethoscope className="h-4 w-4 text-[#0B3D61]" />
                <span className="font-display text-xs font-semibold text-[#0F172A]">
                  Find Doctors
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('appointments')}
                className="flex min-h-[68px] flex-col items-start justify-center gap-1 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left transition-colors active:scale-[0.98]"
              >
                <CalendarCheck2 className="h-4 w-4 text-[#0D7A6E]" />
                <span className="font-display text-xs font-semibold text-[#0F172A]">
                  My Bookings
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('calls')}
                className="flex min-h-[68px] flex-col items-start justify-center gap-1 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-left transition-colors active:scale-[0.98]"
              >
                <BarChart3 className="h-4 w-4 text-[#0B3D61]" />
                <span className="font-display text-xs font-semibold text-[#0F172A]">
                  Calls &amp; Trends
                </span>
              </button>
            </div>

            {/* Dynamic 4-Card Clinic Summary Strip */}
            <section
              aria-label="Clinic summary metrics"
              className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
            >
              <button
                type="button"
                onClick={() => setActiveTab('appointments')}
                className="flex flex-col items-start rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left transition-colors hover:border-[#0D7A6E]"
              >
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
                  <CalendarCheck2 className="h-3.5 w-3.5 text-[#0D7A6E]" />
                  Confirmed
                </span>
                <span className="mt-1.5 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                  {loading ? '—' : metrics.confirmedCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('doctors')}
                className="flex flex-col items-start rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left transition-colors hover:border-[#0B3D61]"
              >
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
                  <Clock className="h-3.5 w-3.5 text-[#0B3D61]" />
                  Open Slots
                </span>
                <span className="mt-1.5 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                  {loading ? '—' : metrics.openSlots}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('doctors')}
                className="flex flex-col items-start rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left transition-colors hover:border-[#0B3D61]"
              >
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
                  <Stethoscope className="h-3.5 w-3.5 text-[#0D7A6E]" />
                  Physicians
                </span>
                <span className="mt-1.5 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                  {loading ? '—' : metrics.doctorsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('calls')}
                className="flex flex-col items-start rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left transition-colors hover:border-[#0D7A6E]"
              >
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
                  <PhoneCall className="h-3.5 w-3.5 text-[#0B3D61]" />
                  {metrics.avgTtfaMs !== null ? 'Avg Voice Speed' : 'Calls Logged'}
                </span>
                <span className="mt-1.5 font-mono text-2xl font-bold text-[#0D7A6E] tabular-nums">
                  {loading
                    ? '—'
                    : metrics.avgTtfaMs !== null
                    ? `${metrics.avgTtfaMs}ms`
                    : metrics.callsCount}
                </span>
              </button>
            </section>
          </>
        )}

        {/* Active Workspace Content */}
        {loading ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-80 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white lg:col-span-8" />
            <div className="h-80 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white lg:col-span-4" />
          </div>
        ) : activeTab === 'home' ? (
          <div className="grid items-start gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-8">
              <DoctorsDirectory
                doctors={doctors}
                slots={slots}
                highlightedSlotId={highlightedSlotId}
                onSelectSlot={(doctor, slot) =>
                  setManualBookingTarget({ doctor, slot })
                }
                compact
              />

              <AppointmentsLedger
                appointments={appointments}
                highlightedAppointmentId={highlightedAppointmentId}
                highlightAction={highlightAction}
                onCancelAppointment={(apt) => void handleCancelAppointment(apt)}
                onDownloadToken={handleDownloadToken}
                cancellingId={cancellingId}
                compact
                onViewAll={() => setActiveTab('appointments')}
              />
            </div>

            <div className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
              <LiveTranscriptPanel
                callState={callState}
                transcript={latestTranscript}
                interimTranscript={interimTranscript}
                capabilities={capabilities}
                selectedVoice={selectedVoice}
                lastLatency={displayedLatency}
                onVoiceChange={handleVoiceChange}
                onStartCall={() => void startVoiceCall()}
                onOpenCallScreen={() => {
                  setPhoneOpen(true);
                  setPhoneMinimized(false);
                }}
              />
            </div>
          </div>
        ) : activeTab === 'doctors' ? (
          <DoctorsDirectory
            doctors={doctors}
            slots={slots}
            highlightedSlotId={highlightedSlotId}
            onSelectSlot={(doctor, slot) =>
              setManualBookingTarget({ doctor, slot })
            }
          />
        ) : activeTab === 'appointments' ? (
          <AppointmentsLedger
            appointments={appointments}
            highlightedAppointmentId={highlightedAppointmentId}
            highlightAction={highlightAction}
            onCancelAppointment={(apt) => void handleCancelAppointment(apt)}
            onDownloadToken={handleDownloadToken}
            cancellingId={cancellingId}
          />
        ) : activeTab === 'calls' ? (
          <div className="space-y-6">
            <CallLogsView
              callLogs={callLogs}
              onStartCall={() => void startVoiceCall()}
            />
            <div className="md:hidden">
              <AnalyticsTrendsSection
                appointments={appointments}
                callLogs={callLogs}
                doctors={doctors}
                slots={slots}
              />
            </div>
          </div>
        ) : (
          <AnalyticsTrendsSection
            appointments={appointments}
            callLogs={callLogs}
            doctors={doctors}
            slots={slots}
          />
        )}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {MOBILE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-[#0B3D61]' : 'text-[#64748B]'
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${active ? 'text-[#0D7A6E]' : 'text-[#64748B]'}`}
                />
                <span className="text-[11px] font-semibold tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Responsive Full-Screen Mobile / Docked Desktop Voice Handset */}
      <PhoneCallOverlay
        open={phoneOpen}
        minimized={phoneMinimized}
        callState={callState}
        agentStatus={agentStatus}
        elapsedSeconds={elapsedSeconds}
        muted={muted}
        speakerMuted={speakerMuted}
        audioLevel={audioLevel}
        audioSource={audioSource}
        transcript={transcript}
        interimTranscript={interimTranscript}
        bookingCard={bookingCard}
        providers={callProviders}
        lastLatency={lastLatency}
        errorMessage={callError}
        selectedVoice={selectedVoice}
        onVoiceChange={handleVoiceChange}
        onToggleMinimize={() => setPhoneMinimized((m) => !m)}
        onToggleMute={handleToggleMute}
        onToggleSpeaker={() => setSpeakerMuted((s) => !s)}
        onInterruptAgent={handleInterruptAgent}
        onEndCall={endVoiceCall}
        onStartNewCall={() => void startVoiceCall()}
        onCloseOverlay={() => {
          setPhoneOpen(false);
          setPhoneMinimized(false);
        }}
        onSendTextUtterance={handleSendTextUtterance}
        onDownloadToken={handleDownloadToken}
        onDismissBookingCard={() => setBookingCard(null)}
      />

      {/* Responsive Bottom-Sheet / Modal Slot Booking */}
      <ManualBookingModal
        doctor={manualBookingTarget?.doctor || null}
        slot={manualBookingTarget?.slot || null}
        onClose={() => setManualBookingTarget(null)}
        onConfirm={handleManualBook}
      />
    </div>
  );
}
