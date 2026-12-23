import React, { useState } from "react";
import { Pause, Play, RotateCcw, Sliders, Sparkles } from "lucide-react";
import { StudioSlider } from "../components/ui/StudioSlider";
import { useStudioStore } from "../store/studioStore";
import { DEFAULT_TRACK_EFFECTS, type TrackEffectsConfig } from "../types/studio";

const FX_PRESETS: { name: string; patch: Partial<TrackEffectsConfig> }[] = [
  { name: "Flat / Reset", patch: { ...DEFAULT_TRACK_EFFECTS } },
  {
    name: "Vocal Air",
    patch: {
      eq_low_db: -2,
      eq_mid_db: 2.5,
      eq_high_db: 3.5,
      treble_db: 2,
      compressor_enabled: true,
      compressor_threshold_db: -18,
      compressor_ratio: 4,
      reverb_mix: 0.22,
      noise_reduction_amount: 0.35,
    },
  },
  {
    name: "Warm Bass Punch",
    patch: {
      eq_low_db: 3,
      bass_boost_db: 6,
      compressor_enabled: true,
      compressor_threshold_db: -16,
      compressor_ratio: 5,
      stereo_width: 0.9,
    },
  },
  {
    name: "Wide Studio Hall",
    patch: {
      reverb_mix: 0.38,
      echo_mix: 0.2,
      echo_delay_ms: 280,
      stereo_width: 1.5,
      normalize_enabled: true,
    },
  },
];

