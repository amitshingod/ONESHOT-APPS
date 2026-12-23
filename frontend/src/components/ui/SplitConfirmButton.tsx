import React, { useEffect, useState } from "react";
import { Check, Trash2, X } from "lucide-react";

interface SplitConfirmButtonProps {
  label?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  size?: "sm" | "md";
  icon?: React.ReactNode;
}

export const SplitConfirmButton: React.FC<SplitConfirmButtonProps> = ({
  label = "Delete",
  confirmLabel = "Confirm",
  onConfirm,
  size = "sm",
  icon,
}) => {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3600);
    return () => clearTimeout(t);
  }, [armed]);

  if (!armed) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setArmed(true);
        }}
        className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] hover:border-[#FF455E]/40 hover:bg-[#FF455E]/15 text-white/75 hover:text-[#FF5D73] transition-all cursor-pointer ${
          size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-xs font-medium"
        }`}
      >
        {icon || <Trash2 className="w-3.5 h-3.5" />}
        <span>{label}</span>
      </button>
    );
  }

  return (
    <div
      className="inline-flex items-center gap-1 rounded-full p-0.5 bg-black/70 border border-[#FF455E]/40 transition-all"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setArmed(false)}
        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium bg-white/10 text-white/80 hover:bg-white/20 cursor-pointer"
        aria-label="Cancel action"
      >
        <X className="w-3 h-3" />
        <span>Keep</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold bg-[#FF455E] text-white hover:bg-[#ff2c49] cursor-pointer shadow-[0_0_12px_rgba(255,69,94,0.45)]"
      >
        <Check className="w-3 h-3" />
        <span>{confirmLabel}</span>
      </button>
    </div>
  );
};
