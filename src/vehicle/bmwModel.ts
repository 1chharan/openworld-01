import * as THREE from 'three';
import { CarCustomization, HeadlightStyle, PaintFinish, WheelDesign } from '../types/game';

export interface BmwVehicleRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheelMeshes: THREE.Group[]; // [FL, FR, RL, RR] spin groups
  steeringWheel: THREE.Group;
  paintMaterial: THREE.MeshPhysicalMaterial;
  glassMaterial: THREE.MeshPhysicalMaterial;
  rimMaterial: THREE.MeshStandardMaterial;
  headlightDrlMat: THREE.MeshStandardMaterial;
  headlightBeamGroup: THREE.Group;
  headlightSpotLeft: THREE.SpotLight;
  headlightSpotRight: THREE.SpotLight;
  taillightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  reverseLightMat: THREE.MeshStandardMaterial;
  rpmBarMesh: THREE.Mesh;
  applyCustomization: (c: CarCustomization) => void;
  setLights: (headlightsOn: boolean, braking: boolean, reversing: boolean, isNight: boolean) => void;
  setReflections: (enabled: boolean) => void;
  dispose: () => void;
}

const WHEEL_RADIUS = 0.365;
const WHEEL_WIDTH = 0.27;
const FRONT_AXLE_Z = 1.44;
const REAR_AXLE_Z = -1.42;
const ARCH_RADIUS = 0.415;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function bump(z: number, center: number, halfSpan: number): number {
  const d = Math.abs(z - center) / halfSpan;
  if (d >= 1) return 0;
  const c = Math.cos(d * Math.PI * 0.5);
  return c * c;
}

