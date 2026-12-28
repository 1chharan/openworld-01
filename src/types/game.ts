export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'heavy_rain' | 'fog' | 'snow';

export type TimeOfDayType = 'sunrise' | 'morning' | 'afternoon' | 'sunset' | 'night';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';

export type TextureQuality = 'low' | 'medium' | 'high';

export type DensityLevel = 'low' | 'medium' | 'high' | 'ultra';

export type FpsLimitOption = 30 | 60 | 90 | 120 | 0; // 0 = Unlimited

export type SpeedUnit = 'kmh' | 'mph';

export type CameraMode = 'third_person' | 'cockpit' | 'cinematic';

export type MinimapMode = 'normal' | 'enlarged' | 'hidden';

export type RegionId = 'mountain' | 'forest' | 'lake' | 'meadow';

export type GameScreen = 'title' | 'playing' | 'paused' | 'garage' | 'world_weather' | 'settings' | 'about';

export type PaintFinish = 'metallic' | 'gloss' | 'matte' | 'satin';

export type WheelDesign = 'y_spoke' | 'five_spoke' | 'multi_spoke';

export type HeadlightStyle = 'laser_white' | 'motorsport_yellow' | 'ice_blue';

export interface CarColorPreset {
  id: string;
  name: string;
  hex: string;
}

export const CAR_COLOR_PRESETS: CarColorPreset[] = [
  { id: 'portimao_blue', name: 'Metallic Blue', hex: '#134e9e' },
  { id: 'sapphire_black', name: 'Black', hex: '#14171c' },
  { id: 'alpine_white', name: 'White', hex: '#e9edf2' },
  { id: 'toronto_red', name: 'Red', hex: '#b81d24' },
  { id: 'sky_silver', name: 'Silver', hex: '#9ea8b4' },
  { id: 'dravit_grey', name: 'Dark Grey', hex: '#383e46' },
];

export const WHEEL_COLOR_PRESETS: CarColorPreset[] = [
  { id: 'bi_color_silver', name: 'Machined Silver', hex: '#cfd6df' },
  { id: 'jet_black', name: 'Jet Black', hex: '#191d23' },
  { id: 'orbit_grey', name: 'Orbit Grey', hex: '#4b525e' },
  { id: 'frozen_gold', name: 'Frozen Gold', hex: '#b69553' },
  { id: 'bronze', name: 'Satin Bronze', hex: '#7c5d41' },
];

export interface CarCustomization {
  paintColor: string;
  paintFinish: PaintFinish;
  wheelColor: string;
  wheelDesign: WheelDesign;
  windowTint: number; // 0 (clear) to 0.85 (limo dark)
  headlightStyle: HeadlightStyle;
}

export type WaterQuality = 'low' | 'medium' | 'high';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  resolutionScale: number; // 0.6 to 1.25
  shadowQuality: ShadowQuality;
  textureQuality: TextureQuality;
  waterQuality: WaterQuality;
  antiAliasing: boolean;
  ambientOcclusion: boolean;
  reflections: boolean;
  viewDistance: number; // 650 to 3000
  grassDensity: DensityLevel;
  treeDetail: DensityLevel;
  postProcessing: boolean;
  fpsLimit: FpsLimitOption;
  showFps: boolean;
}

export interface GameplaySettings {
  steeringSensitivity: number; // 0.5 to 1.5
  cameraSensitivity: number; // 0.5 to 1.5
  cameraDistance: number; // 5.5 to 10.5
  speedUnit: SpeedUnit;
  dynamicTimeCycle: boolean;
}

export interface AudioSettings {
  masterVolume: number; // 0 to 1
  engineVolume: number;
  environmentVolume: number;
  musicVolume: number;
  muted: boolean;
}

export interface DisplaySettings {
  fullscreen: boolean;
  showHud: boolean;
}

export interface KeyBindings {
  accelerate: string;
  brake: string;
  steerLeft: string;
  steerRight: string;
  handbrake: string;
  camera: string;
  reset: string;
  headlights: string;
  hud: string;
  map: string;
}

export interface GameSettings {
  weather: WeatherType;
  timeOfDay: TimeOfDayType;
  startRegion: RegionId;
  graphics: GraphicsSettings;
  gameplay: GameplaySettings;
  audio: AudioSettings;
  display: DisplaySettings;
  customization: CarCustomization;
  keyBindings: KeyBindings;
}

export type GearDisplay = 'P' | 'R' | 'N' | 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6' | 'D7' | 'D8';

export interface HudTelemetry {
  speedKmh: number;
  rpm: number; // 850 to 7200
  maxRpm: number;
  redlineRpm: number;
  gear: GearDisplay;
  gearMode: 'P' | 'R' | 'N' | 'D';
  throttle: number;
  brake: number;
  handbrake: boolean;
  headlightsOn: boolean;
  cameraMode: CameraMode;
  weather: WeatherType;
  timeOfDay: TimeOfDayType;
  clockHours: number; // 0..24
  region: RegionId;
  fps: number;
  drawCalls: number;
  triangles: number;
  x: number;
  z: number;
  heading: number; // radians
  offRoad: boolean;
  driftIntensity: number;
  distanceMeters: number;
  steerNormalized: number; // -1 left .. +1 right
  autodrive: boolean;
  airborne: boolean;
  waterDepth: number;
  inDeepWater: boolean;
  waterSplashIntensity: number;
  roadPreview: Array<{ x: number; y: number }>;
}

export const REGION_INFO: Record<
  RegionId,
  { name: string; subtitle: string; roadT: number }
> = {
  mountain: {
    name: 'Emerald Ridge Overlook',
    subtitle: 'Rolling green hills descending toward the lake valley',
    roadT: 0.0,
  },
  lake: {
    name: 'Emerald Mirror Lake',
    subtitle: 'Expansive sapphire lake, forested shores & arched bridge',
    roadT: 0.172,
  },
  forest: {
    name: 'Whispering Pine Valley',
    subtitle: 'Dense alpine conifers, broadleaf groves, river & waterfall',
    roadT: 0.52,
  },
  meadow: {
    name: 'Sunlit Green Highlands',
    subtitle: 'Vast rolling grasslands, wildflowers & sweeping curves',
    roadT: 0.78,
  },
};

export const WEATHER_LABELS: Record<WeatherType, string> = {
  clear: 'Sunny',
  cloudy: 'Cloudy',
  rain: 'Rain',
  heavy_rain: 'Heavy Rain',
  fog: 'Fog',
  snow: 'Snow',
};

export const TIME_LABELS: Record<TimeOfDayType, string> = {
  sunrise: 'Sunrise',
  morning: 'Morning',
  afternoon: 'Afternoon',
  sunset: 'Sunset',
  night: 'Night',
};
