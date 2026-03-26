/**
 * zenixLogs.ts
 *
 * Formatadores oficiais do MAPA DE LOGS ZENIX v2.
 * Cada função retorna { title, message, data, action }.
 *   - title / message  → legibilidade humana (UI)
 *   - data             → payload técnico auditável (estruturado)
 *   - action           → ação tomada ou esperada
 */

// ─── Helpers ───────────────────────────────────────────────

function fmt(lines: [string, string | number | boolean | null | undefined][]): string {
  return lines
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([label, value]) => ` ${label}: ${value}`)
    .join("\n");
}

function money(v: number | null | undefined): string {
  if (v == null) return "N/A";
  if (v >= 0) return `$${v.toFixed(2)}`;
  return `-$${Math.abs(v).toFixed(2)}`;
}

function signedMoney(v: number | null | undefined): string {
  if (v == null) return "N/A";
  if (v >= 0) return `+$${v.toFixed(2)}`;
  return `-$${Math.abs(v).toFixed(2)}`;
}

function pct(v: number | null | undefined): string {
  if (v == null) return "N/A";
  return `${v}%`;
}

function dateFmt(): string {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/** Standard return shape for all log formatters */
export interface ZenixLog {
  title: string;
  message: string;
  data: Record<string, unknown>;
  action: string;
}

// ─── LOG 00 — State Snapshot ───────────────────────────────

export interface Log00Params {
  balance: number | null;
  lucroAtual: number;
  lucroMaximo: number;
  phase: string;
  mode: string;
  totalTrades: number;
  totalWins: number;
  totalLosses: number;
  consecutiveLosses: number;
  consecutiveWins: number;
  emRecuperacao: boolean;
  valorRecuperar: number;
  parcelaAtual: number;
  tradeLock: boolean;
}

export function log00(p: Log00Params): ZenixLog {
  return {
    title: "State Snapshot",
    message: fmt([
      ["Saldo", money(p.balance)],
      ["Lucro Atual", signedMoney(p.lucroAtual)],
      ["Lucro Máximo", signedMoney(p.lucroMaximo)],
      ["Fase", p.phase.toUpperCase()],
      ["Modo", p.mode.toUpperCase()],
      ["Trades", p.totalTrades],
      ["Wins", p.totalWins],
      ["Losses", p.totalLosses],
      ["Loss Streak", p.consecutiveLosses],
      ["Win Streak", p.consecutiveWins],
      ["Em Recuperação", p.emRecuperacao ? "Sim" : "Não"],
      ["Valor Recuperar", money(p.valorRecuperar)],
      ["Parcela Atual", p.parcelaAtual],
      ["Trade Lock", p.tradeLock ? "Sim" : "Não"],
    ]),
    data: { ...p },
    action: "Snapshot registrado para auditoria",
  };
}

// ─── LOG 01 — Início de Sessão Diária ──────────────────────

export interface Log01Params {
  balanceStart: number | null;
  profitTarget: number | null;
  stopLoss: number | null;
  strategyName: string;
  symbol: string | null;
  contractPrimary: string | null;
  payoutPrimaryPct: number | null;
  contractRecovery: string | null;
  payoutRecoveryPct: number | null;
  riskProfile: string;
  stopBlindado: boolean;
  blindadoTriggerPct: number | null;
  blindadoProtectPct: number | null;
  tradingMode: string;
}

export function log01(p: Log01Params): ZenixLog {
  return {
    title: "Início de Sessão Diária",
    message: fmt([
      ["Data", dateFmt()],
      ["Saldo Inicial", money(p.balanceStart)],
      ["Meta de Lucro", money(p.profitTarget)],
      ["Stop Loss", money(p.stopLoss)],
      ["Estratégia", p.strategyName],
      ["Símbolo", p.symbol],
      ["Contrato Principal", p.contractPrimary],
      ["Payout Principal", p.payoutPrimaryPct != null ? pct(p.payoutPrimaryPct) : "Pendente"],
      ["Contrato Recuperação", p.contractRecovery || "N/A"],
      ["Payout Recuperação", p.payoutRecoveryPct != null ? pct(p.payoutRecoveryPct) : "Pendente"],
      ["Perfil de Risco", p.riskProfile.toUpperCase()],
      ["Stop Blindado", p.stopBlindado ? "Ativo" : "Desativado"],
      ["Ativação Blindado", p.stopBlindado ? `${p.blindadoTriggerPct ?? 40}% da meta` : "N/A"],
      ["Proteção Blindado", p.stopBlindado ? `${p.blindadoProtectPct ?? 50}% do pico` : "N/A"],
      ["Modo Inicial", p.tradingMode.toUpperCase()],
    ]),
    data: {
      balance_start: p.balanceStart,
      profit_target: p.profitTarget,
      stop_loss: p.stopLoss,
      strategy_name: p.strategyName,
      symbol: p.symbol,
      contract_primary: p.contractPrimary,
      payout_primary_pct: p.payoutPrimaryPct,
      contract_recovery: p.contractRecovery,
      payout_recovery_pct: p.payoutRecoveryPct,
      risk_profile: p.riskProfile,
      stop_blindado: p.stopBlindado,
      blindado_trigger_pct: p.blindadoTriggerPct,
      blindado_protect_pct: p.blindadoProtectPct,
      trading_mode: p.tradingMode,
    },
    action: "Iniciar coleta de dados",
  };
}

// ─── LOG 02 — Coleta de Dados ──────────────────────────────

export function log02(minTicksRequired: number, ticksCollected: number): ZenixLog {
  return {
    title: "Coleta de Dados em Andamento",
    message: fmt([
      ["Meta de Coleta", `${minTicksRequired} ticks`],
      ["Contagem Atual", `${ticksCollected} / ${minTicksRequired}`],
      ["Status", "Aguardando ticks suficientes"],
    ]),
    data: { min_ticks_required: minTicksRequired, ticks_collected: ticksCollected },
    action: "Aguardando ticks suficientes",
  };
}

// ─── LOG 03 — Análise Iniciada ─────────────────────────────

export function log03(analysisActive: string, tradeMode: string, contractEvaluated: string | null, windowSize: number): ZenixLog {
  return {
    title: "Análise de Mercado Iniciada",
    message: fmt([
      ["Análise Ativa", analysisActive.toUpperCase()],
      ["Modo de Negociação", tradeMode.toUpperCase()],
      ["Contrato Avaliado", contractEvaluated],
      ["Janela", `${windowSize} ticks`],
      ["Objetivo", "Identificar sinal válido"],
    ]),
    data: { analysis_active: analysisActive, trade_mode: tradeMode, contract_evaluated: contractEvaluated, window_size: windowSize },
    action: "Identificar sinal válido",
  };
}

// ─── LOG 04 — Entrada Bloqueada ────────────────────────────

export function log04(filterName: string, filterValue: string, filterThreshold: string): ZenixLog {
  return {
    title: "Entrada Bloqueada",
    message: fmt([
      ["Motivo", "Filtro não atendido"],
      ["Filtro", filterName],
      ["Valor Atual", filterValue],
      ["Threshold Exigido", filterThreshold],
    ]),
    data: { filter_name: filterName, filter_value: filterValue, filter_threshold: filterThreshold },
    action: "Aguardando próximo ciclo",
  };
}

// ─── LOG 05 — Sinal Gerado ────────────────────────────────

export function log05(
  analysisActive: string,
  tradeMode: string,
  direction: string | null,
  signalConfidence: number,
  contractSelected: string | null,
): ZenixLog {
  return {
    title: "Sinal de Entrada Gerado",
    message: fmt([
      ["Análise Ativa", analysisActive.toUpperCase()],
      ["Modo de Negociação", tradeMode.toUpperCase()],
      ["Direção", direction],
      ["Confiança do Sinal", pct(Math.round(signalConfidence))],
      ["Contrato", contractSelected],
    ]),
    data: { analysis_active: analysisActive, trade_mode: tradeMode, direction, signal_confidence_pct: signalConfidence, contract_selected: contractSelected },
    action: "Validar regras do motor e calcular stake",
  };
}

// ─── LOG 05A — Validação Pré-Ordem ─────────────────────────

export interface Log05AParams {
  cooldownStatus: string;
  pauseStatus: string;
  profitTargetStatus: string;
  stoplossStatus: string;
  blindadoFloorStatus: string;
  balanceAvailable: number | null;
  stakePre: number;
}

export function log05A(p: Log05AParams): ZenixLog {
  return {
    title: "Validação Pré-Ordem",
    message: fmt([
      ["Cooldown", p.cooldownStatus],
      ["Pausa Estratégica", p.pauseStatus],
      ["Meta Atingida", p.profitTargetStatus],
      ["Stop Loss", p.stoplossStatus],
      ["Stop Blindado", p.blindadoFloorStatus],
      ["Saldo Disponível", money(p.balanceAvailable)],
      ["Stake Pré-Ajuste", money(p.stakePre)],
    ]),
    data: {
      cooldown: p.cooldownStatus,
      pause: p.pauseStatus,
      profit_target: p.profitTargetStatus,
      stoploss: p.stoplossStatus,
      blindado_floor: p.blindadoFloorStatus,
      balance_available: p.balanceAvailable,
      stake_pre: p.stakePre,
    },
    action: "Aplicar ajustes obrigatórios e validar execução",
  };
}

// ─── LOG 05B — Ajuste de Stake para Meta ───────────────────

export function log05B(
  profitCurrent: number,
  profitMissing: number,
  payoutDecimal: number,
  stakeNeeded: number,
  stakeFinal: number,
): ZenixLog {
  return {
    title: "Ajuste de Stake para Meta",
    message: fmt([
      ["Lucro Atual", signedMoney(profitCurrent)],
      ["Falta para Meta", money(profitMissing)],
      ["Payout do Contrato", payoutDecimal.toFixed(2)],
      ["Stake Necessária", money(stakeNeeded)],
      ["Stake Final Aplicada", money(stakeFinal)],
    ]),
    data: { profit_current: profitCurrent, profit_missing: profitMissing, payout_decimal: payoutDecimal, stake_needed: stakeNeeded, stake_final: stakeFinal },
    action: "Operar apenas o necessário para bater a meta",
  };
}

// ─── LOG 05C — Ajuste de Stake para Stop ───────────────────

export function log05C(
  stopRemaining: number,
  stakePre: number,
  stakeFinal: number,
): ZenixLog {
  return {
    title: "Ajuste de Stake para Stop",
    message: fmt([
      ["Stop Restante", money(stopRemaining)],
      ["Stake Pré-Ajuste", money(stakePre)],
      ["Stake Final Aplicada", money(stakeFinal)],
    ]),
    data: { stop_remaining: stopRemaining, stake_pre: stakePre, stake_final: stakeFinal },
    action: "Respeitar limite exato do stop loss configurado",
  };
}

// ─── LOG 05D — Saldo Insuficiente / Ordem Cancelada ────────

export function log05D(balanceAvailable: number | null, stakeRequired: number): ZenixLog {
  return {
    title: "Ordem Cancelada",
    message: fmt([
      ["Motivo", "Saldo insuficiente"],
      ["Saldo Disponível", money(balanceAvailable)],
      ["Stake Necessária", money(stakeRequired)],
    ]),
    data: { balance_available: balanceAvailable, stake_required: stakeRequired, reason: "balance_insufficient" },
    action: "Cancelar operação e proteger sessão",
  };
}

// ─── LOG 05E — Order Sent ──────────────────────────────────

export interface Log05EParams {
  contractType: string | null;
  direction: string | null;
  stake: number;
  symbol: string | null;
  duration: number | null;
  durationUnit: string | null;
}

export function log05E(p: Log05EParams): ZenixLog {
  return {
    title: "Ordem Enviada",
    message: fmt([
      ["Contrato", p.contractType],
      ["Direção", p.direction],
      ["Stake", money(p.stake)],
      ["Símbolo", p.symbol],
      ["Duração", p.duration != null ? `${p.duration} ${p.durationUnit || ""}` : "N/A"],
    ]),
    data: { contract_type: p.contractType, direction: p.direction, stake: p.stake, symbol: p.symbol, duration: p.duration, duration_unit: p.durationUnit },
    action: "Aguardando confirmação da corretora",
  };
}

// ─── LOG 05F — Order Confirmed ─────────────────────────────

export interface Log05FParams {
  contractId: string;
  buyPrice: number | null;
  payout: number | null;
  latencyMs: number | null;
}

export function log05F(p: Log05FParams): ZenixLog {
  return {
    title: "Ordem Confirmada",
    message: fmt([
      ["Contract ID", p.contractId],
      ["Preço de Compra", money(p.buyPrice)],
      ["Payout", money(p.payout)],
      ["Latência", p.latencyMs != null ? `${p.latencyMs}ms` : "N/A"],
    ]),
    data: { contract_id: p.contractId, buy_price: p.buyPrice, payout: p.payout, latency_ms: p.latencyMs },
    action: "Monitorar liquidação do contrato",
  };
}

// ─── LOG 05G — Execution Error ─────────────────────────────

export function log05G(reason: string, errorCode: string | null, stake: number | null): ZenixLog {
  return {
    title: "Erro de Execução",
    message: fmt([
      ["Motivo", reason],
      ["Código", errorCode],
      ["Stake Tentada", money(stake)],
    ]),
    data: { reason, error_code: errorCode, stake },
    action: "Bloquear nova tentativa no ciclo atual",
  };
}

// ─── LOG 05H — Trade Lock On ───────────────────────────────

export function log05H(contractId: string | null, reason: string): ZenixLog {
  return {
    title: "Trade Lock Ativado",
    message: fmt([
      ["Contract ID", contractId],
      ["Motivo", reason],
    ]),
    data: { contract_id: contractId, reason },
    action: "Bloquear novas entradas até liquidação",
  };
}

// ─── LOG 05I — Trade Lock Off ──────────────────────────────

export function log05I(contractId: string | null, reason: string): ZenixLog {
  return {
    title: "Trade Lock Liberado",
    message: fmt([
      ["Contract ID", contractId],
      ["Motivo", reason],
    ]),
    data: { contract_id: contractId, reason },
    action: "Liberar motor para novas entradas",
  };
}

// ─── LOG 06 — Resultado da Operação ────────────────────────

export function log06(
  outcome: "win" | "loss",
  direction: string | null,
  stakeExecuted: number | null,
  profitAmount: number,
  balanceCurrent: number | null,
  sessionState: string,
): ZenixLog {
  const isWin = outcome === "win";
  return {
    title: "RESULTADO DA OPERAÇÃO",
    message: fmt([
      ["Status", isWin ? "WIN ✅" : "LOSS ❌"],
      ["Direção", direction],
      ["Stake", money(stakeExecuted)],
      ["Resultado Financeiro", signedMoney(profitAmount)],
      ["Saldo Atual", money(balanceCurrent)],
      ["Estado", sessionState],
    ]),
    data: { outcome, direction, stake: stakeExecuted, profit: profitAmount, balance: balanceCurrent, session_state: sessionState },
    action: isWin ? "Atualizar contadores e avaliar proteção" : "Atualizar contadores e avaliar recuperação",
  };
}

// ─── LOG 06A — Atualização de Contadores ───────────────────

export interface Log06AParams {
  lossStreakTotal: number;
  mgLevel: number;
  lossesAccumulated: number;
  sorosArmed: boolean;
  analysisActive: string;
  tradeMode: string;
  contractCurrent: string | null;
}

export function log06A(p: Log06AParams): ZenixLog {
  return {
    title: "Atualização de Contadores",
    message: fmt([
      ["Loss Consecutivos (geral)", p.lossStreakTotal],
      ["Nível Martingale", `M${p.mgLevel}`],
      ["Perdas Acumuladas", signedMoney(-Math.abs(p.lossesAccumulated))],
      ["Soros Armado", p.sorosArmed ? "Sim" : "Não"],
      ["Análise Ativa", p.analysisActive.toUpperCase()],
      ["Modo Atual", p.tradeMode.toUpperCase()],
      ["Contrato Atual", p.contractCurrent],
    ]),
    data: {
      loss_streak_total: p.lossStreakTotal,
      mg_level: p.mgLevel,
      losses_accumulated: p.lossesAccumulated,
      soros_armed: p.sorosArmed,
      analysis_active: p.analysisActive,
      trade_mode: p.tradeMode,
      contract_current: p.contractCurrent,
    },
    action: "Continuar ciclo operacional",
  };
}

// ─── LOG 07 — Soros Nível 1 ────────────────────────────────

export function log07(stakeBase: number, profitLastWin: number, stakeSoros: number): ZenixLog {
  return {
    title: "Soros Nível 1",
    message: fmt([
      ["Stake Base", money(stakeBase)],
      ["Lucro do WIN anterior", signedMoney(profitLastWin)],
      ["Stake Soros Calculada", money(stakeSoros)],
    ]),
    data: { stake_base: stakeBase, profit_last_win: profitLastWin, stake_soros: stakeSoros },
    action: "Aplicar Soros na próxima entrada válida",
  };
}

// ─── LOG 08 — Soros Resetado ───────────────────────────────

export function log08(reason: string, stakeBase: number): ZenixLog {
  return {
    title: "Soros Resetado",
    message: fmt([
      ["Motivo", reason],
      ["Stake Base", money(stakeBase)],
    ]),
    data: { reason, stake_base: stakeBase },
    action: "Voltar para stake base",
  };
}

// ─── LOG 09 — Troca de Modo ───────────────────────────────

export function log09(modePrev: string, modeNew: string, reason: string): ZenixLog {
  return {
    title: "Troca de Modo",
    message: fmt([
      ["Modo Anterior", modePrev.toUpperCase()],
      ["Novo Modo", modeNew.toUpperCase()],
      ["Motivo", reason],
    ]),
    data: { mode_prev: modePrev, mode_new: modeNew, reason },
    action: "Aplicar critérios do novo modo",
  };
}

// ─── LOG 10 — Troca de Contrato para Recuperação ───────────

export function log10(
  contractPrev: string | null,
  contractNew: string | null,
  tradeMode: string,
): ZenixLog {
  return {
    title: "Troca de Contrato",
    message: fmt([
      ["Contrato Anterior", contractPrev],
      ["Novo Contrato", contractNew],
      ["Motivo", "2 perdas seguidas no contrato inicial"],
      ["Análise Ativa", "RECUPERAÇÃO"],
      ["Modo Ativo", tradeMode.toUpperCase()],
    ]),
    data: { contract_prev: contractPrev, contract_new: contractNew, trade_mode: tradeMode },
    action: "Iniciar recuperação no novo contrato",
  };
}

// ─── LOG 11 — Nível de Martingale ──────────────────────────

export function log11(
  mgLevel: number,
  lossesAccumulated: number,
  stakeNext: number,
  riskProfile: string,
): ZenixLog {
  return {
    title: "Recuperação Ativa",
    message: fmt([
      ["Nível Atual", `M${mgLevel}`],
      ["Perdas Acumuladas", signedMoney(-Math.abs(lossesAccumulated))],
      ["Stake Calculada", money(stakeNext)],
      ["Limite Máximo", "M5"],
      ["Perfil", riskProfile.toUpperCase()],
    ]),
    data: { mg_level: mgLevel, losses_accumulated: lossesAccumulated, stake_next: stakeNext, risk_profile: riskProfile },
    action: "Executar próxima entrada de recuperação",
  };
}

// ─── LOG 11A — Condição de Fim da Recuperação ──────────────

export function log11A(
  riskProfile: string,
  lossesAccumulated: number,
  extraProfitProfile: number,
  recoveryTargetTotal: number,
  recoveredSoFar: number,
  recoveryStatus: string,
): ZenixLog {
  return {
    title: "Condição de Fim da Recuperação",
    message: fmt([
      ["Perfil", riskProfile.toUpperCase()],
      ["Perdas Acumuladas", signedMoney(-Math.abs(lossesAccumulated))],
      ["Lucro Adicional do Perfil", signedMoney(extraProfitProfile)],
      ["Alvo Total da Recuperação", money(recoveryTargetTotal)],
      ["Recuperado Até Agora", money(recoveredSoFar)],
      ["Status", recoveryStatus],
    ]),
    data: {
      risk_profile: riskProfile,
      losses_accumulated: lossesAccumulated,
      extra_profit_profile: extraProfitProfile,
      recovery_target_total: recoveryTargetTotal,
      recovered_so_far: recoveredSoFar,
      recovery_status: recoveryStatus,
    },
    action: recoveryStatus === "Concluída" ? "Encerrar recuperação" : "Continuar recuperação",
  };
}

// ─── LOG 12 — Pausa Estratégica ────────────────────────────

export function log12(pauseSeconds: number): ZenixLog {
  return {
    title: "Pausa Estratégica Ativada",
    message: fmt([
      ["Motivo", "Recuperação após sequência >= 5 losses"],
      ["Duração", `${pauseSeconds}s`],
      ["Objetivo", "Reduzir exposição à alta volatilidade"],
    ]),
    data: { pause_seconds: pauseSeconds, reason: "loss_streak_threshold" },
    action: "Pausar entradas e retomar após timer",
  };
}

// ─── LOG 12A — Retorno da Pausa Estratégica ────────────────

export function log12A(): ZenixLog {
  return {
    title: "Retorno da Pausa Estratégica",
    message: fmt([
      ["Status", "Pausa concluída"],
    ]),
    data: { paused: false },
    action: "Retomar análise e entradas normalmente",
  };
}

// ─── LOG 13 — Recuperação Concluída ────────────────────────

export function log13(
  lossesRecovered: number,
  extraProfit: number,
  recoveryTotal: number,
): ZenixLog {
  return {
    title: "Recuperação Concluída",
    message: fmt([
      ["Perdas Recuperadas", money(lossesRecovered)],
      ["Lucro Adicional", signedMoney(extraProfit)],
      ["Total Recuperado", money(recoveryTotal)],
    ]),
    data: { losses_recovered: lossesRecovered, extra_profit: extraProfit, recovery_total: recoveryTotal },
    action: "Reset para principal",
  };
}

// ─── LOG 13A — Reset Pós-Recuperação ───────────────────────

export function log13A(
  contractRecovery: string | null,
  contractPrimary: string | null,
  modeCurrent: string,
): ZenixLog {
  return {
    title: "Reset Pós-Recuperação",
    message: fmt([
      ["Análise", "RECUPERAÇÃO → PRINCIPAL"],
      ["Contrato", `${contractRecovery || "N/A"} → ${contractPrimary || "N/A"}`],
      ["Modo", `${modeCurrent.toUpperCase()} → NORMAL`],
      ["Martingale", "resetado"],
      ["Soros", "resetado"],
      ["Contadores", "resetados"],
    ]),
    data: { contract_from: contractRecovery, contract_to: contractPrimary, mode_from: modeCurrent, mode_to: "normal" },
    action: "Voltar ao ciclo padrão",
  };
}

// ─── LOG 14 — Limite de Martingale Atingido ────────────────

export function log14(lossTotalSequence: number, balanceCurrent: number | null): ZenixLog {
  return {
    title: "Limite de Recuperação Atingido",
    message: fmt([
      ["Nível Máximo", "M5"],
      ["Perda Total da Sequência", signedMoney(-Math.abs(lossTotalSequence))],
      ["Saldo Atual", money(balanceCurrent)],
    ]),
    data: { max_level: 5, loss_total_sequence: lossTotalSequence, balance: balanceCurrent },
    action: "Reset de stake e reinício do ciclo",
  };
}

// ─── LOG 15 — Status do Stop Blindado ──────────────────────

export function log15(
  blindadoStatus: string,
  profitCurrent: number,
  blindadoTriggerValue: number,
  profitPeak: number,
  profitFloor: number,
): ZenixLog {
  return {
    title: "Status do Stop Blindado",
    message: fmt([
      ["Status", blindadoStatus],
      ["Lucro Atual", signedMoney(profitCurrent)],
      ["Ativação (40% da meta)", money(blindadoTriggerValue)],
      ["Pico Atual", signedMoney(profitPeak)],
      ["Piso Atual (50% do pico)", signedMoney(profitFloor)],
    ]),
    data: {
      blindado_status: blindadoStatus,
      profit_current: profitCurrent,
      blindado_trigger_value: blindadoTriggerValue,
      profit_peak: profitPeak,
      profit_floor: profitFloor,
    },
    action: blindadoStatus === "ATIVO" ? "Monitorar piso de proteção" : "Aguardando ativação",
  };
}

// ─── LOG 16 — Stop Blindado Ativado ────────────────────────

export function log16(profitCurrent: number, profitPeak: number, profitFloor: number): ZenixLog {
  return {
    title: "Stop Blindado Ativado",
    message: fmt([
      ["Lucro no momento", signedMoney(profitCurrent)],
      ["Pico Inicial", signedMoney(profitPeak)],
      ["Piso Inicial", signedMoney(profitFloor)],
    ]),
    data: { profit_current: profitCurrent, profit_peak: profitPeak, profit_floor: profitFloor },
    action: "Ativar proteção dinâmica e monitorar piso",
  };
}

// ─── LOG 17 — Stop Blindado Atingido ───────────────────────

export function log17(profitCurrent: number, profitFloor: number): ZenixLog {
  return {
    title: "Stop Blindado Atingido",
    message: fmt([
      ["Lucro Atual", signedMoney(profitCurrent)],
      ["Piso de Proteção", signedMoney(profitFloor)],
    ]),
    data: { profit_current: profitCurrent, profit_floor: profitFloor },
    action: "Travar novas entradas e encerrar sessão",
  };
}

// ─── LOG 18 — Stop Loss Atingido ───────────────────────────

export function log18(lossTotal: number, balanceEnd: number | null): ZenixLog {
  return {
    title: "Stop Loss Atingido",
    message: fmt([
      ["Perda Total", signedMoney(-Math.abs(lossTotal))],
      ["Saldo Final", money(balanceEnd)],
    ]),
    data: { loss_total: lossTotal, balance_end: balanceEnd },
    action: "Encerramento imediato da sessão",
  };
}

// ─── LOG 19 — Meta de Lucro Atingida ───────────────────────

export function log19(
  profitTarget: number,
  profitFinal: number,
  balanceEnd: number | null,
  opsTotal: number,
): ZenixLog {
  return {
    title: "Meta de Lucro Atingida",
    message: fmt([
      ["Meta", money(profitTarget)],
      ["Lucro Final", signedMoney(profitFinal)],
      ["Saldo Final", money(balanceEnd)],
      ["Operações Executadas", opsTotal],
    ]),
    data: { profit_target: profitTarget, profit_final: profitFinal, balance_end: balanceEnd, ops_total: opsTotal },
    action: "Encerrar sessão",
  };
}

// ─── LOG 20 — Resumo de Sessão ─────────────────────────────

export interface Log20Params {
  sessionDuration: string;
  opsTotal: number;
  winsTotal: number;
  lossesTotal: number;
  winratePct: number;
  profitFinal: number;
  maxDrawdown: number;
  maxLossStreak: number;
  recoveryActivations: number;
  pauseCount: number;
}

export function log20(p: Log20Params): ZenixLog {
  return {
    title: "Resumo de Sessão",
    message: fmt([
      ["Duração", p.sessionDuration],
      ["Operações", p.opsTotal],
      ["Wins", p.winsTotal],
      ["Losses", p.lossesTotal],
      ["Win Rate", pct(p.winratePct)],
      ["Lucro Final", signedMoney(p.profitFinal)],
      ["Drawdown Máximo", money(p.maxDrawdown)],
      ["Maior Loss Streak", p.maxLossStreak],
      ["Ativações Recuperação", p.recoveryActivations],
      ["Pausas Estratégicas", p.pauseCount],
    ]),
    data: {
      session_duration: p.sessionDuration,
      ops_total: p.opsTotal,
      wins_total: p.winsTotal,
      losses_total: p.lossesTotal,
      winrate_pct: p.winratePct,
      profit_final: p.profitFinal,
      max_drawdown: p.maxDrawdown,
      max_loss_streak: p.maxLossStreak,
      recovery_activations: p.recoveryActivations,
      pause_count: p.pauseCount,
    },
    action: "Sessão finalizada",
  };
}

// ─── LOG 29 — Erro de API / Conexão ────────────────────────

export function log29(errorType: string, attempt: number, maxAttempts: number): ZenixLog {
  return {
    title: "Erro de Conexão",
    message: fmt([
      ["Tipo", errorType],
      ["Tentativa", `${attempt} de ${maxAttempts}`],
      ["Status", "Operações pausadas temporariamente"],
    ]),
    data: { error_type: errorType, attempt, max_attempts: maxAttempts },
    action: "Operações pausadas temporariamente",
  };
}

// ─── LOG 29A — Erro Crítico de Execução ────────────────────

export function log29A(reason: string, impactAmount: number | null): ZenixLog {
  return {
    title: "Erro Crítico de Execução",
    message: fmt([
      ["Motivo", reason],
      ["Impacto Financeiro", impactAmount != null ? signedMoney(-Math.abs(impactAmount)) : "N/A"],
    ]),
    data: { reason, impact_amount: impactAmount },
    action: "Proteger sessão e bloquear nova tentativa no ciclo atual",
  };
}

// ─── LOG 30 — Forced Shutdown ──────────────────────────────

export function log30(reason: string, balance: number | null, profit: number | null): ZenixLog {
  return {
    title: "Encerramento Forçado",
    message: fmt([
      ["Motivo", reason],
      ["Saldo", money(balance)],
      ["Lucro", profit != null ? signedMoney(profit) : "N/A"],
    ]),
    data: { reason, balance, profit },
    action: "Sessão encerrada forçadamente",
  };
}

// ─── LOG 31 — Heartbeat ────────────────────────────────────

export function log31(uptimeMs: number, tickCount: number, balance: number | null): ZenixLog {
  return {
    title: "Heartbeat",
    message: fmt([
      ["Uptime", `${Math.floor(uptimeMs / 60000)}m`],
      ["Ticks Processados", tickCount],
      ["Saldo", money(balance)],
    ]),
    data: { uptime_ms: uptimeMs, tick_count: tickCount, balance },
    action: "Sistema operacional",
  };
}
