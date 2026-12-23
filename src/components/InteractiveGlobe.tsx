import { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import {
  VISITED_PLACES,
  FUTURE_PLACES,
  WORLD_COUNTRIES,
  REGIONAL_STATES,
  WORLD_CITIES,
  FLIGHT_ARCS,
  GlobePlace,
} from '../data/globePlaces';

export interface InteractiveGlobeProps {
  places?: GlobePlace[];
  visitedPlaces?: GlobePlace[];
  futurePlaces?: GlobePlace[];
  selectedPlaceId?: string;
  onPlaceClick?: (place: GlobePlace) => void;
  onModeChange?: (altitude: number) => void;
  autoRotateSpeed?: number;
  initialAltitude?: number;
  initialCenter?: { lat: number; lng: number };
  className?: string;
  showControls?: boolean;
  showArcs?: boolean;
}

export interface InteractiveGlobeRef {
  pointOfView: (pov: { lat?: number; lng?: number; altitude?: number }, transitionMs?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  toggleAutoRotate: () => void;
  toggleArcs: () => void;
  resetView: () => void;
  getAltitude: () => number;
}

/**
 * Geometric bounding box in spherical latitude/longitude space
 */
interface LabelBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/**
 * Checks if two bounding boxes intersect
 */
function doBoxesCollide(a: LabelBox, b: LabelBox): boolean {
  return !(
    a.maxLat < b.minLat ||
    a.minLat > b.maxLat ||
    a.maxLng < b.minLng ||
    a.minLng > b.maxLng
  );
}

/**
 * Computes the directional bounding box for a text label based on current zoom altitude.
 * Horizontally accounts for character count and cosine latitude distortion.
 */
function getLabelBox(item: GlobePlace, alt: number): LabelBox {
  const altFactor = Math.max(0.22, Math.min(2.0, alt));
  const latRad = Math.abs(item.lat) * (Math.PI / 180);
  const cosLat = Math.max(0.25, Math.cos(latRad));
  const charCount = Math.max(4, item.name.length);

  let halfLat: number;
  let halfLng: number;

  if (item.type === 'country') {
    halfLat = 1.8 * altFactor;
    halfLng = ((charCount * 0.28 + 2.2) * altFactor) / cosLat;
  } else if (item.type === 'state') {
    halfLat = 1.25 * altFactor;
    halfLng = ((charCount * 0.24 + 1.8) * altFactor) / cosLat;
  } else if (item.level === 'major') {
    halfLat = 0.95 * altFactor;
    halfLng = ((charCount * 0.20 + 1.4) * altFactor) / cosLat;
  } else if (item.level === 'regional') {
    halfLat = 0.75 * altFactor;
    halfLng = ((charCount * 0.18 + 1.2) * altFactor) / cosLat;
  } else {
    // local area / town
    halfLat = 0.60 * altFactor;
    halfLng = ((charCount * 0.16 + 1.0) * altFactor) / cosLat;
  }

  return {
    minLat: item.lat - halfLat,
    maxLat: item.lat + halfLat,
    minLng: item.lng - halfLng,
    maxLng: item.lng + halfLng,
  };
}

/**
 * Computes an exclusion zone for active user story highlight badges.
 * Prevents any country, state, or city text from overlapping visited trip circles.
 */
function getStoryHighlightBox(pin: GlobePlace, alt: number): LabelBox {
  const altFactor = Math.max(0.25, Math.min(1.8, alt));
  const latRad = Math.abs(pin.lat) * (Math.PI / 180);
  const cosLat = Math.max(0.25, Math.cos(latRad));

  const halfLat = 2.4 * altFactor;
  const halfLng = (3.5 * altFactor) / cosLat;

  return {
    minLat: pin.lat - halfLat,
    maxLat: pin.lat + halfLat,
    minLng: pin.lng - halfLng,
    maxLng: pin.lng + halfLng,
  };
}

/**
 * Determines current zoom tier
 */
function getZoomTier(alt: number): number {
  if (alt >= 1.45) return 1;
  if (alt >= 0.82) return 2;
  if (alt >= 0.36) return 3;
  return 4;
}

/**
 * Computes non-overlapping labels based on strict cartographic zoom tiers:
 * - Tier 1: World Orbit (alt >= 1.45): Country names ONLY. Zero states, zero cities.
 * - Tier 2: Continental View (0.82 <= alt < 1.45): Country names & Major States. No overlap.
 * - Tier 3: Regional Province View (0.36 <= alt < 0.82): Country names fade out! Cities take priority.
 * - Tier 4: Local Deep Zoom (alt < 0.36 down to surface): State names fade out! Cities and local areas visible till the last point of zoom!
 */
function computeLabelsForAltitude(currentAlt: number, userPins: GlobePlace[]): GlobePlace[] {
  const placedBoxes: LabelBox[] = [];
  const placedLabels: GlobePlace[] = [];

  // Register user story pin exclusion boxes
  const userBoxes = userPins.map((p) => getStoryHighlightBox(p, currentAlt));

  const collides = (box: LabelBox): boolean => {
    for (const ub of userBoxes) {
      if (doBoxesCollide(box, ub)) return true;
    }
    for (const pb of placedBoxes) {
      if (doBoxesCollide(box, pb)) return true;
    }
    return false;
  };

  // -------------------------------------------------------------
  // TIER 1: World Orbit (currentAlt >= 1.45)
  // Only prominent Country Names. Zero states, zero cities.
  // -------------------------------------------------------------
  if (currentAlt >= 1.45) {
    for (const country of WORLD_COUNTRIES) {
      const box = getLabelBox(country, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(country);
      }
    }
    return placedLabels;
  }

  // -------------------------------------------------------------
  // TIER 2: Continental / Country View (0.82 <= currentAlt < 1.45)
  // - Show Country names
  // - Show Major States (only if no collision with country or other states)
  // - Show top-tier capital cities if clearance allows
  // -------------------------------------------------------------
  if (currentAlt >= 0.82) {
    // 1. Countries
    for (const country of WORLD_COUNTRIES) {
      const box = getLabelBox(country, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(country);
      }
    }

    // 2. States (Major regional states with strict horizontal bounding check)
    for (const state of REGIONAL_STATES) {
      const box = getLabelBox(state, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(state);
      }
    }

    // 3. Select major global hubs (e.g. New Delhi, Paris, Tokyo)
    for (const city of WORLD_CITIES) {
      if (city.level !== 'major') continue;
      const box = getLabelBox(city, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(city);
      }
    }

    return placedLabels;
  }

  // -------------------------------------------------------------
  // TIER 3: Regional Province View (0.36 <= currentAlt < 0.82)
  // - Country names are HIDDEN (user is zoomed inside country)
  // - Major & Regional Cities take priority
  // - States fill empty spaces without overlapping any city
  // -------------------------------------------------------------
  if (currentAlt >= 0.36) {
    // 1. Major Cities (e.g. Jaipur, Agra, Bengaluru, Hyderabad, Mumbai, Paris...)
    for (const city of WORLD_CITIES) {
      if (city.level !== 'major') continue;
      const box = getLabelBox(city, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(city);
      }
    }

    // 2. Regional Cities (e.g. Udaipur, Varanasi, Rishikesh, Nice...)
    for (const city of WORLD_CITIES) {
      if (city.level !== 'regional') continue;
      const box = getLabelBox(city, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(city);
      }
    }

    // 3. States: Only placed in remaining open areas (will NOT overlap Jaipur, UP, etc.)
    for (const state of REGIONAL_STATES) {
      const box = getLabelBox(state, currentAlt);
      if (!collides(box)) {
        placedBoxes.push(box);
        placedLabels.push(state);
      }
    }

    return placedLabels;
  }

  // -------------------------------------------------------------
  // TIER 4: Local Deep Zoom (currentAlt < 0.36 down to surface)
  // - State names are completely HIDDEN to avoid clutter
  // - All Major, Regional, AND Local Cities/Towns/Particular Areas are visible!
  // -------------------------------------------------------------
  for (const city of WORLD_CITIES) {
    if (city.level !== 'major') continue;
    const box = getLabelBox(city, currentAlt);
    if (!collides(box)) {
      placedBoxes.push(box);
      placedLabels.push(city);
    }
  }

  for (const city of WORLD_CITIES) {
    if (city.level !== 'regional') continue;
    const box = getLabelBox(city, currentAlt);
    if (!collides(box)) {
      placedBoxes.push(box);
      placedLabels.push(city);
    }
  }

  for (const city of WORLD_CITIES) {
    if (city.level === 'major' || city.level === 'regional') continue;
    const box = getLabelBox(city, currentAlt);
    if (!collides(box)) {
      placedBoxes.push(box);
      placedLabels.push(city);
    }
  }

  return placedLabels;
}

/**
 * Exact Polarsteps 3D Globe Component:
 * - Immersive dark earth sphere with NASA-inspired night topography & atmospheric cyan glow rim.
 * - Circular story highlight badges with real cover photos, glowing cyan border, and destination pills.
 * - Glowing connected journey route lines (animated flight arcs) connecting travel destinations.
 * - Distance-based, non-overlapping cartographic labels.
 * - Polarsteps floating control pills (Auto-Rotate, Flight Paths, Reset View, Zoom).
 */
export const InteractiveGlobe = forwardRef<InteractiveGlobeRef, InteractiveGlobeProps>(
  (
    {
      places,
      visitedPlaces = VISITED_PLACES,
      futurePlaces = FUTURE_PLACES,
      onPlaceClick,
      onModeChange,
      autoRotateSpeed = 0.45,
      initialAltitude = 2.2,
      initialCenter = { lat: 23, lng: 79 },
      className = 'w-full h-full',
      showControls = true,
      showArcs: initialShowArcs = true,
    },
    ref
  ) => {
    const globeEl = useRef<HTMLDivElement>(null);
    const globeRef = useRef<any>(null);

    const altitudeRef = useRef<number>(initialAltitude);
    const [autoRotate, setAutoRotate] = useState<boolean>(true);
    const [arcsVisible, setArcsVisible] = useState<boolean>(initialShowArcs);

    const activePlaces = places || [...visitedPlaces, ...futurePlaces];
    const placesRef = useRef<GlobePlace[]>(activePlaces);
    placesRef.current = activePlaces;

    const autoRotateRef = useRef<boolean>(true);
    const isDraggingRef = useRef<boolean>(false);
    const dragResumeTimerRef = useRef<any>(null);

    const currentTierRef = useRef<number>(getZoomTier(initialAltitude));
    const labelUpdateTimeoutRef = useRef<any>(null);

    // Expose methods via ref
    useImperativeHandle(ref, () => ({
      pointOfView: (pov, transitionMs = 1000) => {
        if (globeRef.current) globeRef.current.pointOfView(pov, transitionMs);
      },
      zoomIn: () => handleZoomIn(),
      zoomOut: () => handleZoomOut(),
      toggleAutoRotate: () => handleToggleAutoRotate(),
      toggleArcs: () => handleToggleArcs(),
      resetView: () => handleResetView(),
      getAltitude: () => altitudeRef.current,
    }));

    // Toggle arcs
    const handleToggleArcs = () => {
      const next = !arcsVisible;
      setArcsVisible(next);
      if (globeRef.current) {
        globeRef.current.arcsData(next ? FLIGHT_ARCS : []);
      }
    };

    // Reset View
    const handleResetView = () => {
      if (globeRef.current) {
        globeRef.current.pointOfView(
          { lat: initialCenter.lat, lng: initialCenter.lng, altitude: initialAltitude },
          1000
        );
      }
    };

    useEffect(() => {
      let isMounted = true;
      let ro: ResizeObserver | null = null;

      const loadScript = (src: string, fallbackSrc?: string): Promise<void> => {
        return new Promise((resolve) => {
          const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
          if (existing) {
            if ((existing as any).loaded) return resolve();
            existing.addEventListener('load', () => resolve());
            existing.addEventListener('error', () => {
              if (fallbackSrc) {
                const fallback = document.createElement('script');
                fallback.src = fallbackSrc;
                fallback.onload = () => resolve();
                fallback.onerror = () => resolve();
                document.head.appendChild(fallback);
              } else {
                resolve();
              }
            });
            return;
          }

          const s = document.createElement('script');
          s.src = src;
          s.onload = () => {
            (s as any).loaded = true;
            resolve();
          };
          s.onerror = () => {
            if (fallbackSrc) {
              const fallback = document.createElement('script');
              fallback.src = fallbackSrc;
              fallback.onload = () => resolve();
              fallback.onerror = () => resolve();
              document.head.appendChild(fallback);
            } else {
              resolve();
            }
          };
          document.head.appendChild(s);
        });
      };

      const cleanThreeContext = () => {
        const win = window as any;
        if (win.THREE && !win.THREE.BufferGeometry) {
          try {
            delete win.THREE;
          } catch (e) {
            win.THREE = undefined;
          }
        }
        if (win.THREE && !win.THREE.Timer) {
          win.THREE.Timer = class Timer {
            _p = performance.now();
            d = 0.016;
            getDelta() { return this.d; }
            update() {
              const n = performance.now();
              this.d = Math.min(0.1, (n - this._p) / 1000);
              this._p = n;
              return this;
            }
            reset() { this._p = performance.now(); return this; }
          };
        }
      };

      const loadGlobeGL = async () => {
        cleanThreeContext();
        if ((window as any).Globe) {
          return (window as any).Globe;
        }
        await loadScript('/globe.gl.min.js', 'https://unpkg.com/globe.gl@2.46.2/dist/globe.gl.min.js');
        cleanThreeContext();
        return (window as any).Globe;
      };

      loadGlobeGL().then((Globe) => {
        if (!isMounted || !globeEl.current || !Globe) return;
        globeEl.current.innerHTML = '';

        const currentPins = placesRef.current;
        const initialLabels = computeLabelsForAltitude(initialAltitude, currentPins);
        currentTierRef.current = getZoomTier(initialAltitude);
        altitudeRef.current = initialAltitude;

        const globe = Globe()(globeEl.current)
          .globeImageUrl('https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg')
          .bumpImageUrl('https://unpkg.com/three-globe/example/img/earth-topology.png')
          .backgroundImageUrl('https://unpkg.com/three-globe/example/img/night-sky.png')
          .backgroundColor('#05070F')
          // Polarsteps signature atmosphere rim
          .atmosphereColor('#00C6FF')
          .atmosphereAltitude(0.24)

          // POLARSTEPS GLOWING CONNECTED JOURNEY ROUTE LINES
          .arcsData(arcsVisible ? FLIGHT_ARCS : [])
          .arcColor('color')
          .arcAltitude(0.24)
          .arcStroke((d: any) => (d.main ? 1.6 : 0.9))
          .arcDashLength(0.85)
          .arcDashGap(0.2)
          .arcDashAnimateTime(2200)

          // POLARSTEPS STEP MARKERS (CIRCULAR STORY HIGHLIGHT BADGES)
          .htmlElementsData(currentPins)
          .htmlLat('lat')
          .htmlLng('lng')
          .htmlAltitude(0.012)
          .htmlElement((d: any) => {
            const wrapper = document.createElement('div');
            wrapper.className = 'polarsteps-step-pin';
            wrapper.style.display = 'flex';
            wrapper.style.flexDirection = 'column';
            wrapper.style.alignItems = 'center';
            wrapper.style.justifyContent = 'center';
            wrapper.style.cursor = 'pointer';
            wrapper.style.pointerEvents = 'auto';
            wrapper.style.userSelect = 'none';
            wrapper.style.transformOrigin = 'center center';
            wrapper.style.transition = 'transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1)';

            const isFuture = d.type === 'future';
            const ringGradient = isFuture
              ? 'linear-gradient(135deg, #F59E0B 0%, #EC4899 50%, #8B5CF6 100%)'
              : d.home
              ? 'linear-gradient(135deg, #00FF88 0%, #00C6FF 60%, #0072FF 100%)'
              : 'linear-gradient(135deg, #00F0FF 0%, #0072FF 50%, #00FF88 100%)';

            const outerShadow = isFuture
              ? '0 6px 20px rgba(0,0,0,0.85), 0 0 16px rgba(245, 158, 11, 0.55)'
              : '0 6px 20px rgba(0,0,0,0.85), 0 0 18px rgba(0, 198, 255, 0.65)';

            // 1. High-Precision Circular Story Ring
            const circle = document.createElement('div');
            circle.style.position = 'relative';
            circle.style.width = d.main ? '54px' : '50px';
            circle.style.height = d.main ? '54px' : '50px';
            circle.style.borderRadius = '50%';
            circle.style.padding = '3px';
            circle.style.background = ringGradient;
            circle.style.boxShadow = outerShadow;
            circle.style.display = 'flex';
            circle.style.alignItems = 'center';
            circle.style.justifyContent = 'center';
            circle.style.boxSizing = 'border-box';

            // 2. High-Density Inner Image Frame
            const innerFrame = document.createElement('div');
            innerFrame.style.width = '100%';
            innerFrame.style.height = '100%';
            innerFrame.style.borderRadius = '50%';
            innerFrame.style.overflow = 'hidden';
            innerFrame.style.position = 'relative';
            innerFrame.style.backgroundColor = '#0A0E1A';
            innerFrame.style.border = '2px solid #05070F';
            innerFrame.style.display = 'flex';
            innerFrame.style.alignItems = 'center';
            innerFrame.style.justifyContent = 'center';

            // Fallback Art
            const fallbackArt = document.createElement('div');
            fallbackArt.style.position = 'absolute';
            fallbackArt.style.inset = '0';
            fallbackArt.style.display = 'flex';
            fallbackArt.style.alignItems = 'center';
            fallbackArt.style.justifyContent = 'center';
            fallbackArt.style.fontSize = d.main ? '20px' : '18px';
            fallbackArt.style.background = d.main
              ? 'radial-gradient(circle, #0e3753 0%, #061526 100%)'
              : d.home
              ? 'radial-gradient(circle, #0a3d24 0%, #041a0f 100%)'
              : isFuture
              ? 'radial-gradient(circle, #451a03 0%, #1f0a02 100%)'
              : 'radial-gradient(circle, #0c2d48 0%, #051424 100%)';
            fallbackArt.innerText = d.main ? '🏔️' : d.home ? '🏡' : isFuture ? '✨' : '🌴';

            // Cover Image
            const img = document.createElement('img');
            img.crossOrigin = 'anonymous';
            img.referrerPolicy = 'no-referrer';
            img.loading = 'eager';
            img.decoding = 'async';
            img.src = d.coverImage || 'https://images.unsplash.com/photo-1586016413663-8a25a08b3d5f?w=600&q=80';
            img.alt = '';
            img.style.position = 'absolute';
            img.style.inset = '0';
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'cover';
            img.style.opacity = '1';
            img.style.pointerEvents = 'none';

            img.onerror = () => {
              img.style.display = 'none';
            };

            innerFrame.appendChild(fallbackArt);
            innerFrame.appendChild(img);
            circle.appendChild(innerFrame);

            // 3. Crisp Corner Story Badge
            const badge = document.createElement('div');
            badge.style.position = 'absolute';
            badge.style.bottom = '-1px';
            badge.style.right = '-1px';
            badge.style.width = '18px';
            badge.style.height = '18px';
            badge.style.borderRadius = '50%';
            badge.style.background = '#0A0E1A';
            badge.style.border = '1.5px solid #FFFFFF';
            badge.style.display = 'flex';
            badge.style.alignItems = 'center';
            badge.style.justifyContent = 'center';
            badge.style.fontSize = '9px';
            badge.style.boxShadow = '0 2px 6px rgba(0,0,0,0.8)';
            badge.style.pointerEvents = 'none';
            badge.innerText = d.main ? '⭐' : isFuture ? '🌟' : d.home ? '🏡' : '🎬';

            circle.appendChild(badge);

            // 4. Polarsteps Destination Pill
            const label = document.createElement('div');
            label.style.marginTop = '4px';
            label.style.padding = '2.5px 9px';
            label.style.borderRadius = '999px';
            label.style.background = 'rgba(6, 10, 20, 0.94)';
            label.style.backdropFilter = 'blur(12px)';
            label.style.border = '1px solid rgba(255, 255, 255, 0.28)';
            label.style.color = '#FFFFFF';
            label.style.fontSize = '11px';
            label.style.fontWeight = '800';
            label.style.letterSpacing = '0.2px';
            label.style.whiteSpace = 'nowrap';
            label.style.boxShadow = '0 4px 12px rgba(0,0,0,0.85)';
            label.style.pointerEvents = 'none';
            (label.style as any).webkitFontSmoothing = 'antialiased';
            label.innerText = d.name;

            wrapper.appendChild(circle);
            wrapper.appendChild(label);

            // Interactive Hover & Click Feedback
            wrapper.addEventListener('mouseenter', () => {
              wrapper.style.transform = 'scale(1.22)';
              circle.style.boxShadow = isFuture
                ? '0 8px 26px rgba(0,0,0,0.9), 0 0 22px rgba(245, 158, 11, 0.85)'
                : '0 8px 26px rgba(0,0,0,0.9), 0 0 24px rgba(0, 198, 255, 0.9)';
            });

            wrapper.addEventListener('mouseleave', () => {
              wrapper.style.transform = 'scale(1)';
              circle.style.boxShadow = outerShadow;
            });

            wrapper.addEventListener('click', (e) => {
              e.stopPropagation();
              wrapper.style.transform = 'scale(0.9)';
              setTimeout(() => {
                wrapper.style.transform = 'scale(1.15)';
              }, 120);

              if (onPlaceClick) {
                onPlaceClick(d);
              }
            });

            return wrapper;
          })

          // DYNAMIC CARTOGRAPHIC LABELS (No overlap, clean zoom tiers)
          .labelsData(initialLabels)
          .labelLat('lat')
          .labelLng('lng')
          .labelText((d: any) => {
            if (d.type === 'country') return d.name.toUpperCase();
            return d.name;
          })
          .labelSize((d: any) => {
            if (d.type === 'country') return 0.95;
            if (d.type === 'state') return 0.68;
            if (d.level === 'major') return 0.64;
            if (d.level === 'regional') return 0.58;
            return 0.52; // local area
          })
          .labelDotRadius((d: any) => {
            // ZERO dot for countries and states - clean typography
            if (d.type === 'country' || d.type === 'state') return 0;
            // Clean, elegant subtle micro-dots for cities (NOT big solid circles)
            if (d.level === 'major') return 0.14;
            if (d.level === 'regional') return 0.12;
            return 0.10; // local area
          })
          .labelColor((d: any) => {
            if (d.type === 'country') return 'rgba(255, 255, 255, 0.90)';
            if (d.type === 'state') return '#94A3B8'; // Refined slate for states
            if (d.level === 'major') return '#FFFFFF'; // Crisp bright white for major cities
            if (d.level === 'regional') return '#67E8F9'; // Vibrant sky cyan for regional cities
            return '#BAE6FD'; // Soft ice blue for local areas
          })
          .labelAltitude((d: any) => {
            if (d.type === 'country') return 0.014;
            if (d.type === 'state') return 0.010;
            return 0.006;
          })
          .labelResolution(2)
          .onLabelClick((d: any) => {
            const targetAlt = d.level === 'local' ? 0.18 : d.type === 'city' ? 0.32 : 0.65;
            globe.pointOfView({ lat: d.lat, lng: d.lng, altitude: targetAlt }, 800);
          });

        globe
          .width(globeEl.current.clientWidth || window.innerWidth)
          .height(globeEl.current.clientHeight || window.innerHeight);

        globeRef.current = globe;

        // Camera & Controls setup
        if (globe.controls) {
          const controls = globe.controls();
          controls.autoRotate = true;
          controls.autoRotateSpeed = autoRotateSpeed;
          controls.enableZoom = true;
          controls.enableDamping = true;
          controls.dampingFactor = 0.08;
          controls.minDistance = 114;
          controls.maxDistance = 550;

          // Initial position
          globe.pointOfView({ lat: initialCenter.lat, lng: initialCenter.lng, altitude: initialAltitude }, 0);

          const handleCameraChange = () => {
            if (!isMounted || !globeRef.current) return;
            const pov = globeRef.current.pointOfView();
            if (!pov || pov.altitude === undefined) return;

            const currentAlt = pov.altitude;
            altitudeRef.current = currentAlt;

            // Auto-Rotate behavior
            if (currentAlt >= 1.35) {
              if (autoRotateRef.current && !isDraggingRef.current) {
                controls.autoRotate = true;
                setAutoRotate(true);
              }
            } else {
              controls.autoRotate = false;
              setAutoRotate(false);
            }

            if (onModeChange) {
              onModeChange(currentAlt);
            }

            const newTier = getZoomTier(currentAlt);
            if (newTier !== currentTierRef.current) {
              currentTierRef.current = newTier;
              if (labelUpdateTimeoutRef.current) clearTimeout(labelUpdateTimeoutRef.current);
              const nextLabels = computeLabelsForAltitude(currentAlt, placesRef.current);
              globe.labelsData(nextLabels);
            } else {
              if (labelUpdateTimeoutRef.current) clearTimeout(labelUpdateTimeoutRef.current);
              labelUpdateTimeoutRef.current = setTimeout(() => {
                if (isMounted && globeRef.current) {
                  const latestPov = globeRef.current.pointOfView();
                  if (latestPov && latestPov.altitude !== undefined) {
                    const finalLabels = computeLabelsForAltitude(latestPov.altitude, placesRef.current);
                    globeRef.current.labelsData(finalLabels);
                  }
                }
              }, 180);
            }
          };

          controls.addEventListener('change', handleCameraChange);

          const onDown = () => {
            isDraggingRef.current = true;
            if (dragResumeTimerRef.current) clearTimeout(dragResumeTimerRef.current);
            controls.autoRotate = false;
          };

          const onUp = () => {
            isDraggingRef.current = false;
            if (dragResumeTimerRef.current) clearTimeout(dragResumeTimerRef.current);

            const pov = globe.pointOfView();
            if (pov && pov.altitude >= 1.35 && autoRotateRef.current) {
              dragResumeTimerRef.current = setTimeout(() => {
                if (isMounted && globeRef.current && globeRef.current.controls) {
                  globeRef.current.controls().autoRotate = true;
                  setAutoRotate(true);
                }
              }, 650);
            }
          };

          const container = globeEl.current;
          container.addEventListener('mousedown', onDown);
          container.addEventListener('touchstart', onDown, { passive: true });
          window.addEventListener('mouseup', onUp);
          window.addEventListener('touchend', onUp);
        }

        // Resize observer
        ro = new ResizeObserver(() => {
          if (globeEl.current && isMounted && globeRef.current) {
            globeRef.current.width(globeEl.current.clientWidth).height(globeEl.current.clientHeight);
          }
        });
        ro.observe(globeEl.current);
      });

      return () => {
        isMounted = false;
        if (ro) ro.disconnect();
        if (dragResumeTimerRef.current) clearTimeout(dragResumeTimerRef.current);
        if (labelUpdateTimeoutRef.current) clearTimeout(labelUpdateTimeoutRef.current);
        if (globeRef.current && typeof globeRef.current._destructor === 'function') {
          globeRef.current._destructor();
        }
      };
    }, [autoRotateSpeed, initialAltitude, initialCenter.lat, initialCenter.lng, onPlaceClick, onModeChange, arcsVisible]);

    useEffect(() => {
      const combined = places || [...visitedPlaces, ...futurePlaces];
      placesRef.current = combined;
      if (globeRef.current) {
        globeRef.current.htmlElementsData(combined);
        globeRef.current.labelsData(computeLabelsForAltitude(altitudeRef.current, combined));
      }
    }, [places, visitedPlaces, futurePlaces]);

    const handleZoomIn = () => {
      if (!globeRef.current) return;
      const pov = globeRef.current.pointOfView();
      const currentAlt = pov?.altitude || 2.2;
      const targetAlt = Math.max(0.15, currentAlt * 0.55);
      globeRef.current.pointOfView({ altitude: targetAlt }, 500);
    };

    const handleZoomOut = () => {
      if (!globeRef.current) return;
      const pov = globeRef.current.pointOfView();
      const currentAlt = pov?.altitude || 0.6;
      const targetAlt = Math.min(2.4, currentAlt * 1.7);
      globeRef.current.pointOfView({ altitude: targetAlt }, 500);
    };

    const handleToggleAutoRotate = () => {
      if (!globeRef.current || !globeRef.current.controls) return;
      const controls = globeRef.current.controls();
      const nextState = !autoRotate;
      autoRotateRef.current = nextState;
      controls.autoRotate = nextState;
      setAutoRotate(nextState);

      if (nextState && altitudeRef.current < 1.35) {
        globeRef.current.pointOfView({ altitude: 2.1 }, 900);
      }
    };

    return (
      <div className={`relative ${className} bg-[#05070F] overflow-hidden`}>
        {/* Globe canvas mounting div */}
        <div ref={globeEl} className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Polarsteps Vignette Overlay */}
        <div className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(circle_at_center,transparent_42%,rgba(5,7,15,0.48)_72%,#05070F_100%)]" />

        {/* Polarsteps Floating Controls */}
        {showControls && (
          <div className="absolute bottom-5 right-4 z-20 flex flex-col items-end gap-2.5">
            {/* Control Pills */}
            <div className="flex items-center gap-1.5 bg-[#0F1423]/80 backdrop-blur-md p-1 rounded-full border border-white/10 shadow-2xl">
              {/* Auto-Rotate */}
              <button
                onClick={handleToggleAutoRotate}
                title={autoRotate ? 'Pause Rotation' : 'Auto Rotate'}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  autoRotate
                    ? 'bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white shadow-md'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                <span>🔄</span>
                <span className="hidden sm:inline">Rotate</span>
              </button>

              {/* Paths Toggle */}
              <button
                onClick={handleToggleArcs}
                title={arcsVisible ? 'Hide Route Lines' : 'Show Route Lines'}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  arcsVisible
                    ? 'bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white shadow-md'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                <span>✈️</span>
                <span className="hidden sm:inline">Routes</span>
              </button>

              {/* Reset View */}
              <button
                onClick={handleResetView}
                title="Reset View to Overview"
                className="px-3 py-1.5 rounded-full text-xs font-semibold text-gray-300 hover:text-white flex items-center gap-1.5 transition-all"
              >
                <span>🎯</span>
                <span className="hidden sm:inline">Reset</span>
              </button>
            </div>

            {/* Quick Zoom Buttons */}
            <div className="flex items-center gap-1.5 bg-[#0F1423]/80 backdrop-blur-md p-1 rounded-full border border-white/10 shadow-2xl">
              <button
                onClick={handleZoomIn}
                title="Zoom In"
                aria-label="Zoom In"
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 active:scale-95 text-white font-bold text-base flex items-center justify-center transition-all"
              >
                +
              </button>
              <button
                onClick={handleZoomOut}
                title="Zoom Out"
                aria-label="Zoom Out"
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 active:scale-95 text-white font-bold text-base flex items-center justify-center transition-all"
              >
                −
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

InteractiveGlobe.displayName = 'InteractiveGlobe';
export default InteractiveGlobe;