function applyPaintFinish(mat: THREE.MeshPhysicalMaterial, colorHex: string, finish: PaintFinish) {
  mat.color.set(colorHex);
  switch (finish) {
    case 'metallic':
      mat.metalness = 0.76;
      mat.roughness = 0.18;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.06;
      break;
    case 'gloss':
      mat.metalness = 0.25;
      mat.roughness = 0.12;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.04;
      break;
    case 'satin':
      mat.metalness = 0.64;
      mat.roughness = 0.36;
      mat.clearcoat = 0.38;
      mat.clearcoatRoughness = 0.32;
      break;
    case 'matte':
      mat.metalness = 0.32;
      mat.roughness = 0.66;
      mat.clearcoat = 0.06;
      mat.clearcoatRoughness = 0.58;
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

/**
 * Shared G82 M4 coupe contour functions ensuring every sculpted panel, pillar,
 * glass pane, and light housing aligns seamlessly.
 */
function bodyHalfWidthAt(z: number): number {
  let w = 0.885;
  // Muscular flared front & rear fender haunches
  w += bump(z, REAR_AXLE_Z, 0.72) * 0.085;
  w += bump(z, FRONT_AXLE_Z, 0.68) * 0.062;
  // Subtle sculpted door waist tuck between axles
  w -= bump(z, 0.05, 0.82) * 0.022;
  // Smooth rounded nose & tail planform taper
  const tailTaper = smoothstep(-1.92, -2.36, z);
  const noseTaper = smoothstep(1.90, 2.38, z);
  w -= tailTaper * tailTaper * 0.115;
  w -= noseTaper * noseTaper * 0.105;
  return w;
}

function bodyBeltYAt(z: number): number {
  // Aggressive forward-raked wedge coupe shoulder line
  const slope = smoothstep(-1.55, 2.35, z);
  let y = 0.96 - slope * 0.055;
  // Slight rear quarter haunch rise & rounded trunk tail
  y += bump(z, -1.55, 0.62) * 0.025;
  y -= smoothstep(-2.05, -2.38, z) * 0.05;
  // Sculpted front hood drop toward kidney grilles
  y -= smoothstep(1.05, 2.38, z) * 0.185;
  return y;
}

function bodyBottomYAt(z: number): number {
  let y = 0.255;
  y += smoothstep(-1.95, -2.38, z) * 0.075;
  y += smoothstep(1.92, 2.38, z) * 0.04;
  return y;
}

const FRONT_Z_EDGE = 2.38;
const REAR_Z_EDGE = -2.36;
const FRONT_CURVE_BACK = 0.14;
const REAR_CURVE_BACK = 0.11;

/**
 * Shared exact bumper surface position along normalized width u (-1..1) and height t (0..1)
 * so flanks, hood, trunk, splitter, grilles, intakes, and headlights lock mathematically flush.
 */
function bumperSurfacePoint(isFront: boolean, u: number, t: number): THREE.Vector3 {
  const zEdge = isFront ? FRONT_Z_EDGE : REAR_Z_EDGE;
  const baseY = bodyBottomYAt(zEdge);
  const beltY = bodyBeltYAt(zEdge);
  const y = baseY + t * (beltY - baseY);
  const hw =
    bodyHalfWidthAt(zEdge) -
    Math.pow(t, 2.2) * 0.115 -
    (1 - smoothstep(0, 0.24, t)) * 0.045;
  const x = u * (hw + Math.sin(t * Math.PI) * 0.036);
  const curveBack = u * u * (isFront ? FRONT_CURVE_BACK : REAR_CURVE_BACK);
  const vertCurve = Math.sin(t * Math.PI) * 0.048;
  const rake = isFront ? -t * 0.065 : t * 0.065;
  const z = zEdge + (isFront ? vertCurve - curveBack + rake : -vertCurve + curveBack + rake);
  return new THREE.Vector3(x, y, z);
}

function bumperEdgeZ(isFront: boolean, t: number): number {
  const zEdge = isFront ? FRONT_Z_EDGE : REAR_Z_EDGE;
  const curveBack = isFront ? FRONT_CURVE_BACK : REAR_CURVE_BACK;
  const vertCurve = Math.sin(t * Math.PI) * 0.048;
  const rake = isFront ? -t * 0.065 : t * 0.065;
  return zEdge + (isFront ? vertCurve - curveBack + rake : -vertCurve + curveBack + rake);
}

function archHeightAt(z: number): number {
  const df = Math.abs(z - FRONT_AXLE_Z);
  if (df < ARCH_RADIUS) {
    return WHEEL_RADIUS + Math.sqrt(Math.max(0, ARCH_RADIUS * ARCH_RADIUS - df * df)) * 0.96;
  }
  const dr = Math.abs(z - REAR_AXLE_Z);
  if (dr < ARCH_RADIUS) {
    return WHEEL_RADIUS + Math.sqrt(Math.max(0, ARCH_RADIUS * ARCH_RADIUS - dr * dr)) * 0.98;
  }
  return -1;
}

function roofCenterYAt(z: number): number {
  // Low, sweeping fastback coupe arch peaking above front seats (z ~ -0.18)
  const norm = (z + 0.18) / 0.85;
  return 1.385 - norm * norm * 0.068;
}

function roofRailHalfWAt(z: number): number {
  // Gently narrower toward windshield & slightly tucked rear roof
  const frontTuck = smoothstep(0.05, 0.48, z) * 0.045;
  const rearTuck = smoothstep(-0.45, -0.95, z) * 0.055;
  return 0.625 - frontTuck - rearTuck;
}

/**
 * Builds a smooth-shaded BufferGeometry from a 2D point grid and auto-orients
 * triangle winding to match the desired outward normal direction.
 */
function buildGridSurface(
  grid: THREE.Vector3[][],
  outwardRef: THREE.Vector3,
): THREE.BufferGeometry {
  const rows = grid.length;
  const cols = grid[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = grid[r][c];
      positions.push(p.x, p.y, p.z);
      uvs.push(c / (cols - 1), r / (rows - 1));
    }
  }

  // Test center quad normal against outward reference direction
  const mr = Math.floor((rows - 1) * 0.5);
  const mc = Math.floor((cols - 1) * 0.5);
  const a = grid[mr][mc];
  const b = grid[mr + 1][mc];
  const d = grid[mr][mc + 1];
  const ab = new THREE.Vector3().subVectors(b, a);
  const ad = new THREE.Vector3().subVectors(d, a);
  const testN = new THREE.Vector3().crossVectors(ab, ad);
  const flip = testN.dot(outwardRef) < 0;

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i0 = r * cols + c;
      const i1 = (r + 1) * cols + c;
      const i2 = (r + 1) * cols + (c + 1);
      const i3 = r * cols + (c + 1);
      if (flip) {
        indices.push(i0, i3, i1, i1, i3, i2);
      } else {
        indices.push(i0, i1, i3, i1, i2, i3);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted curved left or right side flank with true semicircular wheel-arch
 * cutouts, rounded shoulder tumblehome, and concave aero door sculpting.
 */
function buildSculptedFlank(sideSign: 1 | -1): THREE.BufferGeometry {
  const zSteps = 48;
  const vSteps = 9;
  const grid: THREE.Vector3[][] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const zFrac = iz / zSteps; // 0 rear -> 1 front
    const row: THREE.Vector3[] = [];
    for (let iv = 0; iv <= vSteps; iv++) {
      const t = iv / vSteps;
      // Match exact curved bumper cap edge at front & rear seams so corners wrap with zero step!
      const zMin = bumperEdgeZ(false, t);
      const zMax = bumperEdgeZ(true, t);
      const z = zMin + zFrac * (zMax - zMin);
      const seamBlend = smoothstep(0.0, 0.08, zFrac) * smoothstep(1.0, 0.92, zFrac);
      const evalZ = zFrac === 0 ? REAR_Z_EDGE : zFrac === 1 ? FRONT_Z_EDGE : z;

      const hw = bodyHalfWidthAt(evalZ);
      const beltY = bodyBeltYAt(evalZ);
      const baseY = bodyBottomYAt(evalZ);
      const archY = archHeightAt(z);
      const y0 = archY > baseY ? Math.min(archY, beltY - 0.14) : baseY;
      const ySpan = Math.max(0.12, beltY - y0);
      const y = y0 + t * ySpan;

      const archFlare = archY > 0 ? (1 - t) * 0.025 : 0;
      const bellyOut = Math.sin(t * Math.PI) * THREE.MathUtils.lerp(0.036, 0.042, seamBlend);
      const tumblehome = Math.pow(t, 2.2) * 0.115;
      const lowerTuck = (1 - smoothstep(0.0, 0.24, t)) * 0.045;
      const doorCrease = bump(z, 0.05, 0.85) * bump(t, 0.42, 0.22) * -0.024 * seamBlend;
      const x = sideSign * (hw + bellyOut + archFlare + doorCrease - tumblehome - lowerTuck);
      row.push(new THREE.Vector3(x, y, z));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(sideSign, 0.18, 0));
}

/**
 * Builds sculpted rounded front or rear bumper fascia wrapping seamlessly between flanks.
 */
function buildBumperCap(isFront: boolean): THREE.BufferGeometry {
  const xSteps = 26;
  const vSteps = 9;
  const grid: THREE.Vector3[][] = [];

  for (let iv = 0; iv <= vSteps; iv++) {
    const t = iv / vSteps;
    const row: THREE.Vector3[] = [];
    for (let ix = 0; ix <= xSteps; ix++) {
      const u = (ix / xSteps) * 2 - 1; // -1 .. +1
      row.push(bumperSurfacePoint(isFront, u, t));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(0, 0, isFront ? 1 : -1));
}

/**
 * Builds the smoothly crowned G82 hood locked flush to the top curved front bumper edge.
 */
function buildHood(): THREE.BufferGeometry {
  const zSteps = 20;
  const xSteps = 22;
  const grid: THREE.Vector3[][] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const f = iz / zSteps; // 0 cowl -> 1 nose
    const row: THREE.Vector3[] = [];
    for (let ix = 0; ix <= xSteps; ix++) {
      const u = (ix / xSteps) * 2 - 1;
      const frontPt = bumperSurfacePoint(true, u, 1.0);
      const rearZ = 0.78;
      const sideEdgeZ = THREE.MathUtils.lerp(rearZ, bumperEdgeZ(true, 1.0), f);
      const z = THREE.MathUtils.lerp(sideEdgeZ, frontPt.z, f * f);

      // Follow exact flared fender top edge (flank t = 1) along the full length of the hood!
      const flankTopW = bodyHalfWidthAt(THREE.MathUtils.lerp(rearZ, FRONT_Z_EDGE, f)) - 0.112;
      const x = THREE.MathUtils.lerp(u * flankTopW, frontPt.x, Math.pow(f, 3));
      const baseY = THREE.MathUtils.lerp(
        bodyBeltYAt(THREE.MathUtils.lerp(rearZ, FRONT_Z_EDGE, f)) + 0.002,
        frontPt.y,
        Math.pow(f, 3),
      );

      const fadeEdge = 1 - f * f;
      const crown = (1 - u * u) * 0.052 * fadeEdge + (1 - u * u) * 0.01;
      const dome = bump(f, 0.42, 0.42) * bump(u, 0, 0.56) * 0.03;
      row.push(new THREE.Vector3(x, baseY + crown + dome, z));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(0, 1, 0.12));
}

/**
 * Builds the smoothly sloped trunk deck locked flush to both flared rear fenders and rear bumper edge.
 */
function buildTrunkDeck(): THREE.BufferGeometry {
  const zSteps = 16;
  const xSteps = 20;
  const grid: THREE.Vector3[][] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const f = iz / zSteps; // 0 tail -> 1 rear window base
    const row: THREE.Vector3[] = [];
    for (let ix = 0; ix <= xSteps; ix++) {
      const u = (ix / xSteps) * 2 - 1;
      const rearPt = bumperSurfacePoint(false, u, 1.0);
      const frontZ = -1.52;
      const sideEdgeZ = THREE.MathUtils.lerp(bumperEdgeZ(false, 1.0), frontZ, f);
      const invF = 1 - f;
      const z = THREE.MathUtils.lerp(sideEdgeZ, rearPt.z, invF * invF);

      const evalZ = THREE.MathUtils.lerp(REAR_Z_EDGE, frontZ, f);
      const flankTopW = bodyHalfWidthAt(evalZ) - 0.112;
      const x = THREE.MathUtils.lerp(u * flankTopW, rearPt.x, Math.pow(invF, 3));
      const baseY = THREE.MathUtils.lerp(
        bodyBeltYAt(evalZ) + 0.004,
        rearPt.y,
        Math.pow(invF, 3),
      );

      const crown = (1 - u * u) * 0.04 * (0.35 + f * 0.65);
      const ducktail = bump(f, 0.10, 0.18) * (1 - u * u * 0.65) * 0.022;
      row.push(new THREE.Vector3(x, baseY + crown + ducktail, z));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(0, 1, -0.08));
}

/**
 * Builds a sleek doubly-curved carbon-fiber fastback roof panel with twin M grooves.
 */
function buildCarbonRoof(): THREE.BufferGeometry {
  const zSteps = 14;
  const xSteps = 16;
  const grid: THREE.Vector3[][] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const f = iz / zSteps;
    const z = -0.88 + f * (0.44 - -0.88);
    const centerY = roofCenterYAt(z);
    const hw = roofRailHalfWAt(z);
    const row: THREE.Vector3[] = [];
    for (let ix = 0; ix <= xSteps; ix++) {
      const u = (ix / xSteps) * 2 - 1;
      const x = u * hw;
      const crown = (1 - u * u) * 0.048;
      const groove = (bump(u, -0.34, 0.12) + bump(u, 0.34, 0.12)) * -0.012;
      row.push(new THREE.Vector3(x, centerY - 0.015 + crown + groove, z));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(0, 1, 0));
}

/**
 * Builds curved wrap-around front windshield or sloping fastback rear window
 * locked flush to the exact curved roof edges and body beltline.
 */
function buildCurvedWindshield(isFront: boolean): THREE.BufferGeometry {
  const vSteps = 10;
  const xSteps = 18;
  const grid: THREE.Vector3[][] = [];

  const zTop = isFront ? 0.44 : -0.88;
  const zBot = isFront ? 0.86 : -1.58;
  const yTopCenter = roofCenterYAt(zTop) + 0.025;
  const yBotCenter = bodyBeltYAt(zBot) + (isFront ? 0.04 : 0.032);
  const wTop = roofRailHalfWAt(zTop) - 0.01;
  const wBot = bodyHalfWidthAt(zBot) - 0.145;

  for (let iv = 0; iv <= vSteps; iv++) {
    const t = iv / vSteps; // 0 bottom -> 1 top
    const hw = THREE.MathUtils.lerp(wBot, wTop, t);
    const zBase = THREE.MathUtils.lerp(zBot, zTop, t);
    const yBase = THREE.MathUtils.lerp(yBotCenter, yTopCenter, t);
    const row: THREE.Vector3[] = [];
    for (let ix = 0; ix <= xSteps; ix++) {
      const u = (ix / xSteps) * 2 - 1;
      const x = u * hw;
      const wrapZ = (1 - u * u) * (isFront ? 0.085 : -0.095) * (1 - t * 0.45);
      const crownY = (1 - u * u) * 0.028;
      row.push(new THREE.Vector3(x, yBase + crownY, zBase + wrapZ));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(0, 0.72, isFront ? 0.7 : -0.7));
}

/**
 * Builds curved frameless coupe side glass seamlessly following pillar curves.
 */
function buildSideGlass(sideSign: 1 | -1): THREE.BufferGeometry {
  const zSteps = 16;
  const vSteps = 4;
  const grid: THREE.Vector3[][] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const f = iz / zSteps;
    const zBot = -1.56 + f * (0.83 - -1.56);
    const zTop = -0.88 + f * (0.44 - -0.88);
    const xBot = sideSign * (bodyHalfWidthAt(zBot) - 0.125);
    const yBot = bodyBeltYAt(zBot) + 0.012;
    const xTop = sideSign * (roofRailHalfWAt(zTop) + 0.004);
    const yTop = roofCenterYAt(zTop) - 0.018;

    const row: THREE.Vector3[] = [];
    for (let iv = 0; iv <= vSteps; iv++) {
      const t = iv / vSteps;
      const x = THREE.MathUtils.lerp(xBot, xTop, t) + sideSign * Math.sin(t * Math.PI) * 0.016;
      const y = THREE.MathUtils.lerp(yBot, yTop, t);
      const z = THREE.MathUtils.lerp(zBot, zTop, t);
      row.push(new THREE.Vector3(x, y, z));
    }
    grid.push(row);
  }

  return buildGridSurface(grid, new THREE.Vector3(sideSign, 0.25, 0));
}

/**
 * Builds a sleek rounded tire profile via LatheGeometry (no boxy cylinder drums!).
 */
function buildSculptedTireGeometry(): THREE.BufferGeometry {
  const rOut = WHEEL_RADIUS;
  const rIn = WHEEL_RADIUS * 0.70;
  const hw = WHEEL_WIDTH * 0.5;
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rIn, -hw * 0.86),
    new THREE.Vector2(rIn + 0.03, -hw * 0.96),
    new THREE.Vector2(rOut - 0.045, -hw),
    new THREE.Vector2(rOut - 0.012, -hw * 0.82),
    new THREE.Vector2(rOut, -hw * 0.62),
    new THREE.Vector2(rOut, hw * 0.62),
    new THREE.Vector2(rOut - 0.012, hw * 0.82),
    new THREE.Vector2(rOut - 0.045, hw),
    new THREE.Vector2(rIn + 0.03, hw * 0.96),
    new THREE.Vector2(rIn, hw * 0.86),
  ];
  const geo = new THREE.LatheGeometry(profile, 32);
  geo.rotateZ(Math.PI / 2); // Align tire axle along X axis
  geo.computeVertexNormals();
  return geo;
}

function buildRimSpokes(design: WheelDesign, rimMat: THREE.MeshStandardMaterial): THREE.Group {
  const group = new THREE.Group();

  // Recessed dark inner rim barrel (kept well behind spokes so Y-spokes gleam clearly!)
  const innerDish = new THREE.Mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS * 0.69, WHEEL_RADIUS * 0.69, WHEEL_WIDTH * 0.56, 28),
    new THREE.MeshStandardMaterial({ color: 0x0e1116, roughness: 0.72, metalness: 0.35 }),
  );
  innerDish.rotation.z = Math.PI / 2;
  innerDish.position.x = -0.02;
  group.add(innerDish);

  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(WHEEL_RADIUS * 0.70, 0.022, 12, 32),
    rimMat,
  );
  lip.rotation.y = Math.PI / 2;
  lip.position.x = WHEEL_WIDTH * 0.44;
  group.add(lip);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.07, 0.055, 20),
    rimMat,
  );
  hub.rotation.z = Math.PI / 2;
  hub.position.x = WHEEL_WIDTH * 0.36;
  group.add(hub);

  const centerCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.06, 16),
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.65, roughness: 0.2 }),
  );
  centerCap.rotation.z = Math.PI / 2;
  centerCap.position.x = WHEEL_WIDTH * 0.37;
  group.add(centerCap);

  const spokeX = WHEEL_WIDTH * 0.41;
  const spokeLen = WHEEL_RADIUS * 0.66;

  if (design === 'y_spoke') {
    // Concave Style 826M Y-spoke forged wheels clearly proud of dark inner barrel
    const ySpokeGeo = new THREE.BoxGeometry(0.024, spokeLen * 0.74, 0.022);
    for (let i = 0; i < 5; i++) {
      const baseAngle = (i / 5) * Math.PI * 2;
      for (const offset of [-0.18, 0.18]) {
        const spoke = new THREE.Mesh(ySpokeGeo, rimMat);
        const a = baseAngle + offset;
        spoke.position.set(
          spokeX - 0.008,
          Math.cos(a) * WHEEL_RADIUS * 0.37,
          Math.sin(a) * WHEEL_RADIUS * 0.37,
        );
        spoke.rotation.x = a + offset * 0.68;
        group.add(spoke);
      }
    }
  } else if (design === 'five_spoke') {
    const wideSpokeGeo = new THREE.BoxGeometry(0.028, spokeLen, 0.056);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(wideSpokeGeo, rimMat);
      spoke.position.set(
        spokeX - 0.008,
        Math.cos(a) * WHEEL_RADIUS * 0.37,
        Math.sin(a) * WHEEL_RADIUS * 0.37,
      );
      spoke.rotation.x = a;
      group.add(spoke);
    }
  } else {
    const aeroSpokeGeo = new THREE.BoxGeometry(0.024, spokeLen, 0.026);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const spoke = new THREE.Mesh(aeroSpokeGeo, rimMat);
      spoke.position.set(
        spokeX - 0.008,
        Math.cos(a) * WHEEL_RADIUS * 0.37,
        Math.sin(a) * WHEEL_RADIUS * 0.37,
      );
      spoke.rotation.x = a;
      group.add(spoke);
    }
  }

  return group;
}

