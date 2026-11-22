import React, {useEffect, useId, useMemo, useRef, useState} from 'react';
import {
  Activity,
  BookmarkPlus,
  Bot,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  Rocket,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  CUSTOM_STRATEGY_PRESETS,
  DEFAULT_CUSTOM_STRATEGY,
  evaluateCustomStrategy,
  normalizeCustomStrategy,
  type CustomLiveFlowContext,
} from '../services/customStrategyEngine';
import {analyzeOrderFlow} from '../services/orderFlowAnalyzer';
import {formatCurrency, formatPrice} from '../services/tradingMath';
import {evaluateXauBotSignal, runWalkForwardBacktest} from '../services/xauBot';
import type {
  BacktestReport,
  Candle,
  CustomAiStrategyConfig,
  CustomStrategyAtasMode,
  CustomStrategyDirection,
  CustomStrategySlMode,
  CustomStrategyTrendMode,
  EconomicCalendarSnapshot,
  InstitutionalGoldContext,
  Instrument,
  MacroGoldContext,
  MarketPrint,
  PendingOrder,
  SavedCustomStrategy,
  Timeframe,
  XauBotConfig,
} from '../types/trading';

interface StrategyLabViewProps {
  xauInstrument: Instrument | null;
  xauCandles: Candle[];
  xauRecentPrints?: MarketPrint[];
  pendingOrders?: PendingOrder[];
  timeframeLabel?: string;
  config: XauBotConfig;
  server247Enabled: boolean;
  isOnline: boolean;
  mtfCandles?: Partial<Record<Timeframe, Candle[]>>;
  macro?: MacroGoldContext | null;
  institutional?: InstitutionalGoldContext | null;
  calendar?: EconomicCalendarSnapshot | null;
  onApplyStrategy: (nextConfig: XauBotConfig) => Promise<void>;
  onDeployAndStart247: (nextConfig: XauBotConfig) => Promise<boolean>;
  onPauseBot: () => Promise<void>;
}

type BacktestTimeframe = '5m' | '15m' | '1H' | '4H';
type BacktestDepth = 220 | 500 | 1500 | 2500;

const STORAGE_KEY = 'kestrel_custom_strategies_v1';

const BACKTEST_TIMEFRAMES: BacktestTimeframe[] = ['5m', '15m', '1H', '4H'];
const BACKTEST_DEPTHS: Array<{value: BacktestDepth; label: string}> = [
  {value: 220, label: '220'},
  {value: 500, label: '500'},
  {value: 1500, label: '1,500'},
  {value: 2500, label: '2,500'},
];

const FOCUS_MODULE_OPTIONS: Array<{id: string; label: string; tip: string}> = [
  {
    id: 'atas_footprint',
    label: 'ATAS Footprint & Delta',
    tip: 'Zahrnie živý ATAS Order Flow: Stacked Imbalance, Absorpciu na okrajoch, CVD divergenciu a pomer nákupného/predajného tlaku.',
  },
  {
    id: 'dom_walls',
    label: 'DOM L2 Steny',
    tip: 'Sleduje hĺbku objednávok (Level 2 DOM), rýchlosť ukladania/sťahovania stien (stacking/pulling) a top-5 bid/ask prevahu.',
  },
  {
    id: 'live_vp_levels',
    label: 'Live VAH/VAL/POC',
    tip: 'Využije živý 18-riadkový Volume Profile (POC, Value Area High a Low) namiesto orientačného lokálneho profilu.',
  },
  {
    id: 'structure_hh_hl',
    label: 'HH/HL Štruktúra',
    tip: 'Určuje trend podľa rastúcich vrcholov a dien (Higher High / Higher Low) pre nákup a Lower High / Lower Low pre predaj.',
  },
  {
    id: 'poc_retest',
    label: 'POC Retest',
    tip: 'Hľadá návrat ceny k Point of Control (hladine s najvyšším zobchodovaným objemom) a odraz od nej.',
  },
  {
    id: 'liquidity_sweep',
    label: 'Liquidity Sweep',
    tip: 'Čaká na vybratie likvidity (stop-hunt knotom nad/pod nedávne extrémy) a rýchly návrat ceny do pásma.',
  },
  {
    id: 'fvg_reload',
    label: 'FVG + Reload',
    tip: 'Vyhľadáva Fair Value Gap (nerovnováhu po silnom impulze) kombinovaný s návratom do 50–85% Fibonacci zóny.',
  },
  {
    id: 'vwap_pullback',
    label: 'VWAP Pullback',
    tip: 'Obchoduje návrat ceny k priemernej cene váženej objemom (VWAP) a pokračovanie v smere trendu.',
  },
  {
    id: 'ema_momentum',
    label: 'EMA Momentum',
    tip: 'Sleduje zarovnanie a prekríženie rýchleho a pomalého EMA priemeru s potvrdením hybnosti.',
  },
  {
    id: 'rsi_reversion',
    label: 'RSI Extrémy',
    tip: 'Hľadá prepredané/prekúpené extrémy RSI na zachytenie krátkodobých obratov alebo filtrovanie prepálených vstupov.',
  },
  {
    id: 'bollinger',
    label: 'Bollinger Bands',
    tip: 'Spúšťa protitrendové vstupy po dotyku a odraze od horného/dolného Bollinger pásma.',
  },
  {
    id: 'donchian_breakout',
    label: 'Range Breakout',
    tip: 'Vstupuje pri čistom prieraze lokálneho cenového maxima/minima za zvolený počet sviečok.',
  },
  {
    id: 'hma_trend',
    label: 'HMA Trend',
    tip: 'Používa Hull Moving Average ako rýchly trendový filter s minimálnym oneskorením.',
  },
  {
    id: 'adx_filter',
    label: 'ADX Filter',
    tip: 'Blokuje vstupy počas slabého bočného trhu (chop) pomocou sily trendu ADX(14).',
  },
];

const PROMPT_EXAMPLES: Array<{label: string; text: string}> = [
  {
    label: 'ATAS Footprint + DOM',
    text: 'Sleduj živý ATAS Footprint (Stacked Imbalance, Absorpciu alebo CVD divergenciu) spolu s Volume Profile VAH/VAL/POC a DOM Level 2 stenami. Keď je nákupný ATAS tlak nad 58% pri odraze od VAL/POC a DOM neukazuje ask stenu proti nám, vstúp s 2.0R cieľom.',
  },
  {
    label: 'HH/HL + POC Retest',
    text: 'Sleduj štruktúru trhu (Higher High a Higher Low pre Long, Lower High a Lower Low pre Short), pozri sa na Volume Profile POC, počkaj na retest POC úrovne a ak cena neprejde cez POC a odrazí sa, vstúp do smeru s 2.0R cieľom.',
  },
  {
    label: 'CLS Sweep + 2.1R',
    text: 'Sleduj hlavný trend cez HMA(55) a ADX>=16. Keď cena spraví wick liquidity sweep pod 12-sviečkové low bez uzavretia pod ním a vráti sa nad neho v Discount zóne, nakúp s 2.1R ATR stop-lossom.',
  },
  {
    label: 'VWAP + EMA Pullback',
    text: 'Obchoduj iba v smere EMA 9/21 trendu. Sleduj návrat ceny k VWAP a keď sviečka uzavrie späť v smere trendu s RSI medzi 32 a 68, otvor pozíciu s 1.9R cieľom.',
  },
  {
    label: 'BB + RSI Reversion Scalp',
    text: 'Hľadaj obraty po prepálení: keď sa cena dotkne Bollinger Bands (20, 2.0) a RSI je pod 34 (pre Long) alebo nad 66 (pre Short) a sviečka sa otočí, vstupuj s cieľom 1.6R.',
  },
];

