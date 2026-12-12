// Browser audio helpers for the TTS page.
//
// Two ways to get speech out of the server:
// - a finished file (mp3): simplest, play it with <audio>; you wait for the whole clip first.
// - a live stream of raw PCM (16-bit samples, 24 kHz, mono): bytes arrive while the model is
//   still speaking. <audio> can't play an open-ended raw stream, so StreamPlayer feeds the
//   chunks to the Web Audio API, scheduling each one right after the previous one.

/** Plays raw 16-bit mono PCM as it arrives, and keeps the samples to save afterwards. */
export class StreamPlayer {
  private readonly ctx: AudioContext;
  private nextStart = 0; // AudioContext time where the next chunk starts
  private leftover: number | null = null; // odd byte split across network chunks
  private readonly chunks: Float32Array[] = [];
  private lastSource: AudioBufferSourceNode | null = null;

  constructor(readonly sampleRate: number) {
    this.ctx = new AudioContext({ sampleRate });
  }

  push(bytes: Uint8Array) {
    // Network chunks don't respect sample boundaries: carry an odd trailing byte over.
    let data = bytes;
    if (this.leftover !== null) {
      data = new Uint8Array(bytes.length + 1);
      data[0] = this.leftover;
      data.set(bytes, 1);
      this.leftover = null;
    }
    if (data.length % 2) {
      this.leftover = data[data.length - 1] ?? 0;
      data = data.subarray(0, -1);
    }
    if (!data.length) return;

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const samples = new Float32Array(data.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    this.chunks.push(samples);

    const buffer = this.ctx.createBuffer(1, samples.length, this.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);
    // Small lead on the first chunk (and after any stall) so playback never starts mid-gap.
    this.nextStart = Math.max(this.nextStart, this.ctx.currentTime + 0.05);
    source.start(this.nextStart);
    this.nextStart += buffer.duration;
    this.lastSource = source;
  }

  /** Resolves when everything pushed so far has finished playing. */
  finished(): Promise<void> {
    const last = this.lastSource;
    if (!last) return Promise.resolve();
    return new Promise((resolve) =>
      last.addEventListener("ended", () => resolve(), { once: true }),
    );
  }

  /** Everything received, as a WAV file. */
  toWav(): Blob {
    return encodeWav(concat(this.chunks), this.sampleRate);
  }

  close() {
    void this.ctx.close();
  }
}

/** Reads a whole streamed response into the player. */
export async function playStream(body: ReadableStream<Uint8Array>, player: StreamPlayer) {
  for await (const bytes of body) player.push(bytes);
}

const concat = (parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/** 16-bit PCM WAV: a 44-byte header, then the samples. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per frame
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Any audio the browser can decode (a mic recording is webm/opus, uploads can be m4a...) → mono
 * 24 kHz WAV, which the TTS server reads directly. Also returns the length in seconds.
 */
export async function toWav(blob: Blob, sampleRate = 24_000) {
  const ctx = new AudioContext({ sampleRate }); // decodeAudioData resamples to this rate
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const channel = decoded.getChannelData(c);
      for (let i = 0; i < mono.length; i++)
        mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / decoded.numberOfChannels;
    }
    return { wav: encodeWav(mono, sampleRate), seconds: decoded.duration };
  } finally {
    void ctx.close();
  }
}
