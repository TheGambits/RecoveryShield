import { SupportedLanguage } from '../types/recovery.ts';
import { getBcp47ForLang, getLanguageConfig, segmentTextByLanguage } from '../data/languages.ts';
import { recoveryApi } from './api.ts';

export interface AvailableVoiceInfo {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
}

export interface SpeakOutcome {
  spoken: boolean;
  reason?: 'muted' | 'cancelled' | 'unsupported_voice' | 'error';
  message?: string;
}

function scoreVoiceQuality(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase();
  let score = 0;
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 40;
  if (name.includes('google')) score += 25;
  if (name.includes('microsoft')) score += 20;
  if (name.includes('hemant') || name.includes('kalpana') || name.includes('swara') || name.includes('tanishaa') || name.includes('bashkar') || name.includes('neerja') || name.includes('prabhat')) {
    score += 18;
  }
  if (name.includes('espeak') || name.includes('festival')) score -= 40;
  if (!voice.localService) score += 8;
  return score;
}

export function findNativeVoiceForLanguage(
  lang: SupportedLanguage,
  preferredVoiceUri?: string | null
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const targetBcp = getBcp47ForLang(lang).toLowerCase();
  const baseCode = targetBcp.split('-')[0]; // e.g. 'hi', 'bn', 'en'

  // Strict language matching: NEVER use an English ('en-*') voice for Hindi/Bengali/Tamil/Telugu/Marathi
  const matching = voices.filter((v) => {
    const vLang = v.lang.toLowerCase();
    return vLang === targetBcp || vLang.startsWith(`${baseCode}-`) || vLang === baseCode;
  });

  if (preferredVoiceUri) {
    const explicit = matching.find((v) => v.voiceURI === preferredVoiceUri);
    if (explicit) return explicit;
  }

  if (matching.length === 0) return null;

  return [...matching].sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a))[0];
}

export function getVoicesForLanguage(lang: SupportedLanguage): AvailableVoiceInfo[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const voices = window.speechSynthesis.getVoices();
  const targetBcp = getBcp47ForLang(lang).toLowerCase();
  const baseCode = targetBcp.split('-')[0];

  return voices
    .filter((v) => {
      const vLang = v.lang.toLowerCase();
      return vLang === targetBcp || vLang.startsWith(`${baseCode}-`) || vLang === baseCode;
    })
    .sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a))
    .map((v) => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      localService: v.localService,
    }));
}

class CentralizedAudioController {
  private activeAudio: HTMLAudioElement | null = null;
  private activeFetchController: AbortController | null = null;
  private speaking = false;
  private muted = false;
  private playbackToken = 0;

  isSpeaking(): boolean {
    return this.speaking;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (mute) {
      this.stop();
    }
  }

