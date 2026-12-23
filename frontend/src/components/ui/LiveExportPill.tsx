import React from "react";
import { ArrowDownToLine, CheckCircle2, Loader2, Sparkles } from "lucide-react";

interface LiveExportPillProps {
  state: "idle" | "processing" | "ready";
  progress?: number;
  label?: string;
  readyFilename?: string;
  onStart: () => void;
  onDownload: () => void;
  disabled?: boolean;
}

export const LiveExportPill: React.FC<LiveExportPillProps> = ({
  state,
  progress = 0,
  label = "Export Mix",
  readyFilename,
  onStart,
  onDownload,
  disabled = false,
}) => {
  if (state === "processing") {
    return (
      <div
        className="inline-flex items-center gap-3 rounded-full px-5 py-3 bg-[#101216] border border-[#2EE59D]/45 shadow-[0_0_28px_rgba(46,229,157,0.18)] transition-all duration-300"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="w-4 h-4 text-[#2EE59D] animate-spin" />
        <span className="text-sm font-medium text-white">Encoding Audio</span>
        <span className="tabular-nums font-mono text-sm font-semibold text-[#2EE59D]">
          {Math.round(progress)}%
        </span>
      </div>
    );
  }

  if (state === "ready") {
    return (
      <button
        type="button"
        onClick={onDownload}
        className="inline-flex items-center gap-2.5 rounded-full px-6 py-3 bg-[#2EE59D] text-[#04140d] font-semibold text-sm shadow-[0_0_32px_rgba(46,229,157,0.35)] hover:brightness-110 active:scale-[0.98] transition-all duration-200 cursor-pointer"
      >
        <CheckCircle2 className="w-4 h-4" />
        <span>Download {readyFilename ? readyFilename.slice(0, 26) : "Export"}</span>
        <ArrowDownToLine className="w-4 h-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onStart}
      className="inline-flex items-center gap-2.5 rounded-full px-6 py-3 bg-gradient-to-r from-[#2EE59D] to-[#3B9EFF] text-[#041014] font-semibold text-sm shadow-[0_8px_28px_rgba(46,229,157,0.28)] hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer"
    >
      <Sparkles className="w-4 h-4" />
      <span>{label}</span>
    </button>
  );
};
