import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  Download,
  FolderKanban,
  Home,
  Layers,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sliders,
  Sparkles,
  Waves,
  X,
} from "lucide-react";
import { TransportBar } from "./components/audio/TransportBar";
import { DynamicStatusIsland } from "./components/ui/DynamicStatusIsland";
import { LiquidMobileDock } from "./components/ui/LiquidMobileDock";
import { MagneticSavePill } from "./components/ui/MagneticSavePill";
import { DashboardPage } from "./pages/DashboardPage";
import { initializeNativeShell } from "./services/nativeBridge";
import { useStudioStore } from "./store/studioStore";
import type { WorkspaceSection } from "./types/studio";

const SeparatorPage = lazy(() => import("./pages/SeparatorPage").then((m) => ({ default: m.SeparatorPage })));
const MusicStudioPage = lazy(() => import("./pages/MusicStudioPage").then((m) => ({ default: m.MusicStudioPage })));
const MultitrackPage = lazy(() => import("./pages/MultitrackPage").then((m) => ({ default: m.MultitrackPage })));
const Spatial8DPage = lazy(() => import("./pages/Spatial8DPage").then((m) => ({ default: m.Spatial8DPage })));
const EffectsPage = lazy(() => import("./pages/EffectsPage").then((m) => ({ default: m.EffectsPage })));
const ExportPage = lazy(() => import("./pages/ExportPage").then((m) => ({ default: m.ExportPage })));
const ProjectsPage = lazy(() => import("./pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));

const NAV_ITEMS: { id: WorkspaceSection; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: "dashboard", label: "Dashboard", icon: Home },
  { id: "separator", label: "AI Separator", icon: Sparkles },
  { id: "studio", label: "Music Studio", icon: Layers },
  { id: "multitrack", label: "Multitrack Editor", icon: Waves },
  { id: "spatial8d", label: "8D Audio", icon: Orbit },
  { id: "effects", label: "Audio Effects", icon: Sliders },
  { id: "export", label: "Export Center", icon: Download },
  { id: "projects", label: "Project Library", icon: FolderKanban },
  { id: "settings", label: "Settings", icon: Settings },
];

export function App() {
  const activeSection = useStudioStore((s) => s.activeSection);
  const activeProject = useStudioStore((s) => s.activeProject);
  const saveStatus = useStudioStore((s) => s.saveStatus);
  const backendHealthy = useStudioStore((s) => s.backendHealthy);
  const jobs = useStudioStore((s) => s.jobs);
  const toastMessage = useStudioStore((s) => s.toastMessage);

  const init = useStudioStore((s) => s.init);
  const setSection = useStudioStore((s) => s.setSection);
  const navigateBack = useStudioStore((s) => s.navigateBack);
  const saveActiveProjectNow = useStudioStore((s) => s.saveActiveProjectNow);
  const renameActiveProject = useStudioStore((s) => s.renameActiveProject);
  const cancelBackgroundJob = useStudioStore((s) => s.cancelBackgroundJob);
  const togglePlay = useStudioStore((s) => s.togglePlay);
  const stopPlayback = useStudioStore((s) => s.stopPlayback);

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  useEffect(() => {
    void init();
  }, [init]);

  // Capacitor Android hardware back button & lifecycle pause handling
  useEffect(() => {
    let cleanup = () => {};
    void initializeNativeShell(
      () => {
        if (mobileDrawerOpen) {
          setMobileDrawerOpen(false);
          return true;
        }
        return navigateBack();
      },
      (isActive) => {
        if (!isActive) stopPlayback();
      }
    ).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup();
  }, [mobileDrawerOpen, navigateBack, stopPlayback]);

  // Desktop Spacebar play/pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag)) return;
      e.preventDefault();
      void togglePlay();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay]);

  const renderSection = () => {
    switch (activeSection) {
      case "dashboard":
        return <DashboardPage />;
      case "separator":
        return <SeparatorPage />;
      case "studio":
        return <MusicStudioPage />;
      case "multitrack":
        return <MultitrackPage />;
      case "spatial8d":
        return <Spatial8DPage />;
      case "effects":
        return <EffectsPage />;
      case "export":
        return <ExportPage />;
      case "projects":
        return <ProjectsPage />;
      case "settings":
        return <SettingsPage />;
    }
  };

  return (
    <div className="h-full w-full flex bg-[#050505] text-[#f5f5f7] overflow-hidden">
      {/* Desktop Studio Sidebar Rail */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-white/[0.08] bg-[#070709] transition-all duration-200 ${
          railCollapsed ? "w-[74px]" : "w-60"
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/[0.07]">
          {!railCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#2EE59D] to-[#3B9EFF] flex items-center justify-center text-black font-black text-xs shrink-0">
                AI
              </div>
              <span className="font-semibold text-sm tracking-tight text-white truncate">
                AI Audio Studio
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setRailCollapsed((c) => !c)}
            className="p-2 rounded-xl hover:bg-white/[0.07] text-white/60 hover:text-white cursor-pointer"
            aria-label={railCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
          >
            {railCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Studio workspace navigation" className="flex-1 p-2.5 space-y-1 overflow-y-auto studio-scroll">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                aria-current={active ? "page" : undefined}
                title={railCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? "bg-[#2EE59D]/14 text-[#2EE59D] border border-[#2EE59D]/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    : "text-white/65 hover:text-white hover:bg-white/[0.05] border border-transparent"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!railCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Studio Bar */}
        <header className="shrink-0 safe-pt min-h-[60px] px-3 sm:px-6 border-b border-white/[0.08] bg-[#060608]/90 backdrop-blur-xl flex items-center justify-between gap-2 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-7 h-7 rounded-lg bg-gradient-to-br from-[#2EE59D] to-[#3B9EFF] flex items-center justify-center text-black font-black text-[11px] shrink-0">
              AI
            </div>
            {editingTitle ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void renameActiveProject(titleDraft);
                  setEditingTitle(false);
                }}
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    void renameActiveProject(titleDraft);
                    setEditingTitle(false);
                  }}
                  autoFocus
                  className="rounded-lg bg-black px-2.5 py-1 text-xs sm:text-sm text-white border border-white/25 w-44 sm:w-64"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(activeProject.name);
                  setEditingTitle(true);
                }}
                className="text-left min-w-0 cursor-pointer group"
                title="Click to rename active session"
              >
                <span className="block text-xs sm:text-sm font-semibold text-white truncate max-w-[130px] sm:max-w-[240px] group-hover:text-[#2EE59D] transition-colors">
                  {activeProject.name}
                </span>
              </button>
            )}
          </div>

          <DynamicStatusIsland
            backendHealthy={backendHealthy}
            jobs={jobs}
            onCancelJob={(jid) => void cancelBackgroundJob(jid)}
            onNavigate={setSection}
          />

          <div className="flex items-center gap-2 shrink-0">
            <MagneticSavePill status={saveStatus} onSave={() => void saveActiveProjectNow()} />
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main id="main-content" className="flex-1 overflow-y-auto studio-scroll px-3 sm:px-6 pt-5 pb-4">
          <div className="max-w-7xl mx-auto">
            <Suspense
              fallback={
                <div className="studio-card rounded-3xl p-8 text-center text-xs text-white/55">
                  Loading studio workspace...
                </div>
              }
            >
              {renderSection()}
            </Suspense>
          </div>
        </main>

        {/* Persistent Synchronized Transport Bar */}
        <TransportBar />
      </div>

      {/* Touch Mobile Floating Bottom Dock */}
      <LiquidMobileDock
        activeSection={activeSection}
        onSelect={(sec) => {
          setMobileDrawerOpen(false);
          setSection(sec);
        }}
        onOpenDrawer={() => setMobileDrawerOpen(true)}
      />

      {/* Mobile Full Studio Drawer ("More" sheet for touch screens) */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-full studio-glass rounded-t-3xl p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 border-t border-white/20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
                All Studio Workspaces
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="p-2 rounded-full bg-white/10 text-white"
                aria-label="Close workspace drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileDrawerOpen(false);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl p-3 min-h-[72px] text-[11px] font-medium border ${
                      active
                        ? "bg-[#2EE59D]/15 border-[#2EE59D]/50 text-[#2EE59D]"
                        : "bg-white/[0.04] border-white/10 text-white/80"
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="text-center leading-tight">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Non-intrusive Studio Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-[172px] lg:bottom-20 right-4 z-50 max-w-sm rounded-2xl px-4 py-3 text-xs font-medium shadow-2xl border backdrop-blur-xl pointer-events-none ${
            toastMessage.kind === "error"
              ? "bg-[#240a0f]/95 border-[#FF455E]/50 text-[#ff9aa7]"
              : toastMessage.kind === "success"
                ? "bg-[#072016]/95 border-[#2EE59D]/50 text-[#8ff5cb]"
                : "bg-[#121318]/95 border-white/20 text-white"
          }`}
        >
          {toastMessage.text}
        </div>
      )}
    </div>
  );
}

export default App;
