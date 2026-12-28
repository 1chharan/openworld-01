import React, { useEffect, useState } from 'react';
import {
  Camera,
  Car,
  CloudSun,
  Compass,
  Lightbulb,
  Map,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import { createGraphicsPreset } from '../systems/storage';
import {
  CameraMode,
  CAR_COLOR_PRESETS,
  DensityLevel,
  GameSettings,
  GraphicsPreset,
  HeadlightStyle,
  HudTelemetry,
  MinimapMode,
  PaintFinish,
  REGION_INFO,
  RegionId,
  TIME_LABELS,
  TimeOfDayType,
  WaterQuality,
  WEATHER_LABELS,
  WeatherType,
  WHEEL_COLOR_PRESETS,
  WheelDesign,
} from '../types/game';
import { Minimap } from './Minimap';
import { RpmTachometer } from './RpmTachometer';

type DrawerTab = 'world' | 'style' | 'vehicle' | null;

interface DrivingHudProps {
  telemetry: HudTelemetry;
  settings: GameSettings;
  showHud: boolean;
  isPaused?: boolean;
  minimapMode: MinimapMode;
  onUpdateSettings: (next: GameSettings) => void;
  onTeleportRegion: (region: RegionId) => void;
  onCycleCamera: () => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onToggleHeadlights: () => void;
  onToggleAutodrive: () => void;
  onResetVehicle: () => void;
  onCycleMinimap: () => void;
  onToggleMute: () => void;
  onPause: () => void;
}

const WEATHERS: WeatherType[] = ['clear', 'cloudy', 'rain', 'heavy_rain', 'fog', 'snow'];
const TIMES: TimeOfDayType[] = ['sunrise', 'morning', 'afternoon', 'sunset', 'night'];
const REGIONS: RegionId[] = ['mountain', 'lake', 'forest', 'meadow'];
const PRESETS: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];
const WATER_QUALITIES: WaterQuality[] = ['low', 'medium', 'high'];
const DENSITIES: DensityLevel[] = ['low', 'medium', 'high', 'ultra'];
const FINISHES: PaintFinish[] = ['metallic', 'gloss', 'satin', 'matte'];
const WHEEL_DESIGNS: Array<{ id: WheelDesign; label: string }> = [
  { id: 'y_spoke', label: 'Y-Spoke' },
  { id: 'five_spoke', label: '5-Spoke' },
  { id: 'multi_spoke', label: 'Aero' },
];
const HEADLIGHT_STYLES: Array<{ id: HeadlightStyle; label: string }> = [
  { id: 'laser_white', label: 'Laser' },
  { id: 'motorsport_yellow', label: 'CSL Yellow' },
  { id: 'ice_blue', label: 'Ice Blue' },
];
const CAMERAS: Array<{ id: CameraMode; label: string }> = [
  { id: 'third_person', label: 'Chase' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'cinematic', label: 'Cinematic' },
];

