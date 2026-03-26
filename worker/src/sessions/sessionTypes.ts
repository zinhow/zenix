import { CircularBuffer, Tick } from "../infra/circularBuffer";
import { DerivClient } from "../deriv/derivClient";
import { TickStream } from "../deriv/tickStream";

/**
 * Session types supported by the Zenix Execution Engine.
 * Only 'strategy' is implemented now; others are reserved for future engines.
 */
export type SessionType = "strategy" | "agent" | "copy" | "signal";

/**
 * Represents the runtime state of an active session in memory.
 */
export interface SessionRuntime {
  sessionId: string;
  userId: string;
  sessionType: SessionType;
  strategyId: string | null;
  status: "running" | "paused";

  /** The engine instance responsible for this session's logic */
  engine: SessionEngine | null;

  /** Deriv WebSocket client (one per session, isolated) */
  derivClient: DerivClient | null;

  /** Tick stream subscription (one per session) */
  tickStream: TickStream | null;

  /** Circular buffer of recent ticks for filter evaluation */
  tickBuffer: CircularBuffer<Tick>;

  /** Strategy configuration loaded from DB */
  strategyConfig: Record<string, unknown> | null;

  /** Deriv API token for this session */
  derivToken: string | null;

  /** Timestamp of last activity (for heartbeat) */
  lastActivityAt: number;

  // ─── Contract Execution Guards ─────────────────────────

  /** True while a contract is being placed/monitored. Prevents concurrent trades. */
  tradeLock: boolean;

  /** The Deriv contract ID of the currently active contract, if any. */
  currentContractId: string | null;

  // ─── DB Heartbeat ──────────────────────────────────────

  /** Timer handle for periodic last_tick_at updates */
  heartbeatTimer: ReturnType<typeof setInterval> | null;

  // ─── Protection State (in-memory) ─────────────────────

  /** Running P&L for the session (sum of all trade profits) */
  lucroAtual: number;

  /** Peak P&L reached during the session (for stop blindado) */
  lucroMaximo: number;

  /** Count of consecutive losses (resets on win). Used by pausa técnica. */
  consecutiveLosses: number;

  /** Count of consecutive wins (resets on loss). Used by Soros. */
  consecutiveWins: number;

  /** Total trades executed in this session */
  totalTrades: number;

  /** Total wins in this session */
  totalWins: number;

  /** Total losses in this session */
  totalLosses: number;

  /** Timer handle for pausa técnica resume */
  pausaTimer: ReturnType<typeof setTimeout> | null;

  // ─── Recovery State (in-memory) ───────────────────────

  /** Whether the session is currently in recovery mode */
  emRecuperacao: boolean;

  /** Pending amount to recover (>= 0) */
  valorRecuperar: number;

  /** Current recovery parcel (1-based, 0 if not in recovery) */
  parcelaAtual: number;

  /** Recommended stake for the next recovery trade */
  nextRecoveryStake: number;

  // ─── Installment Recovery State (in-memory) ───────────

  /** Whether currently in installment (parcelada) recovery mode */
  emRecuperacaoParcelada: boolean;

  /** Accumulated raw loss in the current recovery cycle */
  prejuizoAcumuladoCiclo: number;

  /** Number of installment parcels executed in current cycle */
  parcelasExecutadas: number;

  /** Consecutive losses within the current recovery cycle (resets on win) */
  consecutiveLossesRecovery: number;

  // ─── Delay State (in-memory) ──────────────────────────

  /** Timestamp (ms) of the last completed trade */
  lastTradeAt: number | null;

  /** Outcome of the last completed trade */
  lastOutcome: "win" | "loss" | null;

  // ─── Last Trade Financial Data (in-memory) ────────────

  /** Payout received on the last settled trade (for payout rate estimation) */
  lastTradePayout: number | null;

  /** Stake used on the last settled trade (for payout rate estimation) */
  lastTradeStake: number | null;

  // ─── Trading Mode Transition (in-memory) ──────────────

  /** The user's chosen trading mode from the strategy config (restored on recovery exit) */
  initialTradingMode: string;

  /** The currently active trading mode (may differ during recovery) */
  currentTradingMode: string;

  /** Count of losses in NORMAL mode during current recovery cycle (resets on mode transition or recovery exit) */
  recoveryNormalLosses: number;

  // ─── Session Summary Counters ─────────────────────────
  // These are incremented during the session and used in LOG 20 (session summary).
  // They are NOT persisted to the DB during the session — only used at stop time.

  /** How many times recovery mode was entered during this session */
  recoveryActivations: number;

  /** How many times the session was paused (user + technical combined) */
  pauseCount: number;

  /** Peak consecutive loss streak observed during this session (never resets) */
  maxConsecutiveLosses: number;

  /** Minimum P&L reached during the session (for accurate max drawdown) */
  lucroMinimo: number;

  // ─── Tick Reentrance Guard ────────────────────────────
  /** True while onTick pipeline is executing. Prevents interleaved analysis. */
  isProcessingTick: boolean;

  // ─── Event Sequencing ────────────────────────────────
  /** Monotonically incrementing counter for deterministic log ordering within session */
  eventIndex: number;

  // ─── Risk Engine State (in-memory) ────────────────────

  /** Initial bankroll captured at session start (NEVER changes). Used as fixed reference for stop loss. */
  saldoInicial: number;

  /** Running exposure in current recovery cycle (sum of stakes placed during recovery). Resets on cycle exit. */
  exposureAtual: number;

  // ─── Recovery Flag (restart resilience) ───────────────
  /** True if this runtime was hydrated from DB during recoverSessions(). Used to skip captureInitialBalance(). */
  __recoveredFromDb?: boolean;
}

/**
 * Interface that all execution engines must implement.
 * strategyEngine, agentEngine, copyEngine, signalEngine.
 */
export interface SessionEngine {
  readonly engineType: SessionType;

  /** Initialize the engine with session data */
  initialize(runtime: SessionRuntime): Promise<void>;

  /** Called on each new tick */
  onTick(tick: Tick, runtime: SessionRuntime): Promise<void>;

  /** Pause the engine */
  pause(runtime: SessionRuntime): Promise<void>;

  /** Resume the engine */
  resume(runtime: SessionRuntime): Promise<void>;

  /** Cleanup and stop the engine */
  stop(runtime: SessionRuntime): Promise<void>;
}

/**
 * Command as read from the engine_commands table
 */
export interface EngineCommand {
  id: string;
  user_id: string;
  command_type: "start" | "pause" | "resume" | "stop";
  strategy_id: string | null;
  session_id: string | null;
  payload: Record<string, unknown> | null;
  status: string;
  created_at: string;
}
