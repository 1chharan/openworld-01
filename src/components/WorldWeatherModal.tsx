import React from 'react';
import { ArrowLeft, Play } from 'lucide-react';
import {
  GameSettings,
  REGION_INFO,
  RegionId,
  TIME_LABELS,
  TimeOfDayType,
  WEATHER_LABELS,
  WeatherType,
} from '../types/game';

interface WorldWeatherModalProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onStartDriving: () => void;
  onBack: () => void;
}

const WEATHERS: WeatherType[] = ['clear', 'cloudy', 'rain', 'heavy_rain', 'fog', 'snow'];
const TIMES: TimeOfDayType[] = ['sunrise', 'morning', 'afternoon', 'sunset', 'night'];
const REGIONS: RegionId[] = ['mountain', 'forest', 'lake', 'meadow'];

export const WorldWeatherModal: React.FC<WorldWeatherModalProps> = ({
  settings,
  onUpdateSettings,
  onStartDriving,
  onBack,
}) => {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6"
      data-testid="world-weather-overlay"
    >
      {/* Top Bar */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[0.14em] text-white hud-text-shadow">
            WORLD &amp; WEATHER
          </h1>
          <p className="mt-0.5 text-xs text-slate-300 hud-text-shadow">
            Live atmosphere preview · Changes update the 3D world immediately
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c121b]/90 px-4 py-2 text-xs font-semibold tracking-wider text-slate-200 transition-colors hover:border-sky-400/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          BACK TO MENU
        </button>
      </div>

      {/* Bottom Dock so the live 3D environment stays completely visible */}
      <div className="pointer-events-auto mx-auto w-full max-w-[1160px] rounded-xl border border-white/14 bg-[#0b1018]/92 px-6 py-5 shadow-2xl">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.15fr_1fr_1.4fr]">
          {/* Weather Selection */}
          <div className="flex flex-col gap-2.5">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Atmosphere &amp; Weather
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {WEATHERS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, weather: w })}
                  className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                    settings.weather === w
                      ? 'bg-sky-500 text-[#071019] font-semibold'
                      : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {WEATHER_LABELS[w]}
                </button>
              ))}
            </div>
          </div>

          {/* Time of Day & Dynamic Cycle */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Time of Day
              </span>
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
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
                <span>Dynamic Cycle</span>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TIMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, timeOfDay: t })}
                  className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                    settings.timeOfDay === t
                      ? 'bg-sky-500 text-[#071019] font-semibold'
                      : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {TIME_LABELS[t]}
                </button>
              ))}
            </div>
          </div>

          {/* Starting Natural Region */}
          <div className="flex flex-col gap-2.5">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Starting Region
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {REGIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, startRegion: r })}
                  className={`flex flex-col rounded-md px-3 py-2 text-left transition-colors ${
                    settings.startRegion === r
                      ? 'bg-sky-500/20 border border-sky-400 text-white'
                      : 'border border-white/8 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <span className="text-xs font-semibold">{REGION_INFO[r].name}</span>
                  <span className="text-[10px] text-slate-400 truncate">
                    {REGION_INFO[r].subtitle}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-end gap-3 border-t border-white/10 pt-3.5">
          <button
            type="button"
            onClick={onStartDriving}
            className="flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 font-display text-xs font-bold tracking-[0.12em] text-[#071019] transition-colors hover:bg-sky-400"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            DRIVE THIS WORLD
          </button>
        </div>
      </div>
    </div>
  );
};