  stop(): void {
    // Invalidate all in-flight promises, queued segments, and audio callbacks immediately
    this.playbackToken += 1;
    this.speaking = false;

    if (this.activeFetchController) {
      try {
        this.activeFetchController.abort();
      } catch {
        // ignore
      }
      this.activeFetchController = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    if (this.activeAudio) {
      try {
        this.activeAudio.onended = null;
        this.activeAudio.onerror = null;
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
        this.activeAudio.src = '';
      } catch {
        // ignore
      }
      this.activeAudio = null;
    }
  }

  private async playGeminiTtsChunk(
    text: string,
    language: SupportedLanguage,
    token: number,
    voiceName?: string
  ): Promise<boolean> {
    if (this.muted || token !== this.playbackToken) return false;
    const controller = new AbortController();
    this.activeFetchController = controller;
    try {
      const res = await recoveryApi.synthesizeTts(
        { text, language, voiceName },
        controller.signal
      );
      if (this.muted || token !== this.playbackToken) return false;

      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      this.activeAudio = audio;
      this.speaking = true;

      return await new Promise<boolean>((resolve) => {
        if (this.muted || token !== this.playbackToken) {
          this.stop();
          resolve(false);
          return;
        }
        audio.onended = () => {
          if (this.activeAudio === audio) this.activeAudio = null;
          if (token === this.playbackToken) this.speaking = false;
          resolve(token === this.playbackToken && !this.muted);
        };
        audio.onerror = () => {
          if (this.activeAudio === audio) this.activeAudio = null;
          if (token === this.playbackToken) this.speaking = false;
          resolve(false);
        };
        audio.play().catch(() => {
          if (this.activeAudio === audio) this.activeAudio = null;
          if (token === this.playbackToken) this.speaking = false;
          resolve(false);
        });
      });
    } catch {
      return false;
    } finally {
      if (this.activeFetchController === controller) {
        this.activeFetchController = null;
      }
    }
  }

  private speakBrowserChunk(
    text: string,
    lang: SupportedLanguage,
    voice: SpeechSynthesisVoice,
    speed: number,
    token: number
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (this.muted || token !== this.playbackToken) {
        resolve(false);
        return;
      }
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = getBcp47ForLang(lang);
        utterance.voice = voice;
        utterance.rate = Math.max(0.75, Math.min(1.15, speed));
        utterance.pitch = 1.0;

        utterance.onstart = () => {
          if (this.muted || token !== this.playbackToken) {
            window.speechSynthesis.cancel();
            return;
          }
          this.speaking = true;
        };
        utterance.onend = () => {
          if (token === this.playbackToken) this.speaking = false;
          resolve(token === this.playbackToken && !this.muted);
        };
        utterance.onerror = () => {
          if (token === this.playbackToken) this.speaking = false;
          resolve(false);
        };

        window.speechSynthesis.speak(utterance);
      } catch {
        this.speaking = false;
        resolve(false);
      }
    });
  }

  async speak(
    text: string,
    language: SupportedLanguage,
    options?: {
      useNeuralFallback?: boolean;
      preferredVoiceUri?: string | null;
      speed?: number;
      neuralVoiceName?: string;
      onStart?: () => void;
      onEnd?: () => void;
      onUnsupportedVoice?: (msg: string) => void;
    }
  ): Promise<SpeakOutcome> {
    if (this.muted) {
      options?.onEnd?.();
      return { spoken: false, reason: 'muted' };
    }

    this.stop();
    const myToken = this.playbackToken;
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) {
      options?.onEnd?.();
      return { spoken: false, reason: 'cancelled' };
    }

    const segments = segmentTextByLanguage(cleaned, language);
    const speed = options?.speed ?? 0.94;
    let started = false;
    let hadUnsupported = false;

    for (const seg of segments) {
      if (this.muted || myToken !== this.playbackToken) {
        options?.onEnd?.();
        return { spoken: false, reason: this.muted ? 'muted' : 'cancelled' };
      }

      const nativeVoice = findNativeVoiceForLanguage(seg.language, options?.preferredVoiceUri);

      // Prefer Gemini Neural TTS for Hinglish mixed scripts or when native language voice is unavailable/robotic
      const shouldUseNeuralFirst =
        Boolean(options?.useNeuralFallback) &&
        navigator.onLine &&
        seg.text.length <= 1200 &&
        (!nativeVoice || seg.language === 'hinglish' || seg.language === 'bn' || seg.language === 'hi');

      if (!started) {
        started = true;
        options?.onStart?.();
      }

      if (shouldUseNeuralFirst) {
        const ok = await this.playGeminiTtsChunk(
          seg.text,
          seg.language,
          myToken,
          options?.neuralVoiceName
        );
        if (ok) continue;
        if (this.muted || myToken !== this.playbackToken) {
          options?.onEnd?.();
          return { spoken: false, reason: this.muted ? 'muted' : 'cancelled' };
        }
      }

      if (nativeVoice && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const ok = await this.speakBrowserChunk(seg.text, seg.language, nativeVoice, speed, myToken);
        if (ok) continue;
        if (this.muted || myToken !== this.playbackToken) {
          options?.onEnd?.();
          return { spoken: false, reason: this.muted ? 'muted' : 'cancelled' };
        }
      }

      // If browser has no voice for this language and neural wasn't tried yet, try Gemini TTS if online
      if (navigator.onLine && seg.text.length <= 1200) {
        const ok = await this.playGeminiTtsChunk(
          seg.text,
          seg.language,
          myToken,
          options?.neuralVoiceName
        );
        if (ok) continue;
      }

      // CRITICAL: Never silently fall back to English TTS for Hindi/Bengali/other languages!
      hadUnsupported = true;
      break;
    }

    if (myToken === this.playbackToken) {
      this.speaking = false;
    }
    options?.onEnd?.();

    if (hadUnsupported) {
      const langName = getLanguageConfig(language).englishName;
      const msg = `${langName} voice output is unavailable offline or on this browser (no native ${langName} voice installed). Showing text mode instead — never falling back to an English voice.`;
      options?.onUnsupportedVoice?.(msg);
      return { spoken: false, reason: 'unsupported_voice', message: msg };
    }

    return { spoken: !this.muted && myToken === this.playbackToken };
  }
}

export const ttsService = new CentralizedAudioController();
