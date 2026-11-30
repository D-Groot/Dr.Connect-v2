import {
  Content,
  FunctionDeclaration,
  GoogleGenAI,
  Part,
  ThinkingLevel,
  Type,
} from '@google/genai';
import crypto from 'crypto';
import WebSocket from 'ws';
import type {
  Appointment,
  CallLog,
  PipelineCapabilities,
  ToolEvent,
  TranscriptEntry,
  TurnLatencyMetric,
} from '../src/types/clinic.js';
import {
  bookAppointment,
  cancelAppointment,
  checkDoctorAvailability,
  findAppointmentsByPhone,
  getDoctors,
  getOffsetIsoDate,
  normalizePhone,
  saveCallLog,
} from './db.js';

function createGeminiClient(apiVersion?: string): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getPipelineCapabilities(): PipelineCapabilities {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY),
    deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
    sarvam: Boolean(process.env.SARVAM_API_KEY),
  };
}

const modelCooldownUntil = new Map<string, number>();
const greetingAudioCache = new Map<
  string,
  { audioBase64: string; mimeType: string; provider: string }
>();

const GREETING_TEXT =
  'Hello, thank you for calling Dr.Connect. This is Maya. How can I help you with an appointment today?';

export async function warmVoicePipeline(): Promise<void> {
  const ai = createGeminiClient();
  const tasks: Promise<unknown>[] = [];

  if (ai) {
    tasks.push(
      ai.models
        .generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: 'Ready.',
          config: { maxOutputTokens: 1 },
        })
        .catch(() => null)
    );
  }

  if (process.env.SARVAM_API_KEY) {
    for (const speaker of ['ritu', 'shubh'] as const) {
      const cacheKey = `${speaker}:${GREETING_TEXT}`;
      if (!greetingAudioCache.has(cacheKey)) {
        tasks.push(
          synthesizeWithSarvam(GREETING_TEXT, speaker)
            .then((res) => {
              if (res) greetingAudioCache.set(cacheKey, res);
            })
            .catch(() => null)
        );
      }
    }
  }

  await Promise.allSettled(tasks);
}

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function cleanSpokenText(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitFirstSentence(text: string): { first: string; rest: string } {
  const trimmed = text.trim();
  if (trimmed.length <= 95) {
    return { first: trimmed, rest: '' };
  }
  const match = trimmed.match(/^(.{20,160}?[.!?])(?:\s+([\s\S]+))?$/);
  if (match && match[2] && match[2].trim().length > 0) {
    return { first: match[1].trim(), rest: match[2].trim() };
  }
  return { first: trimmed, rest: '' };
}

function extractReadyClause(
  buffer: string,
  isFirstClause: boolean
): { clause: string; remainder: string } | null {
  const abbrSafe = /\b(?:Dr|Mr|Mrs|Ms|St|Prof|Sr|Jr)\.\s*$/i;

  // Prefer natural sentence boundaries when >= 18 chars
  const sentenceRegex = /([.!?])\s+/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceRegex.exec(buffer)) !== null) {
    const splitAt = match.index + 1;
    const candidate = buffer.slice(0, splitAt).trim();
    if (candidate.length >= 18 && !abbrSafe.test(buffer.slice(0, match.index + 2))) {
      return {
        clause: candidate,
        remainder: buffer.slice(splitAt + match[0].length - 1).trimStart(),
      };
    }
  }

  // For the first clause only, flush early at a comma/colon/semicolon after >= 15 chars
  if (isFirstClause && buffer.length >= 17) {
    const clauseRegex = /([,;:])\s+/g;
    while ((match = clauseRegex.exec(buffer)) !== null) {
      const splitAt = match.index + 1;
      const candidate = buffer.slice(0, splitAt).trim();
      if (candidate.length >= 15) {
        return {
          clause: candidate,
          remainder: buffer.slice(splitAt + match[0].length - 1).trimStart(),
        };
      }
    }
  }

  return null;
}

function formatSpokenTime(timeStr: string): string {
  return timeStr.trim().replace(/^0(\d:)/, '$1');
}

function formatFriendlyDate(dateStr: string): string {
  if (!dateStr) return 'soon';
  if (dateStr === getOffsetIsoDate(0)) return 'today';
  if (dateStr === getOffsetIsoDate(1)) return 'tomorrow';
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
}

