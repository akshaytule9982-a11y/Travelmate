import React from 'react'

export default function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh] w-full bg-slate-950 flex items-center justify-center sm:p-4 md:p-6">
      <div className="relative w-full sm:max-w-[430px] min-h-[100dvh] sm:min-h-[844px] sm:max-h-[920px] sm:rounded-[36px] overflow-hidden shadow-2xl flex flex-col bg-slate-950">
        {children}
      </div>
    </div>
  )
}
