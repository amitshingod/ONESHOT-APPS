import React, { useEffect, useRef } from "react";

interface WaveformCanvasProps {
  peaks: number[];
  color: string;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  crossfadeInSec?: number;
  crossfadeOutSec?: number;
  playheadLocalSec?: number;
  muted?: boolean;
  onSeekLocal?: (localSec: number) => void;
  height?: number;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  peaks,
  color,
  durationSec,
  trimStartSec,
  trimEndSec,
  crossfadeInSec = 0,
  crossfadeOutSec = 0,
  playheadLocalSec,
  muted = false,
  onSeekLocal,
  height = 56,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(120, Math.floor(rect.width || 300));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const safeDur = Math.max(0.01, durationSec);
    const startFrac = Math.max(0, Math.min(1, trimStartSec / safeDur));
    const endFrac = Math.max(startFrac, Math.min(1, (trimEndSec || safeDur) / safeDur));
    const startIdx = Math.floor(startFrac * peaks.length);
    const endIdx = Math.max(startIdx + 1, Math.ceil(endFrac * peaks.length));
    const visiblePeaks = peaks.length > 0 ? peaks.slice(startIdx, endIdx) : [0.2, 0.4, 0.3, 0.5, 0.25];

    const barCount = Math.max(24, Math.floor(width / 3));
    const midY = height / 2;
    const maxAmp = height * 0.42;

    for (let i = 0; i < barCount; i++) {
      const pIdx = Math.min(
        visiblePeaks.length - 1,
        Math.floor((i / barCount) * visiblePeaks.length)
      );
      const amp = Math.max(0.06, visiblePeaks[pIdx] || 0.08);
      const x = (i / barCount) * width;
      const barH = amp * maxAmp;

      const played =
        playheadLocalSec !== undefined &&
        (i / barCount) * ((trimEndSec || safeDur) - trimStartSec) <= playheadLocalSec;

      ctx.fillStyle = muted
        ? "rgba(255,255,255,0.16)"
        : played
          ? color
          : `${color}78`;
      ctx.fillRect(x, midY - barH, 2, barH * 2);
    }

    // Draw crossfade envelope overlays
    const clipDur = Math.max(0.01, (trimEndSec || safeDur) - trimStartSec);
    if (crossfadeInSec > 0.02) {
      const cfW = Math.min(width, (crossfadeInSec / clipDur) * width);
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, height - 4);
      ctx.lineTo(cfW, 4);
      ctx.stroke();
    }
    if (crossfadeOutSec > 0.02) {
      const cfW = Math.min(width, (crossfadeOutSec / clipDur) * width);
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(width - cfW, 4);
      ctx.lineTo(width, height - 4);
      ctx.stroke();
    }

    // Playhead cursor
    if (playheadLocalSec !== undefined && playheadLocalSec >= 0 && playheadLocalSec <= clipDur) {
      const px = (playheadLocalSec / clipDur) * width;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(px - 0.75, 0, 1.5, height);
    }
  }, [peaks, color, durationSec, trimStartSec, trimEndSec, crossfadeInSec, crossfadeOutSec, playheadLocalSec, muted, height]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSeekLocal || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const clipDur = Math.max(0.01, (trimEndSec || durationSec) - trimStartSec);
    onSeekLocal(frac * clipDur);
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="w-full block rounded-lg cursor-pointer"
      style={{ height }}
    />
  );
};
