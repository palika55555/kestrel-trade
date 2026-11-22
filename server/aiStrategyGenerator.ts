import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import {normalizeCustomStrategy} from '../src/services/customStrategyEngine.ts';
import type {CustomAiStrategyConfig} from '../src/types/trading.ts';
import type {AiStrategyRequest} from './validation.ts';

export class AiStrategyError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'AiStrategyError';
    this.statusCode = statusCode;
  }
}

export interface GeneratedAiStrategyResult {
  strategy: CustomAiStrategyConfig;
  rationale: string;
  watchSummary: string;
  actionSummary: string;
}

const STRATEGY_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rationale: {
      type: Type.STRING,
      description: 'Concise explanation in the user language (Slovak or English) of how this strategy works and why parameters were selected.',
    },
    watchSummary: {
      type: Type.STRING,
      description: 'Short plain-text summary of what market conditions/indicators the bot watches.',
    },
    actionSummary: {
      type: Type.STRING,
      description: 'Short plain-text summary of when and how the bot enters, places SL/TP, and manages risk.',
    },
    strategy: {
      type: Type.OBJECT,
      properties: {
        name: {type: Type.STRING},
        description: {type: Type.STRING},
        direction: {type: Type.STRING, enum: ['BOTH', 'LONG_ONLY', 'SHORT_ONLY']},
        trendMode: {type: Type.STRING, enum: ['NONE', 'HMA_SLOPE', 'EMA_CROSS', 'PRICE_VS_VWAP', 'STRUCTURE_HH_HL']},
        hmaPeriod: {type: Type.INTEGER},
        emaFast: {type: Type.INTEGER},
        emaSlow: {type: Type.INTEGER},
        adxMin: {type: Type.NUMBER},
        requireDiAlign: {type: Type.BOOLEAN},
        antiSpikeAtrRatio: {type: Type.NUMBER},
        useLiquiditySweep: {type: Type.BOOLEAN},
        sweepLookback: {type: Type.INTEGER},
        sweepRequireNoCloseBreak: {type: Type.BOOLEAN},
        sweepRequireDiscountPremium: {type: Type.BOOLEAN},
        useFvgReload: {type: Type.BOOLEAN},
        fvgLegLookback: {type: Type.INTEGER},
        reloadMinPct: {type: Type.NUMBER},
        reloadMaxPct: {type: Type.NUMBER},
        useVwapPullback: {type: Type.BOOLEAN},
        useEmaMomentum: {type: Type.BOOLEAN},
        useRsiReversion: {type: Type.BOOLEAN},
        rsiOversold: {type: Type.NUMBER},
        rsiOverbought: {type: Type.NUMBER},
        rsiBuyMax: {type: Type.NUMBER},
        rsiSellMin: {type: Type.NUMBER},
        useBollingerReversion: {type: Type.BOOLEAN},
        bbPeriod: {type: Type.INTEGER},
        bbStdDev: {type: Type.NUMBER},
        useDonchianBreakout: {type: Type.BOOLEAN},
        breakoutLookback: {type: Type.INTEGER},
        usePocRetest: {type: Type.BOOLEAN},
        pocLookback: {type: Type.INTEGER},
        requireCandleReclaim: {type: Type.BOOLEAN},
        useAtasFlow: {type: Type.BOOLEAN},
        atasMode: {type: Type.STRING, enum: ['CONFLUENCE', 'STRICT', 'TRIGGER']},
        atasMinPressurePct: {type: Type.INTEGER},
        useDomWalls: {type: Type.BOOLEAN},
        useLivePocVaLevels: {type: Type.BOOLEAN},
        slMode: {type: Type.STRING, enum: ['ATR', 'FIXED']},
        slAtrMult: {type: Type.NUMBER},
        slMinDollars: {type: Type.NUMBER},
        slMaxDollars: {type: Type.NUMBER},
        fixedSlDollars: {type: Type.NUMBER},
        rrRatio: {type: Type.NUMBER},
        baseConfidence: {type: Type.INTEGER},
      },
      required: [
        'name',
        'description',
        'direction',
        'trendMode',
        'hmaPeriod',
        'emaFast',
        'emaSlow',
        'adxMin',
        'requireDiAlign',
        'antiSpikeAtrRatio',
        'useLiquiditySweep',
        'sweepLookback',
        'sweepRequireNoCloseBreak',
        'sweepRequireDiscountPremium',
        'useFvgReload',
        'fvgLegLookback',
        'reloadMinPct',
        'reloadMaxPct',
        'useVwapPullback',
        'useEmaMomentum',
        'useRsiReversion',
        'rsiOversold',
        'rsiOverbought',
        'rsiBuyMax',
        'rsiSellMin',
        'useBollingerReversion',
        'bbPeriod',
        'bbStdDev',
        'useDonchianBreakout',
        'breakoutLookback',
        'usePocRetest',
        'pocLookback',
        'requireCandleReclaim',
        'useAtasFlow',
        'atasMode',
        'atasMinPressurePct',
        'useDomWalls',
        'useLivePocVaLevels',
        'slMode',
        'slAtrMult',
        'slMinDollars',
        'slMaxDollars',
        'fixedSlDollars',
        'rrRatio',
        'baseConfidence',
      ],
    },
  },
  required: ['rationale', 'watchSummary', 'actionSummary', 'strategy'],
};

