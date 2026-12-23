import React, { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { Pause, Play } from "lucide-react";
import { resolveApiUrl } from "../../services/api";
import { formatTimecode } from "../../utils/formatters";

interface WaveSurferPreviewProps {
  audioUrl: string;
  peaks?: number[];
  durationSec?: number;
  color?: string;
  height?: number;
  compact?: boolean;
}

export const WaveSurferPreview: React.FC<WaveSurferPreviewProps> = ({
  audioUrl,
  peaks,
  durationSec,
  color = "#2EE59D",
  height = 48,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !audioUrl) return;

    let cancelled = false;
    const ws = WaveSurfer.create({
      container: el,
      height,
      waveColor: `${color}55`,
      progressColor: color,
      cursorColor: "#ffffff",
      cursorWidth: 1.5,
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
      normalize: true,
      url: resolveApiUrl(audioUrl),
      peaks: peaks && peaks.length > 0 ? [peaks] : undefined,
      duration: durationSec && durationSec > 0 ? durationSec : undefined,
    });

    ws.on("ready", () => {
      if (!cancelled) setReady(true);
    });
    ws.on("play", () => {
      if (!cancelled) setPlaying(true);
    });
    ws.on("pause", () => {
      if (!cancelled) setPlaying(false);
    });
    ws.on("finish", () => {
      if (!cancelled) {
        setPlaying(false);
        setCurrentSec(0);
      }
    });
    ws.on("timeupdate", (t) => {
      if (!cancelled) setCurrentSec(t);
    });
    ws.on("error", () => {
      // Ignore abort errors during unmount
    });

    wsRef.current = ws;
    return () => {
      cancelled = true;
      try {
        ws.destroy();
      } catch {
        // ignore cleanup abort
      }
      wsRef.current = null;
    };
  }, [audioUrl, color, durationSec, height, peaks]);

  const togglePlay = () => {
    if (!wsRef.current) return;
    void wsRef.current.playPause();
  };

  return (
    <div className="flex items-center gap-3 w-full">
      <button
        type="button"
        onClick={togglePlay}
        disabled={!ready && !peaks?.length}
        className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all cursor-pointer disabled:opacity-40"
        aria-label={playing ? "Pause stem preview" : "Play stem preview"}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div ref={containerRef} className="w-full overflow-hidden rounded-lg" />
      </div>
      {!compact && (
        <span className="shrink-0 tabular-nums font-mono text-[11px] text-white/60">
          {formatTimecode(currentSec)}
        </span>
      )}
    </div>
  );
};
