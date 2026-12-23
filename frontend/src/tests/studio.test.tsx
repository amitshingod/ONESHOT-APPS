import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  compute8DPanAtTime,
  computeAudibleTrackIds,
  computeTimelineDuration,
  computeTrackScheduleParams,
} from "../engine/audioEngine";
import {
  createEmptyProject,
  deleteProject,
  duplicateProject,
  getProject,
  listProjects,
  parseImportedProjectSettings,
  renameProject,
  saveProject,
  serializeProjectSettings,
} from "../services/projectDb";
import { useStudioStore } from "../store/studioStore";
import { DEFAULT_SPATIAL_8D, DEFAULT_TRACK_EFFECTS, type StudioTrack } from "../types/studio";
import { estimateExportBytes, synthesizeStudioDemoWav } from "../utils/formatters";
import App from "../App";

function makeTrack(overrides: Partial<StudioTrack>): StudioTrack {
  return {
    id: "t1",
    name: "Vocals",
    stemCategory: "vocals",
    color: "#3B9EFF",
    durationSec: 10,
    sampleRate: 44100,
    channels: 2,
    format: "wav",
    sizeBytes: 1024,
    peaks: [0.2, 0.8, 0.4],
    offsetSec: 0,
    trimStartSec: 0,
    trimEndSec: 10,
    volume: 1,
    pan: 0,
    solo: false,
    muted: false,
    selected: true,
    crossfadeInSec: 0,
    crossfadeOutSec: 0,
    effects: { ...DEFAULT_TRACK_EFFECTS },
    ...overrides,
  };
}

describe("Web Audio Multitrack Scheduler, Solo/Mute & 8D Math", () => {
  it("enforces Solo, Mute, and Selected-Track playback rules accurately", () => {
    const tracks = [
      makeTrack({ id: "vocals", solo: false, muted: false, selected: false }),
      makeTrack({ id: "drums", solo: false, muted: false, selected: true }),
      makeTrack({ id: "bass", solo: false, muted: false, selected: true }),
      makeTrack({ id: "other", solo: false, muted: true, selected: true }),
    ];

    // Selected mode: only non-muted selected tracks (drums & bass)
    const selectedSet = computeAudibleTrackIds(tracks, "selected");
    expect(Array.from(selectedSet)).toEqual(["drums", "bass"]);

    // Solo Vocals: only Vocals becomes audible, all others become inaudible
    tracks[0].solo = true;
    const soloSet = computeAudibleTrackIds(tracks, "all");
    expect(Array.from(soloSet)).toEqual(["vocals"]);

    // Mute overrides solo
    tracks[0].muted = true;
    expect(Array.from(computeAudibleTrackIds(tracks, "all"))).toEqual([]);
  });

  it("computes drift-free timeline offsets, trims, and speed scaling", () => {
    const t1 = makeTrack({ id: "a", offsetSec: 0, trimStartSec: 1, trimEndSec: 5 }); // 4s
    const t2 = makeTrack({
      id: "b",
      offsetSec: 2,
      trimStartSec: 0,
      trimEndSec: 8,
      effects: { ...DEFAULT_TRACK_EFFECTS, speed_rate: 2.0 }, // 4s effective -> ends at 6s
    });
    expect(computeTimelineDuration([t1, t2])).toBeCloseTo(6.0, 3);

    // Seeking at t=3.0s: t2 started at 2.0s with 2x speed -> buffer offset = 0 + (3-2)*2 = 2.0s
    const sched = computeTrackScheduleParams(t2, 3.0, 100.0);
    expect(sched.shouldStart).toBe(true);
    expect(sched.startWhen).toBe(100.0);
    expect(sched.bufferOffsetSec).toBeCloseTo(2.0, 3);
    expect(sched.durationSec).toBeCloseTo(6.0, 3);
  });

  it("computes smooth 8D circular and directional panning trajectories", () => {
    const circular = { ...DEFAULT_SPATIAL_8D, enabled: true, pattern: "circular" as const, speed_hz: 0.25 };
    // At t=1.0s (quarter period of 0.25Hz), sin(pi/2) = +1 (Right)
    expect(compute8DPanAtTime(1.0, circular).pan).toBeCloseTo(1.0, 2);
    // At t=3.0s (3/4 period), sin(3pi/2) = -1 (Left)
    expect(compute8DPanAtTime(3.0, circular).pan).toBeCloseTo(-1.0, 2);

    const ltr = { ...DEFAULT_SPATIAL_8D, enabled: true, pattern: "left_to_right" as const, speed_hz: 0.5 };
    expect(compute8DPanAtTime(0.0, ltr).pan).toBeCloseTo(-1.0, 2);
    expect(compute8DPanAtTime(1.0, ltr).pan).toBeCloseTo(0.0, 2);
  });
});

