import type {
  Candle,
  CustomAiStrategyConfig,
  CustomStrategyAtasMode,
  CustomStrategyDirection,
  CustomStrategySlMode,
  CustomStrategyTrendMode,
} from '../types/trading';

export interface CustomLiveFlowContext {
  buyPressurePct?: number;
  sellPressurePct?: number;
  bookImbalancePct?: number;
  stackedImbalance?: 'BULLISH_STACK' | 'BEARISH_STACK' | 'NONE';
  absorptionSignal?: 'BULLISH_ABSORPTION' | 'BEARISH_ABSORPTION' | 'NONE';
  cvdDivergence?: 'BULLISH' | 'BEARISH' | 'NONE';
  pocPrice?: number;
  vahPrice?: number;
  valPrice?: number;
  l2Top5BidPct?: number;
  l2FullBidPct?: number;
  l2MicroTiltDollars?: number;
  l2WallVelocity?:
    | 'STACKING_BIDS'
    | 'STACKING_ASKS'
    | 'PULLING_BIDS'
    | 'PULLING_ASKS'
    | 'BALANCED';
  paxgBuyPct?: number;
}

export interface CustomStrategyEvalResult {
  action: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  reason: string;
  matchedRules: string[];
  atr14: number;
  adx14: number;
  rsi14: number;
  vwap: number;
  slDollars: number;
  tpDollars: number;
}

export const DEFAULT_CUSTOM_STRATEGY: CustomAiStrategyConfig = {
  name: 'Kestrel Custom Gold Sweep + VWAP',
  description:
    'Sleduje trend cez HMA(55) + ADX(14), hľadá likviditný sweep alebo VWAP pullback a vstupuje po reclaim sviečke s 2.0R risk manažmentom.',
  aiPrompt: '',
  direction: 'BOTH',
  trendMode: 'HMA_SLOPE',
  hmaPeriod: 55,
  emaFast: 9,
  emaSlow: 21,
  adxMin: 16,
  requireDiAlign: true,
  antiSpikeAtrRatio: 1.8,
  useLiquiditySweep: true,
  sweepLookback: 12,
  sweepRequireNoCloseBreak: true,
  sweepRequireDiscountPremium: true,
  useFvgReload: false,
  fvgLegLookback: 18,
  reloadMinPct: 50,
  reloadMaxPct: 85,
  useVwapPullback: true,
  useEmaMomentum: false,
  useRsiReversion: false,
  rsiOversold: 32,
  rsiOverbought: 68,
  rsiBuyMax: 70,
  rsiSellMin: 30,
  useBollingerReversion: false,
  bbPeriod: 20,
  bbStdDev: 2.0,
  useDonchianBreakout: false,
  breakoutLookback: 16,
  usePocRetest: false,
  pocLookback: 48,
  requireCandleReclaim: true,
  useAtasFlow: false,
  atasMode: 'CONFLUENCE',
  atasMinPressurePct: 56,
  useDomWalls: false,
  useLivePocVaLevels: false,
  slMode: 'ATR',
  slAtrMult: 1.5,
  slMinDollars: 6.0,
  slMaxDollars: 24.0,
  fixedSlDollars: 10.0,
  rrRatio: 2.0,
  baseConfidence: 76,
};

export interface CustomStrategyPresetItem {
  id: string;
  label: string;
  tagline: string;
  spec: CustomAiStrategyConfig;
}

export const CUSTOM_STRATEGY_PRESETS: CustomStrategyPresetItem[] = [
  {
    id: 'preset-atas-poc-dom',
    label: 'ATAS Footprint + POC & DOM Sniper',
    tagline: 'Živý ATAS Stacked Imbalance / Absorpcia + Live VAH/VAL/POC + DOM L2 steny · 2.0R',
    spec: {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'ATAS Footprint + POC & DOM Sniper',
      description:
        'Kombinuje živý ATAS Footprint (Stacked Imbalance, Absorpcia, CVD divergencia), živé VAH/VAL/POC hladiny a DOM Level 2 likviditné steny s trend filtrom.',
      trendMode: 'PRICE_VS_VWAP',
      adxMin: 14,
      requireDiAlign: false,
      useLiquiditySweep: false,
      useVwapPullback: true,
      usePocRetest: true,
      pocLookback: 48,
      useAtasFlow: true,
      atasMode: 'CONFLUENCE',
      atasMinPressurePct: 56,
      useDomWalls: true,
      useLivePocVaLevels: true,
      requireCandleReclaim: true,
      slAtrMult: 1.45,
      rrRatio: 2.0,
      baseConfidence: 78,
    },
  },
  {
    id: 'preset-poc-hh-hl',
    label: 'HH/HL + POC Retest Sniper',
    tagline: 'Higher High/Lower Low štruktúra + Volume Profile POC retest & odraz · 2.0R',
    spec: {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'HH/HL + POC Retest Sniper',
      description:
        'Identifikuje štruktúru trhu (HH/HL pre long, LH/LL pre short), vypočíta Volume Profile POC a čaká na retest POC úrovne s odmietnutím prierazu.',
      trendMode: 'STRUCTURE_HH_HL',
      adxMin: 12,
      requireDiAlign: false,
      useLiquiditySweep: false,
      useVwapPullback: false,
      usePocRetest: true,
      pocLookback: 48,
      requireCandleReclaim: true,
      slAtrMult: 1.45,
      rrRatio: 2.0,
      baseConfidence: 77,
    },
  },
  {
    id: 'preset-cls-vwap',
    label: 'Liquidity Sweep + VWAP Trend',
    tagline: 'HMA(55) trend · Stop-hunt wick sweep + VWAP pullback · 2.0R',
    spec: DEFAULT_CUSTOM_STRATEGY,
  },
  {
    id: 'preset-fvg-sniper',
    label: 'Smart Money FVG + 61.8% Reload',
    tagline: 'Impulse leg FVG + 62–82% retracement + OB reclaim · 2.2R',
    spec: {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'SMC FVG + Deep Reload Sniper',
      description:
        'Vyhľadáva impulzné nohy s Fair Value Gap a vstupuje po návrate do 60–82% zóny so silnou trendovou konfluenciou.',
      trendMode: 'HMA_SLOPE',
      adxMin: 18,
      useLiquiditySweep: true,
      useFvgReload: true,
      fvgLegLookback: 18,
      reloadMinPct: 58,
      reloadMaxPct: 84,
      useVwapPullback: false,
      rrRatio: 2.2,
      slAtrMult: 1.6,
      baseConfidence: 79,
    },
  },
  {
    id: 'preset-ema-vwap-flow',
    label: 'EMA 9/21 + VWAP Pullback Rider',
    tagline: 'EMA cross & trend continuation na 5m/15m/1H · 1.9R',
    spec: {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'EMA 9/21 + VWAP Pullback Rider',
      description:
        'Sleduje smer EMA 9/21 a VWAP, vstupuje pri návrate k VWAP alebo pri krížení EMA s filtrom RSI 30–70.',
      trendMode: 'EMA_CROSS',
      emaFast: 9,
      emaSlow: 21,
      adxMin: 15,
      requireDiAlign: false,
      useLiquiditySweep: false,
      useVwapPullback: true,
      useEmaMomentum: true,
      rsiBuyMax: 72,
      rsiSellMin: 28,
      rrRatio: 1.9,
      slAtrMult: 1.4,
      baseConfidence: 74,
    },
  },
  {
    id: 'preset-bb-rsi-meanrev',
    label: 'Bollinger + RSI Mean Reversion',
    tagline: 'Proti-extrémny návrat pri dotyku BB(20, 2.0) a RSI extrémoch · 1.6R',
    spec: {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'Bollinger + RSI Reversion',
      description:
        'Sleduje prepálené pohyby mimo Bollinger Bands s extrémnym RSI (<=34 / >=66) a obracia po prvej potvrdzovacej sviečke.',
      trendMode: 'NONE',
      adxMin: 0,
      requireDiAlign: false,
      antiSpikeAtrRatio: 2.1,
      useLiquiditySweep: false,
      useVwapPullback: false,
      useRsiReversion: true,
      useBollingerReversion: true,
      rsiOversold: 34,
      rsiOverbought: 66,
      bbPeriod: 20,
      bbStdDev: 2.0,
      requireCandleReclaim: false,
      slAtrMult: 1.35,
      rrRatio: 1.6,
      baseConfidence: 75,
    },
  },
  {
    id: 'preset-donchian-breakout',
    label: 'London/NY Range Breakout',
    tagline: 'Donchian(16) breakout + VWAP filter + ADX trend · 2.3R',
    spec: {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'Gold Range Breakout + VWAP',
      description:
        'Prieraz 16-sviečkového maxima/minima v smere VWAP trendu s ADX potvrdením a cieľom 2.3R.',
      trendMode: 'PRICE_VS_VWAP',
      adxMin: 17,
      requireDiAlign: true,
      useLiquiditySweep: false,
      useVwapPullback: false,
      useDonchianBreakout: true,
      breakoutLookback: 16,
      requireCandleReclaim: false,
      slAtrMult: 1.5,
      rrRatio: 2.3,
      baseConfidence: 75,
    },
  },
];

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const VALID_DIRS: CustomStrategyDirection[] = ['BOTH', 'LONG_ONLY', 'SHORT_ONLY'];
const VALID_TRENDS: CustomStrategyTrendMode[] = [
  'NONE',
  'HMA_SLOPE',
  'EMA_CROSS',
  'PRICE_VS_VWAP',
  'STRUCTURE_HH_HL',
];
const VALID_SL_MODES: CustomStrategySlMode[] = ['ATR', 'FIXED'];
const VALID_ATAS_MODES: CustomStrategyAtasMode[] = ['CONFLUENCE', 'STRICT', 'TRIGGER'];

