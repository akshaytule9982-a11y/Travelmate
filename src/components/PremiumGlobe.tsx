import TravelMateGlobe from '../screens/TravelMateGlobe';

export interface PremiumGlobeProps {
  className?: string;
  wrapperClassName?: string;
}

export default function PremiumGlobe({ className, wrapperClassName }: PremiumGlobeProps = {}) {
  return (
    <div className={wrapperClassName !== undefined ? wrapperClassName : "w-full rounded-[1.5rem] overflow-hidden shadow-xl border border-slate-800 bg-[#020617]"}>
      <TravelMateGlobe
        className={
          className || 'relative w-full h-[460px] sm:h-[520px] bg-[#020617] overflow-hidden select-none'
        }
      />
    </div>
  );
}

export { TravelMateGlobe };
