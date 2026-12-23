import React, { useId } from "react";

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  accentColor?: string;
  formatValue?: (val: number) => string;
  defaultValue?: number;
  onChange: (value: number) => void;
  compact?: boolean;
  disabled?: boolean;
}

export const StudioSlider: React.FC<StudioSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit = "",
  accentColor = "#2EE59D",
  formatValue,
  defaultValue,
  onChange,
  compact = false,
  disabled = false,
}) => {
  const id = useId();
  const safeVal = Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const progress = max > min ? ((safeVal - min) / (max - min)) * 100 : 0;
  const formatted = formatValue
    ? formatValue(safeVal)
    : `${step >= 1 ? Math.round(safeVal) : safeVal.toFixed(step < 0.1 ? 2 : 1)}${unit}`;

  return (
    <div className={`flex flex-col ${compact ? "gap-1" : "gap-1.5"} w-full`}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <label
          htmlFor={id}
          className="font-medium tracking-wide text-white/75 truncate select-none cursor-pointer"
          onDoubleClick={() => {
            if (defaultValue !== undefined && !disabled) onChange(defaultValue);
          }}
          title={defaultValue !== undefined ? `${label} (double-click to reset)` : label}
        >
          {label}
        </label>
        <span className="tabular-nums font-mono text-[11px] text-white/90 bg-white/[0.06] px-1.5 py-0.5 rounded border border-white/[0.08]">
          {formatted}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={safeVal}
        disabled={disabled}
        aria-valuetext={formatted}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider disabled:opacity-40"
        style={
          {
            "--slider-progress": `${progress}%`,
            "--slider-fill-color": accentColor,
          } as React.CSSProperties
        }
      />
    </div>
  );
};
