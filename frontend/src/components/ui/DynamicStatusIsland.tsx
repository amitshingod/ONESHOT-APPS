import React, { useState } from "react";
import { Activity, CheckCircle2, ChevronDown, ChevronUp, Cpu, Square, WifiOff } from "lucide-react";
import type { JobInfo, WorkspaceSection } from "../../types/studio";

interface DynamicStatusIslandProps {
  backendHealthy: boolean;
  jobs: JobInfo[];
  onCancelJob: (jobId: string) => void;
  onNavigate: (section: WorkspaceSection) => void;
}

export const DynamicStatusIsland: React.FC<DynamicStatusIslandProps> = ({
  backendHealthy,
  jobs,
  onCancelJob,
  onNavigate,
}) => {
  const [expanded, setExpanded] = useState(false);
  const activeJob = jobs.find((j) => j.status === "running" || j.status === "queued");
  const latestDone = !activeJob ? jobs.find((j) => j.status === "completed") : undefined;

  return (
    <div className="relative z-30 flex flex-col items-center">
      <div
        className={`studio-glass rounded-full transition-all duration-300 ease-out flex items-center gap-2.5 px-3.5 py-1.5 ${
          activeJob
            ? "border-[#2EE59D]/40 shadow-[0_0_24px_rgba(46,229,157,0.16)]"
            : backendHealthy
              ? "border-white/10"
              : "border-[#FF455E]/40"
        }`}
      >
        {activeJob ? (
          <>
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#2EE59D] opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#2EE59D]" />
            </span>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center gap-2 text-xs font-medium text-white cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-[#2EE59D]" />
              <span className="max-w-[140px] sm:max-w-[220px] truncate">{activeJob.stage.replace(/_/g, " ")}</span>
              <span className="tabular-nums font-mono text-[#2EE59D]">
                {Math.round(activeJob.progress)}%
              </span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5 text-white/50" /> : <ChevronDown className="w-3.5 h-3.5 text-white/50" />}
            </button>
            <button
              type="button"
              onClick={() => onCancelJob(activeJob.job_id)}
              className="ml-1 p-1 rounded-full bg-[#FF455E]/15 text-[#FF455E] hover:bg-[#FF455E]/30 transition-colors cursor-pointer"
              title="Cancel active job"
              aria-label="Cancel active job"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
            </button>
          </>
        ) : backendHealthy ? (
          <button
            type="button"
            onClick={() => (latestDone ? onNavigate("separator") : setExpanded((v) => !v))}
            className="flex items-center gap-2 text-xs text-white/80 hover:text-white cursor-pointer"
          >
            {latestDone ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#2EE59D]" />
            ) : (
              <Activity className="w-3.5 h-3.5 text-[#2EE59D]" />
            )}
            <span className="font-medium tracking-tight">
              {latestDone ? "AI Stems Ready" : "Engine Ready"}
            </span>
            <span className="hidden md:inline text-white/40">·</span>
            <span className="hidden md:inline text-[11px] text-white/50">Demucs + FFmpeg</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate("settings")}
            className="flex items-center gap-2 text-xs text-[#FF5D73] cursor-pointer"
          >
            <WifiOff className="w-3.5 h-3.5" />
            <span>AI Server Offline</span>
          </button>
        )}
      </div>

      {expanded && activeJob && (
        <div className="absolute top-11 w-72 sm:w-88 studio-glass rounded-2xl p-3.5 shadow-2xl border border-white/15">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-semibold text-white">Background AI Queue</span>
            <span className="tabular-nums font-mono text-[#2EE59D]">{Math.round(activeJob.progress)}%</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mb-2">
            <div
              className="h-full bg-gradient-to-r from-[#3B9EFF] to-[#2EE59D] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, activeJob.progress))}%` }}
            />
          </div>
          <p className="text-[11px] text-white/75 mb-2">{activeJob.message}</p>
          {activeJob.logs.length > 0 && (
            <div className="max-h-24 overflow-y-auto studio-scroll bg-black/50 rounded-lg p-2 font-mono text-[10px] text-white/60 space-y-0.5">
              {activeJob.logs.slice(-5).map((line, i) => (
                <div key={i} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          )}
          <div className="mt-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                onNavigate("separator");
              }}
              className="text-[11px] text-[#3B9EFF] hover:underline cursor-pointer"
            >
              Open AI Separator
            </button>
            <button
              type="button"
              onClick={() => onCancelJob(activeJob.job_id)}
              className="text-[11px] text-[#FF455E] hover:underline cursor-pointer"
            >
              Cancel Job
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
