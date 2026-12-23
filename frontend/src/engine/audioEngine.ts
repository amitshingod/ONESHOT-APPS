import { resolveApiUrl } from "../services/api";
import { getLocalAudioBlob } from "../services/projectDb";
import type { Spatial8DConfig, StudioTrack, TrackEffectsConfig } from "../types/studio";

export type PlaybackScope = "all" | "selected";

/**
 * Pure deterministic audibility resolver honoring Solo, Mute, and Selected-Tracks playback.
 * - If any track has solo === true, ONLY non-muted solo tracks are audible.
 * - Otherwise, if scope === "selected", ONLY non-muted selected tracks are audible.
 * - Otherwise, ALL non-muted tracks are audible.
 */
export function computeAudibleTrackIds(
  tracks: Pick<StudioTrack, "id" | "solo" | "muted" | "selected">[],
  scope: PlaybackScope = "all"
): Set<string> {
  const anySolo = tracks.some((t) => t.solo);
  const audible = new Set<string>();
  for (const track of tracks) {
    if (track.muted) continue;
    if (anySolo) {
      if (track.solo) audible.add(track.id);
    } else if (scope === "selected") {
      if (track.selected) audible.add(track.id);
    } else {
      audible.add(track.id);
    }
  }
  return audible;
}

export function computeTrackEffectiveDuration(track: StudioTrack): number {
  const span = Math.max(0, (track.trimEndSec || track.durationSec) - track.trimStartSec);
  const rate = Math.max(0.5, Math.min(2.0, track.effects.speed_rate || 1.0));
  return span / rate;
}

export function computeTimelineDuration(tracks: StudioTrack[]): number {
  let maxEnd = 0;
  for (const track of tracks) {
    const end = Math.max(0, track.offsetSec) + computeTrackEffectiveDuration(track);
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

export function computeTrackScheduleParams(
  track: StudioTrack,
  timelinePositionSec: number,
  anchorAudioTime: number
): {
  shouldStart: boolean;
  startWhen: number;
  bufferOffsetSec: number;
  durationSec: number;
} {
  const speed = Math.max(0.5, Math.min(2.0, track.effects.speed_rate || 1.0));
  const trimStart = Math.max(0, track.trimStartSec);
  const trimEnd = Math.max(trimStart, track.trimEndSec || track.durationSec);
  const rawSpan = trimEnd - trimStart;
  const effectiveDur = rawSpan / speed;
  const trackEndOnTimeline = track.offsetSec + effectiveDur;

  if (rawSpan <= 0.005 || timelinePositionSec >= trackEndOnTimeline) {
    return { shouldStart: false, startWhen: 0, bufferOffsetSec: 0, durationSec: 0 };
  }

  if (timelinePositionSec <= track.offsetSec) {
    return {
      shouldStart: true,
      startWhen: anchorAudioTime + (track.offsetSec - timelinePositionSec),
      bufferOffsetSec: trimStart,
      durationSec: rawSpan,
    };
  }

  const elapsedOnTimeline = timelinePositionSec - track.offsetSec;
  const bufferOffsetSec = trimStart + elapsedOnTimeline * speed;
  const remainingSource = Math.max(0, trimEnd - bufferOffsetSec);
  return {
    shouldStart: remainingSource > 0.005,
    startWhen: anchorAudioTime,
    bufferOffsetSec,
    durationSec: remainingSource,
  };
}

export function compute8DPanAtTime(
  elapsedSec: number,
  cfg: Spatial8DConfig
): { pan: number; depthFactor: number; azimuthDeg: number } {
  const freq = Math.max(0.03, Math.min(1.5, cfg.speed_hz));
  const phase = (elapsedSec * freq) % 1.0;

  let pan = 0;
  let azimuthDeg = 0;
  if (cfg.pattern === "circular") {
    const rad = 2 * Math.PI * freq * elapsedSec;
    pan = Math.sin(rad);
    azimuthDeg = ((rad * 180) / Math.PI) % 360;
  } else if (cfg.pattern === "left_to_right") {
    pan = -1 + 2 * phase;
    azimuthDeg = phase * 180 - 90;
  } else {
    pan = 1 - 2 * phase;
    azimuthDeg = 90 - phase * 180;
  }

  const depthFactor = 1 - cfg.depth * 0.16 * (0.5 + 0.5 * Math.abs(pan));
  return { pan, depthFactor, azimuthDeg };
}

interface ActiveTrackGraph {
  trackId: string;
  source: AudioBufferSourceNode;
  lowFilter: BiquadFilterNode;
  midFilter: BiquadFilterNode;
  highFilter: BiquadFilterNode;
  nrFilter: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  widthSplitter: ChannelSplitterNode;
  widthMerger: ChannelMergerNode;
  midGainL: GainNode;
  midGainR: GainNode;
  sideGainL: GainNode;
  sideGainR: GainNode;
  dryGain: GainNode;
  reverbWetGain: GainNode;
  echoDelay: DelayNode;
  echoFeedback: GainNode;
  echoWetGain: GainNode;
  panner: StereoPannerNode;
  audibilityGain: GainNode;
  routeTo8D: boolean;
  spatialGateGain: GainNode;
  directGateGain: GainNode;
}

function buildImpulseResponse(ctx: BaseAudioContext, seconds = 1.65): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(256, Math.floor(sr * seconds));
  const ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.exp(-t * (5.0 / Math.max(0.4, seconds)));
      data[i] = (Math.random() * 2 - 1) * env * 0.35;
    }
  }
  return ir;
}

