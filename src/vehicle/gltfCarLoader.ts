import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CarCustomization, HeadlightStyle, PaintFinish } from '../types/game';
import { BmwVehicleRig } from './bmwModel';

// Statically detect any .glb placed inside /public/models/ at build time so missing
// models never emit noisy 404 console errors in the browser.
const bundledGlbModules = import.meta.glob('/public/models/*.glb', {
  eager: false,
  query: '?url',
  import: 'default',
}) as Record<string, () => Promise<string>>;

const TARGET_LENGTH = 4.79; // BMW M4 G82 length in meters

function applyPaintFinish(mat: THREE.MeshPhysicalMaterial, colorHex: string, finish: PaintFinish) {
  mat.color.set(colorHex);
  switch (finish) {
    case 'metallic':
      mat.metalness = 0.72;
      mat.roughness = 0.2;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.08;
      break;
    case 'gloss':
      mat.metalness = 0.25;
      mat.roughness = 0.14;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.05;
      break;
    case 'satin':
      mat.metalness = 0.62;
      mat.roughness = 0.38;
      mat.clearcoat = 0.35;
      mat.clearcoatRoughness = 0.35;
      break;
    case 'matte':
      mat.metalness = 0.32;
      mat.roughness = 0.68;
      mat.clearcoat = 0.05;
      mat.clearcoatRoughness = 0.6;
      break;
  }
  mat.needsUpdate = true;
}

function getHeadlightPalette(style: HeadlightStyle): { color: number; emissive: number; beam: number } {
  switch (style) {
    case 'motorsport_yellow':
      return { color: 0xffe482, emissive: 0xffc824, beam: 0xfff0b8 };
    case 'ice_blue':
      return { color: 0xd8f3ff, emissive: 0x7dd3fc, beam: 0xdff5ff };
    case 'laser_white':
    default:
      return { color: 0xf8fafc, emissive: 0xe8f4ff, beam: 0xf5f9ff };
  }
}

export function getBundledCarGlbKey(): string | null {
  const keys = Object.keys(bundledGlbModules);
  if (keys.length === 0) return null;
  const preferred = keys.find((k) => /bmw|m4|car/i.test(k));
  return preferred ?? keys[0];
}

function findNamedObject(root: THREE.Object3D, pattern: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (!found && obj.name && pattern.test(obj.name)) {
      found = obj;
    }
  });
  return found;
}

function wrapWheelNode(node: THREE.Object3D): { pivot: THREE.Group; spin: THREE.Group } {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  const parent = node.parent;
  if (!parent) {
    return { pivot, spin };
  }

  // Compute wheel local bounding center inside parent space so spinning stays dead-centered
  node.updateMatrixWorld(true);
  const worldBox = new THREE.Box3().setFromObject(node);
  const worldCenter = new THREE.Vector3();
  worldBox.getCenter(worldCenter);
  const localCenter = parent.worldToLocal(worldCenter.clone());

  pivot.position.copy(localCenter);
  pivot.name = `${node.name}_pivot`;
  spin.name = `${node.name}_spin`;
  pivot.add(spin);
  parent.add(pivot);

  // Re-parent the wheel mesh into spin while preserving its offset relative to wheel center
  spin.attach(node);
  return { pivot, spin };
}

/**
 * Loads a .glb car model via GLTFLoader and adapts it into the full BmwVehicleRig contract:
 *   - normalized scale (~4.79m length) and tires resting at Y = 0
 *   - wheel steering pivots (FL/FR) + 4-wheel spin & suspension travel groups
 *   - steering wheel rotation hook
 *   - live headlight SpotLights + volumetric cones + brake/reverse emissive materials
 *   - full live paint, finish, window tint, rim color, and headlight style customization
 * Returns null cleanly if no .glb is bundled or if loading/parsing fails.
 */