const SYSTEM_INSTRUCTION = `You are a senior XAU/USD (Spot Gold) quantitative trading strategist designing mechanical rules for an autonomous trading bot.
Convert the trader's natural-language instructions (often written in Slovak or English) about WHAT the bot should watch and WHAT it should do into an exact JSON strategy specification.

Gold (XAU/USD) technical mechanics & parameter bounds:
- direction: 'BOTH' (default), 'LONG_ONLY', or 'SHORT_ONLY'.
- trendMode:
  * 'HMA_SLOPE': Zero-Lag Hull Moving Average slope filter (hmaPeriod 20-80, default 55). Great for smooth trend direction without whipsaws.
  * 'EMA_CROSS': Fast EMA > Slow EMA filter (emaFast 5-20, emaSlow 15-60).
  * 'PRICE_VS_VWAP': Price above rolling VWAP allows longs, below allows shorts.
  * 'STRUCTURE_HH_HL': Swing Market Structure filter — Higher Highs + Higher Lows allows longs, Lower Highs + Lower Lows allows shorts.
  * 'NONE': Allow trades without directional trend filter (best for pure mean-reversion or two-sided S/R plays).
- adxMin: 0 to disable, 14-22 for moderate trend filtering, 22-30 for strict trend only.
- requireDiAlign: true to require +DI > -DI for longs and -DI > +DI for shorts.
- antiSpikeAtrRatio: 0 = off, 1.6-2.2 pauses entries during extreme spike bars (ATR14 / ATR50).
- Entry Triggers (enable 1-3 coherent triggers matching what the user wants):
  * usePocRetest: Volume Profile Point of Control (POC) over pocLookback bars (default 48). Waits for price to retest POC and reject/hold (buy on bounce above POC, sell on failed breakout/rejection below POC).
  * useLiquiditySweep: Stop-hunt wick sweep below/above swing range (sweepLookback 8-24, sweepRequireNoCloseBreak, sweepRequireDiscountPremium).
  * useFvgReload: Impulse leg Fair Value Gap + retracement into reloadMinPct..reloadMaxPct (e.g. 58..82%).
  * useVwapPullback: Pullback to rolling VWAP with reclaim close.
  * useEmaMomentum: Fast/Slow EMA cross or pullback continuation along trend.
  * useRsiReversion: Mean reversion when RSI <= rsiOversold (25-38) or >= rsiOverbought (62-75).
  * useBollingerReversion: Touch/pierce Bollinger Bands (bbPeriod 14-30, bbStdDev 1.8-2.6) + snap-back close.
  * useDonchianBreakout: Breakout above/below N-bar high/low (breakoutLookback 10-30).
  * requireCandleReclaim: Require confirmation candle close in entry direction.
- Live ATAS Footprint, Order Flow & DOM Level 2 Filters:
  * useAtasFlow: Enables ATAS Footprint analysis (Stacked Imbalance, Bid/Ask Absorption, CVD Divergence, live Buy/Sell Tape Pressure).
  * atasMode: 'CONFLUENCE' (boost/veto alongside triggers), 'STRICT' (require aligned ATAS flow), or 'TRIGGER' (ATAS Stacked Imbalance / Absorption / CVD Divergence fires entries directly).
  * atasMinPressurePct: 50-75 (default 56) minimum dominant buyer/seller pressure %.
  * useDomWalls: Enables DOM Level 2 orderbook wall & spoof velocity filter (blocks entries into STACKING_ASKS/BIDS or PULLING_BIDS/ASKS).
  * useLivePocVaLevels: When usePocRetest is enabled, also uses live session ATAS POC / VAH / VAL levels.
- Risk Bracket:
  * slMode: 'ATR' (recommended across 5m/15m/1H/4H, slAtrMult 1.1-2.2, slMinDollars 4-10, slMaxDollars 16-32) or 'FIXED' (fixedSlDollars 5-25).
  * rrRatio: Reward-to-Risk ratio (1.4 to 3.0; 1.8-2.3 is realistic for gold).
  * baseConfidence: 68-84 (default 76).

Respond in the same language as the user's prompt (Slovak if the prompt is Slovak, otherwise English) for rationale, watchSummary, actionSummary, name, and description. Keep numeric parameters realistic so the strategy actually produces quality trades in walk-forward backtests.`;