function joinSpokenList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function formatToolSpokenReply(
  executedCalls: Array<{ name: string; result: Record<string, unknown> }>
): string | null {
  if (executedCalls.length !== 1) return null;
  const { name, result } = executedCalls[0];

  if (name === 'book_appointment') {
    if (result.success && result.appointment) {
      const apt = result.appointment as Appointment;
      return `Your appointment with ${apt.doctorName} is confirmed for ${formatSpokenTime(apt.time)} ${formatFriendlyDate(apt.date)} under reference ${apt.id}. Is there anything else I can assist you with?`;
    }
    const openSlots = Array.isArray(result.openSlotsForDate)
      ? (result.openSlotsForDate as string[])
      : [];
    if (openSlots.length > 0) {
      return `${String(result.error || 'That time is unavailable.')} Available times on that date include ${joinSpokenList(openSlots.slice(0, 3).map(formatSpokenTime))}. Would you like one of those instead?`;
    }
    const nearest = Array.isArray(result.nearestOptions)
      ? (result.nearestOptions as Array<{
          doctorName: string;
          specialty: string;
          openSlots: Array<{ date: string; time: string }>;
        }>)
      : [];
    if (nearest.length > 0 && nearest[0].openSlots.length > 0) {
      const alt = nearest[0];
      const slot = alt.openSlots[0];
      return `${String(result.error || 'That slot is unavailable.')} Our nearest opening is with ${alt.doctorName} in ${alt.specialty} ${formatFriendlyDate(slot.date)} at ${formatSpokenTime(slot.time)}. Would you like me to book that instead?`;
    }
    return `${String(result.error || 'I could not complete that booking.')} Would you like to check another time or doctor?`;
  }

  if (name === 'cancel_appointment') {
    if (result.success && result.cancelledAppointment) {
      const apt = result.cancelledAppointment as Appointment;
      return `I have cancelled your ${formatSpokenTime(apt.time)} appointment with ${apt.doctorName} for ${formatFriendlyDate(apt.date)}, and the slot is now released. Can I help you with anything else?`;
    }
    return `${String(result.error || 'No matching confirmed appointment was found.')} Could you verify the ten-digit phone number so I can check again?`;
  }

  if (name === 'lookup_caller_appointments') {
    const matches = Array.isArray(result.appointments)
      ? (result.appointments as Appointment[])
      : [];
    if (result.found && matches.length > 0) {
      const apt = matches[0];
      return `I found a confirmed booking under ${apt.phoneNumber} with ${apt.doctorName} ${formatFriendlyDate(apt.date)} at ${formatSpokenTime(apt.time)}. Would you like me to cancel this appointment?`;
    }
    return `I could not find any active confirmed appointments under that phone number. Could you repeat the ten-digit number so I can check again?`;
  }

  if (name === 'check_doctor_availability') {
    const nearest = Array.isArray(result.nearestAlternatives)
      ? (result.nearestAlternatives as Array<{
          doctorName: string;
          specialty: string;
          openSlots: Array<{ date: string; time: string }>;
        }>)
      : [];

    if (!result.found) {
      if (nearest.length > 0 && nearest[0].openSlots.length > 0) {
        const alt = nearest[0];
        const slotLabels = alt.openSlots
          .slice(0, 3)
          .map((s) => `${formatSpokenTime(s.time)} ${formatFriendlyDate(s.date)}`);
        return `We do not have that exact specialist available, so I recommend ${alt.doctorName} in ${alt.specialty}, who has openings at ${joinSpokenList(slotLabels)}. Would you like to book one of these?`;
      }
      return `I could not find an opening for that request right now. Would you like to try another specialty or date?`;
    }

    const docs = Array.isArray(result.doctors)
      ? (result.doctors as Array<{
          doctorName: string;
          specialty: string;
          consultationFee: number;
          availableSlotsByDate: Record<string, string[]>;
          totalOpenSlots: number;
          nextAvailableDates?: Record<string, string[]>;
        }>)
      : [];

    if (docs.length === 1) {
      const doc = docs[0];
      const dateEntries = Object.entries(doc.availableSlotsByDate || {}).filter(
        ([, times]) => times.length > 0
      );
      if (dateEntries.length > 0) {
        const [firstDate, times] = dateEntries[0];
        return `${doc.doctorName} has openings ${formatFriendlyDate(firstDate)} at ${joinSpokenList(times.slice(0, 3).map(formatSpokenTime))}. Would you like to reserve one of those times?`;
      }
      const nextEntries = Object.entries(doc.nextAvailableDates || {}).filter(
        ([, times]) => times.length > 0
      );
      if (nextEntries.length > 0) {
        const [nextDate, nextTimes] = nextEntries[0];
        return `${doc.doctorName} is booked up on that date, but has openings ${formatFriendlyDate(nextDate)} at ${joinSpokenList(nextTimes.slice(0, 3).map(formatSpokenTime))}. Would you like one of those?`;
      }
      if (nearest.length > 0 && nearest[0].openSlots.length > 0) {
        const alt = nearest[0];
        const s = alt.openSlots[0];
        return `${doc.doctorName} is currently fully booked, though ${alt.doctorName} in ${alt.specialty} is open ${formatFriendlyDate(s.date)} at ${formatSpokenTime(s.time)}. Would you like to book that instead?`;
      }
    }

    if (docs.length > 1) {
      const openDocs = docs.filter((d) => d.totalOpenSlots > 0).slice(0, 2);
      if (openDocs.length > 0) {
        const parts = openDocs.map((d) => {
          const [dt, times] = Object.entries(d.availableSlotsByDate)[0];
          return `${d.doctorName} in ${d.specialty} ${formatFriendlyDate(dt)} at ${formatSpokenTime(times[0])}`;
        });
        return `We have openings with ${joinSpokenList(parts)}. Who would you like to schedule with?`;
      }
    }
  }

  return null;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function pcm16ToWavBuffer(pcm: Buffer, sampleRate = 16000, channels = 1): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34); // Bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const toolDeclarations: FunctionDeclaration[] = [
  {
    name: 'check_doctor_availability',
    description: 'Check open clinic slots by doctor name, specialty, or date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        doctor_name: { type: Type.STRING, description: 'Doctor name or surname.' },
        specialty: { type: Type.STRING, description: 'Cardiology, Dermatology, Pediatrics, Orthopedics, General Medicine, or General Therapist.' },
        date: { type: Type.STRING, description: 'YYYY-MM-DD, today, or tomorrow.' },
      },
    },
  },
  {
    name: 'book_appointment',
    description: 'Book an open slot using the spoken, caller-confirmed phone number.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: { type: Type.STRING, description: 'Confirmed caller phone number.' },
        doctor_name: { type: Type.STRING, description: 'Doctor name.' },
        date: { type: Type.STRING, description: 'YYYY-MM-DD date.' },
        time: { type: Type.STRING, description: 'Slot time e.g. 10:00 AM.' },
        patient_name: { type: Type.STRING, description: 'Optional patient name.' },
        reason: { type: Type.STRING, description: 'Optional visit reason.' },
      },
      required: ['phone_number', 'doctor_name', 'date', 'time'],
    },
  },
  {
    name: 'cancel_appointment',
    description: 'Cancel a confirmed appointment using the confirmed caller phone number.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: { type: Type.STRING, description: 'Confirmed caller phone number.' },
        appointment_id: { type: Type.STRING, description: 'Optional appointment ID.' },
      },
      required: ['phone_number'],
    },
  },
  {
    name: 'lookup_caller_appointments',
    description: 'Look up active appointments by spoken phone number before cancelling.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone_number: { type: Type.STRING, description: 'Caller phone number.' },
      },
      required: ['phone_number'],
    },
  },
];

function buildSystemInstruction(): string {
  const doctors = getDoctors();
  const docSummary = doctors.map((d) => `${d.name} (${d.specialty})`).join('; ');

  return `You are Maya, voice receptionist at Dr.Connect.
Dates: today=${getOffsetIsoDate(0)}, tomorrow=${getOffsetIsoDate(1)}, day+2=${getOffsetIsoDate(2)}.
Doctors: ${docSummary}.
Rules:
1. Reply warmly in 1-2 short plain-text spoken sentences. No markdown, bullets, asterisks, or emojis.
2. Identify callers ONLY by spoken phone number (never mention login, OTP, or caller-ID).
3. ALWAYS read back the phone number and appointment details for caller confirmation BEFORE calling book_appointment or cancel_appointment.
4. Call check_doctor_availability for availability questions and suggest nearest alternatives (like Dr. Kabir Malhotra or Dr. Priya Nair) if unavailable.
5. For cancellations, call lookup_caller_appointments first, read back details to confirm, then call cancel_appointment.
6. Format spoken times naturally (e.g. "10:00 AM today").`;
}

async function synthesizeWithSarvam(
  text: string,
  speaker = 'ritu'
): Promise<{ audioBase64: string; mimeType: string; provider: string } | null> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) return null;

  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const languageCode = hasDevanagari ? 'hi-IN' : 'en-IN';
  const trimmed = text.trim().slice(0, 2400);
  if (!trimmed) return null;

  const response = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: trimmed,
      language_code: languageCode,
      model: 'bulbul:v3',
      speaker,
      pace: 1.04,
      speech_sample_rate: 16000,
      output_audio_codec: 'wav',
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Sarvam TTS error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as { audios?: string[] };
  const audioBase64 = data.audios?.[0];
  if (!audioBase64) return null;
  return {
    audioBase64,
    mimeType: 'audio/wav',
    provider: 'Sarvam Bulbul v3',
  };
}

async function synthesizeWithGemini(
  _ai: GoogleGenAI,
  text: string
): Promise<{ audioBase64: string; mimeType: string; provider: string } | null> {
  const ttsClient = createGeminiClient('v1beta');
  if (!ttsClient) return null;

  const runRequest = async (includeMetadata: boolean) => {
    const part: Part = includeMetadata
      ? {
          text,
          speechMetadata: {
            style: 'Warm, calm, articulate medical clinic receptionist on a phone call',
          },
        }
      : { text };

    return ttsClient.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [{ role: 'user', parts: [part] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });
  };

  let response;
  try {
    response = await runRequest(true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('speechMetadata')) {
      response = await runRequest(false);
    } else {
      throw err;
    }
  }

  const audioBase64 =
    response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!audioBase64) return null;

  return {
    audioBase64,
    mimeType: 'audio/wav',
    provider: 'Gemini 3.8 TTS',
  };
}

