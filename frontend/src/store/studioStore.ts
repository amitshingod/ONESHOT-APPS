import { create } from "zustand";
import { audioEngine, computeTimelineDuration, type PlaybackScope } from "../engine/audioEngine";
import { studioApi } from "../services/api";
import {
  createEmptyProject,
  deleteProject as dbDeleteProject,
  duplicateProject as dbDuplicateProject,
  getLocalStorageQuota,
  listProjects,
  renameProject as dbRenameProject,
  saveLocalAudioBlob,
  saveProject as dbSaveProject,
  type LocalStorageQuotaInfo,
} from "../services/projectDb";
import {
  DEFAULT_SPATIAL_8D,
  DEFAULT_TRACK_EFFECTS,
  type JobInfo,
  type SeparationModelSpec,
  type Spatial8DConfig,
  type StemCategory,
  type StemResult,
  type StorageStats,
  type StudioProject,
  type StudioTrack,
  type TrackEffectsConfig,
  type UploadResult,
  type WorkspaceSection,
} from "../types/studio";

export const STEM_COLORS: Record<StemCategory, string> = {
  vocals: "#3B9EFF",
  drums: "#FF8A2B",
  bass: "#A86EFF",
  guitar: "#FFD13B",
  piano: "#2EE59D",
  melody: "#2EE59D",
  background: "#94A3B8",
  other: "#9CA3AF",
  custom: "#2EE59D",
};

interface StudioStoreState {
  activeSection: WorkspaceSection;
  sectionHistory: WorkspaceSection[];
  projects: StudioProject[];
  activeProject: StudioProject;
  selectedTrackId: string | null;
  playbackScope: PlaybackScope;
  isPlaying: boolean;
  loopEnabled: boolean;
  currentTimeSec: number;
  peakLeft: number;
  peakRight: number;
  spatialPan: number;
  spatialAzimuthDeg: number;
  saveStatus: "saved" | "saving" | "dirty";
  autoSaveEnabled: boolean;
  backendHealthy: boolean;
  models: SeparationModelSpec[];
  jobs: JobInfo[];
  backendStorage: StorageStats | null;
  localQuota: LocalStorageQuotaInfo | null;
  toastMessage: { id: number; text: string; kind: "info" | "success" | "error" } | null;

  init: () => Promise<void>;
  setSection: (section: WorkspaceSection) => void;
  navigateBack: () => boolean;
  showToast: (text: string, kind?: "info" | "success" | "error") => void;

  createNewProject: (name?: string) => Promise<void>;
  openProject: (projectId: string) => Promise<void>;
  renameActiveProject: (name: string) => Promise<void>;
  renameProjectById: (id: string, name: string) => Promise<void>;
  duplicateProjectById: (id: string) => Promise<void>;
  deleteProjectById: (id: string) => Promise<void>;
  saveActiveProjectNow: () => Promise<void>;
  importProjectObject: (project: StudioProject) => Promise<void>;
  setAutoSave: (enabled: boolean) => void;

  addTrackFromUpload: (upload: UploadResult, localFile?: File) => Promise<StudioTrack>;
  importStemsToProject: (stems: StemResult[], jobId: string) => Promise<StudioTrack[]>;
  updateTrack: (trackId: string, patch: Partial<StudioTrack>) => void;
  updateTrackEffects: (trackId: string, patch: Partial<TrackEffectsConfig>) => void;
  splitTrackAtTime: (trackId: string, timelineSec: number) => void;
  duplicateTrack: (trackId: string) => void;
  deleteTrack: (trackId: string) => void;
  selectTrack: (trackId: string | null) => void;
  setPlaybackScope: (scope: PlaybackScope) => void;
  setMasterVolume: (vol: number) => void;
  updateMasterEffects: (patch: Partial<TrackEffectsConfig>) => void;
  updateSpatial8D: (patch: Partial<Spatial8DConfig>) => void;

  togglePlay: () => Promise<void>;
  playTracksNow: (scopeOverride?: PlaybackScope) => Promise<void>;
  playSingleTrackNow: (trackId: string) => Promise<void>;
  stopPlayback: () => void;
  seekTo: (sec: number) => Promise<void>;
  toggleLoop: () => void;

  refreshBackendStatus: () => Promise<void>;
  refreshJobs: () => Promise<void>;
  trackBackgroundJob: (job: JobInfo) => void;
  cancelBackgroundJob: (jobId: string) => Promise<void>;
  refreshQuota: () => Promise<void>;
}

let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
const activePollers = new Set<string>();