const InfoTooltip: React.FC<{
  text: string;
  align?: 'left' | 'center' | 'right';
}> = ({text, align = 'center'}) => {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const posClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <span
      className="relative inline-flex items-center align-middle shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label="Vysvetlenie nastavenia"
        aria-describedby={open ? tooltipId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
        className="inline-flex items-center justify-center rounded-full p-0.5 text-slate-400 hover:text-blue-500 focus:text-blue-500 focus:outline-none cursor-help transition-colors"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute bottom-full mb-1.5 z-50 w-60 sm:w-64 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] font-normal leading-relaxed text-slate-100 shadow-lg text-left ${posClass}`}
        >
          {text}
        </span>
      )}
    </span>
  );
};

const LabelWithTip: React.FC<{
  label: string;
  tip: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
}> = ({label, tip, align = 'left', className = 'text-[11px] text-slate-500 dark:text-slate-400 mb-1'}) => (
  <div className={`flex items-center gap-1 ${className}`}>
    <span>{label}</span>
    <InfoTooltip text={tip} align={align} />
  </div>
);

function loadSavedLibrary(): SavedCustomStrategy[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x === 'object' && x.spec)
      .map((x) => ({
        id: String(x.id || `cs-${Date.now()}`),
        spec: normalizeCustomStrategy(x.spec),
        rationale: typeof x.rationale === 'string' ? x.rationale : undefined,
        watchSummary: typeof x.watchSummary === 'string' ? x.watchSummary : undefined,
        actionSummary: typeof x.actionSummary === 'string' ? x.actionSummary : undefined,
        savedAt: typeof x.savedAt === 'number' ? x.savedAt : Date.now(),
      }));
  } catch {
    return [];
  }
}

export const StrategyLabView: React.FC<StrategyLabViewProps> = ({
  xauInstrument,
  xauCandles,
  xauRecentPrints = [],
  pendingOrders = [],
  timeframeLabel = '15m',
  config,
  server247Enabled,
  isOnline,
  mtfCandles,
  macro,
  institutional,
  calendar,
  onApplyStrategy,
  onDeployAndStart247,
  onPauseBot,
}) => {
  const [draft, setDraft] = useState<CustomAiStrategyConfig>(() =>
    normalizeCustomStrategy(config.customStrategy ?? DEFAULT_CUSTOM_STRATEGY),
  );
  const [execDraft, setExecDraft] = useState(() => ({
    lotSize: config.lotSize,
    minConfidence: config.minConfidence,
    maxConcurrentPositions: config.maxConcurrentPositions,
    cooldownSeconds: config.cooldownSeconds,
    autoBreakEvenEnabled: config.autoBreakEvenEnabled,
    partialTpEnabled: config.partialTpEnabled,
    useOrderFlowConfluence: config.useOrderFlowConfluence,
    useMtfConfluence: config.useMtfConfluence,
    useMacroConfluence: config.useMacroConfluence,
    useSessionSpreadGuard: config.useSessionSpreadGuard,
    useNewsGuard: config.useNewsGuard,
    useKillzonesOnly: config.useKillzonesOnly ?? false,
  }));

  const [aiPrompt, setAiPrompt] = useState(
    () => config.customStrategy?.aiPrompt || '',
  );
  const [focusModules, setFocusModules] = useState<string[]>([
    'liquidity_sweep',
    'vwap_pullback',
    'hma_trend',
  ]);
  const [aiTf, setAiTf] = useState<BacktestTimeframe>('15m');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotes, setAiNotes] = useState<{
    rationale: string;
    watchSummary: string;
    actionSummary: string;
  } | null>(null);

  const [savedLibrary, setSavedLibrary] = useState<SavedCustomStrategy[]>(loadSavedLibrary);

  const [btTimeframe, setBtTimeframe] = useState<BacktestTimeframe>(
    timeframeLabel === '5m' || timeframeLabel === '15m' || timeframeLabel === '1H' || timeframeLabel === '4H'
      ? timeframeLabel
      : '15m',
  );
  const [btDepth, setBtDepth] = useState<BacktestDepth>(1500);
  const [btLoading, setBtLoading] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);
  const [backtestReport, setBacktestReport] = useState<BacktestReport | null>(null);
  const backtestCardRef = useRef<HTMLElement | null>(null);

  const [deploying, setDeploying] = useState(false);
  const [deployFeedback, setDeployFeedback] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedLibrary));
    } catch {
      // Ignore storage quota issues
    }
  }, [savedLibrary]);

  const updateDraft = (patch: Partial<CustomAiStrategyConfig>) => {
    setDraft((prev) => normalizeCustomStrategy({...prev, ...patch}));
  };

  const toggleFocusModule = (id: string) => {
    setFocusModules((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const buildTargetBotConfig = (enableNow?: boolean): XauBotConfig => {
    const cleanSpec = normalizeCustomStrategy({...draft, aiPrompt, updatedAt: Date.now()});
    const approxSl =
      cleanSpec.slMode === 'FIXED'
        ? cleanSpec.fixedSlDollars
        : Math.max(cleanSpec.slMinDollars, Math.min(cleanSpec.slMaxDollars, 8));
    return {
      ...config,
      ...execDraft,
      strategy: 'CUSTOM_AI',
      stopLossDollars: Number(approxSl.toFixed(2)),
      takeProfitDollars: Number((approxSl * cleanSpec.rrRatio).toFixed(2)),
      customStrategy: cleanSpec,
      enabled: enableNow !== undefined ? enableNow : config.enabled,
    };
  };

  const handleGenerateAi = async () => {
    if (!isOnline) {
      setAiError('AI generátor vyžaduje online spojenie so serverom.');
      return;
    }
    const trimmed = aiPrompt.trim();
    if (trimmed.length < 4) {
      setAiError('Napíš aspoň stručný popis, čo má bot sledovať a ako má obchodovať.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const callEndpoint = async () => {
        const res = await fetch('/api/bot/ai-strategy', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            prompt: trimmed,
            preferredTimeframe: aiTf,
            focusModules,
            currentSpec: draft,
          }),
        });
        const rawText = await res.text();
        return {res, rawText};
      };

      let {res, rawText} = await callEndpoint();
      // If container/server just restarted after .env/secret change, nginx may briefly serve warmup.html as HTTP 200
      if (rawText.includes('Starting Server') || res.status === 502 || res.status === 503 || res.status === 504) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        ({res, rawText} = await callEndpoint());
      }

      let data: {
        strategy?: CustomAiStrategyConfig;
        rationale?: string;
        watchSummary?: string;
        actionSummary?: string;
        error?: string;
        details?: string[];
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        if (rawText.includes('Cookie check')) {
          throw new Error(
            'Vypršala relácia prehliadača v náhľade. Obnov stránku (F5) a skús znova.',
          );
        }
        if (rawText.includes('Starting Server')) {
          throw new Error(
            'Server sa práve reštartoval po uložení nastavení. Počkaj 3 sekundy a klikni znova.',
          );
        }
        throw new Error(
          `Server vrátil neplatnú odpoveď (HTTP ${res.status}). Skús obnoviť stránku (F5) a kliknúť znova.`,
        );
      }
      if (!res.ok || !data.strategy) {
        const msg =
          data.details?.length ? data.details.join('; ') : data.error || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      const nextSpec = normalizeCustomStrategy(data.strategy);
      setDraft(nextSpec);
      setAiNotes({
        rationale: data.rationale || nextSpec.description,
        watchSummary: data.watchSummary || '',
        actionSummary: data.actionSummary || '',
      });
      setBtTimeframe(aiTf);
      setDeployFeedback(null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Nepodarilo sa vygenerovať stratégiu.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRunBacktest = async (overrideTf?: BacktestTimeframe) => {
    if (!xauInstrument || btLoading) return;
    const targetTf = overrideTf ?? btTimeframe;
    if (overrideTf) setBtTimeframe(overrideTf);
    setBtError(null);

    const testConfig = buildTargetBotConfig(false);

    if (btDepth === 220 && targetTf === timeframeLabel && xauCandles.length >= 35) {
      setBacktestReport(
        runWalkForwardBacktest(xauInstrument, xauCandles, testConfig, targetTf),
      );
      return;
    }

    if (!isOnline) {
      if (xauCandles.length >= 35) {
        setBtError(`Offline: testované na ${xauCandles.length} lokálnych ${timeframeLabel} sviečkach.`);
        setBacktestReport(
          runWalkForwardBacktest(xauInstrument, xauCandles, testConfig, timeframeLabel),
        );
      } else {
        setBtError('Offline: pripoj sa pre načítanie histórie XAU/USD.');
      }
      return;
    }

    setBtLoading(true);
    try {
      const res = await fetch(
        `/api/candles/${encodeURIComponent(xauInstrument.symbol)}?timeframe=${encodeURIComponent(targetTf)}&limit=${btDepth}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as {candles?: Candle[]; timeframe?: string};
      const loaded = Array.isArray(payload.candles) ? payload.candles : [];
      if (loaded.length < 35) {
        throw new Error(`Nedostatok historických dát (${loaded.length} sviečok)`);
      }
      setBacktestReport(
        runWalkForwardBacktest(
          xauInstrument,
          loaded,
          testConfig,
          payload.timeframe || targetTf,
        ),
      );
    } catch (err) {
      setBtError(
        `Načítanie histórie zlyhalo (${err instanceof Error ? err.message : 'neznáma chyba'}).`,
      );
    } finally {
      setBtLoading(false);
    }
  };

  const handleApplyToCurrentBot = async () => {
    setDeploying(true);
    setDeployFeedback(null);
    try {
      const nextCfg = buildTargetBotConfig(config.enabled);
      await onApplyStrategy(nextCfg);
      setDeployFeedback(
        `Stratégia "${nextCfg.customStrategy?.name}" bola uložená a aktivovaná ako hlavná stratégia bota.`,
      );
    } finally {
      setDeploying(false);
    }
  };

  const handleDeployAndStart247 = async () => {
    setDeploying(true);
    setDeployFeedback(null);
    try {
      const nextCfg = buildTargetBotConfig(true);
      const ok = await onDeployAndStart247(nextCfg);
      if (ok) {
        setDeployFeedback(
          `Nasadené v produkcii: "${nextCfg.customStrategy?.name}" teraz beží na 24/7 Server Botovi.`,
        );
      } else {
        setDeployFeedback('Nasadenie na 24/7 server zlyhalo — skontroluj pripojenie alebo limity.');
      }
    } finally {
      setDeploying(false);
    }
  };

  const handleSaveToLibrary = () => {
    const clean = normalizeCustomStrategy({...draft, aiPrompt, updatedAt: Date.now()});
    const entry: SavedCustomStrategy = {
      id: `cs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      spec: clean,
      rationale: aiNotes?.rationale,
      watchSummary: aiNotes?.watchSummary,
      actionSummary: aiNotes?.actionSummary,
      savedAt: Date.now(),
    };
    setSavedLibrary((prev) => [entry, ...prev].slice(0, 20));
    setDeployFeedback(`Uložené do knižnice: "${clean.name}"`);
  };

  const xauOrderFlow = useMemo(() => {
    if (!xauInstrument || xauCandles.length < 20) return null;
    return analyzeOrderFlow(
      xauInstrument,
      xauCandles,
      xauRecentPrints,
      pendingOrders,
      institutional,
    );
  }, [xauInstrument, xauCandles, xauRecentPrints, pendingOrders, institutional]);

  const liveFlowContext = useMemo<CustomLiveFlowContext | null>(() => {
    if (!xauOrderFlow && !institutional) return null;
    return {
      buyPressurePct: xauOrderFlow?.buyPressurePct,
      sellPressurePct: xauOrderFlow?.sellPressurePct,
      bookImbalancePct: xauOrderFlow?.bookImbalancePct,
      stackedImbalance: xauOrderFlow?.stackedImbalance,
      absorptionSignal: xauOrderFlow?.absorptionSignal,
      cvdDivergence: xauOrderFlow?.cvdDivergence,
      pocPrice: xauOrderFlow?.pocPrice,
      vahPrice: xauOrderFlow?.vahPrice,
      valPrice: xauOrderFlow?.valPrice,
      l2Top5BidPct: institutional?.l2Top5BidPct,
      l2FullBidPct: institutional?.l2FullBidPct,
      l2MicroTiltDollars: institutional?.l2MicroTiltDollars,
      l2WallVelocity: institutional?.l2WallVelocity,
      paxgBuyPct: institutional?.paxgBuyPct,
    };
  }, [xauOrderFlow, institutional]);

  const liveDraftEval = useMemo(() => {
    if (xauCandles.length < 22) return null;
    return evaluateCustomStrategy(xauCandles, draft, liveFlowContext);
  }, [xauCandles, draft, liveFlowContext]);

  const fullBotPreview = useMemo(() => {
    if (!xauInstrument || xauCandles.length < 22) return null;
    return evaluateXauBotSignal(
      xauInstrument,
      xauCandles,
      buildTargetBotConfig(false),
      15,
      xauRecentPrints,
      pendingOrders,
      {
        mtfCandles,
        macro,
        institutional,
        calendar,
      },
    );
  }, [
    xauInstrument,
    xauCandles,
    xauRecentPrints,
    pendingOrders,
    draft,
    execDraft,
    mtfCandles,
    macro,
    institutional,
    calendar,
  ]);

  const customBacktestRow = useMemo(
    () => backtestReport?.results.find((r) => r.strategy === 'CUSTOM_AI') ?? null,
    [backtestReport],
  );

  const isCustomActiveInProd = config.strategy === 'CUSTOM_AI';

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Strategy Lab · Vlastná Stratégia Bota
            </h1>
            <span className="text-xs text-slate-400">·</span>
            <span
              className={`text-xs font-mono font-semibold ${
                isCustomActiveInProd && config.enabled
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : isCustomActiveInProd
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isCustomActiveInProd && config.enabled
                ? `PRODUKCIA AKTÍVNA (${server247Enabled ? '24/7 Server' : 'Browser'})`
                : isCustomActiveInProd
                ? 'VYBRANÁ · POZASTAVENÁ'
                : `AKTÍVNA INÁ STRATÉGIA (${config.strategy})`}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Popíš vlastnými slovami čo má bot sledovať a robiť cez Gemini AI, dolaď si parametre ručne, otestuj walk-forward backtest a nasaď priamo do 24/7 produkcie.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSaveToLibrary}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#263042] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1B2232] cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-blue-500" />
            <span>Uložiť do knižnice</span>
          </button>

          {config.enabled && (
            <button
              type="button"
              disabled={!isOnline || deploying}
              onClick={() => void onPauseBot()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pozastaviť Bota</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: AI Designer + Manual Rule Builder + Saved Presets */}
        <div className="lg:col-span-7 space-y-4">
          {/* Card 1: AI Strategy Designer */}
          <section className="rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1E2636] pb-2.5">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-blue-500 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    1. AI Generátor Stratégie (Gemini)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Popíš v slovenčine alebo angličtine, podľa akých signálov má bot pozerať a aké pravidlá vykonať.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Primárny TF</span>
                  <InfoTooltip
                    align="right"
                    text="Hlavný grafový timeframe (5m skalping, 15m vnútrodenný, 1H/4H swing), na ktorý Gemini prispôsobí periódy indikátorov a ATAS filtre."
                  />
                </span>
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-slate-200 dark:border-[#263042] bg-slate-50 dark:bg-[#0D1119]">
                  {BACKTEST_TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setAiTf(tf)}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded-md cursor-pointer ${
                        aiTf === tf
                          ? 'bg-white dark:bg-[#1C2434] text-slate-900 dark:text-white font-semibold'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <LabelWithTip
                label="Popis stratégie (čo sledovať, kedy vstúpiť, aký SL/TP použiť)"
                tip="Vlastnými slovami popíš logiku vstupu, trendu, ATAS/order-flow potvrdenia a pomer rizika k zisku (napr. 2.0R). Gemini to preloží do konkrétnych pravidiel nižšie."
              />
              <textarea
                rows={3}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Napr.: Sleduj trend cez HMA(55) a ADX >= 16. Keď cena vyberie likviditu pod predchádzajúce minimum iba knotom bez close prierazu a potvrdí to ATAS nákupná absorpcia, otvor Long s 2.0R a ATR stop-lossom..."
                className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            {/* Focus Modules & Prompt Starters */}
            <div className="space-y-2">
              <LabelWithTip
                label="Čo má bot preferenčne sledovať (voliteľné zameranie pre AI):"
                tip="Vyber moduly, na ktoré sa má AI zamerať pri návrhu parametrov. Podrž myšou alebo klikni na ikonu ? pri každom module pre detail."
                className="text-[11px] text-slate-500 dark:text-slate-400"
              />
              <div className="flex flex-wrap gap-1.5">
                {FOCUS_MODULE_OPTIONS.map((m) => {
                  const selected = focusModules.includes(m.id);
                  return (
                    <div key={m.id} className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => toggleFocusModule(m.id)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                          selected
                            ? 'border-blue-500/50 bg-blue-500/12 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                      <InfoTooltip text={m.tip} />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Príklady</span>
                  <InfoTooltip text="Kliknutím na príklad sa textové pole predvyplní overeným zadaním, ktoré si potom môžeš upraviť pred generovaním cez AI." />
                </span>
                {PROMPT_EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => setAiPrompt(ex.text)}
                    className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-[#263042] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1B2232] cursor-pointer"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={aiLoading || !isOnline}
                onClick={() => void handleGenerateAi()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
              >
                {aiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Cpu className="w-3.5 h-3.5" />
                )}
                <span>{aiLoading ? 'AI navrhuje stratégiu...' : 'Navrhnúť stratégiu cez AI'}</span>
              </button>
            </div>

            {aiError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {aiError}
              </div>
            )}

            {aiNotes && (
              <div className="rounded-lg border border-blue-500/30 bg-blue-500/8 p-3 space-y-2.5 text-xs">
                <div className="font-semibold text-blue-700 dark:text-blue-300">
                  AI Návrh: {draft.name}
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                  {aiNotes.rationale}
                </p>
                {(aiNotes.watchSummary || aiNotes.actionSummary) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    {aiNotes.watchSummary && (
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Sleduje:{' '}
                        </span>
                        {aiNotes.watchSummary}
                      </div>
                    )}
                    {aiNotes.actionSummary && (
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          Akcia &amp; Risk:{' '}
                        </span>
                        {aiNotes.actionSummary}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-blue-500/20">
                  <button
                    type="button"
                    disabled={!xauInstrument || btLoading}
                    onClick={() => {
                      backtestCardRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
                      void handleRunBacktest(aiTf);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 cursor-pointer tabular-nums"
                  >
                    {btLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {btLoading
                        ? 'Spúšťam backtest...'
                        : `Otestovať v Backteste (${btDepth.toLocaleString()}×${aiTf})`}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={deploying}
                    onClick={() => void handleApplyToCurrentBot()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 disabled:opacity-45 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Použiť ako stratégiu bota</span>
                  </button>

                  <button
                    type="button"
                    disabled={deploying || !isOnline}
                    onClick={() => void handleDeployAndStart247()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-45 cursor-pointer"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    <span>Nasadiť &amp; Spustiť 24/7</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Card 2: Manual Parameter Tuning */}
          <section className="rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E2636] pb-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    2. Ručné Pravidlá &amp; Parametre Stratégie
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Každý parameter vygenerovaný AI (alebo predvolený) si vieš presne nastaviť a otestovať.
                  </p>
                </div>
              </div>
            </div>

            {/* Name & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <LabelWithTip
                  label="Názov stratégie"
                  tip="Vlastný názov, pod ktorým sa stratégia zobrazí v knižnici, backteste, grafoch aj logoch server bota."
                />
                <input
                  type="text"
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({...p, name: e.target.value}))}
                  onBlur={() => updateDraft({name: draft.name})}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <LabelWithTip
                  label="Povolený smer obchodov"
                  tip="BOTH otvára Long aj Short podľa pravidiel. LONG_ONLY povoľuje iba nákupy (užitočné pri silnom rastovom makro trende zlata), SHORT_ONLY iba predaje."
                />
                <select
                  value={draft.direction}
                  onChange={(e) =>
                    updateDraft({direction: e.target.value as CustomStrategyDirection})
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                >
                  <option value="BOTH">Oba smery (LONG &amp; SHORT)</option>
                  <option value="LONG_ONLY">Iba nákup (LONG ONLY)</option>
                  <option value="SHORT_ONLY">Iba predaj (SHORT ONLY)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <LabelWithTip
                  label="Poznámka / Popis pravidiel"
                  tip="Ľubovoľný popis pre tvoju evidenciu, ako stratégia funguje a na akom timeframe ju preferuješ."
                />
                <input
                  type="text"
                  maxLength={400}
                  value={draft.description}
                  onChange={(e) => setDraft((p) => ({...p, description: e.target.value}))}
                  onBlur={() => updateDraft({description: draft.description})}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Trend & Regime Filters */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>Podľa čoho určuje smer a kvalitu trhu (Trend &amp; Regime Filter)</span>
                <InfoTooltip text="Tieto filtre rozhodujú, či má trh jasný smer a zdravú volatilitu ešte predtým, než sa vôbec vyhodnotí vstupný signál." />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="col-span-2">
                  <LabelWithTip
                    label="Trend Filter"
                    tip="HMA_SLOPE: sklon rýchleho HMA. STRUCTURE_HH_HL: swingová štruktúra HH/HL vs LH/LL. EMA_CROSS: poloha EMA Fast/Slow. PRICE_VS_VWAP: cena nad/pod VWAP. NONE: obchoduje oba smery bez smerového filtra."
                  />
                  <select
                    value={draft.trendMode}
                    onChange={(e) =>
                      updateDraft({trendMode: e.target.value as CustomStrategyTrendMode})
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                  >
                    <option value="HMA_SLOPE">HMA Sklon (Zero-Lag Trend)</option>
                    <option value="STRUCTURE_HH_HL">HH/HL &amp; LH/LL Štruktúra trhu</option>
                    <option value="EMA_CROSS">EMA Fast / Slow Kríženie</option>
                    <option value="PRICE_VS_VWAP">Cena nad / pod VWAP</option>
                    <option value="NONE">Bez trend filtra (Obojsmerne)</option>
                  </select>
                </div>

                <div>
                  <LabelWithTip
                    label="HMA Perióda"
                    tip="Počet sviečok pre Hull Moving Average (14–120). Nižšie číslo (21–35) reaguje rýchlejšie, 55–89 drží hladký hlavný trend."
                  />
                  <input
                    type="number"
                    min={14}
                    max={120}
                    value={draft.hmaPeriod}
                    onChange={(e) => updateDraft({hmaPeriod: Number(e.target.value)})}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <LabelWithTip
                    label="ADX Min (0=Off)"
                    tip="Minimálna sila trendu ADX(14). Odporúčané 12–18 na odfiltrovanie bočného pohybu (chop). 0 filter vypne (vhodné pre Bollinger/RSI obraty)."
                  />
                  <input
                    type="number"
                    min={0}
                    max={45}
                    value={draft.adxMin}
                    onChange={(e) => updateDraft({adxMin: Number(e.target.value)})}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <LabelWithTip
                    label="Anti-Spike ATR"
                    tip="Maximálny rozsah sviečky ako násobok ATR(14). Ak sviečka presiahne limit (napr. 1.8× ATR pri správe), vstup sa zablokuje aby si nenakupoval do vrcholu/dna. 0 = vypnuté."
                  />
                  <input
                    type="number"
                    min={0}
                    max={3.5}
                    step={0.1}
                    value={draft.antiSpikeAtrRatio}
                    onChange={(e) => updateDraft({antiSpikeAtrRatio: Number(e.target.value)})}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>

                <div className="flex items-end gap-1">
                  <button
                    type="button"
                    onClick={() => updateDraft({requireDiAlign: !draft.requireDiAlign})}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      draft.requireDiAlign
                        ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <div className="text-[11px] font-semibold">
                      +DI / -DI: {draft.requireDiAlign ? 'ON' : 'OFF'}
                    </div>
                  </button>
                  <InfoTooltip
                    align="right"
                    text="Vyžaduje potvrdenie smeru z indikátora DMI: +DI > -DI pre Long a -DI > +DI pre Short. Chráni pred obchodmi proti okamžitému tlaku kupcov/predajcov."
                  />
                </div>
              </div>
            </div>

            {/* Entry Trigger Modules */}
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <span>Vstupné spúšťače (čo presne spúšťa obchod)</span>
                  <InfoTooltip text="Aktivuj jeden alebo viac vstupných signálov (OR logika: stačí keď sa spustí ktorýkoľvek zapnutý modul v smere trend filtra). Viac zapnutých modulov zvyšuje confluenciu aj frekvenciu." />
                </div>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft({requireCandleReclaim: !draft.requireCandleReclaim})
                    }
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                      draft.requireCandleReclaim
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-[#242E42] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Potvrdenie reclaim sviečkou: {draft.requireCandleReclaim ? 'ON' : 'OFF'}
                  </button>
                  <InfoTooltip
                    align="right"
                    text="Vyžaduje potvrdenie uzatvorením sviečky: pre Long musí posledná sviečka uzavrieť býčie (alebo prelomiť high predošlej sviečky), pre Short medvedie. Znižuje falošné signály."
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {/* 1. Liquidity Sweep */}
                <div
                  className={`rounded-lg border p-2.5 space-y-2 ${
                    draft.useLiquiditySweep
                      ? 'border-blue-500/40 bg-blue-500/6'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <span>Liquidity Sweep (Stop-Hunt)</span>
                      <InfoTooltip text="Deteguje vybratie stop-lossov pod predchádzajúce minimá alebo nad maximá s následným odmietnutím (CLS/SMC model)." />
                    </span>
                    <button
                      type="button"
                      onClick={() => updateDraft({useLiquiditySweep: !draft.useLiquiditySweep})}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                        draft.useLiquiditySweep
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useLiquiditySweep ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  {draft.useLiquiditySweep && (
                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      <div>
                        <LabelWithTip
                          label="Lookback"
                          tip="Počet predchádzajúcich sviečok (5–35), z ktorých sa počíta swingové minimum/maximum na vybratie likvidity."
                          className="text-slate-500 mb-0.5"
                        />
                        <input
                          type="number"
                          min={5}
                          max={35}
                          value={draft.sweepLookback}
                          onChange={(e) =>
                            updateDraft({sweepLookback: Number(e.target.value)})
                          }
                          className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div className="flex items-end gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft({
                              sweepRequireNoCloseBreak: !draft.sweepRequireNoCloseBreak,
                            })
                          }
                          className={`w-full rounded border px-1.5 py-1 text-center cursor-pointer ${
                            draft.sweepRequireNoCloseBreak
                              ? 'border-blue-500/40 text-blue-600 dark:text-blue-400'
                              : 'border-slate-200 dark:border-[#242E42] text-slate-500'
                          }`}
                        >
                          Iba Knot: {draft.sweepRequireNoCloseBreak ? 'Áno' : 'Nie'}
                        </button>
                        <InfoTooltip text="Ak je Áno, predchádzajúca sviečka smie úroveň vybrať iba knotom (wick) — ak pod ňou uzavrela telom, signál je neplatný." />
                      </div>
                      <div className="flex items-end gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft({
                              sweepRequireDiscountPremium: !draft.sweepRequireDiscountPremium,
                            })
                          }
                          className={`w-full rounded border px-1.5 py-1 text-center cursor-pointer ${
                            draft.sweepRequireDiscountPremium
                              ? 'border-blue-500/40 text-blue-600 dark:text-blue-400'
                              : 'border-slate-200 dark:border-[#242E42] text-slate-500'
                          }`}
                        >
                          Disc/Prem: {draft.sweepRequireDiscountPremium ? 'Áno' : 'Nie'}
                        </button>
                        <InfoTooltip
                          align="right"
                          text="Long povolí iba v dolnej polovici (Discount) a Short iba v hornej polovici (Premium) aktuálneho rozpätia."
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. FVG Reload */}
                <div
                  className={`rounded-lg border p-2.5 space-y-2 ${
                    draft.useFvgReload
                      ? 'border-blue-500/40 bg-blue-500/6'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <span>FVG + Fib Reload Zóna</span>
                      <InfoTooltip text="Hľadá silný impulz s nevyplnenou Fair Value Gap medzerou a následnú korekciu do hlbokej Fibonacci reload zóny pred pokračovaním trendu." />
                    </span>
                    <button
                      type="button"
                      onClick={() => updateDraft({useFvgReload: !draft.useFvgReload})}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                        draft.useFvgReload
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useFvgReload ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  {draft.useFvgReload && (
                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      <div>
                        <LabelWithTip
                          label="Leg Bars"
                          tip="Počet sviečok (8–40), v ktorých sa hľadá nedávna impulzná vlna s FVG."
                          className="text-slate-500 mb-0.5"
                        />
                        <input
                          type="number"
                          min={8}
                          max={40}
                          value={draft.fvgLegLookback}
                          onChange={(e) =>
                            updateDraft({fvgLegLookback: Number(e.target.value)})
                          }
                          className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <LabelWithTip
                          label="Min %"
                          tip="Minimálna hĺbka Fibonacci korekcie impulzu v % (napr. 50 = od 50% retracementu)."
                          className="text-slate-500 mb-0.5"
                        />
                        <input
                          type="number"
                          min={25}
                          max={80}
                          value={draft.reloadMinPct}
                          onChange={(e) =>
                            updateDraft({reloadMinPct: Number(e.target.value)})
                          }
                          className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                        />
                      </div>
                      <div>
                        <LabelWithTip
                          label="Max %"
                          tip="Maximálna hĺbka korekcie v % (napr. 85 = hlbší návrat už neguje impulz)."
                          align="right"
                          className="text-slate-500 mb-0.5"
                        />
                        <input
                          type="number"
                          min={40}
                          max={95}
                          value={draft.reloadMaxPct}
                          onChange={(e) =>
                            updateDraft({reloadMaxPct: Number(e.target.value)})
                          }
                          className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. VWAP Pullback */}
                <div
                  className={`rounded-lg border p-2.5 flex items-center justify-between ${
                    draft.useVwapPullback
                      ? 'border-blue-500/40 bg-blue-500/6'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                  }`}
                >
                  <div>
                    <div className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <span>VWAP Pullback &amp; Odraz</span>
                      <InfoTooltip text="Sleduje dotyk alebo krátky prechod knotom cez 30-sviečkový objemový priemer (VWAP) a uzavretie späť nad/pod ním v smere trendu." />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Vstup pri dotyku a uzavretí späť od rolling VWAP
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateDraft({useVwapPullback: !draft.useVwapPullback})}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                      draft.useVwapPullback
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {draft.useVwapPullback ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* 4. EMA Momentum */}
                <div
                  className={`rounded-lg border p-2.5 space-y-2 ${
                    draft.useEmaMomentum
                      ? 'border-blue-500/40 bg-blue-500/6'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <span>EMA Momentum / Cross</span>
                      <InfoTooltip text="Vstupuje po čerstvom prekrížení rýchlej a pomalej EMA alebo po pullbacku k rýchlej EMA počas aktívnej EMA separácie." />
                    </span>
                    <button
                      type="button"
                      onClick={() => updateDraft({useEmaMomentum: !draft.useEmaMomentum})}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                        draft.useEmaMomentum
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useEmaMomentum ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div>
                      <LabelWithTip
                        label="EMA Fast"
                        tip="Rýchly exponenciálny priemer (napr. 9) používaný pre krátkodobé momentum aj ako EMA Trend filter."
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={3}
                        max={50}
                        value={draft.emaFast}
                        onChange={(e) => updateDraft({emaFast: Number(e.target.value)})}
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <LabelWithTip
                        label="EMA Slow"
                        tip="Pomalý exponenciálny priemer (napr. 21). Ak EMA Fast > EMA Slow, momentum preferuje Long."
                        align="right"
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={8}
                        max={120}
                        value={draft.emaSlow}
                        onChange={(e) => updateDraft({emaSlow: Number(e.target.value)})}
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* 5. RSI Reversion + Caps */}
                <div
                  className={`rounded-lg border p-2.5 space-y-2 ${
                    draft.useRsiReversion
                      ? 'border-blue-500/40 bg-blue-500/6'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <span>RSI Extrémy &amp; Stropy</span>
                      <InfoTooltip text="Ak je modul ON, spúšťa obratové vstupy z Oversold/Overbought pásma. Hodnoty Buy Max a Sell Min navyše vždy chránia pred vstupom na vrchole/dne." />
                    </span>
                    <button
                      type="button"
                      onClick={() => updateDraft({useRsiReversion: !draft.useRsiReversion})}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                        draft.useRsiReversion
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useRsiReversion ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                    <div>
                      <LabelWithTip
                        label="Oversold"
                        tip="Hranica prepredanosti RSI(14) pre Long obrat (typicky 30–35)."
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={15}
                        max={45}
                        value={draft.rsiOversold}
                        onChange={(e) => updateDraft({rsiOversold: Number(e.target.value)})}
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <LabelWithTip
                        label="Overbght"
                        tip="Hranica prekúpenosti RSI(14) pre Short obrat (typicky 65–72)."
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={55}
                        max={85}
                        value={draft.rsiOverbought}
                        onChange={(e) => updateDraft({rsiOverbought: Number(e.target.value)})}
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <LabelWithTip
                        label="Buy Max"
                        tip="Bezpečnostný strop: nikdy neotváraj Long, ak je RSI nad touto hodnotou (ochrana proti nákupu vrcholu)."
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={50}
                        max={95}
                        value={draft.rsiBuyMax}
                        onChange={(e) => updateDraft({rsiBuyMax: Number(e.target.value)})}
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                      />
                    </div>
                    <div>
                      <LabelWithTip
                        label="Sell Min"
                        tip="Bezpečnostné dno: nikdy neotváraj Short, ak je RSI pod touto hodnotou (ochrana proti predaju dna)."
                        align="right"
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={5}
                        max={50}
                        value={draft.rsiSellMin}
                        onChange={(e) => updateDraft({rsiSellMin: Number(e.target.value)})}
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* 6. Bollinger + Donchian + Volume Profile POC */}
                <div className="space-y-2">
                  <div
                    className={`rounded-lg border p-2.5 space-y-1.5 ${
                      draft.useBollingerReversion
                        ? 'border-blue-500/40 bg-blue-500/6'
                        : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                        <span>Bollinger Reversion</span>
                        <InfoTooltip text="Mean-reversion vstup: cena vybočí za spodné/horné Bollingerovo pásmo a následne sa vráti späť dovnútra pásma." />
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft({useBollingerReversion: !draft.useBollingerReversion})
                        }
                        className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                          draft.useBollingerReversion
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {draft.useBollingerReversion ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    {draft.useBollingerReversion && (
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <div>
                          <LabelWithTip
                            label="BB Perióda"
                            tip="Počet sviečok stredného SMA pásma (štandard 20)."
                            className="text-slate-500 mb-0.5"
                          />
                          <input
                            type="number"
                            min={10}
                            max={50}
                            value={draft.bbPeriod}
                            onChange={(e) => updateDraft({bbPeriod: Number(e.target.value)})}
                            className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                          />
                        </div>
                        <div>
                          <LabelWithTip
                            label="StdDev"
                            tip="Násobok smerodajnej odchýlky pre šírku pásiem (2.0 = štandard, 2.2–2.5 = prísnejšie extrémy)."
                            align="right"
                            className="text-slate-500 mb-0.5"
                          />
                          <input
                            type="number"
                            min={1.2}
                            max={3.2}
                            step={0.1}
                            value={draft.bbStdDev}
                            onChange={(e) => updateDraft({bbStdDev: Number(e.target.value)})}
                            className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div
                    className={`rounded-lg border p-2.5 space-y-1.5 ${
                      draft.useDonchianBreakout
                        ? 'border-blue-500/40 bg-blue-500/6'
                        : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                        <span>Donchian Range Breakout</span>
                        <InfoTooltip text="Breakout modul: vstupuje, keď sviečka uzavrie nad najvyšším high alebo pod najnižším low za posledných N sviečok." />
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft({useDonchianBreakout: !draft.useDonchianBreakout})
                        }
                        className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                          draft.useDonchianBreakout
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {draft.useDonchianBreakout ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    {draft.useDonchianBreakout && (
                      <div className="text-[11px]">
                        <LabelWithTip
                          label="Breakout Bars"
                          tip="Dĺžka rozpätia (5–45 sviečok), ktorého high/low musí cena uzavretím preraziť."
                          className="text-slate-500 mb-0.5"
                        />
                        <input
                          type="number"
                          min={5}
                          max={45}
                          value={draft.breakoutLookback}
                          onChange={(e) =>
                            updateDraft({breakoutLookback: Number(e.target.value)})
                          }
                          className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {/* 7. Volume Profile POC Retest */}
                  <div
                    className={`rounded-lg border p-2.5 space-y-1.5 ${
                      draft.usePocRetest
                        ? 'border-blue-500/40 bg-blue-500/6'
                        : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                        <span>Volume Profile POC Retest</span>
                        <InfoTooltip text="Nájde cenovú úroveň s najväčším zobchodovaným objemom (POC) a pri jej reteste + odraze otvorí pozíciu v smere trendu." />
                      </span>
                      <button
                        type="button"
                        onClick={() => updateDraft({usePocRetest: !draft.usePocRetest})}
                        className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                          draft.usePocRetest
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {draft.usePocRetest ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    {draft.usePocRetest && (
                      <div className="space-y-1.5 text-[11px]">
                        <div>
                          <LabelWithTip
                            label="POC Profil Lookback (sviečky)"
                            tip="Z koľkých posledných sviečok sa vypočíta objemový profil na určenie POC hladiny (napr. 48)."
                            className="text-slate-500 mb-0.5"
                          />
                          <input
                            type="number"
                            min={16}
                            max={120}
                            value={draft.pocLookback}
                            onChange={(e) => updateDraft({pocLookback: Number(e.target.value)})}
                            className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-1.5 py-1 font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 8. ATAS Footprint, Order Flow & DOM L2 Integration */}
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Activity className="w-3.5 h-3.5 text-cyan-500" />
                  <span>ATAS Footprint, Order Flow &amp; Živé L2 Dáta</span>
                  <InfoTooltip text="Integruje živý ATAS Footprint (Stacked Imbalance, Absorpcia, CVD divergencia, agresívny Buy/Sell tlak), Level 2 DOM steny a live VAH/VAL/POC hladiny priamo do vyhodnotenia stratégie. Pri backteste na historických sviečkach automaticky použije OHLCV Footprint/Delta proxy." />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                {/* ATAS Footprint Toggle & Mode */}
                <div
                  className={`rounded-lg border p-2.5 space-y-2 sm:col-span-2 ${
                    draft.useAtasFlow
                      ? 'border-cyan-500/40 bg-cyan-500/6'
                      : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                      <span>ATAS Footprint / Order Flow</span>
                      <InfoTooltip text="Sleduje Stacked Imbalance (3+ nerovnováhy v smere), Absorpciu na vrchole/dne, CVD divergenciu a reálny nákupný/predajný tlak z pásky a PAXG." />
                    </span>
                    <button
                      type="button"
                      onClick={() => updateDraft({useAtasFlow: !draft.useAtasFlow})}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer ${
                        draft.useAtasFlow
                          ? 'bg-cyan-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useAtasFlow ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <LabelWithTip
                        label="ATAS Režim"
                        tip="CONFLUENCE: potvrdzuje a pridáva confidence (protichodný stack zníži skóre). STRICT: zablokuje každý vstup bez podpory ATAS toku. TRIGGER: dokáže samostatne spustiť obchod pri Stacked Imbalance / Absorpcii / CVD."
                        className="text-slate-500 mb-0.5"
                      />
                      <select
                        value={draft.atasMode}
                        onChange={(e) =>
                          updateDraft({atasMode: e.target.value as CustomStrategyAtasMode})
                        }
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-2 py-1 text-slate-900 dark:text-slate-100"
                      >
                        <option value="CONFLUENCE">CONFLUENCE (Podpora &amp; Skóre)</option>
                        <option value="STRICT">STRICT (Tvrdý ATAS Filter)</option>
                        <option value="TRIGGER">TRIGGER (ATAS Spúšťač vstupu)</option>
                      </select>
                    </div>
                    <div>
                      <LabelWithTip
                        label="Min ATAS Tlak (%)"
                        tip="Minimálny podiel agresívnych nákupcov pre Long (alebo predajcov pre Short = 100 − X), aby ATAS považoval tok objednávok za smerovo potvrdený (50–80%)."
                        align="right"
                        className="text-slate-500 mb-0.5"
                      />
                      <input
                        type="number"
                        min={50}
                        max={80}
                        value={draft.atasMinPressurePct}
                        onChange={(e) =>
                          updateDraft({atasMinPressurePct: Number(e.target.value)})
                        }
                        className="w-full rounded border border-slate-200 dark:border-[#242E42] bg-white dark:bg-[#121721] px-2 py-1 font-mono tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* DOM Walls + Live VAH/VAL/POC */}
                <div className="space-y-2">
                  <div
                    className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                      draft.useDomWalls
                        ? 'border-cyan-500/40 bg-cyan-500/6'
                        : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                        <span>DOM L2 Steny</span>
                        <InfoTooltip
                          align="right"
                          text="Blokuje Long ak v Level 2 DOM aktívne pribúdajú Ask steny (STACKING_ASKS) alebo dominujú predajcovia v top 5 úrovniach; pre Short naopak STACKING_BIDS. Pri podpore pridá +5% confidence."
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Hĺbka L2 knihy &amp; wall velocity
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateDraft({useDomWalls: !draft.useDomWalls})}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer shrink-0 ${
                        draft.useDomWalls
                          ? 'bg-cyan-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useDomWalls ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div
                    className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                      draft.useLivePocVaLevels
                        ? 'border-cyan-500/40 bg-cyan-500/6'
                        : 'border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                        <span>Live VAH / VAL / POC</span>
                        <InfoTooltip
                          align="right"
                          text="Povoľuje retesty a odrazy od živých 70% Value Area hraníc (VAL pre Long odraz, VAH pre Short odraz) a živého POC z Volume Profile."
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        70% Value Area odrazy &amp; POC
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft({useLivePocVaLevels: !draft.useLivePocVaLevels})
                      }
                      className={`px-2 py-0.5 text-[11px] font-mono rounded cursor-pointer shrink-0 ${
                        draft.useLivePocVaLevels
                          ? 'bg-cyan-600 text-white'
                          : 'bg-slate-200 dark:bg-[#1E2636] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {draft.useLivePocVaLevels ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Stop-Loss, Take-Profit & Production Execution */}
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#1E2636]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>Risk Manažment &amp; Produkčné Parametre (SL / TP / Lot / Guardy)</span>
                <InfoTooltip text="Nastavenie veľkosti stop-lossu, take-profit cieľa, pozície a produkčných poistiek, ktoré chránia kapitál pri živom obchodovaní." />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                <div>
                  <LabelWithTip
                    label="SL Režim"
                    tip="ATR Dynamický prispôsobuje Stop-Loss aktuálnej volatilite zlata (odporúčané). Fixný SL používa vždy konštantnú vzdialenosť v $/oz."
                  />
                  <select
                    value={draft.slMode}
                    onChange={(e) =>
                      updateDraft({slMode: e.target.value as CustomStrategySlMode})
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5"
                  >
                    <option value="ATR">ATR Dynamický ($/oz)</option>
                    <option value="FIXED">Fixný SL ($/oz)</option>
                  </select>
                </div>

                {draft.slMode === 'ATR' ? (
                  <>
                    <div>
                      <LabelWithTip
                        label="ATR Násobok"
                        tip="Stop-Loss = ATR(14) × násobok. Hodnoty 1.3–1.8 dávajú priestor na šum pri zachovaní dobrého R:R."
                      />
                      <input
                        type="number"
                        min={0.6}
                        max={4.0}
                        step={0.1}
                        value={draft.slAtrMult}
                        onChange={(e) => updateDraft({slAtrMult: Number(e.target.value)})}
                        className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <LabelWithTip
                        label="Min SL ($)"
                        tip="Minimálna prípustná vzdialenosť Stop-Lossu v $/oz pri tichom trhu (chráni pred predčasným vyhodením spreadom)."
                      />
                      <input
                        type="number"
                        min={2}
                        max={40}
                        step={0.5}
                        value={draft.slMinDollars}
                        onChange={(e) => updateDraft({slMinDollars: Number(e.target.value)})}
                        className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <LabelWithTip
                        label="Max SL ($)"
                        tip="Maximálny strop Stop-Lossu v $/oz počas vysokej volatility, aby jediný obchod neriskoval priveľa."
                      />
                      <input
                        type="number"
                        min={4}
                        max={80}
                        step={0.5}
                        value={draft.slMaxDollars}
                        onChange={(e) => updateDraft({slMaxDollars: Number(e.target.value)})}
                        className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <LabelWithTip
                      label="Fixný SL ($/oz)"
                      tip="Pevná vzdialenosť Stop-Lossu v dolároch na uncu (napr. $10 pri 0.1 lotu znamená riziko ~$100)."
                    />
                    <input
                      type="number"
                      min={2}
                      max={80}
                      step={0.5}
                      value={draft.fixedSlDollars}
                      onChange={(e) => updateDraft({fixedSlDollars: Number(e.target.value)})}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                    />
                  </div>
                )}

                <div>
                  <LabelWithTip
                    label="R:R Pomer (TP / SL)"
                    tip="Cieľový pomer zisku k riziku. Pri R:R 2.0 je Take-Profit dvojnásobkom Stop-Lossu (stačí ~35% win-rate na zisk)."
                  />
                  <input
                    type="number"
                    min={0.8}
                    max={5.0}
                    step={0.1}
                    value={draft.rrRatio}
                    onChange={(e) => updateDraft({rrRatio: Number(e.target.value)})}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                  />
                </div>

                <div>
                  <LabelWithTip
                    label="Lot Size (XAU)"
                    tip="Veľkosť obchodu v lotoch (1.0 lot = 100 oz zlata, 0.10 lot = 10 oz čiže $10 na pohyb o $1)."
                  />
                  <input
                    type="number"
                    min={0.01}
                    max={5}
                    step={0.05}
                    value={execDraft.lotSize}
                    onChange={(e) =>
                      setExecDraft((p) => ({
                        ...p,
                        lotSize: Math.max(0.01, Number(e.target.value) || 0.1),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                  />
                </div>

                <div>
                  <LabelWithTip
                    label="Min Confidence (%)"
                    tip="Minimálne skóre kvality signálu (30–95%), ktoré musí stratégia vrátane ATAS/MTF/Macro potvrdení dosiahnuť na otvorenie obchodu."
                  />
                  <input
                    type="number"
                    min={30}
                    max={95}
                    step={1}
                    value={execDraft.minConfidence}
                    onChange={(e) =>
                      setExecDraft((p) => ({
                        ...p,
                        minConfidence: Math.max(30, Math.min(95, Number(e.target.value) || 55)),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                  />
                </div>

                <div>
                  <LabelWithTip
                    label="Max Pozícií"
                    tip="Maximálny počet súčasne otvorených obchodov týmto botom v jeden moment."
                  />
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={execDraft.maxConcurrentPositions}
                    onChange={(e) =>
                      setExecDraft((p) => ({
                        ...p,
                        maxConcurrentPositions: Math.max(
                          1,
                          Math.min(10, Math.round(Number(e.target.value) || 1)),
                        ),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                  />
                </div>

                <div>
                  <LabelWithTip
                    label="Cooldown (s)"
                    tip="Minimálna pauza v sekundách po vstupe do obchodu, kým bot smie otvoriť ďalšiu pozíciu (bráni zdvojeniu signálu)."
                  />
                  <input
                    type="number"
                    min={0}
                    max={3600}
                    step={30}
                    value={execDraft.cooldownSeconds}
                    onChange={(e) =>
                      setExecDraft((p) => ({
                        ...p,
                        cooldownSeconds: Math.max(0, Math.min(3600, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] px-2.5 py-1.5 font-mono"
                  />
                </div>
              </div>

              {/* Execution & Confluence Guards */}
              <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                {(
                  [
                    {
                      key: 'autoBreakEvenEnabled',
                      label: 'Auto Break-Even',
                      tip: 'Automaticky posunie Stop-Loss na vstupnú cenu (plus krytie poplatku), keď zisk dosiahne +1.0R.',
                    },
                    {
                      key: 'partialTpEnabled',
                      label: 'Partial TP (50%)',
                      tip: 'Vyberie 50% zisku na +1.0R a zvyšok pozície nechá bežať až po hlavný Take-Profit.',
                    },
                    {
                      key: 'useOrderFlowConfluence',
                      label: 'ATAS Order Flow Gate',
                      tip: 'Globálny produkčný filter bota: kontroluje zhodu so živým ATAS Order Flow (absorpcia, stacked imbalance, nákupný/predajný tlak).',
                    },
                    {
                      key: 'useMtfConfluence',
                      label: 'MTF 15m/1H Filter',
                      tip: 'Overí zhodu smeru na vyšších timeframe (15m a 1H EMA9/21 + RSI), aby stratégia nešla proti hlavnému prúdu.',
                    },
                    {
                      key: 'useMacroConfluence',
                      label: 'DXY / Macro Filter',
                      tip: 'Kontroluje dolárový index (DXY), výnos US10Y dlhopisov a COMEX GC Futures basis voči spotovému zlatu.',
                    },
                    {
                      key: 'useSessionSpreadGuard',
                      label: 'Spread Guard',
                      tip: 'Pozastaví vstupy pri extrémne roztiahnutom spreade (napr. pri rolovaní o polnoci alebo nízkej likvidite).',
                    },
                    {
                      key: 'useNewsGuard',
                      label: 'News Guard',
                      tip: 'Automaticky blokuje nové vstupy pred a počas high-impact USD makrospráv (CPI, NFP, FOMC).',
                    },
                    {
                      key: 'useKillzonesOnly',
                      label: 'Killzones Only',
                      tip: 'Obchoduje iba počas najlikvidnejších hodín Londýnskej a Newyorskej seansy (07:00–11:30 a 13:30–17:00 UTC).',
                    },
                  ] as const
                ).map((item) => {
                  const active = Boolean(execDraft[item.key]);
                  return (
                    <div key={item.key} className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExecDraft((p) => ({...p, [item.key]: !p[item.key]}))
                        }
                        className={`px-2.5 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                          active
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.label}: {active ? 'ON' : 'OFF'}
                      </button>
                      <InfoTooltip text={item.tip} />
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Card 3: Starter Recipes & Saved Library */}
          <section className="rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                3. Šablóny &amp; Uložené Stratégie ({savedLibrary.length} vlastných)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Rýchlo načítaj predvolený recept alebo svoju uloženú stratégiu a upravuj ďalej.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {CUSTOM_STRATEGY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setDraft(normalizeCustomStrategy(preset.spec));
                    setAiNotes(null);
                    setDeployFeedback(`Načítaná šablóna: ${preset.label}`);
                  }}
                  className="text-left rounded-lg border border-slate-200 dark:border-[#242E42] bg-slate-50 dark:bg-[#0D1119] hover:border-blue-500/40 p-2.5 transition-colors cursor-pointer"
                >
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {preset.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {preset.tagline}
                  </div>
                </button>
              ))}
            </div>

            {savedLibrary.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-[#1E2636] space-y-1.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Moje uložené stratégie
                </div>
                <div className="divide-y divide-slate-100 dark:divide-[#1A2130]">
                  {savedLibrary.map((item) => (
                    <div
                      key={item.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.spec.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.spec.trendMode} · {item.spec.rrRatio.toFixed(1)}R ·{' '}
                          {new Date(item.savedAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(normalizeCustomStrategy(item.spec));
                            if (item.spec.aiPrompt) setAiPrompt(item.spec.aiPrompt);
                            setAiNotes(
                              item.rationale
                                ? {
                                    rationale: item.rationale,
                                    watchSummary: item.watchSummary || '',
                                    actionSummary: item.actionSummary || '',
                                  }
                                : null,
                            );
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-[#263042] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1B2232] cursor-pointer"
                        >
                          Načítať
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${item.spec.name}`}
                          onClick={() =>
                            setSavedLibrary((prev) => prev.filter((x) => x.id !== item.id))
                          }
                          className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: Live Preview + Production Deploy + Walk-Forward Backtester */}
        <div className="lg:col-span-5 space-y-4">
          {/* Card 1: Production Deployment & Live Signal Readout */}
          <section className="rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E2636] pb-2.5">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Produkčné Nasadenie &amp; Živý Náhľad
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {xauInstrument
                      ? `XAU/USD ${formatPrice(xauInstrument.bid, 2)} / ${formatPrice(xauInstrument.ask, 2)}`
                      : 'Čakám na živý feed XAU/USD...'}
                  </p>
                </div>
              </div>
            </div>

            {/* Live Signal Preview Box */}
            <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Aktuálne vyhodnotenie ({timeframeLabel} sviečky):</span>
                  <InfoTooltip text="Okamžitý živý náhľad signálu tvojej stratégie vrátane všetkých zapnutých ATAS, DOM, MTF a Macro guardov." />
                </span>
                <span
                  className={`font-mono font-bold ${
                    (fullBotPreview?.action ?? liveDraftEval?.action) === 'BUY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : (fullBotPreview?.action ?? liveDraftEval?.action) === 'SELL'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {fullBotPreview
                    ? `${fullBotPreview.action} (${fullBotPreview.confidence}%)`
                    : liveDraftEval
                    ? `${liveDraftEval.action} (${liveDraftEval.confidence}%)`
                    : '--'}
                </span>
              </div>

              <div className="font-mono text-[11px] text-slate-700 dark:text-slate-200 break-words">
                {fullBotPreview?.reason || liveDraftEval?.reason || 'Čakám na sviečky XAU/USD...'}
              </div>

              {liveDraftEval && (
                <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#1E2636] font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                  <div>ATR ${liveDraftEval.atr14.toFixed(2)}</div>
                  <div>ADX {liveDraftEval.adx14.toFixed(1)}</div>
                  <div>RSI {liveDraftEval.rsi14.toFixed(1)}</div>
                  <div>SL ${liveDraftEval.slDollars.toFixed(2)}</div>
                  <div>TP ${liveDraftEval.tpDollars.toFixed(2)}</div>
                  <div>R:R {draft.rrRatio.toFixed(1)}x</div>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={deploying}
                  onClick={() => void handleApplyToCurrentBot()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 disabled:opacity-45 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {isCustomActiveInProd
                      ? 'Aktualizovať v produkcii'
                      : 'Použiť ako stratégiu bota'}
                  </span>
                </button>
                <InfoTooltip text="Uloží tvoju stratégiu a risk parametre do konfigurácie bota (bez zmeny stavu zapnutia/vypnutia 24/7 bota)." />
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={deploying || !isOnline}
                  onClick={() => void handleDeployAndStart247()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-45 cursor-pointer"
                >
                  {deploying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Rocket className="w-3.5 h-3.5" />
                  )}
                  <span>Nasadiť &amp; Spustiť 24/7 Bota</span>
                </button>
                <InfoTooltip
                  align="right"
                  text="Okamžite nasadí túto stratégiu na 24/7 server bota a zapne automatické vyhodnocovanie a vykonávanie obchodov."
                />
              </div>
            </div>

            {deployFeedback && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {deployFeedback}
              </div>
            )}
          </section>

          {/* Card 2: Live ATAS, Order Flow, DOM L2 & Market Telemetry */}
          <LiveAtasMarketCard
            xauInstrument={xauInstrument}
            xauOrderFlow={xauOrderFlow}
            institutional={institutional ?? null}
            macro={macro ?? null}
            mtfCandles={mtfCandles}
          />

          {/* Card 3: Dedicated Walk-Forward Backtester */}
          <section
            ref={backtestCardRef}
            className="rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] p-4 space-y-3"
          >
            <div className="border-b border-slate-200 dark:border-[#1E2636] pb-2.5 space-y-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Walk-Forward Backtest (Vlastná Stratégia)
                  </h2>
                  <InfoTooltip text="Simuluje obchodovanie sviečku po sviečke bez pohľadu do budúcnosti vrátane spreadu, poplatkov a Auto Break-Even. Pri zapnutom ATAS používa na histórii Footprint/Delta OHLCV proxy." />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Testuje tvoju stratégiu na reálnych historických sviečkach XAU/USD vrátane spreadu, poplatkov a Auto BE, a porovná ju s ostatnými stratégiami.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1">
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-slate-200 dark:border-[#263042] bg-slate-50 dark:bg-[#0D1119]">
                    {BACKTEST_TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setBtTimeframe(tf)}
                        className={`px-2 py-1 text-[11px] font-mono rounded-md cursor-pointer ${
                          btTimeframe === tf
                            ? 'bg-white dark:bg-[#1C2434] text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                  <InfoTooltip text="Časový rámec historických sviečok pre backtest (5m, 15m, 1H alebo 4H)." />
                </div>

                <div className="inline-flex items-center gap-1">
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-slate-200 dark:border-[#263042] bg-slate-50 dark:bg-[#0D1119]">
                    {BACKTEST_DEPTHS.map((d) => (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() => setBtDepth(d.value)}
                        className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md cursor-pointer ${
                          btDepth === d.value
                            ? 'bg-white dark:bg-[#1C2434] text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                  <InfoTooltip text="Počet historických sviečok načítaných pre simuláciu (väčšia hĺbka testuje viac trhových režimov)." />
                </div>

                <button
                  type="button"
                  disabled={!xauInstrument || btLoading}
                  onClick={() => void handleRunBacktest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                >
                  {btLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {btLoading
                      ? 'Testujem...'
                      : `Spustiť Backtest (${btDepth.toLocaleString()}×${btTimeframe})`}
                  </span>
                </button>
              </div>
            </div>

            {btError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {btError}
              </div>
            )}

            {customBacktestRow && backtestReport ? (
              <div className="space-y-3">
                {/* Custom Strategy Highlight KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2.5">
                    <LabelWithTip
                      label="Net P&L"
                      tip="Čistý zisk/strata stratégie po odpočítaní poplatkov a spreadu v USD."
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    />
                    <div
                      className={`mt-0.5 text-sm font-mono font-bold tabular-nums ${
                        customBacktestRow.netPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {customBacktestRow.netPnl >= 0 ? '+' : ''}
                      {formatCurrency(customBacktestRow.netPnl)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2.5">
                    <LabelWithTip
                      label="Profit Factor"
                      tip="Hrubý zisk vydelený hrubou stratou. Hodnota nad 1.50 znamená solídnu hranu, nad 2.00 veľmi silnú stratégiu."
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    />
                    <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {customBacktestRow.trades > 0
                        ? customBacktestRow.profitFactor.toFixed(2)
                        : '--'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2.5">
                    <LabelWithTip
                      label="Obchody / Win%"
                      tip="Celkový počet vykonaných obchodov a percento ziskových obchodov."
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    />
                    <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {customBacktestRow.trades} ({customBacktestRow.winRate}%)
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2.5">
                    <LabelWithTip
                      label="Max Drawdown"
                      tip="Najväčší prepad kapitálu od vrcholu k dnu počas celého testu."
                      align="right"
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    />
                    <div className="mt-0.5 text-sm font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                      -{formatCurrency(customBacktestRow.maxDrawdown)}
                    </div>
                  </div>
                </div>

                {/* Mini Equity Curve SVG */}
                <CustomEquityCurve curve={customBacktestRow.equityCurve} />

                {/* Benchmark Leaderboard */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1E2636] text-left text-[11px] text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 pr-2 font-medium">Stratégia</th>
                        <th className="py-1.5 px-2 font-medium text-right">Obch.</th>
                        <th className="py-1.5 px-2 font-medium text-right">PF</th>
                        <th className="py-1.5 pl-2 font-medium text-right">Net P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1A2130]">
                      {[...backtestReport.results]
                        .sort((a, b) => b.netPnl - a.netPnl)
                        .map((row) => {
                          const isCustom = row.strategy === 'CUSTOM_AI';
                          return (
                            <tr
                              key={row.strategy}
                              className={
                                isCustom
                                  ? 'bg-blue-50/70 dark:bg-blue-950/25 font-semibold'
                                  : ''
                              }
                            >
                              <td className="py-1.5 pr-2 text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                                {row.label}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                {row.trades} ({row.winRate}%)
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                {row.trades > 0 ? row.profitFactor.toFixed(2) : '--'}
                              </td>
                              <td
                                className={`py-1.5 pl-2 text-right font-mono tabular-nums ${
                                  row.netPnl >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {row.netPnl >= 0 ? '+' : ''}
                                {formatCurrency(row.netPnl)}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-[#222B3D] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                Klikni na &quot;Spustiť Backtest&quot; a okamžite uvidíš, ako by tvoja vlastná stratégia obstála na vybranom timeframe a porovnáš ju s Kestrel CLS 2026 aj ostatnými stratégiami.
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

const CustomEquityCurve: React.FC<{curve: number[]}> = ({curve}) => {
  if (curve.length < 2) {
    return (
      <div className="h-28 rounded-lg border border-dashed border-slate-200 dark:border-[#222B3D] flex items-center justify-center text-[11px] text-slate-500 dark:text-slate-400">
        Žiadne uzavreté obchody v tomto rozsahu sviečok (skús iný timeframe alebo voľnejšie filtre).
      </div>
    );
  }
  const width = 460;
  const height = 120;
  const padX = 36;
  const padY = 12;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const minVal = Math.min(0, ...curve);
  const maxVal = Math.max(0, ...curve);
  const span = Math.max(10, maxVal - minVal);
  const toX = (i: number) => padX + (i / (curve.length - 1)) * innerW;
  const toY = (v: number) => padY + ((maxVal - v) / span) * innerH;
  const zeroY = toY(0);
  const linePath = curve
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${toX(curve.length - 1).toFixed(1)} ${zeroY.toFixed(1)} L ${toX(0).toFixed(1)} ${zeroY.toFixed(1)} Z`;
  const lastVal = curve[curve.length - 1];
  const stroke = lastVal >= 0 ? '#10b981' : '#f43f5e';
  const fill = lastVal >= 0 ? 'rgba(16,185,129,0.14)' : 'rgba(244,63,94,0.14)';

  return (
    <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-28 select-none">
        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke="currentColor"
          className="text-slate-300 dark:text-slate-700"
          strokeDasharray="3 3"
        />
        <text x={padX - 4} y={zeroY + 3} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
          $0
        </text>
        <text x={padX - 4} y={padY + 6} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
          {Math.round(maxVal)}
        </text>
        <text x={padX - 4} y={height - padY} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
          {Math.round(minVal)}
        </text>
        <path d={areaPath} fill={fill} />
        <path d={linePath} fill="none" stroke={stroke} strokeWidth={2} strokeLinejoin="round" />
      </svg>
    </div>
  );
};

const LiveAtasMarketCard: React.FC<{
  xauInstrument: Instrument | null;
  xauOrderFlow: ReturnType<typeof analyzeOrderFlow>;
  institutional: InstitutionalGoldContext | null;
  macro: MacroGoldContext | null;
  mtfCandles?: Partial<Record<Timeframe, Candle[]>>;
}> = ({xauInstrument, xauOrderFlow, institutional, macro, mtfCandles}) => {
  const mtfSummary = useMemo(() => {
    const summarizeTf = (tf: Timeframe) => {
      const bars = mtfCandles?.[tf];
      if (!bars || bars.length < 22) return null;
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 10] ?? bars[0];
      const dir =
        last.close > prev.close * 1.0005
          ? 'BULL'
          : last.close < prev.close * 0.9995
          ? 'BEAR'
          : 'FLAT';
      return {tf, dir};
    };
    return {
      tf15: summarizeTf('15m'),
      tf1h: summarizeTf('1H'),
    };
  }, [mtfCandles]);

  const stackLabel =
    xauOrderFlow?.stackedImbalance === 'BULLISH_STACK'
      ? 'BULL STACK'
      : xauOrderFlow?.stackedImbalance === 'BEARISH_STACK'
      ? 'BEAR STACK'
      : 'NONE';
  const absorptionLabel =
    xauOrderFlow?.absorptionSignal === 'BULLISH_ABSORPTION'
      ? 'BULL ABSORB'
      : xauOrderFlow?.absorptionSignal === 'BEARISH_ABSORPTION'
      ? 'BEAR ABSORB'
      : 'NONE';

  return (
    <section className="rounded-xl border border-slate-200 dark:border-[#1E2636] bg-white dark:bg-[#121721] p-4 space-y-3">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E2636] pb-2.5">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-cyan-500 shrink-0" />
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Živé ATAS, Order Flow &amp; DOM Dáta (XAU/USD)
              </h2>
              <InfoTooltip text="Reálne živé dáta pre presné navrhnutie a doladenie stratégie: ATAS Footprint nerovnováhy, Volume Profile úrovne (VAL/POC/VAH), Level 2 DOM steny, PAXG/Perp tok a makro indikátory." />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {xauInstrument
                ? `Live telemetry · Spot ${formatPrice(xauInstrument.price, 2)}`
                : 'Čakám na živý feed XAU/USD...'}
            </p>
          </div>
        </div>
        {xauOrderFlow && (
          <span
            className={`font-mono text-xs font-bold ${
              xauOrderFlow.verdict.includes('BUY')
                ? 'text-emerald-600 dark:text-emerald-400'
                : xauOrderFlow.verdict.includes('SELL')
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {xauOrderFlow.verdict} ({xauOrderFlow.verdictScore})
          </span>
        )}
      </div>

      {/* Row 1: ATAS Footprint & Delta */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="ATAS Tlak B / S"
            tip="Pomer agresívnych nákupov vs predajov z pásky, sviečkovej delty a PAXG toku. Nad 58% = prevaha kupcov."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {xauOrderFlow
              ? `${xauOrderFlow.buyPressurePct}% / ${xauOrderFlow.sellPressurePct}%`
              : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="Stacked Imb."
            tip="3 alebo viac cenových úrovní nad sebou s ≥2.5× nákupnou alebo predajnou nerovnováhou na footprint klastroch."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div
            className={`font-mono font-semibold mt-0.5 ${
              stackLabel.includes('BULL')
                ? 'text-emerald-600 dark:text-emerald-400'
                : stackLabel.includes('BEAR')
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {xauOrderFlow ? stackLabel : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="Absorpcia"
            tip="Vysoký objem pri malom posune ceny na okraji sviečky — pasívne limitné príkazy pohlcujú agresorov."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div
            className={`font-mono font-semibold mt-0.5 ${
              absorptionLabel.includes('BULL')
                ? 'text-emerald-600 dark:text-emerald-400'
                : absorptionLabel.includes('BEAR')
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {xauOrderFlow ? absorptionLabel : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="CVD Div."
            tip="Kumulatívna objemová delta vs cena: Bullish znamená vyššie CVD dno pri nižšom cenovom dne (skrytá akumulácia)."
            align="right"
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div
            className={`font-mono font-semibold mt-0.5 ${
              xauOrderFlow?.cvdDivergence === 'BULLISH'
                ? 'text-emerald-600 dark:text-emerald-400'
                : xauOrderFlow?.cvdDivergence === 'BEARISH'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {xauOrderFlow ? xauOrderFlow.cvdDivergence : '--'}
          </div>
        </div>
      </div>

      {/* Row 2: Live Volume Profile VAL / POC / VAH */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="VAL (70% Low)"
            tip="Value Area Low: spodná hranica 70% objemovej hodnoty, častý inštitucionálny support pre odraz do Longu."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
            {xauOrderFlow ? formatPrice(xauOrderFlow.valPrice, 2) : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="POC (Max Vol)"
            tip="Point of Control: cenová hladina s najvyšším objemom — funguje ako magnet a kľúčový retest pivot."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
            {xauOrderFlow ? formatPrice(xauOrderFlow.pocPrice, 2) : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="VAH (70% High)"
            tip="Value Area High: horná hranica 70% objemovej hodnoty, častý odpor kde stoja limitné Ask príkazy."
            align="right"
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
            {xauOrderFlow ? formatPrice(xauOrderFlow.vahPrice, 2) : '--'}
          </div>
        </div>
      </div>

      {/* Row 3: DOM Level 2, Institutional & Macro */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="DOM L2 Top5 Bid"
            tip="Percentuálna prevaha nákupnej likvidity v prvých 5 hladinách reálnej L2 knihy objednávok."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {institutional?.l2Top5BidPct !== undefined
              ? `${institutional.l2Top5BidPct.toFixed(0)}% Bid`
              : xauOrderFlow
              ? `${xauOrderFlow.bookImbalancePct}% Book`
              : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="DOM Steny (Vel.)"
            tip="Dynamika likviditných stien: STACKING_BIDS podporuje rast, STACKING_ASKS naznačuje odpor nad cenou."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
            {institutional?.l2WallVelocity || '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="PAXG / Futures OI"
            tip="Reálne vykonané toky tokenizovaného zlata PAXG a režim Open Interest futures kontraktov."
            align="right"
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5 truncate">
            {institutional
              ? `${institutional.paxgBuyPct.toFixed(0)}% · ${institutional.futuresRegime || 'NEUTRAL'}`
              : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="DXY / US10Y"
            tip="Americký dolár a 10-ročné výnosy dlhopisov — silný DXY a rastúce US10Y zvyčajne tlačia zlato dole."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {macro
              ? `${macro.dxyPrice.toFixed(2)} / ${macro.us10yYield.toFixed(2)}%`
              : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="GC Basis / SMT"
            tip="Prémia COMEX Gold Futures oproti spotu a SMT divergencia so striebrom."
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5 truncate">
            {macro ? `$${macro.gcBasis.toFixed(2)}` : '--'}
            {institutional?.smtDivergence && institutional.smtDivergence !== 'NONE'
              ? ` · ${institutional.smtDivergence.replace('_SMT', '')}`
              : ''}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#1E2636] bg-slate-50 dark:bg-[#0D1119] p-2">
          <LabelWithTip
            label="MTF 15m / 1H"
            tip="Aktuálne smerové nastavenie na vyšších timeframe (15-minútový a hodinový graf)."
            align="right"
            className="text-[10px] text-slate-500 dark:text-slate-400"
          />
          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {mtfSummary.tf15?.dir || '--'} / {mtfSummary.tf1h?.dir || '--'}
          </div>
        </div>
      </div>
    </section>
  );
};

