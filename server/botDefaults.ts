import {DEFAULT_CUSTOM_STRATEGY} from '../src/services/customStrategyEngine.ts';
import type {XauBotConfig} from '../src/types/trading.ts';

export function createServerBotDefaultConfig(): XauBotConfig {
  return {
    enabled: false,
    autoLearnEnabled: true,
    useOrderFlowConfluence: true,
    useMtfConfluence: true,
    useMacroConfluence: true,
    useSessionSpreadGuard: true,
    useNewsGuard: true,
    useKillzonesOnly: false,
    useAtrRiskScaling: true,
    riskPerTradePct: 0,
    antiTiltCooldownMinutes: 15,
    staleTradeMinutes: 45,
    newsPauseMinutesBefore: 15,
    newsPauseMinutesAfter: 15,
    maxSpreadDollars: 1.2,
    autoBreakEvenEnabled: true,
    partialTpEnabled: true,
    strategy: 'SMART_ENSEMBLE',
    lotSize: 0.1,
    leverage: 15,
    stopLossDollars: 8.0,
    takeProfitDollars: 16.0,
    trailingStopDollars: null,
    maxConcurrentPositions: 3,
    cooldownSeconds: 25,
    maxDailyLossDollars: 1200,
    minConfidence: 55,
    customStrategy: DEFAULT_CUSTOM_STRATEGY,
  };
}