export interface EngineMeterState {
  currentTimeSec: number;
  isPlaying: boolean;
  peakLeft: number;
  peakRight: number;
  spatialPan: number;
  spatialAzimuthDeg: number;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer>>();

  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private meterSplitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private meterBufL = new Float32Array(256);
  private meterBufR = new Float32Array(256);

  // Shared algorithmic reverb buffer & 8D spatial bus
  private reverbIR: AudioBuffer | null = null;
  private spatialInputGain: GainNode | null = null;
  private spatialPanner: StereoPannerNode | null = null;
  private spatialDepthGain: GainNode | null = null;
  private spatialReverbNode: ConvolverNode | null = null;
  private spatialReverbWet: GainNode | null = null;
  private spatialDelayNode: DelayNode | null = null;
  private spatialDelayWet: GainNode | null = null;

  private activeGraphs = new Map<string, ActiveTrackGraph>();
  private tracksSnapshot: StudioTrack[] = [];
  private scope: PlaybackScope = "all";
  private spatial8D: Spatial8DConfig = {
    enabled: false,
    pattern: "circular",
    speed_hz: 0.14,
    width: 1.25,
    depth: 0.45,
    reverb_mix: 0.22,
    echo_mix: 0.1,
    target: "mix",
  };
  private masterVolume = 1.0;

  private isPlaying = false;
  private loop = false;
  private anchorAudioTime = 0;
  private anchorTimelineSec = 0;
  private timelineDurationSec = 0;
  private rafId: number | null = null;
  private listeners = new Set<(state: EngineMeterState) => void>();

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.reverbIR = buildImpulseResponse(this.ctx, 1.6);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -1.5;
      this.masterLimiter.knee.value = 6;
      this.masterLimiter.ratio.value = 12;
      this.masterLimiter.attack.value = 0.003;
      this.masterLimiter.release.value = 0.12;

      this.meterSplitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;

      // 8D spatial bus
      this.spatialInputGain = this.ctx.createGain();
      this.spatialPanner = this.ctx.createStereoPanner();
      this.spatialDepthGain = this.ctx.createGain();
      this.spatialReverbNode = this.ctx.createConvolver();
      this.spatialReverbNode.buffer = this.reverbIR;
      this.spatialReverbWet = this.ctx.createGain();
      this.spatialDelayNode = this.ctx.createDelay(1.0);
      this.spatialDelayNode.delayTime.value = 0.21;
      this.spatialDelayWet = this.ctx.createGain();

      this.spatialInputGain.connect(this.spatialPanner);
      this.spatialPanner.connect(this.spatialDepthGain);
      this.spatialDepthGain.connect(this.masterGain);
      this.spatialPanner.connect(this.spatialReverbNode);
      this.spatialReverbNode.connect(this.spatialReverbWet);
      this.spatialReverbWet.connect(this.masterGain);
      this.spatialPanner.connect(this.spatialDelayNode);
      this.spatialDelayNode.connect(this.spatialDelayWet);
      this.spatialDelayWet.connect(this.masterGain);

