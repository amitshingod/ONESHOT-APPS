import type { ExportFormat, ExportQuality, Mp3Bitrate } from "../types/studio";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function estimateExportBytes(params: {
  durationSec: number;
  format: ExportFormat;
  quality: ExportQuality;
  mp3BitrateKbps: Mp3Bitrate;
  sampleRate: 44100 | 48000;
  trackCount?: number;
  isZip?: boolean;
}): number {
  const dur = Math.max(0, params.durationSec);
  if (dur <= 0) return 0;

  let singleBytes = 0;
  if (params.format === "wav") {
    const bytesPerSample = params.quality === "high" || params.quality === "maximum" ? 3 : 2;
    singleBytes = dur * params.sampleRate * 2 * bytesPerSample;
  } else if (params.format === "flac") {
    // Typical stereo lossless compression ~58% of PCM
    const bytesPerSample = params.quality === "high" || params.quality === "maximum" ? 3 : 2;
    singleBytes = dur * params.sampleRate * 2 * bytesPerSample * 0.58;
  } else if (params.format === "mp3") {
    singleBytes = (dur * params.mp3BitrateKbps * 1000) / 8;
  } else {
    const aacMap: Record<ExportQuality, number> = { low: 128, standard: 192, high: 256, maximum: 320 };
    singleBytes = (dur * aacMap[params.quality] * 1000) / 8;
  }

  if (params.isZip) {
    const count = Math.max(1, params.trackCount || 1) + 1;
    return Math.round(singleBytes * count * 0.92);
  }
  return Math.round(singleBytes);
}

/**
 * Generates a genuine multi-layered musical stereo WAV file (bass + rhythmic drums + chord melody)
 * for instant end-to-end testing by first-time users without needing external files.
 */
export function synthesizeStudioDemoWav(durationSec = 6.0, sampleRate = 44100): File {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  const chordFreqs = [220, 261.63, 329.63, 392.0]; // Am7
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t * 2) % 1; // 120 BPM half-second beats

    // Bass groove (55Hz / 65.4Hz)
    const bassFreq = t < durationSec / 2 ? 55.0 : 65.41;
    const bassEnv = Math.exp(-beatPos * 2.5);
    const bass = 0.28 * bassEnv * Math.sin(2 * Math.PI * bassFreq * t);

    // Kick drum transient on beats
    const kickEnv = Math.exp(-beatPos * 24);
    const kick = 0.36 * kickEnv * Math.sin(2 * Math.PI * (50 + 110 * kickEnv) * t);

    // Crisp hi-hat offbeat
    const hatPos = (t * 4) % 1;
    const hatEnv = Math.exp(-hatPos * 45);
    const hat = (Math.random() * 2 - 1) * 0.08 * hatEnv;

    // Harmonic synth pad / lead melody
    const melodyFreq = chordFreqs[Math.floor(t * 1.5) % chordFreqs.length] * 2;
    const leadEnv = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.5 * t);
    const leadL = 0.16 * leadEnv * Math.sin(2 * Math.PI * melodyFreq * t);
    const leadR = 0.16 * leadEnv * Math.sin(2 * Math.PI * (melodyFreq * 1.003) * t + 0.3);

    left[i] = Math.max(-0.95, Math.min(0.95, bass + kick + hat * 0.7 + leadL));
    right[i] = Math.max(-0.95, Math.min(0.95, bass + kick + hat * 1.1 + leadR));
  }

  // Encode standard 16-bit PCM RIFF WAV
  const dataSize = totalSamples * 4;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // Stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    view.setInt16(offset, Math.round(left[i] * 32767), true);
    view.setInt16(offset + 2, Math.round(right[i] * 32767), true);
    offset += 4;
  }

  return new File([buffer], "studio_demo_groove.wav", { type: "audio/wav" });
}