function inferCategory(name: string): StemCategory {
  const lower = name.toLowerCase();
  if (lower.includes("vocal")) return "vocals";
  if (lower.includes("drum")) return "drums";
  if (lower.includes("bass")) return "bass";
  if (lower.includes("guitar")) return "guitar";
  if (lower.includes("piano") || lower.includes("key")) return "piano";
  if (lower.includes("melody")) return "melody";
  if (lower.includes("background") || lower.includes("inst")) return "background";
  if (lower.includes("other")) return "other";
  return "custom";
}

function scheduleAutoSave(get: () => StudioStoreState, set: (p: Partial<StudioStoreState>) => void) {
  set({ saveStatus: "dirty" });
  if (!get().autoSaveEnabled) return;
  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    void get().saveActiveProjectNow();
  }, 600);
}

export const useStudioStore = create<StudioStoreState>((set, get) => {
  // Bind Web Audio live engine meter updates
  audioEngine.subscribe((meter) => {
    set({
      currentTimeSec: meter.currentTimeSec,
      isPlaying: meter.isPlaying,
      peakLeft: meter.peakLeft,
      peakRight: meter.peakRight,
      spatialPan: meter.spatialPan,
      spatialAzimuthDeg: meter.spatialAzimuthDeg,
    });
  });

  return {
    activeSection: "dashboard",
    sectionHistory: ["dashboard"],
    projects: [],
    activeProject: createEmptyProject("Studio Session 01"),
    selectedTrackId: null,
    playbackScope: "all",
    isPlaying: false,
    loopEnabled: false,
    currentTimeSec: 0,
    peakLeft: 0,
    peakRight: 0,
    spatialPan: 0,
    spatialAzimuthDeg: 0,
    saveStatus: "saved",
    autoSaveEnabled: true,
    backendHealthy: false,
    models: [],
    jobs: [],
    backendStorage: null,
    localQuota: null,
    toastMessage: null,

    init: async () => {
      try {
        const stored = await listProjects();
        if (stored.length > 0) {
          set({
            projects: stored,
            activeProject: stored[0],
            selectedTrackId: stored[0].tracks[0]?.id ?? null,
            saveStatus: "saved",
          });
        } else {
          const initial = createEmptyProject("Studio Session 01");
          await dbSaveProject(initial);
          set({
            projects: [initial],
            activeProject: initial,
            saveStatus: "saved",
          });
        }
      } catch {
        // fallback cleanly if IndexedDB restricted
      }
      await Promise.all([get().refreshQuota(), get().refreshBackendStatus(), get().refreshJobs()]);
    },

    setSection: (section) => {
      const current = get().activeSection;
      if (current === section) return;
      set((s) => ({
        activeSection: section,
        sectionHistory: [...s.sectionHistory.slice(-15), section],
      }));
    },

    navigateBack: () => {
      const hist = get().sectionHistory;
      if (hist.length <= 1) return false;
      const nextHist = hist.slice(0, -1);
      set({
        activeSection: nextHist[nextHist.length - 1],
        sectionHistory: nextHist,
      });
      return true;
    },

    showToast: (text, kind = "info") => {
      const id = Date.now();
      set({ toastMessage: { id, text, kind } });
      setTimeout(() => {
        if (get().toastMessage?.id === id) {
          set({ toastMessage: null });
        }
      }, 4200);
    },

    createNewProject: async (name) => {
      audioEngine.stop();
      const count = get().projects.length + 1;
      const proj = createEmptyProject(name || `Studio Session ${String(count).padStart(2, "0")}`);
      await dbSaveProject(proj);
      const all = await listProjects();
      set({
        projects: all,
        activeProject: proj,
        selectedTrackId: null,
        currentTimeSec: 0,
        saveStatus: "saved",
      });
      await get().refreshQuota();
      get().showToast(`Created "${proj.name}"`, "success");
    },

    openProject: async (projectId) => {
      audioEngine.stop();
      const found = get().projects.find((p) => p.id === projectId);
      if (!found) return;
      set({
        activeProject: found,
        selectedTrackId: found.tracks[0]?.id ?? null,
        currentTimeSec: 0,
        saveStatus: "saved",
      });
      audioEngine.updateLiveMixState(
        found.tracks,
        get().playbackScope,
        found.spatial8D,
        found.masterVolume
      );
      get().showToast(`Opened "${found.name}"`, "info");
    },

    renameActiveProject: async (name) => {
      const proj = get().activeProject;
      const trimmed = name.trim();
      if (!trimmed) return;
      const next = { ...proj, name: trimmed };
      set({ activeProject: next });
      await get().saveActiveProjectNow();
    },

    renameProjectById: async (id, name) => {
      const updated = await dbRenameProject(id, name);
      if (!updated) return;
      const all = await listProjects();
      set((s) => ({
        projects: all,
        activeProject: s.activeProject.id === id ? updated : s.activeProject,
      }));
    },

    duplicateProjectById: async (id) => {
      const copy = await dbDuplicateProject(id);
      if (!copy) return;
      const all = await listProjects();
      set({ projects: all, activeProject: copy, selectedTrackId: copy.tracks[0]?.id ?? null });
      await get().refreshQuota();
      get().showToast(`Duplicated "${copy.name}"`, "success");
    },

    deleteProjectById: async (id) => {
      if (get().activeProject.id === id) {
        audioEngine.stop();
      }
      await dbDeleteProject(id);
      try {
        await studioApi.deleteProjectBackend(id);
      } catch {
        // backend cleanup is best-effort if server offline
      }
      let all = await listProjects();
      if (all.length === 0) {
        const fresh = createEmptyProject("Studio Session 01");
        await dbSaveProject(fresh);
        all = [fresh];
      }
      const nextActive = get().activeProject.id === id ? all[0] : get().activeProject;
      set({
        projects: all,
        activeProject: nextActive,
        selectedTrackId: nextActive.tracks[0]?.id ?? null,
      });
      await Promise.all([get().refreshQuota(), get().refreshBackendStatus()]);
      get().showToast("Project deleted and temporary storage freed.", "info");
    },

    saveActiveProjectNow: async () => {
      set({ saveStatus: "saving" });
      const saved = await dbSaveProject(get().activeProject);
      const all = await listProjects();
      set({ activeProject: saved, projects: all, saveStatus: "saved" });
      await get().refreshQuota();
    },

    importProjectObject: async (project) => {
      const saved = await dbSaveProject(project);
      const all = await listProjects();
      set({
        projects: all,
        activeProject: saved,
        selectedTrackId: saved.tracks[0]?.id ?? null,
        saveStatus: "saved",
      });
      await get().refreshQuota();
      get().showToast(`Imported settings for "${saved.name}"`, "success");
    },

    setAutoSave: (enabled) => set({ autoSaveEnabled: enabled }),

    addTrackFromUpload: async (upload, localFile) => {
      const proj = get().activeProject;
      const cat = inferCategory(upload.filename);
      const trackId = `trk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      let localBlobKey: string | undefined;
      if (localFile) {
        localBlobKey = `blob_${trackId}`;
        try {
          await saveLocalAudioBlob(localBlobKey, proj.id, upload.filename, localFile);
        } catch {
          localBlobKey = undefined;
        }
      }

      const track: StudioTrack = {
        id: trackId,
        name: upload.filename.replace(/\.[^.]+$/, ""),
        stemCategory: cat,
        color: STEM_COLORS[cat],
        fileId: upload.file_id,
        localBlobKey,
        sourceUrl: upload.stream_url,
        durationSec: upload.metadata.duration_sec,
        sampleRate: upload.metadata.sample_rate,
        channels: upload.metadata.channels,
        format: upload.metadata.format,
        sizeBytes: upload.metadata.size_bytes,
        peaks: upload.peaks,
        offsetSec: 0,
        trimStartSec: 0,
        trimEndSec: upload.metadata.duration_sec,
        volume: 1.0,
        pan: 0.0,
        solo: false,
        muted: false,
        selected: true,
        crossfadeInSec: 0,
        crossfadeOutSec: 0,
        effects: { ...DEFAULT_TRACK_EFFECTS },
      };

      const nextProject: StudioProject = {
        ...proj,
        tracks: [...proj.tracks, track],
      };
      set({ activeProject: nextProject, selectedTrackId: track.id });
      audioEngine.updateLiveMixState(
        nextProject.tracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
      void get().refreshQuota();
      return track;
    },

    importStemsToProject: async (stems, jobId) => {
      const proj = get().activeProject;
      const added: StudioTrack[] = stems.map((stem, idx) => {
        const cat = inferCategory(stem.name);
        return {
          id: `trk_${jobId}_${stem.name}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          name: stem.label || stem.name,
          stemCategory: cat,
          color: STEM_COLORS[cat],
          jobId,
          stemName: stem.name,
          sourceUrl: stem.stream_url,
          durationSec: stem.duration_sec,
          sampleRate: stem.sample_rate,
          channels: stem.channels,
          format: stem.format,
          sizeBytes: stem.size_bytes,
          peaks: stem.peaks,
          offsetSec: 0,
          trimStartSec: 0,
          trimEndSec: stem.duration_sec,
          volume: 1.0,
          pan: 0.0,
          solo: false,
          muted: false,
          selected: true,
          crossfadeInSec: 0,
          crossfadeOutSec: 0,
          effects: { ...DEFAULT_TRACK_EFFECTS },
        };
      });

      const nextProject: StudioProject = {
        ...proj,
        tracks: [...proj.tracks, ...added],
        separationJobIds: Array.from(new Set([...proj.separationJobIds, jobId])),
      };
      set({
        activeProject: nextProject,
        selectedTrackId: added[0]?.id ?? get().selectedTrackId,
      });
      audioEngine.updateLiveMixState(
        nextProject.tracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
      get().showToast(`Imported ${added.length} synchronized stem tracks to Studio.`, "success");
      return added;
    },

    updateTrack: (trackId, patch) => {
      const proj = get().activeProject;
      const nextTracks = proj.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t));
      const nextProject = { ...proj, tracks: nextTracks };
      set({ activeProject: nextProject });
      audioEngine.updateLiveMixState(
        nextTracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
    },

    updateTrackEffects: (trackId, patch) => {
      const proj = get().activeProject;
      const nextTracks = proj.tracks.map((t) =>
        t.id === trackId ? { ...t, effects: { ...t.effects, ...patch } } : t
      );
      const nextProject = { ...proj, tracks: nextTracks };
      set({ activeProject: nextProject });
      audioEngine.updateLiveMixState(
        nextTracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
    },

    splitTrackAtTime: (trackId, timelineSec) => {
      const proj = get().activeProject;
      const target = proj.tracks.find((t) => t.id === trackId);
      if (!target) return;
      const rate = Math.max(0.5, target.effects.speed_rate || 1);
      const localTime = (timelineSec - target.offsetSec) * rate;
      const splitSourcePoint = target.trimStartSec + localTime;
      if (splitSourcePoint <= target.trimStartSec + 0.1 || splitSourcePoint >= target.trimEndSec - 0.1) {
        get().showToast("Move playhead inside the clip bounds to split.", "info");
        return;
      }

      const leftClip: StudioTrack = {
        ...structuredClone(target),
        name: `${target.name} (A)`,
        trimEndSec: Number(splitSourcePoint.toFixed(3)),
      };
      const rightClip: StudioTrack = {
        ...structuredClone(target),
        id: `trk_split_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${target.name} (B)`,
        offsetSec: Number(timelineSec.toFixed(3)),
        trimStartSec: Number(splitSourcePoint.toFixed(3)),
      };

      const nextTracks: StudioTrack[] = [];
      for (const tr of proj.tracks) {
        if (tr.id === trackId) {
          nextTracks.push(leftClip, rightClip);
        } else {
          nextTracks.push(tr);
        }
      }
      const nextProject = { ...proj, tracks: nextTracks };
      set({ activeProject: nextProject, selectedTrackId: rightClip.id });
      audioEngine.updateLiveMixState(
        nextTracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
      get().showToast(`Split "${target.name}" into two independent clips.`, "success");
    },

    duplicateTrack: (trackId) => {
      const proj = get().activeProject;
      const target = proj.tracks.find((t) => t.id === trackId);
      if (!target) return;
      const copy: StudioTrack = {
        ...structuredClone(target),
        id: `trk_dup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${target.name} (Copy)`,
        solo: false,
      };
      const nextTracks = [...proj.tracks, copy];
      const nextProject = { ...proj, tracks: nextTracks };
      set({ activeProject: nextProject, selectedTrackId: copy.id });
      audioEngine.updateLiveMixState(
        nextTracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
      get().showToast(`Duplicated "${target.name}".`, "success");
    },

    deleteTrack: (trackId) => {
      const proj = get().activeProject;
      const nextTracks = proj.tracks.filter((t) => t.id !== trackId);
      const nextProject = { ...proj, tracks: nextTracks };
      set((s) => ({
        activeProject: nextProject,
        selectedTrackId: s.selectedTrackId === trackId ? nextTracks[0]?.id ?? null : s.selectedTrackId,
      }));
      audioEngine.updateLiveMixState(
        nextTracks,
        get().playbackScope,
        nextProject.spatial8D,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
    },

    selectTrack: (trackId) => set({ selectedTrackId: trackId }),

    setPlaybackScope: (scope) => {
      set({ playbackScope: scope });
      const proj = get().activeProject;
      audioEngine.updateLiveMixState(proj.tracks, scope, proj.spatial8D, proj.masterVolume);
    },

    setMasterVolume: (vol) => {
      const proj = get().activeProject;
      const nextProject = { ...proj, masterVolume: vol };
      set({ activeProject: nextProject });
      audioEngine.setMasterVolume(vol);
      scheduleAutoSave(get, set);
    },

    updateMasterEffects: (patch) => {
      const proj = get().activeProject;
      const nextProject = {
        ...proj,
        masterEffects: { ...proj.masterEffects, ...patch },
      };
      set({ activeProject: nextProject });
      scheduleAutoSave(get, set);
    },

    updateSpatial8D: (patch) => {
      const proj = get().activeProject;
      const nextSpatial = { ...proj.spatial8D, ...patch };
      const nextProject = { ...proj, spatial8D: nextSpatial };
      set({ activeProject: nextProject });
      audioEngine.updateLiveMixState(
        nextProject.tracks,
        get().playbackScope,
        nextSpatial,
        nextProject.masterVolume
      );
      scheduleAutoSave(get, set);
    },

    togglePlay: async () => {
      if (get().isPlaying) {
        audioEngine.pause();
        return;
      }
      await get().playTracksNow();
    },

    playTracksNow: async (scopeOverride) => {
      const proj = get().activeProject;
      if (proj.tracks.length === 0) {
        get().showToast("Add or import audio tracks first.", "info");
        return;
      }
      const scope = scopeOverride ?? get().playbackScope;
      if (scopeOverride) set({ playbackScope: scopeOverride });
      try {
        await audioEngine.play(
          proj.tracks,
          get().currentTimeSec,
          scope,
          proj.spatial8D,
          proj.masterVolume
        );
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : "Audio playback error.", "error");
      }
    },

    playSingleTrackNow: async (trackId) => {
      const proj = get().activeProject;
      const track = proj.tracks.find((t) => t.id === trackId);
      if (!track) return;
      try {
        await audioEngine.play(
          [track],
          track.offsetSec,
          "all",
          proj.spatial8D,
          proj.masterVolume
        );
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : "Track playback error.", "error");
      }
    },

    stopPlayback: () => {
      audioEngine.stop();
    },

    seekTo: async (sec) => {
      await audioEngine.seek(sec);
    },

    toggleLoop: () => {
      const next = !get().loopEnabled;
      audioEngine.setLoop(next);
      set({ loopEnabled: next });
    },

    refreshBackendStatus: async () => {
      try {
        await studioApi.health();
        const [models, stats] = await Promise.all([studioApi.listModels(), studioApi.getStorageStats()]);
        set({ backendHealthy: true, models, backendStorage: stats });
      } catch {
        set({ backendHealthy: false });
      }
    },

    refreshJobs: async () => {
      try {
        const jobs = await studioApi.listJobs();
        set({ jobs });
        for (const j of jobs) {
          if ((j.status === "queued" || j.status === "running") && !activePollers.has(j.job_id)) {
            get().trackBackgroundJob(j);
          }
        }
      } catch {
        // backend offline
      }
    },

    trackBackgroundJob: (job) => {
      set((s) => ({
        jobs: [job, ...s.jobs.filter((x) => x.job_id !== job.job_id)].slice(0, 30),
      }));

      if (activePollers.has(job.job_id) || !["queued", "running"].includes(job.status)) {
        return;
      }
      activePollers.add(job.job_id);

      const poll = async () => {
        try {
          while (activePollers.has(job.job_id)) {
            await new Promise((r) => setTimeout(r, 850));
            const latest = await studioApi.getJob(job.job_id);
            set((s) => ({
              jobs: [latest, ...s.jobs.filter((x) => x.job_id !== latest.job_id)].slice(0, 30),
            }));
            if (["completed", "failed", "cancelled"].includes(latest.status)) {
              activePollers.delete(job.job_id);
              if (latest.status === "completed") {
                get().showToast(latest.message || "Background job completed.", "success");
                void get().refreshBackendStatus();
              } else if (latest.status === "failed") {
                get().showToast(latest.error || "Background job failed.", "error");
              }
              break;
            }
          }
        } catch {
          activePollers.delete(job.job_id);
        }
      };
      void poll();
    },

    cancelBackgroundJob: async (jobId) => {
      try {
        const updated = await studioApi.cancelJob(jobId);
        activePollers.delete(jobId);
        set((s) => ({
          jobs: [updated, ...s.jobs.filter((x) => x.job_id !== updated.job_id)],
        }));
        get().showToast("Job cancelled.", "info");
      } catch (err) {
        get().showToast(err instanceof Error ? err.message : "Failed to cancel job.", "error");
      }
    },

    refreshQuota: async () => {
      try {
        const q = await getLocalStorageQuota();
        set({ localQuota: q });
      } catch {
        // ignore
      }
    },
  };
});

export function getActiveTimelineDuration(tracks: StudioTrack[]): number {
  return computeTimelineDuration(tracks);
}
