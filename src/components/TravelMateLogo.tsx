export const OFFICIAL_LOGO_URL = '/assets/travelmate-logo-transparent.png'
export const OFFICIAL_MARK_URL = '/assets/travelmate-mark-transparent.png'

interface TravelMateLogoProps {
  variant?: 'stacked' | 'inline'
  size?: 'sm' | 'md' | 'lg'
  showTagline?: boolean
}

export default function TravelMateLogo({
  variant = 'inline',
  size = 'md',
  showTagline = true,
}: TravelMateLogoProps) {
  if (variant === 'inline' && size === 'sm') {
    return (
      <div className="flex items-center gap-2 select-none">
        <img
          src={OFFICIAL_MARK_URL}
          alt="TravelMate"
          className="w-10 h-10 object-contain drop-shadow-[0_3px_10px_rgba(0,114,255,0.24)] shrink-0"
        />
        <div className="text-left">
          <div className="text-[20px] font-extrabold tracking-tight leading-none">
            <span className="text-[#0A192F]">Travel</span>
            <span className="text-[#007BFF]">Mate</span>
          </div>
          {showTagline && (
            <p className="text-[10.5px] font-medium text-[#334155] mt-0.5 leading-none">
              Your companion for every journey.
            </p>
          )}
        </div>
      </div>
    )
  }

  const logoHeight =
    size === 'lg' ? 'h-[92px]' : size === 'sm' ? 'h-12' : 'h-[68px]'

  return (
    <div className="flex flex-col items-center text-center select-none">
      <img
        src={OFFICIAL_LOGO_URL}
        alt="TravelMate"
        className={`${logoHeight} w-auto object-contain drop-shadow-[0_6px_18px_rgba(0,114,255,0.22)]`}
      />
      {showTagline && (
        <p className="text-[12px] font-semibold text-[#1E293B] mt-1.5 drop-shadow-[0_1px_4px_rgba(255,255,255,0.85)]">
          Your companion for every journey.
        </p>
      )}
    </div>
  )
}
