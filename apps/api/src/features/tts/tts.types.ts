// Shared with apps/web (package export "./tts-types").

export const EMOTIONS = [
  "calm",
  "happy",
  "sad",
  "angry",
  "fearful",
  "surprise",
  "disgust",
] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** GET /tts/voices */
export type VoiceList = {
  presets: string[]; // built into the model
  custom: string[]; // cloned or designed, saved on the TTS server
};

/** Streamed speech is raw 16-bit mono PCM at this rate; files are 48 kHz. */
export const STREAM_SAMPLE_RATE = 24_000;