export const EffectsPage: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedTrackId = useStudioStore((s) => s.selectedTrackId);
  const isPlaying = useStudioStore((s) => s.isPlaying);

  const selectTrack = useStudioStore((s) => s.selectTrack);
  const updateTrackEffects = useStudioStore((s) => s.updateTrackEffects);
  const updateMasterEffects = useStudioStore((s) => s.updateMasterEffects);
  const togglePlay = useStudioStore((s) => s.togglePlay);

  const [targetBus, setTargetBus] = useState<"track" | "master">("track");
  const currentTrack =
    activeProject.tracks.find((t) => t.id === selectedTrackId) || activeProject.tracks[0];
  const isMaster = targetBus === "master" || !currentTrack;
  const fx = isMaster ? activeProject.masterEffects : currentTrack.effects;

  const setFx = (patch: Partial<TrackEffectsConfig>) => {
    if (isMaster) {
      updateMasterEffects(patch);
    } else {
      updateTrackEffects(currentTrack.id, patch);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white">Audio Effects Rack</h1>
          <p className="text-xs sm:text-sm text-white/60">
            Real-time Web Audio DSP preview &amp; precision FFmpeg/SciPy offline rendering on export.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void togglePlay()}
          className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] transition-colors cursor-pointer self-start sm:self-auto"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isPlaying ? "Pause Preview" : "Real-Time Preview"}</span>
        </button>
      </div>

      {/* Target Bus + Track Selector + Presets */}
      <section className="studio-card rounded-3xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-full p-1 bg-black/50 border border-white/10">
            <button
              type="button"
              onClick={() => setTargetBus("track")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                !isMaster ? "bg-[#2EE59D] text-black font-semibold" : "text-white/70"
              }`}
            >
              Per-Track FX
            </button>
            <button
              type="button"
              onClick={() => setTargetBus("master")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                isMaster ? "bg-[#3B9EFF] text-black font-semibold" : "text-white/70"
              }`}
            >
              Master Bus FX
            </button>
          </div>

          {!isMaster && activeProject.tracks.length > 0 && (
            <select
              aria-label="Select track for effects"
              value={currentTrack?.id || ""}
              onChange={(e) => selectTrack(e.target.value)}
              className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-xs text-white"
            >
              {activeProject.tracks.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-white/45 flex items-center gap-1 mr-1">
            <Sparkles className="w-3.5 h-3.5 text-[#FFD13B]" />
            Presets:
          </span>
          {FX_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => setFx({ ...DEFAULT_TRACK_EFFECTS, ...preset.patch })}
              className="rounded-full px-3 py-1.5 text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-white/85 cursor-pointer"
            >
              {preset.name}
            </button>
          ))}
        </div>
      </section>

      {/* Effect Modules Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* 1. Equalizer & Tone */}
        <section className="studio-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white/75 flex items-center gap-2">
              <Sliders className="w-3.5 h-3.5 text-[#3B9EFF]" />
              <span>Equalizer &amp; Tone</span>
            </h2>
            <button
              type="button"
              onClick={() => setFx({ eq_low_db: 0, eq_mid_db: 0, eq_high_db: 0, bass_boost_db: 0, treble_db: 0 })}
              className="text-[11px] text-white/50 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>
          <StudioSlider label="EQ Low (110 Hz)" value={fx.eq_low_db} min={-12} max={12} step={0.5} unit=" dB" defaultValue={0} accentColor="#3B9EFF" onChange={(v) => setFx({ eq_low_db: v })} />
          <StudioSlider label="EQ Mid (1.0 kHz)" value={fx.eq_mid_db} min={-12} max={12} step={0.5} unit=" dB" defaultValue={0} accentColor="#2EE59D" onChange={(v) => setFx({ eq_mid_db: v })} />
          <StudioSlider label="EQ High (4.2 kHz)" value={fx.eq_high_db} min={-12} max={12} step={0.5} unit=" dB" defaultValue={0} accentColor="#FFD13B" onChange={(v) => setFx({ eq_high_db: v })} />
          <StudioSlider label="Bass Boost" value={fx.bass_boost_db} min={0} max={15} step={0.5} unit=" dB" defaultValue={0} accentColor="#FF8A2B" onChange={(v) => setFx({ bass_boost_db: v })} />
          <StudioSlider label="Treble Control" value={fx.treble_db} min={-12} max={12} step={0.5} unit=" dB" defaultValue={0} accentColor="#A86EFF" onChange={(v) => setFx({ treble_db: v })} />
        </section>

        {/* 2. Dynamics, Noise Reduction & Normalization */}
        <section className="studio-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white/75">
              Dynamics &amp; Clarity
            </h2>
            <label className="inline-flex items-center gap-2 text-xs text-white/80 cursor-pointer">
              <input
                type="checkbox"
                checked={fx.compressor_enabled}
                onChange={(e) => setFx({ compressor_enabled: e.target.checked })}
                className="w-4 h-4 accent-[#2EE59D]"
              />
              <span>Compressor</span>
            </label>
          </div>
          <StudioSlider
            label="Compressor Threshold"
            value={fx.compressor_threshold_db}
            min={-40}
            max={-2}
            step={1}
            unit=" dBFS"
            defaultValue={-18}
            disabled={!fx.compressor_enabled}
            accentColor="#2EE59D"
            onChange={(v) => setFx({ compressor_threshold_db: v })}
          />
          <StudioSlider
            label="Compressor Ratio"
            value={fx.compressor_ratio}
            min={1}
            max={12}
            step={0.5}
            unit=":1"
            defaultValue={4}
            disabled={!fx.compressor_enabled}
            accentColor="#2EE59D"
            onChange={(v) => setFx({ compressor_ratio: v })}
          />
          <StudioSlider
            label="Noise Reduction"
            value={fx.noise_reduction_amount}
            min={0}
            max={1}
            step={0.02}
            defaultValue={0}
            accentColor="#3B9EFF"
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setFx({ noise_reduction_amount: v })}
          />
          <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-white">Volume Normalization</p>
              <p className="text-[11px] text-white/50">Peak-safe -1.0 dBFS master target on export</p>
            </div>
            <input
              type="checkbox"
              aria-label="Enable volume normalization"
              checked={fx.normalize_enabled}
              onChange={(e) => setFx({ normalize_enabled: e.target.checked })}
              className="w-4 h-4 accent-[#2EE59D] cursor-pointer"
            />
          </div>
        </section>

        {/* 3. Space, Time & Pitch */}
        <section className="studio-card rounded-3xl p-5 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-white/75">
            Space, Time &amp; Stereo Width
          </h2>
          <StudioSlider label="Reverb Mix" value={fx.reverb_mix} min={0} max={1} step={0.02} defaultValue={0} accentColor="#A86EFF" formatValue={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setFx({ reverb_mix: v })} />
          <StudioSlider label="Echo Mix" value={fx.echo_mix} min={0} max={1} step={0.02} defaultValue={0} accentColor="#FF8A2B" formatValue={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setFx({ echo_mix: v })} />
          <StudioSlider label="Echo Delay" value={fx.echo_delay_ms} min={50} max={900} step={10} unit=" ms" defaultValue={260} accentColor="#FF8A2B" onChange={(v) => setFx({ echo_delay_ms: v })} />
          <StudioSlider label="Stereo Enhancer" value={fx.stereo_width} min={0} max={2} step={0.05} defaultValue={1} accentColor="#3B9EFF" formatValue={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setFx({ stereo_width: v })} />
          <div className="grid grid-cols-2 gap-3">
            <StudioSlider label="Pitch Shift" value={fx.pitch_semitones} min={-12} max={12} step={0.5} unit=" st" defaultValue={0} accentColor="#FFD13B" onChange={(v) => setFx({ pitch_semitones: v })} compact />
            <StudioSlider label="Speed Rate" value={fx.speed_rate} min={0.5} max={2} step={0.05} unit="x" defaultValue={1} accentColor="#2EE59D" onChange={(v) => setFx({ speed_rate: v })} compact />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <StudioSlider label="Fade In" value={fx.fade_in_sec} min={0} max={20} step={0.25} unit="s" defaultValue={0} accentColor="#2EE59D" onChange={(v) => setFx({ fade_in_sec: v })} compact />
            <StudioSlider label="Fade Out" value={fx.fade_out_sec} min={0} max={20} step={0.25} unit="s" defaultValue={0} accentColor="#2EE59D" onChange={(v) => setFx({ fade_out_sec: v })} compact />
          </div>
        </section>
      </div>
    </div>
  );
};
