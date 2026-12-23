import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Download,
  Edit3,
  FolderOpen,
  Plus,
  Upload,
} from "lucide-react";
import { SplitConfirmButton } from "../components/ui/SplitConfirmButton";
import { downloadAudioArtifact } from "../services/nativeBridge";
import { parseImportedProjectSettings, serializeProjectSettings } from "../services/projectDb";
import { getActiveTimelineDuration, useStudioStore } from "../store/studioStore";
import { formatBytes, formatTimecode } from "../utils/formatters";

export const ProjectsPage: React.FC = () => {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const projects = useStudioStore((s) => s.projects);
  const activeProject = useStudioStore((s) => s.activeProject);
  const localQuota = useStudioStore((s) => s.localQuota);

  const createNewProject = useStudioStore((s) => s.createNewProject);
  const openProject = useStudioStore((s) => s.openProject);
  const renameProjectById = useStudioStore((s) => s.renameProjectById);
  const duplicateProjectById = useStudioStore((s) => s.duplicateProjectById);
  const deleteProjectById = useStudioStore((s) => s.deleteProjectById);
  const importProjectObject = useStudioStore((s) => s.importProjectObject);
  const setSection = useStudioStore((s) => s.setSection);
  const showToast = useStudioStore((s) => s.showToast);

  const handleExportSettings = (projId: string) => {
    const target = projects.find((p) => p.id === projId);
    if (!target) return;
    const json = serializeProjectSettings(target);
    const blob = new Blob([json], { type: "application/json" });
    void downloadAudioArtifact(blob, `${target.name.replace(/\s+/g, "_")}_settings.json`);
    showToast(`Exported settings JSON for "${target.name}".`, "success");
  };

  const handleImportSettings = async (file: File) => {
    try {
      const txt = await file.text();
      const parsed = parseImportedProjectSettings(txt);
      await importProjectObject(parsed);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to import settings JSON.", "error");
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportSettings(f);
        }}
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white">Project Library (IndexedDB)</h1>
          <p className="text-xs sm:text-sm text-white/60">
            Zero-login local project persistence separating arrangements &amp; DSP settings from temporary server audio.
          </p>
        </div>

        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white cursor-pointer self-start"
        >
          <Upload className="w-3.5 h-3.5 text-[#3B9EFF]" />
          <span>Import Project Settings (.json)</span>
        </button>
      </div>

      {localQuota?.lowStorageWarning && (
        <div role="alert" className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 flex items-center gap-3 text-xs text-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          <span>
            Low browser storage ({formatBytes(localQuota.remainingBytes)} left). Delete older sessions to free space.
          </span>
        </div>
      )}

      {/* Create New Project Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void createNewProject(newName || undefined);
          setNewName("");
        }}
        className="studio-card rounded-2xl p-4 flex flex-col sm:flex-row gap-3"
      >
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New session title (e.g., Midnight Vocal Remix)..."
          className="flex-1 rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#2EE59D]"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold bg-[#2EE59D] text-black hover:brightness-110 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create Project</span>
        </button>
      </form>

      {/* Projects Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {projects.map((proj) => {
          const isCurrent = proj.id === activeProject.id;
          const dur = getActiveTimelineDuration(proj.tracks);
          return (
            <div
              key={proj.id}
              className={`studio-card rounded-3xl p-5 space-y-4 border ${
                isCurrent ? "border-[#2EE59D]/45 bg-[#2EE59D]/[0.04]" : "border-white/[0.08]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {renamingId === proj.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (renameDraft.trim()) void renameProjectById(proj.id, renameDraft.trim());
                        setRenamingId(null);
                      }}
                    >
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (renameDraft.trim()) void renameProjectById(proj.id, renameDraft.trim());
                          setRenamingId(null);
                        }}
                        autoFocus
                        className="w-full rounded-lg bg-black px-2.5 py-1 text-sm text-white border border-white/30"
                      />
                    </form>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h2 className="font-semibold text-base text-white truncate">{proj.name}</h2>
                      {isCurrent && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#2EE59D]/20 text-[#2EE59D] font-semibold">
                          Current
                        </span>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-white/50 mt-1 tabular-nums">
                    {proj.tracks.length} track(s) · {formatTimecode(dur)} · Updated{" "}
                    {new Date(proj.updatedAt).toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void openProject(proj.id);
                    setSection("studio");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold bg-white text-black hover:bg-[#2EE59D] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(proj.id);
                    setRenameDraft(proj.name);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white/80 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Rename</span>
                </button>

                <button
                  type="button"
                  onClick={() => void duplicateProjectById(proj.id)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white/80 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Duplicate</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExportSettings(proj.id)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white/80 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Export JSON</span>
                </button>

                <SplitConfirmButton
                  label="Delete"
                  confirmLabel="Delete"
                  onConfirm={() => void deleteProjectById(proj.id)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
