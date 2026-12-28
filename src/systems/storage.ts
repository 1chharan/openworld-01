import {
  CarCustomization,
  FpsLimitOption,
  GameSettings,
  GraphicsPreset,
  GraphicsSettings,
  KeyBindings,
} from '../types/game';

const STORAGE_KEY = 'opendrive3d_v1_settings';

export const DEFAULT_CUSTOMIZATION: CarCustomization = {
  paintColor: '#134e9e',
  paintFinish: 'metallic',
  wheelColor: '#cfd6df',
  wheelDesign: 'y_spoke',
  windowTint: 0.42,
  headlightStyle: 'laser_white',
};

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  accelerate: 'KeyW',
  brake: 'KeyS',
  steerLeft: 'KeyA',
  steerRight: 'KeyD',
  handbrake: 'Space',
  camera: 'KeyC',
  reset: 'KeyR',
  headlights: 'KeyF',
  hud: 'KeyH',
  map: 'KeyM',
};

export function createGraphicsPreset(
  preset: GraphicsPreset,
  current?: Partial<GraphicsSettings>,
): GraphicsSettings {
  const fpsLimit: FpsLimitOption = current?.fpsLimit ?? 60;
  const showFps = current?.showFps ?? false;

  switch (preset) {
    case 'low':
      return {
        preset: 'low',
        resolutionScale: 0.75,
        shadowQuality: 'off',
        textureQuality: 'low',
        waterQuality: 'low',
        antiAliasing: false,
        ambientOcclusion: false,
        reflections: false,
        viewDistance: 1000,
        grassDensity: 'low',
        treeDetail: 'low',
        postProcessing: false,
        fpsLimit,
        showFps,
      };
    case 'medium':
      return {
        preset: 'medium',
        resolutionScale: 0.9,
        shadowQuality: 'low',
        textureQuality: 'medium',
        waterQuality: 'medium',
        antiAliasing: true,
        ambientOcclusion: false,
        reflections: true,
        viewDistance: 1550,
        grassDensity: 'medium',
        treeDetail: 'medium',
        postProcessing: true,
        fpsLimit,
        showFps,
      };
    case 'ultra':
      return {
        preset: 'ultra',
        resolutionScale: 1.15,
        shadowQuality: 'high',
        textureQuality: 'high',
        waterQuality: 'high',
        antiAliasing: true,
        ambientOcclusion: true,
        reflections: true,
        viewDistance: 2850,
        grassDensity: 'ultra',
        treeDetail: 'ultra',
        postProcessing: true,
        fpsLimit,
        showFps,
      };
    case 'high':
    default:
      return {
        preset: 'high',
        resolutionScale: 1.0,
        shadowQuality: 'medium',
        textureQuality: 'high',
        waterQuality: 'high',
        antiAliasing: true,
        ambientOcclusion: true,
        reflections: true,
        viewDistance: 2150,
        grassDensity: 'high',
        treeDetail: 'high',
        postProcessing: true,
        fpsLimit,
        showFps,
      };
  }
}

export const DEFAULT_SETTINGS: GameSettings = {
  weather: 'clear',
  timeOfDay: 'morning',
  startRegion: 'mountain',
  graphics: createGraphicsPreset('high'),
  gameplay: {
    steeringSensitivity: 1.0,
    cameraSensitivity: 1.0,
    cameraDistance: 7.4,
    speedUnit: 'kmh',
    dynamicTimeCycle: false,
  },
  audio: {
    masterVolume: 0.75,
    engineVolume: 0.85,
    environmentVolume: 0.7,
    musicVolume: 0.35,
    muted: false,
  },
  display: {
    fullscreen: false,
    showHud: true,
  },
  customization: { ...DEFAULT_CUSTOMIZATION },
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

export function mergeSettings(partial: Partial<GameSettings> | null | undefined): GameSettings {
  if (!partial || typeof partial !== 'object') {
    return structuredClone(DEFAULT_SETTINGS);
  }
  return {
    weather: partial.weather ?? DEFAULT_SETTINGS.weather,
    timeOfDay: partial.timeOfDay ?? DEFAULT_SETTINGS.timeOfDay,
    startRegion: partial.startRegion ?? DEFAULT_SETTINGS.startRegion,
    graphics: {
      ...DEFAULT_SETTINGS.graphics,
      ...(partial.graphics ?? {}),
    },
    gameplay: {
      ...DEFAULT_SETTINGS.gameplay,
      ...(partial.gameplay ?? {}),
    },
    audio: {
      ...DEFAULT_SETTINGS.audio,
      ...(partial.audio ?? {}),
    },
    display: {
      ...DEFAULT_SETTINGS.display,
      ...(partial.display ?? {}),
    },
    customization: {
      ...DEFAULT_SETTINGS.customization,
      ...(partial.customization ?? {}),
    },
    keyBindings: {
      ...DEFAULT_SETTINGS.keyBindings,
      ...(partial.keyBindings ?? {}),
    },
  };
}

export function loadSettings(): GameSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return structuredClone(DEFAULT_SETTINGS);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return mergeSettings(parsed);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function getSupportedFpsOptions(): FpsLimitOption[] {
  // Detect hardware refresh hints safely while always offering practical options
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  const options: FpsLimitOption[] = [30, 60];
  if (cores >= 4) options.push(90);
  if (cores >= 6) options.push(120);
  options.push(0); // Unlimited
  return options;
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPACE';
  if (code === 'ArrowUp') return 'UP';
  if (code === 'ArrowDown') return 'DOWN';
  if (code === 'ArrowLeft') return 'LEFT';
  if (code === 'ArrowRight') return 'RIGHT';
  if (code === 'Escape') return 'ESC';
  return code.toUpperCase();
}
