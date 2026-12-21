import thresholds from "../../config/thresholds.json";

export interface ThresholdConfig {
  demandGrowthMin: number;
  effBrandsOpenMin: number;
  minAnswersPerWeek: number;
  minTrendWeeks: number;
  levelWeeks: number;
  trendWindowWeeks: number;
  topK: number;
  newEntrantLookbackWeeks: number;
  bootstrapIterations: number;
  bootstrapSeed: number;
  ciLevel: number;
  weightedDefault: boolean;
}

export function loadThresholds(): ThresholdConfig {
  const { $comment: _c, ...rest } = thresholds as ThresholdConfig & { $comment?: string };
  const out = { ...rest } as ThresholdConfig;
  if (process.env.BOOTSTRAP_ITERATIONS) out.bootstrapIterations = Number(process.env.BOOTSTRAP_ITERATIONS);
  if (process.env.BOOTSTRAP_SEED) out.bootstrapSeed = Number(process.env.BOOTSTRAP_SEED);
  return out;
}
