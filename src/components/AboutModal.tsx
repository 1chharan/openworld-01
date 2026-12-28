import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface AboutModalProps {
  onBack: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ onBack }) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/78 p-6"
      data-testid="about-modal"
    >
      <div className="w-full max-w-[600px] rounded-2xl border border-white/14 bg-[#0c111a] p-7 shadow-2xl">
        <BrandLogo compact />

        <p className="mt-5 text-sm leading-relaxed text-slate-300">
          OpenDrive 3D V1 is a peaceful desktop open-world driving simulator built around one
          focused experience: driving a BMW M4 Competition (G82) freely across connected natural
          landscapes — alpine mountain passes, dense pine and broadleaf forests, mirror-clear
          lakes, timber bridges, and sunlit green meadows.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-4 border-y border-white/10 py-4 text-xs">
          <div>
            <div className="text-slate-400">Vehicle</div>
            <div className="mt-1 font-semibold text-white">BMW M4 Competition G82</div>
          </div>
          <div>
            <div className="text-slate-400">Powertrain</div>
            <div className="mt-1 font-semibold text-white">3.0L Twin-Turbo I6 · 8-Speed</div>
          </div>
          <div>
            <div className="text-slate-400">World Regions</div>
            <div className="mt-1 font-semibold text-white">Mountains · Forest · Lake · Meadows</div>
          </div>
          <div>
            <div className="text-slate-400">Dynamic Systems</div>
            <div className="mt-1 font-semibold text-white">6 Weathers · Full Day/Night Cycle</div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between">
          <span className="text-xs text-slate-500">Version V1 · Desktop Browser Edition</span>
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2 font-display text-xs font-bold tracking-[0.12em] text-[#071019] hover:bg-sky-400"
          >
            <ArrowLeft className="h-4 w-4" />
            BACK TO MENU
          </button>
        </div>
      </div>
    </div>
  );
};
