import React, { useMemo, useRef, useState } from "react";
import {
  AlignStartVertical,
  Copy,
  Download,
  MoveHorizontal,
  Pause,
  Play,
  Plus,
  Scissors,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { WaveformCanvas } from "../components/audio/WaveformCanvas";
import { SplitConfirmButton } from "../components/ui/SplitConfirmButton";
import { StudioSlider } from "../components/ui/StudioSlider";
import { studioApi } from "../services/api";
import { downloadAudioArtifact } from "../services/nativeBridge";
import { getActiveTimelineDuration, useStudioStore } from "../store/studioStore";
import { formatTimecode } from "../utils/formatters";

export const MultitrackPage: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pxPerSec, setPxPerSec] = useState(48);
  const [dragState, setDragState] = useState<{ trackId: string; startX: number; origOffset: number } | null>(null);

  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedTrackId = useStudioStore((s) => s.selectedTrackId);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const isPlaying = useStudioStore((s) => s.isPlaying);

  const addTrackFromUpload = useStudioStore((s) => s.addTrackFromUpload);
  const updateTrack = useStudioStore((s) => s.updateTrack);
  const selectTrack = useStudioStore((s) => s.selectTrack);
  const splitTrackAtTime = useStudioStore((s) => s.splitTrackAtTime);
  const duplicateTrack = useStudioStore((s) => s.duplicateTrack);
  const deleteTrack = useStudioStore((s) => s.deleteTrack);
  const playSingleTrackNow = useStudioStore((s) => s.playSingleTrackNow);
  const stopPlayback = useStudioStore((s) => s.stopPlayback);
  const seekTo = useStudioStore((s) => s.seekTo);
  const showToast = useStudioStore((s) => s.showToast);

  const totalDur = Math.max(8, getActiveTimelineDuration(activeProject.tracks) + 2);
  const timelineWidthPx = Math.max(640, Math.ceil(totalDur * pxPerSec));
  const selectedTrack = activeProject.tracks.find((t) => t.id === selectedTrackId) || activeProject.tracks[0];

  const tickMarks = useMemo(() => {
    const step = pxPerSec < 32 ? 5 : pxPerSec < 60 ? 2 : 1;
    const arr: number[] = [];
    for (let s = 0; s <= Math.ceil(totalDur); s += step) arr.push(s);
    return arr;
  }, [totalDur, pxPerSec]);

  const handleImport = async (files: FileList) => {
    try {
      for (const f of Array.from(files)) {
        const res = await studioApi.uploadAudio(f, activeProject.id);
        await addTrackFromUpload(res, f);
      }
      showToast("Added tracks to multitrack timeline.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Import failed.", "error");
    }
  };

  return (
    <div
      className="space-y-5 pb-10"
      onPointerMove={(e) => {
        if (!dragState) return;
        const deltaSec = (e.clientX - dragState.startX) / pxPerSec;
        const nextOffset = Math.max(0, Number((dragState.origOffset + deltaSec).toFixed(2)));
        updateTrack(dragState.trackId, { offsetSec: nextOffset });
      }}
      onPointerUp={() => setDragState(null)}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.flac,.aac,.m4a,.ogg,.opus,.webm"
        className="hidden"
        onChange={(e) => e.target.files && void handleImport(e.target.files)}
      />

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white">Multitrack Timeline Editor</h1>
          <p className="text-xs sm:text-sm text-white/60">
            Drag clips horizontally to align songs, trim boundaries, split at the playhead, and sculpt crossfades.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Audio Track</span>
          </button>

          {selectedTrack && (
            <>
              <button
                type="button"
                onClick={() => splitTrackAtTime(selectedTrack.id, currentTimeSec)}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 text-[#FFD13B]" />
                <span>Split at Playhead</span>
              </button>
              <button
                type="button"
                onClick={() => updateTrack(selectedTrack.id, { offsetSec: Number(currentTimeSec.toFixed(2)) })}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white cursor-pointer"
              >
                <AlignStartVertical className="w-3.5 h-3.5 text-[#3B9EFF]" />
                <span>Snap to Playhead</span>
              </button>
            </>
          )}

          <div className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] border border-white/10 p-1">
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.max(20, z - 12))}
              className="p-1.5 rounded-full hover:bg-white/10 text-white/75 cursor-pointer"
              aria-label="Zoom out timeline"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-white/65 px-1.5">{pxPerSec}px/s</span>
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.min(120, z + 12))}
              className="p-1.5 rounded-full hover:bg-white/10 text-white/75 cursor-pointer"
              aria-label="Zoom in timeline"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal DAW Arrangement View */}
      <section className="studio-card rounded-3xl overflow-hidden border border-white/10">
        <div className="flex">
          {/* Fixed Track Header Column */}
          <div className="w-44 sm:w-56 shrink-0 border-r border-white/10 bg-[#09090c]">
            <div className="h-9 border-b border-white/10 px-3 flex items-center text-[11px] font-mono uppercase tracking-wider text-white/45">
              Tracks ({activeProject.tracks.length})
            </div>
            {activeProject.tracks.map((track) => (
              <div
                key={track.id}
                onClick={() => selectTrack(track.id)}
                className={`h-24 px-3 py-2 border-b border-white/[0.06] flex flex-col justify-between cursor-pointer ${
                  selectedTrack?.id === track.id ? "bg-white/[0.06]" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: track.color }} />
                    <span className="text-xs font-semibold text-white truncate">{track.name}</span>
                  </div>
                  <span className="text-[10px] font-mono text-white/45">+{track.offsetSec.toFixed(1)}s</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isPlaying) stopPlayback();
                      else void playSingleTrackNow(track.id);
                    }}
                    className="w-6 h-6 rounded bg-white/[0.08] flex items-center justify-center text-white cursor-pointer"
                    aria-label={`Play ${track.name}`}
                  >
                    {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateTrack(track.id, { solo: !track.solo });
                    }}
                    className={`px-2 h-6 rounded text-[10px] font-bold cursor-pointer ${
                      track.solo ? "bg-[#FFD13B] text-black" : "bg-white/[0.06] text-white/65"
                    }`}
                  >
                    S
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateTrack(track.id, { muted: !track.muted });
                    }}
                    className={`px-2 h-6 rounded text-[10px] font-bold cursor-pointer ${
                      track.muted ? "bg-[#FF455E] text-white" : "bg-white/[0.06] text-white/65"
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      duplicateTrack(track.id);
                    }}
                    className="w-6 h-6 rounded bg-white/[0.06] text-white/65 flex items-center justify-center cursor-pointer"
                    aria-label={`Duplicate ${track.name}`}
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Scrollable Timeline Clips Canvas */}
          <div className="flex-1 overflow-x-auto studio-scroll relative bg-[#060608]">
            <div style={{ width: timelineWidthPx }} className="relative">
              {/* Time Ruler */}
              <div
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const sec = Math.max(0, (e.clientX - rect.left) / pxPerSec);
                  void seekTo(sec);
                }}
                className="h-9 border-b border-white/10 relative cursor-pointer select-none bg-[#0a0a0e]"
              >
                {tickMarks.map((sec) => (
                  <div
                    key={sec}
                    className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[10px] font-mono text-white/45 flex items-center"
                    style={{ left: sec * pxPerSec }}
                  >
                    {formatTimecode(sec)}
                  </div>
                ))}
              </div>

              {/* Track Lanes */}
              {activeProject.tracks.map((track) => {
                const clipDur = Math.max(
                  0.1,
                  ((track.trimEndSec || track.durationSec) - track.trimStartSec) /
                    Math.max(0.5, track.effects.speed_rate || 1)
                );
                const leftPx = Math.max(0, track.offsetSec * pxPerSec);
                const widthPx = Math.max(36, clipDur * pxPerSec);
                const localPlayhead =
                  currentTimeSec >= track.offsetSec ? currentTimeSec - track.offsetSec : undefined;

                return (
                  <div
                    key={track.id}
                    className="h-24 border-b border-white/[0.06] relative flex items-center"
                  >
                    <div
                      onPointerDown={(e) => {
                        selectTrack(track.id);
                        setDragState({
                          trackId: track.id,
                          startX: e.clientX,
                          origOffset: track.offsetSec,
                        });
                      }}
                      style={{
                        left: leftPx,
                        width: widthPx,
                        borderColor: selectedTrack?.id === track.id ? track.color : "rgba(255,255,255,0.16)",
                      }}
                      className="absolute top-2 bottom-2 rounded-xl bg-white/[0.05] border overflow-hidden cursor-grab active:cursor-grabbing select-none"
                    >
                      <div
                        className="h-4 px-2 flex items-center justify-between text-[10px] font-medium text-white/90"
                        style={{ backgroundColor: `${track.color}30` }}
                      >
                        <span className="truncate">{track.name}</span>
                        <MoveHorizontal className="w-3 h-3 shrink-0 opacity-70" />
                      </div>
                      <WaveformCanvas
                        peaks={track.peaks}
                        color={track.color}
                        durationSec={track.durationSec}
                        trimStartSec={track.trimStartSec}
                        trimEndSec={track.trimEndSec}
                        crossfadeInSec={track.crossfadeInSec}
                        crossfadeOutSec={track.crossfadeOutSec}
                        playheadLocalSec={localPlayhead}
                        muted={track.muted}
                        height={60}
                      />
                    </div>
                  </div>
                );
              })}

              {/* Global Playhead Line */}
              <div
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-0.5 bg-[#2EE59D] shadow-[0_0_10px_#2EE59D] pointer-events-none z-20"
                style={{ left: currentTimeSec * pxPerSec }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Precision Clip Inspector for Selected Track */}
      {selectedTrack && (
        <section className="studio-card rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: selectedTrack.color }} />
              <h2 className="text-sm font-semibold text-white">
                Clip Precision Controls — {selectedTrack.name}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {selectedTrack.sourceUrl && (
                <button
                  type="button"
                  onClick={() =>
                    void downloadAudioArtifact(
                      selectedTrack.sourceUrl!,
                      `${selectedTrack.name}.${selectedTrack.format || "wav"}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              )}
              <SplitConfirmButton
                label="Delete Clip"
                confirmLabel="Confirm Delete"
                onConfirm={() => deleteTrack(selectedTrack.id)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StudioSlider
              label="Timeline Offset"
              value={selectedTrack.offsetSec}
              min={0}
              max={Math.max(30, totalDur)}
              step={0.05}
              unit="s"
              accentColor="#3B9EFF"
              onChange={(v) => updateTrack(selectedTrack.id, { offsetSec: v })}
            />
            <StudioSlider
              label="Trim Start"
              value={selectedTrack.trimStartSec}
              min={0}
              max={Math.max(0.1, selectedTrack.trimEndSec - 0.1)}
              step={0.05}
              unit="s"
              accentColor="#2EE59D"
              onChange={(v) => updateTrack(selectedTrack.id, { trimStartSec: v })}
            />
            <StudioSlider
              label="Trim End"
              value={selectedTrack.trimEndSec || selectedTrack.durationSec}
              min={Math.min(selectedTrack.durationSec, selectedTrack.trimStartSec + 0.1)}
              max={Math.max(0.2, selectedTrack.durationSec)}
              step={0.05}
              unit="s"
              accentColor="#2EE59D"
              onChange={(v) => updateTrack(selectedTrack.id, { trimEndSec: v })}
            />
            <StudioSlider
              label="Crossfade In"
              value={selectedTrack.crossfadeInSec}
              min={0}
              max={10}
              step={0.05}
              unit="s"
              accentColor="#FFD13B"
              onChange={(v) => updateTrack(selectedTrack.id, { crossfadeInSec: v })}
            />
            <StudioSlider
              label="Crossfade Out"
              value={selectedTrack.crossfadeOutSec}
              min={0}
              max={10}
              step={0.05}
              unit="s"
              accentColor="#FFD13B"
              onChange={(v) => updateTrack(selectedTrack.id, { crossfadeOutSec: v })}
            />
          </div>
        </section>
      )}
    </div>
  );
};
