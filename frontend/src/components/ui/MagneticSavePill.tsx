import React, { useRef, useState } from "react";
import { BookmarkCheck, Loader2, Save } from "lucide-react";

interface MagneticSavePillProps {
  status: "saved" | "saving" | "dirty";
  onSave: () => void;
}

export const MagneticSavePill: React.FC<MagneticSavePillProps> = ({ status, onSave }) => {
  const ref = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [pulse, setPulse] = useState(false);

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.14;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.18;
    setOffset({ x: Math.max(-5, Math.min(5, dx)), y: Math.max(-4, Math.min(4, dy)) });
  };

  const handleClick = () => {
    setPulse(true);
    setTimeout(() => setPulse(false), 380);
    onSave();
  };

  return (
    <button
      ref={ref}
      type="button"
      onClick={handleClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setOffset({ x: 0, y: 0 })}
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${pulse ? 0.95 : 1})`,
      }}
      className={`relative inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium transition-all duration-200 cursor-pointer border ${
        status === "saved"
          ? "bg-[#2EE59D]/10 border-[#2EE59D]/30 text-[#2EE59D] hover:bg-[#2EE59D]/15"
          : status === "saving"
            ? "bg-white/10 border-white/25 text-white"
            : "bg-amber-400/15 border-amber-400/40 text-amber-300 hover:bg-amber-400/20"
      }`}
      aria-label="Save current studio project"
    >
      {status === "saving" ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : status === "saved" ? (
        <BookmarkCheck className="w-3.5 h-3.5" />
      ) : (
        <Save className="w-3.5 h-3.5" />
      )}
      <span className="hidden sm:inline">
        {status === "saving" ? "Saving..." : status === "saved" ? "Saved" : "Save"}
      </span>
    </button>
  );
};
