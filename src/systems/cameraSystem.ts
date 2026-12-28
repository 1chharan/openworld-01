import * as THREE from 'three';
import { VehicleState } from '../physics/vehiclePhysics';
import { CameraMode, GameScreen } from '../types/game';
import { clamp, lerp } from '../world/noise';
import { getDrivableHeight } from '../world/terrain';
import { GARAGE_ORIGIN } from '../world/worldBuilder';

export class CameraSystem {
  public mode: CameraMode = 'third_person';
  public garageYaw = 0.68;
  public garagePitch = 0.24;
  public garageRadius = 6.2;

  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private targetPos = new THREE.Vector3();
  private targetLook = new THREE.Vector3();
  private smoothedYaw = 0;
  private initialized = false;
  private cinematicAngle = 0.4;

  // Free-look offset in third-person when dragging mouse
  private lookOffsetYaw = 0;
  private lookOffsetPitch = 0;

  private _carQuat = new THREE.Quaternion();
  private _carEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private _localOffset = new THREE.Vector3();
  private _localLook = new THREE.Vector3();

  public cycleMode(): CameraMode {
    if (this.mode === 'third_person') this.mode = 'cockpit';
    else if (this.mode === 'cockpit') this.mode = 'cinematic';
    else this.mode = 'third_person';
    return this.mode;
  }

  public setMode(mode: CameraMode) {
    this.mode = mode;
  }

  public addOrbitDrag(dx: number, dy: number, screen: GameScreen, sensitivity: number) {
    const sens = 0.0055 * sensitivity;
    if (screen === 'garage') {
      this.garageYaw -= dx * sens;
      this.garagePitch = clamp(this.garagePitch + dy * sens, 0.08, 0.92);
    } else if (screen === 'playing' && this.mode === 'third_person') {
      this.lookOffsetYaw = clamp(this.lookOffsetYaw - dx * sens, -1.6, 1.6);
      this.lookOffsetPitch = clamp(this.lookOffsetPitch + dy * sens, -0.25, 0.45);
    }
  }

  public addZoom(deltaY: number, screen: GameScreen) {
    if (screen === 'garage') {
      this.garageRadius = clamp(this.garageRadius + deltaY * 0.004, 4.2, 9.5);
    }
  }

  public snapToHeroMenu(camera: THREE.PerspectiveCamera, car: VehicleState) {
    const orbitAngle = car.heading + 0.62;
    const radius = 7.4;
    const rightX = Math.cos(orbitAngle);
    const rightZ = -Math.sin(orbitAngle);
    this.currentPos.set(
      car.x + Math.sin(orbitAngle) * radius,
      car.y + 1.85,
      car.z + Math.cos(orbitAngle) * radius,
    );
    this.currentLook.set(
      car.x - rightX * 1.35,
      car.y + 0.72,
      car.z - rightZ * 1.35,
    );
    camera.fov = 45;
    camera.updateProjectionMatrix();
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
    this.initialized = true;
  }

  public snapToVehicle(camera: THREE.PerspectiveCamera, car: VehicleState, distance: number) {
    this.smoothedYaw = car.heading;
    this.lookOffsetYaw = 0;
    this.lookOffsetPitch = 0;
    const backX = -Math.sin(car.heading) * distance;
    const backZ = -Math.cos(car.heading) * distance;
    // Slightly elevated rear panoramic camera placing the BMW cleanly above the glowing road ribbon
    const camX = car.x + backX;
    const camZ = car.z + backZ;
    const groundAtCam = getDrivableHeight(camX, camZ).height;
    this.currentPos.set(camX, Math.max(car.y + 3.44, groundAtCam + 1.25), camZ);
    this.currentLook.set(
      car.x + Math.sin(car.heading) * 11.2,
      car.y + 0.34,
      car.z + Math.cos(car.heading) * 11.2,
    );
    camera.fov = 58;
    camera.updateProjectionMatrix();
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
    this.initialized = true;
  }