export function normalizeCustomStrategy(
  input?: Partial<CustomAiStrategyConfig> | null,
): CustomAiStrategyConfig {
  const base = DEFAULT_CUSTOM_STRATEGY;
  const src = input ?? {};
  const emaFast = Math.round(clamp(Number(src.emaFast ?? base.emaFast), 3, 50, base.emaFast));
  const emaSlow = Math.max(
    emaFast + 2,
    Math.round(clamp(Number(src.emaSlow ?? base.emaSlow), 8, 120, base.emaSlow)),
  );
  const reloadMinPct = Math.round(
    clamp(Number(src.reloadMinPct ?? base.reloadMinPct), 25, 80, base.reloadMinPct),
  );
  const reloadMaxPct = Math.max(
    reloadMinPct + 5,
    Math.round(clamp(Number(src.reloadMaxPct ?? base.reloadMaxPct), 40, 95, base.reloadMaxPct)),
  );
  const slMinDollars = round2(clamp(Number(src.slMinDollars ?? base.slMinDollars), 2, 40, base.slMinDollars));
  const slMaxDollars = Math.max(
    slMinDollars,
    round2(clamp(Number(src.slMaxDollars ?? base.slMaxDollars), 4, 80, base.slMaxDollars)),
  );

  const normalized: CustomAiStrategyConfig = {
    name:
      typeof src.name === 'string' && src.name.trim().length > 0
        ? src.name.trim().slice(0, 80)
        : base.name,
    description:
      typeof src.description === 'string' && src.description.trim().length > 0
        ? src.description.trim().slice(0, 400)
        : base.description,
    aiPrompt: typeof src.aiPrompt === 'string' ? src.aiPrompt.slice(0, 2000) : '',
    direction: VALID_DIRS.includes(src.direction as CustomStrategyDirection)
      ? (src.direction as CustomStrategyDirection)
      : base.direction,
    trendMode: VALID_TRENDS.includes(src.trendMode as CustomStrategyTrendMode)
      ? (src.trendMode as CustomStrategyTrendMode)
      : base.trendMode,
    hmaPeriod: Math.round(clamp(Number(src.hmaPeriod ?? base.hmaPeriod), 14, 120, base.hmaPeriod)),
    emaFast,
    emaSlow,
    adxMin: Math.round(clamp(Number(src.adxMin ?? base.adxMin), 0, 45, base.adxMin)),
    requireDiAlign: typeof src.requireDiAlign === 'boolean' ? src.requireDiAlign : base.requireDiAlign,
    antiSpikeAtrRatio: round2(
      clamp(Number(src.antiSpikeAtrRatio ?? base.antiSpikeAtrRatio), 0, 3.5, base.antiSpikeAtrRatio),
    ),
    useLiquiditySweep:
      typeof src.useLiquiditySweep === 'boolean' ? src.useLiquiditySweep : base.useLiquiditySweep,
    sweepLookback: Math.round(
      clamp(Number(src.sweepLookback ?? base.sweepLookback), 5, 35, base.sweepLookback),
    ),
    sweepRequireNoCloseBreak:
      typeof src.sweepRequireNoCloseBreak === 'boolean'
        ? src.sweepRequireNoCloseBreak
        : base.sweepRequireNoCloseBreak,
    sweepRequireDiscountPremium:
      typeof src.sweepRequireDiscountPremium === 'boolean'
        ? src.sweepRequireDiscountPremium
        : base.sweepRequireDiscountPremium,
    useFvgReload: typeof src.useFvgReload === 'boolean' ? src.useFvgReload : base.useFvgReload,
    fvgLegLookback: Math.round(
      clamp(Number(src.fvgLegLookback ?? base.fvgLegLookback), 8, 40, base.fvgLegLookback),
    ),
    reloadMinPct,
    reloadMaxPct,
    useVwapPullback:
      typeof src.useVwapPullback === 'boolean' ? src.useVwapPullback : base.useVwapPullback,
    useEmaMomentum:
      typeof src.useEmaMomentum === 'boolean' ? src.useEmaMomentum : base.useEmaMomentum,
    useRsiReversion:
      typeof src.useRsiReversion === 'boolean' ? src.useRsiReversion : base.useRsiReversion,
    rsiOversold: Math.round(clamp(Number(src.rsiOversold ?? base.rsiOversold), 15, 45, base.rsiOversold)),
    rsiOverbought: Math.round(
      clamp(Number(src.rsiOverbought ?? base.rsiOverbought), 55, 85, base.rsiOverbought),
    ),
    rsiBuyMax: Math.round(clamp(Number(src.rsiBuyMax ?? base.rsiBuyMax), 50, 95, base.rsiBuyMax)),
    rsiSellMin: Math.round(clamp(Number(src.rsiSellMin ?? base.rsiSellMin), 5, 50, base.rsiSellMin)),
    useBollingerReversion:
      typeof src.useBollingerReversion === 'boolean'
        ? src.useBollingerReversion
        : base.useBollingerReversion,
    bbPeriod: Math.round(clamp(Number(src.bbPeriod ?? base.bbPeriod), 10, 50, base.bbPeriod)),
    bbStdDev: round2(clamp(Number(src.bbStdDev ?? base.bbStdDev), 1.2, 3.2, base.bbStdDev)),
    useDonchianBreakout:
      typeof src.useDonchianBreakout === 'boolean'
        ? src.useDonchianBreakout
        : base.useDonchianBreakout,
    breakoutLookback: Math.round(
      clamp(Number(src.breakoutLookback ?? base.breakoutLookback), 5, 45, base.breakoutLookback),
    ),
    usePocRetest:
      typeof src.usePocRetest === 'boolean' ? src.usePocRetest : base.usePocRetest,
    pocLookback: Math.round(
      clamp(Number(src.pocLookback ?? base.pocLookback), 16, 120, base.pocLookback),
    ),
    requireCandleReclaim:
      typeof src.requireCandleReclaim === 'boolean'
        ? src.requireCandleReclaim
        : base.requireCandleReclaim,
    useAtasFlow:
      typeof src.useAtasFlow === 'boolean' ? src.useAtasFlow : base.useAtasFlow,
    atasMode: VALID_ATAS_MODES.includes(src.atasMode as CustomStrategyAtasMode)
      ? (src.atasMode as CustomStrategyAtasMode)
      : base.atasMode,
    atasMinPressurePct: Math.round(
      clamp(Number(src.atasMinPressurePct ?? base.atasMinPressurePct), 50, 75, base.atasMinPressurePct),
    ),
    useDomWalls:
      typeof src.useDomWalls === 'boolean' ? src.useDomWalls : base.useDomWalls,
    useLivePocVaLevels:
      typeof src.useLivePocVaLevels === 'boolean'
        ? src.useLivePocVaLevels
        : base.useLivePocVaLevels,
    slMode: VALID_SL_MODES.includes(src.slMode as CustomStrategySlMode)
      ? (src.slMode as CustomStrategySlMode)
      : base.slMode,
    slAtrMult: round2(clamp(Number(src.slAtrMult ?? base.slAtrMult), 0.6, 4.0, base.slAtrMult)),
    slMinDollars,
    slMaxDollars,
    fixedSlDollars: round2(
      clamp(Number(src.fixedSlDollars ?? base.fixedSlDollars), 2, 80, base.fixedSlDollars),
    ),
    rrRatio: round2(clamp(Number(src.rrRatio ?? base.rrRatio), 0.8, 5.0, base.rrRatio)),
    baseConfidence: Math.round(
      clamp(Number(src.baseConfidence ?? base.baseConfidence), 45, 92, base.baseConfidence),
    ),
    updatedAt: typeof src.updatedAt === 'number' ? src.updatedAt : undefined,
  };

  // Guarantee at least one entry rule is active so a user config never silently disables all triggers
  if (
    !normalized.useLiquiditySweep &&
    !normalized.useFvgReload &&
    !normalized.useVwapPullback &&
    !normalized.useEmaMomentum &&
    !normalized.useRsiReversion &&
    !normalized.useBollingerReversion &&
    !normalized.useDonchianBreakout &&
    !normalized.usePocRetest &&
    !(normalized.useAtasFlow && normalized.atasMode === 'TRIGGER')
  ) {
    normalized.useEmaMomentum = true;
  }

  return normalized;
}