      this.masterGain.connect(this.masterLimiter);
      this.masterLimiter.connect(this.meterSplitter);
      this.meterSplitter.connect(this.analyserL, 0);
      this.meterSplitter.connect(this.analyserR, 1);
      this.masterLimiter.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  subscribe(listener: (state: EngineMeterState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(state: EngineMeterState): void {
    for (const fn of this.listeners) {
      fn(state);
    }
  }

  private trackCacheKey(track: StudioTrack): string {
    if (track.localBlobKey) return `blob:${track.localBlobKey}`;
    if (track.jobId && track.stemName) return `stem:${track.jobId}:${track.stemName}`;
    if (track.fileId) return `file:${track.fileId}`;
    return `url:${track.sourceUrl || track.id}`;
  }

  async ensureTrackBuffer(track: StudioTrack): Promise<AudioBuffer> {
    const key = this.trackCacheKey(track);
    const cached = this.bufferCache.get(key);
    if (cached) return cached;

    const existingPromise = this.loadingPromises.get(key);
    if (existingPromise) return existingPromise;

    const loader = (async () => {
      const ctx = this.ensureContext();
      let arrayBuf: ArrayBuffer;

      if (track.localBlobKey) {
        const blob = await getLocalAudioBlob(track.localBlobKey);
        if (blob) {
          arrayBuf = await blob.arrayBuffer();
        } else if (track.sourceUrl) {
          const res = await fetch(resolveApiUrl(track.sourceUrl));
          if (!res.ok) throw new Error(`Failed to fetch audio for ${track.name}`);
          arrayBuf = await res.arrayBuffer();
        } else {
          throw new Error(`Audio blob missing for ${track.name}`);
        }
      } else {
        const url =
          track.sourceUrl ||
          (track.jobId && track.stemName
            ? `/api/stems/${track.jobId}/${track.stemName}`
            : track.fileId
              ? `/api/files/${track.fileId}`
              : "");
        if (!url) throw new Error(`No audio URL available for ${track.name}`);
        const res = await fetch(resolveApiUrl(url));
        if (!res.ok) throw new Error(`Failed to load audio (${res.status}) for ${track.name}`);
        arrayBuf = await res.arrayBuffer();
      }

      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      // Keep memory bounded on mobile (max ~24 buffers in memory cache)
      if (this.bufferCache.size >= 24) {
        const oldestKey = this.bufferCache.keys().next().value;
        if (oldestKey) this.bufferCache.delete(oldestKey);
      }
      this.bufferCache.set(key, decoded);
      return decoded;
    })();

    this.loadingPromises.set(key, loader);
    try {
      return await loader;
    } finally {
      this.loadingPromises.delete(key);
    }
  }

  getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) return this.anchorTimelineSec;
    const elapsed = Math.max(0, this.ctx.currentTime - this.anchorAudioTime);
    return Math.min(this.timelineDurationSec, this.anchorTimelineSec + elapsed);
  }

