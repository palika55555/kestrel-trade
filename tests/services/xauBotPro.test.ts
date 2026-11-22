import {describe, expect, it} from 'vitest';
import {DEFAULT_CUSTOM_STRATEGY, evaluateCustomStrategy} from '../../src/services/customStrategyEngine';
import {evaluateKestrelApex} from '../../src/services/kestrelApexEngine';
import {
  adaptBotFromTradeHistory,
  createDefaultXauBotConfig,
  evaluateXauBotSignal,
  runWalkForwardBacktest,
} from '../../src/services/xauBot';
import type {Candle, InstitutionalGoldContext, Instrument, XauBotTradeRecord} from '../../src/types/trading';

function makeXauInstrument(price: number): Instrument {
  return {
    symbol: 'XAU/USD',
    name: 'Gold Spot',
    assetClass: 'COMMODITY_FUTURES',
    contractType: 'CFD',
    exchange: 'Swissquote',
    contractSize: 100,
    unitLabel: 'oz',
    tickSize: 0.05,
    tickValue: 5,
    decimals: 2,
    maxLeverage: 20,
    initialMarginRate: 0.05,
    maintenanceMarginRate: 0.025,
    overnightSwapLong: 0,
    overnightSwapShort: 0,
    commissionPerUnit: 0,
    price,
    bid: Number((price - 0.15).toFixed(2)),
    ask: Number((price + 0.15).toFixed(2)),
    open24h: price - 10,
    high24h: price + 25,
    low24h: price - 25,
    volume24h: 10000,
    changePct: 0.25,
    sparkline: [price],
    bids: [{price: Number((price - 0.15).toFixed(2)), size: 20, total: 20}],
    asks: [{price: Number((price + 0.15).toFixed(2)), size: 15, total: 15}],
  };
}

function makeBullTrendCandles(): Candle[] {
  const base = 1_700_000_000;
  // Zig-zag uptrend so EMA9 > EMA21, price > VWAP, and RSI stays in healthy 56-68 trend zone
  return Array.from({length: 40}, (_, i) => {
    const wave = i % 3 === 2 ? -0.9 : 1.1;
    const prevBase = 3500 + i * 0.38;
    const close = Number((prevBase + wave).toFixed(2));
    return {
      time: base + i * 300,
      open: Number((close - 0.35).toFixed(2)),
      high: Number((close + 0.7).toFixed(2)),
      low: Number((close - 0.7).toFixed(2)),
      close,
      volume: 200,
    };
  });
}

