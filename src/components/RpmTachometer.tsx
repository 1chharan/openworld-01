import React from 'react';
import { GearDisplay, SpeedUnit } from '../types/game';

interface RpmTachometerProps {
  rpm: number;
  maxRpm: number;
  redlineRpm: number;
  speedKmh: number;
  speedUnit: SpeedUnit;
  gear: GearDisplay;
}

const START_DEG = 148;
const SWEEP_DEG = 244;
const CX = 86;
const CY = 80;
const SEG_COUNT = 36;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const [sx, sy] = polarToCartesian(cx, cy, r, startDeg);
  const [ex, ey] = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
}

export const RpmTachometer: React.FC<RpmTachometerProps> = ({
  rpm,
  maxRpm,
  redlineRpm,
  speedKmh,
  speedUnit,
  gear,
}) => {
  const safeMax = Math.max(7000, maxRpm);
  const clampedRpm = Math.max(0, Math.min(safeMax, rpm));
  const rpmFrac = clampedRpm / safeMax;
  const redlineFrac = redlineRpm / safeMax;
  const isRedline = clampedRpm >= redlineRpm - 250;
  const isShiftZone = clampedRpm >= redlineRpm - 800;

  const displaySpeed =
    speedUnit === 'mph' ? Math.round(speedKmh * 0.621371) : Math.round(speedKmh);
  const unitText = speedUnit === 'mph' ? 'MPH' : 'KM/H';

  const needleDeg = START_DEG + rpmFrac * SWEEP_DEG;
  const [nx, ny] = polarToCartesian(CX, CY, 54, needleDeg);
  const [nTailX, nTailY] = polarToCartesian(CX, CY, -11, needleDeg);

  const redStartDeg = START_DEG + redlineFrac * SWEEP_DEG;
  const endDeg = START_DEG + SWEEP_DEG;

  const scaleMarks = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div
      className="relative flex flex-col items-end"
      data-testid="rpm-tachometer"
      aria-label={`Speed ${displaySpeed} ${unitText}, ${Math.round(clampedRpm)} RPM, Gear ${gear}`}
    >
      <div className="relative rounded-2xl border border-white/14 bg-[#090e15]/78 px-2.5 pt-1.5 pb-2 shadow-2xl">
        {/* Top high-RPM shift indicator bar */}
        <div className="mx-auto mb-0.5 flex w-24 items-center justify-center gap-1">
          {[0, 1, 2, 3, 4, 5].map((idx) => {
            const thresh = 0.72 + idx * 0.048;
            const lit = rpmFrac >= thresh;
            const color =
              idx >= 4 ? 'bg-rose-500' : idx >= 2 ? 'bg-amber-400' : 'bg-sky-400';
            return (
              <span
                key={idx}
                className={`h-1 flex-1 rounded-full transition-opacity duration-75 ${
                  lit ? `${color} opacity-100` : 'bg-white/12 opacity-60'
                }`}
              />
            );
          })}
        </div>

        <svg
          width="172"
          height="136"
          viewBox="0 0 172 136"
          fill="none"
          className="block overflow-visible"
        >
          {/* Subtle inner dial ring */}
          <path
            d={describeArc(CX, CY, 62, START_DEG, endDeg)}
            stroke="rgba(255,255,255,0.10)"
            strokeWidth="8"
            strokeLinecap="round"
          />

          {/* Redline outer accent zone (6,800 - 7,200 RPM) */}
          <path
            d={describeArc(CX, CY, 69, redStartDeg, endDeg)}
            stroke="#ef4444"
            strokeWidth="2.8"
            strokeLinecap="round"
          />

          {/* 36 crisp glowing radial tachometer segments */}
          {Array.from({ length: SEG_COUNT }, (_, i) => {
            const segFrac = (i + 0.5) / SEG_COUNT;
            const segDeg = START_DEG + segFrac * SWEEP_DEG;
            const active = rpmFrac >= i / SEG_COUNT;
            const [x1, y1] = polarToCartesian(CX, CY, 56.5, segDeg);
            const [x2, y2] = polarToCartesian(CX, CY, 64.5, segDeg);
            let stroke = 'rgba(255,255,255,0.14)';
            if (active) {
              if (segFrac >= redlineFrac - 0.03) stroke = '#f43f5e';
              else if (segFrac >= 0.76) stroke = '#f59e0b';
              else if (segFrac >= 0.48) stroke = '#38bdf8';
              else stroke = '#e2e8f0';
            } else if (segFrac >= redlineFrac - 0.03) {
              stroke = 'rgba(239,68,68,0.32)';
            }
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={stroke}
                strokeWidth={active ? '3.1' : '2.3'}
                strokeLinecap="round"
              />
            );
          })}

          {/* Clear RPM x1000 numeric labels (0..7) */}
          {scaleMarks.map((mark) => {
            const frac = (mark * 1000) / safeMax;
            const deg = START_DEG + frac * SWEEP_DEG;
            const [tx, ty] = polarToCartesian(CX, CY, 44.5, deg);
            const isRedMark = mark >= 7;
            return (
              <text
                key={mark}
                x={tx}
                y={ty + 3}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="700"
                fontFamily="Oxanium, sans-serif"
                fill={isRedMark ? '#f87171' : 'rgba(226,232,240,0.82)'}
              >
                {mark}
              </text>
            );
          })}

          {/* Sweeping sports-car tachometer needle */}
          <line
            x1={nTailX}
            y1={nTailY}
            x2={nx}
            y2={ny}
            stroke={isRedline ? '#fb7185' : '#38bdf8'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx={CX} cy={CY} r="4.5" fill="#0f172a" stroke="#e2e8f0" strokeWidth="1.6" />

          {/* Scale legend */}
          <text
            x={CX}
            y={CY - 16}
            textAnchor="middle"
            fontSize="6.5"
            fontWeight="600"
            letterSpacing="1.2"
            fill="rgba(148,163,184,0.75)"
          >
            RPM x1000
          </text>
        </svg>

        {/* Centered Digital Speed, Gear Badge & Live RPM Value */}
        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex flex-col items-center">
          <div className="flex items-baseline gap-1.5">
            <span
              className="font-display text-2xl font-bold leading-none tracking-tight text-white font-mono-num"
              data-testid="hud-speed"
            >
              {displaySpeed}
            </span>
            <span
              data-testid="hud-gear"
              className={`rounded px-1.5 py-0.5 font-display text-[11px] font-bold leading-none font-mono-num ${
                isRedline
                  ? 'bg-rose-500 text-white'
                  : isShiftZone
                  ? 'bg-amber-400 text-[#090e15]'
                  : 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40'
              }`}
            >
              {gear}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[9px] font-semibold tracking-[0.16em] uppercase">
            <span className="text-slate-300">{unitText}</span>
            <span className="text-white/25">·</span>
            <span
              className={`font-mono-num ${isRedline ? 'text-rose-400' : 'text-sky-300/90'}`}
              data-testid="hud-rpm"
            >
              {Math.round(clampedRpm)} RPM
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
