import React from "react";
import { Download, FolderKanban, Home, Layers, Menu, Orbit, Sliders, Sparkles, Waves } from "lucide-react";
import type { WorkspaceSection } from "../../types/studio";

interface LiquidMobileDockProps {
  activeSection: WorkspaceSection;
  onSelect: (section: WorkspaceSection) => void;
  onOpenDrawer: () => void;
}

const PRIMARY_MOBILE_TABS: { id: WorkspaceSection; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: "dashboard", label: "Home", icon: Home },
  { id: "separator", label: "AI Stems", icon: Sparkles },
  { id: "studio", label: "Studio", icon: Layers },
  { id: "spatial8d", label: "8D Audio", icon: Orbit },
];

export const LiquidMobileDock: React.FC<LiquidMobileDockProps> = ({
  activeSection,
  onSelect,
  onOpenDrawer,
}) => {
  const activeIdx = PRIMARY_MOBILE_TABS.findIndex((t) => t.id === activeSection);
  const bubbleLeftPct = activeIdx >= 0 ? activeIdx * 20 : 80;

  return (
    <nav
      aria-label="Mobile studio dock"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="relative mx-auto max-w-md studio-glass rounded-[28px] p-1.5 grid grid-cols-5 items-center pointer-events-auto border border-white/15">
        {/* Sliding smoked-glass refractive liquid bubble */}
        <div
          aria-hidden="true"
          className="absolute top-1.5 bottom-1.5 w-[20%] px-1 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] pointer-events-none"
          style={{ transform: `translateX(${(activeIdx >= 0 ? activeIdx : 4) * 100}%)` }}
        >
          <div className="w-full h-full rounded-[22px] bg-white/[0.11] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_20px_rgba(46,229,157,0.16)]" />
        </div>

        {PRIMARY_MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelect(tab.id)}
              aria-current={active ? "page" : undefined}
              className={`relative z-10 flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-[22px] text-[10px] font-medium transition-colors cursor-pointer ${
                active ? "text-[#2EE59D]" : "text-white/55 hover:text-white/85"
              }`}
            >
              <Icon className={`w-4 h-4 transition-transform duration-200 ${active ? "scale-110" : ""}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenDrawer}
          aria-current={activeIdx < 0 ? "page" : undefined}
          className={`relative z-10 flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-[22px] text-[10px] font-medium transition-colors cursor-pointer ${
            activeIdx < 0 ? "text-[#2EE59D]" : "text-white/55 hover:text-white/85"
          }`}
          data-testid="mobile-more-nav"
        >
          {activeSection === "multitrack" ? (
            <Waves className="w-4 h-4" />
          ) : activeSection === "effects" ? (
            <Sliders className="w-4 h-4" />
          ) : activeSection === "export" ? (
            <Download className="w-4 h-4" />
          ) : activeSection === "projects" ? (
            <FolderKanban className="w-4 h-4" />
          ) : (
            <Menu className="w-4 h-4" />
          )}
          <span>More</span>
        </button>
        <span className="sr-only">{bubbleLeftPct}</span>
      </div>
    </nav>
  );
};
