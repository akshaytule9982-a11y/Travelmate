import { findTripRegistryMeta } from '../data/tripRegistry'

export interface GeoCoord {
  lat: number
  lng: number
  isIndia?: boolean
}

const KNOWN_PLACES: Record<string, GeoCoord> = {
  // India cities & states
  pune: { lat: 18.5204, lng: 73.8567, isIndia: true },
  mumbai: { lat: 19.076, lng: 72.8777, isIndia: true },
  bombay: { lat: 19.076, lng: 72.8777, isIndia: true },
  delhi: { lat: 28.6139, lng: 77.209, isIndia: true },
  'new delhi': { lat: 28.6139, lng: 77.209, isIndia: true },
  bengaluru: { lat: 12.9716, lng: 77.5946, isIndia: true },
  bangalore: { lat: 12.9716, lng: 77.5946, isIndia: true },
  hyderabad: { lat: 17.385, lng: 78.4867, isIndia: true },
  chennai: { lat: 13.0827, lng: 80.2707, isIndia: true },
  kolkata: { lat: 22.5726, lng: 88.3639, isIndia: true },
  ahmedabad: { lat: 23.0225, lng: 72.5714, isIndia: true },
  jaipur: { lat: 26.9124, lng: 75.7873, isIndia: true },
  rajasthan: { lat: 26.9124, lng: 75.7873, isIndia: true },
  udaipur: { lat: 24.5854, lng: 73.7125, isIndia: true },
  jodhpur: { lat: 26.2389, lng: 73.0243, isIndia: true },
  jaisalmer: { lat: 26.9157, lng: 70.9083, isIndia: true },
  goa: { lat: 15.2993, lng: 74.124, isIndia: true },
  panaji: { lat: 15.4909, lng: 73.8278, isIndia: true },
  palolem: { lat: 15.01, lng: 74.0232, isIndia: true },
  maharashtra: { lat: 19.076, lng: 72.8777, isIndia: true },
  lonavala: { lat: 18.7557, lng: 73.4091, isIndia: true },
  mahabaleshwar: { lat: 17.9307, lng: 73.6477, isIndia: true },
  nashik: { lat: 19.9975, lng: 73.7898, isIndia: true },
  alibaug: { lat: 18.6414, lng: 72.8722, isIndia: true },
  konkan: { lat: 16.9902, lng: 73.312, isIndia: true },
  kokan: { lat: 16.9902, lng: 73.312, isIndia: true },
  kedarnath: { lat: 30.7346, lng: 79.0669, isIndia: true },
  badrinath: { lat: 30.7433, lng: 79.4938, isIndia: true },
  uttarakhand: { lat: 30.0869, lng: 78.2676, isIndia: true },
  haridwar: { lat: 29.9457, lng: 78.1642, isIndia: true },
  rishikesh: { lat: 30.0869, lng: 78.2676, isIndia: true },
  mussoorie: { lat: 30.4598, lng: 78.0644, isIndia: true },
  nainital: { lat: 29.3919, lng: 79.4542, isIndia: true },
  dehradun: { lat: 30.3165, lng: 78.0322, isIndia: true },
  ladakh: { lat: 34.1526, lng: 77.5771, isIndia: true },
  leh: { lat: 34.1526, lng: 77.5771, isIndia: true },
  pangong: { lat: 33.7595, lng: 78.6674, isIndia: true },
  manali: { lat: 32.2432, lng: 77.1892, isIndia: true },
  shimla: { lat: 31.1048, lng: 77.1734, isIndia: true },
  himachal: { lat: 31.1048, lng: 77.1734, isIndia: true },
  spiti: { lat: 32.2276, lng: 78.0706, isIndia: true },
  kasol: { lat: 32.01, lng: 77.315, isIndia: true },
  dharamshala: { lat: 32.219, lng: 76.3234, isIndia: true },
  kashmir: { lat: 34.0837, lng: 74.7973, isIndia: true },
  srinagar: { lat: 34.0837, lng: 74.7973, isIndia: true },
  gulmarg: { lat: 34.0484, lng: 74.3805, isIndia: true },
  kerala: { lat: 9.9312, lng: 76.2673, isIndia: true },
  kochi: { lat: 9.9312, lng: 76.2673, isIndia: true },
  ernakulam: { lat: 9.9816, lng: 76.2999, isIndia: true },
  munnar: { lat: 10.0889, lng: 77.0595, isIndia: true },
  alleppey: { lat: 9.4981, lng: 76.3388, isIndia: true },
  alappuzha: { lat: 9.4981, lng: 76.3388, isIndia: true },
  kumarakom: { lat: 9.6175, lng: 76.4301, isIndia: true },
  thekkady: { lat: 9.6031, lng: 77.1615, isIndia: true },
  varkala: { lat: 8.7379, lng: 76.7163, isIndia: true },
  kovalam: { lat: 8.4004, lng: 76.9787, isIndia: true },
  trivandrum: { lat: 8.5241, lng: 76.9366, isIndia: true },
  thiruvananthapuram: { lat: 8.5241, lng: 76.9366, isIndia: true },
  wayanad: { lat: 11.6854, lng: 76.132, isIndia: true },
  kozhikode: { lat: 11.2588, lng: 75.7804, isIndia: true },
  kanyakumari: { lat: 8.0883, lng: 77.5385, isIndia: true },
  kodaikanal: { lat: 10.2381, lng: 77.4892, isIndia: true },
  madurai: { lat: 9.9252, lng: 78.1198, isIndia: true },
  coorg: { lat: 12.4244, lng: 75.7382, isIndia: true },
  ooty: { lat: 11.4102, lng: 76.695, isIndia: true },
  mysore: { lat: 12.2958, lng: 76.6394, isIndia: true },
  mysuru: { lat: 12.2958, lng: 76.6394, isIndia: true },
  hampi: { lat: 15.335, lng: 76.46, isIndia: true },
  varanasi: { lat: 25.3176, lng: 82.9739, isIndia: true },
  agra: { lat: 27.1767, lng: 78.0081, isIndia: true },
  amritsar: { lat: 31.634, lng: 74.8723, isIndia: true },
  chandigarh: { lat: 30.7333, lng: 76.7794, isIndia: true },
  sikkim: { lat: 27.3314, lng: 88.6138, isIndia: true },
  gangtok: { lat: 27.3314, lng: 88.6138, isIndia: true },
  darjeeling: { lat: 27.041, lng: 88.2663, isIndia: true },
  shillong: { lat: 25.5788, lng: 91.8933, isIndia: true },
  meghalaya: { lat: 25.5788, lng: 91.8933, isIndia: true },
  guwahati: { lat: 26.1445, lng: 91.7362, isIndia: true },
  tawang: { lat: 27.5861, lng: 91.8594, isIndia: true },
  andaman: { lat: 11.6234, lng: 92.7265, isIndia: false },
  'port blair': { lat: 11.6234, lng: 92.7265, isIndia: false },
  lakshadweep: { lat: 10.5667, lng: 72.6417, isIndia: false },
  pondicherry: { lat: 11.9416, lng: 79.8083, isIndia: true },
  puducherry: { lat: 11.9416, lng: 79.8083, isIndia: true },
  kutch: { lat: 23.7337, lng: 69.8597, isIndia: true },
  'rann of kutch': { lat: 23.7337, lng: 69.8597, isIndia: true },
  ayodhya: { lat: 26.7922, lng: 82.1998, isIndia: true },
  dwarka: { lat: 22.2442, lng: 68.9685, isIndia: true },
  somnath: { lat: 20.888, lng: 70.4012, isIndia: true },
  pushkar: { lat: 26.4897, lng: 74.5511, isIndia: true },
  'mount abu': { lat: 24.5926, lng: 72.7156, isIndia: true },
  cherrapunji: { lat: 25.2702, lng: 91.7323, isIndia: true },
  kaziranga: { lat: 26.5775, lng: 93.1711, isIndia: true },
  tirupati: { lat: 13.6288, lng: 79.4192, isIndia: true },
  puri: { lat: 19.8135, lng: 85.8312, isIndia: true },
  jagannath: { lat: 19.8049, lng: 85.8179, isIndia: true },
  'jagannath temple': { lat: 19.8049, lng: 85.8179, isIndia: true },
  'jagnannath temple': { lat: 19.8049, lng: 85.8179, isIndia: true },
  'jagannath puri': { lat: 19.8049, lng: 85.8179, isIndia: true },
  bhubaneswar: { lat: 20.2961, lng: 85.8245, isIndia: true },
  konark: { lat: 19.8876, lng: 86.0945, isIndia: true },
  'ram mandir': { lat: 26.7956, lng: 82.1944, isIndia: true },
  'ram janmabhoomi': { lat: 26.7956, lng: 82.1944, isIndia: true },
  siliguri: { lat: 26.7271, lng: 88.3953, isIndia: true },
  prayagraj: { lat: 25.4358, lng: 81.8463, isIndia: true },
  'bodh gaya': { lat: 24.6961, lng: 84.987, isIndia: true },
  dargleing: { lat: 27.041, lng: 88.2663, isIndia: true },
  torna: { lat: 18.2768, lng: 73.6216, isIndia: true },
  'torna fort': { lat: 18.2768, lng: 73.6216, isIndia: true },
  velhe: { lat: 18.2921, lng: 73.6352, isIndia: true },
  sinhagad: { lat: 18.3663, lng: 73.7559, isIndia: true },
  raigad: { lat: 18.2347, lng: 73.4464, isIndia: true },
  rajgad: { lat: 18.246, lng: 73.6822, isIndia: true },
  rajmachi: { lat: 18.8286, lng: 73.3947, isIndia: true },
  kalsubai: { lat: 19.6012, lng: 73.7092, isIndia: true },
  lohagad: { lat: 18.7099, lng: 73.4759, isIndia: true },
  matheran: { lat: 18.9887, lng: 73.2712, isIndia: true },
  panchgani: { lat: 17.9237, lng: 73.8007, isIndia: true },
  bhimashankar: { lat: 19.0721, lng: 73.5357, isIndia: true },
  shirdi: { lat: 19.7645, lng: 74.4762, isIndia: true },
  trambakeshwar: { lat: 19.9322, lng: 73.5308, isIndia: true },
  trimbakeshwar: { lat: 19.9322, lng: 73.5308, isIndia: true },
  lavasa: { lat: 18.4055, lng: 73.5065, isIndia: true },
  pawna: { lat: 18.674, lng: 73.4954, isIndia: true },
  tamhini: { lat: 18.4472, lng: 73.4176, isIndia: true },
  satara: { lat: 17.6805, lng: 74.0183, isIndia: true },
  kaas: { lat: 17.7204, lng: 73.8229, isIndia: true },
  kolhapur: { lat: 16.705, lng: 74.2433, isIndia: true },
  ratnagiri: { lat: 16.9902, lng: 73.312, isIndia: true },
  tarkarli: { lat: 16.0176, lng: 73.4659, isIndia: true },
  malvan: { lat: 16.0596, lng: 73.4638, isIndia: true },
  gokarna: { lat: 14.5479, lng: 74.3188, isIndia: true },
  chikmagalur: { lat: 13.3161, lng: 75.772, isIndia: true },
  badami: { lat: 15.9189, lng: 75.6768, isIndia: true },
  kabini: { lat: 11.9371, lng: 76.3516, isIndia: true },
  rameshwaram: { lat: 9.2876, lng: 79.3129, isIndia: true },
  mahabalipuram: { lat: 12.6269, lng: 80.1927, isIndia: true },
  araku: { lat: 18.3273, lng: 82.8775, isIndia: true },
  visakhapatnam: { lat: 17.6868, lng: 83.2185, isIndia: true },
  vizag: { lat: 17.6868, lng: 83.2185, isIndia: true },
  ujjain: { lat: 23.1765, lng: 75.7885, isIndia: true },
  indore: { lat: 22.7196, lng: 75.8577, isIndia: true },
  bhopal: { lat: 23.2599, lng: 77.4126, isIndia: true },
  khajuraho: { lat: 24.8318, lng: 79.9199, isIndia: true },
  orchha: { lat: 25.3519, lng: 78.6419, isIndia: true },
  gangotri: { lat: 30.9947, lng: 78.9398, isIndia: true },
  yamunotri: { lat: 31.014, lng: 78.46, isIndia: true },
  auli: { lat: 30.5305, lng: 79.5656, isIndia: true },
  chopta: { lat: 30.4879, lng: 79.0487, isIndia: true },
  'valley of flowers': { lat: 30.728, lng: 79.6053, isIndia: true },
  jimcorbett: { lat: 29.53, lng: 78.7747, isIndia: true },
  'jim corbett': { lat: 29.53, lng: 78.7747, isIndia: true },
  jibhi: { lat: 31.6346, lng: 77.3484, isIndia: true },
  'bir billing': { lat: 32.0439, lng: 76.7235, isIndia: true },
  dalhousie: { lat: 32.5387, lng: 75.971, isIndia: true },
  mcleodganj: { lat: 32.2426, lng: 76.3213, isIndia: true },
  pahalgam: { lat: 34.0161, lng: 75.315, isIndia: true },
  sonamarg: { lat: 34.3032, lng: 75.2932, isIndia: true },
  nubra: { lat: 34.6863, lng: 77.5673, isIndia: true },
  ziro: { lat: 27.5449, lng: 93.8197, isIndia: true },
  dawki: { lat: 25.1846, lng: 92.0226, isIndia: true },
  sundarbans: { lat: 21.9497, lng: 89.1833, isIndia: true },
  daman: { lat: 20.3974, lng: 72.8328, isIndia: true },
  diu: { lat: 20.7144, lng: 70.9874, isIndia: true },
  dhanushkodi: { lat: 9.1794, lng: 79.4183, isIndia: true },
  surat: { lat: 21.1702, lng: 72.8311, isIndia: true },
  vadodara: { lat: 22.3072, lng: 73.1812, isIndia: true },
  nagpur: { lat: 21.1458, lng: 79.0882, isIndia: true },
  aurangabad: { lat: 19.8762, lng: 75.3433, isIndia: true },
  ajanta: { lat: 20.5519, lng: 75.7033, isIndia: true },
  ellora: { lat: 20.0268, lng: 75.1771, isIndia: true },
  lucknow: { lat: 26.8467, lng: 80.9462, isIndia: true },
  india: { lat: 21.1458, lng: 79.0882, isIndia: true },

  // International countries, regions & major hubs
  japan: { lat: 35.6762, lng: 139.6503 },
  tokyo: { lat: 35.6762, lng: 139.6503 },
  kyoto: { lat: 35.0116, lng: 135.7681 },
  osaka: { lat: 34.6937, lng: 135.5023 },
  dubai: { lat: 25.2048, lng: 55.2708 },
  'abu dhabi': { lat: 24.4539, lng: 54.3773 },
  uae: { lat: 25.2048, lng: 55.2708 },
  'united arab emirates': { lat: 25.2048, lng: 55.2708 },
  switzerland: { lat: 46.8182, lng: 8.2275 },
  swiss: { lat: 46.8182, lng: 8.2275 },
  zurich: { lat: 47.3769, lng: 8.5417 },
  zermatt: { lat: 46.0207, lng: 7.7491 },
  lauterbrunnen: { lat: 46.5935, lng: 7.9079 },
  interlaken: { lat: 46.6863, lng: 7.8632 },
  italy: { lat: 41.9028, lng: 12.4964 },
  rome: { lat: 41.9028, lng: 12.4964 },
  amalfi: { lat: 40.634, lng: 14.6027 },
  positano: { lat: 40.6281, lng: 14.485 },
  naples: { lat: 40.8518, lng: 14.2681 },
  france: { lat: 48.8566, lng: 2.3522 },
  paris: { lat: 48.8566, lng: 2.3522 },
  thailand: { lat: 13.7563, lng: 100.5018 },
  bangkok: { lat: 13.7563, lng: 100.5018 },
  phuket: { lat: 7.8804, lng: 98.3923 },
  bali: { lat: -8.4095, lng: 115.1889 },
  indonesia: { lat: -8.4095, lng: 115.1889 },
  singapore: { lat: 1.3521, lng: 103.8198 },
  vietnam: { lat: 21.0278, lng: 105.8342 },
  hanoi: { lat: 21.0278, lng: 105.8342 },
  maldives: { lat: 4.1755, lng: 73.5093 },
  'sri lanka': { lat: 6.9271, lng: 79.8612 },
  colombo: { lat: 6.9271, lng: 79.8612 },
  nepal: { lat: 27.7172, lng: 85.324 },
  kathmandu: { lat: 27.7172, lng: 85.324 },
  pokhara: { lat: 28.2096, lng: 83.9856 },
  pashupatinath: { lat: 27.7104, lng: 85.3487 },
  janakpur: { lat: 26.7288, lng: 85.9263 },
  lumbini: { lat: 27.4698, lng: 83.2757 },
  bhutan: { lat: 27.4728, lng: 89.639 },
  uk: { lat: 51.5072, lng: -0.1276 },
  london: { lat: 51.5072, lng: -0.1276 },
  'united kingdom': { lat: 51.5072, lng: -0.1276 },
  usa: { lat: 40.7128, lng: -74.006 },
  'united states': { lat: 40.7128, lng: -74.006 },
  'new york': { lat: 40.7128, lng: -74.006 },
  'los angeles': { lat: 34.0522, lng: -118.2437 },
  australia: { lat: -33.8688, lng: 151.2093 },
  sydney: { lat: -33.8688, lng: 151.2093 },
  melbourne: { lat: -37.8136, lng: 144.9631 },
  'new zealand': { lat: -41.2865, lng: 174.7762 },
  newzland: { lat: -41.2865, lng: 174.7762 },
  newzealand: { lat: -41.2865, lng: 174.7762 },
  'new zeland': { lat: -41.2865, lng: 174.7762 },
  auckland: { lat: -36.8485, lng: 174.7633 },
  queenstown: { lat: -45.0312, lng: 168.6626 },
  africa: { lat: -1.2921, lng: 36.8219 },
  kenya: { lat: -1.2921, lng: 36.8219 },
  nairobi: { lat: -1.2921, lng: 36.8219 },
  tanzania: { lat: -3.3869, lng: 36.683 },
  'south africa': { lat: -33.9249, lng: 18.4241 },
  'cape town': { lat: -33.9249, lng: 18.4241 },
  morocco: { lat: 31.6295, lng: -7.9811 },
  egypt: { lat: 30.0444, lng: 31.2357 },
  cairo: { lat: 30.0444, lng: 31.2357 },
  spain: { lat: 40.4168, lng: -3.7038 },
  barcelona: { lat: 41.3874, lng: 2.1686 },
  madrid: { lat: 40.4168, lng: -3.7038 },
  germany: { lat: 52.52, lng: 13.405 },
  berlin: { lat: 52.52, lng: 13.405 },
  munich: { lat: 48.1351, lng: 11.582 },
  greece: { lat: 37.9838, lng: 23.7275 },
  athens: { lat: 37.9838, lng: 23.7275 },
  santorini: { lat: 36.3932, lng: 25.4615 },
  turkey: { lat: 41.0082, lng: 28.9784 },
  istanbul: { lat: 41.0082, lng: 28.9784 },
  'south korea': { lat: 37.5665, lng: 126.978 },
  seoul: { lat: 37.5665, lng: 126.978 },
  canada: { lat: 43.6532, lng: -79.3832 },
  toronto: { lat: 43.6532, lng: -79.3832 },
  vancouver: { lat: 49.2827, lng: -123.1207 },
  norway: { lat: 59.9139, lng: 10.7522 },
  iceland: { lat: 64.1466, lng: -21.9426 },
  netherlands: { lat: 52.3676, lng: 4.9041 },
  amsterdam: { lat: 52.3676, lng: 4.9041 },
  portugal: { lat: 38.7223, lng: -9.1393 },
  austria: { lat: 48.2082, lng: 16.3738 },
  malaysia: { lat: 3.139, lng: 101.6869 },
  qatar: { lat: 25.2854, lng: 51.531 },
  oman: { lat: 23.588, lng: 58.3829 },
  'saudi arabia': { lat: 24.7136, lng: 46.6753 },
  china: { lat: 39.9042, lng: 116.4074 },
  philippines: { lat: 14.5995, lng: 120.9842 },
  croatia: { lat: 42.6507, lng: 18.0944 },
  peru: { lat: -12.0464, lng: -77.0428 },
  mexico: { lat: 19.4326, lng: -99.1332 },
  brazil: { lat: -22.9068, lng: -43.1729 },
  argentina: { lat: -34.6037, lng: -58.3816 },
  krabi: { lat: 8.0863, lng: 98.9063 },
  'chiang mai': { lat: 18.7883, lng: 98.9853 },
  venice: { lat: 45.4408, lng: 12.3155 },
  florence: { lat: 43.7696, lng: 11.2558 },
  milan: { lat: 45.4642, lng: 9.19 },
  prague: { lat: 50.0755, lng: 14.4378 },
  vienna: { lat: 48.2082, lng: 16.3738 },
  budapest: { lat: 47.4979, lng: 19.0402 },
  baku: { lat: 40.4093, lng: 49.8671 },
  azerbaijan: { lat: 40.4093, lng: 49.8671 },
  georgia: { lat: 41.7151, lng: 44.8271 },
  tbilisi: { lat: 41.7151, lng: 44.8271 },
  dubrovnik: { lat: 42.6507, lng: 18.0944 },
  geneva: { lat: 46.2044, lng: 6.1432 },
  lucerne: { lat: 47.0502, lng: 8.3093 },
  basel: { lat: 47.5596, lng: 7.5886 },
  bern: { lat: 46.948, lng: 7.4474 },
  grindelwald: { lat: 46.6242, lng: 8.0414 },
  'st moritz': { lat: 46.4908, lng: 9.8355 },
  lisbon: { lat: 38.7223, lng: -9.1393 },
  oslo: { lat: 59.9139, lng: 10.7522 },
  stockholm: { lat: 59.3293, lng: 18.0686 },
  copenhagen: { lat: 55.6761, lng: 12.5683 },
  reykjavik: { lat: 64.1466, lng: -21.9426 },
  dublin: { lat: 53.3498, lng: -6.2603 },
  edinburgh: { lat: 55.9533, lng: -3.1883 },
  brussels: { lat: 50.8503, lng: 4.3517 },
  nice: { lat: 43.7102, lng: 7.262 },
  lyon: { lat: 45.764, lng: 4.8357 },
  frankfurt: { lat: 50.1109, lng: 8.6821 },
  salzburg: { lat: 47.8095, lng: 13.055 },
  warsaw: { lat: 52.2297, lng: 21.0122 },
  krakow: { lat: 50.0647, lng: 19.945 },
  seville: { lat: 37.3891, lng: -5.9845 },
  beijing: { lat: 39.9042, lng: 116.4074 },
  shanghai: { lat: 31.2304, lng: 121.4737 },
  'hong kong': { lat: 22.3193, lng: 114.1694 },
  taipei: { lat: 25.033, lng: 121.5654 },
  manila: { lat: 14.5995, lng: 120.9842 },
  'kuala lumpur': { lat: 3.139, lng: 101.6869 },
  'ho chi minh': { lat: 10.8231, lng: 106.6297 },
  'siem reap': { lat: 13.3633, lng: 103.8564 },
  cusco: { lat: -13.5319, lng: -71.9675 },
  'machu picchu': { lat: -13.1631, lng: -72.545 },
  bogota: { lat: 4.711, lng: -74.0721 },
  santiago: { lat: -33.4489, lng: -70.6693 },
  'rio de janeiro': { lat: -22.9068, lng: -43.1729 },
  'sao paulo': { lat: -23.5505, lng: -46.6333 },
  'buenos aires': { lat: -34.6037, lng: -58.3816 },
  mauritius: { lat: -20.3484, lng: 57.5522 },
  seychelles: { lat: -4.6796, lng: 55.492 },
  marrakech: { lat: 31.6295, lng: -7.9811 },
  zanzibar: { lat: -6.1659, lng: 39.2026 },
  cappadocia: { lat: 38.6431, lng: 34.8289 },
  doha: { lat: 25.2854, lng: 51.531 },
  muscat: { lat: 23.588, lng: 58.3829 },
  riyadh: { lat: 24.7136, lng: 46.6753 },
  chicago: { lat: 41.8781, lng: -87.6298 },
  'san francisco': { lat: 37.7749, lng: -122.4194 },
  miami: { lat: 25.7617, lng: -80.1918 },
  hawaii: { lat: 21.3069, lng: -157.8583 },
  'mount fuji': { lat: 35.3606, lng: 138.7274 },
  fuji: { lat: 35.3606, lng: 138.7274 },
  nara: { lat: 34.6851, lng: 135.8048 },
  hiroshima: { lat: 34.3853, lng: 132.4553 },
  sapporo: { lat: 43.0618, lng: 141.3545 },
  ubud: { lat: -8.5069, lng: 115.2625 },
  'nusa penida': { lat: -8.7278, lng: 115.5444 },
  'hoi an': { lat: 15.8801, lng: 108.338 },
  'da nang': { lat: 16.0544, lng: 108.2022 },
  'phu quoc': { lat: 10.2899, lng: 103.984 },
  pattaya: { lat: 12.9236, lng: 100.8825 },
  paro: { lat: 27.4287, lng: 89.4164 },
  thimphu: { lat: 27.4728, lng: 89.6393 },
  punakha: { lat: 27.5921, lng: 89.8797 },
  'las vegas': { lat: 36.1699, lng: -115.1398 },
  mykonos: { lat: 37.4467, lng: 25.3289 },
  malaga: { lat: 36.7213, lng: -4.4214 },
  antwerp: { lat: 51.2194, lng: 4.4025 },
  petra: { lat: 30.3285, lng: 35.4444 },
  jordan: { lat: 30.5852, lng: 36.2384 },
}