describe("IndexedDB Project Persistence & Settings Portability", () => {
  it("saves, reopens, renames, duplicates, exports/imports settings, and deletes projects", async () => {
    const p = createEmptyProject("Remix One");
    p.tracks = [makeTrack({ id: "trk_1", name: "Lead Vox", volume: 0.85 })];
    await saveProject(p);

    const reopened = await getProject(p.id);
    expect(reopened?.name).toBe("Remix One");
    expect(reopened?.tracks[0].volume).toBe(0.85);

    const renamed = await renameProject(p.id, "Remix Mastered");
    expect(renamed?.name).toBe("Remix Mastered");

    const dup = await duplicateProject(p.id);
    expect(dup?.name).toBe("Remix Mastered (Copy)");
    expect(dup?.id).not.toBe(p.id);

    const settingsJson = serializeProjectSettings(renamed!);
    const imported = parseImportedProjectSettings(settingsJson);
    expect(imported.name).toBe("Remix Mastered");
    expect(imported.tracks[0].name).toBe("Lead Vox");

    await deleteProject(p.id);
    await deleteProject(dup!.id);
    const remaining = await listProjects();
    expect(remaining.find((x) => x.id === p.id)).toBeUndefined();
  });

  it("estimates export sizes accurately and synthesizes valid RIFF WAV demo files", () => {
    const mp3Size = estimateExportBytes({
      durationSec: 60,
      format: "mp3",
      quality: "maximum",
      mp3BitrateKbps: 320,
      sampleRate: 44100,
    });
    expect(mp3Size).toBe(2400000);

    const wavFile = synthesizeStudioDemoWav(1.0, 44100);
    expect(wavFile.name).toBe("studio_demo_groove.wav");
    expect(wavFile.size).toBe(44 + 44100 * 4);
  });
});

describe("Zustand Studio Store & Responsive UI Sections", () => {
  beforeEach(() => {
    useStudioStore.setState({
      activeSection: "dashboard",
      activeProject: createEmptyProject("Test Session"),
    });
  });

  it("splits, duplicates, updates volume/effects, and deletes tracks in store", () => {
    const store = useStudioStore.getState();
    const tr = makeTrack({ id: "t_split", name: "Synth", durationSec: 10, trimStartSec: 0, trimEndSec: 10 });
    useStudioStore.setState((s) => ({
      activeProject: { ...s.activeProject, tracks: [tr] },
      selectedTrackId: tr.id,
    }));

    store.splitTrackAtTime("t_split", 4.0);
    let tracks = useStudioStore.getState().activeProject.tracks;
    expect(tracks.length).toBe(2);
    expect(tracks[0].trimEndSec).toBe(4.0);
    expect(tracks[1].offsetSec).toBe(4.0);
    expect(tracks[1].trimStartSec).toBe(4.0);

    store.updateTrack(tracks[0].id, { volume: 0.65, solo: true });
    store.updateTrackEffects(tracks[0].id, { bass_boost_db: 6.0, reverb_mix: 0.3 });
    tracks = useStudioStore.getState().activeProject.tracks;
    expect(tracks[0].volume).toBe(0.65);
    expect(tracks[0].solo).toBe(true);
    expect(tracks[0].effects.bass_boost_db).toBe(6.0);

    store.duplicateTrack(tracks[0].id);
    expect(useStudioStore.getState().activeProject.tracks.length).toBe(3);

    store.deleteTrack(tracks[0].id);
    expect(useStudioStore.getState().activeProject.tracks.length).toBe(2);
  });

  it("renders Dashboard empty state, navigates sections, and displays required community links", async () => {
    render(<App />);
    expect(await screen.findByText(/Start your first mix/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Settings/i }));
    await waitFor(() => {
      expect(screen.getByText(/About AI Audio Studio & Community/i)).toBeInTheDocument();
    });

    const yt = screen.getByRole("link", { name: /YouTube/i });
    const ig = screen.getByRole("link", { name: /Instagram/i });
    const tg = screen.getByRole("link", { name: /Telegram/i });
    expect(yt).toHaveAttribute("href", "https://youtube.com/@oneshot_ytss?si=FCcjdiobOz5Yz4R4x");
    expect(ig).toHaveAttribute("href", "https://www.instagram.com/amit.shingad?evlk=MXZjd3JwMjc3MmZqbw==");
    expect(tg).toHaveAttribute("href", "https://t.me/ai_to_make_master");
  });
});
