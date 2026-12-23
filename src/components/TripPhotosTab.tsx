import React, { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, X, Image as ImageIcon } from 'lucide-react'
import { runWithMediaPermission } from '../lib/permissions'

export interface UserJourneyPhoto {
  id: string
  url: string
  addedAt: string
}

function getPhotosStorageKey(tripId: string): string {
  return `travelmate_trip_photos_${tripId || 'trip'}`
}

export function loadTripPhotos(tripId: string): UserJourneyPhoto[] {
  try {
    const raw = localStorage.getItem(getPhotosStorageKey(tripId))
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveTripPhotos(tripId: string, photos: UserJourneyPhoto[]): void {
  try {
    localStorage.setItem(getPhotosStorageKey(tripId), JSON.stringify(photos))
    window.dispatchEvent(new Event('travelmate_trips_updated'))
  } catch (e) {
    console.warn('Could not save photos to localStorage:', e)
  }
}

function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      const img = new Image()
      img.onload = () => {
        const maxW = 1000
        const scale = img.width > maxW ? maxW / img.width : 1
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(dataUrl)
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      img.onerror = () => resolve(dataUrl)
      img.src = dataUrl
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export default function TripPhotosTab({
  tripId,
  destination,
  stopPhotos = [],
  readOnly = false,
  onPhotosChange
}: {
  tripId: string
  destination: string
  stopPhotos?: { url: string; label?: string }[]
  readOnly?: boolean
  onPhotosChange?: (photos: UserJourneyPhoto[]) => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [userPhotos, setUserPhotos] = useState<UserJourneyPhoto[]>(() =>
    readOnly ? [] : loadTripPhotos(tripId)
  )
  const [uploading, setUploading] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)

  useEffect(() => {
    setUserPhotos(readOnly ? [] : loadTripPhotos(tripId))
  }, [tripId, readOnly])

  const updatePhotos = (next: UserJourneyPhoto[]) => {
    if (readOnly) return
    setUserPhotos(next)
    saveTripPhotos(tripId, next)
    onPhotosChange?.(next)
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    setUploading(true)
    try {
      const compressed = await Promise.all(files.map(compressImageFile))
      const added: UserJourneyPhoto[] = compressed.map((url, idx) => ({
        id: `photo-${Date.now()}-${idx}`,
        url,
        addedAt: new Date().toISOString()
      }))
      updatePhotos([...added, ...userPhotos])
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDeletePhoto = (id: string) => {
    if (readOnly) return
    updatePhotos(userPhotos.filter(p => p.id !== id))
  }

  const displayPhotos: Array<{ id: string; url: string; label?: string; canDelete: boolean }> = readOnly
    ? stopPhotos
        .filter((p) => Boolean(p?.url))
        .map((p, idx) => ({
          id: `shared-photo-${idx}`,
          url: p.url,
          label: p.label || destination,
          canDelete: false,
        }))
    : userPhotos.map((p) => ({
        id: p.id,
        url: p.url,
        label: destination,
        canDelete: true,
      }))

  return (
    <div className="space-y-4">
      {!readOnly && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() =>
                runWithMediaPermission(
                  () => fileInputRef.current?.click(),
                  'Allow TravelMate to access your photos to add them to this trip album.'
                )
              }
              disabled={uploading}
              className="px-4 py-2.5 rounded-full bg-[#1A1D29] text-white text-xs font-bold hover:bg-black cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>{uploading ? 'Adding...' : 'Add Photos'}</span>
            </button>
          </div>
        </>
      )}

      {displayPhotos.length === 0 ? (
        readOnly ? (
          <div className="w-full rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-8 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center mx-auto">
              <ImageIcon className="w-6 h-6" />
            </div>
            <div className="font-bold text-sm text-[#1A1D29] dark:text-white">No photos shared for this trip</div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              runWithMediaPermission(
                () => fileInputRef.current?.click(),
                'Allow TravelMate to access your photos to add them to this trip album.'
              )
            }
            className="w-full rounded-[1.5rem] bg-white border border-dashed border-[#CBD5E1] p-8 text-center hover:border-[#0072FF] hover:bg-[#F8FAFF]/60 transition-colors cursor-pointer space-y-2"
          >
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#0072FF] flex items-center justify-center mx-auto">
              <ImageIcon className="w-6 h-6" />
            </div>
            <div className="font-bold text-sm text-[#1A1D29]">Add Photos</div>
          </button>
        )
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {displayPhotos.map(photo => (
            <div
              key={photo.id}
              className="relative rounded-2xl overflow-hidden border border-[#E6EAF2] dark:border-slate-800 bg-slate-100 dark:bg-slate-800 aspect-square group"
            >
              <img
                src={photo.url}
                alt={photo.label || destination}
                referrerPolicy="no-referrer"
                onClick={() => setLightboxUrl(photo.url)}
                className="w-full h-full object-cover cursor-pointer group-hover:scale-[1.03] transition-transform duration-300"
              />
              {readOnly && photo.label && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 py-2 text-[11px] font-medium text-white truncate">
                  {photo.label}
                </div>
              )}
              {photo.canDelete && (
                <button
                  type="button"
                  onClick={() => handleDeletePhoto(photo.id)}
                  title="Delete photo"
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-red-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[350] bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt={destination}
            referrerPolicy="no-referrer"
            onClick={e => e.stopPropagation()}
            className="max-h-[82vh] w-auto rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  )
}