export async function generateAiStrategySpec(
  req: AiStrategyRequest,
  apiKeyOverride?: string,
): Promise<GeneratedAiStrategyResult> {
  let apiKey = (apiKeyOverride ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (
    (!apiKey || apiKey === 'MY_GEMINI_API_KEY') &&
    !apiKeyOverride &&
    !process.env.VITEST &&
    process.env.NODE_ENV !== 'test'
  ) {
    const envPath = path.resolve(process.cwd(), '.env');
    if (fs.existsSync(envPath)) {
      dotenv.config({path: envPath, override: true});
      apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
    }
  }
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new AiStrategyError(
      'GEMINI_API_KEY nie je nastavený. Otvorte v AI Studio panel Settings > Secrets a pridajte secret s názvom GEMINI_API_KEY (alebo ho zapíšte do súboru .env).',
      400,
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {'User-Agent': 'aistudio-build'},
      timeout: 15_000,
    },
  });

  const contextLines = [
    `Trader request: ${req.prompt}`,
    req.preferredTimeframe ? `Preferred test timeframe: ${req.preferredTimeframe}` : null,
    req.focusModules?.length ? `Requested watch modules: ${req.focusModules.join(', ')}` : null,
    req.currentSpec ? `Current draft config JSON: ${JSON.stringify(req.currentSpec)}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const MODEL_PLANS = [
    {
      model: 'gemini-4-hydrogen',
      attempts: 1,
      thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
    },
    {
      model: 'gemini-3.1-flash-lite',
      attempts: 2,
      thinkingConfig: undefined,
    },
  ] as const;
  let lastError: unknown = null;

  for (const plan of MODEL_PLANS) {
    for (let attempt = 0; attempt < plan.attempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: plan.model,
          contents: contextLines,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: STRATEGY_RESPONSE_SCHEMA,
            ...(plan.thinkingConfig ? {thinkingConfig: plan.thinkingConfig} : {}),
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new AiStrategyError('Gemini AI nevrátilo žiadnu odpoveď.', 500);
        }

        const parsed = JSON.parse(rawText) as {
          strategy?: Partial<CustomAiStrategyConfig>;
          rationale?: string;
          watchSummary?: string;
          actionSummary?: string;
        };

        if (!parsed || typeof parsed !== 'object' || !parsed.strategy) {
          throw new AiStrategyError('Gemini AI vrátilo neplatnú štruktúru stratégie.', 500);
        }

        const normalized = normalizeCustomStrategy({
          ...parsed.strategy,
          aiPrompt: req.prompt,
          updatedAt: Date.now(),
        });

        return {
          strategy: normalized,
          rationale: typeof parsed.rationale === 'string' && parsed.rationale.trim()
            ? parsed.rationale.trim()
            : normalized.description,
          watchSummary: typeof parsed.watchSummary === 'string' && parsed.watchSummary.trim()
            ? parsed.watchSummary.trim()
            : `Trend: ${normalized.trendMode} · ADX >= ${normalized.adxMin}`,
          actionSummary: typeof parsed.actionSummary === 'string' && parsed.actionSummary.trim()
            ? parsed.actionSummary.trim()
            : `${normalized.slMode} SL · ${normalized.rrRatio.toFixed(1)}R`,
        };
      } catch (err) {
        if (err instanceof AiStrategyError) throw err;
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const lower = msg.toLowerCase();
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          lower.includes('high demand') ||
          msg.includes('500') ||
          lower.includes('fetch failed') ||
          lower.includes('timeout') ||
          lower.includes('aborted') ||
          lower.includes('etimedout');
        if (!isTransient) {
          if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
            throw new AiStrategyError(
              'Gemini API kľúč bol odmietnutý (neplatný alebo chýbajúce oprávnenia). Skontroluj GEMINI_API_KEY v Settings > Secrets alebo .env.',
              400,
            );
          }
          throw new AiStrategyError(`AI generovanie zlyhalo: ${msg}`, 500);
        }
        if (attempt + 1 < plan.attempts) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }
    }
  }

  const finalMsg = lastError instanceof Error ? lastError.message : 'Unknown Gemini API failure';
  throw new AiStrategyError(
    `AI modely sú momentálne preťažené (skús znova o chvíľu): ${finalMsg}`,
    429,
  );
}
