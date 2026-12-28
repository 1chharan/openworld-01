import React, { useState } from 'react';
import { ArrowLeft, Check, RotateCcw } from 'lucide-react';
import {
  CAR_COLOR_PRESETS,
  CarCustomization,
  HeadlightStyle,
  PaintFinish,
  WHEEL_COLOR_PRESETS,
  WheelDesign,
} from '../types/game';
import { DEFAULT_CUSTOMIZATION } from '../systems/storage';

interface GarageOverlayProps {
  savedCustomization: CarCustomization;
  onLivePreview: (c: CarCustomization) => void;
  onApply: (c: CarCustomization) => void;
  onBack: () => void;
}

const FINISH_OPTIONS: Array<{ id: PaintFinish; label: string }> = [
  { id: 'metallic', label: 'Metallic' },
  { id: 'gloss', label: 'Gloss' },
  { id: 'satin', label: 'Satin' },
  { id: 'matte', label: 'Matte' },
];

const WHEEL_DESIGNS: Array<{ id: WheelDesign; label: string }> = [
  { id: 'y_spoke', label: 'M Y-Spoke' },
  { id: 'five_spoke', label: 'Track 5-Spoke' },
  { id: 'multi_spoke', label: 'Aero Multi' },
];

const HEADLIGHT_OPTIONS: Array<{ id: HeadlightStyle; label: string }> = [
  { id: 'laser_white', label: 'Laser White' },
  { id: 'motorsport_yellow', label: 'CSL Yellow' },
  { id: 'ice_blue', label: 'Ice Blue' },
];

export const GarageOverlay: React.FC<GarageOverlayProps> = ({
  savedCustomization,
  onLivePreview,
  onApply,
  onBack,
}) => {
  const [draft, setDraft] = useState<CarCustomization>({ ...savedCustomization });
  const [savedNotice, setSavedNotice] = useState(false);

  const updateDraft = (patch: Partial<CarCustomization>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setSavedNotice(false);
    onLivePreview(next);
  };

  const handleReset = () => {
    const def = { ...DEFAULT_CUSTOMIZATION };
    setDraft(def);
    setSavedNotice(false);
    onLivePreview(def);
  };

  const handleApply = () => {
    onApply(draft);
    setSavedNotice(true);
  };

  const handleBack = () => {
    // Restore saved customization if user didn't apply
    onLivePreview(savedCustomization);
    onBack();
  };

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6"
      data-testid="garage-overlay"
    >
      {/* Top Bar: Showroom Title & Orbit Instruction */}
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-bold tracking-[0.14em] text-white">
            GARAGE SHOWROOM
          </h1>
          <p className="text-xs text-slate-300">
            BMW M4 Competition G82 · Drag anywhere to orbit · Scroll to zoom
          </p>
        </div>

        <button
          type="button"
          onClick={handleBack}
          className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c121b]/90 px-4 py-2 text-xs font-semibold tracking-wider text-slate-200 transition-colors hover:border-sky-400/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          BACK TO MENU
        </button>
      </div>

      {/* Bottom Showroom Customization Dock (Center 3D car completely unobstructed) */}
      <div className="pointer-events-auto mx-auto w-full max-w-[1160px] rounded-xl border border-white/14 bg-[#0b1018]/92 px-6 py-4 shadow-2xl">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3 lg:grid-cols-6">
          {/* 1. Paint Color */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Paint Color
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {CAR_COLOR_PRESETS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={`Garage paint ${c.name}`}
                  title={c.name}
                  onClick={() => updateDraft({ paintColor: c.hex })}
                  className={`h-7 w-7 rounded-full border-2 transition-transform ${
                    draft.paintColor.toLowerCase() === c.hex.toLowerCase()
                      ? 'scale-110 border-sky-400'
                      : 'border-white/25 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <label
                title="Custom Color"
                className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-dashed border-white/40 bg-white/10 text-xs text-white hover:border-sky-400"
              >
                +
                <input
                  type="color"
                  aria-label="Custom Paint Hex"
                  value={draft.paintColor}
                  onChange={(e) => updateDraft({ paintColor: e.target.value })}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
            </div>
          </div>

          {/* 2. Paint Finish */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Paint Finish
            </span>
            <div className="grid grid-cols-2 gap-1">
              {FINISH_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updateDraft({ paintFinish: f.id })}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    draft.paintFinish === f.id
                      ? 'bg-sky-500 text-[#071019] font-semibold'
                      : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Wheel Color */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Wheel Color
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {WHEEL_COLOR_PRESETS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  aria-label={`Wheel color ${w.name}`}
                  title={w.name}
                  onClick={() => updateDraft({ wheelColor: w.hex })}
                  className={`h-7 w-7 rounded-full border-2 transition-transform ${
                    draft.wheelColor.toLowerCase() === w.hex.toLowerCase()
                      ? 'scale-110 border-sky-400'
                      : 'border-white/25 hover:scale-105'
                  }`}
                  style={{ backgroundColor: w.hex }}
                />
              ))}
            </div>
          </div>

          {/* 4. Wheel Design */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Wheel Design
            </span>
            <div className="flex flex-col gap-1">
              {WHEEL_DESIGNS.map((wd) => (
                <button
                  key={wd.id}
                  type="button"
                  onClick={() => updateDraft({ wheelDesign: wd.id })}
                  className={`rounded-md px-2.5 py-1 text-left text-xs font-medium transition-colors ${
                    draft.wheelDesign === wd.id
                      ? 'bg-sky-500 text-[#071019] font-semibold'
                      : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {wd.label}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Window Tint */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="garage-window-tint"
                className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase"
              >
                Window Tint
              </label>
              <span className="font-mono-num text-xs text-slate-200">
                {Math.round(draft.windowTint * 100)}%
              </span>
            </div>
            <input
              id="garage-window-tint"
              type="range"
              min={0}
              max={0.85}
              step={0.05}
              value={draft.windowTint}
              onChange={(e) => updateDraft({ windowTint: parseFloat(e.target.value) })}
              className="mt-2 w-full"
            />
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>Clear</span>
              <span>Dark</span>
            </div>
          </div>

          {/* 6. Headlight Style */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Headlights
            </span>
            <div className="flex flex-col gap-1">
              {HEADLIGHT_OPTIONS.map((hl) => (
                <button
                  key={hl.id}
                  type="button"
                  onClick={() => updateDraft({ headlightStyle: hl.id })}
                  className={`rounded-md px-2.5 py-1 text-left text-xs font-medium transition-colors ${
                    draft.headlightStyle === hl.id
                      ? 'bg-sky-500 text-[#071019] font-semibold'
                      : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {hl.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Action Row: Reset to Default / Apply Changes / Back to Menu */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3.5">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-2 rounded-lg border border-white/12 bg-white/5 px-4 py-2 text-xs font-semibold tracking-wider text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            RESET TO DEFAULT
          </button>

          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-400">
                Customization saved
              </span>
            )}
            <button
              type="button"
              onClick={handleApply}
              className="flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2 font-display text-xs font-bold tracking-[0.12em] text-[#071019] transition-colors hover:bg-sky-400"
            >
              <Check className="h-4 w-4" />
              APPLY CHANGES
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
