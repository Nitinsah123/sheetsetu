import { ReliefCategory, ScoreBreakdown, UrgencyLevel } from '../types/relief';

export const INDIAN_STATES_AND_UTS: string[] = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi (NCT)',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
];

export const CUSTOM_STATE_OPTION = '__CUSTOM__';

export interface WinterPreset {
  label: string;
  state: string;
  district: string;
  category: ReliefCategory;
  urgency: UrgencyLevel;
  strandedCount: number;
  tempC: number;
  coordinates: string;
  notes: string;
}

export const WINTER_PRESETS: WinterPreset[] = [
  {
    label: 'Munsiyari (UK)',
    state: 'Uttarakhand',
    district: 'Munsiyari, Pithoragarh',
    category: 'Medical',
    urgency: 'Critical',
    strandedCount: 16,
    tempC: -9,
    coordinates: '30.0681, 80.2370',
    notes: 'Snowdrift cut off mountain clinic; urgent trauma kits & oxygen concentrator fuel.',
  },
  {
    label: 'Kaza / Spiti (HP)',
    state: 'Himachal Pradesh',
    district: 'Kaza, Lahaul & Spiti',
    category: 'Fuel',
    urgency: 'Critical',
    strandedCount: 28,
    tempC: -18,
    coordinates: '32.2276, 78.0706',
    notes: 'NH-505 frozen shut; shelter solar batteries depleted, kerosene & generator diesel needed.',
  },
  {
    label: 'Lachung (SK)',
    state: 'Sikkim',
    district: 'Lachung, Mangan',
    category: 'Blankets',
    urgency: 'High',
    strandedCount: 24,
    tempC: -4,
    coordinates: '27.6891, 88.7430',
    notes: 'Dense fog and bridge washout isolated valley tourists; thermal blankets & sleeping bags needed.',
  },
  {
    label: 'Kupwara (J&K)',
    state: 'Jammu and Kashmir',
    district: 'Machil Sector, Kupwara',
    category: 'Ration',
    urgency: 'High',
    strandedCount: 40,
    tempC: -7,
    coordinates: '34.6584, 74.3821',
    notes: 'Z-Gali pass snowbound for 72h; high-altitude community depot requires atta, dal, and infant formula.',
  },
];

export const HUB_OPTIONS: string[] = [
  'Hub-Alpha',
  'Hub-Beta',
  'Hub-Haldwani-UK',
  'Hub-Kullu-HP',
  'Hub-Leh-LA',
  'Hub-Tezpur-AR',
];

export function calculatePriorityScore(
  category: ReliefCategory,
  urgency: UrgencyLevel,
  strandedCount: number,
  tempC: number
): { priorityScore: number; scoreBreakdown: ScoreBreakdown } {
  const medicalBonus = category === 'Medical' ? 40 : 0;
  const urgencyWeight = urgency === 'Critical' ? 3 : urgency === 'High' ? 2 : 1;
  const urgencyPoints = urgencyWeight * 25;
  const strandedPoints = Math.max(0, strandedCount) * 2;
  const coldPoints = Math.max(0, (10 - tempC) * 4);
  const priorityScore = Number(
    (medicalBonus + urgencyPoints + strandedPoints + coldPoints).toFixed(2)
  );

  return {
    priorityScore,
    scoreBreakdown: {
      medicalBonus,
      urgencyPoints,
      strandedPoints,
      coldPoints,
    },
  };
}
