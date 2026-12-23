import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { TripHighlight, TripMedia, addMediaToTripHighlight } from '../data/tripHighlights';
import { GlobePlace } from '../data/globePlaces';

interface TripHighlightModalProps {
  place: GlobePlace;
  highlight: TripHighlight;
  onClose: () => void;
  onHighlightUpdated: (updated: TripHighlight) => void;
}

export default function TripHighlightModal({
  place,
  highlight,
  onClose,
  onHighlightUpdated,
}: TripHighlightModalProps) {
  const nav = useNavigate();
  const [activeMediaIndex, setActiveMediaIndex] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<'story' | 'gallery'>('story');
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [showAddMedia, setShowAddMedia] = useState<boolean>(false);

  // New Media Form State
  const [newMediaType, setNewMediaType] = useState<'photo' | 'video'>('photo');
  const [newMediaUrl, setNewMediaUrl] = useState<string>('');
  const [newCaption, setNewCaption] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const timerRef = useRef<any>(null);

  const mediaList = highlight.media || [];
  const currentMedia: TripMedia | undefined = mediaList[activeMediaIndex] || mediaList[0];

  // Auto-advance story player for photos (5 seconds); for videos, wait for video to end or advance
  useEffect(() => {
    if (activeTab !== 'story' || !isPlaying || !currentMedia) return;

    if (currentMedia.type === 'photo') {
      timerRef.current = setTimeout(() => {
        handleNext();
      }, 5000);
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [activeMediaIndex, activeTab, isPlaying, currentMedia]);

  const handleNext = () => {
    if (mediaList.length === 0) return;
    setActiveMediaIndex((prev) => (prev + 1) % mediaList.length);
  };

  const handlePrev = () => {
    if (mediaList.length === 0) return;
    setActiveMediaIndex((prev) => (prev - 1 + mediaList.length) % mediaList.length);
  };

  const handleAddMediaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMediaUrl.trim()) return;

    const updated = addMediaToTripHighlight(
      highlight.tripId,
      {
        type: newMediaType,
        url: newMediaUrl.trim(),
        caption: newCaption.trim() || `${place.name} Memory`,
        timestamp: 'Just now',
        location: place.name,
      },
      place.name
    );

    onHighlightUpdated(updated);
    setNewMediaUrl('');
    setNewCaption('');
    setShowAddMedia(false);
    setActiveMediaIndex(0);
    setActiveTab('story');
  };

  const filteredGallery = mediaList.filter((m) => {
    if (galleryFilter === 'all') return true;
    return m.type === galleryFilter;
  });

  const photoPresets = [
    { label: 'Temple View', url: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=1200&q=80', type: 'photo' as const },
    { label: 'Snow Mountains', url: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1200&q=80', type: 'photo' as const },
    { label: 'Mountain Video', url: 'https://assets.mixkit.co/videos/preview/mixkit-flying-over-snow-covered-mountain-peaks-41551-large.mp4', type: 'video' as const },
    { label: 'Sunset Cloud Video', url: 'https://assets.mixkit.co/videos/preview/mixkit-clouds-and-blue-sky-over-mountain-peaks-42996-large.mp4', type: 'video' as const },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-[#0A0E1A] border border-cyan-500/30 rounded-3xl overflow-hidden shadow-[0_10px_50px_rgba(0,0,0,0.9)] flex flex-col max-h-[92vh]">
        {/* TOP HIGHLIGHT HEADER (Polarsteps / Instagram Story Header) */}
        <div className="p-3.5 bg-[#0F1629] border-b border-white/10 flex items-center justify-between z-20 shrink-0">
          <div className="flex items-center gap-3">
            {/* Story Highlight Circle Avatar with Glowing Ring */}
            <div
              className="relative w-11 h-11 rounded-full p-[2px] shadow-[0_0_15px_rgba(0,198,255,0.4)] shrink-0"
              style={{
                background: `linear-gradient(135deg, ${place.color || '#00C6FF'}, #0072FF)`,
              }}
            >
              <div className="w-full h-full rounded-full overflow-hidden border border-[#0A0E1A]">
                <img
                  src={highlight.coverImage || place.coverImage || 'https://images.unsplash.com/photo-1586016413663-8a25a08b3d5f?w=300'}
                  alt={place.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="absolute -bottom-1 -right-1 text-[11px] bg-black/80 rounded-full px-1 border border-white/20">
                ✨
              </span>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-white text-[16px] font-bold tracking-tight leading-tight">
                  {place.name}
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  Highlight
                </span>
              </div>
              <p className="text-[11px] text-gray-400 leading-none mt-0.5">
                {place.state ? `${place.state}, ` : ''}{place.country || 'Travel Destination'}
                {highlight.dates && ` • ${highlight.dates}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Toggle Mode: Story / Gallery */}
            <div className="flex items-center bg-black/40 border border-white/10 rounded-full p-0.5">
              <button
                onClick={() => setActiveTab('story')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                  activeTab === 'story'
                    ? 'bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Story
              </button>
              <button
                onClick={() => setActiveTab('gallery')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                  activeTab === 'gallery'
                    ? 'bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                Gallery ({mediaList.length})
              </button>
            </div>

            {/* Close */}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white flex items-center justify-center transition-colors ml-1"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </div>

        {/* TAB 1: STORY HIGHLIGHT VIEWER (Photos & Videos Player) */}
        {activeTab === 'story' && currentMedia && (
          <div className="relative flex-1 bg-black flex flex-col justify-between overflow-hidden min-h-[380px]">
            {/* Story Progress Bars */}
            <div className="absolute top-2.5 inset-x-3 z-30 flex items-center gap-1">
              {mediaList.map((m, idx) => (
                <div
                  key={m.id || idx}
                  className="flex-1 h-1 bg-white/30 rounded-full overflow-hidden"
                >
                  <div
                    className={`h-full transition-all duration-300 ${
                      idx < activeMediaIndex
                        ? 'bg-cyan-400 w-full'
                        : idx === activeMediaIndex
                        ? 'bg-cyan-400 w-full animate-pulse'
                        : 'w-0'
                    }`}
                  />
                </div>
              ))}
            </div>

            {/* Active Media Container */}
            <div className="relative w-full h-[400px] sm:h-[440px] flex items-center justify-center bg-black">
              {currentMedia.type === 'video' ? (
                <video
                  ref={videoRef}
                  key={currentMedia.url}
                  src={currentMedia.url}
                  poster={currentMedia.poster}
                  autoPlay
                  loop
                  playsInline
                  controls={false}
                  className="w-full h-full object-cover"
                  onEnded={handleNext}
                />
              ) : (
                <img
                  src={currentMedia.url}
                  alt={currentMedia.caption}
                  className="w-full h-full object-cover select-none"
                />
              )}

              {/* Gradient Vignette Overlays */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30 pointer-events-none" />

              {/* Click Hotspots: Left for Prev, Right for Next */}
              <div
                onClick={handlePrev}
                className="absolute inset-y-0 left-0 w-1/3 cursor-pointer z-20 flex items-center px-3 opacity-0 hover:opacity-80 transition-opacity"
              >
                <span className="w-8 h-8 rounded-full bg-black/60 backdrop-blur text-white flex items-center justify-center text-sm">
                  ‹
                </span>
              </div>
              <div
                onClick={handleNext}
                className="absolute inset-y-0 right-0 w-1/3 cursor-pointer z-20 flex items-center justify-end px-3 opacity-0 hover:opacity-80 transition-opacity"
              >
                <span className="w-8 h-8 rounded-full bg-black/60 backdrop-blur text-white flex items-center justify-center text-sm">
                  ›
                </span>
              </div>

              {/* Media Type Badge (Top Right) */}
              <div className="absolute top-7 right-3 z-20 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur border border-white/20 text-[10px] font-semibold text-white flex items-center gap-1">
                <span>{currentMedia.type === 'video' ? '🎬 Video' : '📷 Photo'}</span>
                <span>• {activeMediaIndex + 1}/{mediaList.length}</span>
              </div>

              {/* Play / Pause Toggle (Top Left) */}
              <button
                onClick={() => {
                  setIsPlaying(!isPlaying);
                  if (videoRef.current) {
                    if (isPlaying) videoRef.current.pause();
                    else videoRef.current.play();
                  }
                }}
                className="absolute top-7 left-3 z-20 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur border border-white/20 text-[10px] font-semibold text-white flex items-center gap-1 hover:bg-black/80"
              >
                <span>{isPlaying ? '⏸ Pause' : '▶ Play'}</span>
              </button>

              {/* Bottom Caption & Meta (Inside Story Player) */}
              <div className="absolute bottom-3 inset-x-3 z-20 text-white">
                <p className="text-[13px] font-semibold leading-snug drop-shadow-md">
                  {currentMedia.caption}
                </p>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-300">
                  {currentMedia.location && <span>📍 {currentMedia.location}</span>}
                  {currentMedia.timestamp && <span>• {currentMedia.timestamp}</span>}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: FULL MEDIA GALLERY (Photos & Videos Grid) */}
        {activeTab === 'gallery' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 max-h-[460px]">
            {/* Gallery Filters */}
            <div className="flex items-center justify-between">
              <div className="flex gap-1.5">
                {(['all', 'photo', 'video'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setGalleryFilter(t)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold capitalize transition-all ${
                      galleryFilter === t
                        ? 'bg-cyan-500/25 border border-cyan-400 text-cyan-300'
                        : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    {t === 'all' ? `All (${mediaList.length})` : t === 'photo' ? 'Photos' : 'Videos'}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setShowAddMedia(true)}
                className="px-2.5 py-1 rounded-full bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white text-[11px] font-bold shadow flex items-center gap-1 hover:brightness-110"
              >
                <span>+</span> Add Media
              </button>
            </div>

            {/* Media Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {filteredGallery.map((m, idx) => {
                const actualIndex = mediaList.findIndex((item) => item.id === m.id);
                return (
                  <div
                    key={m.id || idx}
                    onClick={() => {
                      setActiveMediaIndex(actualIndex >= 0 ? actualIndex : 0);
                      setActiveTab('story');
                    }}
                    className="relative aspect-square rounded-xl overflow-hidden cursor-pointer group border border-white/10 bg-black/40 hover:border-cyan-400 transition-all hover:scale-[1.02]"
                  >
                    <img
                      src={m.type === 'video' ? m.poster || highlight.coverImage : m.url}
                      alt={m.caption}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-90 group-hover:opacity-100 transition-opacity" />

                    {/* Media Type Icon */}
                    <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/70 backdrop-blur text-[10px] text-white font-bold">
                      {m.type === 'video' ? '🎬' : '📷'}
                    </div>

                    {/* Caption Preview */}
                    <div className="absolute bottom-1.5 inset-x-1.5 text-white">
                      <p className="text-[10px] font-medium leading-tight line-clamp-2">
                        {m.caption}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Trip Highlights Summary Card */}
            <div className="p-3 rounded-2xl bg-white/5 border border-white/10 mt-2 space-y-2">
              <h4 className="text-xs font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                <span>📖</span> Trip Highlights & Memories
              </h4>
              <p className="text-xs text-gray-300 leading-relaxed">
                {highlight.summary}
              </p>
              {highlight.highlights && (
                <ul className="space-y-1 pt-1 text-[11px] text-gray-300">
                  {highlight.highlights.map((h, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="text-cyan-400">✓</span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* BOTTOM ACTION BAR */}
        <div className="p-3 bg-[#0B1020] border-t border-white/10 flex items-center justify-between gap-2 z-20 shrink-0">
          <button
            onClick={() => setShowAddMedia(!showAddMedia)}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-all flex items-center gap-1.5 border border-white/10"
          >
            <span>➕</span>
            <span>Store Photo / Video</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (place.tripId && place.tripId !== 'kedarnath') {
                  nav(`/trip/${place.tripId}`);
                } else {
                  nav('/trip/kedarnath');
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white text-xs font-bold shadow-[0_2px_12px_rgba(0,198,255,0.4)] hover:brightness-110 active:scale-95 transition-all flex items-center gap-1"
            >
              <span>View Full Trip Log</span>
              <span>→</span>
            </button>
          </div>
        </div>

        {/* ADD MEDIA MODAL / DRAWER */}
        {showAddMedia && (
          <div className="absolute inset-x-0 bottom-0 bg-[#0B1020] border-t-2 border-cyan-500/50 p-4 z-40 rounded-t-3xl shadow-2xl animate-in slide-in-from-bottom duration-200">
            <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
              <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                <span>📸</span> Add Photo or Video to Highlight
              </h4>
              <button
                onClick={() => setShowAddMedia(false)}
                className="text-gray-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            {/* Quick Presets */}
            <div className="my-2.5">
              <div className="text-[10px] text-gray-400 mb-1">Quick Presets:</div>
              <div className="flex flex-wrap gap-1.5">
                {photoPresets.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setNewMediaType(p.type);
                      setNewMediaUrl(p.url);
                      setNewCaption(p.label);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-gray-300"
                  >
                    {p.type === 'video' ? '🎬' : '📷'} {p.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleAddMediaSubmit} className="space-y-2.5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setNewMediaType('photo')}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold ${
                    newMediaType === 'photo'
                      ? 'bg-cyan-500 text-black'
                      : 'bg-white/5 text-gray-300'
                  }`}
                >
                  📷 Photo
                </button>
                <button
                  type="button"
                  onClick={() => setNewMediaType('video')}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold ${
                    newMediaType === 'video'
                      ? 'bg-cyan-500 text-black'
                      : 'bg-white/5 text-gray-300'
                  }`}
                >
                  🎬 Video
                </button>
              </div>

              <div>
                <label className="text-[10px] text-gray-300 block mb-0.5">
                  Media Image or Video URL *
                </label>
                <input
                  type="url"
                  required
                  placeholder="https://... image or mp4 video"
                  value={newMediaUrl}
                  onChange={(e) => setNewMediaUrl(e.target.value)}
                  className="w-full bg-[#131B30] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="text-[10px] text-gray-300 block mb-0.5">
                  Caption / Memory Story
                </label>
                <input
                  type="text"
                  placeholder="e.g. Morning Aarti at temple, snowy mountain pass"
                  value={newCaption}
                  onChange={(e) => setNewCaption(e.target.value)}
                  className="w-full bg-[#131B30] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddMedia(false)}
                  className="flex-1 py-1.5 rounded-xl bg-white/10 text-gray-300 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold shadow-md"
                >
                  Save to Highlight
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
