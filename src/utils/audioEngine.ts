// Client-side Web Audio API engine for continuous 16kHz PCM streaming, noise-immune barge-in, queued sentence playback, and ring/waiting/hangup tones

export interface AudioEngineCallbacks {
  onAudioLevel: (level: number, source: 'mic' | 'agent' | 'idle') => void;
  onPcmChunk: (pcm16: ArrayBuffer) => void;
  onSpeechStart: () => void;
  onSpeechEnd: () => void;
  onAgentPlaybackEnd: () => void;
  onMicError: (message: string) => void;
}

export class VoiceAudioEngine {
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private silentGain: GainNode | null = null;

  private scheduledSources = new Set<AudioBufferSourceNode>();
  private decodeChain: Promise<void> = Promise.resolve();
  private pendingDecodeCount = 0;
  private playbackGeneration = 0;
  private nextScheduleTime = 0;
  private agentAnalyser: AnalyserNode | null = null;
  private agentAnimFrame: number | null = null;

  private ringInterval: number | null = null;
  private thinkingInterval: number | null = null;
  private muted = false;
  private destroyed = false;

  // Low-latency VAD state
  private speaking = false;
  private speechCandidateStartMs = 0;
  private silenceStartMs = 0;
  private readonly speechStartThreshold = 0.010;
  private readonly speechMinOnsetMs = 110;
  private readonly silenceDurationMs = 480;

  // Barge-in state (ignores short clicks/echo; requires sustained speech >= 560ms)
  private playbackStartedAtMs = 0;
  private bargeInStartMs = 0;
  private bargeInLastLoudMs = 0;
  private readonly bargeInGraceAfterStartMs = 300;
  private readonly bargeInOnsetThreshold = 0.068;
  private readonly bargeInSustainThreshold = 0.042;
  private readonly bargeInGapToleranceMs = 95;
  private readonly bargeInMinContinuousMs = 560;

