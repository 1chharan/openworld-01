import React, { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';

interface PerfOverlayProps {
  fps: number;
  drawCalls: number;
  triangles: number;
}

export const PerfOverlay: React.FC<PerfOverlayProps> = ({ fps, drawCalls, triangles }) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'F3' && !e.repeat) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fpsColor =
    fps >= 50 ? 'text-emerald-300' : fps >= 30 ? 'text-amber-300' : 'text-rose-300';

  return (
    <div className="pointer-events-none fixed top-3 left-1/2 z-40 flex -translate-x-1/2 flex-col items-center gap-1.5">
      <button
        type="button"
        tabIndex={-1}
        aria-expanded={open}
        aria-label="Toggle performance overlay (F3)"
        data-testid="perf-overlay-toggle"
        onClick={(e) => {
          e.currentTarget.blur();
          setOpen((prev) => !prev);
        }}
        className={`pointer-events-auto flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10px] font-semibold tracking-[0.14em] uppercase transition-colors ${
          open
            ? 'border-sky-400/50 bg-[#0a1220]/90 text-sky-200'
            : 'border-white/15 bg-[#0a0f16]/75 text-slate-300 hover:bg-[#131b26]/90 hover:text-white'
        }`}
      >
        <Activity className="h-3 w-3" />
        <span>Perf</span>
        <span className="text-[9px] font-normal text-slate-400">F3</span>
      </button>

      {open && (
        <div
          role="region"
          aria-label="Performance statistics"
          data-testid="perf-overlay"
          className="pointer-events-none flex items-center gap-4 rounded-md border border-white/15 bg-[#0a0f16]/88 px-3.5 py-1.5 font-mono-num text-[11px] text-slate-100 shadow-lg"
        >
          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
              FPS
            </span>
            <span className={`font-semibold ${fpsColor}`} data-testid="perf-fps">
              {fps}
            </span>
          </div>

          <span className="h-3 w-px bg-white/15" aria-hidden="true" />

          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
              Draw Calls
            </span>
            <span className="font-semibold text-sky-200" data-testid="perf-draw-calls">
              {drawCalls.toLocaleString()}
            </span>
          </div>

          <span className="h-3 w-px bg-white/15" aria-hidden="true" />

          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
              Triangles
            </span>
            <span className="font-semibold text-slate-100" data-testid="perf-triangles">
              {triangles.toLocaleString()}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
