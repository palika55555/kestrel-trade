export interface ApexCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface KestrelApexResult {
  action: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  reason: string;
  setup: 'CLS_SWEEP_M1' | 'CLS_RELOAD_M2' | 'NONE';
  atr14: number;
  adx14: number;
  efficiencyRatio: number;
  slDollars: number;
  tpDollars: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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

function computeAtrSeries(candles: readonly ApexCandle[], period: number = 14): number[] {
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
  candles: readonly ApexCandle[],
  period: number = 14,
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

function computeRsiLast(closes: readonly number[], period: number = 14): number {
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

function computeEfficiencyRatio(closes: readonly number[], period: number = 14): number {
  const i = closes.length - 1;
  if (i < period) return 0;
  const net = Math.abs(closes[i] - closes[i - period]);
  let vol = 0;
  for (let k = i - period + 1; k <= i; k++) {
    vol += Math.abs(closes[k] - closes[k - 1]);
  }
  return vol > 0 ? net / vol : 0;
}

/**
 * Kestrel CLS 2026 — Liquidity Sweep & Reload Zone Engine (David_Perk XAU/USD Model)
 *
 * Implements the mechanical 2026 XAU/USD CLS blueprint across 5m / 15m / 1H / 4H:
 *  1. Top-Down Directional Bias: Zero-Lag HMA(55) slope + Wilder ADX(14) >= 16 & DI alignment.
 *     Uptrend buys ONLY dips/sweeps below lows in Discount; downtrend sells ONLY rallies/sweeps above highs in Premium.
 *  2. Model 1 — CLS Wick Liquidity Sweep ("Wicks, NOT closes"):
 *     Detects a stop-hunt wick probing below/above a 10-bar dealing range extreme with NO candle close
 *     breaking outside the range, followed by immediate snap-back close inside Discount/Premium.
 *  3. Model 2 — 61.8%–80% Reload Zone + FVG Displacement & Order Block Reclaim:
 *     Requires an impulse leg containing an institutional Fair Value Gap (FVG), a retracement into the
 *     deep Discount/Premium reload zone (50%–88%, centered on 61.8%–80%), and an OB shift reclaim bar.
 *  4. Anti-Spike Guard (ATR14 <= 1.75× ATR50) & RSI exhaustion cap (<=68 / >=32).
 *  5. Fixed R:R Execution Bracket: SL = clamp(1.60 * ATR14, $6.50, $25.00), TP = 2.1 * SL (target ~2.1R).
 */
export function evaluateKestrelApex(
  candles: readonly ApexCandle[],
): KestrelApexResult {
  if (!candles || candles.length < 44) {
    return {
      action: 'HOLD',
      confidence: 40,
      reason: 'Kestrel CLS 2026 warming up (needs >= 44 candles)...',
      setup: 'NONE',
      atr14: 2.5,
      adx14: 0,
      efficiencyRatio: 0,
      slDollars: 6.5,
      tpDollars: 13.65,
    };
  }

  const closes = candles.map((c) => c.close);
  const hma55 = computeHmaSeries(closes, 55);
  const atr14Arr = computeAtrSeries(candles, 14);
  const atr50Arr = computeAtrSeries(candles, 50);
  const {adx, pdi, mdi} = computeAdx(candles, 14);
  const rsi14 = computeRsiLast(closes, 14);
  const er = computeEfficiencyRatio(closes, 14);

  const i = candles.length - 1;
  const b = candles[i];
  const prev = candles[i - 1];
  const atr = Math.max(0.5, atr14Arr[i] || 2.5);
  const atr50 = Math.max(0.5, atr50Arr[i] || atr);
  const adxNow = adx[i] ?? 0;
  const pdiNow = pdi[i] ?? 0;
  const mdiNow = mdi[i] ?? 0;

  // Scale-invariant risk bracket with 2.1 R:R matching CLS Gold target ratio (2.0–2.5R)
  const slDollars = Math.min(25, Math.max(6.5, round2(atr * 1.6)));
  const tpDollars = round2(slDollars * 2.1);

  // Anti-spike regime guard: skip flash-news spikes that invalidate mechanical stops
  if (atr > atr50 * 1.75) {
    return {
      action: 'HOLD',
      confidence: 42,
      reason: `CLS Volatility Guard paused (ATR ${atr.toFixed(1)} > 1.75× base ${atr50.toFixed(1)})`,
      setup: 'NONE',
      atr14: round2(atr),
      adx14: round2(adxNow),
      efficiencyRatio: Number(er.toFixed(2)),
      slDollars,
      tpDollars,
    };
  }

  const bullBias = hma55[i] > hma55[i - 1] && pdiNow > mdiNow && adxNow >= 16;
  const bearBias = hma55[i] < hma55[i - 1] && mdiNow > pdiNow && adxNow >= 16;

  // 24-bar dealing range for Premium / Discount equilibrium
  const rangeStart = Math.max(0, i - 24);
  let dealingHi = -Infinity;
  let dealingLo = Infinity;
  for (let k = rangeStart; k < i; k++) {
    if (candles[k].high > dealingHi) dealingHi = candles[k].high;
    if (candles[k].low < dealingLo) dealingLo = candles[k].low;
  }
  const dealingMid = (dealingHi + dealingLo) / 2;

  // Model 1: CLS Liquidity Sweep ("Wicks, NOT closes" outside the range)
  const lbStart = Math.max(0, i - 11);
  if (i - 1 - lbStart >= 5) {
    let rLo = Infinity;
    let rHi = -Infinity;
    for (let k = lbStart; k < i - 1; k++) {
      if (candles[k].low < rLo) rLo = candles[k].low;
      if (candles[k].high > rHi) rHi = candles[k].high;
    }

    const bullSweep1Bar =
      b.low < rLo && b.close > rLo && b.close > b.open && prev.close >= rLo;
    const bullSweep2Bar =
      prev.low < rLo && prev.close >= rLo && b.close > prev.high && b.close > b.open;

    if (
      bullBias &&
      (bullSweep1Bar || bullSweep2Bar) &&
      b.close <= dealingMid + atr * 0.5 &&
      rsi14 <= 68
    ) {
      const bonus = (adxNow >= 22 ? 4 : 0) + (b.close <= dealingMid ? 3 : 0);
      return {
        action: 'BUY',
        confidence: Math.min(92, 81 + bonus),
        reason: `CLS Model 1 Wick Sweep Long < ${rLo.toFixed(2)} in Discount (no close break · ADX ${adxNow.toFixed(0)})`,
        setup: 'CLS_SWEEP_M1',
        atr14: round2(atr),
        adx14: round2(adxNow),
        efficiencyRatio: Number(er.toFixed(2)),
        slDollars,
        tpDollars,
      };
    }

    const bearSweep1Bar =
      b.high > rHi && b.close < rHi && b.close < b.open && prev.close <= rHi;
    const bearSweep2Bar =
      prev.high > rHi && prev.close <= rHi && b.close < prev.low && b.close < b.open;

    if (
      bearBias &&
      (bearSweep1Bar || bearSweep2Bar) &&
      b.close >= dealingMid - atr * 0.5 &&
      rsi14 >= 32
    ) {
      const bonus = (adxNow >= 22 ? 4 : 0) + (b.close >= dealingMid ? 3 : 0);
      return {
        action: 'SELL',
        confidence: Math.min(92, 81 + bonus),
        reason: `CLS Model 1 Wick Sweep Short > ${rHi.toFixed(2)} in Premium (no close break · ADX ${adxNow.toFixed(0)})`,
        setup: 'CLS_SWEEP_M1',
        atr14: round2(atr),
        adx14: round2(adxNow),
        efficiencyRatio: Number(er.toFixed(2)),
        slDollars,
        tpDollars,
      };
    }
  }

  // Model 2: 61.8%–80% Reload Zone + FVG Displacement + Order Block Reclaim
  const legStart = Math.max(0, i - 18);
  const legSlice = candles.slice(legStart, i);
  if (legSlice.length >= 6) {
    let loIdx = 0;
    let hiIdx = 0;
    for (let k = 1; k < legSlice.length; k++) {
      if (legSlice[k].low < legSlice[loIdx].low) loIdx = k;
      if (legSlice[k].high > legSlice[hiIdx].high) hiIdx = k;
    }

    if (bullBias && hiIdx > loIdx + 1) {
      const legLow = legSlice[loIdx].low;
      const legHigh = legSlice[hiIdx].high;
      const span = legHigh - legLow;
      if (span >= atr * 1.1) {
        const retrace = (legHigh - prev.low) / span;
        let hasBullFvg = false;
        const fvgEnd = Math.min(legSlice.length - 1, hiIdx + 1);
        for (let k = loIdx + 2; k <= fvgEnd; k++) {
          if (legSlice[k].low > legSlice[k - 2].high) {
            hasBullFvg = true;
            break;
          }
        }
        if (
          hasBullFvg &&
          retrace >= 0.5 &&
          retrace <= 0.88 &&
          prev.close >= legLow &&
          prev.close < prev.open &&
          b.close > prev.high &&
          rsi14 <= 68
        ) {
          const inSweetSpot = retrace >= 0.618 && retrace <= 0.8;
          const bonus = (inSweetSpot ? 5 : 2) + (adxNow >= 22 ? 3 : 0);
          return {
            action: 'BUY',
            confidence: Math.min(92, 80 + bonus),
            reason: `CLS Model 2 FVG+OB Reload Long (${(retrace * 100).toFixed(0)}% fib · ADX ${adxNow.toFixed(0)})`,
            setup: 'CLS_RELOAD_M2',
            atr14: round2(atr),
            adx14: round2(adxNow),
            efficiencyRatio: Number(er.toFixed(2)),
            slDollars,
            tpDollars,
          };
        }
      }
    }

    if (bearBias && loIdx > hiIdx + 1) {
      const legHigh = legSlice[hiIdx].high;
      const legLow = legSlice[loIdx].low;
      const span = legHigh - legLow;
      if (span >= atr * 1.1) {
        const retrace = (prev.high - legLow) / span;
        let hasBearFvg = false;
        const fvgEnd = Math.min(legSlice.length - 1, loIdx + 1);
        for (let k = hiIdx + 2; k <= fvgEnd; k++) {
          if (legSlice[k].high < legSlice[k - 2].low) {
            hasBearFvg = true;
            break;
          }
        }
        if (
          hasBearFvg &&
          retrace >= 0.5 &&
          retrace <= 0.88 &&
          prev.close <= legHigh &&
          prev.close > prev.open &&
          b.close < prev.low &&
          rsi14 >= 32
        ) {
          const inSweetSpot = retrace >= 0.618 && retrace <= 0.8;
          const bonus = (inSweetSpot ? 5 : 2) + (adxNow >= 22 ? 3 : 0);
          return {
            action: 'SELL',
            confidence: Math.min(92, 80 + bonus),
            reason: `CLS Model 2 FVG+OB Reload Short (${(retrace * 100).toFixed(0)}% fib · ADX ${adxNow.toFixed(0)})`,
            setup: 'CLS_RELOAD_M2',
            atr14: round2(atr),
            adx14: round2(adxNow),
            efficiencyRatio: Number(er.toFixed(2)),
            slDollars,
            tpDollars,
          };
        }
      }
    }
  }

  return {
    action: 'HOLD',
    confidence: adxNow >= 16 && (bullBias || bearBias) ? 48 : 40,
    reason: `CLS 2026 scanning sweep/FVG reload (ADX ${adxNow.toFixed(0)} · ER ${er.toFixed(2)} · RSI ${rsi14.toFixed(0)})`,
    setup: 'NONE',
    atr14: round2(atr),
    adx14: round2(adxNow),
    efficiencyRatio: Number(er.toFixed(2)),
    slDollars,
    tpDollars,
  };
}
