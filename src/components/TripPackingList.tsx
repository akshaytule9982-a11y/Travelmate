import React, { useState, useEffect, useCallback, useRef } from 'react'
import {
  CheckCircle2,
  Circle,
  Plus,
  Trash2,
  Star,
  Shirt,
  Laptop,
  Sparkles,
  FileText,
  HeartPulse,
  Tent,
  CheckCheck,
  RefreshCw
} from 'lucide-react'
import { PackingCategory, PackingItem } from '../types/travel'
import { askTravelAI } from '../hooks/useTravelAI'

interface TripPackingContext {
  mode?: string
  startDate?: string
  endDate?: string
  daysCount?: number
  itinerary?: any[]
  packingList?: PackingItem[]
}

interface TripPackingListProps {
  destinationId: string
  destinationName: string
  country: string
  isInternational?: boolean
  tripContext?: TripPackingContext
}

export const PACKING_CATEGORY_MAP: Record<
  PackingCategory,
  { label: string; icon: any }
> = {
  clothing: { label: 'Clothing', icon: Shirt },
  electronics: { label: 'Electronics', icon: Laptop },
  toiletries: { label: 'Toiletries', icon: Sparkles },
  documents: { label: 'Documents', icon: FileText },
  health: { label: 'Health', icon: HeartPulse },
  gear: { label: 'Gear', icon: Tent }
}

function buildFallbackPackingDefaults(
  destinationName: string,
  country: string,
  isInternational?: boolean,
  tripContext?: TripPackingContext
): PackingItem[] {
  const dest = destinationName || 'Trip'
  const days = Math.max(2, Number(tripContext?.daysCount) || 4)
  return [
    {
      id: `fallback-1-${dest}`,
      name: isInternational
        ? `Passport, ${country} Visa & Boarding Passes`
        : `${dest} Bookings & Govt ID Proof`,
      category: 'documents',
      packed: false,
      quantity: 1,
      isEssential: true
    },
    {
      id: `fallback-2-${dest}`,
      name: `Outfits for ${dest}`,
      category: 'clothing',
      packed: false,
      quantity: Math.min(7, days),
      isEssential: true
    },
    {
      id: `fallback-3-${dest}`,
      name: isInternational
        ? `Travel Adapter (${country}) & Power Bank`
        : 'Phone Charger & Power Bank',
      category: 'electronics',
      packed: false,
      quantity: 1,
      isEssential: true
    },
    {
      id: `fallback-4-${dest}`,
      name: 'Toiletries & Sunscreen',
      category: 'toiletries',
      packed: false,
      quantity: 1,
      isEssential: true
    },
    {
      id: `fallback-5-${dest}`,
      name: 'Personal Medicines & First Aid',
      category: 'health',
      packed: false,
      quantity: 1,
      isEssential: true
    },
    {
      id: `fallback-6-${dest}`,
      name: 'Daypack & Water Bottle',
      category: 'gear',
      packed: false,
      quantity: 1,
      isEssential: false
    }
  ]
}

export function getTripPackingStorageKey(destId: string): string {
  return `travelmate_packing_ai_v2_${(destId || 'trip').toLowerCase()}`
}

export function loadDestinationPackingList(
  destId: string,
  destinationName?: string,
  country?: string,
  isInternational?: boolean,
  tripContext?: TripPackingContext
): PackingItem[] {
  const combined = `${destId || ''} ${destinationName || ''}`.toLowerCase()
  const isKedarnath = combined.includes('kedar')

  try {
    const key = getTripPackingStorageKey(destId)
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const hasKedarnathPollutedItem =
          !isKedarnath &&
          parsed.some((i: any) =>
            String(i?.name || '').toLowerCase().includes('kedarnath')
          )
        if (!hasKedarnathPollutedItem) {
          return parsed
        }
      }
    }
  } catch (e) {
    console.error('Error loading packing list from localStorage', e)
  }

  if (Array.isArray(tripContext?.packingList) && tripContext.packingList.length > 0) {
    return tripContext.packingList
  }

  return buildFallbackPackingDefaults(
    destinationName || destId,
    country || 'India',
    isInternational,
    tripContext
  )
}

