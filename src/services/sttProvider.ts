import { SupportedLanguage } from '../types/recovery.ts';
import { getBcp47ForLang, getLanguageConfig } from '../data/languages.ts';
import { recoveryApi } from './api.ts';

export type SttProviderName = 'web_speech_api' | 'gemini_audio_fallback' | 'wispr_flow_adapter';

export interface CapturedAudioMeta {
  blob: Blob;
  mimeType: string;
  base64: string;
  dataUrl: string;
}

export interface SttCallbacks {
  onInterimTranscript: (text: string) => void;
  onFinalTranscript: (
    text: string,
    provider: SttProviderName,
    capturedAudio?: CapturedAudioMeta
  ) => void;
  onAudioLevel?: (level: number) => void;
  onStatusChange?: (status: 'listening' | 'transcribing' | 'stopped') => void;
  onError: (
    code: 'not_supported' | 'permission_denied' | 'no_speech' | 'network' | 'unknown',
    message: string
  ) => void;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionResultEvent) => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: {
        transcript: string;
        confidence: number;
      };
    };
  };
}

export interface SilenceMonitorOptions {
  stream: MediaStream | null;
  audioContext?: AudioContext | null;
  silenceAfterSpeechMs?: number;
  initialNoSpeechMs?: number;
  onAudioLevel?: (level: number) => void;
  onSpeechDetected?: () => void;
  onSilenceTimeout: (hadSpeech: boolean) => void;
}

export interface SilenceMonitorHandle {
  markSpeechActivity: () => void;
  markSpeechEndedHint: () => void;
  setPaused: (paused: boolean) => void;
  hasDetectedSpeech: () => boolean;
  isVadActive: () => boolean;
  stop: () => void;
}