  public update(
    camera: THREE.PerspectiveCamera,
    car: VehicleState,
    screen: GameScreen,
    dt: number,
    elapsed: number,
    cameraDistance: number,
  ) {
    // 1. GARAGE 3D SHOWROOM ORBIT
    if (screen === 'garage') {
      const r = this.garageRadius;
      const cx = GARAGE_ORIGIN.x + Math.sin(this.garageYaw) * Math.cos(this.garagePitch) * r;
      const cy = GARAGE_ORIGIN.y + 0.85 + Math.sin(this.garagePitch) * r;
      const cz = GARAGE_ORIGIN.z + Math.cos(this.garageYaw) * Math.cos(this.garagePitch) * r;

      this.targetPos.set(cx, cy, cz);
      this.targetLook.set(GARAGE_ORIGIN.x, GARAGE_ORIGIN.y + 0.62, GARAGE_ORIGIN.z);

      const damp = 1 - Math.exp(-10 * dt);
      if (!this.initialized || this.currentPos.distanceTo(this.targetPos) > 40) {
        this.currentPos.copy(this.targetPos);
        this.currentLook.copy(this.targetLook);
      } else {
        this.currentPos.lerp(this.targetPos, damp);
        this.currentLook.lerp(this.targetLook, damp);
      }
      camera.fov = lerp(camera.fov, 42, 1 - Math.exp(-8 * dt));
      camera.updateProjectionMatrix();
      camera.position.copy(this.currentPos);
      camera.lookAt(this.currentLook);
      this.initialized = true;
      return;
    }

    // 2. OPENING SCREEN / MENU SCENIC CINEMATIC ORBIT AROUND PARKED BMW
    if (screen === 'title' || screen === 'world_weather' || screen === 'settings' || screen === 'about') {
      const orbitAngle = car.heading + 0.62 + Math.sin(elapsed * 0.14) * 0.36;
      const radius = 7.4;
      // Offset look slightly left so the BMW sits proudly in the unobstructed right-center hero area
      const rightX = Math.cos(orbitAngle);
      const rightZ = -Math.sin(orbitAngle);

      this.targetPos.set(
        car.x + Math.sin(orbitAngle) * radius,
        car.y + 1.85 + Math.sin(elapsed * 0.22) * 0.16,
        car.z + Math.cos(orbitAngle) * radius,
      );
      this.targetLook.set(
        car.x - rightX * 1.35,
        car.y + 0.72,
        car.z - rightZ * 1.35,
      );

      const damp = 1 - Math.exp(-5 * dt);
      if (!this.initialized || this.currentPos.distanceTo(this.targetPos) > 40) {
        this.currentPos.copy(this.targetPos);
        this.currentLook.copy(this.targetLook);
      } else {
        this.currentPos.lerp(this.targetPos, damp);
        this.currentLook.lerp(this.targetLook, damp);
      }
      camera.fov = lerp(camera.fov, 45, 1 - Math.exp(-6 * dt));
      camera.updateProjectionMatrix();
      camera.position.copy(this.currentPos);
      camera.lookAt(this.currentLook);
      this.initialized = true;
      return;
    }

    // 3. GAMEPLAY CAMERAS (Third-Person, First-Person Cockpit, Cinematic)
    if (this.mode === 'cockpit') {
      // Clear driver's-eye position inside Left-Hand Drive M4 cockpit (+X = driver side)
      this._carEuler.set(car.pitch, car.heading, car.roll, 'YXZ');
      this._carQuat.setFromEuler(this._carEuler);

      this._localOffset.set(0.36, 1.15, -0.18).applyQuaternion(this._carQuat);
      this._localLook.set(0.34, 1.03, 18.0).applyQuaternion(this._carQuat);

      this.targetPos.set(
        car.x + this._localOffset.x,
        car.y + this._localOffset.y,
        car.z + this._localOffset.z,
      );
      this.targetLook.set(
        car.x + this._localLook.x,
        car.y + this._localLook.y,
        car.z + this._localLook.z,
      );

      // Immediate cockpit sync so switching to Cockpit never passes through roof
      this.currentPos.copy(this.targetPos);
      this.currentLook.copy(this.targetLook);

      const speedFov = 64 + clamp(car.speedKmh / 240, 0, 1) * 10;
      camera.fov = lerp(camera.fov, speedFov, 1 - Math.exp(-8 * dt));
      camera.updateProjectionMatrix();
      camera.position.copy(this.currentPos);
      camera.lookAt(this.currentLook);
      return;
    }

    if (this.mode === 'cinematic') {
      this.cinematicAngle += dt * 0.24;
      const dist = 7.4 + Math.sin(elapsed * 0.35) * 1.4;
      const angle = car.heading + Math.PI + Math.sin(this.cinematicAngle) * 1.05;
      this.targetPos.set(
        car.x + Math.sin(angle) * dist,
        car.y + 2.25 + Math.cos(elapsed * 0.4) * 0.75,
        car.z + Math.cos(angle) * dist,
      );
      const groundH = getDrivableHeight(this.targetPos.x, this.targetPos.z).height;
      this.targetPos.y = Math.max(this.targetPos.y, groundH + 1.1);

      this.targetLook.set(car.x, car.y + 0.95, car.z);

      const damp = 1 - Math.exp(-4.5 * dt);
      this.currentPos.lerp(this.targetPos, damp);
      this.currentLook.lerp(this.targetLook, damp);

      camera.fov = lerp(camera.fov, 48, 1 - Math.exp(-5 * dt));
      camera.updateProjectionMatrix();
      camera.position.copy(this.currentPos);
      camera.lookAt(this.currentLook);
      return;
    }

    // CAMERA 1: THIRD-PERSON CHASE (Smooth follow with speed FOV kick & gentle drift swing)
    // Auto-recenter manual look offset when driving
    if (Math.abs(car.speedMs) > 2) {
      this.lookOffsetYaw *= Math.exp(-2.8 * dt);
      this.lookOffsetPitch *= Math.exp(-2.8 * dt);
    }

    // Wrap angle difference smoothly
    let diff = car.heading - this.smoothedYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const yawFollowRate = car.speedMs < -1.5 ? 2.5 : 5.8;
    this.smoothedYaw += diff * (1 - Math.exp(-yawFollowRate * dt));

    const viewYaw = this.smoothedYaw + this.lookOffsetYaw;
    const safeBaseDist = Math.max(4.8, cameraDistance);
    const dynamicDist = safeBaseDist + clamp(car.speedKmh / 240, 0, 1) * 1.4;
    // Slightly elevated rear camera framing rolling hills, road ahead, and blue lake horizon
    const camHeight = 3.42 + this.lookOffsetPitch * 3.1;

    this.targetPos.set(
      car.x - Math.sin(viewYaw) * dynamicDist,
      car.y + camHeight,
      car.z - Math.cos(viewYaw) * dynamicDist,
    );

    // Prevent camera from clipping under terrain hills or water surface
    const groundAtCam = getDrivableHeight(this.targetPos.x, this.targetPos.z).height;
    this.targetPos.y = Math.max(this.targetPos.y, groundAtCam + 1.25);

    // Look smoothly down the road so the BMW sits comfortably above the bottom road-ahead indicator
    this.targetLook.set(
      car.x + Math.sin(car.heading) * 11.2,
      car.y + 0.36,
      car.z + Math.cos(car.heading) * 11.2,
    );

    const posDampXZ = 1 - Math.exp(-10.8 * dt);
    const posDampY = 1 - Math.exp(-8.2 * dt);
    const lookDamp = 1 - Math.exp(-14 * dt);
    this.currentPos.x = lerp(this.currentPos.x, this.targetPos.x, posDampXZ);
    this.currentPos.z = lerp(this.currentPos.z, this.targetPos.z, posDampXZ);
    this.currentPos.y = lerp(this.currentPos.y, this.targetPos.y, posDampY);
    this.currentLook.lerp(this.targetLook, lookDamp);

    // Subtle impact shake on collision
    if (car.collisionImpulse > 0.04) {
      const shake = car.collisionImpulse * car.collisionImpulse * 0.22;
      this.currentPos.x += (Math.random() - 0.5) * shake;
      this.currentPos.y += (Math.random() - 0.5) * shake;
    }

    const targetFov = 58 + clamp(car.speedKmh / 240, 0, 1) * 12;
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-5 * dt));
    camera.updateProjectionMatrix();
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
  }
}