function makeBaseInstContext(overrides: Partial<InstitutionalGoldContext> = {}): InstitutionalGoldContext {
  return {
    cot: null,
    gvz: 18,
    gvzChangePct: 0,
    vix: 15,
    vixChangePct: 0,
    gldPrice: 310,
    gldChangePct: 0.4,
    gldVolume: 1_000_000,
    paxgPrice: 3535,
    paxgBuyVolumeOz: 12,
    paxgSellVolumeOz: 6,
    paxgNetDeltaOz: 6,
    paxgBuyPct: 64,
    paxgBookBidPct: 58,
    paxgLargePrints: [],
    l2Top5BidPct: 62,
    l2FullBidPct: 56,
    l2MicroTiltDollars: 0.12,
    l2NearestBidWall: null,
    l2NearestAskWall: null,
    l2WallVelocity: 'BALANCED',
    futuresOiOz: 23000,
    futuresOiDeltaPct: 0.5,
    futuresFundingRate: 0.0001,
    futuresTakerBuySellRatio: 1.25,
    futuresRegime: 'NEW_LONGS',
    tipPrice: 106,
    tipChangePct: 0.2,
    gdxPrice: 68.5,
    gdxChangePct: 0.8,
    silverPrice: 40.7,
    silverChangePct: 0.7,
    usdJpyPrice: 158.4,
    usdJpyChangePct: -0.2,
    smtDivergence: 'BULLISH_SMT',
    compositeBias: 'BULLISH',
    compositeScore: 6,
    volatilityAlert: false,
    summary: 'Pro aligned',
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('evaluateXauBotSignal pro-desk institutional gates', () => {
  it('boosts confidence when Silver SMT, Futures NEW_LONGS, TIP/GDX, and PULLING_ASKS align', () => {
    const candles = makeBullTrendCandles();
    const lastPrice = candles[candles.length - 1].close;
    const inst = makeXauInstrument(lastPrice);
    const cfg = {
      ...createDefaultXauBotConfig(),
      strategy: 'EMA_MOMENTUM' as const,
      useSessionSpreadGuard: false,
      useNewsGuard: false,
      minConfidence: 55,
    };

    const bullRes = evaluateXauBotSignal(inst, candles, cfg, 15, [], [], {
      institutional: makeBaseInstContext({
        l2WallVelocity: 'PULLING_ASKS',
        l2NearestAskWall: {side: 'ASK', price: lastPrice + 0.5, size: 18, distanceDollars: 0.5, venueLabel: 'Binance'},
      }),
      nowMs: Date.UTC(2026, 2, 10, 14, 0),
    });

    const headwindRes = evaluateXauBotSignal(inst, candles, cfg, 15, [], [], {
      institutional: makeBaseInstContext({
        l2WallVelocity: 'STACKING_ASKS',
        l2NearestAskWall: {side: 'ASK', price: lastPrice + 0.5, size: 22, distanceDollars: 0.5, venueLabel: 'Binance'},
        futuresRegime: 'SHORT_COVERING',
        futuresFundingRate: 0.0007,
        smtDivergence: 'BEARISH_SMT',
        tipChangePct: -0.25,
        gdxChangePct: -0.9,
        compositeBias: 'BEARISH',
      }),
      nowMs: Date.UTC(2026, 2, 10, 14, 0),
    });

    expect(bullRes).not.toBeNull();
    expect(headwindRes).not.toBeNull();
    expect(bullRes!.action).toBe('BUY');
    expect(bullRes!.reason).toContain('Ask Spoof Pulled');
    expect(bullRes!.reason).toContain('Silver SMT +');
    expect(bullRes!.reason).toContain('Perp OI New Longs');
    expect(bullRes!.confidence).toBeGreaterThan(headwindRes!.confidence);
    expect(headwindRes!.reason).toContain('Stacking Asks');
    expect(headwindRes!.reason).toContain('Short-Cover Risk');
  });

  it('penalizes chasing trades stretched >= 2.1 ATR above VWAP', () => {
    const base = 1_700_000_000;
    // Slight pullback sequence before a sudden breakout spike far above VWAP (ORB_VWAP triggers BUY, overextension guard penalizes)
    const candles: Candle[] = Array.from({length: 39}, (_, i) => {
      const c = i % 2 === 0 ? 3499.5 : 3500.5;
      return {
        time: base + i * 300,
        open: c - 0.3,
        high: c + 0.6,
        low: c - 0.6,
        close: c,
        volume: 400,
      };
    });
    candles.push({
      time: base + 39 * 300,
      open: 3501,
      high: 3518,
      low: 3501,
      close: 3517,
      volume: 100,
    });

    const inst = makeXauInstrument(3517);
    const cfg = {
      ...createDefaultXauBotConfig(),
      strategy: 'ORB_VWAP' as const,
      useSessionSpreadGuard: false,
      useNewsGuard: false,
      useOrderFlowConfluence: false,
      useMacroConfluence: false,
    };

    const res = evaluateXauBotSignal(inst, candles, cfg, 15, [], [], {
      nowMs: Date.UTC(2026, 2, 10, 14, 0),
    });

    expect(res).not.toBeNull();
    expect(res!.reason).toContain('Extended above VWAP');
  });

  it('allows high-conviction SMC SSL sweep BUY reversals even while 15m/1H EMAs are still bearish', () => {
    const base = 1_700_000_000;
    const candles: Candle[] = Array.from({length: 28}, (_, i) => {
      const c = 3510 - i * 0.25;
      return {
        time: base + i * 300,
        open: c + 0.3,
        high: c + 0.8,
        low: c - 0.4,
        close: c,
        volume: 150,
      };
    });
    const priorSwingLow = Math.min(...candles.slice(-26, -2).map((b) => b.low));
    // Latest candle sweeps below prior swing low and reclaims above it with bullish close
    candles[candles.length - 1] = {
      time: base + 27 * 300,
      open: priorSwingLow + 0.1,
      high: priorSwingLow + 2.1,
      low: priorSwingLow - 2.4,
      close: priorSwingLow + 1.8,
      volume: 420,
    };
    const bearishHigherTf: Candle[] = Array.from({length: 30}, (_, i) => ({
      time: base + i * 900,
      open: 3540 - i * 0.8,
      high: 3541 - i * 0.8,
      low: 3538 - i * 0.8,
      close: 3539 - i * 0.8,
      volume: 200,
    }));

    const lastClose = candles[candles.length - 1].close;
    const inst = makeXauInstrument(lastClose);
    const cfg = {
      ...createDefaultXauBotConfig(),
      strategy: 'LIQUIDITY_SWEEP_SMC' as const,
      useSessionSpreadGuard: false,
      useNewsGuard: false,
      useMacroConfluence: false,
      minConfidence: 55,
    };

    const res = evaluateXauBotSignal(inst, candles, cfg, 15, [], [], {
      mtfCandles: {'15m': bearishHigherTf, '1H': bearishHigherTf},
      nowMs: Date.UTC(2026, 2, 10, 14, 0),
    });

    expect(res).not.toBeNull();
    expect(res!.action).toBe('BUY');
    expect(res!.confidence).toBeGreaterThanOrEqual(55);
    expect(res!.reason).toContain('MTF counter-reversal');
  });

  it('runs walk-forward backtest smoothly on 1,200 historical bars with bounded rolling VWAP and date span', () => {
    const base = 1_700_000_000;
    const candles: Candle[] = Array.from({length: 1200}, (_, i) => {
      const wave = Math.sin(i / 18) * 12 + Math.cos(i / 43) * 6;
      const open = 3500 + wave;
      const close = 3500 + Math.sin((i + 1) / 18) * 12 + Math.cos((i + 1) / 43) * 6;
      return {
        time: base + i * 900,
        open,
        high: Math.max(open, close) + 1.8,
        low: Math.min(open, close) - 1.8,
        close,
        volume: 200 + (i % 15) * 30,
      };
    });
    const inst = makeXauInstrument(candles[candles.length - 1].close);
    const cfg = createDefaultXauBotConfig();

    const t0 = performance.now();
    const report = runWalkForwardBacktest(inst, candles, cfg, '15m');
    const elapsedMs = performance.now() - t0;

    expect(report.barsTested).toBe(1200);
    expect(report.timeframeLabel).toBe('15m');
    expect(report.fromTime).toBe(candles[0].time);
    expect(report.toTime).toBe(candles[candles.length - 1].time);
    expect(report.results).toHaveLength(8);
    expect(report.results.some((r) => r.strategy === 'KESTREL_APEX')).toBe(true);
    expect(report.results.some((r) => r.strategy === 'CUSTOM_AI')).toBe(true);
    expect(elapsedMs).toBeLessThan(5000);
  });

  it('Kestrel CLS 2026 triggers Model 1 Wick Sweep (without close break) and Model 2 FVG Reload, rejects close breaks & chop, and preserves 2.1R ATR SL/TP when useAtrRiskScaling is false', () => {
    const base = 1_700_000_000;

    // 1. Model 1: Uptrend creates dealing high -> pullback shelf -> wick sweep below rLo (NO close below) in Discount
    const m1Candles: Candle[] = [];
    let c = 3400;
    for (let i = 0; i < 44; i++) {
      const step = i % 5 === 4 ? -1.5 : 2.2;
      const open = c;
      const close = c + step;
      m1Candles.push({
        time: base + i * 3600,
        open,
        high: Math.max(open, close) + 1.5,
        low: i === 43 ? close - 0.4 : Math.min(open, close) - 1.5,
        close,
        volume: 300,
      });
      c = close;
    }
    const c44 = m1Candles[43].close;
    for (let j = 0; j < 5; j++) {
      m1Candles.push({
        time: base + (44 + j) * 3600,
        open: c44 + j * 0.4,
        high: c44 + 3 + j * 0.4,
        low: c44 - 0.4,
        close: c44 + 1 + j * 0.5,
        volume: 300,
      });
    }
    m1Candles.push(
      {time: base + 49 * 3600, open: c44 + 3, high: c44 + 12, low: c44 + 2.5, close: c44 + 11, volume: 400},
      {time: base + 50 * 3600, open: c44 + 11, high: c44 + 26, low: c44 + 10, close: c44 + 22, volume: 420},
      {time: base + 51 * 3600, open: c44 + 22, high: c44 + 22.5, low: c44 + 11, close: c44 + 12, volume: 320},
      {time: base + 52 * 3600, open: c44 + 12, high: c44 + 12.5, low: c44 + 3, close: c44 + 4, volume: 300},
      {time: base + 53 * 3600, open: c44 + 4, high: c44 + 5, low: c44 + 0.5, close: c44 + 1.5, volume: 300},
    );
    const rangeLow = Math.min(...m1Candles.slice(43, 53).map((x) => x.low));
    m1Candles.push({
      time: base + 54 * 3600,
      open: rangeLow + 0.2,
      high: c44 + 5.5,
      low: rangeLow - 1.2, // liquidity sweep wick below rangeLow
      close: c44 + 2.5, // snaps back bullish inside range & Discount
      volume: 450,
    });

    const m1Res = evaluateKestrelApex(m1Candles);
    expect(m1Res.action).toBe('BUY');
    expect(m1Res.setup).toBe('CLS_SWEEP_M1');
    expect(m1Res.confidence).toBeGreaterThanOrEqual(81);
    expect(m1Res.slDollars).toBeGreaterThanOrEqual(6.5);
    expect(m1Res.slDollars).toBeLessThanOrEqual(25);
    expect(m1Res.tpDollars).toBeCloseTo(m1Res.slDollars * 2.1, 1);

    // Ensure Kestrel CLS 2026 preserves its native 2.1R ATR bracket even when useAtrRiskScaling is toggled OFF
    const inst = makeXauInstrument(m1Candles[m1Candles.length - 1].close);
    const cfgAtrOff = {
      ...createDefaultXauBotConfig(),
      strategy: 'KESTREL_APEX' as const,
      useAtrRiskScaling: false,
      useSessionSpreadGuard: false,
      useNewsGuard: false,
      stopLossDollars: 8,
      takeProfitDollars: 16,
    };
    const evalRes = evaluateXauBotSignal(inst, m1Candles, cfgAtrOff, 15, [], [], {
      nowMs: m1Candles[m1Candles.length - 1].time * 1000,
    });
    expect(evalRes).not.toBeNull();
    expect(evalRes?.action).toBe('BUY');
    expect(evalRes?.effectiveSlDollars).toBe(m1Res.slDollars);
    expect(evalRes?.effectiveTpDollars).toBe(m1Res.tpDollars);

    // 2. Close-outside invalidation: if the prior bar CLOSED below rangeLow, Model 1 must NOT trigger CLS_SWEEP_M1
    const brokenCloseCandles = [...m1Candles.slice(0, -2)];
    brokenCloseCandles.push({
      time: base + 53 * 3600,
      open: rangeLow + 1,
      high: rangeLow + 2,
      low: rangeLow - 2.5,
      close: rangeLow - 1.5, // closed outside range -> invalidated CLS sweep
      volume: 320,
    });
    brokenCloseCandles.push({
      time: base + 54 * 3600,
      open: rangeLow - 1.0,
      high: rangeLow + 3.0,
      low: rangeLow - 1.5,
      close: rangeLow + 2.0,
      volume: 350,
    });
    const brokenRes = evaluateKestrelApex(brokenCloseCandles);
    expect(brokenRes.setup).not.toBe('CLS_SWEEP_M1');

    // 3. Model 2: Impulse leg with Bullish FVG + pullback into ~67% reload zone + bullish OB reclaim
    const m2Candles: Candle[] = [];
    c = 3400;
    for (let i = 0; i < 46; i++) {
      const step = i % 2 === 1 ? -1.4 : 2.6;
      const open = c;
      const close = c + step;
      m2Candles.push({
        time: base + i * 3600,
        open,
        high: Math.max(open, close) + 2.0,
        low: Math.min(open, close) - 2.0,
        close,
        volume: 300,
      });
      c = close;
    }
    m2Candles.push(
      {time: base + 46 * 3600, open: c, high: c + 4, low: c - 1, close: c + 3.5, volume: 350},
      {time: base + 47 * 3600, open: c + 3.5, high: c + 12, low: c + 3, close: c + 11.5, volume: 450},
      {time: base + 48 * 3600, open: c + 11.5, high: c + 20, low: c + 7, close: c + 19.5, volume: 500}, // FVG: low (c+7) > bar46.high (c+4)
      {time: base + 49 * 3600, open: c + 19.5, high: c + 19.5, low: c + 8, close: c + 9, volume: 320},
      {time: base + 50 * 3600, open: c + 9, high: c + 9.5, low: c + 0.5, close: c + 2.0, volume: 340}, // ~67% retracement reload
      {time: base + 51 * 3600, open: c + 2.0, high: c + 12.0, low: c + 1.5, close: c + 11.0, volume: 480}, // bullish OB reclaim > bar 50 high
    );
    const m2Res = evaluateKestrelApex(m2Candles);
    expect(m2Res.action).toBe('BUY');
    expect(m2Res.setup).toBe('CLS_RELOAD_M2');
    expect(m2Res.confidence).toBeGreaterThanOrEqual(80);

    // 4. Flat alternating chop should produce HOLD (low ADX)
    const choppy: Candle[] = Array.from({length: 62}, (_, i) => {
      const c = i % 2 === 0 ? 3504 : 3496;
      return {
        time: base + i * 900,
        open: i % 2 === 0 ? 3497 : 3503,
        high: 3506,
        low: 3494,
        close: c,
        volume: 200,
      };
    });
    const chopRes = evaluateKestrelApex(choppy);
    expect(chopRes.action).toBe('HOLD');
  });

  it('evaluates CUSTOM_AI rules cleanly and preserves CUSTOM_AI during auto-learn adaptation', () => {
    const bullCandles = makeBullTrendCandles();
    const last = bullCandles[bullCandles.length - 1];
    bullCandles.push({
      time: last.time + 300,
      open: last.close - 1.4,
      high: last.close + 1.8,
      low: last.close - 2.6, // dips to touch fast EMA & VWAP then closes strong
      close: last.close + 1.5,
      volume: 300,
    });
    const spec = {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'Test VWAP + EMA Bull',
      direction: 'BOTH' as const,
      trendMode: 'EMA_CROSS' as const,
      adxMin: 0,
      requireDiAlign: false,
      antiSpikeAtrRatio: 0,
      requireCandleReclaim: false,
      rsiBuyMax: 85,
      useLiquiditySweep: false,
      useFvgReload: false,
      useVwapPullback: true,
      useEmaMomentum: true,
      useRsiReversion: false,
      useBollingerReversion: false,
      useDonchianBreakout: false,
      baseConfidence: 65,
    };

    const bullEval = evaluateCustomStrategy(bullCandles, spec);
    expect(bullEval.action).toBe('BUY');
    expect(bullEval.slDollars).toBeGreaterThanOrEqual(4);
    expect(bullEval.tpDollars).toBeGreaterThan(bullEval.slDollars);

    // Bearish trend candles with LONG_ONLY must suppress SELL -> HOLD
    const base = 1_700_000_000;
    const bearCandles: Candle[] = Array.from({length: 40}, (_, i) => {
      const wave = i % 3 === 2 ? 0.9 : -1.1;
      const close = Number((3600 - i * 0.45 + wave).toFixed(2));
      return {
        time: base + i * 300,
        open: Number((close + 0.35).toFixed(2)),
        high: Number((close + 0.7).toFixed(2)),
        low: Number((close - 0.7).toFixed(2)),
        close,
        volume: 200,
      };
    });
    const longOnlyEval = evaluateCustomStrategy(bearCandles, {
      ...spec,
      direction: 'LONG_ONLY',
    });
    expect(longOnlyEval.action).toBe('HOLD');

    // Auto-learn must never rotate a user's CUSTOM_AI strategy away to another strategy
    const customCfg = {
      ...createDefaultXauBotConfig(),
      strategy: 'CUSTOM_AI' as const,
      autoLearnEnabled: true,
      customStrategy: spec,
    };
    const losingTrades: XauBotTradeRecord[] = Array.from({length: 8}, (_, i) => ({
      id: `t-${i}`,
      positionId: `pos-${i}`,
      symbol: 'XAU/USD',
      side: 'BUY',
      strategy: 'CUSTOM_AI',
      quantity: 0.1,
      entryPrice: 3500,
      exitPrice: 3492,
      grossPnl: -80,
      fee: 2,
      netPnl: -82,
      exitAction: 'STOP_LOSS',
      confidenceAtEntry: 65,
      stopLossDollars: 8,
      takeProfitDollars: 16,
      openedAt: Date.now() - (10 - i) * 60_000,
      closedAt: Date.now() - (9 - i) * 60_000,
    }));
    const adapted = adaptBotFromTradeHistory(customCfg, losingTrades);
    expect(adapted.nextConfig.strategy).toBe('CUSTOM_AI');

    // HH/HL Market Structure + POC Retest Bounce
    const pocCandles: Candle[] = [];
    const t0 = 1_700_000_000;
    // Construct two clear swing lows and swing highs (HL + HH) with high volume clustered around 3510 (POC)
    const pattern = [
      3500, 3504, 3509, 3514, 3510, 3505, // Swing H1 = 3514
      3501, 3504, 3508, 3510, 3511, 3513, // Swing L1 = 3501 + heavy volume at 3510
      3515, 3520, 3524, 3521, 3517, 3513, // Swing H2 = 3524 (HH > 3514)
      3508, 3509, 3510, 3510.2, 3510.3, 3510.4, // Swing L2 = 3508 (HL > 3501) + heavy volume at 3510
      3510.3, 3510.2, 3510.2, 3510.1, 3510.1, 3510.2, // smooth retest shelf right on POC ~3510
    ];
    for (let k = 0; k < pattern.length; k++) {
      const cl = pattern[k];
      const nearPoc = Math.abs(cl - 3510) <= 1.5;
      pocCandles.push({
        time: t0 + k * 900,
        open: cl - 0.3,
        high: cl + 0.9,
        low: cl - 0.9,
        close: cl,
        volume: nearPoc ? 1200 : 180,
      });
    }
    // Final candle dips to touch POC ~3510 and bounces cleanly upward
    pocCandles.push({
      time: t0 + pattern.length * 900,
      open: 3510.4,
      high: 3513.5,
      low: 3509.5,
      close: 3513.0,
      volume: 600,
    });

    const pocRes = evaluateCustomStrategy(pocCandles, {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'HH/HL + POC Retest',
      trendMode: 'STRUCTURE_HH_HL',
      adxMin: 0,
      requireDiAlign: false,
      antiSpikeAtrRatio: 0,
      useLiquiditySweep: false,
      useVwapPullback: false,
      usePocRetest: true,
      pocLookback: 40,
      requireCandleReclaim: true,
    });
    expect(pocRes.action).toBe('BUY');
    expect(pocRes.reason).toContain('POC Retest Bounce');

    // ATAS Footprint STRICT / TRIGGER + DOM L2 Walls + Live VAL Bounce
    const atasBaseCandles = makeBullTrendCandles();
    const lastA = atasBaseCandles[atasBaseCandles.length - 1];
    atasBaseCandles.push({
      time: lastA.time + 300,
      open: lastA.close - 0.8,
      high: lastA.close + 1.6,
      low: lastA.close - 1.4,
      close: lastA.close + 1.2,
      volume: 420,
    });

    const atasTriggerSpec = {
      ...DEFAULT_CUSTOM_STRATEGY,
      name: 'ATAS Trigger + DOM Test',
      trendMode: 'NONE' as const,
      adxMin: 0,
      requireDiAlign: false,
      antiSpikeAtrRatio: 0,
      requireCandleReclaim: true,
      useLiquiditySweep: false,
      useFvgReload: false,
      useVwapPullback: false,
      useEmaMomentum: false,
      usePocRetest: false,
      useAtasFlow: true,
      atasMode: 'TRIGGER' as const,
      atasMinPressurePct: 58,
      useDomWalls: true,
      useLivePocVaLevels: true,
    };

    const atasBuyRes = evaluateCustomStrategy(atasBaseCandles, atasTriggerSpec, {
      buyPressurePct: 68,
      sellPressurePct: 32,
      stackedImbalance: 'BULLISH_STACK',
      absorptionSignal: 'BULLISH_ABSORPTION',
      cvdDivergence: 'BULLISH',
      valPrice: lastA.close - 1.0,
      pocPrice: lastA.close + 0.5,
      vahPrice: lastA.close + 4.0,
      l2Top5BidPct: 64,
      l2WallVelocity: 'STACKING_BIDS',
    });
    expect(atasBuyRes.action).toBe('BUY');
    expect(atasBuyRes.confidence).toBeGreaterThanOrEqual(80);
    expect(atasBuyRes.reason).toContain('ATAS');

    // DOM Ask wall stacking against BUY must block when useDomWalls = true
    const domBlockedRes = evaluateCustomStrategy(atasBaseCandles, atasTriggerSpec, {
      buyPressurePct: 68,
      sellPressurePct: 32,
      stackedImbalance: 'BULLISH_STACK',
      absorptionSignal: 'NONE',
      cvdDivergence: 'NONE',
      l2Top5BidPct: 35,
      l2WallVelocity: 'STACKING_ASKS',
    });
    expect(domBlockedRes.action).toBe('HOLD');
  });
});

