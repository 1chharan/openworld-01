import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CloudSun,
  Info,
  Play,
  Settings,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import {
  CAR_COLOR_PRESETS,
  FpsLimitOption,
  GameScreen,
  GameSettings,
  GraphicsPreset,
  WEATHER_LABELS,
  WeatherType,
} from '../types/game';
import { createGraphicsPreset, getSupportedFpsOptions } from '../systems/storage';
import { BrandLogo } from './BrandLogo';

interface MainMenuProps {
  settings: GameSettings;
  liveFps: number;
  onStartDriving: () => void;
  onNavigate: (screen: GameScreen) => void;
  onUpdateSettings: (next: GameSettings) => void;
}

const WEATHER_LIST: WeatherType[] = ['clear', 'cloudy', 'rain', 'heavy_rain', 'fog', 'snow'];
const GRAPHICS_LIST: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];

export const MainMenu: React.FC<MainMenuProps> = ({
  settings,
  liveFps,
  onStartDriving,
  onNavigate,
  onUpdateSettings,
}) => {
  const [quickOpen, setQuickOpen] = useState(true);
  const fpsOptions = getSupportedFpsOptions();

  const setWeather = (weather: WeatherType) => {
    onUpdateSettings({ ...settings, weather });
  };

  const setGraphicsPreset = (preset: GraphicsPreset) => {
    onUpdateSettings({
      ...settings,
      graphics: createGraphicsPreset(preset, settings.graphics),
    });
  };

  const setFpsLimit = (fpsLimit: FpsLimitOption) => {
    onUpdateSettings({
      ...settings,
      graphics: { ...settings.graphics, fpsLimit },
    });
  };

  const toggleShowFps = () => {
    onUpdateSettings({
      ...settings,
      graphics: { ...settings.graphics, showFps: !settings.graphics.showFps },
    });
  };

  const setCarColor = (paintColor: string) => {
    onUpdateSettings({
      ...settings,
      customization: { ...settings.customization, paintColor },
    });
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 lg:p-8">
      {/* Subtle left edge atmospheric vignette for crisp typography contrast */}
      <div
        className="pointer-events-none fixed inset-y-0 left-0 w-[440px] -z-10"
        style={{
          background:
            'linear-gradient(90deg, rgba(8,12,18,0.88) 0%, rgba(8,12,18,0.52) 62%, rgba(8,12,18,0) 100%)',
        }}
      />

      {/* Top Row: Left Main Navigation Rail + Optional Live FPS Top-Right */}
      <div className="flex items-start justify-between">
        <div className="pointer-events-auto flex w-72 flex-col gap-7 pt-2">
          <BrandLogo />

          {/* Main Menu Options (Exact 5 requested entries) */}
          <nav aria-label="Main Menu" className="flex flex-col gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onStartDriving}
              className="group flex items-center justify-between rounded-lg bg-sky-500 px-5 py-3.5 text-left font-display text-sm font-bold tracking-[0.14em] text-[#071019] shadow-lg transition-colors duration-150 hover:bg-sky-400"
            >
              <span className="flex items-center gap-3">
                <Play className="h-4 w-4 fill-current" />
                PLAY
              </span>
              <span className="text-[11px] font-sans font-semibold opacity-75">
                Enter
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('garage')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0d131d]/82 px-5 py-3 text-left font-display text-sm font-semibold tracking-[0.12em] text-slate-100 transition-colors duration-150 hover:border-sky-400/50 hover:bg-[#151e2c]/90 hover:text-white"
            >
              <Wrench className="h-4 w-4 text-sky-400" />
              GARAGE
            </button>

            <button
              type="button"
              onClick={() => onNavigate('world_weather')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0d131d]/82 px-5 py-3 text-left font-display text-sm font-semibold tracking-[0.12em] text-slate-100 transition-colors duration-150 hover:border-sky-400/50 hover:bg-[#151e2c]/90 hover:text-white"
            >
              <CloudSun className="h-4 w-4 text-sky-400" />
              WORLD &amp; WEATHER
            </button>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0d131d]/82 px-5 py-3 text-left font-display text-sm font-semibold tracking-[0.12em] text-slate-100 transition-colors duration-150 hover:border-sky-400/50 hover:bg-[#151e2c]/90 hover:text-white"
            >
              <Settings className="h-4 w-4 text-sky-400" />
              SETTINGS
            </button>

            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0d131d]/82 px-5 py-3 text-left font-display text-sm font-semibold tracking-[0.12em] text-slate-100 transition-colors duration-150 hover:border-sky-400/50 hover:bg-[#151e2c]/90 hover:text-white"
            >
              <Info className="h-4 w-4 text-sky-400" />
              ABOUT
            </button>
          </nav>

          {/* Vehicle Identification Text (Unboxed clean metadata) */}
          <div className="flex flex-col gap-0.5 pt-1 text-xs text-slate-300/90 hud-text-shadow">
            <span className="font-semibold text-white">BMW M4 Competition (G82)</span>
            <span className="text-slate-300/75">
              3.0L Twin-Turbo I6 · 503 HP · V1 Open World
            </span>
          </div>
        </div>

        {/* Optional Live FPS Readout in top-right when enabled */}
        {settings.graphics.showFps && (
          <div
            className="font-mono-num text-xs font-semibold text-emerald-300 hud-text-shadow"
            data-testid="menu-fps-counter"
          >
            {liveFps} FPS
          </div>
        )}
      </div>

      {/* Bottom Dock: Opening Page Quick Settings Panel (Zero center viewport occlusion) */}
      <div className="pointer-events-auto mx-auto flex w-full max-w-[1140px] flex-col items-center">
        <button
          type="button"
          onClick={() => setQuickOpen((v) => !v)}
          className="flex items-center gap-2 rounded-t-lg border border-b-0 border-white/12 bg-[#0c121c]/90 px-4 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-white"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
          <span>Quick Setup</span>
          {quickOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>

        {quickOpen && (
          <div
            className="w-full rounded-xl border border-white/14 bg-[#0b1018]/92 px-5 py-4 shadow-2xl"
            data-testid="quick-settings-panel"
          >
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr_0.95fr_1.15fr_auto] lg:items-end">
              {/* A. Weather */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                  Weather
                </span>
                <div className="flex flex-wrap gap-1">
                  {WEATHER_LIST.map((w) => {
                    const active = settings.weather === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setWeather(w)}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                        }`}
                      >
                        {WEATHER_LABELS[w]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* B. Graphics Quality */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                    Graphics
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    Advanced
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {GRAPHICS_LIST.map((preset) => {
                    const active = settings.graphics.preset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGraphicsPreset(preset)}
                        className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors ${
                          active
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* C. FPS Settings */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                    FPS Cap
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.graphics.showFps}
                      onChange={toggleShowFps}
                      className="h-3.5 w-3.5 rounded accent-sky-400"
                    />
                    <span>Show FPS</span>
                  </label>
                </div>
                <div className="flex gap-1">
                  {fpsOptions.map((fps) => {
                    const active = settings.graphics.fpsLimit === fps;
                    return (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => setFpsLimit(fps)}
                        className={`flex-1 rounded-md py-1.5 text-xs font-mono-num font-medium transition-colors ${
                          active
                            ? 'bg-sky-500 text-[#071019] font-semibold'
                            : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                        }`}
                      >
                        {fps === 0 ? 'Max' : fps}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* D. Car Color */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                  BMW Paint
                </span>
                <div className="flex items-center gap-1.5">
                  {CAR_COLOR_PRESETS.map((preset) => {
                    const active =
                      settings.customization.paintColor.toLowerCase() === preset.hex.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-label={`Paint color ${preset.name}`}
                        title={preset.name}
                        onClick={() => setCarColor(preset.hex)}
                        className={`h-7 w-7 rounded-full border-2 transition-transform ${
                          active
                            ? 'scale-110 border-sky-400'
                            : 'border-white/25 hover:scale-105 hover:border-white/60'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      />
                    );
                  })}
                  <label
                    title="Custom Paint Color"
                    className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-dashed border-white/40 bg-white/10 text-[10px] font-semibold text-white hover:border-sky-400"
                  >
                    +
                    <input
                      type="color"
                      aria-label="Custom Car Paint Color"
                      value={settings.customization.paintColor}
                      onChange={(e) => setCarColor(e.target.value)}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </label>
                </div>
              </div>

              {/* E. Quick Start Button */}
              <button
                type="button"
                onClick={onStartDriving}
                className="flex h-10 items-center justify-center gap-2 rounded-lg bg-white px-5 font-display text-xs font-bold tracking-[0.14em] text-[#0b0f14] whitespace-nowrap transition-colors hover:bg-sky-300"
              >
                START DRIVING
              </button>
            </div>
          </div>
        )}

        {/* Single flat control hint line */}
        <div className="mt-2.5 flex items-center gap-3 text-[11px] text-slate-300/75 hud-text-shadow">
          <span>WASD Drive</span>
          <span aria-hidden="true">·</span>
          <span>Space Handbrake</span>
          <span aria-hidden="true">·</span>
          <span>C Camera</span>
          <span aria-hidden="true">·</span>
          <span>F Headlights</span>
          <span aria-hidden="true">·</span>
          <span>M Map</span>
          <span aria-hidden="true">·</span>
          <span>Esc Pause</span>
        </div>
      </div>
    </div>
  );
};