function computeEmaSeries(values: readonly number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length);
  let prev = values[0];
  out[0] = prev;
  for (let i = 1; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function computeWmaSeries(values: readonly number[], period: number): number[] {
  const n = values.length;
  if (n === 0) return [];
  const p = Math.max(1, Math.round(period));
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - p + 1);
    let num = 0;
    let den = 0;
    for (let j = start; j <= i; j++) {
      const w = j - start + 1;
      num += values[j] * w;
      den += w;
    }
    out[i] = den > 0 ? num / den : values[i];
  }
  return out;
}

function computeHmaSeries(values: readonly number[], period: number): number[] {
  if (values.length === 0) return [];
  const half = computeWmaSeries(values, Math.max(2, Math.floor(period / 2)));
  const full = computeWmaSeries(values, period);
  const diff = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    diff[i] = 2 * half[i] - full[i];
  }
  return computeWmaSeries(diff, Math.max(2, Math.round(Math.sqrt(period))));
}

function computeAtrSeries(candles: readonly Candle[], period: number): number[] {
  const n = candles.length;
  if (n === 0) return [];
  const tr = new Array<number>(n);
  tr[0] = Math.max(0.01, candles[0].high - candles[0].low);
  for (let i = 1; i < n; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  const out = new Array<number>(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += tr[i];
    if (i >= period) sum -= tr[i - period];
    out[i] = sum / Math.min(i + 1, period);
  }
  return out;
}

function computeAdx(
  candles: readonly Candle[],
  period = 14,
): {adx: number[]; pdi: number[]; mdi: number[]} {
  const n = candles.length;
  if (n === 0) return {adx: [], pdi: [], mdi: []};
  const plusDm = new Array<number>(n).fill(0);
  const minusDm = new Array<number>(n).fill(0);
  const tr = new Array<number>(n);
  tr[0] = Math.max(0.01, candles[0].high - candles[0].low);

  for (let i = 1; i < n; i++) {
    const up = candles[i].high - candles[i - 1].high;
    const dn = candles[i - 1].low - candles[i].low;
    plusDm[i] = up > dn && up > 0 ? up : 0;
    minusDm[i] = dn > up && dn > 0 ? dn : 0;
    const pc = candles[i - 1].close;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - pc),
      Math.abs(candles[i].low - pc),
    );
  }

  const sTr = computeEmaSeries(tr, period);
  const sPdm = computeEmaSeries(plusDm, period);
  const sMdm = computeEmaSeries(minusDm, period);
  const dx = new Array<number>(n).fill(0);
  const pdi = new Array<number>(n).fill(0);
  const mdi = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i++) {
    const denom = sTr[i] > 1e-6 ? sTr[i] : 1e-6;
    const pd = (100 * sPdm[i]) / denom;
    const md = (100 * sMdm[i]) / denom;
    pdi[i] = pd;
    mdi[i] = md;
    dx[i] = pd + md > 0 ? (100 * Math.abs(pd - md)) / (pd + md) : 0;
  }

  return {
    adx: computeEmaSeries(dx, period),
    pdi,
    mdi,
  };
}