  setLoop(enabled: boolean): void {
    this.loop = enabled;
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(2, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  private trackTargets8D(track: StudioTrack): boolean {
    if (!this.spatial8D.enabled) return false;
    if (this.spatial8D.target === "mix") return true;
    if (this.spatial8D.target === "selected") return track.selected;
    const cat = `${track.stemCategory} ${track.stemName || ""} ${track.name}`.toLowerCase();
    return cat.includes(this.spatial8D.target);
  }

  updateLiveMixState(
    tracks: StudioTrack[],
    scope: PlaybackScope,
    spatial8D: Spatial8DConfig,
    masterVolume: number
  ): void {
    this.tracksSnapshot = tracks;
    this.scope = scope;
    this.spatial8D = spatial8D;
    this.timelineDurationSec = computeTimelineDuration(tracks);
    this.setMasterVolume(masterVolume);

    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const audibleIds = computeAudibleTrackIds(tracks, scope);

    if (this.spatialReverbWet && this.spatialDelayWet) {
      this.spatialReverbWet.gain.setTargetAtTime(spatial8D.reverb_mix, now, 0.03);
      this.spatialDelayWet.gain.setTargetAtTime(spatial8D.echo_mix, now, 0.03);
    }

    for (const track of tracks) {
      const g = this.activeGraphs.get(track.id);
      if (!g) continue;
      const isAudible = audibleIds.has(track.id);
      g.audibilityGain.gain.setTargetAtTime(isAudible ? track.volume : 0, now, 0.012);
      g.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, track.pan)), now, 0.015);

      const use8D = this.trackTargets8D(track);
      g.spatialGateGain.gain.setTargetAtTime(use8D ? 1 : 0, now, 0.02);
      g.directGateGain.gain.setTargetAtTime(use8D ? 0 : 1, now, 0.02);

      this.applyEffectsParamsToGraph(g, track.effects, now);
    }
  }

  private applyEffectsParamsToGraph(g: ActiveTrackGraph, fx: TrackEffectsConfig, now: number): void {
    const pitchRatio = Math.pow(2, (fx.pitch_semitones || 0) / 12);
    const rate = Math.max(0.25, Math.min(3.0, (fx.speed_rate || 1) * pitchRatio));
    g.source.playbackRate.setTargetAtTime(rate, now, 0.02);

    g.lowFilter.gain.setTargetAtTime(fx.eq_low_db + fx.bass_boost_db, now, 0.02);
    g.midFilter.gain.setTargetAtTime(fx.eq_mid_db, now, 0.02);
    g.highFilter.gain.setTargetAtTime(fx.eq_high_db + fx.treble_db, now, 0.02);

    const nrCutoff = fx.noise_reduction_amount > 0.01 ? 80 + fx.noise_reduction_amount * 260 : 20;
    g.nrFilter.frequency.setTargetAtTime(nrCutoff, now, 0.02);

    if (fx.compressor_enabled) {
      g.compressor.threshold.setTargetAtTime(fx.compressor_threshold_db, now, 0.02);
      g.compressor.ratio.setTargetAtTime(fx.compressor_ratio, now, 0.02);
    } else {
      g.compressor.threshold.setTargetAtTime(0, now, 0.02);
      g.compressor.ratio.setTargetAtTime(1, now, 0.02);
    }

    // Mid-side stereo width matrix
    const w = Math.max(0, Math.min(2, fx.stereo_width));
    g.midGainL.gain.setTargetAtTime(0.5, now, 0.02);
    g.midGainR.gain.setTargetAtTime(0.5, now, 0.02);
    g.sideGainL.gain.setTargetAtTime(0.5 * w, now, 0.02);
    g.sideGainR.gain.setTargetAtTime(-0.5 * w, now, 0.02);

    g.reverbWetGain.gain.setTargetAtTime(fx.reverb_mix * 0.85, now, 0.02);
    g.echoDelay.delayTime.setTargetAtTime((fx.echo_delay_ms || 260) / 1000, now, 0.03);
    g.echoWetGain.gain.setTargetAtTime(fx.echo_mix * 0.75, now, 0.02);
    g.dryGain.gain.setTargetAtTime(1.0 - Math.min(0.45, fx.reverb_mix * 0.3 + fx.echo_mix * 0.2), now, 0.02);
  }

  private createTrackGraph(ctx: AudioContext, track: StudioTrack, buffer: AudioBuffer, audible: boolean): ActiveTrackGraph {
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = "lowshelf";
    lowFilter.frequency.value = 110;

    const midFilter = ctx.createBiquadFilter();
    midFilter.type = "peaking";
    midFilter.frequency.value = 1000;
    midFilter.Q.value = 1.1;

    const highFilter = ctx.createBiquadFilter();
    highFilter.type = "highshelf";
    highFilter.frequency.value = 4200;

    const nrFilter = ctx.createBiquadFilter();
    nrFilter.type = "highpass";
    nrFilter.frequency.value = 20;

    const compressor = ctx.createDynamicsCompressor();

    // Mid-Side stereo width
    const widthSplitter = ctx.createChannelSplitter(2);
    const widthMerger = ctx.createChannelMerger(2);
    const midGainL = ctx.createGain();
    const midGainR = ctx.createGain();
    const sideGainL = ctx.createGain();
    const sideGainR = ctx.createGain();

    const postWidthSum = ctx.createGain();
    const dryGain = ctx.createGain();

    const convolver = ctx.createConvolver();
    convolver.buffer = this.reverbIR;
    const reverbWetGain = ctx.createGain();

    const echoDelay = ctx.createDelay(1.2);
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.42;
    const echoWetGain = ctx.createGain();

    const fxBus = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, track.pan));

    const audibilityGain = ctx.createGain();
    audibilityGain.gain.value = audible ? track.volume : 0;

    const spatialGateGain = ctx.createGain();
    const directGateGain = ctx.createGain();
    const routeTo8D = this.trackTargets8D(track);
    spatialGateGain.gain.value = routeTo8D ? 1 : 0;
    directGateGain.gain.value = routeTo8D ? 0 : 1;

    source.connect(nrFilter);
    nrFilter.connect(lowFilter);
    lowFilter.connect(midFilter);
    midFilter.connect(highFilter);
    highFilter.connect(compressor);

    // M/S Matrix: L_out = 0.5*(L+R) + w*0.5*(L-R), R_out = 0.5*(L+R) - w*0.5*(L-R)
    compressor.connect(widthSplitter);
    // Mid sum -> both L (0) and R (1)
    widthSplitter.connect(midGainL, 0);
    widthSplitter.connect(midGainR, 1);
    midGainL.connect(widthMerger, 0, 0);
    midGainR.connect(widthMerger, 0, 0);
    midGainL.connect(widthMerger, 0, 1);
    midGainR.connect(widthMerger, 0, 1);
    // Side difference: L*0.5*w - R*0.5*w -> L (0), inverted -> R (1)
    const sideInvGain = ctx.createGain();
    sideInvGain.gain.value = -1;
    const sideBus = ctx.createGain();
    widthSplitter.connect(sideGainL, 0);
    widthSplitter.connect(sideGainR, 1);
    sideGainL.connect(sideBus);
    sideGainR.connect(sideBus);
    sideBus.connect(widthMerger, 0, 0);
    sideBus.connect(sideInvGain);
    sideInvGain.connect(widthMerger, 0, 1);

    widthMerger.connect(postWidthSum);
    postWidthSum.connect(dryGain);
    dryGain.connect(fxBus);

    postWidthSum.connect(convolver);
    convolver.connect(reverbWetGain);
    reverbWetGain.connect(fxBus);

    postWidthSum.connect(echoDelay);
    echoDelay.connect(echoFeedback);
    echoFeedback.connect(echoDelay);
    echoDelay.connect(echoWetGain);
    echoWetGain.connect(fxBus);

    fxBus.connect(panner);
    panner.connect(audibilityGain);

    audibilityGain.connect(directGateGain);
    directGateGain.connect(this.masterGain!);

    audibilityGain.connect(spatialGateGain);
    spatialGateGain.connect(this.spatialInputGain!);

    const graph: ActiveTrackGraph = {
      trackId: track.id,
      source,
      lowFilter,
      midFilter,
      highFilter,
      nrFilter,
      compressor,
      widthSplitter,
      widthMerger,
      midGainL,
      midGainR,
      sideGainL,
      sideGainR,
      dryGain,
      reverbWetGain,
      echoDelay,
      echoFeedback,
      echoWetGain,
      panner,
      audibilityGain,
      routeTo8D,
      spatialGateGain,
      directGateGain,
    };
    this.applyEffectsParamsToGraph(graph, track.effects, ctx.currentTime);
    return graph;
  }

  async play(
    tracks: StudioTrack[],
    startTimelineSec = this.anchorTimelineSec,
    scope: PlaybackScope = this.scope,
    spatial8D: Spatial8DConfig = this.spatial8D,
    masterVolume = this.masterVolume
  ): Promise<void> {
    this.stopSourcesOnly();
    const ctx = this.ensureContext();
    await ctx.resume();

    this.tracksSnapshot = tracks;
    this.scope = scope;
    this.spatial8D = spatial8D;
    this.setMasterVolume(masterVolume);
    this.timelineDurationSec = computeTimelineDuration(tracks);

    if (tracks.length === 0 || this.timelineDurationSec <= 0.01) {
      this.isPlaying = false;
      this.anchorTimelineSec = 0;
      this.emitState(0);
      return;
    }

    const startPos = startTimelineSec >= this.timelineDurationSec ? 0 : Math.max(0, startTimelineSec);
    // Pre-decode all tracks concurrently so scheduling happens at a single synchronized AudioContext timestamp
    const decodedList = await Promise.all(
      tracks.map(async (track) => ({
        track,
        buffer: await this.ensureTrackBuffer(track),
      }))
    );

    const anchorAudio = ctx.currentTime + 0.05;
    this.anchorAudioTime = anchorAudio;
    this.anchorTimelineSec = startPos;
    const audibleIds = computeAudibleTrackIds(tracks, scope);

    for (const { track, buffer } of decodedList) {
      const sched = computeTrackScheduleParams(track, startPos, anchorAudio);
      if (!sched.shouldStart) continue;
      const graph = this.createTrackGraph(ctx, track, buffer, audibleIds.has(track.id));

      // Schedule fade-in / crossfade-in and fade-out automation
      const fadeIn = Math.max(track.effects.fade_in_sec, track.crossfadeInSec);
      const fadeOut = Math.max(track.effects.fade_out_sec, track.crossfadeOutSec);
      const effectiveDur = sched.durationSec / Math.max(0.5, track.effects.speed_rate || 1);
      if (fadeIn > 0.01 && startPos <= track.offsetSec + fadeIn) {
        graph.source.onended = null;
        graph.audibilityGain.gain.cancelScheduledValues(sched.startWhen);
        const targetVol = audibleIds.has(track.id) ? track.volume : 0;
        graph.audibilityGain.gain.setValueAtTime(0.0001, sched.startWhen);
        graph.audibilityGain.gain.linearRampToValueAtTime(targetVol, sched.startWhen + fadeIn);
      }
      if (fadeOut > 0.01 && effectiveDur > fadeOut) {
        const fadeStart = sched.startWhen + (effectiveDur - fadeOut);
        graph.audibilityGain.gain.setValueAtTime(audibleIds.has(track.id) ? track.volume : 0, fadeStart);
        graph.audibilityGain.gain.linearRampToValueAtTime(0.0001, sched.startWhen + effectiveDur);
      }

      graph.source.start(sched.startWhen, sched.bufferOffsetSec, sched.durationSec);
      this.activeGraphs.set(track.id, graph);
    }

    this.isPlaying = true;
    this.startMeterLoop();
  }

  pause(): void {
    const pos = this.getCurrentTime();
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.anchorTimelineSec = pos;
    this.stopMeterLoop();
    this.emitState(pos);
  }

  stop(): void {
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.anchorTimelineSec = 0;
    this.stopMeterLoop();
    this.emitState(0);
  }

  async seek(timeSec: number): Promise<void> {
    const clamped = Math.max(0, Math.min(this.timelineDurationSec, timeSec));
    if (this.isPlaying) {
      await this.play(this.tracksSnapshot, clamped, this.scope, this.spatial8D, this.masterVolume);
    } else {
      this.anchorTimelineSec = clamped;
      this.emitState(clamped);
    }
  }

  private stopSourcesOnly(): void {
    for (const graph of this.activeGraphs.values()) {
      try {
        graph.source.stop();
      } catch {
        // already stopped
      }
      try {
        graph.source.disconnect();
        graph.audibilityGain.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeGraphs.clear();
  }

  private startMeterLoop(): void {
    this.stopMeterLoop();
    const tick = () => {
      if (!this.isPlaying) return;
      const nowPos = this.getCurrentTime();

      // Update live 8D panning LFO synchronously with audio clock
      let pan = 0;
      let az = 0;
      if (this.spatial8D.enabled && this.ctx && this.spatialPanner && this.spatialDepthGain) {
        const res = compute8DPanAtTime(nowPos, this.spatial8D);
        pan = res.pan;
        az = res.azimuthDeg;
        this.spatialPanner.pan.setTargetAtTime(pan, this.ctx.currentTime, 0.02);
        this.spatialDepthGain.gain.setTargetAtTime(res.depthFactor, this.ctx.currentTime, 0.02);
      }

      if (nowPos >= this.timelineDurationSec && this.timelineDurationSec > 0) {
        if (this.loop) {
          void this.play(this.tracksSnapshot, 0, this.scope, this.spatial8D, this.masterVolume);
          return;
        }
        this.stop();
        return;
      }

      this.emitState(nowPos, pan, az);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopMeterLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private emitState(timeSec: number, spatialPan = 0, spatialAzimuthDeg = 0): void {
    let peakL = 0;
    let peakR = 0;
    if (this.isPlaying && this.analyserL && this.analyserR) {
      this.analyserL.getFloatTimeDomainData(this.meterBufL);
      this.analyserR.getFloatTimeDomainData(this.meterBufR);
      for (let i = 0; i < this.meterBufL.length; i++) {
        const a = Math.abs(this.meterBufL[i]);
        const b = Math.abs(this.meterBufR[i]);
        if (a > peakL) peakL = a;
        if (b > peakR) peakR = b;
      }
    }
    this.emit({
      currentTimeSec: timeSec,
      isPlaying: this.isPlaying,
      peakLeft: Math.min(1, peakL),
      peakRight: Math.min(1, peakR),
      spatialPan,
      spatialAzimuthDeg,
    });
  }
}

export const audioEngine = new StudioAudioEngine();
