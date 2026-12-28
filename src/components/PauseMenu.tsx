import React, { useState } from 'react';
import {
  CloudSun,
  Home,
  Keyboard,
  Play,
  RotateCcw,
  Sliders,
  Volume2,
} from 'lucide-react';
import {
  GameSettings,
  GraphicsPreset,
  TIME_LABELS,
  TimeOfDayType,
  WaterQuality,
  WEATHER_LABELS,
  WeatherType,
} from '../types/game';
import { createGraphicsPreset, formatKeyCode } from '../systems/storage';

type PausePanel = 'menu' | 'weather' | 'graphics' | 'controls' | 'audio';

interface PauseMenuProps {
  settings: GameSettings;
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
  onUpdateSettings: (next: GameSettings) => void;
}

const WEATHERS: WeatherType[] = ['clear', 'cloudy', 'rain', 'heavy_rain', 'fog', 'snow'];
const TIMES: TimeOfDayType[] = ['sunrise', 'morning', 'afternoon', 'sunset', 'night'];
const PRESETS: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];

export const PauseMenu: React.FC<PauseMenuProps> = ({
  settings,
  onResume,
  onRestart,
  onMainMenu,
  onUpdateSettings,
}) => {
  const [panel, setPanel] = useState<PausePanel>('menu');

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/74 p-6"
      data-testid="pause-menu"
    >
      <div className="w-full max-w-[540px] rounded-2xl border border-white/14 bg-[#0c111a] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <h2 className="font-display text-xl font-bold tracking-[0.14em] text-white">
            {panel === 'menu'
              ? 'PAUSED'
              : panel === 'weather'
              ? 'WEATHER & TIME'
              : panel === 'graphics'
              ? 'GRAPHICS'
              : panel === 'controls'
              ? 'CONTROLS'
              : 'AUDIO'}
          </h2>
          {panel !== 'menu' && (
            <button
              type="button"
              onClick={() => setPanel('menu')}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              Back to Pause
            </button>
          )}
        </div>

        {panel === 'menu' && (
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={onResume}
              className="flex items-center justify-between rounded-lg bg-sky-500 px-5 py-3 font-display text-sm font-bold tracking-[0.12em] text-[#071019] hover:bg-sky-400"
            >
              <span className="flex items-center gap-3">
                <Play className="h-4 w-4 fill-current" />
                RESUME
              </span>
              <span className="text-[11px] font-sans font-semibold opacity-75">ESC</span>
            </button>

            <button
              type="button"
              onClick={onRestart}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-left font-display text-xs font-semibold tracking-[0.12em] text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="h-4 w-4 text-sky-400" />
              RESTART DRIVE
            </button>

            <button
              type="button"
              onClick={() => setPanel('weather')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-left font-display text-xs font-semibold tracking-[0.12em] text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <CloudSun className="h-4 w-4 text-sky-400" />
              WEATHER
            </button>

            <button
              type="button"
              onClick={() => setPanel('graphics')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-left font-display text-xs font-semibold tracking-[0.12em] text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <Sliders className="h-4 w-4 text-sky-400" />
              GRAPHICS
            </button>

            <button
              type="button"
              onClick={() => setPanel('controls')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-left font-display text-xs font-semibold tracking-[0.12em] text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <Keyboard className="h-4 w-4 text-sky-400" />
              CONTROLS
            </button>

            <button
              type="button"
              onClick={() => setPanel('audio')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-5 py-2.5 text-left font-display text-xs font-semibold tracking-[0.12em] text-slate-200 hover:bg-white/10 hover:text-white"
            >
              <Volume2 className="h-4 w-4 text-sky-400" />
              AUDIO
            </button>

            <button
              type="button"
              onClick={onMainMenu}
              className="mt-2 flex items-center gap-3 rounded-lg border border-rose-500/25 bg-rose-500/10 px-5 py-2.5 text-left font-display text-xs font-semibold tracking-[0.12em] text-rose-200 hover:bg-rose-500/20"
            >
              <Home className="h-4 w-4 text-rose-400" />
              MAIN MENU
            </button>
          </div>
        )}

        {panel === 'weather' && (
          <div className="mt-5 flex flex-col gap-5">
            <div>
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Weather Condition
              </span>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {WEATHERS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, weather: w })}
                    className={`rounded-md py-2 text-xs font-medium ${
                      settings.weather === w
                        ? 'bg-sky-500 text-[#071019] font-semibold'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12'
                    }`}
                  >
                    {WEATHER_LABELS[w]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Time of Day
              </span>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {TIMES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, timeOfDay: t })}
                    className={`rounded-md py-2 text-xs font-medium ${
                      settings.timeOfDay === t
                        ? 'bg-sky-500 text-[#071019] font-semibold'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12'
                    }`}
                  >
                    {TIME_LABELS[t]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {panel === 'graphics' && (
          <div className="mt-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">Quality Preset</span>
              <div className="flex gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        graphics: createGraphicsPreset(p, settings.graphics),
                      })
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize ${
                      settings.graphics.preset === p
                        ? 'bg-sky-500 text-[#071019]'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="pause-view-dist" className="text-slate-200">
                  View Distance
                </label>
                <span className="font-mono-num text-sky-400">
                  {settings.graphics.viewDistance} m
                </span>
              </div>
              <input
                id="pause-view-dist"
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
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">Water Quality</span>
              <div className="flex gap-1.5">
                {(['low', 'medium', 'high'] as WaterQuality[]).map((wq) => (
                  <button
                    key={wq}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        graphics: { ...settings.graphics, waterQuality: wq },
                      })
                    }
                    className={`rounded-md px-3 py-1 text-xs font-semibold capitalize ${
                      settings.graphics.waterQuality === wq
                        ? 'bg-sky-500 text-[#071019]'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12'
                    }`}
                  >
                    {wq}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.graphics.ambientOcclusion}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      graphics: { ...settings.graphics, ambientOcclusion: e.target.checked },
                    })
                  }
                  className="h-4 w-4 rounded accent-sky-400"
                />
                <span>Ambient Occlusion</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.graphics.reflections}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      graphics: { ...settings.graphics, reflections: e.target.checked },
                    })
                  }
                  className="h-4 w-4 rounded accent-sky-400"
                />
                <span>Reflections</span>
              </label>
              <label className="col-span-2 flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.graphics.showFps}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      graphics: { ...settings.graphics, showFps: e.target.checked },
                    })
                  }
                  className="h-4 w-4 rounded accent-sky-400"
                />
                <span>Show Live FPS Counter</span>
              </label>
            </div>
          </div>
        )}

        {panel === 'controls' && (
          <div className="mt-5 grid grid-cols-2 gap-2 text-xs">
            {(
              [
                ['Accelerate', settings.keyBindings.accelerate],
                ['Brake / Reverse', settings.keyBindings.brake],
                ['Steer Left', settings.keyBindings.steerLeft],
                ['Steer Right', settings.keyBindings.steerRight],
                ['Handbrake', settings.keyBindings.handbrake],
                ['Switch Camera', settings.keyBindings.camera],
                ['Reset Vehicle', settings.keyBindings.reset],
                ['Headlights', settings.keyBindings.headlights],
                ['Toggle HUD', settings.keyBindings.hud],
                ['Toggle Map', settings.keyBindings.map],
              ] as const
            ).map(([name, code]) => (
              <div
                key={name}
                className="flex items-center justify-between rounded-md bg-white/5 px-3 py-2"
              >
                <span className="text-slate-300">{name}</span>
                <span className="font-mono-num font-semibold text-sky-300">
                  {formatKeyCode(code)}
                </span>
              </div>
            ))}
          </div>
        )}

        {panel === 'audio' && (
          <div className="mt-5 flex flex-col gap-4">
            {(
              [
                ['masterVolume', 'Master Volume'],
                ['engineVolume', 'Engine Volume'],
                ['environmentVolume', 'Environment Volume'],
                ['musicVolume', 'Music Volume'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="flex flex-col gap-1">
                <div className="flex justify-between text-xs">
                  <label htmlFor={`pause-${field}`} className="text-slate-200">
                    {label}
                  </label>
                  <span className="font-mono-num text-sky-400">
                    {Math.round(settings.audio[field] * 100)}%
                  </span>
                </div>
                <input
                  id={`pause-${field}`}
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.audio[field]}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      audio: { ...settings.audio, [field]: parseFloat(e.target.value) },
                    })
                  }
                />
              </div>
            ))}

            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.audio.muted}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    audio: { ...settings.audio, muted: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded accent-sky-400"
              />
              <span>Mute All Audio</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