function computeRsiLast(closes: readonly number[], period = 14): number {
  if (closes.length <= period) return 50;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeRollingVwap(candles: readonly Candle[], lookback = 40): number {
  const slice = candles.slice(-lookback);
  if (slice.length === 0) return 0;
  let cumPV = 0;
  let cumV = 0;
  for (const c of slice) {
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    cumPV += tp * vol;
    cumV += vol;
  }
  return cumV > 0 ? cumPV / cumV : slice[slice.length - 1].close;
}

function computeBollingerLast(
  closes: readonly number[],
  period: number,
  stdDevMult: number,
): {upper: number; mid: number; lower: number} {
  const slice = closes.slice(-period);
  if (slice.length === 0) return {upper: 0, mid: 0, lower: 0};
  const mid = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((a, b) => a + (b - mid) ** 2, 0) / slice.length;
  const std = Math.sqrt(variance);
  return {
    upper: mid + stdDevMult * std,
    mid,
    lower: mid - stdDevMult * std,
  };
}

function computeVolumeProfilePoc(
  candles: readonly Candle[],
  lookback: number,
  atr: number,
): number {
  const end = Math.max(0, candles.length - 1);
  const start = Math.max(0, end - lookback);
  const slice = candles.slice(start, end);
  if (slice.length === 0) return candles[candles.length - 1]?.close ?? 0;

  let lo = Infinity;
  let hi = -Infinity;
  for (const c of slice) {
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
  }
  const range = hi - lo;
  if (range <= 1e-6) return (hi + lo) / 2;

  const numBins = Math.min(32, Math.max(12, Math.round(range / Math.max(0.25, atr * 0.25))));
  const binSize = range / numBins;
  const bins = new Float64Array(numBins);

  for (const c of slice) {
    const vol = Math.max(1, c.volume || 1);
    const bLo = Math.max(0, Math.min(numBins - 1, Math.floor((c.low - lo) / binSize)));
    const bHi = Math.max(bLo, Math.min(numBins - 1, Math.floor((c.high - lo) / binSize)));
    const bClose = Math.max(0, Math.min(numBins - 1, Math.floor((c.close - lo) / binSize)));
    const span = bHi - bLo + 1;
    const perBin = (vol * 0.65) / span;
    for (let b = bLo; b <= bHi; b++) {
      bins[b] += perBin;
    }
    bins[bClose] += vol * 0.35;
  }

  let maxIdx = 0;
  for (let b = 1; b < numBins; b++) {
    if (bins[b] > bins[maxIdx]) maxIdx = b;
  }
  return lo + (maxIdx + 0.5) * binSize;
}

function detectMarketStructure(
  candles: readonly Candle[],
  lookback = 42,
  atr = 2.0,
): {bullish: boolean; bearish: boolean} {
  const start = Math.max(0, candles.length - lookback);
  const slice = candles.slice(start);
  if (slice.length < 10) return {bullish: false, bearish: false};

  const minSwing = Math.max(1.2, atr * 1.5);
  const swingHighs: number[] = [];
  const swingLows: number[] = [];

  let mode: 0 | 1 | -1 = 0; // 1 = tracking high, -1 = tracking low
  let extHigh = slice[0].high;
  let extLow = slice[0].low;

  for (let idx = 1; idx < slice.length; idx++) {
    const h = slice[idx].high;
    const l = slice[idx].low;
    if (mode === 0) {
      if (h > extHigh) extHigh = h;
      if (l < extLow) extLow = l;
      if (extHigh - l >= minSwing) {
        swingHighs.push(extHigh);
        mode = -1;
        extLow = l;
      } else if (h - extLow >= minSwing) {
        swingLows.push(extLow);
        mode = 1;
        extHigh = h;
      }
    } else if (mode === 1) {
      if (h > extHigh) {
        extHigh = h;
      } else if (extHigh - l >= minSwing) {
        swingHighs.push(extHigh);
        mode = -1;
        extLow = l;
      }
    } else {
      if (l < extLow) {
        extLow = l;
      } else if (h - extLow >= minSwing) {
        swingLows.push(extLow);
        mode = 1;
        extHigh = h;
      }
    }
  }

  // Record ongoing live extreme if it already beats/extends past threshold meaningfully
  if (mode === 1 && extHigh - slice[slice.length - 1].low < minSwing) {
    swingHighs.push(extHigh);
  } else if (mode === -1 && slice[slice.length - 1].high - extLow < minSwing) {
    swingLows.push(extLow);
  }

  if (swingHighs.length >= 2 && swingLows.length >= 2) {
    const hPrev = swingHighs[swingHighs.length - 2];
    const hLast = swingHighs[swingHighs.length - 1];
    const lPrev = swingLows[swingLows.length - 2];
    const lLast = swingLows[swingLows.length - 1];
    return {
      bullish: hLast > hPrev && lLast > lPrev,
      bearish: hLast < hPrev && lLast < lPrev,
    };
  }

  const mid = Math.floor(slice.length / 2);
  const firstHalf = slice.slice(0, mid);
  const secondHalf = slice.slice(mid);
  const hi1 = Math.max(...firstHalf.map((c) => c.high));
  const lo1 = Math.min(...firstHalf.map((c) => c.low));
  const hi2 = Math.max(...secondHalf.map((c) => c.high));
  const lo2 = Math.min(...secondHalf.map((c) => c.low));
  return {
    bullish: hi2 > hi1 && lo2 > lo1,
    bearish: hi2 < hi1 && lo2 < lo1,
  };
}

function computeCandleAtasProxy(candles: readonly Candle[]): {
  buyPressurePct: number;
  sellPressurePct: number;
  stackedImbalance: 'BULLISH_STACK' | 'BEARISH_STACK' | 'NONE';
  absorptionSignal: 'BULLISH_ABSORPTION' | 'BEARISH_ABSORPTION' | 'NONE';
  cvdDivergence: 'BULLISH' | 'BEARISH' | 'NONE';
} {
  const recent = candles.slice(-6);
  if (recent.length < 3) {
    return {
      buyPressurePct: 50,
      sellPressurePct: 50,
      stackedImbalance: 'NONE',
      absorptionSignal: 'NONE',
      cvdDivergence: 'NONE',
    };
  }

  let avgVol = 0;
  for (const c of recent) avgVol += Math.max(1, c.volume || 1);
  avgVol /= recent.length;

  let buyVolSum = 0;
  let totalVolSum = 0;
  const barDeltas: number[] = [];
  for (const c of recent.slice(-3)) {
    const vol = Math.max(1, c.volume || 1);
    const span = Math.max(0.05, c.high - c.low);
    const ratio = clamp((c.close - c.low) / span, 0.08, 0.92, 0.5);
    buyVolSum += vol * ratio;
    totalVolSum += vol;
    barDeltas.push(vol * (ratio * 2 - 1));
  }

  const buyPressurePct = Math.round((buyVolSum / Math.max(1, totalVolSum)) * 100);
  const sellPressurePct = 100 - buyPressurePct;

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const lastVol = Math.max(1, last.volume || 1);
  const lastBody = Math.abs(last.close - last.open);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const span = Math.max(0.05, last.high - last.low);
  const closePos = (last.close - last.low) / span;

  let stackedImbalance: 'BULLISH_STACK' | 'BEARISH_STACK' | 'NONE' = 'NONE';
  if (barDeltas[1] > 0 && barDeltas[2] > 0 && buyPressurePct >= 62) {
    stackedImbalance = 'BULLISH_STACK';
  } else if (barDeltas[1] < 0 && barDeltas[2] < 0 && sellPressurePct >= 62) {
    stackedImbalance = 'BEARISH_STACK';
  }

  let absorptionSignal: 'BULLISH_ABSORPTION' | 'BEARISH_ABSORPTION' | 'NONE' = 'NONE';
  if (lowerWick >= lastBody * 1.25 && closePos >= 0.52 && lastVol >= avgVol * 1.15) {
    absorptionSignal = 'BULLISH_ABSORPTION';
  } else if (upperWick >= lastBody * 1.25 && closePos <= 0.48 && lastVol >= avgVol * 1.15) {
    absorptionSignal = 'BEARISH_ABSORPTION';
  }

  let cvdDivergence: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (last.low < prev.low && barDeltas[2] > barDeltas[1] && closePos > 0.5) {
    cvdDivergence = 'BULLISH';
  } else if (last.high > prev.high && barDeltas[2] < barDeltas[1] && closePos < 0.5) {
    cvdDivergence = 'BEARISH';
  }

  return {
    buyPressurePct,
    sellPressurePct,
    stackedImbalance,
    absorptionSignal,
    cvdDivergence,
  };
}

export function evaluateCustomStrategy(
  candles: readonly Candle[],
  rawSpec?: Partial<CustomAiStrategyConfig> | null,
  liveFlow?: CustomLiveFlowContext | null,
): CustomStrategyEvalResult {
  const spec = normalizeCustomStrategy(rawSpec);
  const minRequired = Math.max(30, spec.emaSlow + 4, spec.bbPeriod + 2);

  if (!candles || candles.length < minRequired) {
    const fallbackSl =
      spec.slMode === 'FIXED'
        ? spec.fixedSlDollars
        : clamp(2.5 * spec.slAtrMult, spec.slMinDollars, spec.slMaxDollars, 8);
    return {
      action: 'HOLD',
      confidence: 40,
      reason: `${spec.name}: warming up (needs >= ${minRequired} candles)`,
      matchedRules: [],
      atr14: 2.5,
      adx14: 0,
      rsi14: 50,
      vwap: candles?.[candles.length - 1]?.close ?? 0,
      slDollars: round2(fallbackSl),
      tpDollars: round2(fallbackSl * spec.rrRatio),
    };
  }

  const closes = candles.map((c) => c.close);
  const hmaArr = computeHmaSeries(closes, spec.hmaPeriod);
  const emaFastArr = computeEmaSeries(closes, spec.emaFast);
  const emaSlowArr = computeEmaSeries(closes, spec.emaSlow);
  const atr14Arr = computeAtrSeries(candles, 14);
  const atr50Arr = computeAtrSeries(candles, 50);
  const {adx, pdi, mdi} = computeAdx(candles, 14);
  const rsi14 = computeRsiLast(closes, 14);
  const vwap = computeRollingVwap(candles, 40);
  const bb = computeBollingerLast(closes, spec.bbPeriod, spec.bbStdDev);

  const i = candles.length - 1;
  const b = candles[i];
  const prev = candles[i - 1];
  const atr = Math.max(0.4, atr14Arr[i] || 2.5);
  const atr50 = Math.max(0.4, atr50Arr[i] || atr);
  const adxNow = adx[i] ?? 0;
  const pdiNow = pdi[i] ?? 0;
  const mdiNow = mdi[i] ?? 0;
  const emaF = emaFastArr[i];
  const emaFPrev = emaFastArr[i - 1];
  const emaS = emaSlowArr[i];
  const emaSPrev = emaSlowArr[i - 1];

  const slDollars =
    spec.slMode === 'FIXED'
      ? round2(spec.fixedSlDollars)
      : round2(clamp(atr * spec.slAtrMult, spec.slMinDollars, spec.slMaxDollars, 8));
  const tpDollars = round2(slDollars * spec.rrRatio);

  if (spec.antiSpikeAtrRatio > 1 && atr > atr50 * spec.antiSpikeAtrRatio) {
    return {
      action: 'HOLD',
      confidence: 40,
      reason: `${spec.name}: Volatility Spike Guard (ATR ${atr.toFixed(1)} > ${spec.antiSpikeAtrRatio.toFixed(2)}× base ${atr50.toFixed(1)})`,
      matchedRules: [],
      atr14: round2(atr),
      adx14: round2(adxNow),
      rsi14: Number(rsi14.toFixed(1)),
      vwap: round2(vwap),
      slDollars,
      tpDollars,
    };
  }

  let allowBull = spec.direction !== 'SHORT_ONLY';
  let allowBear = spec.direction !== 'LONG_ONLY';

  if (spec.adxMin > 0 && adxNow < spec.adxMin) {
    allowBull = false;
    allowBear = false;
  }

  if (spec.requireDiAlign) {
    if (pdiNow <= mdiNow) allowBull = false;
    if (mdiNow <= pdiNow) allowBear = false;
  }

  if (spec.trendMode === 'HMA_SLOPE') {
    if (!(hmaArr[i] > hmaArr[i - 1])) allowBull = false;
    if (!(hmaArr[i] < hmaArr[i - 1])) allowBear = false;
  } else if (spec.trendMode === 'EMA_CROSS') {
    if (!(emaF > emaS)) allowBull = false;
    if (!(emaF < emaS)) allowBear = false;
  } else if (spec.trendMode === 'PRICE_VS_VWAP') {
    if (!(b.close >= vwap)) allowBull = false;
    if (!(b.close <= vwap)) allowBear = false;
  } else if (spec.trendMode === 'STRUCTURE_HH_HL') {
    const struct = detectMarketStructure(candles, Math.max(36, spec.pocLookback), atr);
    if (!struct.bullish) allowBull = false;
    if (!struct.bearish) allowBear = false;
  }

  const buyRules: string[] = [];
  const sellRules: string[] = [];

  const bullCandleOk = !spec.requireCandleReclaim || (b.close > b.open && b.close >= prev.close);
  const bearCandleOk = !spec.requireCandleReclaim || (b.close < b.open && b.close <= prev.close);

  // 24-bar dealing range for Discount/Premium equilibrium
  const rangeStart = Math.max(0, i - 24);
  let dealingHi = -Infinity;
  let dealingLo = Infinity;
  for (let k = rangeStart; k < i; k++) {
    if (candles[k].high > dealingHi) dealingHi = candles[k].high;
    if (candles[k].low < dealingLo) dealingLo = candles[k].low;
  }
  const dealingMid = (dealingHi + dealingLo) / 2;

  // Rule 1: Liquidity Sweep
  if (spec.useLiquiditySweep) {
    const lbStart = Math.max(0, i - spec.sweepLookback);
    if (i - 1 - lbStart >= 4) {
      let rLo = Infinity;
      let rHi = -Infinity;
      for (let k = lbStart; k < i - 1; k++) {
        if (candles[k].low < rLo) rLo = candles[k].low;
        if (candles[k].high > rHi) rHi = candles[k].high;
      }

      const bullSweep1 = b.low < rLo && b.close > rLo && b.close > b.open;
      const bullSweep2 = prev.low < rLo && b.close > rLo && b.close > prev.high && b.close > b.open;
      const noCloseBelow = !spec.sweepRequireNoCloseBreak || prev.close >= rLo;
      const inDiscount = !spec.sweepRequireDiscountPremium || b.close <= dealingMid + atr * 0.45;
      if (
        allowBull &&
        (bullSweep1 || bullSweep2) &&
        noCloseBelow &&
        inDiscount &&
        rsi14 <= spec.rsiBuyMax
      ) {
        buyRules.push(`Liquidity Sweep < ${rLo.toFixed(2)}`);
      }

      const bearSweep1 = b.high > rHi && b.close < rHi && b.close < b.open;
      const bearSweep2 = prev.high > rHi && b.close < rHi && b.close < prev.low && b.close < b.open;
      const noCloseAbove = !spec.sweepRequireNoCloseBreak || prev.close <= rHi;
      const inPremium = !spec.sweepRequireDiscountPremium || b.close >= dealingMid - atr * 0.45;
      if (
        allowBear &&
        (bearSweep1 || bearSweep2) &&
        noCloseAbove &&
        inPremium &&
        rsi14 >= spec.rsiSellMin
      ) {
        sellRules.push(`Liquidity Sweep > ${rHi.toFixed(2)}`);
      }
    }
  }

  // Rule 2: FVG + Reload Zone
  if (spec.useFvgReload) {
    const legStart = Math.max(0, i - spec.fvgLegLookback);
    const legSlice = candles.slice(legStart, i);
    if (legSlice.length >= 6) {
      let loIdx = 0;
      let hiIdx = 0;
      for (let k = 1; k < legSlice.length; k++) {
        if (legSlice[k].low < legSlice[loIdx].low) loIdx = k;
        if (legSlice[k].high > legSlice[hiIdx].high) hiIdx = k;
      }
      const minRet = spec.reloadMinPct / 100;
      const maxRet = spec.reloadMaxPct / 100;

      if (allowBull && hiIdx > loIdx + 1) {
        const legLow = legSlice[loIdx].low;
        const legHigh = legSlice[hiIdx].high;
        const span = legHigh - legLow;
        if (span >= atr * 1.05) {
          const retrace = (legHigh - prev.low) / span;
          let hasBullFvg = false;
          for (let k = loIdx + 2; k <= Math.min(legSlice.length - 1, hiIdx + 1); k++) {
            if (legSlice[k].low > legSlice[k - 2].high) {
              hasBullFvg = true;
              break;
            }
          }
          if (
            hasBullFvg &&
            retrace >= minRet &&
            retrace <= maxRet &&
            prev.close >= legLow &&
            b.close > prev.high &&
            rsi14 <= spec.rsiBuyMax
          ) {
            buyRules.push(`FVG Reload ${(retrace * 100).toFixed(0)}%`);
          }
        }
      }

      if (allowBear && loIdx > hiIdx + 1) {
        const legHigh = legSlice[hiIdx].high;
        const legLow = legSlice[loIdx].low;
        const span = legHigh - legLow;
        if (span >= atr * 1.05) {
          const retrace = (prev.high - legLow) / span;
          let hasBearFvg = false;
          for (let k = hiIdx + 2; k <= Math.min(legSlice.length - 1, loIdx + 1); k++) {
            if (legSlice[k].high < legSlice[k - 2].low) {
              hasBearFvg = true;
              break;
            }
          }
          if (
            hasBearFvg &&
            retrace >= minRet &&
            retrace <= maxRet &&
            prev.close <= legHigh &&
            b.close < prev.low &&
            rsi14 >= spec.rsiSellMin
          ) {
            sellRules.push(`FVG Reload ${(retrace * 100).toFixed(0)}%`);
          }
        }
      }
    }
  }

  // Rule 3: VWAP Pullback & Reclaim
  if (spec.useVwapPullback) {
    const bullPull =
      b.low <= vwap + atr * 0.25 &&
      b.close > vwap &&
      b.close > b.open &&
      rsi14 <= spec.rsiBuyMax;
    const bearPull =
      b.high >= vwap - atr * 0.25 &&
      b.close < vwap &&
      b.close < b.open &&
      rsi14 >= spec.rsiSellMin;
    if (allowBull && bullPull && bullCandleOk) {
      buyRules.push(`VWAP Pullback Reclaim (${vwap.toFixed(2)})`);
    }
    if (allowBear && bearPull && bearCandleOk) {
      sellRules.push(`VWAP Pullback Reject (${vwap.toFixed(2)})`);
    }
  }

  // Rule 4: EMA Fast/Slow Momentum
  if (spec.useEmaMomentum) {
    const bullCross = emaFPrev <= emaSPrev && emaF > emaS;
    const bearCross = emaFPrev >= emaSPrev && emaF < emaS;
    const bullCont =
      emaF > emaS &&
      b.low <= emaF + atr * 0.2 &&
      b.close > emaF &&
      b.close > b.open &&
      rsi14 >= 50 &&
      rsi14 <= spec.rsiBuyMax;
    const bearCont =
      emaF < emaS &&
      b.high >= emaF - atr * 0.2 &&
      b.close < emaF &&
      b.close < b.open &&
      rsi14 <= 50 &&
      rsi14 >= spec.rsiSellMin;

    if (allowBull && (bullCross || (bullCont && bullCandleOk))) {
      buyRules.push(bullCross ? `EMA ${spec.emaFast}/${spec.emaSlow} Cross` : `EMA ${spec.emaFast} Continuation`);
    }
    if (allowBear && (bearCross || (bearCont && bearCandleOk))) {
      sellRules.push(bearCross ? `EMA ${spec.emaFast}/${spec.emaSlow} Cross` : `EMA ${spec.emaFast} Continuation`);
    }
  }

  // Rule 5: RSI Mean Reversion
  if (spec.useRsiReversion) {
    if (allowBull && rsi14 <= spec.rsiOversold && b.close > b.open) {
      buyRules.push(`RSI Oversold Bounce (${rsi14.toFixed(1)})`);
    }
    if (allowBear && rsi14 >= spec.rsiOverbought && b.close < b.open) {
      sellRules.push(`RSI Overbought Reject (${rsi14.toFixed(1)})`);
    }
  }

  // Rule 6: Bollinger Band Touch / Piercing Reversion
  if (spec.useBollingerReversion) {
    const bullBb = (b.low <= bb.lower || prev.low <= bb.lower) && b.close > bb.lower && b.close > b.open;
    const bearBb = (b.high >= bb.upper || prev.high >= bb.upper) && b.close < bb.upper && b.close < b.open;
    if (allowBull && bullBb && rsi14 <= Math.max(spec.rsiOversold + 12, 46)) {
      buyRules.push(`BB(${spec.bbPeriod}) Lower Reclaim`);
    }
    if (allowBear && bearBb && rsi14 >= Math.min(spec.rsiOverbought - 12, 54)) {
      sellRules.push(`BB(${spec.bbPeriod}) Upper Reject`);
    }
  }

  // Rule 7: Donchian Range Breakout
  if (spec.useDonchianBreakout) {
    const dStart = Math.max(0, i - spec.breakoutLookback);
    if (i - dStart >= 4) {
      let dHigh = -Infinity;
      let dLow = Infinity;
      for (let k = dStart; k < i; k++) {
        if (candles[k].high > dHigh) dHigh = candles[k].high;
        if (candles[k].low < dLow) dLow = candles[k].low;
      }
      if (allowBull && prev.close <= dHigh && b.close > dHigh && b.close > b.open && rsi14 <= spec.rsiBuyMax) {
        buyRules.push(`Breakout > ${dHigh.toFixed(2)}`);
      }
      if (allowBear && prev.close >= dLow && b.close < dLow && b.close < b.open && rsi14 >= spec.rsiSellMin) {
        sellRules.push(`Breakdown < ${dLow.toFixed(2)}`);
      }
    }
  }

  // Rule 8: Volume Profile POC Retest & Rejection (candle profile + optional live ATAS VAH/VAL/POC)
  if (spec.usePocRetest) {
    const poc =
      spec.useLivePocVaLevels && liveFlow?.pocPrice && liveFlow.pocPrice > 0
        ? liveFlow.pocPrice
        : computeVolumeProfilePoc(candles, spec.pocLookback, atr);
    const valLevel =
      spec.useLivePocVaLevels && liveFlow?.valPrice && liveFlow.valPrice > 0
        ? liveFlow.valPrice
        : null;
    const vahLevel =
      spec.useLivePocVaLevels && liveFlow?.vahPrice && liveFlow.vahPrice > 0
        ? liveFlow.vahPrice
        : null;
    const zone = Math.max(0.4, atr * 0.35);

    const bullLevels = valLevel ? [poc, valLevel] : [poc];
    const bearLevels = vahLevel ? [poc, vahLevel] : [poc];

    const matchedBullLevel = bullLevels.find((lvl) => {
      const touched = b.low <= lvl + zone || prev.low <= lvl + zone;
      const held = b.close > lvl && b.close > b.open && prev.close >= lvl - atr * 0.65;
      return touched && held;
    });
    const matchedBearLevel = bearLevels.find((lvl) => {
      const touched = b.high >= lvl - zone || prev.high >= lvl - zone;
      const rejected = b.close < lvl && b.close < b.open && prev.close <= lvl + atr * 0.65;
      return touched && rejected;
    });

    if (allowBull && matchedBullLevel !== undefined && bullCandleOk && rsi14 <= spec.rsiBuyMax) {
      const lbl = valLevel && matchedBullLevel === valLevel ? 'VAL' : 'POC';
      buyRules.push(`${lbl} Retest Bounce (${matchedBullLevel.toFixed(2)})`);
    }
    if (allowBear && matchedBearLevel !== undefined && bearCandleOk && rsi14 >= spec.rsiSellMin) {
      const lbl = vahLevel && matchedBearLevel === vahLevel ? 'VAH' : 'POC';
      sellRules.push(`${lbl} Retest Reject (${matchedBearLevel.toFixed(2)})`);
    }
  }

  // Rule 9: ATAS Footprint / CVD / Order Flow Integration
  const proxyAtas = computeCandleAtasProxy(candles);
  const atasBuyPct =
    typeof liveFlow?.buyPressurePct === 'number'
      ? liveFlow.buyPressurePct
      : proxyAtas.buyPressurePct;
  const atasSellPct =
    typeof liveFlow?.sellPressurePct === 'number'
      ? liveFlow.sellPressurePct
      : proxyAtas.sellPressurePct;
  const atasStack = liveFlow?.stackedImbalance ?? proxyAtas.stackedImbalance;
  const atasAbsorb = liveFlow?.absorptionSignal ?? proxyAtas.absorptionSignal;
  const atasCvdDiv = liveFlow?.cvdDivergence ?? proxyAtas.cvdDivergence;

  const atasBullTrigger =
    atasStack === 'BULLISH_STACK' ||
    atasAbsorb === 'BULLISH_ABSORPTION' ||
    atasCvdDiv === 'BULLISH';
  const atasBearTrigger =
    atasStack === 'BEARISH_STACK' ||
    atasAbsorb === 'BEARISH_ABSORPTION' ||
    atasCvdDiv === 'BEARISH';

  if (spec.useAtasFlow && spec.atasMode === 'TRIGGER') {
    if (allowBull && atasBullTrigger && atasBuyPct >= spec.atasMinPressurePct && bullCandleOk && rsi14 <= spec.rsiBuyMax) {
      const sig =
        atasStack === 'BULLISH_STACK'
          ? 'ATAS Stacked Imbalance'
          : atasAbsorb === 'BULLISH_ABSORPTION'
          ? 'ATAS Bid Absorption'
          : 'ATAS CVD Bullish Div';
      buyRules.push(`${sig} (${atasBuyPct}% Buy)`);
    }
    if (allowBear && atasBearTrigger && atasSellPct >= spec.atasMinPressurePct && bearCandleOk && rsi14 >= spec.rsiSellMin) {
      const sig =
        atasStack === 'BEARISH_STACK'
          ? 'ATAS Stacked Imbalance'
          : atasAbsorb === 'BEARISH_ABSORPTION'
          ? 'ATAS Ask Absorption'
          : 'ATAS CVD Bearish Div';
      sellRules.push(`${sig} (${atasSellPct}% Sell)`);
    }
  }

  const applyAtasAndDomGates = (side: 'BUY' | 'SELL', rules: string[]): {blockedReason?: string; bonus: number; tags: string[]} => {
    let bonus = 0;
    const tags: string[] = [];

    if (spec.useAtasFlow) {
      const alignedSignal = side === 'BUY' ? atasBullTrigger : atasBearTrigger;
      const opposingSignal =
        side === 'BUY'
          ? atasStack === 'BEARISH_STACK' || atasAbsorb === 'BEARISH_ABSORPTION'
          : atasStack === 'BULLISH_STACK' || atasAbsorb === 'BULLISH_ABSORPTION';
      const pressureOk =
        side === 'BUY'
          ? atasBuyPct >= spec.atasMinPressurePct
          : atasSellPct >= spec.atasMinPressurePct;

      if (opposingSignal) {
        return {
          blockedReason: `${spec.name}: ATAS Flow vetoed ${side} (${atasStack !== 'NONE' ? atasStack : atasAbsorb})`,
          bonus: 0,
          tags,
        };
      }
      if (spec.atasMode === 'STRICT' && !alignedSignal && !pressureOk) {
        return {
          blockedReason: `${spec.name}: Waiting ATAS ${side} confirmation (${side === 'BUY' ? atasBuyPct : atasSellPct}% < ${spec.atasMinPressurePct}%)`,
          bonus: 0,
          tags,
        };
      }
      if (alignedSignal || pressureOk) {
        bonus += alignedSignal ? 6 : 3;
        tags.push(`ATAS ${side === 'BUY' ? atasBuyPct : atasSellPct}%`);
      }
    }

    if (spec.useDomWalls && liveFlow) {
      const vel = liveFlow.l2WallVelocity ?? 'BALANCED';
      const top5Bid = liveFlow.l2Top5BidPct;
      if (side === 'BUY') {
        if (vel === 'STACKING_ASKS' || vel === 'PULLING_BIDS' || (typeof top5Bid === 'number' && top5Bid <= 35)) {
          return {
            blockedReason: `${spec.name}: DOM L2 Ask pressure (${vel}${typeof top5Bid === 'number' ? ` · Bid ${top5Bid}%` : ''})`,
            bonus: 0,
            tags,
          };
        }
        if (vel === 'STACKING_BIDS' || vel === 'PULLING_ASKS' || (typeof top5Bid === 'number' && top5Bid >= 60)) {
          bonus += 4;
          tags.push(`DOM Bid ${typeof top5Bid === 'number' ? `${top5Bid}%` : vel}`);
        }
      } else {
        if (vel === 'STACKING_BIDS' || vel === 'PULLING_ASKS' || (typeof top5Bid === 'number' && top5Bid >= 65)) {
          return {
            blockedReason: `${spec.name}: DOM L2 Bid support (${vel}${typeof top5Bid === 'number' ? ` · Bid ${top5Bid}%` : ''})`,
            bonus: 0,
            tags,
          };
        }
        if (vel === 'STACKING_ASKS' || vel === 'PULLING_BIDS' || (typeof top5Bid === 'number' && top5Bid <= 40)) {
          bonus += 4;
          tags.push(`DOM Ask ${typeof top5Bid === 'number' ? `${100 - top5Bid}%` : vel}`);
        }
      }
    }

    void rules;
    return {bonus, tags};
  };

  if (buyRules.length > 0 && sellRules.length === 0) {
    const gate = applyAtasAndDomGates('BUY', buyRules);
    if (gate.blockedReason) {
      return {
        action: 'HOLD',
        confidence: 43,
        reason: gate.blockedReason,
        matchedRules: [],
        atr14: round2(atr),
        adx14: round2(adxNow),
        rsi14: Number(rsi14.toFixed(1)),
        vwap: round2(vwap),
        slDollars,
        tpDollars,
      };
    }
    const bonus = Math.min(14, (buyRules.length - 1) * 5 + (adxNow >= 22 ? 4 : 0) + gate.bonus);
    const conf = Math.max(30, Math.min(96, spec.baseConfidence + bonus));
    const allTags = [...buyRules, ...gate.tags];
    return {
      action: 'BUY',
      confidence: conf,
      reason: `${spec.name}: ${allTags.join(' + ')} (ADX ${adxNow.toFixed(0)} · RSI ${rsi14.toFixed(0)})`,
      matchedRules: allTags,
      atr14: round2(atr),
      adx14: round2(adxNow),
      rsi14: Number(rsi14.toFixed(1)),
      vwap: round2(vwap),
      slDollars,
      tpDollars,
    };
  }

  if (sellRules.length > 0 && buyRules.length === 0) {
    const gate = applyAtasAndDomGates('SELL', sellRules);
    if (gate.blockedReason) {
      return {
        action: 'HOLD',
        confidence: 43,
        reason: gate.blockedReason,
        matchedRules: [],
        atr14: round2(atr),
        adx14: round2(adxNow),
        rsi14: Number(rsi14.toFixed(1)),
        vwap: round2(vwap),
        slDollars,
        tpDollars,
      };
    }
    const bonus = Math.min(14, (sellRules.length - 1) * 5 + (adxNow >= 22 ? 4 : 0) + gate.bonus);
    const conf = Math.max(30, Math.min(96, spec.baseConfidence + bonus));
    const allTags = [...sellRules, ...gate.tags];
    return {
      action: 'SELL',
      confidence: conf,
      reason: `${spec.name}: ${allTags.join(' + ')} (ADX ${adxNow.toFixed(0)} · RSI ${rsi14.toFixed(0)})`,
      matchedRules: allTags,
      atr14: round2(atr),
      adx14: round2(adxNow),
      rsi14: Number(rsi14.toFixed(1)),
      vwap: round2(vwap),
      slDollars,
      tpDollars,
    };
  }

  if (buyRules.length > 0 && sellRules.length > 0) {
    return {
      action: 'HOLD',
      confidence: 45,
      reason: `${spec.name}: conflicting triggers (${buyRules[0]} vs ${sellRules[0]})`,
      matchedRules: [],
      atr14: round2(atr),
      adx14: round2(adxNow),
      rsi14: Number(rsi14.toFixed(1)),
      vwap: round2(vwap),
      slDollars,
      tpDollars,
    };
  }

  const trendStatus =
    allowBull && !allowBear
      ? 'Bull bias'
      : allowBear && !allowBull
      ? 'Bear bias'
      : !allowBull && !allowBear
      ? `Waiting ADX >= ${spec.adxMin}`
      : 'Scanning both sides';

  return {
    action: 'HOLD',
    confidence: allowBull || allowBear ? 46 : 38,
    reason: `${spec.name}: ${trendStatus} · ADX ${adxNow.toFixed(0)} · RSI ${rsi14.toFixed(0)}`,
    matchedRules: [],
    atr14: round2(atr),
    adx14: round2(adxNow),
    rsi14: Number(rsi14.toFixed(1)),
    vwap: round2(vwap),
    slDollars,
    tpDollars,
  };
}
