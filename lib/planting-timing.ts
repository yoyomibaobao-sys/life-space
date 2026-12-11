// First-pass comparison of estimated air-temperature bands against reviewed guide data.
// This is not a soil-temperature, frost, yield or survival prediction.
export const temperatureBands = [
  'below_0', '0_5', '5_10', '10_15', '15_20', '20_25', '25_30', '30_35', '35_plus',
] as const;
export type TemperatureBand = typeof temperatureBands[number];
export type Range = { min: number; max: number };
export type TimingGuide = {
  reviewed: boolean;
  mode: 'seasonal' | 'perennial_establishment';
  method: 'seed' | 'transplant' | 'vegetative';
  growth: Range;
  stopLow: number;
  stopHigh: number;
  firstHarvestDays?: Range;
  establishmentDays?: Range;
};
export type PhaseAssessment = 'favorable' | 'marginal' | 'growth_limited' | 'unknown';
const bounds: Record<TemperatureBand, readonly [number, number]> = {
  below_0: [-Infinity, 0], '0_5': [0,5], '5_10': [5,10], '10_15': [10,15],
  '15_20': [15,20], '20_25': [20,25], '25_30': [25,30], '30_35': [30,35], '35_plus': [35,Infinity],
};
const validRange = (r?: Range): r is Range => !!r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.min <= r.max;
const validDays = (r?: Range): r is Range => validRange(r) && r.min > 0;
function assess(band: TemperatureBand, guide: TimingGuide): PhaseAssessment {
  const b = bounds[band];
  if (!b) return 'unknown';
  const [lo, hi] = b;
  if (hi < guide.stopLow || lo > guide.stopHigh) return 'growth_limited';
  if (lo >= guide.growth.min && hi <= guide.growth.max) return 'favorable';
  return 'marginal';
}
export function assessPlantingTiming(guide: TimingGuide | null, bands: readonly [TemperatureBand, TemperatureBand, TemperatureBand]) {
  const valid = !!guide && guide.reviewed && validRange(guide.growth) &&
    Number.isFinite(guide.stopLow) && Number.isFinite(guide.stopHigh) &&
    guide.stopLow <= guide.growth.min && guide.stopHigh >= guide.growth.max &&
    bands.every(b => temperatureBands.includes(b));
  const duration = guide?.mode === 'seasonal' ? guide.firstHarvestDays : guide?.establishmentDays;
  if (!valid || !guide || !validDays(duration)) return { status: 'insufficient' as const, phases: [] as PhaseAssessment[], midpointDays: null, finalDays: null, cautions: ['missing_reviewed_guide_data'] };
  const phases = bands.map(b => assess(b, guide));
  const relevant = guide.mode === 'seasonal' ? phases : phases.slice(0,2);
  const status = relevant.includes('growth_limited') ? 'defer' : phases.every(x => x === 'favorable') && guide.mode === 'seasonal' ? 'preliminary_favorable' : 'conditional';
  const cautions = ['air_band_not_extreme_temperature', 'duration_depends_on_conditions'];
  if (guide.method === 'seed') cautions.push('confirm_seedbed_soil_temperature');
  if (guide.method === 'vegetative') cautions.push('confirm_root_zone_temperature');
  if (guide.mode === 'perennial_establishment') cautions.push('establishment_not_harvest', 'dormancy_does_not_establish_survival');
  return { status, phases, midpointDays: { min: Math.ceil(duration.min/2), max: Math.ceil(duration.max/2) }, finalDays: duration, cautions };
}
