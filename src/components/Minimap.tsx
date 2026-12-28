import React, { useEffect, useRef } from 'react';
import { MinimapMode, REGION_INFO, RegionId } from '../types/game';
import { ALL_RIVERS, LAKES, ROAD_SAMPLES, WORLD_RADIUS } from '../world/roadNetwork';

interface MinimapProps {
  x: number;
  z: number;
  heading: number;
  region: RegionId;
  mode: MinimapMode;
  onCycleMode: () => void;
}

export const Minimap: React.FC<MinimapProps> = ({
  x,
  z,
  heading,
  region,
  mode,
  onCycleMode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (mode === 'hidden') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = mode === 'enlarged' ? 300 : 176;
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }

    const scale = (size * 0.44) / (WORLD_RADIUS * 0.72);
    const toScreen = (wx: number, wz: number): [number, number] => [
      size * 0.5 + wx * scale,
      size * 0.5 + wz * scale,
    ];

    // Background topographic dark slate
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(10, 15, 22, 0.78)';
    ctx.fillRect(0, 0, size, size);

    // Subtle elevation contour rings
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let r = 1; r <= 3; r++) {
      ctx.beginPath();
      ctx.arc(size * 0.5, size * 0.5, size * 0.14 * r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw Lakes & Ponds
    for (const lake of LAKES) {
      const [lx, lz] = toScreen(lake.x, lake.z);
      ctx.fillStyle = 'rgba(34, 134, 198, 0.72)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(lx, lz, lake.rx * scale * 1.08, lake.rz * scale * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Draw Flowing Rivers (Crystal Valley River & Western Pine Brook)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = mode === 'enlarged' ? 3.2 : 2.0;
    for (const river of ALL_RIVERS) {
      ctx.beginPath();
      for (let i = 0; i < river.length; i++) {
        const rp = river[i];
        const [rx, rz] = toScreen(rp.x, rp.z);
        if (i === 0) ctx.moveTo(rx, rz);
        else ctx.lineTo(rx, rz);
      }
      ctx.stroke();
    }

    // Draw Continuous Scenic Highway Loop
    ctx.beginPath();
    for (let i = 0; i < ROAD_SAMPLES.length; i++) {
      const p = ROAD_SAMPLES[i];
      const [sx, sy] = toScreen(p.x, p.z);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.lineWidth = mode === 'enlarged' ? 5.5 : 4;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(241, 245, 249, 0.88)';
    ctx.lineWidth = mode === 'enlarged' ? 2.0 : 1.4;
    ctx.stroke();

    // Highlight Bridge crossings
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = mode === 'enlarged' ? 3.2 : 2.2;
    let inBridge = false;
    ctx.beginPath();
    for (let i = 0; i < ROAD_SAMPLES.length; i++) {
      const p = ROAD_SAMPLES[i];
      if (p.isBridge) {
        const [sx, sy] = toScreen(p.x, p.z);
        if (!inBridge) {
          ctx.moveTo(sx, sy);
          inBridge = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      } else {
        inBridge = false;
      }
    }
    ctx.stroke();

    // Region labels when enlarged
    if (mode === 'enlarged') {
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.textAlign = 'center';
      const labels: Array<[string, number, number]> = [
        ['EMERALD RIDGE', -80, -1120],
        ['PINE VALLEY', 1360, -40],
        ['EMERALD LAKE', 40, 260],
        ['GREEN HIGHLANDS', -1420, -240],
      ];
      for (const [text, wx, wz] of labels) {
        const [lx, ly] = toScreen(wx, wz);
        ctx.fillText(text, lx, ly);
      }
    }

    // Compass North marker
    ctx.font = '700 10px "Oxanium", sans-serif';
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.fillText('N', size * 0.5, 13);

    // Player Vehicle Arrow (Heading 0 = +Z which is downward on North-up map, +PI/2 = +X right)
    const [px, py] = toScreen(x, z);
    ctx.save();
    ctx.translate(px, py);
    // Heading angle in canvas coords: forward is (sin(h), cos(h))
    const canvasAngle = Math.atan2(Math.cos(heading), Math.sin(heading));
    ctx.rotate(canvasAngle);

    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0b0f14';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-6, -5.5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [x, z, heading, mode]);

  if (mode === 'hidden') return null;

  const isLarge = mode === 'enlarged';

  return (
    <div
      className="pointer-events-auto flex flex-col gap-1.5"
      data-testid="minimap"
    >
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          onCycleMode();
        }}
        tabIndex={-1}
        aria-label={isLarge ? 'Hide minimap' : 'Enlarge minimap'}
        title="Click or press M to resize/hide map"
        className="relative overflow-hidden rounded-lg border border-white/15 bg-[#0a0f16]/90 shadow-lg transition-transform duration-150 hover:border-sky-400/50"
      >
        <canvas
          ref={canvasRef}
          width={isLarge ? 300 : 176}
          height={isLarge ? 300 : 176}
          className="block"
        />
        <div className="flex items-center justify-between border-t border-white/10 px-2.5 py-1.5 text-[11px]">
          <span className="font-medium text-slate-200 truncate">
            {REGION_INFO[region].name}
          </span>
          <span className="font-mono-num text-[10px] text-slate-400 ml-2 shrink-0">
            M
          </span>
        </div>
      </button>
    </div>
  );
};
