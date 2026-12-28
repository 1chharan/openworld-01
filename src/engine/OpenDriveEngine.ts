import * as THREE from 'three';
import { PostProcessingPipeline } from './postProcessing';
import { SkyEnvironmentBaker } from './skyEnvironment';
import {
  BMW_SPECS,
  computeAutodriveInput,
  computeRoadPreviewCurve,
  createInitialVehicleState,
  stepVehiclePhysics,
  VehicleInput,
  VehicleState,
} from '../physics/vehiclePhysics';
import { ProceduralAudioSystem } from '../systems/audioSystem';
import { CameraSystem } from '../systems/cameraSystem';
import { getRainQualityProfile, RainQualityProfile } from '../systems/rainConfig';
import {
  GpuRainStreaks,
  TyreSpraySystem,
  WindshieldDropletsOverlay,
} from '../systems/rainEffects';
import { hoursToTimeOfDay, WeatherAndTimeController } from '../systems/weatherAndTime';
import {
  CameraMode,
  CarCustomization,
  GameScreen,
  GameSettings,
  HudTelemetry,
  RegionId,
  REGION_INFO,
} from '../types/game';
import { BmwVehicleRig, createBmwM4Model } from '../vehicle/bmwModel';
import { tryLoadGltfCarRig } from '../vehicle/gltfCarLoader';
import { findClosestRoadPoint } from '../world/roadNetwork';
import { createProceduralTextures, ProceduralTexturePack } from '../world/textures';
import { buildOpenWorld, GARAGE_ORIGIN, WorldEnvironment } from '../world/worldBuilder';