/**
 * Builds a sleek, smooth-shaded, sculpted procedural BMW M4 Competition G82 Coupe.
 * Forward direction is +Z, Up is +Y, bottom of tires rests cleanly at Y = 0.
 */
export function createBmwM4Model(
  initialCustomization: CarCustomization,
  contactShadowTex: THREE.CanvasTexture,
  isSoftwareGl: boolean,
): BmwVehicleRig {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Materials with realistic PBR clearcoat / metal / matte contrast
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: initialCustomization.paintColor,
    metalness: 0.76,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  applyPaintFinish(paintMaterial, initialCustomization.paintColor, initialCustomization.paintFinish);

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c0f14,
    metalness: 0.28,
    roughness: 0.26,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.72,
  });

  const glossBlackMat = new THREE.MeshStandardMaterial({
    color: 0x0e1116,
    metalness: 0.45,
    roughness: 0.18,
  });

  const matteTrimMat = new THREE.MeshStandardMaterial({
    color: 0x191d23,
    metalness: 0.12,
    roughness: 0.84,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.12,
  });

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0d1722,
    metalness: 0.22,
    roughness: 0.05,
    reflectivity: 0.96,
    envMapIntensity: 1.35,
    transparent: true,
    opacity: 0.38 + initialCustomization.windowTint * 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const rimMaterial = new THREE.MeshStandardMaterial({
    color: initialCustomization.wheelColor,
    metalness: 0.92,
    roughness: 0.18,
    envMapIntensity: 1.2,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    metalness: 0.04,
    roughness: 0.86,
    envMapIntensity: 0.18,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x8f97a3,
    metalness: 0.86,
    roughness: 0.3,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xc81e24,
    metalness: 0.55,
    roughness: 0.26,
  });

  const interiorLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x1b1f26,
    metalness: 0.05,
    roughness: 0.72,
  });

  const interiorAccentMat = new THREE.MeshStandardMaterial({
    color: 0x2c333e,
    metalness: 0.35,
    roughness: 0.38,
  });

  const headlightDrlMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe8f4ff,
    emissiveIntensity: 1.6,
    roughness: 0.12,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x99121a,
    emissive: 0xd0121e,
    emissiveIntensity: 0.95,
    roughness: 0.15,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1116,
    emissive: 0xff1e26,
    emissiveIntensity: 0.25,
    roughness: 0.16,
  });

  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
    roughness: 0.18,
  });

  // Ground contact shadow plane under the BMW
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 5.15),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  // ==========================================================
  // 1. SCULPTED, SMOOTH-SHADED G82 COUPE BODY SHELL
  // ==========================================================
  const leftFlank = new THREE.Mesh(buildSculptedFlank(1), paintMaterial);
  const rightFlank = new THREE.Mesh(buildSculptedFlank(-1), paintMaterial);
  const frontBumper = new THREE.Mesh(buildBumperCap(true), paintMaterial);
  const rearBumper = new THREE.Mesh(buildBumperCap(false), paintMaterial);
  const hoodMesh = new THREE.Mesh(buildHood(), paintMaterial);
  const trunkMesh = new THREE.Mesh(buildTrunkDeck(), paintMaterial);

  for (const part of [leftFlank, rightFlank, frontBumper, rearBumper, hoodMesh, trunkMesh]) {
    part.castShadow = true;
    part.receiveShadow = true;
    chassis.add(part);
  }

  // Dark inner underbody tub & upper semicircular wheel-well arch liners (never hang beneath tires!)
  const underbody = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.20, 4.10), matteTrimMat);
  underbody.position.set(0, 0.38, 0.02);
  chassis.add(underbody);

  const wellSpecs: Array<[number, number]> = [
    [0.67, FRONT_AXLE_Z],
    [-0.67, FRONT_AXLE_Z],
    [0.69, REAR_AXLE_Z],
    [-0.69, REAR_AXLE_Z],
  ];
  const wellGeo = new THREE.CylinderGeometry(
    ARCH_RADIUS - 0.02,
    ARCH_RADIUS - 0.02,
    0.24,
    24,
    1,
    true,
    0,
    Math.PI,
  );
  wellGeo.rotateZ(Math.PI / 2);
  const wellMat = matteTrimMat.clone();
  wellMat.side = THREE.DoubleSide;
  for (const [wx, wz] of wellSpecs) {
    const well = new THREE.Mesh(wellGeo, wellMat);
    well.position.set(wx, WHEEL_RADIUS + 0.005, wz);
    chassis.add(well);
  }

  // Sleek low-profile recessed M4 hood vents following exact hood pitch
  for (const sx of [-0.30, 0.30]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.009, 0.26), glossBlackMat);
    vent.position.set(sx, 0.902, 1.54);
    vent.rotation.x = 0.145;
    vent.rotation.y = sx > 0 ? -0.10 : 0.10;
    chassis.add(vent);
  }

  // Curved contoured Carbon Front Aero Splitter hugging exact lower bumper profile
  const splitterPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = (i / 16) * 2 - 1;
    const p = bumperSurfacePoint(true, u * 0.96, 0.04);
    splitterPoints.push(new THREE.Vector3(p.x, p.y - 0.005, p.z + 0.025));
  }
  const frontSplitter = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(splitterPoints), 22, 0.022, 8, false),
    carbonMat,
  );
  frontSplitter.castShadow = true;
  chassis.add(frontSplitter);

  // Sleek Carbon Side Skirts + Flush Fender Gills + Window Beltline Trim
  for (const sx of [-1, 1] as const) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 1.90), carbonMat);
    skirt.position.set(sx * 0.855, 0.268, 0.01);
    chassis.add(skirt);

    const gill = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.15, 0.075), glossBlackMat);
    gill.position.set(sx * 0.912, 0.64, 0.86);
    gill.rotation.z = sx * -0.06;
    chassis.add(gill);

    const beltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * (bodyHalfWidthAt(-1.56) - 0.125), bodyBeltYAt(-1.56) + 0.012, -1.56),
      new THREE.Vector3(sx * (bodyHalfWidthAt(-0.40) - 0.125), bodyBeltYAt(-0.40) + 0.012, -0.40),
      new THREE.Vector3(sx * (bodyHalfWidthAt(0.83) - 0.125), bodyBeltYAt(0.83) + 0.012, 0.83),
    ]);
    chassis.add(
      new THREE.Mesh(new THREE.TubeGeometry(beltCurve, 18, 0.015, 6, false), glossBlackMat),
    );
  }

  // ==========================================================
  // 2. FLOWING FASTBACK CARBON ROOF, CURVED PILLARS & GLASS
  // ==========================================================
  const carbonRoof = new THREE.Mesh(buildCarbonRoof(), carbonMat);
  carbonRoof.castShadow = true;
  carbonRoof.receiveShadow = true;
  chassis.add(carbonRoof);

  // Subtle shark-fin roof antenna
  const sharkFin = new THREE.Mesh(
    new THREE.ConeGeometry(0.036, 0.095, 6),
    glossBlackMat,
  );
  sharkFin.scale.set(0.65, 1, 2.2);
  sharkFin.position.set(0, 1.38, -0.68);
  sharkFin.rotation.x = -0.35;
  chassis.add(sharkFin);

  // Smooth curved TubeGeometry pillars connecting exact beltline <-> exact roof rails
  for (const sx of [-1, 1] as const) {
    const aCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * (bodyHalfWidthAt(0.84) - 0.115), bodyBeltYAt(0.84) + 0.02, 0.84),
      new THREE.Vector3(sx * 0.695, 1.15, 0.65),
      new THREE.Vector3(sx * roofRailHalfWAt(0.44), roofCenterYAt(0.44) - 0.01, 0.44),
    ]);
    const aPillar = new THREE.Mesh(new THREE.TubeGeometry(aCurve, 12, 0.036, 8, false), paintMaterial);
    aPillar.castShadow = true;
    chassis.add(aPillar);

    // Curved continuous roof side rail arch connecting A-pillar to C-pillar
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * roofRailHalfWAt(0.44), roofCenterYAt(0.44) - 0.01, 0.44),
      new THREE.Vector3(sx * roofRailHalfWAt(-0.18), roofCenterYAt(-0.18) - 0.01, -0.18),
      new THREE.Vector3(sx * roofRailHalfWAt(-0.88), roofCenterYAt(-0.88) - 0.012, -0.88),
    ]);
    const roofRail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 12, 0.038, 8, false), paintMaterial);
    roofRail.castShadow = true;
    chassis.add(roofRail);

    // Graceful fastback C-pillar flowing seamlessly into rear fender shoulder (no origin scaling!)
    const cCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * roofRailHalfWAt(-0.88), roofCenterYAt(-0.88) - 0.012, -0.88),
      new THREE.Vector3(sx * 0.68, 1.165, -1.23),
      new THREE.Vector3(sx * (bodyHalfWidthAt(-1.58) - 0.125), bodyBeltYAt(-1.58) + 0.025, -1.58),
    ]);
    const cPillar = new THREE.Mesh(new THREE.TubeGeometry(cCurve, 14, 0.056, 10, false), paintMaterial);
    cPillar.castShadow = true;
    chassis.add(cPillar);

    // Slim recessed gloss-black B-pillar
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.41, 0.075), glossBlackMat);
    bPillar.position.set(sx * 0.695, 1.14, -0.22);
    bPillar.rotation.z = sx * 0.34;
    chassis.add(bPillar);
  }

  // Curved front & rear roof headers locking glass edges cleanly to carbon roof
  const frontHeaderCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-roofRailHalfWAt(0.44), roofCenterYAt(0.44) - 0.012, 0.44),
    new THREE.Vector3(0, roofCenterYAt(0.44) + 0.03, 0.455),
    new THREE.Vector3(roofRailHalfWAt(0.44), roofCenterYAt(0.44) - 0.012, 0.44),
  ]);
  chassis.add(
    new THREE.Mesh(new THREE.TubeGeometry(frontHeaderCurve, 14, 0.028, 8, false), paintMaterial),
  );
  const rearHeaderCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-roofRailHalfWAt(-0.88), roofCenterYAt(-0.88) - 0.012, -0.88),
    new THREE.Vector3(0, roofCenterYAt(-0.88) + 0.03, -0.895),
    new THREE.Vector3(roofRailHalfWAt(-0.88), roofCenterYAt(-0.88) - 0.012, -0.88),
  ]);
  chassis.add(
    new THREE.Mesh(new THREE.TubeGeometry(rearHeaderCurve, 14, 0.028, 8, false), paintMaterial),
  );

  // Wrap-around curved windshield, sloping rear glass & frameless coupe side windows
  const windshield = new THREE.Mesh(buildCurvedWindshield(true), glassMaterial);
  windshield.renderOrder = 3;
  chassis.add(windshield);

  const rearGlass = new THREE.Mesh(buildCurvedWindshield(false), glassMaterial);
  rearGlass.renderOrder = 3;
  chassis.add(rearGlass);

  const leftGlass = new THREE.Mesh(buildSideGlass(1), glassMaterial);
  const rightGlass = new THREE.Mesh(buildSideGlass(-1), glassMaterial);
  leftGlass.renderOrder = 3;
  rightGlass.renderOrder = 3;
  chassis.add(leftGlass, rightGlass);

  // Sculpted curved carbon ducktail lip spoiler hugging trunk contour (no origin scaling!)
  const spoilerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.92, -2.23),
    new THREE.Vector3(0, 0.955, -2.275),
    new THREE.Vector3(0.62, 0.92, -2.23),
  ]);
  const spoiler = new THREE.Mesh(new THREE.TubeGeometry(spoilerCurve, 18, 0.03, 8, false), carbonMat);
  spoiler.castShadow = true;
  chassis.add(spoiler);

  // ==========================================================
  // 3. FRONT GRILLES, LASER HEADLIGHTS, TAILLIGHTS & QUAD EXHAUST
  // ==========================================================
  // Signature Tall Vertical G82 Kidney Grilles seated flush on exact curved nose surface
  for (const sx of [-1, 1]) {
    const uCenter = sx * 0.21;
    const pMid = bumperSurfacePoint(true, uCenter, 0.50);
    const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.255, 0.34, 0.055), glossBlackMat);
    grilleFrame.position.set(pMid.x, pMid.y, pMid.z - 0.012);
    grilleFrame.rotation.x = -0.075;
    grilleFrame.rotation.y = sx * 0.08;
    chassis.add(grilleFrame);

    for (let s = 0; s < 5; s++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.016, 0.062), matteTrimMat);
      slat.position.set(pMid.x, pMid.y - 0.125 + s * 0.062, pMid.z - 0.004);
      slat.rotation.y = sx * 0.08;
      chassis.add(slat);
    }
  }

  // Central lower aero intake bar nestled under grilles
  const pLower = bumperSurfacePoint(true, 0, 0.15);
  const centerIntake = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.095, 0.05), glossBlackMat);
  centerIntake.position.set(pLower.x, pLower.y, pLower.z - 0.012);
  chassis.add(centerIntake);

  // Front Bumper Side Air Intakes nestled cleanly against rounded corners
  for (const sx of [-1, 1]) {
    const pIn = bumperSurfacePoint(true, sx * 0.68, 0.28);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.17, 0.055), glossBlackMat);
    intake.position.set(pIn.x, pIn.y, pIn.z - 0.012);
    intake.rotation.y = sx * 0.24;
    chassis.add(intake);
  }

  // Sleek Swept-Back Laser Headlights + Twin Angular LED DRLs following curved nose contour
  for (const sx of [-1, 1]) {
    const pHL = bumperSurfacePoint(true, sx * 0.68, 0.80);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.082, 0.065), glossBlackMat);
    housing.position.set(pHL.x, pHL.y, pHL.z - 0.016);
    housing.rotation.y = sx * 0.26;
    housing.rotation.z = sx * -0.05;
    chassis.add(housing);

    const pOut = bumperSurfacePoint(true, sx * 0.78, 0.79);
    const drlOuter = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.022, 0.026), headlightDrlMat);
    drlOuter.position.set(pOut.x, pOut.y, pOut.z + 0.008);
    drlOuter.rotation.y = sx * 0.29;
    chassis.add(drlOuter);

    const pInn = bumperSurfacePoint(true, sx * 0.56, 0.79);
    const drlInner = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.022, 0.026), headlightDrlMat);
    drlInner.position.set(pInn.x, pInn.y, pInn.z + 0.008);
    drlInner.rotation.y = sx * 0.21;
    chassis.add(drlInner);
  }

  // Active Night Headlight SpotLights + Volumetric Cones
  const headlightBeamGroup = new THREE.Group();
  chassis.add(headlightBeamGroup);

  const headlightSpotLeft = new THREE.SpotLight(0xf5f9ff, 0, 95, Math.PI / 5.2, 0.55, 1.4);
  headlightSpotLeft.position.set(-0.62, 0.66, 2.32);
  headlightSpotLeft.target.position.set(-0.6, 0.0, 26);
  headlightBeamGroup.add(headlightSpotLeft, headlightSpotLeft.target);

  const headlightSpotRight = new THREE.SpotLight(0xf5f9ff, 0, 95, Math.PI / 5.2, 0.55, 1.4);
  headlightSpotRight.position.set(0.62, 0.66, 2.32);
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
  for (const sx of [-0.62, 0.62]) {
    const cone = new THREE.Mesh(coneGeo, beamMat);
    cone.position.set(sx, 0.65, 2.34);
    cone.rotation.x = 0.05;
    headlightBeamGroup.add(cone);
  }
  headlightBeamGroup.visible = false;

  // Slim Sculpted Wrap-Around G82 L-Shaped Rear Taillights locked to curved rear fascia
  for (const sx of [-1, 1]) {
    const pTail = bumperSurfacePoint(false, sx * 0.64, 0.80);
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.088, 0.065), glossBlackMat);
    tailHousing.position.set(pTail.x, pTail.y, pTail.z + 0.015);
    tailHousing.rotation.y = sx * -0.18;
    chassis.add(tailHousing);

    const tailBlade = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.028, 0.03), taillightMat);
    tailBlade.position.set(pTail.x, pTail.y - 0.015, pTail.z - 0.012);
    tailBlade.rotation.y = sx * -0.18;
    chassis.add(tailBlade);

    const pWing = bumperSurfacePoint(false, sx * 0.86, 0.81);
    const tailSideWing = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.072, 0.032), taillightMat);
    tailSideWing.position.set(pWing.x, pWing.y, pWing.z - 0.008);
    chassis.add(tailSideWing);

    const brakeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.022, 0.03), brakeLightMat);
    brakeStrip.position.set(pTail.x * 0.94, pTail.y + 0.026, pTail.z - 0.014);
    brakeStrip.rotation.y = sx * -0.18;
    chassis.add(brakeStrip);

    const pRev = bumperSurfacePoint(false, sx * 0.44, 0.72);
    const revStrip = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.02, 0.03), reverseLightMat);
    revStrip.position.set(pRev.x, pRev.y, pRev.z - 0.012);
    revStrip.rotation.y = sx * -0.12;
    chassis.add(revStrip);
  }

  // Sculpted Carbon Rear Diffuser + Aero Strakes + Quad Chrome M Exhaust Tips
  const pDiff = bumperSurfacePoint(false, 0, 0.08);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.19, 0.12), carbonMat);
  diffuser.position.set(0, pDiff.y + 0.01, pDiff.z + 0.068);
  chassis.add(diffuser);

  for (let i = -2; i <= 2; i++) {
    const uFin = i * 0.22;
    const pFin = bumperSurfacePoint(false, uFin, 0.05);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.15, 0.14), glossBlackMat);
    fin.position.set(pFin.x, pFin.y + 0.005, pFin.z + 0.025);
    chassis.add(fin);
  }

  const exhaustUs = [-0.62, -0.44, 0.44, 0.62];
  const exhaustGeo = new THREE.CylinderGeometry(0.046, 0.05, 0.22, 18);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustInnerGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.23, 16);
  exhaustInnerGeo.rotateX(Math.PI / 2);
  for (const eu of exhaustUs) {
    const pEx = bumperSurfacePoint(false, eu, 0.05);
    const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
    pipe.position.set(pEx.x, pEx.y + 0.01, pEx.z + 0.015);
    chassis.add(pipe);
    const inner = new THREE.Mesh(exhaustInnerGeo, glossBlackMat);
    inner.position.set(pEx.x, pEx.y + 0.01, pEx.z + 0.004);
    chassis.add(inner);
  }

  // Aerodynamic M-Style Winged Side Mirrors + Flush Handles + Roundel Emblems
  for (const sx of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.055), glossBlackMat);
    stalk.position.set(sx * 0.87, 0.96, 0.50);
    chassis.add(stalk);

    const mirrorCap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), carbonMat);
    mirrorCap.scale.set(1.18, 0.58, 0.82);
    mirrorCap.position.set(sx * 0.96, 0.985, 0.49);
    mirrorCap.rotation.y = sx > 0 ? -0.18 : 0.18;
    chassis.add(mirrorCap);

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.026, 0.16), glossBlackMat);
    handle.position.set(sx * 0.895, 0.82, -0.24);
    chassis.add(handle);
  }

  const emblemGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.012, 20);
  const pFrontNose = bumperSurfacePoint(true, 0, 1.0);
  const frontEmblem = new THREE.Mesh(emblemGeo, chromeMat);
  frontEmblem.position.set(0, pFrontNose.y + 0.02, pFrontNose.z - 0.06);
  frontEmblem.rotation.x = 0.25;
  chassis.add(frontEmblem);

  const pRearBadge = bumperSurfacePoint(false, 0, 0.9);
  const rearEmblem = new THREE.Mesh(emblemGeo, chromeMat);
  rearEmblem.position.set(0, pRearBadge.y, pRearBadge.z - 0.012);
  rearEmblem.rotation.x = Math.PI / 2;
  chassis.add(rearEmblem);

  // ==========================================================
  // 4. REFINED INTERIOR COCKPIT (Optimized for First-Person View)
  // ==========================================================
  const interior = new THREE.Group();
  chassis.add(interior);

  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 2.15), interiorLeatherMat);
  cabinFloor.position.set(0, 0.42, -0.32);
  interior.add(cabinFloor);

  // Inner cabin firewall, rear seat bulkhead, rear parcel shelf & door cards (zero see-through gaps!)
  const firewall = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.52, 0.10), interiorLeatherMat);
  firewall.position.set(0, 0.68, 0.82);
  interior.add(firewall);

  const rearBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.54, 0.12), interiorLeatherMat);
  rearBulkhead.position.set(0, 0.68, -0.96);
  interior.add(rearBulkhead);

  const parcelShelf = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.68), interiorLeatherMat);
  parcelShelf.position.set(0, 0.90, -1.26);
  interior.add(parcelShelf);

  for (const sx of [-1, 1]) {
    const doorCard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 2.02), interiorLeatherMat);
    doorCard.position.set(sx * 0.72, 0.66, -0.25);
    interior.add(doorCard);
  }

  const centerConsole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 1.38), interiorAccentMat);
  centerConsole.position.set(0, 0.58, -0.05);
  interior.add(centerConsole);

  const gearKnob = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.10, 0.055), chromeMat);
  gearKnob.position.set(0, 0.77, 0.18);
  gearKnob.rotation.x = 0.15;
  interior.add(gearKnob);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.21, 0.44), interiorLeatherMat);
  dash.position.set(0, 0.81, 0.56);
  interior.add(dash);

  const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.40, 0.03, 0.038), carbonMat);
  dashTrim.position.set(0, 0.83, 0.34);
  interior.add(dashTrim);

  // Curved BMW Live Cockpit Display (tucked cleanly beneath windshield cowl)
  const driverX = 0.35;
  const clusterScreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.40, 0.11, 0.02),
    new THREE.MeshStandardMaterial({
      color: 0x0b1628,
      emissive: 0x164e8c,
      emissiveIntensity: 0.9,
      roughness: 0.15,
    }),
  );
  clusterScreen.position.set(driverX, 0.925, 0.42);
  clusterScreen.rotation.x = -0.15;
  interior.add(clusterScreen);

  const rpmBarMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.02, 0.025),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
    }),
  );
  rpmBarMesh.position.set(driverX, 0.945, 0.405);
  interior.add(rpmBarMesh);

  const centerDisplay = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.115, 0.022),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.65,
      roughness: 0.15,
    }),
  );
  centerDisplay.position.set(-0.08, 0.93, 0.44);
  centerDisplay.rotation.y = 0.14;
  interior.add(centerDisplay);

  // M Sport Flat-Bottom Steering Wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(driverX, 0.92, 0.25);
  steeringWheel.rotation.x = 0.28;
  interior.add(steeringWheel);

  steeringWheel.add(
    new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.02, 12, 28), interiorLeatherMat),
  );
  const topMarker = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.04, 0.04), caliperMat);
  topMarker.position.set(0, 0.15, 0);
  steeringWheel.add(topMarker);

  const wheelCenter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.036, 18),
    interiorAccentMat,
  );
  wheelCenter.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelCenter);

  steeringWheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.028, 0.02), chromeMat));
  const spokeVert = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.135, 0.02), chromeMat);
  spokeVert.position.set(0, -0.072, 0);
  steeringWheel.add(spokeVert);

  // Sculpted M Carbon Bucket Seats
  for (const sx of [driverX, -driverX]) {
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.48), interiorLeatherMat);
    seatBase.position.set(sx, 0.52, -0.24);
    interior.add(seatBase);

    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.10), interiorLeatherMat);
    seatBack.position.set(sx, 0.84, -0.48);
    seatBack.rotation.x = -0.22;
    interior.add(seatBack);

    const headrest = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), interiorAccentMat);
    headrest.scale.set(0.95, 0.82, 0.55);
    headrest.position.set(sx, 1.15, -0.54);
    interior.add(headrest);
  }

  // ==========================================================
  // 5. WHEELS (Tucked Flush Inside Flared Arches), BRAKES & RIMS
  // ==========================================================
  const frontLeftPivot = new THREE.Group();
  const frontRightPivot = new THREE.Group();
  frontLeftPivot.position.set(0.845, WHEEL_RADIUS, FRONT_AXLE_Z);
  frontRightPivot.position.set(-0.845, WHEEL_RADIUS, FRONT_AXLE_Z);
  root.add(frontLeftPivot, frontRightPivot);

  const rearLeftMount = new THREE.Group();
  const rearRightMount = new THREE.Group();
  rearLeftMount.position.set(0.865, WHEEL_RADIUS, REAR_AXLE_Z);
  rearRightMount.position.set(-0.865, WHEEL_RADIUS, REAR_AXLE_Z);
  root.add(rearLeftMount, rearRightMount);

  const mounts = [frontLeftPivot, frontRightPivot, rearLeftMount, rearRightMount];
  const sides = [1, -1, 1, -1];
  const wheelMeshes: THREE.Group[] = [];
  const rimHolders: THREE.Group[] = [];

  const tireGeo = buildSculptedTireGeometry();
  const rotorGeo = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.58, WHEEL_RADIUS * 0.58, 0.036, 24);
  rotorGeo.rotateZ(Math.PI / 2);

  for (let i = 0; i < 4; i++) {
    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = !isSoftwareGl;
    spinGroup.add(tire);

    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.x = sides[i] * 0.03;
    spinGroup.add(rotor);

    const rimHolder = new THREE.Group();
    if (sides[i] < 0) {
      rimHolder.scale.x = -1;
    }
    rimHolder.add(buildRimSpokes(initialCustomization.wheelDesign, rimMaterial));
    spinGroup.add(rimHolder);

    // Non-spinning red M Performance brake caliper
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.165, 0.11), caliperMat);
    caliper.position.set(sides[i] * 0.04, 0.035, -0.145);
    mounts[i].add(caliper);

    mounts[i].add(spinGroup);
    wheelMeshes.push(spinGroup);
    rimHolders.push(rimHolder);
  }

  let currentDesign = initialCustomization.wheelDesign;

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

    if (c.wheelDesign !== currentDesign) {
      currentDesign = c.wheelDesign;
      for (const holder of rimHolders) {
        while (holder.children.length > 0) {
          holder.remove(holder.children[0]);
        }
        holder.add(buildRimSpokes(c.wheelDesign, rimMaterial));
      }
    }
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

    taillightMat.emissiveIntensity = headlightsOn || isNight ? 1.55 : 0.55;
    brakeLightMat.emissiveIntensity = braking ? 3.2 : headlightsOn ? 0.45 : 0.15;
    reverseLightMat.emissiveIntensity = reversing ? 2.8 : 0.0;
  };

  const setReflections = (enabled: boolean) => {
    paintMaterial.envMapIntensity = enabled ? 1.3 : 0.25;
    glassMaterial.envMapIntensity = enabled ? 1.35 : 0.28;
    rimMaterial.envMapIntensity = enabled ? 1.2 : 0.3;
    carbonMat.envMapIntensity = enabled ? 1.0 : 0.25;
    paintMaterial.needsUpdate = true;
    glassMaterial.needsUpdate = true;
    rimMaterial.needsUpdate = true;
  };

  applyCustomization(initialCustomization);

  return {
    root,
    chassis,
    frontLeftPivot,
    frontRightPivot,
    wheelMeshes,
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
