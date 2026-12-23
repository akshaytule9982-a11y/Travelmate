import React, { useState } from 'react';
import { 
  CheckCircle2, 
  Circle, 
  Plus, 
  Trash2, 
  Star, 
  Luggage, 
  Shirt, 
  Laptop, 
  Sparkles, 
  FileText, 
  HeartPulse, 
  Tent,
  CheckCheck,
  RotateCcw
} from 'lucide-react';
import { Trip, PackingItem, PackingCategory } from '../types/travel';

interface PackingTabProps {
  trip: Trip;
  onUpdateTrip: (updated: Trip) => void;
}

const CATEGORY_MAP: Record<PackingCategory, { label: string; icon: any; color: string }> = {
  clothing: { label: 'Clothing & Footwear', icon: Shirt, color: 'text-indigo-600' },
  electronics: { label: 'Electronics & Gadgets', icon: Laptop, color: 'text-sky-600' },
  toiletries: { label: 'Toiletries & Grooming', icon: Sparkles, color: 'text-amber-600' },
  documents: { label: 'Passports & Documents', icon: FileText, color: 'text-rose-600' },
  health: { label: 'Health & Pharmacy', icon: HeartPulse, color: 'text-emerald-600' },
  gear: { label: 'Outdoor & Travel Gear', icon: Tent, color: 'text-purple-600' }
};

const PRESETS: Record<string, { label: string; icon: string; items: Omit<PackingItem, 'id' | 'packed'>[] }> = {
  beach: {
    label: 'Beach & Warm Weather',
    icon: '🏖️',
    items: [
      { name: 'Swimsuits / Trunks (2x)', category: 'clothing', quantity: 2, isEssential: true },
      { name: 'Reef-safe Sunscreen SPF 50', category: 'toiletries', quantity: 1, isEssential: true },
      { name: 'UV Polarized Sunglasses', category: 'gear', quantity: 1, isEssential: true },
      { name: 'Quick-dry microfiber beach towel', category: 'gear', quantity: 1, isEssential: false },
      { name: 'Waterproof phone case', category: 'electronics', quantity: 1, isEssential: true },
      { name: 'Aloe vera cooling gel', category: 'health', quantity: 1, isEssential: false }
    ]
  },
  winter: {
    label: 'Winter & Alpine Ski',
    icon: '❄️',
    items: [
      { name: 'Thermal base layers (tops & bottoms)', category: 'clothing', quantity: 3, isEssential: true },
      { name: 'Waterproof insulated snow jacket', category: 'clothing', quantity: 1, isEssential: true },
      { name: 'Warm beanie & fleece neck gaiter', category: 'clothing', quantity: 1, isEssential: true },
      { name: 'Moisture-wicking merino wool socks', category: 'clothing', quantity: 4, isEssential: true },
      { name: 'Lip balm with SPF', category: 'toiletries', quantity: 1, isEssential: true },
      { name: 'Hand warmers pack', category: 'gear', quantity: 1, isEssential: false }
    ]
  },
  city: {
    label: 'Urban & City Explorer',
    icon: '🏙️',
    items: [
      { name: 'Anti-theft day backpack / cross-body', category: 'gear', quantity: 1, isEssential: true },
      { name: 'Universal power adapter (multi-country)', category: 'electronics', quantity: 1, isEssential: true },
      { name: 'Compact umbrella', category: 'gear', quantity: 1, isEssential: false },
      { name: 'Comfortable 20k-steps walking shoes', category: 'clothing', quantity: 1, isEssential: true },
      { name: 'Noise-canceling earbuds / headphones', category: 'electronics', quantity: 1, isEssential: false },
      { name: 'Compact reusable water bottle', category: 'gear', quantity: 1, isEssential: false }
    ]
  }
};