const GEOCODE_CACHE_KEY = 'travelmate_geocode_cache_v1'
const inFlightGeocodes = new Map<string, Promise<GeoCoord | null>>()

function normalizePlaceCacheKey(raw?: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^(?:plan\s+(?:a\s+)?trip\s+to|trip\s+to|journey\s+to|visit\s+to)\s+/i, '')
    .replace(/\s+(?:and\s+back|round\s*trip|return)\b.*$/i, '')
    .replace(/\s*[•·].*$/, '')
    .trim()
}

export function getCachedPlaceCoords(query?: string): GeoCoord | null {
  const key = normalizePlaceCacheKey(query)
  if (!key) return null
  try {
    const raw = localStorage.getItem(GEOCODE_CACHE_KEY)
    const map = raw ? JSON.parse(raw) : null
    const entry = map && typeof map === 'object' ? map[key] : null
    if (
      entry &&
      Number.isFinite(Number(entry.lat)) &&
      Number.isFinite(Number(entry.lng)) &&
      Math.abs(Number(entry.lat)) <= 90 &&
      Math.abs(Number(entry.lng)) <= 180
    ) {
      return {
        lat: Number(entry.lat),
        lng: Number(entry.lng),
        isIndia: typeof entry.isIndia === 'boolean' ? entry.isIndia : undefined,
      }
    }
  } catch {}
  return null
}