function formatClock(hours: number): string {
  const h = Math.floor(((hours % 24) + 24) % 24);
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const DrivingHud: React.FC<DrivingHudProps> = ({
  telemetry,
  settings,
  showHud,
  isPaused = false,
  minimapMode,
  onUpdateSettings,
  onTeleportRegion,
  onCycleCamera,
  onSetCameraMode,
  onToggleHeadlights,
  onToggleAutodrive,
  onResetVehicle,
  onCycleMinimap,
  onToggleMute,
  onPause,
}) => {
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab>(null);

  useEffect(() => {
    if (isPaused) {
      setActiveDrawer(null);
    }
  }, [isPaused]);

  if (!showHud) {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex items-start justify-end p-5">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          aria-label="Pause Menu"
          className="pointer-events-auto rounded-md border border-white/15 bg-[#0a0f16]/75 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#141c28]"
        >
          ESC · Menu (H to show HUD)
        </button>
      </div>
    );
  }

  const speedUnit = settings.gameplay.speedUnit;

  const distanceValue =
    speedUnit === 'mph'
      ? (telemetry.distanceMeters / 1609.344).toFixed(1)
      : (telemetry.distanceMeters / 1000).toFixed(1);
  const distanceUnitLabel = speedUnit === 'mph' ? 'MILES' : 'KILOMETERS';

  // Build smooth SVG path for the glowing curved road-ahead ribbon
  const previewPts = telemetry.roadPreview && telemetry.roadPreview.length >= 2
    ? telemetry.roadPreview
    : [
        { x: 0, y: 0 },
        { x: 0, y: 0.5 },
        { x: 0, y: 1 },
      ];
  const svgPoints = previewPts.map((p) => ({
    sx: 32 + p.x * 20,
    sy: 40 - p.y * 32,
  }));
  const ribbonPath = svgPoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.sx.toFixed(1)} ${pt.sy.toFixed(1)}`)
    .join(' ');
  const originPt = svgPoints[0];

  const toggleDrawer = (tab: Exclude<DrawerTab, null>) => {
    setActiveDrawer((prev) => (prev === tab ? null : tab));
  };

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5"
      data-testid="driving-hud"
    >
      {/* Top Row: Quiet unboxed atmosphere strip (left) + Optional Topographic Minimap (right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-white/95 hud-text-shadow">
            <span className="font-semibold">{REGION_INFO[telemetry.region].name}</span>
            <span className="text-white/45" aria-hidden="true">
              ·
            </span>
            <span className="text-white/85">{WEATHER_LABELS[telemetry.weather]}</span>
            <span className="text-white/45" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-num text-white/85">
              {TIME_LABELS[telemetry.timeOfDay]} {formatClock(telemetry.clockHours)}
            </span>
            {settings.graphics.showFps && (
              <>
                <span className="text-white/45" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-num text-emerald-300" data-testid="fps-counter">
                  {telemetry.fps} FPS
                </span>
              </>
            )}
          </div>
        </div>

        <Minimap
          x={telemetry.x}
          z={telemetry.z}
          heading={telemetry.heading}
          region={telemetry.region}
          mode={minimapMode}
          onCycleMode={onCycleMinimap}
        />
      </div>

      {/* Deep-Water Hydro-Lock Recovery Banner (shown only when stopped at deep water boundary) */}
      {telemetry.inDeepWater && (
        <div
          className="pointer-events-auto mx-auto flex items-center gap-4 rounded-xl border border-sky-400/40 bg-[#081320]/90 px-5 py-3 text-slate-100 shadow-2xl"
          role="alert"
          data-testid="water-recovery-banner"
        >
          <Waves className="h-5 w-5 shrink-0 text-sky-400" />
          <div className="flex flex-col">
            <span className="font-display text-xs font-bold tracking-[0.14em] uppercase text-white">
              Vehicle Stopped in Deep Water
            </span>
            <span className="text-[11px] text-slate-300">
              Press R or recover below to return safely to the scenic road.
            </span>
          </div>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onResetVehicle();
            }}
            className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 font-display text-[11px] font-bold tracking-[0.12em] uppercase text-[#071019] transition-colors hover:bg-sky-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Recover to Road
          </button>
        </div>
      )}

      {/* Bottom Area: Floating Translucent Drawer (when active) + Minimal Reference-Style Bottom HUD */}
      <div className="flex flex-col items-stretch gap-2">
        {/* In-Drive Compact Translucent Panel (anchored bottom-left so BMW M4 stays unobstructed) */}
        {activeDrawer && (
          <div
            className="pointer-events-auto self-start w-full max-w-[560px] rounded-xl border border-white/14 bg-[#0b1017]/86 px-5 py-3.5 text-slate-100 shadow-2xl"
            data-testid={`hud-drawer-${activeDrawer}`}
          >
            <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.2em] uppercase text-white">
                {activeDrawer === 'world' && (
                  <>
                    <CloudSun className="h-3.5 w-3.5 text-sky-300" />
                    <span>World &amp; Atmosphere</span>
                  </>
                )}
                {activeDrawer === 'style' && (
                  <>
                    <SlidersHorizontal className="h-3.5 w-3.5 text-sky-300" />
                    <span>Visual Style &amp; Camera</span>
                  </>
                )}
                {activeDrawer === 'vehicle' && (
                  <>
                    <Car className="h-3.5 w-3.5 text-sky-300" />
                    <span>BMW M4 Competition</span>
                  </>
                )}
              </div>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setActiveDrawer(null);
                }}
                aria-label="Close panel"
                className="rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {activeDrawer === 'world' && (
              <div className="flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium tracking-wider uppercase text-slate-400">
                    Weather
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {WEATHERS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({ ...settings, weather: w });
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          settings.weather === w
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {WEATHER_LABELS[w]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium tracking-wider uppercase text-slate-400">
                    Time of Day
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {TIMES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({ ...settings, timeOfDay: t });
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          settings.timeOfDay === t
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {TIME_LABELS[t]}
                      </button>
                    ))}
                    <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={settings.gameplay.dynamicTimeCycle}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            gameplay: {
                              ...settings.gameplay,
                              dynamicTimeCycle: e.target.checked,
                            },
                          })
                        }
                        className="h-3.5 w-3.5 rounded accent-sky-400"
                      />
                      <span>Cycle</span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5">
                  <span className="text-[11px] font-medium tracking-wider uppercase text-slate-400">
                    Explore Region
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {REGIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onTeleportRegion(r);
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          telemetry.region === r
                            ? 'border border-sky-400/50 bg-sky-500/20 text-sky-200'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {REGION_INFO[r].name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeDrawer === 'style' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Quality
                  </span>
                  <div className="flex gap-1">
                    {PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({
                            ...settings,
                            graphics: createGraphicsPreset(p, settings.graphics),
                          });
                        }}
                        className={`rounded px-2 py-1 text-[11px] capitalize ${
                          settings.graphics.preset === p
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Water
                  </span>
                  <div className="flex gap-1">
                    {WATER_QUALITIES.map((wq) => (
                      <button
                        key={wq}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({
                            ...settings,
                            graphics: { ...settings.graphics, waterQuality: wq },
                          });
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] capitalize ${
                          settings.graphics.waterQuality === wq
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {wq}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Camera
                  </span>
                  <div className="flex gap-1">
                    {CAMERAS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSetCameraMode(c.id);
                        }}
                        className={`rounded px-2.5 py-1 text-[11px] ${
                          telemetry.cameraMode === c.id
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Trees
                  </span>
                  <div className="flex gap-1">
                    {DENSITIES.map((d) => (
                      <button
                        key={d}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({
                            ...settings,
                            graphics: { ...settings.graphics, treeDetail: d },
                          });
                        }}
                        className={`rounded px-2 py-1 text-[11px] capitalize ${
                          settings.graphics.treeDetail === d
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="uppercase tracking-wider text-slate-400">View Distance</span>
                    <span className="font-mono-num text-slate-200">
                      {settings.graphics.viewDistance} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={650}
                    max={3000}
                    step={50}
                    value={settings.graphics.viewDistance}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        graphics: {
                          ...settings.graphics,
                          viewDistance: parseInt(e.target.value, 10),
                        },
                      })
                    }
                    aria-label="View Distance"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="uppercase tracking-wider text-slate-400">Cam Distance</span>
                    <span className="font-mono-num text-slate-200">
                      {settings.gameplay.cameraDistance.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5.5}
                    max={10.5}
                    step={0.25}
                    value={settings.gameplay.cameraDistance}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        gameplay: {
                          ...settings.gameplay,
                          cameraDistance: parseFloat(e.target.value),
                        },
                      })
                    }
                    aria-label="Camera Distance"
                  />
                </div>
              </div>
            )}

            {activeDrawer === 'vehicle' && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Paint &amp; Finish
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CAR_COLOR_PRESETS.map((c) => {
                      const active =
                        settings.customization.paintColor.toLowerCase() === c.hex.toLowerCase();
                      return (
                        <button
                          key={c.id}
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            onUpdateSettings({
                              ...settings,
                              customization: { ...settings.customization, paintColor: c.hex },
                            });
                          }}
                          aria-label={`Paint ${c.name}`}
                          className={`h-5 w-5 rounded-full border-2 ${
                            active ? 'border-white scale-110' : 'border-white/25'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      );
                    })}
                    <label className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-dashed border-white/40 text-[10px] text-white">
                      +
                      <input
                        type="color"
                        aria-label="Custom Paint Color"
                        value={settings.customization.paintColor}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            customization: {
                              ...settings.customization,
                              paintColor: e.target.value,
                            },
                          })
                        }
                        className="absolute inset-0 cursor-pointer opacity-0"
                      />
                    </label>
                    <div className="ml-2 flex gap-1">
                      {FINISHES.map((f) => (
                        <button
                          key={f}
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            onUpdateSettings({
                              ...settings,
                              customization: { ...settings.customization, paintFinish: f },
                            });
                          }}
                          className={`rounded px-2 py-0.5 text-[11px] capitalize ${
                            settings.customization.paintFinish === f
                              ? 'bg-white text-[#090e14] font-semibold'
                              : 'bg-white/8 text-slate-200 hover:bg-white/16'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    Wheels
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WHEEL_DESIGNS.map((wd) => (
                      <button
                        key={wd.id}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({
                            ...settings,
                            customization: { ...settings.customization, wheelDesign: wd.id },
                          });
                        }}
                        className={`rounded px-2 py-0.5 text-[11px] ${
                          settings.customization.wheelDesign === wd.id
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {wd.label}
                      </button>
                    ))}
                    <div className="ml-1 flex items-center gap-1">
                      {WHEEL_COLOR_PRESETS.map((wc) => (
                        <button
                          key={wc.id}
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.currentTarget.blur();
                            onUpdateSettings({
                              ...settings,
                              customization: { ...settings.customization, wheelColor: wc.hex },
                            });
                          }}
                          aria-label={`Wheel color ${wc.name}`}
                          className={`h-4 w-4 rounded-full border ${
                            settings.customization.wheelColor.toLowerCase() === wc.hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-white/25'
                          }`}
                          style={{ backgroundColor: wc.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] uppercase tracking-wider text-slate-400">
                      Lights
                    </span>
                    {HEADLIGHT_STYLES.map((hl) => (
                      <button
                        key={hl.id}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onUpdateSettings({
                            ...settings,
                            customization: { ...settings.customization, headlightStyle: hl.id },
                          });
                        }}
                        className={`rounded px-2 py-0.5 text-[11px] ${
                          settings.customization.headlightStyle === hl.id
                            ? 'bg-white text-[#090e14] font-semibold'
                            : 'bg-white/8 text-slate-200 hover:bg-white/16'
                        }`}
                      >
                        {hl.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onResetVehicle();
                    }}
                    className="flex items-center gap-1.5 rounded bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/18"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset to Road
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Serene Floating Reference-Style Telemetry Row + Whisper-Quiet Bottom Strip */}
        <div className="flex w-full flex-col gap-1">
          {/* FLOATING TELEMETRY ROW: Distance (left) · Glowing Curved Road Ribbon (center) · Speed (right) */}
          <div className="grid w-full grid-cols-3 items-end px-8 sm:px-16">
            {/* Floating Distance Readout */}
            <div className="flex flex-col items-start hud-text-shadow" data-testid="hud-distance">
              <span className="font-display text-2xl font-medium leading-none tracking-wide text-white/92 font-mono-num">
                {distanceValue}
              </span>
              <span className="mt-1 text-[10px] font-medium tracking-[0.22em] uppercase text-white/70">
                {distanceUnitLabel}
              </span>
            </div>

            {/* Iconic Curved Glowing White Road-Ahead & Trajectory Ribbon */}
            <div className="flex flex-col items-center justify-end pb-0.5">
              <svg
                width="64"
                height="46"
                viewBox="0 0 64 46"
                fill="none"
                aria-label="Road ahead indicator"
                className="overflow-visible"
              >
                <defs>
                  <filter id="ribbonGlow" x="-40%" y="-40%" width="180%" height="180%">
                    <feGaussianBlur stdDeviation="2.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                {/* Soft outer atmospheric halo */}
                <path
                  d={ribbonPath}
                  stroke="rgba(255,255,255,0.40)"
                  strokeWidth="6.0"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter="url(#ribbonGlow)"
                />
                {/* Crisp white core road ribbon */}
                <path
                  d={ribbonPath}
                  stroke="rgba(255,255,255,0.95)"
                  strokeWidth="3.0"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Base vehicle origin ring dot */}
                <circle
                  cx={originPt.sx}
                  cy={originPt.sy}
                  r="3.0"
                  fill="#0b1017"
                  stroke="#ffffff"
                  strokeWidth="1.7"
                />
              </svg>
            </div>

            {/* Forza-Inspired Digital Sports-Car RPM Tachometer, Gear & Speed Gauge */}
            <div className="flex justify-end" data-testid="speedometer-cluster">
              <RpmTachometer
                rpm={telemetry.rpm}
                maxRpm={telemetry.maxRpm}
                redlineRpm={telemetry.redlineRpm}
                speedKmh={telemetry.speedKmh}
                speedUnit={speedUnit}
                gear={telemetry.gear}
              />
            </div>
          </div>

          {/* WHISPER-QUIET BOTTOM EDGE STRIP: WORLD · STYLE · VEHICLE (left) · AUTODRIVE (center) · Icons (right) */}
          <div className="flex w-full items-center justify-between pt-1">
            <nav
              aria-label="In-drive quick controls"
              className="pointer-events-auto flex items-center gap-5 hud-text-shadow"
            >
              {(
                [
                  ['world', 'WORLD'],
                  ['style', 'STYLE'],
                  ['vehicle', 'VEHICLE'],
                ] as const
              ).map(([tab, label]) => {
                const active = activeDrawer === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    tabIndex={-1}
                    aria-expanded={active}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      toggleDrawer(tab);
                    }}
                    className={`border-b-2 pb-0.5 font-display text-[11px] font-semibold tracking-[0.24em] transition-colors ${
                      active
                        ? 'border-white text-white'
                        : 'border-transparent text-white/75 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleAutodrive();
              }}
              aria-pressed={telemetry.autodrive}
              title="Toggle Scenic Autodrive Cruise (T)"
              className={`pointer-events-auto flex items-center gap-1.5 rounded px-2.5 py-0.5 font-display text-[11px] font-semibold tracking-[0.26em] uppercase transition-colors hud-text-shadow ${
                telemetry.autodrive
                  ? 'bg-white/18 text-white ring-1 ring-white/50'
                  : 'text-white/72 hover:text-white'
              }`}
            >
              {telemetry.autodrive && <Compass className="h-3 w-3" />}
              <span>AUTODRIVE</span>
            </button>

            <div className="pointer-events-auto flex items-center gap-1.5 hud-text-shadow">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCycleCamera();
                }}
                aria-label="Switch Camera"
                title="Switch Camera (C)"
                className="flex h-7 w-7 items-center justify-center rounded text-white/75 transition-colors hover:bg-white/15 hover:text-white"
              >
                <Camera className="h-4 w-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleHeadlights();
                }}
                aria-label="Toggle Headlights"
                title="Toggle Headlights (F)"
                className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                  telemetry.headlightsOn
                    ? 'bg-sky-400/25 text-sky-200'
                    : 'text-white/75 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Lightbulb className="h-4 w-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCycleMinimap();
                }}
                aria-label="Toggle Minimap"
                title="Toggle / Enlarge Map (M)"
                className="flex h-7 w-7 items-center justify-center rounded text-white/75 transition-colors hover:bg-white/15 hover:text-white"
              >
                <Map className="h-4 w-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                aria-label={settings.audio.muted ? 'Unmute Audio' : 'Mute Audio'}
                title={settings.audio.muted ? 'Unmute Audio' : 'Mute Audio'}
                className="flex h-7 w-7 items-center justify-center rounded text-white/75 transition-colors hover:bg-white/15 hover:text-white"
              >
                {settings.audio.muted ? (
                  <VolumeX className="h-4 w-4 text-rose-300" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPause();
                }}
                aria-label="Settings and Pause Menu"
                title="Settings & Pause Menu (ESC)"
                className="flex h-7 w-7 items-center justify-center rounded text-white/75 transition-colors hover:bg-white/15 hover:text-white"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