export const PackingTab: React.FC<PackingTabProps> = ({ trip, onUpdateTrip }) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [filterEssential, setFilterEssential] = useState<boolean>(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<PackingCategory>('clothing');
  const [newItemQty, setNewItemQty] = useState<number>(1);
  const [newItemEssential, setNewItemEssential] = useState<boolean>(false);

  const totalItems = trip.packingList.length;
  const packedItems = trip.packingList.filter(i => i.packed).length;
  const packedPercentage = totalItems > 0 ? Math.round((packedItems / totalItems) * 100) : 0;

  const handleTogglePack = (id: string) => {
    const updated = trip.packingList.map(item =>
      item.id === id ? { ...item, packed: !item.packed } : item
    );
    onUpdateTrip({ ...trip, packingList: updated });
  };

  const handleToggleEssential = (id: string) => {
    const updated = trip.packingList.map(item =>
      item.id === id ? { ...item, isEssential: !item.isEssential } : item
    );
    onUpdateTrip({ ...trip, packingList: updated });
  };

  const handleDeleteItem = (id: string) => {
    const updated = trip.packingList.filter(item => item.id !== id);
    onUpdateTrip({ ...trip, packingList: updated });
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;

    const newItem: PackingItem = {
      id: `pk-${Date.now()}`,
      name: newItemName.trim(),
      category: newItemCategory,
      packed: false,
      quantity: newItemQty || 1,
      isEssential: newItemEssential
    };

    onUpdateTrip({
      ...trip,
      packingList: [...trip.packingList, newItem]
    });

    setNewItemName('');
    setNewItemQty(1);
    setNewItemEssential(false);
  };

  const handleLoadPreset = (presetKey: string) => {
    const preset = PRESETS[presetKey];
    if (!preset) return;

    // Filter out duplicates by name
    const existingNames = new Set(trip.packingList.map(p => p.name.toLowerCase()));
    const newItems: PackingItem[] = preset.items
      .filter(item => !existingNames.has(item.name.toLowerCase()))
      .map(item => ({
        ...item,
        id: `pk-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        packed: false
      }));

    if (newItems.length > 0) {
      onUpdateTrip({
        ...trip,
        packingList: [...trip.packingList, ...newItems]
      });
    }
  };

  const handleCheckAll = (packAll: boolean) => {
    const updated = trip.packingList.map(item => ({ ...item, packed: packAll }));
    onUpdateTrip({ ...trip, packingList: updated });
  };

  const filteredItems = trip.packingList.filter(item => {
    if (filterEssential && !item.isEssential) return false;
    if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Progress & Quick Stats Card */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center space-x-4">
          <div className="p-3 bg-teal-50 border border-teal-100 rounded-2xl text-teal-600">
            <Luggage className="w-8 h-8" />
          </div>
          <div>
            <div className="text-xs font-bold text-teal-600 uppercase tracking-wider">
              Smart Packing Assistant
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 font-heading">
              {packedItems} of {totalItems} items packed
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {packedPercentage === 100 
                ? 'All set! You have packed everything for the journey! 🚀'
                : `${totalItems - packedItems} items left to toss in the luggage.`}
            </p>
          </div>
        </div>

        {/* Big percentage & bulk actions */}
        <div className="flex items-center space-x-3 self-start md:self-center">
          <div className="text-right mr-2">
            <span className="text-3xl font-extrabold text-teal-700 font-heading">{packedPercentage}%</span>
            <span className="block text-[10px] text-slate-400 uppercase font-bold">Ready</span>
          </div>

          <button
            onClick={() => handleCheckAll(true)}
            className="px-3 py-2 bg-slate-100 hover:bg-teal-50 hover:text-teal-700 text-slate-700 rounded-xl text-xs font-semibold flex items-center space-x-1 transition-all"
            title="Mark all as packed"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pack All</span>
          </button>

          <button
            onClick={() => handleCheckAll(false)}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center space-x-1 transition-all"
            title="Reset checkmarks"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden p-0.5 shadow-inner">
        <div
          className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 rounded-full transition-all duration-300"
          style={{ width: `${packedPercentage}%` }}
        />
      </div>

      {/* Preset Pack Starters */}
      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-amber-500" />
          <span>Need ideas? Add Curated Gear Presets:</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(PRESETS).map(([key, p]) => (
            <button
              key={key}
              onClick={() => handleLoadPreset(key)}
              className="px-3 py-1.5 bg-white hover:bg-teal-50 hover:border-teal-300 border border-slate-200 text-slate-700 hover:text-teal-800 text-xs font-semibold rounded-xl shadow-xs transition-all flex items-center space-x-1.5"
            >
              <span>{p.icon}</span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Inline Add Item Form */}
      <form onSubmit={handleAddItem} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-center gap-3">
        <div className="w-full sm:flex-1 relative">
          <input
            type="text"
            required
            placeholder="Add new item (e.g. Passport, Power bank, Rain jacket)..."
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
          />
        </div>

        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <select
            value={newItemCategory}
            onChange={(e) => setNewItemCategory(e.target.value as PackingCategory)}
            aria-label="New item category"
            className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none"
          >
            {Object.entries(CATEGORY_MAP).map(([catKey, info]) => (
              <option key={catKey} value={catKey}>{info.label}</option>
            ))}
          </select>

          <input
            type="number"
            min="1"
            max="99"
            value={newItemQty}
            onChange={(e) => setNewItemQty(parseInt(e.target.value) || 1)}
            aria-label="Item quantity"
            className="w-14 px-2 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-center"
            title="Quantity"
          />

          <button
            type="button"
            onClick={() => setNewItemEssential(!newItemEssential)}
            title={newItemEssential ? "Essential item" : "Mark essential"}
            className={`p-2.5 rounded-xl border transition-colors ${
              newItemEssential ? 'bg-amber-50 border-amber-300 text-amber-500' : 'bg-slate-50 border-slate-200 text-slate-400'
            }`}
          >
            <Star className={`w-4 h-4 ${newItemEssential ? 'fill-amber-400' : ''}`} />
          </button>

          <button
            type="submit"
            className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-xs flex items-center space-x-1 shrink-0 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </div>
      </form>

      {/* Category Pills & Filters */}
      <div className="flex items-center space-x-2 overflow-x-auto pb-1 scrollbar-none">
        <button
          onClick={() => { setSelectedCategory('all'); setFilterEssential(false); }}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
            selectedCategory === 'all' && !filterEssential
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          All Items ({trip.packingList.length})
        </button>

        <button
          onClick={() => setFilterEssential(!filterEssential)}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
            filterEssential
              ? 'bg-amber-500 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Star className="w-3.5 h-3.5 fill-current" />
          <span>Must-Haves Only</span>
        </button>

        {Object.entries(CATEGORY_MAP).map(([key, info]) => {
          const count = trip.packingList.filter(i => i.category === key).length;
          const isSelected = selectedCategory === key && !filterEssential;

          return (
            <button
              key={key}
              onClick={() => { setSelectedCategory(key); setFilterEssential(false); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all ${
                isSelected
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {info.label.split(' ')[0]} ({count})
            </button>
          );
        })}
      </div>

      {/* Packing Checklist items */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs divide-y divide-slate-100 overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="text-center py-12 p-6 text-slate-400 text-xs">
            No items in this category yet. Use the form above to add gear.
          </div>
        ) : (
          filteredItems.map((item) => {
            const cat = CATEGORY_MAP[item.category] || CATEGORY_MAP.gear;
            const Icon = cat.icon;

            return (
              <div
                key={item.id}
                className={`p-3.5 sm:px-5 flex items-center justify-between gap-3 transition-colors ${
                  item.packed ? 'bg-slate-50/60' : 'hover:bg-slate-50/40'
                }`}
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <button
                    onClick={() => handleTogglePack(item.id)}
                    className={`transition-colors shrink-0 ${
                      item.packed ? 'text-emerald-500' : 'text-slate-300 hover:text-teal-600'
                    }`}
                  >
                    {item.packed ? (
                      <CheckCircle2 className="w-5 h-5 fill-emerald-500 text-white" />
                    ) : (
                      <Circle className="w-5 h-5" />
                    )}
                  </button>

                  <div className="min-w-0">
                    <span className={`text-sm font-medium block truncate ${
                      item.packed ? 'line-through text-slate-400' : 'text-slate-800'
                    }`}>
                      {item.name}
                    </span>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                      <span className="flex items-center gap-1 font-semibold">
                        <Icon className={`w-3 h-3 ${cat.color}`} />
                        {cat.label}
                      </span>
                      {item.quantity > 1 && (
                        <span className="bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded font-bold">
                          Qty: {item.quantity}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    onClick={() => handleToggleEssential(item.id)}
                    title={item.isEssential ? "Must-have essential" : "Mark as essential"}
                    className={`p-1.5 rounded-lg transition-colors ${
                      item.isEssential ? 'text-amber-500 hover:text-amber-600' : 'text-slate-300 hover:text-amber-400'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${item.isEssential ? 'fill-amber-400' : ''}`} />
                  </button>

                  <button
                    onClick={() => handleDeleteItem(item.id)}
                    title="Remove item"
                    className="p-1.5 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
