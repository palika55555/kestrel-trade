import {z} from 'zod';

export const customStrategySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(400),
  aiPrompt: z.string().max(2000).optional(),
  direction: z.enum(['BOTH', 'LONG_ONLY', 'SHORT_ONLY']),
  trendMode: z.enum(['NONE', 'HMA_SLOPE', 'EMA_CROSS', 'PRICE_VS_VWAP', 'STRUCTURE_HH_HL']),
  hmaPeriod: z.number().int().min(14).max(120),
  emaFast: z.number().int().min(3).max(50),
  emaSlow: z.number().int().min(8).max(120),
  adxMin: z.number().min(0).max(45),
  requireDiAlign: z.boolean(),
  antiSpikeAtrRatio: z.number().min(0).max(3.5),
  useLiquiditySweep: z.boolean(),
  sweepLookback: z.number().int().min(5).max(35),
  sweepRequireNoCloseBreak: z.boolean(),
  sweepRequireDiscountPremium: z.boolean(),
  useFvgReload: z.boolean(),
  fvgLegLookback: z.number().int().min(8).max(40),
  reloadMinPct: z.number().min(25).max(80),
  reloadMaxPct: z.number().min(40).max(95),
  useVwapPullback: z.boolean(),
  useEmaMomentum: z.boolean(),
  useRsiReversion: z.boolean(),
  rsiOversold: z.number().min(15).max(45),
  rsiOverbought: z.number().min(55).max(85),
  rsiBuyMax: z.number().min(50).max(95),
  rsiSellMin: z.number().min(5).max(50),
  useBollingerReversion: z.boolean(),
  bbPeriod: z.number().int().min(10).max(50),
  bbStdDev: z.number().min(1.2).max(3.2),
  useDonchianBreakout: z.boolean(),
  breakoutLookback: z.number().int().min(5).max(45),
  usePocRetest: z.boolean().default(false),
  pocLookback: z.number().int().min(16).max(120).default(48),
  requireCandleReclaim: z.boolean(),
  useAtasFlow: z.boolean().default(false),
  atasMode: z.enum(['CONFLUENCE', 'STRICT', 'TRIGGER']).default('CONFLUENCE'),
  atasMinPressurePct: z.number().min(50).max(75).default(56),
  useDomWalls: z.boolean().default(false),
  useLivePocVaLevels: z.boolean().default(false),
  slMode: z.enum(['ATR', 'FIXED']),
  slAtrMult: z.number().min(0.6).max(4.0),
  slMinDollars: z.number().min(2).max(40),
  slMaxDollars: z.number().min(4).max(80),
  fixedSlDollars: z.number().min(2).max(80),
  rrRatio: z.number().min(0.8).max(5.0),
  baseConfidence: z.number().int().min(45).max(92),
  updatedAt: z.number().optional(),
});

// Bounds are deliberately wider than the UI inputs so values tuned by the bot's
// auto-learn loop still round-trip, while absurd or malicious payloads are rejected.
export const botConfigUpdateSchema = z
  .object({
    enabled: z.boolean(),
    autoLearnEnabled: z.boolean(),
    useOrderFlowConfluence: z.boolean(),
    useMtfConfluence: z.boolean(),
    useMacroConfluence: z.boolean(),
    useSessionSpreadGuard: z.boolean(),
    useNewsGuard: z.boolean(),
    useKillzonesOnly: z.boolean(),
    useAtrRiskScaling: z.boolean(),
    riskPerTradePct: z.number().min(0).max(10),
    antiTiltCooldownMinutes: z.number().min(0).max(1440),
    staleTradeMinutes: z.number().min(0).max(1440),
    newsPauseMinutesBefore: z.number().int().min(0).max(240),
    newsPauseMinutesAfter: z.number().int().min(0).max(240),
    maxSpreadDollars: z.number().min(0).max(50),
    autoBreakEvenEnabled: z.boolean(),
    partialTpEnabled: z.boolean(),
    strategy: z.enum([
      'KESTREL_APEX',
      'SMART_ENSEMBLE',
      'ORB_VWAP',
      'LIQUIDITY_SWEEP_SMC',
      'ORDERFLOW_LIQUIDITY',
      'EMA_MOMENTUM',
      'BOLLINGER_REVERSION',
      'CUSTOM_AI',
    ]),
    lotSize: z.number().min(0.01).max(10),
    leverage: z.number().min(1).max(500),
    stopLossDollars: z.number().min(0.1).max(500),
    takeProfitDollars: z.number().min(0.1).max(1000),
    trailingStopDollars: z.number().min(0).max(200).nullable(),
    maxConcurrentPositions: z.number().int().min(1).max(10),
    cooldownSeconds: z.number().min(0).max(86_400),
    maxDailyLossDollars: z.number().min(1).max(1_000_000),
    minConfidence: z.number().min(0).max(100),
    customStrategy: customStrategySchema.optional(),
  })
  .partial();

export type BotConfigUpdate = z.infer<typeof botConfigUpdateSchema>;

export const aiStrategyRequestSchema = z.object({
  prompt: z.string().trim().min(4, 'Describe what the bot should watch and do').max(2000),
  preferredTimeframe: z.enum(['5m', '15m', '1H', '4H']).optional(),
  focusModules: z.array(z.string().trim().max(40)).max(12).optional(),
  currentSpec: customStrategySchema.partial().optional(),
});

export type AiStrategyRequest = z.infer<typeof aiStrategyRequestSchema>;

export const closePositionSchema = z.object({
  fraction: z.number().gt(0).max(1).default(1),
});

export const positionRiskSchema = z.object({
  stopLoss: z.number().positive().nullable().default(null),
  takeProfit: z.number().positive().nullable().default(null),
});

export const brokerModeSchema = z.object({
  routingArmed: z.boolean(),
});

export const calendarQuerySchema = z.object({
  before: z.coerce.number().int().min(0).max(240).catch(15),
  after: z.coerce.number().int().min(0).max(240).catch(15),
});

export interface ValidationFailure {
  error: string;
  details: string[];
}

export type ParseResult<T> = {ok: true; data: T} | {ok: false; failure: ValidationFailure};

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): ParseResult<z.output<S>> {
  const result = schema.safeParse(input ?? {});
  if (result.success) return {ok: true, data: result.data};
  return {
    ok: false,
    failure: {
      error: 'Invalid request body',
      details: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    },
  };
}
