import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  terrainGrassMap: THREE.CanvasTexture;
  terrainDetailBump: THREE.CanvasTexture;
  woodFenceMap: THREE.CanvasTexture;
  metalGuardrailMap: THREE.CanvasTexture;
  concreteBarrierMap: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  cloudPuff: THREE.CanvasTexture;
  bridgeDeckMap: THREE.CanvasTexture;
  garageFloorMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.min(Math.max(maxAnisotropy, 1), 16);

  // =========================================================================
  // 1. WEATHERED COUNTRYSIDE ASPHALT (Warm grey-taupe aggregate + double white lines)
  // =========================================================================
  const [asphCanvas, asphCtx] = makeCanvas(512, 512);
  asphCtx.fillStyle = '#6f6c66';
  asphCtx.fillRect(0, 0, 512, 512);

  // Fine mineral pebble aggregate grain
  for (let i = 0; i < 36000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const base = 92 + Math.floor(Math.random() * 44);
    const warm = Math.floor(Math.random() * 7);
    asphCtx.fillStyle = `rgb(${base + warm},${base + warm - 2},${base - 5})`;
    asphCtx.fillRect(x, y, 1.8, 1.8);
  }

  // Subtle weathered tonal blotches
  for (let i = 0; i < 45; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 18 + Math.random() * 44;
    const grad = asphCtx.createRadialGradient(x, y, 2, x, y, r);
    const tone = Math.random() > 0.5 ? 'rgba(255,250,240,0.06)' : 'rgba(38,36,32,0.09)';
    grad.addColorStop(0, tone);
    grad.addColorStop(1, 'rgba(110,106,100,0)');
    asphCtx.fillStyle = grad;
    asphCtx.beginPath();
    asphCtx.arc(x, y, r, 0, Math.PI * 2);
    asphCtx.fill();
  }

  // Subtle realistic tire track darkening down both lanes
  const drawTrack = (cx: number) => {
    const grad = asphCtx.createLinearGradient(cx - 42, 0, cx + 42, 0);
    grad.addColorStop(0, 'rgba(36,34,30,0)');
    grad.addColorStop(0.5, 'rgba(36,34,30,0.22)');
    grad.addColorStop(1, 'rgba(36,34,30,0)');
    asphCtx.fillStyle = grad;
    asphCtx.fillRect(cx - 42, 0, 84, 512);
  };
  drawTrack(142);
  drawTrack(370);

  // Soft grassy-earth gravel verge edges
  const leftEdgeGrad = asphCtx.createLinearGradient(0, 0, 26, 0);
  leftEdgeGrad.addColorStop(0, '#5a5a44');
  leftEdgeGrad.addColorStop(1, 'rgba(111,108,102,0)');
  asphCtx.fillStyle = leftEdgeGrad;
  asphCtx.fillRect(0, 0, 26, 512);

  const rightEdgeGrad = asphCtx.createLinearGradient(486, 0, 512, 0);
  rightEdgeGrad.addColorStop(0, 'rgba(111,108,102,0)');
  rightEdgeGrad.addColorStop(1, '#5a5a44');
  asphCtx.fillStyle = rightEdgeGrad;
  asphCtx.fillRect(486, 0, 26, 512);

  // Crisp solid white outer edge lines (matching scenic countryside road reference)
  asphCtx.fillStyle = 'rgba(244, 246, 248, 0.92)';
  asphCtx.fillRect(28, 0, 7, 512);
  asphCtx.fillRect(477, 0, 7, 512);

  // Crisp double solid white center dividing lines
  asphCtx.fillStyle = 'rgba(242, 244, 246, 0.90)';
  asphCtx.fillRect(246, 0, 6, 512);
  asphCtx.fillRect(260, 0, 6, 512);

  const asphaltMap = new THREE.CanvasTexture(asphCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = aniso;

  // =========================================================================
  // 2. ASPHALT MICRO-BUMP MAP
  // =========================================================================
  const [bumpCanvas, bumpCtx] = makeCanvas(256, 256);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16000; i++) {
    const v = 78 + Math.floor(Math.random() * 98);
    bumpCtx.fillStyle = `rgb(${v},${v},${v})`;
    bumpCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltBump = new THREE.CanvasTexture(bumpCanvas);
  asphaltBump.wrapS = THREE.RepeatWrapping;
  asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = aniso;

  // =========================================================================
  // 3. HIGH-CRAFT WOVEN MEADOW GRASS & LEAF-LITTER DETAIL MAP
  // Multiplies cleanly with biome vertex colors (golden hills, lush meadows, dark woods)
  // =========================================================================
  const [grassCanvas, grassCtx] = makeCanvas(512, 512);
  grassCtx.fillStyle = '#d4d3c8';
  grassCtx.fillRect(0, 0, 512, 512);

  // Soft natural soil/tuft mottling underneath grass blades
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 10 + Math.random() * 34;
    const tone =
      Math.random() > 0.45 ? 'rgba(255,252,235,0.16)' : 'rgba(92,86,62,0.22)';
    const g = grassCtx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, tone);
    g.addColorStop(1, 'rgba(212,211,200,0)');
    grassCtx.fillStyle = g;
    grassCtx.beginPath();
    grassCtx.arc(x, y, r, 0, Math.PI * 2);
    grassCtx.fill();
  }

  // Dense multi-directional sunlit woven grass & dry-straw strokes (crisp tactile feel off-road!)
  for (let i = 0; i < 28000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const angle = Math.random() * Math.PI;
    const len = 3.0 + Math.random() * 6.5;
    const bright = Math.random();
    let v: number;
    if (bright < 0.35) {
      v = 112 + Math.floor(Math.random() * 42); // dark shadow crevices between blades
    } else if (bright < 0.78) {
      v = 175 + Math.floor(Math.random() * 44); // mid sunlit turf
    } else {
      v = 225 + Math.floor(Math.random() * 30); // sunlit straw highlight tips
    }
    grassCtx.strokeStyle = `rgba(${v},${v},${Math.max(0, v - 10)},0.68)`;
    grassCtx.lineWidth = 1.0 + Math.random() * 0.8;
    grassCtx.beginPath();
    grassCtx.moveTo(x, y);
    grassCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    grassCtx.stroke();
  }

  const terrainGrassMap = new THREE.CanvasTexture(grassCanvas);
  terrainGrassMap.colorSpace = THREE.SRGBColorSpace;
  terrainGrassMap.wrapS = THREE.RepeatWrapping;
  terrainGrassMap.wrapT = THREE.RepeatWrapping;
  terrainGrassMap.repeat.set(22, 22);
  terrainGrassMap.anisotropy = aniso;

  // =========================================================================
  // 4. TERRAIN TURF MICRO-BUMP MAP
  // =========================================================================
  const [terCanvas, terCtx] = makeCanvas(256, 256);
  terCtx.fillStyle = '#808080';
  terCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16000; i++) {
    const v = 45 + Math.floor(Math.random() * 165);
    terCtx.fillStyle = `rgb(${v},${v},${v})`;
    const sz = 1 + Math.random() * 2.2;
    terCtx.fillRect(Math.random() * 256, Math.random() * 256, sz, sz);
  }
  const terrainDetailBump = new THREE.CanvasTexture(terCanvas);
  terrainDetailBump.wrapS = THREE.RepeatWrapping;
  terrainDetailBump.wrapT = THREE.RepeatWrapping;
  terrainDetailBump.repeat.set(22, 22);
  terrainDetailBump.anisotropy = aniso;

  // =========================================================================
  // 5. RUSTIC WEATHERED WOOD PLANK TEXTURE (for scenic roadside post-and-rail fence)
  // =========================================================================
  const [woodCanvas, woodCtx] = makeCanvas(256, 256);
  woodCtx.fillStyle = '#5c4b37';
  woodCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const shade = 74 + Math.floor(Math.sin(y * 0.25) * 14 + (Math.random() - 0.5) * 24);
    woodCtx.fillStyle = `rgb(${shade + 18},${shade + 4},${Math.max(20, shade - 14)})`;
    woodCtx.fillRect(0, y, 256, 2);
  }
  // Subtle wood knots & weathering cracks
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const len = 14 + Math.random() * 40;
    woodCtx.fillStyle = Math.random() > 0.5 ? 'rgba(32,24,16,0.28)' : 'rgba(138,122,98,0.22)';
    woodCtx.fillRect(x, y, len, 1.5);
  }
  const woodFenceMap = new THREE.CanvasTexture(woodCanvas);
  woodFenceMap.colorSpace = THREE.SRGBColorSpace;
  woodFenceMap.wrapS = THREE.RepeatWrapping;
  woodFenceMap.wrapT = THREE.RepeatWrapping;
  woodFenceMap.anisotropy = aniso;

  // =========================================================================
  // 5b. GALVANIZED CORRUGATED STEEL W-BEAM HIGHWAY GUARDRAIL TEXTURE
  // =========================================================================
  const [metalCanvas, metalCtx] = makeCanvas(256, 128);
  const metalGrad = metalCtx.createLinearGradient(0, 0, 0, 128);
  metalGrad.addColorStop(0.0, '#aeb6bf');
  metalGrad.addColorStop(0.18, '#dde3ea');
  metalGrad.addColorStop(0.36, '#87919c');
  metalGrad.addColorStop(0.5, '#d7dde5');
  metalGrad.addColorStop(0.64, '#7d8792');
  metalGrad.addColorStop(0.82, '#cfd6df');
  metalGrad.addColorStop(1.0, '#78828c');
  metalCtx.fillStyle = metalGrad;
  metalCtx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2400; i++) {
    const shade = 140 + Math.floor(Math.random() * 85);
    metalCtx.fillStyle = `rgba(${shade},${shade + 3},${shade + 6},0.16)`;
    metalCtx.fillRect(Math.random() * 256, Math.random() * 128, 12 + Math.random() * 24, 1.5);
  }
  // Subtle splice bolts
  metalCtx.fillStyle = '#5b646e';
  for (const bx of [16, 144]) {
    metalCtx.fillRect(bx, 22, 4, 4);
    metalCtx.fillRect(bx, 62, 4, 4);
    metalCtx.fillRect(bx, 102, 4, 4);
  }
  const metalGuardrailMap = new THREE.CanvasTexture(metalCanvas);
  metalGuardrailMap.colorSpace = THREE.SRGBColorSpace;
  metalGuardrailMap.wrapS = THREE.RepeatWrapping;
  metalGuardrailMap.wrapT = THREE.RepeatWrapping;
  metalGuardrailMap.anisotropy = aniso;

  // =========================================================================
  // 5c. WEATHERED CONCRETE MOUNTAIN CLIFF BARRIER TEXTURE
  // =========================================================================
  const [concCanvas, concCtx] = makeCanvas(256, 128);
  concCtx.fillStyle = '#9b9e9c';
  concCtx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 6500; i++) {
    const v = 122 + Math.floor(Math.random() * 58);
    concCtx.fillStyle = `rgb(${v},${v + 1},${v - 2})`;
    concCtx.fillRect(Math.random() * 256, Math.random() * 128, 2.2, 2.2);
  }
  // Subtle horizontal bevel shade & concrete expansion seam
  const concShade = concCtx.createLinearGradient(0, 0, 0, 128);
  concShade.addColorStop(0, 'rgba(255,255,255,0.16)');
  concShade.addColorStop(0.55, 'rgba(0,0,0,0.02)');
  concShade.addColorStop(1, 'rgba(35,38,34,0.28)');
  concCtx.fillStyle = concShade;
  concCtx.fillRect(0, 0, 256, 128);
  concCtx.fillStyle = 'rgba(42,44,42,0.42)';
  concCtx.fillRect(126, 0, 3, 128);
  const concreteBarrierMap = new THREE.CanvasTexture(concCanvas);
  concreteBarrierMap.colorSpace = THREE.SRGBColorSpace;
  concreteBarrierMap.wrapS = THREE.RepeatWrapping;
  concreteBarrierMap.wrapT = THREE.RepeatWrapping;
  concreteBarrierMap.anisotropy = aniso;

  // =========================================================================
  // 6. REALISTIC MULTI-FREQUENCY LAKE WATER RIPPLE NORMAL MAP
  // =========================================================================
  const [watCanvas, watCtx] = makeCanvas(256, 256);
  const img = watCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const dx =
        Math.cos(u * 2 + v * 3) * 0.28 +
        Math.cos(u * 6 - v * 4) * 0.22 +
        Math.sin(u * 12 + v * 9) * 0.16 +
        Math.cos(u * 19 - v * 15) * 0.08;
      const dy =
        Math.sin(v * 3 - u * 2) * 0.28 +
        Math.cos(v * 5 + u * 6) * 0.22 +
        Math.cos(v * 11 - u * 10) * 0.16 +
        Math.sin(v * 17 + u * 13) * 0.08;
      const idx = (y * 256 + x) * 4;
      img.data[idx] = Math.floor((dx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      img.data[idx + 2] = 242;
      img.data[idx + 3] = 255;
    }
  }
  watCtx.putImageData(img, 0, 0);
  const waterNormal = new THREE.CanvasTexture(watCanvas);
  waterNormal.wrapS = THREE.RepeatWrapping;
  waterNormal.wrapT = THREE.RepeatWrapping;
  waterNormal.repeat.set(32, 32);
  waterNormal.anisotropy = aniso;

  // =========================================================================
  // 7. SOFT RADIAL CONTACT SHADOW DISC (for BMW grounding)
  // =========================================================================
  const [shadCanvas, shadCtx] = makeCanvas(256, 256);
  const shadGrad = shadCtx.createRadialGradient(128, 128, 22, 128, 128, 124);
  shadGrad.addColorStop(0, 'rgba(0,0,0,0.84)');
  shadGrad.addColorStop(0.55, 'rgba(0,0,0,0.48)');
  shadGrad.addColorStop(0.84, 'rgba(0,0,0,0.14)');
  shadGrad.addColorStop(1, 'rgba(0,0,0,0)');
  shadCtx.fillStyle = shadGrad;
  shadCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shadCanvas);

  // =========================================================================
  // 8. SOFT WISPY CUMULUS CLOUD PUFF TEXTURE
  // =========================================================================
  const [cloudCanvas, cloudCtx] = makeCanvas(256, 256);
  const drawPuff = (cx: number, cy: number, r: number, alpha: number) => {
    const g = cloudCtx.createRadialGradient(cx, cy, r * 0.06, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.45, `rgba(248,252,255,${alpha * 0.55})`);
    g.addColorStop(0.82, `rgba(235,244,255,${alpha * 0.16})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    cloudCtx.fillStyle = g;
    cloudCtx.beginPath();
    cloudCtx.arc(cx, cy, r, 0, Math.PI * 2);
    cloudCtx.fill();
  };
  drawPuff(128, 134, 88, 0.58);
  drawPuff(72, 146, 66, 0.48);
  drawPuff(184, 144, 68, 0.48);
  drawPuff(112, 98, 58, 0.42);
  drawPuff(160, 106, 52, 0.36);
  const cloudPuff = new THREE.CanvasTexture(cloudCanvas);
  cloudPuff.colorSpace = THREE.SRGBColorSpace;

  // =========================================================================
  // 9. BRIDGE CONCRETE/ASPHALT DECK TEXTURE (matching warm country road)
  // =========================================================================
  const [brCanvas, brCtx] = makeCanvas(512, 256);
  brCtx.fillStyle = '#73706a';
  brCtx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 8000; i++) {
    const v = 96 + Math.floor(Math.random() * 34);
    brCtx.fillStyle = `rgb(${v + 4},${v + 2},${v - 2})`;
    brCtx.fillRect(Math.random() * 512, Math.random() * 256, 2, 2);
  }
  brCtx.fillStyle = 'rgba(42,40,36,0.45)';
  brCtx.fillRect(0, 124, 512, 3);
  brCtx.fillStyle = '#928d84';
  brCtx.fillRect(0, 0, 24, 256);
  brCtx.fillRect(488, 0, 24, 256);
  brCtx.fillStyle = 'rgba(244,246,248,0.92)';
  brCtx.fillRect(30, 0, 7, 256);
  brCtx.fillRect(475, 0, 7, 256);
  brCtx.fillRect(246, 0, 6, 256);
  brCtx.fillRect(260, 0, 6, 256);
  const bridgeDeckMap = new THREE.CanvasTexture(brCanvas);
  bridgeDeckMap.colorSpace = THREE.SRGBColorSpace;
  bridgeDeckMap.wrapS = THREE.ClampToEdgeWrapping;
  bridgeDeckMap.wrapT = THREE.RepeatWrapping;
  bridgeDeckMap.anisotropy = aniso;

  // =========================================================================
  // 10. GARAGE ARCHITECTURAL POLISHED CONCRETE FLOOR TEXTURE
  // =========================================================================
  const [garCanvas, garCtx] = makeCanvas(512, 512);
  garCtx.fillStyle = '#181c22';
  garCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8000; i++) {
    const v = 22 + Math.floor(Math.random() * 14);
    garCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    garCtx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  garCtx.strokeStyle = 'rgba(255,255,255,0.06)';
  garCtx.lineWidth = 2;
  garCtx.strokeRect(1, 1, 510, 510);
  garCtx.beginPath();
  garCtx.moveTo(256, 0);
  garCtx.lineTo(256, 512);
  garCtx.moveTo(0, 256);
  garCtx.lineTo(512, 256);
  garCtx.stroke();
  const garageFloorMap = new THREE.CanvasTexture(garCanvas);
  garageFloorMap.colorSpace = THREE.SRGBColorSpace;
  garageFloorMap.wrapS = THREE.RepeatWrapping;
  garageFloorMap.wrapT = THREE.RepeatWrapping;
  garageFloorMap.repeat.set(8, 8);
  garageFloorMap.anisotropy = aniso;

  return {
    asphaltMap,
    asphaltBump,
    terrainGrassMap,
    terrainDetailBump,
    woodFenceMap,
    metalGuardrailMap,
    concreteBarrierMap,
    waterNormal,
    contactShadow,
    cloudPuff,
    bridgeDeckMap,
    garageFloorMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      terrainGrassMap.dispose();
      terrainDetailBump.dispose();
      woodFenceMap.dispose();
      metalGuardrailMap.dispose();
      concreteBarrierMap.dispose();
      waterNormal.dispose();
      contactShadow.dispose();
      cloudPuff.dispose();
      bridgeDeckMap.dispose();
      garageFloorMap.dispose();
    },
  };
}