export function saveCachedPlaceCoords(query: string, coord: GeoCoord): void {
  const key = normalizePlaceCacheKey(query)
  if (!key || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lng)) return
  try {
    const raw = localStorage.getItem(GEOCODE_CACHE_KEY)
    const map = raw ? JSON.parse(raw) : {}
    const next = map && typeof map === 'object' ? map : {}
    next[key] = {
      lat: Number(coord.lat),
      lng: Number(coord.lng),
      ...(typeof coord.isIndia === 'boolean' ? { isIndia: coord.isIndia } : {}),
    }
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(next))
  } catch {}
}

export async function geocodePlaceCoords(query?: string): Promise<GeoCoord | null> {
  const known = lookupPlaceCoords(query)
  if (known) return known
  const cached = getCachedPlaceCoords(query)
  if (cached) return cached

  const clean = normalizePlaceCacheKey(query)
  if (!clean || clean.length < 2) return null

  const existing = inFlightGeocodes.get(clean)
  if (existing) return existing

  const run = (async (): Promise<GeoCoord | null> => {
    const attempts = Array.from(
      new Set([
        clean,
        clean.split(',')[0].trim(),
        clean.replace(/\b(?:fort|temple|beach|valley|lake|waterfall|falls|peak|hill|station)\b/gi, '').trim(),
      ].filter((x) => x.length >= 2))
    )

    for (const term of attempts) {
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(term)}&count=1&language=en&format=json`,
          { signal: AbortSignal.timeout(4500) }
        )
        if (!res.ok) continue
        const data = await res.json()
        const hit = Array.isArray(data?.results) ? data.results[0] : null
        if (hit && Number.isFinite(Number(hit.latitude)) && Number.isFinite(Number(hit.longitude))) {
          const coord: GeoCoord = {
            lat: Number(hit.latitude),
            lng: Number(hit.longitude),
            isIndia: String(hit.country_code || '').toUpperCase() === 'IN',
          }
          saveCachedPlaceCoords(clean, coord)
          saveCachedPlaceCoords(term, coord)
          return coord
        }
      } catch {
        // Try next candidate
      }
    }
    return null
  })().finally(() => {
    inFlightGeocodes.delete(clean)
  })

  inFlightGeocodes.set(clean, run)
  return run
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/**
 * Safely parse a numeric distance (e.g. "1,250 km", "120.5 km", "40-50 km")
 * without concatenating decimals or ranges like "40-50" -> 4050.
 */
export function parseDistanceNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0
  }
  const str = String(val || '').replace(/,/g, '').trim()
  if (!str) return 0

  // Handle ranges like "40-50 km" -> take average (45)
  const rangeMatch = str.match(/(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)\s*(?:km)?/i)
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1])
    const b = parseFloat(rangeMatch[2])
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
      return Math.round((a + b) / 2)
    }
  }

  const kmMatch = str.match(/(\d+(?:\.\d+)?)\s*km\b/i)
  if (kmMatch) {
    const num = parseFloat(kmMatch[1])
    return Number.isFinite(num) && num > 0 ? Math.round(num) : 0
  }

  const plainMatch = str.match(/(\d+(?:\.\d+)?)/)
  if (plainMatch) {
    const num = parseFloat(plainMatch[1])
    return Number.isFinite(num) && num > 0 ? Math.round(num) : 0
  }
  return 0
}

export function lookupPlaceCoords(query?: string): GeoCoord | null {
  const clean = String(query || '')
    .toLowerCase()
    .replace(/^(?:plan\s+(?:a\s+)?trip\s+to|trip\s+to|journey\s+to|visit\s+to)\s+/i, '')
    .replace(/\s+(?:and\s+back|round\s*trip|return)\b.*$/i, '')
    .trim()
  if (!clean) return null

  if (KNOWN_PLACES[clean]) return KNOWN_PLACES[clean]

  // Check multi-word keys longest first
  const sortedKeys = Object.keys(KNOWN_PLACES).sort((a, b) => b.length - a.length)
  for (const key of sortedKeys) {
    const pattern = new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    if (pattern.test(clean)) {
      return KNOWN_PLACES[key]
    }
  }
  return getCachedPlaceCoords(clean)
}

function extractEndpoints(trip: any): { originText: string; destText: string } {
  let originText = String(trip?.origin || trip?.fromCity || '').trim()
  // Treat generic country placeholder 'India' as unset so regional tours aren't measured from central Nagpur
  if (/^(?:india|start|home|your city)$/i.test(originText)) {
    originText = ''
  }
  let destText = String(trip?.destination || trip?.name || trip?.title || '').trim()

  const combined = `${trip?.routeSummary || ''} ${trip?.route || ''} ${trip?.title || ''} ${trip?.destination || ''}`

  if (!originText) {
    // Match "Pune to Newzland" or "Pune -> Goa" or "Mumbai/Delhi -> Tokyo"
    const toMatch = combined.match(/\b([A-Za-z][A-Za-z\s]{1,22}?)\s+(?:to|->|→)\s+([A-Za-z][A-Za-z\s]{1,28})/i)
    if (toMatch) {
      const candOrigin = toMatch[1].trim().split('/').pop()?.trim() || ''
      const candDest = toMatch[2].trim().split('•')[0].trim()
      if (
        candOrigin &&
        !/^(?:plan|trip|travel|journey|visit|guide|itinerary|india|start|home)/i.test(candOrigin)
      ) {
        originText = candOrigin
      }
      if (!destText || destText.toLowerCase().includes(' to ')) {
        destText = candDest
      }
    }
  }

  return { originText, destText }
}

/**
 * Extract accurate trip kilometres (km) with registry truth + geo sanity checks.
 */
export function getAccurateTripDistanceKm(trip: any): number {
  if (!trip) return 0

  // 1. Exact built-in registry trip (e.g. kedarnath, ladakh, goa, tokyo, dubai, swiss, amalfi)
  const rawId = String(trip?.id || '').trim().toLowerCase()
  const regExact = rawId ? findTripRegistryMeta(rawId) : null
  if (regExact && regExact.id === rawId && regExact.totalDistanceKm > 0) {
    return regExact.totalDistanceKm
  }

  // 2. Collect raw numeric distance from trip fields
  const explicitKm =
    parseDistanceNumber(trip?.total_distance_km ?? trip?.totalDistanceKm ?? trip?.distanceKm) ||
    (typeof trip?.totalDistance === 'string' ? parseDistanceNumber(trip.totalDistance) : 0)

  const daysSum = Array.isArray(trip?.days) && trip.days.length > 0
    ? Math.round(
        trip.days.reduce((acc: number, d: any) => {
          return acc + parseDistanceNumber(d?.distanceKm ?? d?.distance ?? d?.distances?.[0])
        }, 0)
      )
    : 0

  const itinerarySum = Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
    ? Math.round(
        trip.itinerary.reduce((acc: number, d: any) => {
          return acc + parseDistanceNumber(d?.distanceKm ?? d?.distance)
        }, 0)
      )
    : 0

  const daysOrItinerarySum = daysSum > 0 ? daysSum : itinerarySum

  let rawKm = explicitKm
  // Recover when explicit totalDistanceKm was polluted by old "40-50 km" concatenation or single-day bug
  if (rawKm <= 0 && daysOrItinerarySum > 0) {
    rawKm = daysOrItinerarySum
  } else if (rawKm > 0 && daysOrItinerarySum > 80 && (rawKm <= 80 || rawKm > daysOrItinerarySum * 2.2)) {
    rawKm = daysOrItinerarySum
  }

  if (rawKm <= 0 && Array.isArray(trip?.stops) && trip.stops.length > 0) {
    const maxStopKm = Math.max(...trip.stops.map((s: any) => Number(s?.km) || 0))
    if (maxStopKm > 0) rawKm = Math.round(maxStopKm)
  }

  if (rawKm <= 0 && typeof trip?.description === 'string') {
    const m = trip.description.match(/([\d,]+(?:\.\d+)?)\s*km\b/i)
    if (m) rawKm = parseDistanceNumber(m[1])
  }

  if (rawKm <= 0 && typeof trip?.rawText === 'string') {
    const totalMatch = trip.rawText.match(
      /(?:total\s+(?:estimated\s+)?distance|round\s*trip\s+distance|approximate\s+distance)\s*[:\-–]\s*~?([\d,]+(?:\.\d+)?)\s*km\b/i
    )
    if (totalMatch) {
      rawKm = parseDistanceNumber(totalMatch[1])
    } else {
      const dayMatches = Array.from(String(trip.rawText).matchAll(/day\s*\d+[^\n]{0,120}?([\d,]+)\s*km\b/gi))
      if (dayMatches.length > 0) {
        const vals = dayMatches.map((x) => parseDistanceNumber(x[1])).filter((v) => v > 0 && v < 8000)
        if (vals.length > 0) rawKm = vals.reduce((a, b) => a + b, 0)
      } else {
        const allMatches = Array.from(String(trip.rawText).matchAll(/(?:~|\b)([\d,]+)\s*km\b/gi))
        if (allMatches.length > 0) {
          const vals = allMatches.map((x) => parseDistanceNumber(x[1])).filter((v) => v > 0 && v < 25000)
          if (vals.length > 0) rawKm = Math.max(...vals)
        }
      }
    }
  }

  // 3. Sanity-check against stops coordinate chain if stops exist
  if (Array.isArray(trip?.stops) && trip.stops.length >= 2) {
    let stopsAirSum = 0
    for (let i = 1; i < trip.stops.length; i++) {
      const a = trip.stops[i - 1]
      const b = trip.stops[i]
      if (
        Number.isFinite(Number(a?.lat)) &&
        Number.isFinite(Number(a?.lng)) &&
        Number.isFinite(Number(b?.lat)) &&
        Number.isFinite(Number(b?.lng))
      ) {
        stopsAirSum += haversineKm(Number(a.lat), Number(a.lng), Number(b.lat), Number(b.lng))
      }
    }
    if (stopsAirSum > 50 && (rawKm <= 0 || rawKm < stopsAirSum * 0.65)) {
      rawKm = Math.round(stopsAirSum * 1.15)
    }
  }

  const daysLen = Array.isArray(trip?.days) && trip.days.length > 0
    ? trip.days.length
    : Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary.length
      : Number(trip?.duration_days ?? trip?.daysCount ?? 0) ||
        (typeof trip?.duration === 'string' ? parseInt(trip.duration.match(/(\d+)/)?.[1] || '0', 10) : 0)

  // 4. Multi-stop circuit distance verification (when waypoints/destinations list has >= 2 places)
  const waypointNames: string[] = Array.isArray(trip?.waypoints) && trip.waypoints.length >= 2
    ? trip.waypoints.map((w: any) => String(w?.name || w || '').trim()).filter(Boolean)
    : Array.isArray(trip?.destinations) && trip.destinations.length >= 2
      ? trip.destinations.map((d: any) => String(d || '').trim()).filter(Boolean)
      : []

  if (waypointNames.length >= 2) {
    const { originText } = extractEndpoints(trip)
    const originPt = originText ? lookupPlaceCoords(originText) : null
    const stopPts = waypointNames.map((n) => lookupPlaceCoords(n)).filter(Boolean) as GeoCoord[]
    if (stopPts.length >= 2) {
      const chain: GeoCoord[] = [
        ...(originPt ? [originPt] : []),
        ...stopPts,
        ...(originPt && trip?.returnToOrigin !== false ? [originPt] : []),
      ]
      let chainAirSum = 0
      for (let i = 1; i < chain.length; i++) {
        chainAirSum += haversineKm(chain[i - 1].lat, chain[i - 1].lng, chain[i].lat, chain[i].lng)
      }
      const expectedLoop = Math.round(chainAirSum * 1.24 + stopPts.length * 45)
      const minMultiPlausible = Math.round(chainAirSum * 0.85)
      const maxMultiPlausible = Math.round(expectedLoop * 2.1 + 800)
      if (rawKm <= 0 || rawKm < minMultiPlausible || rawKm > maxMultiPlausible) {
        if (daysOrItinerarySum >= minMultiPlausible && daysOrItinerarySum <= maxMultiPlausible) {
          return daysOrItinerarySum
        }
        return expectedLoop
      }
      return Math.max(0, Math.round(rawKm))
    }
  }

  // 5. Geo sanity check between origin and single destination (fixes 1-way-only round trips, missing flight km)
  const { originText, destText } = extractEndpoints(trip)
  const destCoord = lookupPlaceCoords(destText) || lookupPlaceCoords(trip?.stateOrRegion) || lookupPlaceCoords(trip?.country)

  // Domestic standalone trip with NO origin city (e.g. "Kerala" planned directly in Quick Grid or AI Planner)
  if (!originText && destCoord?.isIndia) {
    const minRegional = daysLen >= 2 ? 110 : 40
    const maxRegional = Math.max(1650, daysLen * 380)
    if (rawKm < minRegional || rawKm > maxRegional) {
      if (daysOrItinerarySum >= minRegional && daysOrItinerarySum <= maxRegional) {
        return daysOrItinerarySum
      }
      return Math.min(950, Math.max(140, (daysLen || 4) * 105))
    }
    return Math.max(0, Math.round(rawKm))
  }

  const originCoord = lookupPlaceCoords(originText) || (destCoord ? KNOWN_PLACES.pune : null)

  if (originCoord && destCoord) {
    const airKm = Math.round(haversineKm(originCoord.lat, originCoord.lng, destCoord.lat, destCoord.lng))
    if (airKm >= 40) {
      const isDomesticOverland = Boolean(originCoord.isIndia && destCoord.isIndia)
      const isFlight = String(trip?.mode || '').toLowerCase() === 'flight' || !isDomesticOverland || airKm > 1800
      const oneWayRealistic = isFlight ? airKm + 40 : Math.round(airKm * 1.24)

      const routeBlob = String(trip?.routeSummary || trip?.route || '').toLowerCase()
      const origPrefix = originText.toLowerCase().split(',')[0].trim()
      const isExplicitRoundTrip = Boolean(
        origPrefix &&
          (routeBlob.endsWith(origPrefix) ||
            (routeBlob.match(new RegExp(origPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))?.length || 0) >= 2)
      )
      const isRoundTrip = isExplicitRoundTrip || (daysLen >= 2 && Boolean(originText))
      const expectedTotal = isRoundTrip
        ? oneWayRealistic * 2 + Math.max(1, daysLen - 2) * 35
        : oneWayRealistic

      const minPlausible = isRoundTrip
        ? Math.round(oneWayRealistic * 1.62)
        : Math.round(oneWayRealistic * (originText ? 0.72 : 0.45))
      const maxPlausible = Math.round(expectedTotal * 2.25 + 600)

      if (rawKm <= 0 || rawKm < minPlausible || rawKm > maxPlausible) {
        if (daysOrItinerarySum >= minPlausible && daysOrItinerarySum <= maxPlausible) {
          return daysOrItinerarySum
        }
        return Math.round(expectedTotal)
      }
    }
  }

  return Math.max(0, Math.round(rawKm))
}
