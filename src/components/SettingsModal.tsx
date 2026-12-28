import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, RotateCcw } from 'lucide-react';
import {
  DensityLevel,
  FpsLimitOption,
  GameSettings,
  GraphicsPreset,
  KeyBindings,
  ShadowQuality,
  SpeedUnit,
  TextureQuality,
  WaterQuality,
} from '../types/game';
import {
  createGraphicsPreset,
  DEFAULT_SETTINGS,
  formatKeyCode,
  getSupportedFpsOptions,
} from '../systems/storage';

type SettingsTab = 'graphics' | 'gameplay' | 'audio' | 'display' | 'controls';

interface SettingsModalProps {
  settings: GameSettings;
  onApply: (next: GameSettings) => void;
  onBack: () => void;
  initialTab?: SettingsTab;
}

const KEY_LABELS: Array<{ key: keyof KeyBindings; label: string }> = [
  { key: 'accelerate', label: 'Accelerate' },
  { key: 'brake', label: 'Brake / Reverse' },
  { key: 'steerLeft', label: 'Steer Left' },
  { key: 'steerRight', label: 'Steer Right' },
  { key: 'handbrake', label: 'Handbrake' },
  { key: 'camera', label: 'Switch Camera' },
  { key: 'reset', label: 'Reset Vehicle' },
  { key: 'headlights', label: 'Toggle Headlights' },
  { key: 'hud', label: 'Toggle HUD' },
  { key: 'map', label: 'Toggle / Enlarge Map' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onApply,
  onBack,
  initialTab = 'graphics',
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draft, setDraft] = useState<GameSettings>(() => structuredClone(settings));
  const [rebindingKey, setRebindingKey] = useState<keyof KeyBindings | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const fpsOptions = getSupportedFpsOptions();

  useEffect(() => {
    if (!rebindingKey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebindingKey(null);
        return;
      }
      setDraft((prev) => ({
        ...prev,
        keyBindings: {
          ...prev.keyBindings,
          [rebindingKey]: e.code,
        },
      }));
      setRebindingKey(null);
      setSavedNotice(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [rebindingKey]);

  const updateGraphics = (patch: Partial<GameSettings['graphics']>) => {
    setDraft((prev) => ({ ...prev, graphics: { ...prev.graphics, ...patch } }));
    setSavedNotice(false);
  };

  const applyPreset = (preset: GraphicsPreset) => {
    setDraft((prev) => ({
      ...prev,
      graphics: createGraphicsPreset(preset, prev.graphics),
    }));
    setSavedNotice(false);
  };

  const updateGameplay = (patch: Partial<GameSettings['gameplay']>) => {
    setDraft((prev) => ({ ...prev, gameplay: { ...prev.gameplay, ...patch } }));
    setSavedNotice(false);
  };

  const updateAudio = (patch: Partial<GameSettings['audio']>) => {
    setDraft((prev) => ({ ...prev, audio: { ...prev.audio, ...patch } }));
    setSavedNotice(false);
  };

  const updateDisplay = (patch: Partial<GameSettings['display']>) => {
    setDraft((prev) => ({ ...prev, display: { ...prev.display, ...patch } }));
    setSavedNotice(false);
  };

  const toggleFullscreen = async (wantFullscreen: boolean) => {
    updateDisplay({ fullscreen: wantFullscreen });
    try {
      if (wantFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else if (!wantFullscreen && document.fullscreenElement) {
        await document.exitFullscreen?.();
      }
    } catch {
      // Browser iframe may restrict fullscreen API; keep state cleanly synced
    }
  };

  const handleReset = () => {
    setDraft((prev) => ({
      ...structuredClone(DEFAULT_SETTINGS),
      customization: prev.customization,
    }));
    setSavedNotice(false);
  };

  const handleApply = () => {
    onApply(draft);
    setSavedNotice(true);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/78 p-6"
      data-testid="settings-modal"
    >
      <div className="flex max-h-[88vh] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl border border-white/14 bg-[#0c111a] shadow-2xl">
        {/* Header + Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
          <h1 className="font-display text-xl font-bold tracking-[0.14em] text-white">
            SETTINGS
          </h1>

          <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1" role="tablist">
            {(['graphics', 'gameplay', 'audio', 'display', 'controls'] as SettingsTab[]).map(
              (t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold tracking-wider uppercase transition-colors ${
                    tab === t
                      ? 'bg-sky-500 text-[#071019]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t}
                </button>
              ),
            )}
          </div>
        </div>

        {/* Content Scroll Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {tab === 'graphics' && (
            <div className="flex flex-col gap-5">
              {/* Quality Preset Row */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold text-white">Quality Preset</div>
                  <div className="text-xs text-slate-400">
                    Optimized for desktop GPUs (RTX 3050 4GB &amp; above)
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => applyPreset(p)}
                      className={`rounded-md px-4 py-1.5 text-xs font-semibold capitalize transition-colors ${
                        draft.graphics.preset === p
                          ? 'bg-sky-500 text-[#071019]'
                          : 'bg-white/7 text-slate-300 hover:bg-white/14'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-white/8 pt-4 md:grid-cols-2">
                {/* Resolution Scale */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="res-scale" className="font-medium text-slate-200">
                      Resolution Scale
                    </label>
                    <span className="font-mono-num text-sky-400">
                      {Math.round(draft.graphics.resolutionScale * 100)}%
                    </span>
                  </div>
                  <input
                    id="res-scale"
                    type="range"
                    min={0.6}
                    max={1.25}
                    step={0.05}
                    value={draft.graphics.resolutionScale}
                    onChange={(e) =>
                      updateGraphics({ resolutionScale: parseFloat(e.target.value) })
                    }
                  />
                </div>

                {/* View Distance */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="view-dist" className="font-medium text-slate-200">
                      View Distance
                    </label>
                    <span className="font-mono-num text-sky-400">
                      {draft.graphics.viewDistance} m
                    </span>
                  </div>
                  <input
                    id="view-dist"
                    type="range"
                    min={650}
                    max={3000}
                    step={50}
                    value={draft.graphics.viewDistance}
                    onChange={(e) =>
                      updateGraphics({ viewDistance: parseInt(e.target.value, 10) })
                    }
                  />
                </div>

                {/* Shadow Quality */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Shadow Quality</span>
                  <div className="flex gap-1">
                    {(['off', 'low', 'medium', 'high'] as ShadowQuality[]).map((sq) => (
                      <button
                        key={sq}
                        type="button"
                        onClick={() => updateGraphics({ shadowQuality: sq })}
                        className={`rounded px-2.5 py-1 text-xs capitalize ${
                          draft.graphics.shadowQuality === sq
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Texture Quality */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Texture Quality</span>
                  <div className="flex gap-1">
                    {(['low', 'medium', 'high'] as TextureQuality[]).map((tq) => (
                      <button
                        key={tq}
                        type="button"
                        onClick={() => updateGraphics({ textureQuality: tq })}
                        className={`rounded px-2.5 py-1 text-xs capitalize ${
                          draft.graphics.textureQuality === tq
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {tq}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Water Quality */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Water Quality</span>
                  <div className="flex gap-1">
                    {(['low', 'medium', 'high'] as WaterQuality[]).map((wq) => (
                      <button
                        key={wq}
                        type="button"
                        onClick={() => updateGraphics({ waterQuality: wq })}
                        className={`rounded px-2.5 py-1 text-xs capitalize ${
                          draft.graphics.waterQuality === wq
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {wq}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Grass Density */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Grass Density</span>
                  <div className="flex gap-1">
                    {(['low', 'medium', 'high', 'ultra'] as DensityLevel[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => updateGraphics({ grassDensity: d })}
                        className={`rounded px-2.5 py-1 text-xs capitalize ${
                          draft.graphics.grassDensity === d
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tree Detail */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Tree Detail</span>
                  <div className="flex gap-1">
                    {(['low', 'medium', 'high', 'ultra'] as DensityLevel[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => updateGraphics({ treeDetail: d })}
                        className={`rounded px-2.5 py-1 text-xs capitalize ${
                          draft.graphics.treeDetail === d
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* FPS Limit */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">FPS Limit</span>
                  <div className="flex gap-1">
                    {fpsOptions.map((fps: FpsLimitOption) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => updateGraphics({ fpsLimit: fps })}
                        className={`rounded px-2.5 py-1 text-xs font-mono-num ${
                          draft.graphics.fpsLimit === fps
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/7 text-slate-300 hover:bg-white/14'
                        }`}
                      >
                        {fps === 0 ? 'Unlimited' : fps}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Feature Toggles */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  {(
                    [
                      ['antiAliasing', 'Anti-Aliasing'],
                      ['reflections', 'Reflections'],
                      ['ambientOcclusion', 'Ambient Occlusion'],
                      ['postProcessing', 'Post-Processing'],
                      ['showFps', 'Show Live FPS'],
                    ] as const
                  ).map(([field, label]) => (
                    <label
                      key={field}
                      className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={draft.graphics[field]}
                        onChange={(e) => updateGraphics({ [field]: e.target.checked })}
                        className="h-4 w-4 rounded accent-sky-400"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  <p className="col-span-2 text-[11px] text-slate-400">
                    All visual changes apply immediately upon clicking Apply (hardware MSAA updates on reload).
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'gameplay' && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <label htmlFor="steer-sens" className="font-medium text-slate-200">
                    Steering Sensitivity
                  </label>
                  <span className="font-mono-num text-sky-400">
                    {Math.round(draft.gameplay.steeringSensitivity * 100)}%
                  </span>
                </div>
                <input
                  id="steer-sens"
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={draft.gameplay.steeringSensitivity}
                  onChange={(e) =>
                    updateGameplay({ steeringSensitivity: parseFloat(e.target.value) })
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <label htmlFor="cam-sens" className="font-medium text-slate-200">
                    Camera Orbit Sensitivity
                  </label>
                  <span className="font-mono-num text-sky-400">
                    {Math.round(draft.gameplay.cameraSensitivity * 100)}%
                  </span>
                </div>
                <input
                  id="cam-sens"
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={draft.gameplay.cameraSensitivity}
                  onChange={(e) =>
                    updateGameplay({ cameraSensitivity: parseFloat(e.target.value) })
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <label htmlFor="cam-dist" className="font-medium text-slate-200">
                    Third-Person Camera Distance
                  </label>
                  <span className="font-mono-num text-sky-400">
                    {draft.gameplay.cameraDistance.toFixed(1)} m
                  </span>
                </div>
                <input
                  id="cam-dist"
                  type="range"
                  min={5.5}
                  max={10.5}
                  step={0.25}
                  value={draft.gameplay.cameraDistance}
                  onChange={(e) =>
                    updateGameplay({ cameraDistance: parseFloat(e.target.value) })
                  }
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Speed Units</span>
                <div className="flex gap-1.5">
                  {(['kmh', 'mph'] as SpeedUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => updateGameplay({ speedUnit: u })}
                      className={`rounded-md px-4 py-1.5 text-xs font-semibold uppercase ${
                        draft.gameplay.speedUnit === u
                          ? 'bg-sky-500 text-[#071019]'
                          : 'bg-white/7 text-slate-300 hover:bg-white/14'
                      }`}
                    >
                      {u === 'kmh' ? 'KM/H' : 'MPH'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.gameplay.dynamicTimeCycle}
                  onChange={(e) =>
                    updateGameplay({ dynamicTimeCycle: e.target.checked })
                  }
                  className="h-4 w-4 rounded accent-sky-400"
                />
                <span>Enable Dynamic Day &amp; Night Time Cycle while driving</span>
              </label>
            </div>
          )}

          {tab === 'audio' && (
            <div className="flex max-w-lg flex-col gap-5">
              {(
                [
                  ['masterVolume', 'Master Volume'],
                  ['engineVolume', 'Engine & Tyre Volume'],
                  ['environmentVolume', 'Environment (Wind, Rain, Nature)'],
                  ['musicVolume', 'Ambient Music Volume'],
                ] as const
              ).map(([field, label]) => (
                <div key={field} className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor={`audio-${field}`} className="font-medium text-slate-200">
                      {label}
                    </label>
                    <span className="font-mono-num text-sky-400">
                      {Math.round(draft.audio[field] * 100)}%
                    </span>
                  </div>
                  <input
                    id={`audio-${field}`}
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={draft.audio[field]}
                    onChange={(e) => updateAudio({ [field]: parseFloat(e.target.value) })}
                  />
                </div>
              ))}

              <label className="flex items-center gap-2.5 pt-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.audio.muted}
                  onChange={(e) => updateAudio({ muted: e.target.checked })}
                  className="h-4 w-4 rounded accent-sky-400"
                />
                <span>Mute All Audio</span>
              </label>
            </div>
          )}

          {tab === 'display' && (
            <div className="flex max-w-lg flex-col gap-5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-white">Display Mode</div>
                  <div className="text-xs text-slate-400">
                    Switch between browser fullscreen and windowed view
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleFullscreen(false)}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                      !draft.display.fullscreen
                        ? 'bg-sky-500 text-[#071019]'
                        : 'bg-white/7 text-slate-300 hover:bg-white/14'
                    }`}
                  >
                    Windowed
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFullscreen(true)}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                      draft.display.fullscreen
                        ? 'bg-sky-500 text-[#071019]'
                        : 'bg-white/7 text-slate-300 hover:bg-white/14'
                    }`}
                  >
                    Fullscreen
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between border-t border-white/8 pt-4 text-sm text-slate-200 cursor-pointer">
                <span>Show In-Game HUD (Speedometer, RPM, Minimap)</span>
                <input
                  type="checkbox"
                  checked={draft.display.showHud}
                  onChange={(e) => updateDisplay({ showHud: e.target.checked })}
                  className="h-4 w-4 rounded accent-sky-400"
                />
              </label>
            </div>
          )}

          {tab === 'controls' && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-slate-400">
                Desktop keyboard controls (Arrow keys also work for driving). Click any key to
                rebind, or press ESC to cancel.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {KEY_LABELS.map(({ key, label }) => {
                  const isListening = rebindingKey === key;
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-lg border border-white/8 bg-white/4 px-3.5 py-2.5"
                    >
                      <span className="text-xs font-medium text-slate-200">{label}</span>
                      <button
                        type="button"
                        onClick={() => setRebindingKey(key)}
                        className={`min-w-[74px] rounded-md px-3 py-1 text-center font-mono-num text-xs font-semibold transition-colors ${
                          isListening
                            ? 'bg-amber-400 text-[#071019]'
                            : 'border border-white/15 bg-[#121926] text-sky-300 hover:border-sky-400'
                        }`}
                      >
                        {isListening ? 'Press key...' : formatKeyCode(draft.keyBindings[key])}
                      </button>
                    </div>
                  );
                })}
                <div className="flex items-center justify-between rounded-lg border border-white/8 bg-white/4 px-3.5 py-2.5">
                  <span className="text-xs font-medium text-slate-200">Pause Menu</span>
                  <span className="min-w-[74px] rounded-md border border-white/10 bg-[#121926] px-3 py-1 text-center font-mono-num text-xs font-semibold text-slate-400">
                    ESC
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions: RESET / APPLY / BACK */}
        <div className="flex items-center justify-between border-t border-white/10 px-6 py-4">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-2 rounded-lg border border-white/12 bg-white/5 px-4 py-2 text-xs font-semibold tracking-wider text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            RESET
          </button>

          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-400">Settings applied</span>
            )}
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold tracking-wider text-slate-200 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              BACK
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2 font-display text-xs font-bold tracking-[0.12em] text-[#071019] hover:bg-sky-400"
            >
              <Check className="h-4 w-4" />
              APPLY
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