async function transcribeWithSarvam(wavBuffer: Buffer): Promise<string | null> {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) return null;

  const form = new FormData();
  const blob = new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' });
  form.append('file', blob, 'utterance.wav');
  form.append('model', 'saaras:v4');
  form.append('mode', 'transcribe');

  const response = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
    },
    body: form,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Sarvam STT error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as { transcript?: string };
  return data.transcript?.trim() || '';
}

async function transcribeWithGemini(
  _ai: GoogleGenAI,
  wavBuffer: Buffer
): Promise<string> {
  const sttClient = createGeminiClient('v1beta');
  if (!sttClient) return '';

  const contents = {
    parts: [
      {
        inlineData: {
          mimeType: 'audio/wav',
          data: wavBuffer.toString('base64'),
        },
      },
      {
        text: 'Transcribe the spoken audio accurately, preserving spoken phone digits clearly. Return only the transcription text without extra commentary. If there is no intelligible speech, return an empty string.',
      },
    ],
  };

  for (const model of ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
    try {
      const response = await sttClient.models.generateContent({
        model,
        contents,
      });
      return (response.text ?? '').trim();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('404') ||
        msg.includes('NOT_FOUND') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429');
      if (!isRetryable || model === 'gemini-3.1-flash-lite') {
        throw err;
      }
    }
  }

  return '';
}

export interface DashboardBroadcastEvent {
  type: 'appointments:changed' | 'transcript:update' | 'call:state' | 'call_logs:updated';
  payload: unknown;
}

export class VoiceCallSession {
  private ws: WebSocket;
  private broadcastDashboard: (evt: DashboardBroadcastEvent) => void;
  private ai: GoogleGenAI | null;
  private callId: string;
  private startedAt: string;
  private transcript: TranscriptEntry[] = [];
  private latencies: TurnLatencyMetric[] = [];
  private callerPhone: string | null = null;
  private outcome = 'Consultation inquiry';
  private turnId = 0;
  private activeTurnProcessing = false;
  private speaker = 'ritu';
  private sttProvider = 'Gemini 3.5 Transcribe';
  private ttsProvider = 'Gemini 3.8 TTS';

  // Deepgram live socket state
  private deepgramWs: WebSocket | null = null;
  private deepgramFinalBuffer: string[] = [];
  private pendingDeepgramChunks: Buffer[] = [];
  private utteranceFlushTimer: NodeJS.Timeout | null = null;
  private deepgramKeepAliveTimer: NodeJS.Timeout | null = null;
  private lastSpeechEndAtMs = 0;

  // Persistent Sarvam Bulbul v3 WebSocket TTS state
  private sarvamTtsWs: WebSocket | null = null;
  private sarvamTtsReady = false;
  private lastSarvamAudioAtMs = 0;
  private activeTtsTurn: {
    turnId: number;
    sttMs: number;
    llmStartMs: number;
    firstTtsSendAtMs: number;
    firstChunkEmitted: boolean;
    fullText: string | null;
    transcriptPushed: boolean;
    metric?: TurnLatencyMetric;
    fallbackTimer?: NodeJS.Timeout;
    fallbackUsed: boolean;
  } | null = null;

  // Fallback PCM buffer when Deepgram key is absent
  private pcmChunks: Buffer[] = [];

  // Gemini chat instance
  private chat: ReturnType<GoogleGenAI['chats']['create']> | null = null;
  private currentModel = 'gemini-3.1-flash-lite';
  private started = false;
  private closed = false;

  constructor(
    ws: WebSocket,
    broadcastDashboard: (evt: DashboardBroadcastEvent) => void
  ) {
    this.ws = ws;
    this.broadcastDashboard = broadcastDashboard;
    this.ai = createGeminiClient();
    this.callId = `CALL-${crypto.randomInt(10000, 99999)}`;
    this.startedAt = new Date().toISOString();
  }

