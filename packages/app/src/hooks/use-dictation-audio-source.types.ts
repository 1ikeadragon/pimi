export interface DictationAudioSourceConfig {
  onPcmSegment: (pcm16Base64: string, volume?: number) => void;
  /** Duration of each emitted 16 kHz PCM segment in milliseconds (defaults to 1000 ms). */
  segmentDurationMs?: number;
  /** True for background continuous listeners (voice commands) that should not trigger mic takeover or UI volume state. */
  continuous?: boolean;
  onError?: (error: Error) => void;
  onInterruption?: () => void;
}

export interface DictationAudioSource {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  volume: number;
  isPaused: boolean;
}