export function saveDestinationPackingList(destId: string, items: PackingItem[]): void {
  try {
    const key = getTripPackingStorageKey(destId)
    localStorage.setItem(key, JSON.stringify(items))
  } catch (e) {
    console.error('Error saving packing list to localStorage', e)
  }
}

export default function TripPackingList({
  destinationId = 'trip',
  destinationName = 'Trip',
  country = 'India',
  isInternational = false,
  tripContext
}: TripPackingListProps) {
  const [items, setItems] = useState<PackingItem[]>(() =>
    loadDestinationPackingList(
      destinationId,
      destinationName,
      country,
      isInternational,
      tripContext
    )
  )

  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [filterEssential, setFilterEssential] = useState<boolean>(false)
  const [aiLoading, setAiLoading] = useState<boolean>(false)

  // Add Item Form State
  const [newItemName, setNewItemName] = useState('')
  const [newItemCategory, setNewItemCategory] = useState<PackingCategory>('clothing')
  const [newItemQty, setNewItemQty] = useState<number>(1)
  const [newItemEssential, setNewItemEssential] = useState<boolean>(false)

  const fetchingRef = useRef(false)

  useEffect(() => {
    setItems(
      loadDestinationPackingList(
        destinationId,
        destinationName,
        country,
        isInternational,
        tripContext
      )
    )
  }, [destinationId, destinationName, country, isInternational])

  const generateWithTravelAI = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    setAiLoading(true)

    try {
      const itineraryBrief = Array.isArray(tripContext?.itinerary)
        ? tripContext.itinerary
            .slice(0, 6)
            .map((d: any, i: number) => `Day ${d.day || i + 1}: ${d.title || d.route || destinationName}`)
            .join('; ')
        : ''

      const prompt = `Generate a practical, destination-specific packing checklist of 8-10 items for:
Destination: ${destinationName} (${country})
Travel Mode: ${tripContext?.mode || 'Trip'}
Duration: ${tripContext?.daysCount || 4} days (${tripContext?.startDate || 'upcoming'})
Itinerary: ${itineraryBrief || destinationName}

Return ONLY valid JSON:
{"items":[{"name":"short specific item name","category":"clothing"|"electronics"|"toiletries"|"documents"|"health"|"gear","quantity":number,"isEssential":boolean}]}`

      const raw = await askTravelAI(
        [{ role: 'user', parts: [{ text: prompt }] }],
        'chat',
        'You are TravelAI Packing Assistant. Return ONLY valid JSON with concise, location-specific packing items and no markdown or code fences.'
      )

      const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
      const match = cleaned.match(/\{[\s\S]*\}/)
      const parsed = JSON.parse(match ? match[0] : cleaned)
      const validCats: PackingCategory[] = [
        'clothing',
        'electronics',
        'toiletries',
        'documents',
        'health',
        'gear'
      ]
      const aiItems: PackingItem[] = (Array.isArray(parsed?.items) ? parsed.items : [])
        .map((it: any, idx: number) => ({
          id: `ai-pk-${Date.now()}-${idx}`,
          name: String(it?.name || '').trim(),
          category: validCats.includes(it?.category) ? it.category : 'gear',
          packed: false,
          quantity: Math.max(1, Number(it?.quantity) || 1),
          isEssential: Boolean(it?.isEssential)
        }))
        .filter((it: PackingItem) => it.name.length > 0)

      if (aiItems.length > 0) {
        setItems(prev => {
          const userAdded = prev.filter(item => String(item.id).startsWith('pk-'))
          const merged = [...userAdded, ...aiItems]
          saveDestinationPackingList(destinationId, merged)
          return merged
        })
      }
    } catch {
      // Keep current list silently if TravelAI fails
    } finally {
      setAiLoading(false)
      fetchingRef.current = false
    }
  }, [country, destinationId, destinationName, tripContext])

  // Automatically fetch TravelAI packing list for the user's trip if not yet synced with TravelAI
  useEffect(() => {
    let hasSavedAI = false
    try {
      const raw = localStorage.getItem(getTripPackingStorageKey(destinationId))
      if (raw) {
        const parsed = JSON.parse(raw)
        hasSavedAI = Array.isArray(parsed) && parsed.length > 0
      }
    } catch {}

    if (!hasSavedAI) {
      generateWithTravelAI()
    }
  }, [destinationId])

  const totalCount = items.length
  const packedCount = items.filter(i => i.packed).length
  const percentage = totalCount > 0 ? Math.round((packedCount / totalCount) * 100) : 0

  const handleTogglePack = (id: string) => {
    const updated = items.map(item =>
      item.id === id ? { ...item, packed: !item.packed } : item
    )
    setItems(updated)
    saveDestinationPackingList(destinationId, updated)
  }

  const handleToggleEssential = (id: string) => {
    const updated = items.map(item =>
      item.id === id ? { ...item, isEssential: !item.isEssential } : item
    )
    setItems(updated)
    saveDestinationPackingList(destinationId, updated)
  }

  const handleDeleteItem = (id: string) => {
    const updated = items.filter(item => item.id !== id)
    setItems(updated)
    saveDestinationPackingList(destinationId, updated)
  }

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newItemName.trim()) return

    const newItem: PackingItem = {
      id: `pk-${Date.now()}`,
      name: newItemName.trim(),
      category: newItemCategory,
      packed: false,
      quantity: newItemQty || 1,
      isEssential: newItemEssential
    }

    const updated = [newItem, ...items]
    setItems(updated)
    saveDestinationPackingList(destinationId, updated)

    setNewItemName('')
    setNewItemQty(1)
    setNewItemEssential(false)
  }

  const handleCheckAll = (packAll: boolean) => {
    const updated = items.map(item => ({ ...item, packed: packAll }))
    setItems(updated)
    saveDestinationPackingList(destinationId, updated)
  }

  const filteredItems = items.filter(item => {
    if (filterEssential && !item.isEssential) return false
    if (selectedCategory !== 'all' && item.category !== selectedCategory) return false
    return true
  })

  return (
    <div className="space-y-4">
      {/* Clean Progress Header */}
      <div className="bg-white rounded-[1.5rem] border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-[#1A1D29]">Packing List</h3>
            <p className="text-xs text-[#8B93A5]">
              {packedCount} / {totalCount} packed ({percentage}%)
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={generateWithTravelAI}
              disabled={aiLoading}
              aria-label="Refresh TravelAI packing list"
              className="p-2 rounded-xl bg-[#F8FAFF] hover:bg-blue-50 text-[#0072FF] border border-[#E6EAF2] text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => handleCheckAll(packedCount < totalCount)}
              className="px-3 py-2 rounded-xl bg-[#F8FAFF] hover:bg-teal-50 text-teal-700 border border-[#E6EAF2] text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>{packedCount < totalCount ? 'Pack All' : 'Unpack All'}</span>
            </button>
          </div>
        </div>

        <div className="h-2 bg-[#F0F3F8] rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 rounded-full transition-all duration-300"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>

      {/* Add New Item Form */}
      <form
        onSubmit={handleAddItem}
        className="bg-white p-3.5 rounded-[1.5rem] border border-[#E6EAF2] shadow-sm flex flex-col sm:flex-row items-center gap-2.5"
      >
        <input
          type="text"
          required
          placeholder="Add item..."
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          className="w-full sm:flex-1 px-3.5 py-2.5 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl text-xs sm:text-sm text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:ring-2 focus:ring-[#0072FF] font-medium"
        />

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={newItemCategory}
            onChange={(e) => setNewItemCategory(e.target.value as PackingCategory)}
            className="px-2.5 py-2 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl text-xs font-semibold text-[#1A1D29] focus:outline-none focus:ring-1 focus:ring-[#0072FF] cursor-pointer"
          >
            {Object.entries(PACKING_CATEGORY_MAP).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <input
            type="number"
            min="1"
            max="99"
            value={newItemQty}
            onChange={(e) => setNewItemQty(parseInt(e.target.value) || 1)}
            aria-label="Quantity"
            className="w-12 px-2 py-2 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl text-xs font-bold text-center text-[#1A1D29] focus:outline-none focus:ring-1 focus:ring-[#0072FF]"
          />

          <button
            type="button"
            onClick={() => setNewItemEssential(!newItemEssential)}
            aria-label="Toggle essential"
            className={`p-2 rounded-xl border transition-colors cursor-pointer ${
              newItemEssential
                ? 'bg-amber-50 border-amber-300 text-amber-500'
                : 'bg-[#F8FAFF] border-[#E6EAF2] text-[#8B93A5] hover:text-amber-500'
            }`}
          >
            <Star className={`w-4 h-4 ${newItemEssential ? 'fill-amber-400' : ''}`} />
          </button>

          <button
            type="submit"
            className="px-4 py-2.5 bg-[#1A1D29] hover:bg-black text-white text-xs font-bold rounded-xl flex items-center gap-1 shrink-0 transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add</span>
          </button>
        </div>
      </form>

      {/* Category Filter Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
        <button
          type="button"
          onClick={() => { setSelectedCategory('all'); setFilterEssential(false); }}
          className={`px-3 py-1.5 rounded-full whitespace-nowrap transition-all font-semibold cursor-pointer ${
            selectedCategory === 'all' && !filterEssential
              ? 'bg-[#1A1D29] text-white'
              : 'bg-white border border-[#E6EAF2] text-[#4A5568]'
          }`}
        >
          All ({items.length})
        </button>

        <button
          type="button"
          onClick={() => setFilterEssential(!filterEssential)}
          className={`px-3 py-1.5 rounded-full whitespace-nowrap transition-all font-semibold flex items-center gap-1 cursor-pointer ${
            filterEssential
              ? 'bg-amber-500 text-white'
              : 'bg-white border border-[#E6EAF2] text-[#4A5568]'
          }`}
        >
          <Star className="w-3 h-3 fill-current" />
          <span>Must-Haves ({items.filter(i => i.isEssential).length})</span>
        </button>

        {Object.entries(PACKING_CATEGORY_MAP).map(([key, meta]) => {
          const count = items.filter(i => i.category === key).length
          const isSelected = selectedCategory === key && !filterEssential
          const Icon = meta.icon
          return (
            <button
              key={key}
              type="button"
              onClick={() => { setSelectedCategory(key); setFilterEssential(false); }}
              className={`px-3 py-1.5 rounded-full whitespace-nowrap transition-all font-semibold flex items-center gap-1.5 cursor-pointer ${
                isSelected
                  ? 'bg-[#0072FF] text-white'
                  : 'bg-white border border-[#E6EAF2] text-[#4A5568]'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{meta.label}</span>
              <span className="text-[10px] opacity-75">({count})</span>
            </button>
          )
        })}
      </div>

      {/* Checklist Items Container */}
      <div className="bg-white rounded-[1.5rem] border border-[#E6EAF2] shadow-sm divide-y divide-[#F0F3F8] overflow-hidden">
        {aiLoading && items.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#8B93A5]">
            Loading packing list...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="text-center py-8 p-6 text-[#8B93A5] text-xs">
            No items in this filter
          </div>
        ) : (
          filteredItems.map((item) => (
            <div
              key={item.id}
              className={`p-3 sm:px-4 flex items-center justify-between gap-3 transition-colors ${
                item.packed ? 'bg-[#F8FAFF]/70' : 'hover:bg-[#F8FAFF]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => handleTogglePack(item.id)}
                  className={`transition-colors shrink-0 cursor-pointer ${
                    item.packed ? 'text-emerald-500' : 'text-[#CBD5E1] hover:text-teal-600'
                  }`}
                >
                  {item.packed ? (
                    <CheckCircle2 className="w-5 h-5 fill-emerald-500 text-white" />
                  ) : (
                    <Circle className="w-5 h-5" />
                  )}
                </button>

                <span
                  onClick={() => handleTogglePack(item.id)}
                  className={`text-xs sm:text-sm font-semibold truncate cursor-pointer ${
                    item.packed ? 'line-through text-[#94A3B8]' : 'text-[#1A1D29]'
                  }`}
                >
                  {item.name}
                  {item.quantity > 1 ? ` ×${item.quantity}` : ''}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleEssential(item.id)}
                  aria-label="Toggle essential"
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    item.isEssential
                      ? 'text-amber-500 hover:text-amber-600 bg-amber-50'
                      : 'text-[#CBD5E1] hover:text-amber-400'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${item.isEssential ? 'fill-amber-400' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => handleDeleteItem(item.id)}
                  aria-label="Remove item"
                  className="p-1.5 text-[#CBD5E1] hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