  private createChatForModel(model: string, history?: Content[]) {
    return this.ai!.chats.create({
      model,
      history,
      config: {
        systemInstruction: buildSystemInstruction(),
        tools: [{ functionDeclarations: toolDeclarations }],
        ...(model === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
      },
    });
  }

  private sendClient(data: Record<string, unknown>): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  private pushTranscript(entry: TranscriptEntry): void {
    this.transcript.push(entry);
    this.sendClient({ type: 'transcript_entry', entry });
    this.broadcastDashboard({
      type: 'transcript:update',
      payload: { callId: this.callId, entry },
    });
  }

  private sendSarvamTtsConfig(ws: WebSocket): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'config',
        data: {
          target_language_code: 'en-IN',
          speaker: this.speaker,
          pace: 1.08,
          speech_sample_rate: '16000',
          output_audio_codec: 'wav',
        },
      })
    );
  }

  private connectSarvamTts(): void {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey || this.closed) return;

    if (this.sarvamTtsWs) {
      try {
        this.sarvamTtsWs.removeAllListeners();
        this.sarvamTtsWs.close();
      } catch {
        // Ignore close errors
      }
      this.sarvamTtsWs = null;
      this.sarvamTtsReady = false;
    }

    const ws = new WebSocket('wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v3', {
      headers: {
        'Api-Subscription-Key': apiKey,
      },
    });
    this.sarvamTtsWs = ws;

    ws.on('open', () => {
      if (this.closed || this.sarvamTtsWs !== ws) return;
      this.sendSarvamTtsConfig(ws);
      this.sarvamTtsReady = true;
    });

    const pingInterval = setInterval(() => {
      if (this.closed || this.sarvamTtsWs !== ws) {
        clearInterval(pingInterval);
        return;
      }
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.ping();
        } catch {
          // Ignore ping error
        }
      }
    }, 10000);

    ws.on('message', (rawMsg) => {
      if (this.closed || this.sarvamTtsWs !== ws) return;
      try {
        const parsed = JSON.parse(rawMsg.toString()) as {
          type?: string;
          data?: { audio?: string; message?: string };
        };
        if (parsed.type !== 'audio' || !parsed.data?.audio) return;
        this.lastSarvamAudioAtMs = performance.now();

        const ctx = this.activeTtsTurn;
        if (!ctx || ctx.turnId !== this.turnId || ctx.fallbackUsed) return;

        const rawBytes = Buffer.from(parsed.data.audio, 'base64');
        let pcmBytes: Buffer;
        if (rawBytes.length >= 44 && rawBytes.subarray(0, 4).toString('ascii') === 'RIFF') {
          pcmBytes = rawBytes.subarray(44);
        } else {
          pcmBytes = rawBytes;
        }
        if (pcmBytes.length < 64) return;

        const wavBuffer = pcm16ToWavBuffer(pcmBytes, 16000, 1);
        const isFirst = !ctx.firstChunkEmitted;

        if (isFirst) {
          ctx.firstChunkEmitted = true;
          if (ctx.fallbackTimer) {
            clearTimeout(ctx.fallbackTimer);
            ctx.fallbackTimer = undefined;
          }

          const now = performance.now();
          const totalTurnMs = Math.max(1, Math.round(now - ctx.llmStartMs));
          const ttsMs = Math.max(1, Math.round(now - ctx.firstTtsSendAtMs));
          const llmMs = Math.max(1, totalTurnMs - ttsMs);
          const metric: TurnLatencyMetric = {
            turnId: ctx.turnId,
            sttMs: ctx.sttMs,
            llmMs,
            ttsMs,
            ttfaMs: ctx.sttMs + totalTurnMs,
            timestamp: new Date().toISOString(),
          };
          ctx.metric = metric;
          this.latencies.push(metric);
          this.ttsProvider = 'Sarvam Bulbul v3';

          this.sendClient({ type: 'agent_state', state: 'speaking' });
          this.sendClient({ type: 'turn_latency', metric });

          if (ctx.fullText && !ctx.transcriptPushed) {
            ctx.transcriptPushed = true;
            this.pushTranscript({
              id: `tr-${Date.now()}-${crypto.randomInt(100, 999)}`,
              speaker: 'agent',
              text: ctx.fullText,
              timestamp: new Date().toISOString(),
              latency: metric,
            });
          }
        }

        this.sendClient({
          type: 'agent_audio',
          audioBase64: wavBuffer.toString('base64'),
          mimeType: 'audio/wav',
          provider: 'Sarvam Bulbul v3',
          turnId: ctx.turnId,
          isFirstChunk: isFirst,
        });
      } catch (err) {
        console.warn('Sarvam WS TTS frame error:', err);
      }
    });

    ws.on('error', (err) => {
      if (this.sarvamTtsWs === ws) {
        this.sarvamTtsReady = false;
        this.sarvamTtsWs = null;
      }
      console.warn('Sarvam WS TTS socket error:', err.message);
    });

    ws.on('close', () => {
      if (this.sarvamTtsWs === ws) {
        this.sarvamTtsReady = false;
        this.sarvamTtsWs = null;
      }
    });
  }

  public setSpeaker(speaker: string): void {
    if (speaker === 'ritu' || speaker === 'shubh') {
      this.speaker = speaker;
      if (this.sarvamTtsWs && this.sarvamTtsReady && this.sarvamTtsWs.readyState === WebSocket.OPEN) {
        this.sendSarvamTtsConfig(this.sarvamTtsWs);
      }
    }
  }

  public async start(options?: { speaker?: string }): Promise<void> {
    if (options?.speaker) {
      this.setSpeaker(options.speaker);
    }
    this.started = true;

    const caps = getPipelineCapabilities();
    if (!this.ai) {
      this.sendClient({
        type: 'error',
        message:
          'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
      });
      return;
    }

    this.sttProvider = caps.deepgram
      ? 'Deepgram Nova-3'
      : caps.sarvam
      ? 'Sarvam Saaras v4'
      : 'Gemini 3.5 Transcribe';

    this.ttsProvider = caps.sarvam ? 'Sarvam Bulbul v3' : 'Gemini 3.8 TTS';

    this.currentModel = 'gemini-3.1-flash-lite';
    this.chat = this.createChatForModel(this.currentModel);

    if (caps.deepgram) {
      this.connectDeepgramLive();
    }
    if (caps.sarvam) {
      this.connectSarvamTts();
    }

    this.sendClient({
      type: 'call_ready',
      callId: this.callId,
      providers: {
        stt: this.sttProvider,
        tts: this.ttsProvider,
        llm: 'Gemini 3.1 Flash Lite',
      },
    });

    this.broadcastDashboard({
      type: 'call:state',
      payload: { state: 'connected', callId: this.callId, startedAt: this.startedAt },
    });

    await this.emitAgentSpeech(GREETING_TEXT, ++this.turnId);
  }

  private handleDeepgramFailure(reason: string): void {
    console.warn('Deepgram live STT unavailable, switching fallback:', reason);
    if (this.deepgramKeepAliveTimer) {
      clearInterval(this.deepgramKeepAliveTimer);
      this.deepgramKeepAliveTimer = null;
    }
    this.deepgramWs = null;
    if (this.pendingDeepgramChunks.length > 0) {
      this.pcmChunks.push(...this.pendingDeepgramChunks);
      this.pendingDeepgramChunks = [];
    }
    this.sttProvider = process.env.SARVAM_API_KEY
      ? 'Sarvam Saaras v4'
      : 'Gemini 3.5 Transcribe';
    this.sendClient({
      type: 'provider_notice',
      stt: this.sttProvider,
      message: reason,
    });
  }

  private connectDeepgramLive(): void {
    const dgKey = process.env.DEEPGRAM_API_KEY;
    if (!dgKey) return;

    const dgUrl =
      'wss://api.deepgram.com/v1/listen?model=nova-3&language=en&smart_format=true&interim_results=true&endpointing=250&utterance_end_ms=700&encoding=linear16&sample_rate=16000';

    const dgSocket = new WebSocket(dgUrl, {
      headers: {
        Authorization: `Token ${dgKey}`,
      },
    });
    this.deepgramWs = dgSocket;

    dgSocket.on('open', () => {
      if (this.closed || this.deepgramWs !== dgSocket) return;
      if (this.pendingDeepgramChunks.length > 0) {
        for (const chunk of this.pendingDeepgramChunks) {
          dgSocket.send(chunk);
        }
        this.pendingDeepgramChunks = [];
      }
      if (this.deepgramKeepAliveTimer) {
        clearInterval(this.deepgramKeepAliveTimer);
      }
      this.deepgramKeepAliveTimer = setInterval(() => {
        if (this.deepgramWs && this.deepgramWs.readyState === WebSocket.OPEN) {
          this.deepgramWs.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 5000);
    });

    dgSocket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          is_final?: boolean;
          speech_final?: boolean;
          from_finalize?: boolean;
          channel?: { alternatives?: Array<{ transcript?: string }> };
        };

        if (msg.type === 'UtteranceEnd') {
          this.flushDeepgramBuffer();
          return;
        }

        const alt = msg.channel?.alternatives?.[0]?.transcript?.trim() || '';
        if (!alt) {
          if (msg.from_finalize) {
            this.flushDeepgramBuffer();
          }
          return;
        }

        if (!msg.is_final) {
          this.sendClient({ type: 'interim_transcript', text: alt });
        } else {
          this.deepgramFinalBuffer.push(alt);
          this.sendClient({
            type: 'interim_transcript',
            text: this.deepgramFinalBuffer.join(' '),
          });
          if (msg.speech_final || msg.from_finalize) {
            this.flushDeepgramBuffer();
          } else {
            if (this.utteranceFlushTimer) clearTimeout(this.utteranceFlushTimer);
            this.utteranceFlushTimer = setTimeout(() => {
              this.flushDeepgramBuffer();
            }, 320);
          }
        }
      } catch (err) {
        console.error('Deepgram parse error:', err);
      }
    });

    dgSocket.on('unexpected-response', (_req, res) => {
      this.handleDeepgramFailure(`Deepgram rejected handshake (${res.statusCode}).`);
    });

    dgSocket.on('error', (err) => {
      this.handleDeepgramFailure(err.message || 'Deepgram socket error');
    });

    dgSocket.on('close', () => {
      if (this.deepgramKeepAliveTimer) {
        clearInterval(this.deepgramKeepAliveTimer);
        this.deepgramKeepAliveTimer = null;
      }
      if (this.deepgramWs === dgSocket) {
        this.deepgramWs = null;
      }
    });
  }

  private flushDeepgramBuffer(): void {
    if (this.utteranceFlushTimer) {
      clearTimeout(this.utteranceFlushTimer);
      this.utteranceFlushTimer = null;
    }
    const text = this.deepgramFinalBuffer.join(' ').trim();
    this.deepgramFinalBuffer = [];
    if (text) {
      const sttMs =
        this.lastSpeechEndAtMs > 0
          ? Math.max(0, Math.round(performance.now() - this.lastSpeechEndAtMs))
          : 0;
      this.lastSpeechEndAtMs = 0;
      this.sendClient({ type: 'interim_transcript', text: '' });
      void this.handleCallerUtterance(text, sttMs);
    }
  }

  public handleSpeechStart(): void {
    if (this.closed || !this.started) return;
    // In fallback mode without live Deepgram, keep only a short ~0.4s pre-roll before speech onset
    if (!this.deepgramWs || this.deepgramWs.readyState !== WebSocket.OPEN) {
      const combined = Buffer.concat(this.pcmChunks);
      const maxPreRollBytes = 12800; // 0.4s at 16kHz 16-bit mono
      this.pcmChunks =
        combined.length > maxPreRollBytes
          ? [combined.subarray(combined.length - maxPreRollBytes)]
          : combined.length > 0
          ? [combined]
          : [];
    }
  }

  public handleAudioChunk(chunk: Buffer): void {
    if (this.closed || !this.started) return;
    if (this.deepgramWs) {
      if (this.deepgramWs.readyState === WebSocket.OPEN) {
        this.deepgramWs.send(chunk);
        return;
      }
      if (this.deepgramWs.readyState === WebSocket.CONNECTING) {
        this.pendingDeepgramChunks.push(chunk);
        return;
      }
    }

    this.pcmChunks.push(chunk);
    // Cap rolling fallback buffer to ~15 seconds (480,000 bytes)
    let totalBytes = 0;
    for (const b of this.pcmChunks) totalBytes += b.length;
    while (totalBytes > 480000 && this.pcmChunks.length > 1) {
      const removed = this.pcmChunks.shift()!;
      totalBytes -= removed.length;
    }
  }

  public async handleSpeechEnd(): Promise<void> {
    if (this.closed || !this.started) return;
    this.lastSpeechEndAtMs = performance.now();

    // When Deepgram live streaming is active, force an immediate flush via Finalize
    if (this.deepgramWs && this.deepgramWs.readyState === WebSocket.OPEN) {
      this.deepgramWs.send(JSON.stringify({ type: 'Finalize' }));
      return;
    }

    if (this.pcmChunks.length === 0) return;
    const combinedPcm = Buffer.concat(this.pcmChunks);
    this.pcmChunks = [];

    // Ignore tiny clicks < 0.25s at 16kHz 16-bit mono (8000 bytes)
    if (combinedPcm.length < 8000) return;

    const wavBuffer = pcm16ToWavBuffer(combinedPcm, 16000, 1);

    try {
      this.sendClient({ type: 'agent_state', state: 'transcribing' });
      const sttStart = performance.now();
      let text: string | null = null;

      if (process.env.SARVAM_API_KEY) {
        try {
          text = await transcribeWithSarvam(wavBuffer);
        } catch (sarvamErr) {
          console.warn('Sarvam STT failed, falling back to Gemini STT:', sarvamErr);
        }
      }

      if (text === null && this.ai) {
        text = await transcribeWithGemini(this.ai, wavBuffer);
      }

      const sttMs = Math.round(performance.now() - sttStart);

      if (text && text.trim()) {
        await this.handleCallerUtterance(text.trim(), sttMs);
      } else {
        this.sendClient({ type: 'agent_state', state: 'listening' });
      }
    } catch (err) {
      console.error('Speech transcription failed:', err);
      this.sendClient({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to transcribe audio.',
      });
      this.sendClient({ type: 'agent_state', state: 'listening' });
    }
  }

  public handleBargeIn(): void {
    this.turnId += 1;
    if (this.activeTtsTurn?.fallbackTimer) {
      clearTimeout(this.activeTtsTurn.fallbackTimer);
    }
    this.activeTtsTurn = null;
    this.sendClient({ type: 'stop_audio' });
    if (process.env.SARVAM_API_KEY && !this.closed) {
      this.connectSarvamTts();
    }
  }

  private executeClinicTool(
    toolName: string,
    args: Record<string, unknown>
  ): Record<string, unknown> {
    let toolResult: Record<string, unknown> = {};

    if (toolName === 'check_doctor_availability') {
      toolResult = checkDoctorAvailability({
        doctor_name: args.doctor_name as string | undefined,
        specialty: args.specialty as string | undefined,
        date: args.date as string | undefined,
      });
    } else if (toolName === 'book_appointment') {
      const booked = bookAppointment({
        phone_number: String(args.phone_number || ''),
        doctor_name: String(args.doctor_name || ''),
        date: String(args.date || ''),
        time: String(args.time || ''),
        patient_name: args.patient_name as string | undefined,
        reason: args.reason as string | undefined,
      });
      toolResult = booked as unknown as Record<string, unknown>;
      if (booked.success && booked.appointment) {
        this.callerPhone = booked.appointment.phoneNormalized;
        this.outcome = `Booked ${booked.appointment.doctorName} (${booked.appointment.time})`;
        this.sendClient({
          type: 'booking_card',
          action: 'booked',
          appointment: booked.appointment,
        });
        this.broadcastDashboard({
          type: 'appointments:changed',
          payload: {
            action: 'booked',
            appointment: booked.appointment,
          },
        });
      }
    } else if (toolName === 'cancel_appointment') {
      const cancelled = cancelAppointment({
        phone_number: String(args.phone_number || ''),
        appointment_id: args.appointment_id as string | undefined,
      });
      toolResult = cancelled as unknown as Record<string, unknown>;
      if (cancelled.success && cancelled.cancelledAppointment) {
        const apt = cancelled.cancelledAppointment as Appointment;
        this.callerPhone = apt.phoneNormalized;
        this.outcome = `Cancelled ${apt.id} (${apt.doctorName})`;
        this.sendClient({
          type: 'booking_card',
          action: 'cancelled',
          appointment: apt,
        });
        this.broadcastDashboard({
          type: 'appointments:changed',
          payload: {
            action: 'cancelled',
            appointment: apt,
          },
        });
      }
    } else if (toolName === 'lookup_caller_appointments') {
      const phoneStr = String(args.phone_number || '');
      const matches = findAppointmentsByPhone(phoneStr);
      if (normalizePhone(phoneStr).length >= 7) {
        this.callerPhone = normalizePhone(phoneStr);
      }
      toolResult = {
        found: matches.length > 0,
        appointments: matches,
      };
    }

    if (
      toolName === 'check_doctor_availability' ||
      toolName === 'book_appointment' ||
      toolName === 'cancel_appointment'
    ) {
      const toolEvent: ToolEvent = {
        id: `tool-${Date.now()}-${crypto.randomInt(100, 999)}`,
        name: toolName as ToolEvent['name'],
        args,
        result: toolResult,
        timestamp: new Date().toISOString(),
      };
      this.pushTranscript({
        id: toolEvent.id,
        speaker: 'tool',
        text:
          toolName === 'check_doctor_availability'
            ? 'Checked doctor availability'
            : toolName === 'book_appointment'
            ? 'Executed appointment booking'
            : 'Executed appointment cancellation',
        timestamp: toolEvent.timestamp,
        toolEvent,
      });
    }

    return toolResult;
  }

  private async runSarvamLlmTurn(): Promise<string> {
    const apiKey = process.env.SARVAM_API_KEY;
    if (!apiKey) {
      throw new Error('SARVAM_API_KEY not configured for LLM fallback.');
    }

    const openAiTools = [
      {
        type: 'function',
        function: {
          name: 'check_doctor_availability',
          description:
            'Returns available appointment slots for doctors at Dr.Connect, optionally filtered by doctor name, medical specialty, or date.',
          parameters: {
            type: 'object',
            properties: {
              doctor_name: { type: 'string' },
              specialty: { type: 'string' },
              date: { type: 'string', description: 'YYYY-MM-DD, today, or tomorrow' },
            },
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'book_appointment',
          description:
            'Books an available doctor appointment slot using the phone number spoken and confirmed by the caller.',
          parameters: {
            type: 'object',
            properties: {
              phone_number: { type: 'string' },
              doctor_name: { type: 'string' },
              date: { type: 'string' },
              time: { type: 'string' },
              patient_name: { type: 'string' },
              reason: { type: 'string' },
            },
            required: ['phone_number', 'doctor_name', 'date', 'time'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'cancel_appointment',
          description:
            'Cancels an existing confirmed appointment using the phone number spoken and confirmed by the caller.',
          parameters: {
            type: 'object',
            properties: {
              phone_number: { type: 'string' },
              appointment_id: { type: 'string' },
            },
            required: ['phone_number'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'lookup_caller_appointments',
          description:
            'Looks up existing confirmed appointments associated with a spoken phone number.',
          parameters: {
            type: 'object',
            properties: {
              phone_number: { type: 'string' },
            },
            required: ['phone_number'],
          },
        },
      },
    ];

    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: buildSystemInstruction() },
    ];
    for (const entry of this.transcript) {
      if (entry.speaker === 'caller') {
        messages.push({ role: 'user', content: entry.text });
      } else if (entry.speaker === 'agent') {
        messages.push({ role: 'assistant', content: entry.text });
      } else if (entry.speaker === 'tool' && entry.toolEvent) {
        messages.push({
          role: 'system',
          content: `Tool ${entry.toolEvent.name} was already executed with args ${JSON.stringify(entry.toolEvent.args)} and returned: ${JSON.stringify(entry.toolEvent.result)}. Use this result directly to answer the caller.`,
        });
      }
    }

    const errors: string[] = [];
    for (const sarvamModel of ['sarvam-105b-conversations', 'sarvam-105b']) {
      try {
        const convo = [...messages];
        for (let loop = 0; loop < 5; loop++) {
          const resp = await fetch('https://api.sarvam.ai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'api-subscription-key': apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: sarvamModel,
              messages: convo,
              tools: openAiTools,
              tool_choice: 'auto',
              temperature: 0.2,
              max_tokens: 2048,
            }),
          });

          if (!resp.ok) {
            const errTxt = await resp.text().catch(() => '');
            throw new Error(`Sarvam ${sarvamModel} (${resp.status}): ${errTxt.slice(0, 180)}`);
          }

          const data = (await resp.json()) as {
            choices?: Array<{
              finish_reason?: string;
              message?: {
                content?: string | null;
                reasoning_content?: string | null;
                tool_calls?: Array<{
                  id: string;
                  function: { name: string; arguments: string };
                }>;
              };
            }>;
          };

          const choice = data.choices?.[0];
          const msg = choice?.message;
          if (!msg) throw new Error(`Empty ${sarvamModel} response`);

          if (msg.tool_calls && msg.tool_calls.length > 0) {
            convo.push({
              role: 'assistant',
              content: msg.content || '',
              tool_calls: msg.tool_calls,
            });

            for (const tc of msg.tool_calls) {
              let parsedArgs: Record<string, unknown> = {};
              try {
                parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
              } catch {
                parsedArgs = {};
              }
              const toolResult = this.executeClinicTool(tc.function.name, parsedArgs);
              convo.push({
                role: 'tool',
                tool_call_id: tc.id,
                content: JSON.stringify(toolResult),
              });
            }
            continue;
          }

          const cleaned = cleanSpokenText(msg.content || '');
          if (cleaned) return cleaned;
          throw new Error(
            `Empty ${sarvamModel} response text (finish=${choice?.finish_reason || 'unknown'}, hasReasoning=${Boolean(msg.reasoning_content)})`
          );
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        errors.push(errMsg);
        console.warn(`Sarvam LLM ${sarvamModel} failed:`, errMsg);
      }
    }

    throw new Error(`LLM failover unavailable: ${errors.join(' | ')}`);
  }

  public async handleCallerUtterance(text: string, sttMs = 0): Promise<void> {
    if (this.closed || !this.chat || !this.ai) return;
    const cleanText = text.trim();
    if (!cleanText) return;

    const myTurn = ++this.turnId;
    const llmStart = performance.now();
    this.pushTranscript({
      id: `tr-${Date.now()}-${crypto.randomInt(100, 999)}`,
      speaker: 'caller',
      text: cleanText,
      timestamp: new Date().toISOString(),
    });

    // Capture spoken phone digits if clearly present
    const digitMatches = cleanText.replace(/[\s-]/g, '').match(/\d{10}/);
    if (digitMatches?.[0]) {
      this.callerPhone = digitMatches[0];
    }

    this.sendClient({ type: 'agent_state', state: 'thinking' });

    const isSarvamWsOpen = () =>
      Boolean(process.env.SARVAM_API_KEY) &&
      Boolean(this.sarvamTtsWs) &&
      this.sarvamTtsReady &&
      this.sarvamTtsWs!.readyState === WebSocket.OPEN;

    if (this.activeTtsTurn?.fallbackTimer) {
      clearTimeout(this.activeTtsTurn.fallbackTimer);
    }
    const hadRecentWsAudio =
      Boolean(this.activeTtsTurn) &&
      (!this.activeTtsTurn!.firstChunkEmitted ||
        performance.now() - this.lastSarvamAudioAtMs < 1500);
    this.activeTtsTurn = null;

    if (
      process.env.SARVAM_API_KEY &&
      (hadRecentWsAudio || !this.sarvamTtsWs || !isSarvamWsOpen())
    ) {
      this.connectSarvamTts();
    }

    let streamedToSarvam = false;
    let firstClausePending = true;
    const turnTtsHolder: {
      current: {
        turnId: number;
        sttMs: number;
        llmStartMs: number;
        firstTtsSendAtMs: number;
        firstChunkEmitted: boolean;
        fullText: string | null;
        transcriptPushed: boolean;
        metric?: TurnLatencyMetric;
        fallbackTimer?: NodeJS.Timeout;
        fallbackUsed: boolean;
      } | null;
    } = { current: null };

    const dispatchWsClause = (clause: string) => {
      const cleanedClause = cleanSpokenText(clause);
      if (!cleanedClause || myTurn !== this.turnId || this.closed) return;
      if (!this.sarvamTtsWs || this.sarvamTtsWs.readyState !== WebSocket.OPEN) return;

      if (!turnTtsHolder.current) {
        turnTtsHolder.current = {
          turnId: myTurn,
          sttMs,
          llmStartMs: llmStart,
          firstTtsSendAtMs: performance.now(),
          firstChunkEmitted: false,
          fullText: null,
          transcriptPushed: false,
          fallbackUsed: false,
        };
        this.activeTtsTurn = turnTtsHolder.current;
      }

      streamedToSarvam = true;
      this.sarvamTtsWs.send(
        JSON.stringify({ type: 'text', data: { text: cleanedClause } })
      );
      this.sarvamTtsWs.send(JSON.stringify({ type: 'flush' }));
    };

    try {
      this.activeTurnProcessing = true;

      const streamModelRound = async (
        message: string | Part[],
        allowTtsStream: boolean
      ): Promise<{
        text: string;
        functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
      }> => {
        const modelName = 'gemini-3.1-flash-lite';
        if (isModelCoolingDown(modelName)) {
          throw new Error('gemini-3.1-flash-lite in cooldown');
        }
        if (this.currentModel !== modelName) {
          const priorHistory = this.chat?.getHistory() || [];
          this.currentModel = modelName;
          this.chat = this.createChatForModel(modelName, priorHistory);
        }

        try {
          return await withTimeout(
            (async () => {
              const stream = await this.chat!.sendMessageStream({ message });
              let rawAccum = '';
              let clauseCursor = 0;
              let emittedAnyClause = false;
              const collectedFunctionCalls: Array<{
                id?: string;
                name?: string;
                args?: Record<string, unknown>;
              }> = [];

              for await (const chunk of stream) {
                if (myTurn !== this.turnId || this.closed) break;

                if (chunk.functionCalls && chunk.functionCalls.length > 0) {
                  for (const fc of chunk.functionCalls) {
                    collectedFunctionCalls.push({
                      id: fc.id,
                      name: fc.name,
                      args: (fc.args || {}) as Record<string, unknown>,
                    });
                  }
                }

                if (chunk.text) {
                  rawAccum += chunk.text;
                  if (
                    allowTtsStream &&
                    isSarvamWsOpen() &&
                    collectedFunctionCalls.length === 0 &&
                    !rawAccum.includes('<think>')
                  ) {
                    const cleanedSoFar = cleanSpokenText(rawAccum);
                    const pending = cleanedSoFar.slice(clauseCursor);
                    const ready = extractReadyClause(pending, firstClausePending);
                    if (ready) {
                      firstClausePending = false;
                      emittedAnyClause = true;
                      clauseCursor = cleanedSoFar.length - ready.remainder.length;
                      dispatchWsClause(ready.clause);
                    }
                  }
                }
              }

              const finalText = cleanSpokenText(rawAccum);
              if (
                allowTtsStream &&
                isSarvamWsOpen() &&
                collectedFunctionCalls.length === 0 &&
                (emittedAnyClause || finalText.length > 0)
              ) {
                const tail = finalText.slice(clauseCursor).trim();
                if (tail) {
                  dispatchWsClause(tail);
                }
              }

              return { text: finalText, functionCalls: collectedFunctionCalls };
            })(),
            4500,
            modelName
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`Gemini ${modelName} failed:`, msg.slice(0, 180));
          if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
            modelCooldownUntil.set(modelName, Date.now() + 60 * 1000);
          } else if (
            msg.includes('503') ||
            msg.includes('UNAVAILABLE') ||
            msg.includes('timed out')
          ) {
            modelCooldownUntil.set(modelName, Date.now() + 15 * 1000);
          }
          throw err;
        }
      };

      let replyText = '';
      try {
        const round = await streamModelRound(cleanText, true);
        if (round.functionCalls.length > 0) {
          const executedCalls: Array<{ name: string; result: Record<string, unknown> }> = [];
          const functionResponseParts: Part[] = [];
          for (const call of round.functionCalls) {
            const toolName = call.name || '';
            const args = (call.args || {}) as Record<string, unknown>;
            const toolResult = this.executeClinicTool(toolName, args);
            executedCalls.push({ name: toolName, result: toolResult });
            functionResponseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: toolName,
                response: toolResult,
              },
            });
          }

          const directSpoken = formatToolSpokenReply(executedCalls);
          if (directSpoken && isSarvamWsOpen()) {
            const { first, rest } = splitFirstSentence(directSpoken);
            dispatchWsClause(first);
            if (rest) dispatchWsClause(rest);
            replyText = directSpoken;
            const priorHistory = this.chat?.getHistory() || [];
            this.chat = this.createChatForModel(this.currentModel, [
              ...priorHistory,
              { role: 'user', parts: functionResponseParts },
              { role: 'model', parts: [{ text: directSpoken }] },
            ]);
          } else {
            let followRound = await streamModelRound(functionResponseParts, true);
            let safetyLoop = 1;
            while (followRound.functionCalls.length > 0 && safetyLoop < 5) {
              safetyLoop += 1;
              const nextParts: Part[] = [];
              for (const call of followRound.functionCalls) {
                const toolName = call.name || '';
                const args = (call.args || {}) as Record<string, unknown>;
                const toolResult = this.executeClinicTool(toolName, args);
                nextParts.push({
                  functionResponse: {
                    ...(call.id ? { id: call.id } : {}),
                    name: toolName,
                    response: toolResult,
                  },
                });
              }
              followRound = await streamModelRound(nextParts, true);
            }
            replyText = followRound.text;
          }
        } else {
          replyText = round.text;
        }
      } catch (geminiErr) {
        if (process.env.SARVAM_API_KEY) {
          console.warn(
            'Gemini unavailable, switching to Sarvam LLM fallback:',
            geminiErr instanceof Error ? geminiErr.message.slice(0, 140) : geminiErr
          );
          replyText = await this.runSarvamLlmTurn();
          streamedToSarvam = false;
        } else {
          throw geminiErr;
        }
      }

      if (myTurn !== this.turnId || this.closed) return;

      if (!replyText) {
        this.sendClient({ type: 'agent_state', state: 'listening' });
        return;
      }

      if (streamedToSarvam && turnTtsHolder.current && turnTtsHolder.current.turnId === myTurn) {
        const ctx = turnTtsHolder.current;
        ctx.fullText = replyText;

        if (ctx.firstChunkEmitted && !ctx.transcriptPushed) {
          ctx.transcriptPushed = true;
          this.pushTranscript({
            id: `tr-${Date.now()}-${crypto.randomInt(100, 999)}`,
            speaker: 'agent',
            text: replyText,
            timestamp: new Date().toISOString(),
            ...(ctx.metric ? { latency: ctx.metric } : {}),
          });
        } else if (!ctx.firstChunkEmitted) {
          // Arm a quick safety fallback if WS TTS stalls before emitting first chunk
          ctx.fallbackTimer = setTimeout(() => {
            if (
              !this.closed &&
              myTurn === this.turnId &&
              this.activeTtsTurn === ctx &&
              !ctx.firstChunkEmitted &&
              !ctx.fallbackUsed
            ) {
              ctx.fallbackUsed = true;
              console.warn('Sarvam WS TTS timed out, falling back to REST TTS');
              this.connectSarvamTts();
              const llmElapsed = Math.round(performance.now() - llmStart);
              void this.emitAgentSpeech(replyText, myTurn, { sttMs, llmMs: llmElapsed });
            }
          }, 1800);
        }
      } else {
        const llmMs = Math.round(performance.now() - llmStart);
        await this.emitAgentSpeech(replyText, myTurn, { sttMs, llmMs });
      }
    } catch (err) {
      console.error('LLM turn error:', err);
      this.sendClient({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Assistant failed to process request.',
      });
      this.sendClient({ type: 'agent_state', state: 'listening' });
    } finally {
      this.activeTurnProcessing = false;
    }
  }

  private async synthesizeSentence(
    text: string,
    isGreeting = false
  ): Promise<{ audioBase64: string; mimeType: string; provider: string } | null> {
    const cacheKey = `${process.env.SARVAM_API_KEY ? this.speaker : 'gemini-kore'}:${text}`;
    if (isGreeting) {
      const cached = greetingAudioCache.get(cacheKey);
      if (cached) return cached;
    }

    let synthesized: {
      audioBase64: string;
      mimeType: string;
      provider: string;
    } | null = null;

    if (process.env.SARVAM_API_KEY) {
      try {
        synthesized = await synthesizeWithSarvam(text, this.speaker);
      } catch (sarvamErr) {
        console.warn('Sarvam TTS failed, falling back to Gemini TTS:', sarvamErr);
      }
    }

    if (!synthesized && this.ai) {
      synthesized = await synthesizeWithGemini(this.ai, text);
    }

    if (isGreeting && synthesized) {
      greetingAudioCache.set(cacheKey, synthesized);
    }

    return synthesized;
  }

  private async emitAgentSpeech(
    text: string,
    myTurn: number,
    timing?: { sttMs: number; llmMs: number }
  ): Promise<void> {
    if (this.closed || myTurn !== this.turnId) return;

    const isGreeting = myTurn === 1 && !timing;
    const { first, rest } = isGreeting ? { first: text, rest: '' } : splitFirstSentence(text);

    this.sendClient({ type: 'agent_state', state: 'speaking' });

    const ttsStart = performance.now();

    try {
      const firstPromise = this.synthesizeSentence(first, isGreeting);
      const restPromise = rest ? this.synthesizeSentence(rest, false) : Promise.resolve(null);

      const firstSynth = await firstPromise;
      if (myTurn !== this.turnId || this.closed) return;

      const ttsMs = Math.round(performance.now() - ttsStart);
      let metric: TurnLatencyMetric | undefined;

      if (timing) {
        metric = {
          turnId: myTurn,
          sttMs: timing.sttMs,
          llmMs: timing.llmMs,
          ttsMs,
          ttfaMs: timing.sttMs + timing.llmMs + ttsMs,
          timestamp: new Date().toISOString(),
        };
        this.latencies.push(metric);
        this.sendClient({ type: 'turn_latency', metric });
      }

      this.pushTranscript({
        id: `tr-${Date.now()}-${crypto.randomInt(100, 999)}`,
        speaker: 'agent',
        text,
        timestamp: new Date().toISOString(),
        ...(metric ? { latency: metric } : {}),
      });

      if (firstSynth) {
        this.ttsProvider = firstSynth.provider;
        this.sendClient({
          type: 'agent_audio',
          audioBase64: firstSynth.audioBase64,
          mimeType: firstSynth.mimeType,
          provider: firstSynth.provider,
          turnId: myTurn,
          isFirstChunk: true,
        });
      } else {
        this.sendClient({ type: 'agent_state', state: 'listening' });
        return;
      }

      if (rest) {
        const restSynth = await restPromise;
        if (myTurn !== this.turnId || this.closed) return;
        if (restSynth) {
          this.sendClient({
            type: 'agent_audio',
            audioBase64: restSynth.audioBase64,
            mimeType: restSynth.mimeType,
            provider: restSynth.provider,
            turnId: myTurn,
            isFirstChunk: false,
          });
        }
      }
    } catch (err) {
      console.error('TTS error:', err);
      this.pushTranscript({
        id: `tr-${Date.now()}-${crypto.randomInt(100, 999)}`,
        speaker: 'agent',
        text,
        timestamp: new Date().toISOString(),
      });
      this.sendClient({ type: 'agent_state', state: 'listening' });
    }
  }

  public end(): void {
    if (this.closed) return;
    this.closed = true;

    if (this.activeTtsTurn?.fallbackTimer) {
      clearTimeout(this.activeTtsTurn.fallbackTimer);
    }
    this.activeTtsTurn = null;

    if (this.sarvamTtsWs) {
      try {
        this.sarvamTtsWs.removeAllListeners();
        this.sarvamTtsWs.close();
      } catch {
        // Ignore close errors
      }
      this.sarvamTtsWs = null;
    }

    if (this.deepgramKeepAliveTimer) {
      clearInterval(this.deepgramKeepAliveTimer);
      this.deepgramKeepAliveTimer = null;
    }
    if (this.utteranceFlushTimer) {
      clearTimeout(this.utteranceFlushTimer);
      this.utteranceFlushTimer = null;
    }
    if (this.deepgramWs) {
      try {
        if (this.deepgramWs.readyState === WebSocket.OPEN) {
          this.deepgramWs.send(JSON.stringify({ type: 'CloseStream' }));
        }
        this.deepgramWs.close();
      } catch {
        // Ignore close errors
      }
      this.deepgramWs = null;
    }

    const endedAt = new Date().toISOString();
    const durationSeconds = Math.max(
      1,
      Math.round((new Date(endedAt).getTime() - new Date(this.startedAt).getTime()) / 1000)
    );

    if (this.transcript.length > 0) {
      const avgTtfaMs =
        this.latencies.length > 0
          ? Math.round(
              this.latencies.reduce((sum, m) => sum + m.ttfaMs, 0) / this.latencies.length
            )
          : null;
      const log: CallLog = {
        id: this.callId,
        startedAt: this.startedAt,
        endedAt,
        durationSeconds,
        callerPhone: this.callerPhone,
        sttProvider: this.sttProvider,
        ttsProvider: this.ttsProvider,
        outcome: this.outcome,
        transcript: this.transcript,
        latencies: this.latencies,
        avgTtfaMs,
      };
      saveCallLog(log);
      this.broadcastDashboard({
        type: 'call_logs:updated',
        payload: log,
      });
    }

    this.broadcastDashboard({
      type: 'call:state',
      payload: { state: 'ended', callId: this.callId },
    });
  }
}
