import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-3.5 select-none">
      <svg
        width={compact ? 38 : 48}
        height={compact ? 38 : 48}
        viewBox="0 0 56 56"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="2"
          y="2"
          width="52"
          height="52"
          rx="10"
          fill="#0c121b"
          stroke="#38bdf8"
          strokeWidth="1.6"
          strokeOpacity="0.65"
        />
        {/* Alpine mountain peak silhouettes */}
        <path
          d="M8 38L20 18L29 30L37 15L48 38"
          stroke="#e2e8f0"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Scenic winding road stripe cutting through valley */}
        <path
          d="M14 45C20 40 24 38 28 38C33 38 37 35 43 30"
          stroke="#38bdf8"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M20 44C24 41.5 27 40.5 31 40"
          stroke="#f59e0b"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="3 3"
        />
      </svg>

      <div className="flex flex-col">
        <div className="flex items-baseline gap-2">
          <span
            className={`font-display font-bold tracking-[0.14em] text-white hud-text-shadow ${
              compact ? 'text-xl' : 'text-[28px] leading-none'
            }`}
          >
            OPENDRIVE
          </span>
          <span
            className={`font-display font-semibold tracking-[0.12em] text-sky-400 ${
              compact ? 'text-base' : 'text-xl leading-none'
            }`}
          >
            3D
          </span>
        </div>
        {!compact && (
          <span className="mt-1.5 text-[11px] font-medium tracking-[0.2em] text-slate-300/80 uppercase">
            Open-World Driving Simulator
          </span>
        )}
      </div>
    </div>
  );
};
