import { useCallback, useEffect, useRef, useState } from 'react';
import { AboutModal } from './components/AboutModal';
import { DrivingHud } from './components/DrivingHud';
import { GarageOverlay } from './components/GarageOverlay';
import { MainMenu } from './components/MainMenu';
import { PauseMenu } from './components/PauseMenu';
import { PerfOverlay } from './components/PerfOverlay';
import { SettingsModal } from './components/SettingsModal';
import { WorldWeatherModal } from './components/WorldWeatherModal';
import { OpenDriveEngine } from './engine/OpenDriveEngine';
import { loadSettings, saveSettings } from './systems/storage';
import {
  CarCustomization,
  GameScreen,
  GameSettings,
  HudTelemetry,
  MinimapMode,
} from './types/game';

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  rpm: 850,
  maxRpm: 7200,
  redlineRpm: 6800,
  gear: 'P',
  gearMode: 'P',
  throttle: 0,
  brake: 0,
  handbrake: false,
  headlightsOn: false,
  cameraMode: 'third_person',
  weather: 'clear',
  timeOfDay: 'morning',
  clockHours: 9.6,
  region: 'mountain',
  fps: 60,
  drawCalls: 0,
  triangles: 0,
  x: -95,
  z: -860,
  heading: 0,
  offRoad: false,
  driftIntensity: 0,
  distanceMeters: 0,
  steerNormalized: 0,
  autodrive: false,
  airborne: false,
  waterDepth: 0,
  inDeepWater: false,
  waterSplashIntensity: 0,
  roadPreview: [
    { x: 0, y: 0 },
    { x: 0, y: 0.2 },
    { x: 0, y: 0.4 },
    { x: 0, y: 0.6 },
    { x: 0, y: 0.8 },
    { x: 0, y: 1 },
  ],
};

function isAutostartRequested(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [screen, setScreen] = useState<GameScreen>(() =>
    isAutostartRequested() ? 'playing' : 'title',
  );
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [minimapMode, setMinimapMode] = useState<MinimapMode>('normal');
  const [showHud, setShowHud] = useState<boolean>(() => loadSettings().display.showHud);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<OpenDriveEngine | null>(null);
  const screenRef = useRef<GameScreen>(screen);
  screenRef.current = screen;

  // Sync game state to document.body.dataset.state for accessibility & testing
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    setShowHud(next.display.showHud);
    saveSettings(next);
    engineRef.current?.updateSettings(next);
  }, []);

  const handleStartDriving = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.unlockAudio();
    document.body.dataset.state = 'playing';
    setScreen('playing');
    engineRef.current?.setScreen('playing');
  }, []);

  const handleNavigate = useCallback((nextScreen: GameScreen) => {
    engineRef.current?.unlockAudio();
    setScreen(nextScreen);
    engineRef.current?.setScreen(nextScreen);
  }, []);

  const handleTogglePause = useCallback(() => {
    setScreen((prev) => {
      const next = prev === 'playing' ? 'paused' : prev === 'paused' ? 'playing' : prev;
      engineRef.current?.setScreen(next);
      return next;
    });
  }, []);

  const handleCycleMinimap = useCallback(() => {
    setMinimapMode((prev) =>
      prev === 'normal' ? 'enlarged' : prev === 'enlarged' ? 'hidden' : 'normal',
    );
  }, []);

  const handleToggleHud = useCallback(() => {
    setShowHud((prev) => !prev);
  }, []);

  // Mount Three.js WebGL Engine exactly once in isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialSettings = loadSettings();
    const initialScreen: GameScreen = isAutostartRequested() ? 'playing' : 'title';

    const engine = new OpenDriveEngine(mount, initialSettings, initialScreen, {
      onTelemetry: (t) => setTelemetry(t),
      onTogglePause: () => handleTogglePause(),
      onToggleHud: () => handleToggleHud(),
      onToggleMap: () => handleCycleMinimap(),
      onCameraChange: () => {},
      onHeadlightsChange: () => {},
    });

    engineRef.current = engine;
    engine.setScreen(initialScreen);

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleCycleMinimap, handleToggleHud, handleTogglePause]);

  // Title Screen Enter/Space keyboard shortcut to start immediately
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (screenRef.current !== 'title') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT') return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleStartDriving();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStartDriving]);

  const handleGaragePreview = useCallback((c: CarCustomization) => {
    engineRef.current?.previewCustomization(c);
  }, []);

  const handleGarageApply = useCallback(
    (c: CarCustomization) => {
      handleUpdateSettings({
        ...settings,
        customization: c,
      });
    },
    [handleUpdateSettings, settings],
  );

  const handleRestartDrive = useCallback(() => {
    engineRef.current?.restartDrive();
    setScreen('playing');
    engineRef.current?.setScreen('playing');
  }, []);

  const handleToggleMute = useCallback(() => {
    handleUpdateSettings({
      ...settings,
      audio: { ...settings.audio, muted: !settings.audio.muted },
    });
  }, [handleUpdateSettings, settings]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0f14]">
      {/* Isolated WebGL Canvas Container (never re-rendered by HUD state changes) */}
      <div
        ref={canvasMountRef}
        data-testid="webgl-viewport"
        className="fixed inset-0 h-full w-full"
      />

      {/* Active Screen Overlay */}
      {screen === 'title' && (
        <MainMenu
          settings={settings}
          liveFps={telemetry.fps}
          onStartDriving={handleStartDriving}
          onNavigate={handleNavigate}
          onUpdateSettings={handleUpdateSettings}
        />
      )}

      {screen === 'garage' && (
        <GarageOverlay
          savedCustomization={settings.customization}
          onLivePreview={handleGaragePreview}
          onApply={handleGarageApply}
          onBack={() => handleNavigate('title')}
        />
      )}

      {screen === 'world_weather' && (
        <WorldWeatherModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onStartDriving={handleStartDriving}
          onBack={() => handleNavigate('title')}
        />
      )}

      {screen === 'settings' && (
        <SettingsModal
          settings={settings}
          onApply={handleUpdateSettings}
          onBack={() => handleNavigate('title')}
        />
      )}

      {screen === 'about' && <AboutModal onBack={() => handleNavigate('title')} />}

      {(screen === 'playing' || screen === 'paused') && (
        <DrivingHud
          telemetry={telemetry}
          settings={settings}
          showHud={showHud}
          isPaused={screen === 'paused'}
          minimapMode={minimapMode}
          onUpdateSettings={handleUpdateSettings}
          onTeleportRegion={(r) => engineRef.current?.teleportToRegion(r)}
          onCycleCamera={() => engineRef.current?.cycleCameraMode()}
          onSetCameraMode={(m) => engineRef.current?.setCameraMode(m)}
          onToggleHeadlights={() => engineRef.current?.toggleHeadlights()}
          onToggleAutodrive={() => engineRef.current?.toggleAutodrive()}
          onResetVehicle={() => engineRef.current?.resetVehicleToRoad()}
          onCycleMinimap={handleCycleMinimap}
          onToggleMute={handleToggleMute}
          onPause={handleTogglePause}
        />
      )}

      {screen === 'paused' && (
        <PauseMenu
          settings={settings}
          onResume={handleTogglePause}
          onRestart={handleRestartDrive}
          onMainMenu={() => handleNavigate('title')}
          onUpdateSettings={handleUpdateSettings}
        />
      )}

      <PerfOverlay
        fps={telemetry.fps}
        drawCalls={telemetry.drawCalls}
        triangles={telemetry.triangles}
      />
    </main>
  );
}