  private callbacks: AudioEngineCallbacks;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  private ensureAgentAnalyser(ctx: AudioContext): AnalyserNode {
    if (!this.agentAnalyser) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.connect(ctx.destination);
      this.agentAnalyser = analyser;
    }
    return this.agentAnalyser;
  }

  private startAgentMeter(): void {
    if (this.agentAnimFrame !== null || !this.agentAnalyser) return;
    const analyser = this.agentAnalyser;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (this.destroyed || this.scheduledSources.size === 0 || !this.agentAnalyser) {
        this.agentAnimFrame = null;
        return;
      }
      analyser.getByteTimeDomainData(dataArray);
      let sumSq = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const v = (dataArray[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / dataArray.length);
      this.callbacks.onAudioLevel(Math.min(1, rms * 4.5), 'agent');
      this.agentAnimFrame = requestAnimationFrame(tick);
    };
    this.agentAnimFrame = requestAnimationFrame(tick);
  }

  public startRingback(): void {
    this.stopRingback();
    void this.ensureContext()
      .then((ctx) => {
        if (this.destroyed) return;
        const playBurst = () => {
          if (this.destroyed) return;
          const now = ctx.currentTime;
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const gain = ctx.createGain();
          osc1.type = 'sine';
          osc2.type = 'sine';
          osc1.frequency.value = 440;
          osc2.frequency.value = 480;
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.04, now + 0.05);
          gain.gain.setValueAtTime(0.04, now + 0.65);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(ctx.destination);
          osc1.start(now);
          osc2.start(now);
          osc1.stop(now + 0.82);
          osc2.stop(now + 0.82);
        };
        playBurst();
        this.ringInterval = window.setInterval(playBurst, 1900);
      })
      .catch(() => {
        // Ignore autoplay blocks
      });
  }

  public stopRingback(): void {
    if (this.ringInterval !== null) {
      window.clearInterval(this.ringInterval);
      this.ringInterval = null;
    }
  }

  public startThinkingTone(): void {
    if (this.thinkingInterval !== null || this.destroyed) return;
    void this.ensureContext()
      .then((ctx) => {
        if (this.destroyed) return;
        const playSoftPulse = () => {
          if (this.destroyed) return;
          const now = ctx.currentTime;
          const notes = [
            { freq: 587.33, offset: 0 },
            { freq: 783.99, offset: 0.1 },
          ];
          for (const n of notes) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(n.freq, now + n.offset);
            gain.gain.setValueAtTime(0.0001, now + n.offset);
            gain.gain.exponentialRampToValueAtTime(0.015, now + n.offset + 0.025);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + 0.22);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + n.offset);
            osc.stop(now + n.offset + 0.23);
          }
        };
        playSoftPulse();
        this.thinkingInterval = window.setInterval(playSoftPulse, 1650);
      })
      .catch(() => {
        // Ignore
      });
  }

  public stopThinkingTone(): void {
    if (this.thinkingInterval !== null) {
      window.clearInterval(this.thinkingInterval);
      this.thinkingInterval = null;
    }
  }

  public playHangupTone(): void {
    void this.ensureContext()
      .then((ctx) => {
        if (this.destroyed) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.18);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.24);
      })
      .catch(() => {
        // Ignore
      });
  }

  public async startMicrophone(): Promise<boolean> {
    try {
      const ctx = await this.ensureContext();
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.processor = ctx.createScriptProcessor(2048, 1, 1);
      this.silentGain = ctx.createGain();
      this.silentGain.gain.value = 0;

      const inputSampleRate = ctx.sampleRate;
      const targetSampleRate = 16000;

      this.processor.onaudioprocess = (event) => {
        if (this.destroyed || this.muted) {
          if (this.scheduledSources.size === 0) {
            this.callbacks.onAudioLevel(0, 'idle');
          }
          return;
        }

        const inputData = event.inputBuffer.getChannelData(0);

        let sumSq = 0;
        for (let i = 0; i < inputData.length; i++) {
          sumSq += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sumSq / inputData.length);
        const normalizedLevel = Math.min(1, rms * 8.5);
        const now = performance.now();

        if (this.scheduledSources.size > 0 || this.pendingDecodeCount > 0) {
          if (now - this.playbackStartedAtMs < this.bargeInGraceAfterStartMs) {
            this.bargeInStartMs = 0;
            this.bargeInLastLoudMs = 0;
            return;
          }

          if (this.bargeInStartMs === 0) {
            if (rms >= this.bargeInOnsetThreshold) {
              this.bargeInStartMs = now;
              this.bargeInLastLoudMs = now;
            }
          } else {
            if (rms >= this.bargeInSustainThreshold) {
              this.bargeInLastLoudMs = now;
              if (now - this.bargeInStartMs >= this.bargeInMinContinuousMs) {
                this.bargeInStartMs = 0;
                this.bargeInLastLoudMs = 0;
                this.speaking = true;
                this.silenceStartMs = 0;
                this.callbacks.onSpeechStart();
              }
            } else if (now - this.bargeInLastLoudMs > this.bargeInGapToleranceMs) {
              this.bargeInStartMs = 0;
              this.bargeInLastLoudMs = 0;
            }
          }
          return;
        }

        const downsampled = this.downsampleToInt16(
          inputData,
          inputSampleRate,
          targetSampleRate
        );
        this.callbacks.onPcmChunk(downsampled.buffer as ArrayBuffer);

        this.callbacks.onAudioLevel(
          normalizedLevel,
          rms > this.speechStartThreshold ? 'mic' : 'idle'
        );

        if (rms > this.speechStartThreshold) {
          this.silenceStartMs = 0;
          if (!this.speaking) {
            if (this.speechCandidateStartMs === 0) {
              this.speechCandidateStartMs = now;
            } else if (now - this.speechCandidateStartMs >= this.speechMinOnsetMs) {
              this.speaking = true;
              this.speechCandidateStartMs = 0;
              this.callbacks.onSpeechStart();
            }
          }
        } else {
          this.speechCandidateStartMs = 0;
          if (this.speaking) {
            if (this.silenceStartMs === 0) {
              this.silenceStartMs = now;
            } else if (now - this.silenceStartMs >= this.silenceDurationMs) {
              this.speaking = false;
              this.silenceStartMs = 0;
              this.callbacks.onSpeechEnd();
            }
          }
        }
      };

      this.micSource.connect(this.processor);
      this.processor.connect(this.silentGain);
      this.silentGain.connect(ctx.destination);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone access was denied or unavailable.';
      this.callbacks.onMicError(msg);
      return false;
    }
  }

  private downsampleToInt16(
    float32Array: Float32Array,
    inputRate: number,
    outputRate: number
  ): Int16Array {
    if (inputRate === outputRate) {
      const out = new Int16Array(float32Array.length);
      for (let i = 0; i < float32Array.length; i++) {
        const s = Math.max(-1, Math.min(1, float32Array[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return out;
    }

    const ratio = inputRate / outputRate;
    const newLength = Math.round(float32Array.length / ratio);
    const result = new Int16Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < float32Array.length; i++) {
        accum += float32Array[i];
        count++;
      }
      const sample = count > 0 ? accum / count : 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return result;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.speaking) {
      this.speaking = false;
      this.speechCandidateStartMs = 0;
      this.callbacks.onSpeechEnd();
    }
  }

  public async playBase64Audio(base64: string, isFirstChunk = true): Promise<void> {
    this.stopThinkingTone();

    if (isFirstChunk) {
      this.stopAgentPlayback(false);
      this.speaking = false;
      this.speechCandidateStartMs = 0;
      this.silenceStartMs = 0;
      this.bargeInStartMs = 0;
      this.bargeInLastLoudMs = 0;
    }

    const generation = this.playbackGeneration;
    this.pendingDecodeCount += 1;

    this.decodeChain = this.decodeChain.then(async () => {
      try {
        if (this.destroyed || generation !== this.playbackGeneration) return;

        const ctx = await this.ensureContext();
        if (this.destroyed || generation !== this.playbackGeneration) return;

        const binaryStr = atob(base64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (this.destroyed || generation !== this.playbackGeneration) return;

        const analyser = this.ensureAgentAnalyser(ctx);
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(analyser);

        const startAt = Math.max(ctx.currentTime + 0.012, this.nextScheduleTime);
        this.nextScheduleTime = startAt + audioBuffer.duration;

        if (this.playbackStartedAtMs === 0) {
          this.playbackStartedAtMs = performance.now();
        }

        this.scheduledSources.add(source);
        this.startAgentMeter();

        source.onended = () => {
          this.scheduledSources.delete(source);
          if (
            !this.destroyed &&
            generation === this.playbackGeneration &&
            this.scheduledSources.size === 0 &&
            this.pendingDecodeCount === 0
          ) {
            this.nextScheduleTime = 0;
            this.playbackStartedAtMs = 0;
            if (this.agentAnimFrame !== null) {
              cancelAnimationFrame(this.agentAnimFrame);
              this.agentAnimFrame = null;
            }
            this.callbacks.onAudioLevel(0, 'idle');
            this.callbacks.onAgentPlaybackEnd();
          }
        };

        source.start(startAt);
      } catch (err) {
        console.error('Audio playback failed:', err);
      } finally {
        this.pendingDecodeCount = Math.max(0, this.pendingDecodeCount - 1);
        if (
          !this.destroyed &&
          generation === this.playbackGeneration &&
          this.scheduledSources.size === 0 &&
          this.pendingDecodeCount === 0
        ) {
          this.nextScheduleTime = 0;
          this.playbackStartedAtMs = 0;
          this.callbacks.onAudioLevel(0, 'idle');
          this.callbacks.onAgentPlaybackEnd();
        }
      }
    });

    await this.decodeChain;
  }

  public stopAgentPlayback(notifyEnd = true): void {
    this.playbackGeneration += 1;
    this.pendingDecodeCount = 0;
    this.nextScheduleTime = 0;
    this.playbackStartedAtMs = 0;

    if (this.agentAnimFrame !== null) {
      cancelAnimationFrame(this.agentAnimFrame);
      this.agentAnimFrame = null;
    }
    for (const source of this.scheduledSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already stopped
      }
    }
    this.scheduledSources.clear();
    this.bargeInStartMs = 0;
    this.bargeInLastLoudMs = 0;
    this.callbacks.onAudioLevel(0, 'idle');
    if (notifyEnd) {
      this.callbacks.onAgentPlaybackEnd();
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.stopRingback();
    this.stopThinkingTone();
    this.stopAgentPlayback(false);

    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
