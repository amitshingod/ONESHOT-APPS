import React, { useRef, useState } from "react";
import {
  CheckSquare,
  Copy,
  Download,
  Edit3,
  Layers,
  Pause,
  Play,
  Plus,
  Scissors,
  Sliders,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { WaveformCanvas } from "../components/audio/WaveformCanvas";
import { SplitConfirmButton } from "../components/ui/SplitConfirmButton";
import { StudioSlider } from "../components/ui/StudioSlider";
import { studioApi } from "../services/api";
import { downloadAudioArtifact } from "../services/nativeBridge";
import { useStudioStore } from "../store/studioStore";
import { formatTimecode } from "../utils/formatters";

export const MusicStudioPage: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedTrackId = useStudioStore((s) => s.selectedTrackId);
  const playbackScope = useStudioStore((s) => s.playbackScope);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);

  const addTrackFromUpload = useStudioStore((s) => s.addTrackFromUpload);
  const updateTrack = useStudioStore((s) => s.updateTrack);
  const duplicateTrack = useStudioStore((s) => s.duplicateTrack);
  const deleteTrack = useStudioStore((s) => s.deleteTrack);
  const selectTrack = useStudioStore((s) => s.selectTrack);
  const splitTrackAtTime = useStudioStore((s) => s.splitTrackAtTime);
  const playTracksNow = useStudioStore((s) => s.playTracksNow);
  const playSingleTrackNow = useStudioStore((s) => s.playSingleTrackNow);
  const stopPlayback = useStudioStore((s) => s.stopPlayback);
  const seekTo = useStudioStore((s) => s.seekTo);
  const setSection = useStudioStore((s) => s.setSection);
  const showToast = useStudioStore((s) => s.showToast);

  const handleImportFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true);
    try {
      for (const file of arr) {
        const up = await studioApi.uploadAudio(file, activeProject.id);
        await addTrackFromUpload(up, file);
      }
      showToast(`Added ${arr.length} audio file(s) to studio mixer.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to import audio.", "error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDownloadTrack = async (trackId: string) => {
    const tr = activeProject.tracks.find((t) => t.id === trackId);
    if (!tr || !tr.sourceUrl) {
      showToast("Track download URL unavailable.", "info");
      return;
    }
    try {
      await downloadAudioArtifact(tr.sourceUrl, `${tr.name}.${tr.format || "wav"}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Download failed.", "error");
    }
  };

  return (
    <div
      className="space-y-5 pb-10"
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={() => setDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingOver(false);
        if (e.dataTransfer.files?.length) void handleImportFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.flac,.aac,.m4a,.ogg,.opus,.webm"
        className="hidden"
        onChange={(e) => e.target.files && void handleImportFiles(e.target.files)}
      />

      {/* Top Studio Header & Remix Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white">Music Studio &amp; Remix Console</h1>
          <p className="text-xs sm:text-sm text-white/60">
            Combine multiple songs, separated stems, vocals &amp; instrumentals with synchronized playback.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{uploading ? "Importing..." : "Add Audio"}</span>
          </button>

          <button
            type="button"
            onClick={() => void playTracksNow("selected")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer ${
              playbackScope === "selected" && isPlaying
                ? "bg-[#3B9EFF] text-black border-[#3B9EFF]"
                : "bg-[#3B9EFF]/15 hover:bg-[#3B9EFF]/25 text-[#8cc6ff] border-[#3B9EFF]/40"
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Play Selected</span>
          </button>

          <button
            type="button"
            onClick={() => void playTracksNow("all")}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium bg-[#2EE59D]/15 hover:bg-[#2EE59D]/25 text-[#2EE59D] border border-[#2EE59D]/40 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Play All</span>
          </button>

          <button
            type="button"
            onClick={() => setSection("multitrack")}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Timeline View</span>
          </button>
        </div>
      </div>

      {/* Drag & Drop Dropzone */}
      {draggingOver && (
        <div className="rounded-3xl border-2 border-dashed border-[#2EE59D] bg-[#2EE59D]/10 p-8 text-center">
          <Upload className="w-8 h-8 text-[#2EE59D] mx-auto mb-2" />
          <p className="text-sm font-semibold text-white">Drop audio files to import into remix console</p>
        </div>
      )}

      {activeProject.tracks.length === 0 ? (
        <div className="studio-card rounded-3xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-white">No tracks loaded in &ldquo;{activeProject.name}&rdquo;</p>
          <p className="text-xs text-white/55">
            Import multiple audio files or separate a track in AI Separator to populate channels.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-full px-5 py-2.5 text-xs font-semibold bg-[#2EE59D] text-black cursor-pointer"
            >
              Import Audio Files
            </button>
            <button
              type="button"
              onClick={() => setSection("separator")}
              className="rounded-full px-5 py-2.5 text-xs font-medium bg-white/10 text-white cursor-pointer"
            >
              Open AI Separator
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {activeProject.tracks.map((track) => {
            const isSelectedFocus = track.id === selectedTrackId;
            const localPlayhead =
              currentTimeSec >= track.offsetSec ? currentTimeSec - track.offsetSec : undefined;

            return (
              <div
                key={track.id}
                onClick={() => selectTrack(track.id)}
                className={`studio-card rounded-2xl p-4 transition-all border ${
                  isSelectedFocus ? "border-white/30 bg-[#121218]" : "border-white/[0.08]"
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  {/* Left: Track Header + Select + S/M + Actions */}
                  <div className="lg:w-72 shrink-0 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={track.selected}
                          onChange={(e) => updateTrack(track.id, { selected: e.target.checked })}
                          aria-label={`Select ${track.name} for playback`}
                          className="w-4 h-4 rounded accent-[#2EE59D] cursor-pointer"
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: track.color }}
                        />
                        {renamingId === track.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (renameDraft.trim()) updateTrack(track.id, { name: renameDraft.trim() });
                              setRenamingId(null);
                            }}
                            className="flex items-center gap-1 flex-1"
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => {
                                if (renameDraft.trim()) updateTrack(track.id, { name: renameDraft.trim() });
                                setRenamingId(null);
                              }}
                              autoFocus
                              className="w-full rounded bg-black px-2 py-0.5 text-xs text-white border border-white/25"
                            />
                          </form>
                        ) : (
                          <span className="font-semibold text-sm text-white truncate">{track.name}</span>
                        )}
                      </div>

                      <span className="tabular-nums font-mono text-[11px] text-white/45 shrink-0">
                        {formatTimecode(track.trimEndSec - track.trimStartSec)}
                      </span>
                    </div>

                    {/* Solo / Mute / Single Play / Split / Dup / FX / Download / Delete */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPlaying) {
                            stopPlayback();
                          } else {
                            void playSingleTrackNow(track.id);
                          }
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.07] hover:bg-white/[0.14] text-white border border-white/10 cursor-pointer"
                        title="Play/Pause this track"
                        aria-label={`Play ${track.name}`}
                      >
                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateTrack(track.id, { solo: !track.solo });
                        }}
                        aria-pressed={track.solo}
                        className={`px-2.5 h-8 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                          track.solo
                            ? "bg-[#FFD13B] text-black border-[#FFD13B]"
                            : "bg-white/[0.04] text-white/70 border-white/12 hover:text-white"
                        }`}
                        title="Solo track"
                      >
                        S
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateTrack(track.id, { muted: !track.muted });
                        }}
                        aria-pressed={track.muted}
                        className={`px-2.5 h-8 rounded-full text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                          track.muted
                            ? "bg-[#FF455E] text-white border-[#FF455E]"
                            : "bg-white/[0.04] text-white/70 border-white/12 hover:text-white"
                        }`}
                        title="Mute track"
                      >
                        {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        <span>M</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingId(track.id);
                          setRenameDraft(track.name);
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.1] text-white/70 border border-white/10 cursor-pointer"
                        title="Rename track"
                        aria-label={`Rename ${track.name}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          splitTrackAtTime(track.id, currentTimeSec);
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.1] text-white/70 border border-white/10 cursor-pointer"
                        title="Split track at playhead"
                        aria-label={`Split ${track.name}`}
                      >
                        <Scissors className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateTrack(track.id);
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.1] text-white/70 border border-white/10 cursor-pointer"
                        title="Duplicate track"
                        aria-label={`Duplicate ${track.name}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectTrack(track.id);
                          setSection("effects");
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.1] text-white/70 border border-white/10 cursor-pointer"
                        title="Open track effects"
                        aria-label={`Effects for ${track.name}`}
                      >
                        <Sliders className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDownloadTrack(track.id);
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.1] text-white/70 border border-white/10 cursor-pointer"
                        title="Download track"
                        aria-label={`Download ${track.name}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <SplitConfirmButton
                        label=""
                        confirmLabel="Remove"
                        onConfirm={() => deleteTrack(track.id)}
                      />
                    </div>
                  </div>

                  {/* Center: Waveform */}
                  <div className="flex-1 min-w-0 bg-black/45 rounded-xl p-2 border border-white/[0.06]">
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
                      height={56}
                      onSeekLocal={(local) => void seekTo(track.offsetSec + local)}
                    />
                  </div>

                  {/* Right: Volume & Pan Sliders */}
                  <div className="lg:w-52 shrink-0 grid grid-cols-2 lg:grid-cols-1 gap-3">
                    <StudioSlider
                      label="Volume"
                      value={track.volume}
                      min={0}
                      max={1.5}
                      step={0.01}
                      defaultValue={1}
                      accentColor={track.color}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateTrack(track.id, { volume: v })}
                      compact
                    />
                    <StudioSlider
                      label="Pan"
                      value={track.pan}
                      min={-1}
                      max={1}
                      step={0.02}
                      defaultValue={0}
                      accentColor="#3B9EFF"
                      formatValue={(v) =>
                        Math.abs(v) < 0.03 ? "C" : v < 0 ? `${Math.round(-v * 100)}L` : `${Math.round(v * 100)}R`
                      }
                      onChange={(v) => updateTrack(track.id, { pan: v })}
                      compact
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
