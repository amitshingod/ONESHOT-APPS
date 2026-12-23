import React from "react";
import { Layers, Pause, Play, Repeat, Square, Volume2 } from "lucide-react";
import { getActiveTimelineDuration, useStudioStore } from "../../store/studioStore";
import { formatTimecode } from "../../utils/formatters";

export const TransportBar: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const loopEnabled = useStudioStore((s) => s.loopEnabled);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const playbackScope = useStudioStore((s) => s.playbackScope);
  const peakLeft = useStudioStore((s) => s.peakLeft);
  const peakRight = useStudioStore((s) => s.peakRight);

  const togglePlay = useStudioStore((s) => s.togglePlay);
  const stopPlayback = useStudioStore((s) => s.stopPlayback);
  const toggleLoop = useStudioStore((s) => s.toggleLoop);
  const seekTo = useStudioStore((s) => s.seekTo);
  const setPlaybackScope = useStudioStore((s) => s.setPlaybackScope);
  const setMasterVolume = useStudioStore((s) => s.setMasterVolume);

  const totalDur = getActiveTimelineDuration(activeProject.tracks);
  const soloCount = activeProject.tracks.filter((t) => t.solo).length;
  const selectedCount = activeProject.tracks.filter((t) => t.selected).length;

  return (
    <footer className="shrink-0 border-t border-white/[0.08] bg-[#070709]/95 backdrop-blur-xl px-3 sm:px-5 py-2.5 z-30 mb-[74px] lg:mb-0">
      <div className="max-w-7xl mx-auto flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Transport Controls + Timecode */}
        <div className="flex items-center justify-between lg:justify-start gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void togglePlay()}
              data-testid="transport-play-btn"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                isPlaying
                  ? "bg-[#2EE59D] text-[#05140d] shadow-[0_0_20px_rgba(46,229,157,0.4)]"
                  : "bg-white text-black hover:bg-[#2EE59D]"
              }`}
              aria-label={isPlaying ? "Pause playback" : "Play mix"}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={stopPlayback}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.12] text-white/80 border border-white/10 cursor-pointer"
              aria-label="Stop playback"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={toggleLoop}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                loopEnabled
                  ? "bg-[#3B9EFF]/20 border-[#3B9EFF]/50 text-[#3B9EFF]"
                  : "bg-white/[0.04] border-white/10 text-white/60 hover:text-white"
              }`}
              aria-label="Toggle loop playback"
              title="Loop playback"
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2 tabular-nums font-mono text-xs">
            <span className="text-white font-semibold">{formatTimecode(currentTimeSec)}</span>
            <span className="text-white/30">/</span>
            <span className="text-white/55">{formatTimecode(totalDur)}</span>
          </div>

          {/* Selected vs All Playback Toggle */}
          <button
            type="button"
            onClick={() => setPlaybackScope(playbackScope === "all" ? "selected" : "all")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              soloCount > 0
                ? "bg-[#FF455E]/15 border-[#FF455E]/40 text-[#FF5D73]"
                : playbackScope === "selected"
                  ? "bg-[#3B9EFF]/20 border-[#3B9EFF]/45 text-[#3B9EFF]"
                  : "bg-white/[0.04] border-white/10 text-white/70 hover:text-white"
            }`}
            title="Switch between All Tracks or Selected Tracks playback"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              {soloCount > 0
                ? `Solo (${soloCount})`
                : playbackScope === "selected"
                  ? `Selected (${selectedCount})`
                  : "All Tracks"}
            </span>
          </button>
        </div>

        {/* Center: Scrubbable Timeline Bar */}
        <div className="flex-1 lg:max-w-md xl:max-w-lg flex items-center gap-3">
          <input
            type="range"
            aria-label="Seek timeline position"
            min={0}
            max={Math.max(0.1, totalDur)}
            step={0.05}
            value={Math.min(currentTimeSec, Math.max(0.1, totalDur))}
            onChange={(e) => void seekTo(parseFloat(e.target.value))}
            disabled={totalDur <= 0}
            className="studio-slider"
            style={
              {
                "--slider-progress": `${totalDur > 0 ? (currentTimeSec / totalDur) * 100 : 0}%`,
                "--slider-fill-color": "#2EE59D",
              } as React.CSSProperties
            }
          />
        </div>

        {/* Right: Stereo Peak Meter + Master Gain */}
        <div className="hidden sm:flex items-center gap-4">
          <div className="flex flex-col gap-1 w-24" aria-label="Master stereo level meter">
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#2EE59D] via-[#FFD13B] to-[#FF455E] transition-[width] duration-75"
                style={{ width: `${Math.min(100, Math.round(peakLeft * 100))}%` }}
              />
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#2EE59D] via-[#FFD13B] to-[#FF455E] transition-[width] duration-75"
                style={{ width: `${Math.min(100, Math.round(peakRight * 100))}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 w-36">
            <Volume2 className="w-4 h-4 text-white/60 shrink-0" />
            <input
              type="range"
              aria-label="Master volume"
              min={0}
              max={1.5}
              step={0.01}
              value={activeProject.masterVolume}
              onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
              className="studio-slider"
              style={
                {
                  "--slider-progress": `${(activeProject.masterVolume / 1.5) * 100}%`,
                  "--slider-fill-color": "#3B9EFF",
                } as React.CSSProperties
              }
            />
            <span className="tabular-nums font-mono text-[11px] text-white/70 w-9 text-right">
              {Math.round(activeProject.masterVolume * 100)}%
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};