export async function tryLoadGltfCarRig(
  initialCustomization: CarCustomization,
  contactShadowTex: THREE.CanvasTexture,
  isSoftwareGl: boolean,
  explicitUrl?: string,
): Promise<BmwVehicleRig | null> {
  let url = explicitUrl ?? null;
  if (!url) {
    const key = getBundledCarGlbKey();
    if (!key) return null;
    try {
      const resolved = await bundledGlbModules[key]();
      url = resolved;
    } catch {
      return null;
    }
  }

  const loader = new GLTFLoader();
  let gltfScene: THREE.Group;
  try {
    const gltf = await loader.loadAsync(url);
    gltfScene = gltf.scene;
  } catch {
    return null;
  }

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Normalize dimensions to ~4.79m length with bottom resting cleanly at Y = 0
  gltfScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(gltfScene);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);
  const longest = Math.max(rawSize.x, rawSize.z, 0.01);
  const scale = TARGET_LENGTH / longest;
  gltfScene.scale.setScalar(scale);

  // Rotate if exported with +X as forward instead of +Z
  if (rawSize.x > rawSize.z * 1.15) {
    gltfScene.rotation.y = Math.PI / 2;
  }
  gltfScene.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(gltfScene);
  scaledBox.getCenter(rawCenter);
  gltfScene.position.set(-rawCenter.x, -scaledBox.min.y, -rawCenter.z);
  chassis.add(gltfScene);

  // Ground contact shadow plane under loaded car
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 5.15),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  // Default customizable materials (bound to matched meshes inside GLB)
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: initialCustomization.paintColor,
    metalness: 0.72,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0e1824,
    metalness: 0.16,
    roughness: 0.06,
    transparent: true,
    opacity: 0.35 + initialCustomization.windowTint * 0.55,
    clearcoat: 1.0,
    depthWrite: false,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: initialCustomization.wheelColor,
    metalness: 0.9,
    roughness: 0.2,
  });
  const headlightDrlMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe8f4ff,
    emissiveIntensity: 1.6,
    roughness: 0.15,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x99121a,
    emissive: 0xc8101c,
    emissiveIntensity: 0.85,
    roughness: 0.18,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1116,
    emissive: 0xff1a22,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
    roughness: 0.2,
  });

  // Classify materials & enable shadows across loaded meshes
  gltfScene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = !isSoftwareGl;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const label = `${mesh.name} ${mat?.name ?? ''}`;
    if (/paint|carpaint|body|chassis|hood|bonnet|door|fender|trunk|bumper/i.test(label) && !/trim|glass|window|grille|diffuser|carbon|tire|tyre|wheel|light/i.test(label)) {
      mesh.material = paintMaterial;
    } else if (/glass|window|windshield|windscreen/i.test(label)) {
      mesh.material = glassMaterial;
      mesh.renderOrder = 3;
    } else if (/rim|alloy|spoke/i.test(label)) {
      mesh.material = rimMaterial;
    } else if (/headlight|drl|front.*light/i.test(label)) {
      mesh.material = headlightDrlMat;
    } else if (/brake/i.test(label)) {
      mesh.material = brakeLightMat;
    } else if (/reverse/i.test(label)) {
      mesh.material = reverseLightMat;
    } else if (/taillight|tail.*light|rear.*light/i.test(label)) {
      mesh.material = taillightMat;
    }
  });

  // Detect wheel meshes/groups by common naming conventions
  const flNode = findNamedObject(gltfScene, /wheel.*fl|fl.*wheel|front.*left.*wheel|wheel.*front.*left/i);
  const frNode = findNamedObject(gltfScene, /wheel.*fr|fr.*wheel|front.*right.*wheel|wheel.*front.*right/i);
  const rlNode = findNamedObject(gltfScene, /wheel.*rl|rl.*wheel|rear.*left.*wheel|wheel.*rear.*left/i);
  const rrNode = findNamedObject(gltfScene, /wheel.*rr|rr.*wheel|rear.*right.*wheel|wheel.*rear.*right/i);

  const flWrap = flNode ? wrapWheelNode(flNode) : { pivot: new THREE.Group(), spin: new THREE.Group() };
  const frWrap = frNode ? wrapWheelNode(frNode) : { pivot: new THREE.Group(), spin: new THREE.Group() };
  const rlWrap = rlNode ? wrapWheelNode(rlNode) : { pivot: new THREE.Group(), spin: new THREE.Group() };
  const rrWrap = rrNode ? wrapWheelNode(rrNode) : { pivot: new THREE.Group(), spin: new THREE.Group() };

  const swNode = findNamedObject(gltfScene, /steer.*wheel|steeringwheel/i);
  const steeringWheel = new THREE.Group();
  if (swNode && swNode.parent) {
    swNode.parent.add(steeringWheel);
    steeringWheel.attach(swNode);
  } else {
    chassis.add(steeringWheel);
  }

  // Active headlight beams & volumetric cones
  const headlightBeamGroup = new THREE.Group();
  chassis.add(headlightBeamGroup);

  const headlightSpotLeft = new THREE.SpotLight(0xf5f9ff, 0, 95, Math.PI / 5.2, 0.55, 1.4);
  headlightSpotLeft.position.set(-0.66, 0.68, 2.3);
  headlightSpotLeft.target.position.set(-0.6, 0.0, 26);
  headlightBeamGroup.add(headlightSpotLeft, headlightSpotLeft.target);

  const headlightSpotRight = new THREE.SpotLight(0xf5f9ff, 0, 95, Math.PI / 5.2, 0.55, 1.4);
  headlightSpotRight.position.set(0.66, 0.68, 2.3);
  headlightSpotRight.target.position.set(0.6, 0.0, 26);
  headlightBeamGroup.add(headlightSpotRight, headlightSpotRight.target);

  const coneGeo = new THREE.ConeGeometry(1.8, 16, 16, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, 8);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xf4f9ff,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  for (const sx of [-0.66, 0.66]) {
    const cone = new THREE.Mesh(coneGeo, beamMat);
    cone.position.set(sx, 0.66, 2.32);
    cone.rotation.x = 0.05;
    headlightBeamGroup.add(cone);
  }
  headlightBeamGroup.visible = false;

  const rpmBarMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.01, 0.01),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, visible: false }),
  );
  chassis.add(rpmBarMesh);

  const applyCustomization = (c: CarCustomization) => {
    applyPaintFinish(paintMaterial, c.paintColor, c.paintFinish);
    rimMaterial.color.set(c.wheelColor);
    glassMaterial.opacity = 0.25 + c.windowTint * 0.68;
    glassMaterial.needsUpdate = true;

    const hl = getHeadlightPalette(c.headlightStyle);
    headlightDrlMat.color.setHex(hl.color);
    headlightDrlMat.emissive.setHex(hl.emissive);
    headlightSpotLeft.color.setHex(hl.beam);
    headlightSpotRight.color.setHex(hl.beam);
    beamMat.color.setHex(hl.beam);
  };

  const setLights = (
    headlightsOn: boolean,
    braking: boolean,
    reversing: boolean,
    isNight: boolean,
  ) => {
    headlightBeamGroup.visible = headlightsOn;
    const spotIntensity = headlightsOn ? (isNight ? 38 : 12) : 0;
    headlightSpotLeft.intensity = spotIntensity;
    headlightSpotRight.intensity = spotIntensity;
    beamMat.opacity = isNight ? 0.12 : 0.04;
    headlightDrlMat.emissiveIntensity = headlightsOn ? 2.6 : 1.1;

    taillightMat.emissiveIntensity = headlightsOn || isNight ? 1.5 : 0.5;
    brakeLightMat.emissiveIntensity = braking ? 3.2 : headlightsOn ? 0.45 : 0.15;
    reverseLightMat.emissiveIntensity = reversing ? 2.8 : 0.0;
  };

  const setReflections = (enabled: boolean) => {
    paintMaterial.envMapIntensity = enabled ? 1.25 : 0.25;
    glassMaterial.envMapIntensity = enabled ? 1.3 : 0.28;
    rimMaterial.envMapIntensity = enabled ? 1.15 : 0.3;
    paintMaterial.needsUpdate = true;
    glassMaterial.needsUpdate = true;
    rimMaterial.needsUpdate = true;
  };

  applyCustomization(initialCustomization);

  return {
    root,
    chassis,
    frontLeftPivot: flWrap.pivot,
    frontRightPivot: frWrap.pivot,
    wheelMeshes: [flWrap.spin, frWrap.spin, rlWrap.spin, rrWrap.spin],
    steeringWheel,
    paintMaterial,
    glassMaterial,
    rimMaterial,
    headlightDrlMat,
    headlightBeamGroup,
    headlightSpotLeft,
    headlightSpotRight,
    taillightMat,
    brakeLightMat,
    reverseLightMat,
    rpmBarMesh,
    applyCustomization,
    setLights,
    setReflections,
    dispose: () => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
    },
  };
}