export function createAudioContextForGesture(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    const ctx = new AudioCtx();
    void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

export function createSilenceMonitor(options: SilenceMonitorOptions): SilenceMonitorHandle {
  const silenceAfterSpeechMs = options.silenceAfterSpeechMs ?? 1500;
  const initialNoSpeechMs = options.initialNoSpeechMs ?? 5000;

  let stopped = false;
  let paused = false;
  let hasSpoken = false;
  let speechEndedHintAt: number | null = null;
  let startedAt = Date.now();
  let lastSpeechAt = Date.now();
  let noiseFloor = 0.008;
  let peakSpeechRms = 0;
  let consecutiveSpeechFrames = 0;
  let sampleCount = 0;
  let sawRunningAudio = false;
  const rmsHistory: number[] = [];

  let audioCtx: AudioContext | null = options.audioContext ?? null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;

  if (options.stream && typeof window !== 'undefined') {
    if (!audioCtx) {
      audioCtx = createAudioContextForGesture();
    }
    if (audioCtx) {
      try {
        void audioCtx.resume().catch(() => {});
        sourceNode = audioCtx.createMediaStreamSource(options.stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.15;
        sourceNode.connect(analyser);
      } catch {
        analyser = null;
      }
    }
  }

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    try {
      sourceNode?.disconnect();
    } catch {
      // ignore
    }
    sourceNode = null;
    analyser = null;
    if (audioCtx) {
      try {
        if (audioCtx.state !== 'closed') {
          void audioCtx.close().catch(() => {});
        }
      } catch {
        // ignore
      }
      audioCtx = null;
    }
  };

  let intervalId: number | null = window.setInterval(() => {
    if (stopped || paused) return;
    const now = Date.now();

    if (analyser && audioCtx) {
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      if (audioCtx.state === 'running') {
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = (data[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / data.length);
        sampleCount += 1;
        if (rms > 0.0001 || sampleCount >= 5) {
          sawRunningAudio = true;
        }
        options.onAudioLevel?.(Math.min(1, rms * 5));

        rmsHistory.push(rms);
        if (rmsHistory.length > 20) rmsHistory.shift();

        // Warm up baseline noise floor during first ~300ms so fan/AC noise does not look like speech
        if (sampleCount <= 3) {
          noiseFloor = Math.min(...rmsHistory);
        } else {
          if (rmsHistory.length >= 6) {
            const sorted = [...rmsHistory].sort((a, b) => a - b);
            const p20 = sorted[Math.floor(sorted.length * 0.2)];
            noiseFloor =
              p20 < noiseFloor
                ? noiseFloor * 0.72 + p20 * 0.28
                : noiseFloor * 0.88 + p20 * 0.12;
          }

          peakSpeechRms = Math.max(rms, peakSpeechRms * 0.992);

          // Combine adaptive noise floor with peak-relative floor to resist browser AGC drift after speech
          const baseThreshold = Math.max(
            0.022,
            Math.min(0.09, Math.max(noiseFloor * 2.1 + 0.012, peakSpeechRms * 0.28))
          );
          const speechThreshold =
            speechEndedHintAt !== null
              ? Math.max(baseThreshold, noiseFloor * 2.5 + 0.015, 0.035)
              : baseThreshold;

          if (rms >= speechThreshold) {
            consecutiveSpeechFrames += 1;
            if (hasSpoken || consecutiveSpeechFrames >= 2) {
              if (!hasSpoken) {
                hasSpoken = true;
                options.onSpeechDetected?.();
              }
              speechEndedHintAt = null;
              lastSpeechAt = now;
            }
          } else {
            consecutiveSpeechFrames = 0;
          }
        }
      }
    }

    if (hasSpoken) {
      const silenceElapsed = now - lastSpeechAt;
      const hintElapsed = speechEndedHintAt !== null ? now - speechEndedHintAt : 0;
      if (
        silenceElapsed >= silenceAfterSpeechMs ||
        (speechEndedHintAt !== null && hintElapsed >= 900 && silenceElapsed >= 900)
      ) {
        cleanup();
        options.onSilenceTimeout(true);
      }
    } else if (now - startedAt >= initialNoSpeechMs) {
      if (!analyser || sawRunningAudio || now - startedAt >= initialNoSpeechMs + 1500) {
        cleanup();
        options.onSilenceTimeout(false);
      }
    }
  }, 100);

  return {
    markSpeechActivity: () => {
      if (stopped || paused) return;
      if (!hasSpoken) {
        hasSpoken = true;
        options.onSpeechDetected?.();
      }
      speechEndedHintAt = null;
      lastSpeechAt = Date.now();
    },
    markSpeechEndedHint: () => {
      if (stopped || paused) return;
      if (hasSpoken && speechEndedHintAt === null) {
        speechEndedHintAt = Date.now();
      }
    },
    setPaused: (nextPaused: boolean) => {
      paused = nextPaused;
      if (!nextPaused) {
        const now = Date.now();
        startedAt = now;
        lastSpeechAt = now;
        speechEndedHintAt = null;
        consecutiveSpeechFrames = 0;
      }
    },
    hasDetectedSpeech: () => hasSpoken,
    isVadActive: () => Boolean(analyser && sawRunningAudio),
    stop: cleanup,
  };
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function getSttCapabilities() {
  const hasWebSpeech = Boolean(getSpeechRecognitionCtor());
  const hasMediaRecorder =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  return {
    hasWebSpeech,
    hasMediaRecorder,
    canCaptureVoice: hasWebSpeech || hasMediaRecorder,
    activeLabel: hasWebSpeech
      ? 'Web Speech API + Gemini Audio STT'
      : hasMediaRecorder
      ? 'Gemini Audio Transcription (MediaRecorder)'
      : 'Text Fallback Only',
  };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function shouldPreferGeminiOverWebSpeech(
  webSpeechText: string,
  language: SupportedLanguage
): boolean {
  if (!webSpeechText || webSpeechText.trim().length < 4) return true;
  // For Hinglish code-switching, Web Speech hi-IN sometimes mis-recognizes English loan terms;
  // if text is purely ASCII while language is Hindi or Bengali, Web Speech likely failed script capture
  if (language === 'bn' && !/[\u0980-\u09FF]/.test(webSpeechText)) return true;
  if (language === 'hi' && !/[\u0900-\u097F]/.test(webSpeechText)) return true;
  return false;
}

function normalizeTranscriptForDiff(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?।,;:'"()[\]{}-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class DualEngineSttController {
  private recognition: BrowserSpeechRecognition | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private silenceMonitor: SilenceMonitorHandle | null = null;
  private audioChunks: Blob[] = [];
  private accumulatedFinal = '';
  private latestInterim = '';
  private lastNormalizedTranscript = '';
  private isPaused = false;
  private activeLanguage: SupportedLanguage = 'hinglish';
  private callbacks: SttCallbacks | null = null;
  private usingRecorderOnly = false;
  private stoppedManually = false;

  async start(
    language: SupportedLanguage,
    callbacks: SttCallbacks,
    preferGeminiAudio = false
  ): Promise<void> {
    this.stopImmediate();
    this.activeLanguage = language;
    this.callbacks = callbacks;
    this.accumulatedFinal = '';
    this.latestInterim = '';
    this.lastNormalizedTranscript = '';
    this.isPaused = false;
    this.stoppedManually = false;

    const caps = getSttCapabilities();
    if (!caps.canCaptureVoice) {
      callbacks.onError('not_supported', getLanguageConfig(language).micUnavailable);
      return;
    }

    // Create AudioContext synchronously inside the user gesture before awaiting getUserMedia
    const gestureAudioContext = caps.hasMediaRecorder ? createAudioContextForGesture() : null;

    if (caps.hasMediaRecorder) {
      try {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.audioChunks = [];
        const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
        this.mediaRecorder = preferredMime
          ? new MediaRecorder(this.mediaStream, { mimeType: preferredMime })
          : new MediaRecorder(this.mediaStream);
        this.mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this.audioChunks.push(ev.data);
          }
        };
        this.mediaRecorder.start(250);
      } catch (err) {
        if (gestureAudioContext && gestureAudioContext.state !== 'closed') {
          void gestureAudioContext.close().catch(() => {});
        }
        const errorName = (err as { name?: string })?.name;
        if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
          callbacks.onError(
            'permission_denied',
            'Microphone permission was denied. Please enable it in browser settings or type below.'
          );
          return;
        }
      }
    }

    const startSilenceMonitor = () => {
      this.silenceMonitor?.stop();
      this.silenceMonitor = createSilenceMonitor({
        stream: this.mediaStream,
        audioContext: this.mediaStream ? gestureAudioContext : null,
        silenceAfterSpeechMs: 1500,
        initialNoSpeechMs: 5000,
        onAudioLevel: callbacks.onAudioLevel,
        onSilenceTimeout: () => {
          if (!this.stoppedManually && !this.isPaused) {
            void this.finishAndTranscribe();
          }
        },
      });
    };

    const SpeechCtor = getSpeechRecognitionCtor();
    if (SpeechCtor && !preferGeminiAudio) {
      this.usingRecorderOnly = false;
      try {
        const rec = new SpeechCtor();
        rec.lang = getBcp47ForLang(language);
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onspeechstart = () => {
          this.silenceMonitor?.markSpeechActivity();
        };

        rec.onspeechend = () => {
          this.silenceMonitor?.markSpeechEndedHint();
        };

        rec.onresult = (event) => {
          let interim = '';
          let finalChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = res[0]?.transcript || '';
            if (res.isFinal) {
              finalChunk += transcript + ' ';
            } else {
              interim += transcript;
            }
          }
          if (finalChunk) {
            this.accumulatedFinal = `${this.accumulatedFinal} ${finalChunk}`.trim();
          }
          this.latestInterim = interim.trim();
          const combined = `${this.accumulatedFinal} ${this.latestInterim}`.trim();
          if (combined) {
            const normalized = normalizeTranscriptForDiff(combined);
            if (normalized && normalized !== this.lastNormalizedTranscript) {
              this.lastNormalizedTranscript = normalized;
              this.silenceMonitor?.markSpeechActivity();
            }
            callbacks.onInterimTranscript(combined);
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            this.silenceMonitor?.stop();
            this.silenceMonitor = null;
            this.cleanupMedia();
            callbacks.onError(
              'permission_denied',
              'Microphone permission was blocked. Please allow microphone access or type your account below.'
            );
          } else if (ev.error === 'network' || ev.error === 'language-not-supported') {
            this.usingRecorderOnly = true;
          } else if (ev.error === 'no-speech' && !this.accumulatedFinal && !this.mediaRecorder) {
            this.silenceMonitor?.stop();
            this.silenceMonitor = null;
            callbacks.onError('no_speech', getLanguageConfig(language).noiseFallback);
          }
        };

        rec.onend = () => {
          if (!this.stoppedManually && !this.isPaused && !this.usingRecorderOnly) {
            void this.finishAndTranscribe();
          }
        };

        this.recognition = rec;
        rec.start();
        startSilenceMonitor();
        callbacks.onStatusChange?.('listening');
        return;
      } catch {
        this.usingRecorderOnly = true;
      }
    } else {
      this.usingRecorderOnly = true;
    }

    if (this.mediaRecorder) {
      startSilenceMonitor();
      callbacks.onStatusChange?.('listening');
    } else {
      if (gestureAudioContext && gestureAudioContext.state !== 'closed') {
        void gestureAudioContext.close().catch(() => {});
      }
      callbacks.onError('not_supported', getLanguageConfig(language).micUnavailable);
    }
  }

  pause(): void {
    this.isPaused = true;
    this.silenceMonitor?.setPaused(true);
    try {
      this.recognition?.stop();
    } catch {
      // ignore
    }
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      try {
        this.mediaRecorder.pause();
      } catch {
        // ignore
      }
    }
  }

  resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    this.silenceMonitor?.setPaused(false);
    if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      try {
        this.mediaRecorder.resume();
      } catch {
        // ignore
      }
    }
    if (this.recognition && !this.usingRecorderOnly) {
      try {
        this.recognition.start();
      } catch {
        // ignore
      }
    }
  }

  async finishAndTranscribe(): Promise<void> {
    if (this.stoppedManually) return;
    this.stoppedManually = true;
    const cb = this.callbacks;

    const hadSpeech = this.silenceMonitor?.hasDetectedSpeech() ?? false;
    const vadWasActive = this.silenceMonitor?.isVadActive() ?? false;
    this.silenceMonitor?.stop();
    this.silenceMonitor = null;

    try {
      this.recognition?.stop();
    } catch {
      // ignore
    }
    this.recognition = null;

    const webSpeechText = `${this.accumulatedFinal} ${this.latestInterim}`.trim();
    const audioBlob = await this.stopRecorderAndGetBlob();
    this.cleanupMedia();

    // If active VAD confirmed zero speech and Web Speech captured nothing, skip sending silence to Gemini
    if (vadWasActive && !hadSpeech && !webSpeechText) {
      cb?.onStatusChange?.('stopped');
      cb?.onError('no_speech', getLanguageConfig(this.activeLanguage).noiseFallback);
      return;
    }

    let capturedAudio: CapturedAudioMeta | undefined;
    if (audioBlob && audioBlob.size > 400) {
      try {
        const base64 = await blobToBase64(audioBlob);
        const mimeType = audioBlob.type || 'audio/webm';
        capturedAudio = {
          blob: audioBlob,
          mimeType,
          base64,
          dataUrl: `data:${mimeType};base64,${base64}`,
        };
      } catch {
        // ignore audio packaging failure
      }
    }

    const needsGeminiUpgrade =
      this.usingRecorderOnly || shouldPreferGeminiOverWebSpeech(webSpeechText, this.activeLanguage);

    if (webSpeechText.length >= 2 && !needsGeminiUpgrade) {
      cb?.onStatusChange?.('stopped');
      cb?.onFinalTranscript(webSpeechText, 'web_speech_api', capturedAudio);
      return;
    }

    if (capturedAudio && audioBlob && audioBlob.size > 900 && navigator.onLine) {
      cb?.onStatusChange?.('transcribing');
      try {
        const result = await recoveryApi.transcribeAudio({
          audioBase64: capturedAudio.base64,
          mimeType: capturedAudio.mimeType,
          language: this.activeLanguage,
        });
        cb?.onStatusChange?.('stopped');
        if (result.transcript && result.transcript.trim()) {
          cb?.onFinalTranscript(result.transcript.trim(), 'gemini_audio_fallback', capturedAudio);
          return;
        }
      } catch {
        // Fall through to Web Speech or error
      }
    }

    cb?.onStatusChange?.('stopped');
    if (webSpeechText) {
      cb?.onFinalTranscript(webSpeechText, 'web_speech_api', capturedAudio);
    } else {
      cb?.onError('no_speech', getLanguageConfig(this.activeLanguage).noiseFallback);
    }
  }

  stopImmediate(): void {
    this.stoppedManually = true;
    this.silenceMonitor?.stop();
    this.silenceMonitor = null;
    try {
      this.recognition?.abort();
    } catch {
      // ignore
    }
    this.recognition = null;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    this.mediaRecorder = null;
    this.cleanupMedia();
  }

  private stopRecorderAndGetBlob(): Promise<Blob | null> {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        if (this.audioChunks.length > 0) {
          resolve(
            new Blob(this.audioChunks, { type: this.audioChunks[0]?.type || 'audio/webm' })
          );
        } else {
          resolve(null);
        }
        return;
      }
      let settled = false;
      const finish = (blob: Blob | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        this.mediaRecorder = null;
        resolve(blob);
      };
      const safetyTimer = window.setTimeout(() => {
        const fallbackBlob =
          this.audioChunks.length > 0
            ? new Blob(this.audioChunks, { type: this.audioChunks[0]?.type || 'audio/webm' })
            : null;
        finish(fallbackBlob);
      }, 800);
      const recorder = this.mediaRecorder;
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = this.audioChunks.length > 0 ? new Blob(this.audioChunks, { type: mime }) : null;
        finish(blob);
      };
      try {
        recorder.stop();
      } catch {
        finish(null);
      }
    });
  }

  private cleanupMedia(): void {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
  }
}