export interface EngineCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onTogglePause: () => void;
  onToggleHud: () => void;
  onToggleMap: () => void;
  onCameraChange: (mode: CameraMode) => void;
  onHeadlightsChange: (on: boolean) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class OpenDriveEngine {
  public readonly isSoftwareGl: boolean;
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTexturePack;
  private world: WorldEnvironment;
  private bmw: BmwVehicleRig;
  private weatherTime: WeatherAndTimeController;
  private gpuRain: GpuRainStreaks;
  private tyreSpray: TyreSpraySystem;
  private windshieldDroplets: WindshieldDropletsOverlay;
  private rainProfile: RainQualityProfile;
  private skyEnv: SkyEnvironmentBaker;
  private postProcessing: PostProcessingPipeline | null = null;
  private cameraSys: CameraSystem;
  private audio: ProceduralAudioSystem;

  private settings: GameSettings;
  private callbacks: EngineCallbacks;
  private screen: GameScreen = 'title';
  private carState: VehicleState;
  private headlightsOn = false;
  private autodrive = false;

  // Input state
  private keysHeld = new Set<string>();
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Loop & FPS pacing
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();
  private elapsedSec = 0;
  private lastRenderMs = 0;
  private fpsFrameCount = 0;
  private fpsSampleStart = performance.now();
  private measuredFps = 60;
  private lastTelemetryMs = 0;
  private resizeObserver: ResizeObserver;

  private _carPos = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    initialScreen: GameScreen,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.settings = structuredClone(initialSettings);
    this.screen = initialScreen;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    // 1. Renderer setup (respects software WebGL budget + hardware GPU high quality)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.settings.graphics.antiAliasing,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.settings.graphics.postProcessing ? 1.12 : 1.0;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.settings.graphics.shadowQuality !== 'off';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene (environment map baked below from the game's live procedural sky)
    this.scene = new THREE.Scene();

    // 3. Camera (6800m far plane for expanded 6.4km open world + distant alpine mountain horizon)
    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.15, 6800);
    this.applyRendererSize();

    // 4. Procedural Textures, Natural World, BMW M4, Weather & Audio
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildOpenWorld(this.textures, this.isSoftwareGl);
    this.scene.add(this.world.worldGroup);
    this.scene.add(this.world.garageGroup);

    this.bmw = createBmwM4Model(
      this.settings.customization,
      this.textures.contactShadow,
      this.isSoftwareGl,
    );
    this.scene.add(this.bmw.root);
    void this.trySwapGltfCar();

    this.weatherTime = new WeatherAndTimeController(
      this.scene,
      this.settings.weather,
      this.settings.timeOfDay,
      this.isSoftwareGl,
    );
    this.rainProfile = getRainQualityProfile(this.settings.graphics.preset);
    this.gpuRain = new GpuRainStreaks(this.isSoftwareGl);
    this.tyreSpray = new TyreSpraySystem(this.textures.cloudPuff);
    this.windshieldDroplets = new WindshieldDropletsOverlay();
    this.scene.add(this.gpuRain.mesh);
    this.scene.add(this.tyreSpray.mesh);
    this.scene.add(this.windshieldDroplets.mesh);

    this.skyEnv = new SkyEnvironmentBaker(this.renderer, this.world.skyUniforms);

    this.cameraSys = new CameraSystem();
    this.audio = new ProceduralAudioSystem(this.settings.audio);

    // Spawn BMW on scenic road in chosen region
    const startT = REGION_INFO[this.settings.startRegion].roadT;
    this.carState = createInitialVehicleState(startT);
    this.syncCarTransform();
    if (initialScreen === 'title') {
      this.cameraSys.snapToHeroMenu(this.camera, this.carState);
    } else {
      this.cameraSys.snapToVehicle(this.camera, this.carState, this.settings.gameplay.cameraDistance);
    }

    // Build EffectComposer post-processing stack on hardware GPUs
    if (!this.isSoftwareGl) {
      this.postProcessing = new PostProcessingPipeline(
        this.renderer,
        this.scene,
        this.camera,
        w,
        h,
        this.renderer.getPixelRatio(),
      );
    }

    // Apply graphics & density presets
    this.applyGraphicsSettings();

    // Sync initial lighting/sky, bake initial sky env map, stream chunks & render Frame 0 immediately
    this._carPos.set(this.carState.x, this.carState.y, this.carState.z);
    this.weatherTime.update(
      0.016,
      0,
      this.world,
      this._carPos,
      false,
      this.settings.graphics.viewDistance,
      this.screen === 'garage',
    );
    this.skyEnv.maybeUpdate(
      this.scene,
      this.weatherTime.currentHours,
      this.settings.weather,
      this.world.skyUniforms.uTopColor.value,
      this.world.skyUniforms.uHorizonColor.value,
      this.weatherTime.hemiLight.groundColor,
      true,
    );
    this.world.updateDynamicElements(
      0,
      0,
      this.carState.x,
      this.carState.z,
      this.settings.graphics.viewDistance,
    );
    this.gpuRain.update(
      0,
      this.weatherTime.rainAmount,
      this._carPos,
      0,
      0,
      this.rainProfile,
      this.world.skyUniforms.uHorizonColor.value,
      this.weatherTime.isNight,
      0,
    );
    this.windshieldDroplets.update(
      0,
      this.weatherTime.rainAmount,
      0,
      this.camera,
      this.cameraSys.mode,
      this.screen === 'playing',
      this.rainProfile,
      this.world.skyUniforms.uTopColor.value,
      this.world.skyUniforms.uHorizonColor.value,
      this.world.skyUniforms.uSunColor.value,
    );
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.renderFrame();

    // Bind DOM & window events
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.applyRendererSize());
    this.resizeObserver.observe(this.container);

    // Start render loop
    this.lastTimeMs = performance.now();
    this.scheduleNextFrame();
  }

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onWindowBlur = () => {
    this.keysHeld.clear();
    this.isDragging = false;
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.keysHeld.clear();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    // Do not hijack typing inside color inputs or form controls
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // Unlock Web Audio on first user interaction
    this.audio.unlockAndStart();

    if (e.code === 'Escape') {
      if (this.screen === 'playing' || this.screen === 'paused') {
        e.preventDefault();
        this.callbacks.onTogglePause();
      }
      return;
    }

    if (this.screen !== 'playing') return;

    const kb = this.settings.keyBindings;
    if (
      e.code === 'Space' ||
      e.code === kb.handbrake ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (e.code === kb.camera) {
        const nextMode = this.cameraSys.cycleMode();
        this.callbacks.onCameraChange(nextMode);
      } else if (e.code === kb.reset) {
        this.resetVehicleToRoad();
      } else if (e.code === kb.headlights) {
        this.toggleHeadlights();
      } else if (e.code === kb.hud) {
        this.callbacks.onToggleHud();
      } else if (e.code === kb.map) {
        this.callbacks.onToggleMap();
      } else if (e.code === 'KeyT') {
        this.toggleAutodrive();
      }
    }

    this.keysHeld.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysHeld.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.audio.unlockAndStart();
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.cameraSys.addOrbitDrag(dx, dy, this.screen, this.settings.gameplay.cameraSensitivity);
  };

  private onPointerUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    this.cameraSys.addZoom(e.deltaY, this.screen);
  };

  private renderFrame() {
    this.renderer.info.reset();
    if (this.postProcessing && this.settings.graphics.postProcessing) {
      this.postProcessing.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private applyRendererSize() {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 240);
    const basePr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const scale = this.isSoftwareGl ? 1 : this.settings.graphics.resolutionScale;
    const pr = Math.min(basePr * scale, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.postProcessing?.setSize(w, h, pr);
  }

  private applyGraphicsSettings() {
    const g = this.settings.graphics;
    this.applyRendererSize();

    // OutputPass reads renderer.toneMapping & toneMappingExposure (keeps ACES Filmic grading)
    this.renderer.toneMapping = g.postProcessing
      ? THREE.ACESFilmicToneMapping
      : THREE.LinearToneMapping;
    this.renderer.toneMappingExposure = g.postProcessing ? 0.98 : 0.84;

    this.postProcessing?.configure(g);

    // Reflections affect both sky environment map intensity & BMW paint/glass reflectivity
    this.scene.environmentIntensity = g.reflections ? 1.1 : 0.22;
    this.bmw.setReflections(g.reflections);

    // Real terrain & foliage Ambient Occlusion contrast
    this.world.setAmbientOcclusion(g.ambientOcclusion);

    if (!this.isSoftwareGl) {
      const shadowsOn = g.shadowQuality !== 'off';
      this.renderer.shadowMap.enabled = shadowsOn;
      this.weatherTime.sunLight.castShadow = shadowsOn;
      const size = g.shadowQuality === 'high' ? 2048 : g.shadowQuality === 'medium' ? 1024 : 512;
      const extent = g.shadowQuality === 'high' ? 96 : g.shadowQuality === 'medium' ? 76 : 58;
      const shadowCam = this.weatherTime.sunLight.shadow.camera;
      shadowCam.left = -extent;
      shadowCam.right = extent;
      shadowCam.top = extent;
      shadowCam.bottom = -extent;
      shadowCam.updateProjectionMatrix();
      this.weatherTime.sunLight.shadow.radius =
        g.shadowQuality === 'high' ? 3.0 : g.shadowQuality === 'medium' ? 2.0 : 1.0;

      if (this.weatherTime.sunLight.shadow.mapSize.width !== size) {
        this.weatherTime.sunLight.shadow.mapSize.set(size, size);
        this.weatherTime.sunLight.shadow.map?.dispose();
        this.weatherTime.sunLight.shadow.map = null;
      }
    }

    // Texture sharpness based on textureQuality across roads, bridges, terrain, and roadside barriers
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const targetAniso =
      g.textureQuality === 'high' ? maxAniso : g.textureQuality === 'medium' ? Math.min(4, maxAniso) : 1;
    const anisoTargets = [
      this.textures.asphaltMap,
      this.textures.bridgeDeckMap,
      this.textures.terrainGrassMap,
      this.textures.woodFenceMap,
      this.textures.metalGuardrailMap,
      this.textures.concreteBarrierMap,
    ];
    for (const tex of anisoTargets) {
      tex.anisotropy = targetAniso;
      tex.needsUpdate = true;
    }

    this.world.setVegetationDensity(g.grassDensity, g.treeDetail);
    this.world.setWaterQuality(g.waterQuality, g.reflections);

    // Scale rain streaks, wet-road puddle reflections/ripples, tyre spray & windshield droplets
    this.rainProfile = getRainQualityProfile(g.preset);
    this.world.puddleUniforms.uPuddleStrength.value = this.rainProfile.puddleReflectionStrength;
    this.world.puddleUniforms.uPuddleRipples.value = this.rainProfile.puddleRipples ? 1.0 : 0.0;
    if (!this.rainProfile.tyreSprayEnabled) {
      this.tyreSpray.clear();
    }
  }

  public setScreen(nextScreen: GameScreen) {
    const prev = this.screen;
    this.screen = nextScreen;
    this.keysHeld.clear();

    const enteringGarage = nextScreen === 'garage';
    this.world.worldGroup.visible = !enteringGarage;
    this.world.garageGroup.visible = enteringGarage;
    this.weatherTime.setVisibleForGarage(enteringGarage);
    if (enteringGarage) {
      this.gpuRain.mesh.visible = false;
      this.tyreSpray.mesh.visible = false;
      this.windshieldDroplets.mesh.visible = false;
    }

    if (enteringGarage) {
      this.scene.background = new THREE.Color(0x0d1117);
      this.bmw.root.position.copy(GARAGE_ORIGIN);
      this.bmw.root.rotation.set(0, 0, 0);
      this.bmw.frontLeftPivot.rotation.y = 0.24; // Hero turned-wheel showroom stance
      this.bmw.frontRightPivot.rotation.y = 0.24;
      this.bmw.setLights(false, false, false, false);
      this.bmw.headlightDrlMat.emissiveIntensity = 2.4;
      this.bmw.taillightMat.emissiveIntensity = 1.2;
    } else {
      this.scene.background = null;
      this.syncCarTransform();
      if (nextScreen === 'playing' && prev !== 'paused') {
        this.carState.parked = false;
        this.cameraSys.snapToVehicle(this.camera, this.carState, this.settings.gameplay.cameraDistance);
      } else if (nextScreen === 'title' && prev !== 'world_weather' && prev !== 'settings' && prev !== 'about') {
        this.cameraSys.snapToHeroMenu(this.camera, this.carState);
      }
    }

    this.audio.setPaused(nextScreen === 'paused');
  }

  public updateSettings(next: GameSettings) {
    const prev = this.settings;
    this.settings = structuredClone(next);

    if (prev.weather !== next.weather) {
      this.weatherTime.setWeather(next.weather);
    }
    if (prev.timeOfDay !== next.timeOfDay) {
      this.weatherTime.setTimeOfDay(next.timeOfDay);
      // Auto-turn on headlights at night for realistic visibility
      if (next.timeOfDay === 'night' && !this.headlightsOn) {
        this.headlightsOn = true;
        this.callbacks.onHeadlightsChange(true);
      }
    }
    if (prev.startRegion !== next.startRegion && this.screen !== 'playing' && this.screen !== 'paused') {
      this.teleportToRegion(next.startRegion);
    }

    this.bmw.applyCustomization(next.customization);
    this.audio.applySettings(next.audio);
    this.applyGraphicsSettings();
  }

  public previewCustomization(c: CarCustomization) {
    this.settings.customization = { ...c };
    this.bmw.applyCustomization(c);
  }

  private async trySwapGltfCar(explicitUrl?: string): Promise<boolean> {
    const loaded = await tryLoadGltfCarRig(
      this.settings.customization,
      this.textures.contactShadow,
      this.isSoftwareGl,
      explicitUrl,
    );
    if (!loaded || this.disposed) {
      loaded?.dispose();
      return false;
    }
    const prev = this.bmw;
    this.scene.remove(prev.root);
    this.bmw = loaded;
    this.bmw.setReflections(this.settings.graphics.reflections);
    this.scene.add(this.bmw.root);
    this.syncCarTransform();
    prev.dispose();
    return true;
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraSys.setMode(mode);
    this.callbacks.onCameraChange(mode);
  }

  public cycleCameraMode(): CameraMode {
    const m = this.cameraSys.cycleMode();
    this.callbacks.onCameraChange(m);
    return m;
  }

  public toggleHeadlights(): boolean {
    this.headlightsOn = !this.headlightsOn;
    this.callbacks.onHeadlightsChange(this.headlightsOn);
    return this.headlightsOn;
  }

  public toggleAutodrive(): boolean {
    this.autodrive = !this.autodrive;
    if (this.autodrive) {
      this.carState.parked = false;
    }
    return this.autodrive;
  }

  public teleportToRegion(region: RegionId) {
    this.autodrive = false;
    const prevDist = this.carState?.distanceMeters ?? 0;
    this.carState = createInitialVehicleState(REGION_INFO[region].roadT);
    this.carState.distanceMeters = prevDist;
    this.carState.parked = this.screen !== 'playing';
    this.syncCarTransform();
    this.world.updateDynamicElements(
      0,
      this.elapsedSec,
      this.carState.x,
      this.carState.z,
      this.settings.graphics.viewDistance,
    );
    this.cameraSys.snapToVehicle(this.camera, this.carState, this.settings.gameplay.cameraDistance);
  }

  public resetVehicleToRoad() {
    this.autodrive = false;
    const closest = findClosestRoadPoint(this.carState.x, this.carState.z);
    const laneOffset = 2.4;
    this.carState.x = closest.point.x + closest.point.nx * laneOffset;
    this.carState.z = closest.point.z + closest.point.nz * laneOffset;
    this.carState.y = closest.point.y;
    this.carState.heading = Math.atan2(closest.point.tx, closest.point.tz);
    this.carState.vx = 0;
    this.carState.vy = 0;
    this.carState.vz = 0;
    this.carState.yawRate = 0;
    this.carState.speedMs = 0;
    this.carState.speedKmh = 0;
    this.carState.pitch = 0;
    this.carState.roll = 0;
    this.carState.bodyPitchOffset = 0;
    this.carState.bodyRollOffset = 0;
    this.carState.suspensionBounce = 0;
    this.carState.suspVelocity = 0;
    this.carState.wheelCompression = [0, 0, 0, 0];
    this.carState.airborne = false;
    this.carState.lateralSlip = 0;
    this.carState.driftIntensity = 0;
    this.carState.collisionImpulse = 0;
    this.carState.waterDepth = 0;
    this.carState.inDeepWater = false;
    this.carState.waterSplashIntensity = 0;
    this.carState.barrierHit = false;
    this.carState.parked = false;
    this.carState.gearIndex = 0;
    this.carState.gearMode = 'N';
    this.carState.gearDisplay = 'N';
    this.carState.rpm = BMW_SPECS.idleRpm;
    this.syncCarTransform();
    this.cameraSys.snapToVehicle(this.camera, this.carState, this.settings.gameplay.cameraDistance);
  }

  public restartDrive() {
    this.teleportToRegion(this.settings.startRegion);
    this.carState.parked = false;
  }

  public unlockAudio() {
    this.audio.unlockAndStart();
  }

  private readVehicleInput(): VehicleInput {
    if (this.screen !== 'playing') {
      return { throttle: 0, brake: 0, steer: 0, handbrake: false };
    }
    const kb = this.settings.keyBindings;
    const throttle = this.keysHeld.has(kb.accelerate) || this.keysHeld.has('ArrowUp') ? 1 : 0;
    const brake = this.keysHeld.has(kb.brake) || this.keysHeld.has('ArrowDown') ? 1 : 0;
    const left = this.keysHeld.has(kb.steerLeft) || this.keysHeld.has('ArrowLeft') ? 1 : 0;
    const right = this.keysHeld.has(kb.steerRight) || this.keysHeld.has('ArrowRight') ? 1 : 0;
    const handbrake = this.keysHeld.has(kb.handbrake);

    // Disengage autodrive cleanly whenever the player manually steers or brakes
    if (this.autodrive && (left || right || brake || handbrake)) {
      this.autodrive = false;
    }
    if (this.autodrive && !throttle) {
      return computeAutodriveInput(this.carState, 68);
    }

    return {
      throttle,
      brake,
      steer: right - left,
      handbrake,
    };
  }

  private syncCarTransform() {
    const s = this.carState;
    this.bmw.root.position.set(s.x, s.y + s.suspensionBounce, s.z);
    this.bmw.root.rotation.order = 'YXZ';
    this.bmw.root.rotation.set(s.pitch, s.heading, s.roll);

    // Front wheel steer, 4-wheel rotation & independent per-wheel vertical suspension travel
    this.bmw.frontLeftPivot.rotation.y = s.steerAngle;
    this.bmw.frontRightPivot.rotation.y = s.steerAngle;
    for (let i = 0; i < 4; i++) {
      this.bmw.wheelMeshes[i].rotation.x = s.wheelSpin;
      this.bmw.wheelMeshes[i].position.y = s.wheelCompression[i];
    }

    // Steering wheel rotates physically inside cockpit!
    this.bmw.steeringWheel.rotation.z = s.steerAngle * 3.8;

    // Live illuminated cockpit RPM bar scale & color
    const rpmFrac = Math.min(1, Math.max(0.08, (s.rpm - 800) / 6400));
    this.bmw.rpmBarMesh.scale.x = rpmFrac;
    const rpmMat = this.bmw.rpmBarMesh.material as THREE.MeshStandardMaterial;
    if (s.rpm > 6300) {
      rpmMat.emissive.setHex(0xef4444);
      rpmMat.color.setHex(0xef4444);
    } else if (s.rpm > 4800) {
      rpmMat.emissive.setHex(0xf59e0b);
      rpmMat.color.setHex(0xf59e0b);
    } else {
      rpmMat.emissive.setHex(0x38bdf8);
      rpmMat.color.setHex(0x38bdf8);
    }

    // Active headlights, brake lights & reverse lights
    this.bmw.setLights(
      this.headlightsOn || this.weatherTime.isNight,
      s.brakingLights,
      s.reverseLights,
      this.weatherTime.isNight,
    );
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = () => {
    if (this.disposed) return;

    const now = performance.now();

    // Respect user FPS Limit on hardware GPUs (30, 60, 90, 120, or 0 = Unlimited)
    if (!this.isSoftwareGl && this.settings.graphics.fpsLimit > 0) {
      const minInterval = 1000 / this.settings.graphics.fpsLimit;
      if (now - this.lastRenderMs < minInterval - 0.8) {
        this.frameId = requestAnimationFrame(this.tick);
        return;
      }
    }
    this.lastRenderMs = now;

    const rawDt = (now - this.lastTimeMs) / 1000;
    this.lastTimeMs = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Measure live FPS over 500ms windows
    this.fpsFrameCount++;
    if (now - this.fpsSampleStart >= 500) {
      this.measuredFps = Math.round((this.fpsFrameCount * 1000) / (now - this.fpsSampleStart));
      this.fpsFrameCount = 0;
      this.fpsSampleStart = now;
    }

    const isPaused = this.screen === 'paused';
    const inGarage = this.screen === 'garage';

    if (!isPaused) {
      this.elapsedSec += dt;
    }

    const input = this.readVehicleInput();

    if (this.screen === 'playing') {
      stepVehiclePhysics(this.carState, input, dt, {
        weather: this.settings.weather,
        steeringSensitivity: this.settings.gameplay.steeringSensitivity,
        obstacles: this.world.getActiveObstacles(),
      });
      if (this.carState.waterSplashIntensity > 0.08) {
        this.world.emitWaterSplash(
          this.carState.x,
          this.carState.y,
          this.carState.z,
          this.carState.waterSplashIntensity,
          this.carState.vx,
          this.carState.vz,
        );
      }
      this.syncCarTransform();
    } else if (inGarage) {
      // Gentle showcase turntable plinth rotation
      this.world.garagePlinth.rotation.y += dt * 0.14;
    }

    this._carPos.set(this.carState.x, this.carState.y, this.carState.z);

    if (!isPaused) {
      this.weatherTime.update(
        dt,
        this.elapsedSec,
        this.world,
        this._carPos,
        this.settings.gameplay.dynamicTimeCycle && this.screen === 'playing',
        this.settings.graphics.viewDistance,
        inGarage,
        () => this.audio.playThunder(),
      );

      if (!inGarage) {
        if (this.weatherTime.lightningFlash < 0.05) {
          this.skyEnv.maybeUpdate(
            this.scene,
            this.weatherTime.currentHours,
            this.settings.weather,
            this.world.skyUniforms.uTopColor.value,
            this.world.skyUniforms.uHorizonColor.value,
            this.weatherTime.hemiLight.groundColor,
          );
        }
        this.world.updateDynamicElements(
          dt,
          this.elapsedSec,
          this.carState.x,
          this.carState.z,
          this.settings.graphics.viewDistance,
        );
      }

      this.cameraSys.update(
        this.camera,
        this.carState,
        this.screen,
        dt,
        this.elapsedSec,
        this.settings.gameplay.cameraDistance,
      );

      if (!inGarage) {
        this.gpuRain.update(
          this.elapsedSec,
          this.weatherTime.rainAmount,
          this._carPos,
          this.carState.vx,
          this.carState.vz,
          this.rainProfile,
          this.world.skyUniforms.uHorizonColor.value,
          this.weatherTime.isNight,
          this.weatherTime.lightningFlash,
        );
        this.tyreSpray.update(
          dt,
          this.carState,
          this.camera.quaternion,
          this.weatherTime.roadWetness,
          this.rainProfile,
          this.world.skyUniforms.uHorizonColor.value,
          this.weatherTime.isNight,
        );
        this.windshieldDroplets.update(
          this.elapsedSec,
          this.weatherTime.rainAmount,
          this.carState.speedKmh,
          this.camera,
          this.cameraSys.mode,
          this.screen === 'playing',
          this.rainProfile,
          this.world.skyUniforms.uTopColor.value,
          this.world.skyUniforms.uHorizonColor.value,
          this.world.skyUniforms.uSunColor.value,
        );
      }
    }

    this.audio.update(
      dt,
      this.carState,
      input.throttle,
      this.settings.weather,
      this.screen === 'playing',
      this.weatherTime.isNight,
    );

    this.renderFrame();

    // Throttled HUD telemetry update (~14Hz) so React never reconciles at 60Hz
    if (now - this.lastTelemetryMs >= 70) {
      this.lastTelemetryMs = now;
      this.callbacks.onTelemetry({
        speedKmh: this.carState.speedKmh,
        rpm: this.carState.rpm,
        maxRpm: 7200,
        redlineRpm: 6800,
        gear: this.carState.gearDisplay,
        gearMode: this.carState.gearMode,
        throttle: input.throttle,
        brake: input.brake,
        handbrake: input.handbrake,
        headlightsOn: this.headlightsOn || this.weatherTime.isNight,
        cameraMode: this.cameraSys.mode,
        weather: this.settings.weather,
        timeOfDay: hoursToTimeOfDay(this.weatherTime.currentHours),
        clockHours: this.weatherTime.currentHours,
        region: this.carState.region,
        fps: this.measuredFps,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        x: this.carState.x,
        z: this.carState.z,
        heading: this.carState.heading,
        offRoad: this.carState.offRoad,
        driftIntensity: this.carState.driftIntensity,
        distanceMeters: this.carState.distanceMeters,
        steerNormalized: Math.max(-1, Math.min(1, -this.carState.steerAngle / BMW_SPECS.maxSteerRad)),
        autodrive: this.autodrive,
        airborne: this.carState.airborne,
        waterDepth: this.carState.waterDepth,
        inDeepWater: this.carState.inDeepWater,
        waterSplashIntensity: this.carState.waterSplashIntensity,
        roadPreview: computeRoadPreviewCurve(
          this.carState,
          Math.max(-1, Math.min(1, -this.carState.steerAngle / BMW_SPECS.maxSteerRad)),
        ),
      });
    }

    this.scheduleNextFrame();
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('webglcontextlost', this.onContextLost);

    this.audio.dispose();
    this.weatherTime.dispose();
    this.gpuRain.dispose();
    this.tyreSpray.dispose();
    this.windshieldDroplets.dispose();
    this.postProcessing?.dispose();
    this.skyEnv.dispose();
    this.bmw.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }
}
