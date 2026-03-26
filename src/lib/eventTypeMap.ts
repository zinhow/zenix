/**
 * eventTypeMap.ts
 *
 * Single source of truth for event_type → visual mapping in MonitorLogs.
 * Extracted from MonitorLogs.tsx so tests can import the real map
 * instead of recreating it manually.
 */

export type LogColorCategory =
  | "green"
  | "red"
  | "blue"
  | "amber"
  | "purple"
  | "teal"
  | "slate";

export interface EventMeta {
  color: LogColorCategory;
  code: string;
}

export const eventTypeMap: Record<string, EventMeta> = {
  // Session lifecycle
  session_started:    { color: "teal",  code: "01" },
  session_paused:     { color: "teal",  code: "SES" },
  session_resumed:    { color: "teal",  code: "SES" },
  session_stopped:    { color: "teal",  code: "SES" },
  session_summary:    { color: "blue",  code: "20" },
  // Data & analysis
  state_snapshot:     { color: "blue",  code: "00" },
  data_collection:    { color: "blue",  code: "02" },
  analysis_started:   { color: "blue",  code: "03" },
  // Signals & validation
  signal_generated:   { color: "blue",  code: "05" },
  pre_order_validation: { color: "blue", code: "05A" },
  stake_adjust_target: { color: "blue", code: "05B" },
  stake_adjust_stop:  { color: "blue",  code: "05C" },
  balance_insufficient: { color: "amber", code: "05D" },
  // Order execution
  order_sent:         { color: "blue",  code: "05E" },
  order_confirmed:    { color: "blue",  code: "05F" },
  execution_error:    { color: "red",   code: "05G" },
  trade_lock_on:      { color: "amber", code: "05H" },
  trade_lock_off:     { color: "blue",  code: "05I" },
  // Stake
  stake_resolved:     { color: "blue",  code: "STK" },
  stake_blocked:      { color: "red",   code: "STK" },
  soros_applied:      { color: "blue",  code: "07" },
  soros_cycle_complete: { color: "purple", code: "07" },
  soros_reset:        { color: "amber", code: "08" },
  // Trade results
  trade_result:       { color: "blue",  code: "06" },
  trade_win:          { color: "green", code: "06" },
  trade_loss:         { color: "red",   code: "06" },
  counter_update:     { color: "blue",  code: "06A" },
  // Filters
  filters_passed:     { color: "blue",  code: "FLT" },
  filters_blocked:    { color: "amber", code: "04" },
  // Delay
  delay_active:       { color: "amber", code: "DLY" },
  // Contract / mode
  contract_bought:    { color: "blue",  code: "BUY" },
  mode_transition:    { color: "teal",   code: "09" },
  // Recovery / martingale
  recovery_entered:   { color: "purple", code: "11" },
  recovery_continued: { color: "purple", code: "11" },
  recovery_end_condition: { color: "purple", code: "11A" },
  recovery_exited:    { color: "purple", code: "13" },
  post_recovery_reset: { color: "blue",  code: "13A" },
  martingale_limit:   { color: "amber",  code: "14" },
  // Legacy aliases
  recovery_condition: { color: "purple", code: "11A" },
  recovery_completed: { color: "purple", code: "13" },
  recovery_reset:     { color: "blue",   code: "13A" },
  martingale_level:   { color: "purple", code: "11" },
  martingale_limit_hit: { color: "amber", code: "14" },
  mode_change:        { color: "teal",   code: "09" },
  mode_change_log:    { color: "teal",   code: "09" },
  // Pauses
  pausa_tecnica_triggered: { color: "amber", code: "12" },
  pause_return:       { color: "blue",  code: "12A" },
  strategic_pause:    { color: "amber", code: "12" },
  // Blindado / protection
  blindado_status:    { color: "blue",  code: "15" },
  blindado_activated: { color: "amber", code: "16" },
  blindado_triggered: { color: "amber", code: "17" },
  stop_blindado_triggered: { color: "amber", code: "17" },
  // Stops
  stop_gain_triggered: { color: "green", code: "19" },
  stop_loss_triggered: { color: "red",   code: "18" },
  // System / errors
  api_error:          { color: "amber", code: "29" },
  critical_error:     { color: "red",   code: "29A" },
  forced_shutdown:    { color: "red",   code: "30" },
  heartbeat:          { color: "slate", code: "31" },
  // Orphan reconciliation
  orphan_reconciliation_started: { color: "slate", code: "ORP" },
  orphan_reconciled:  { color: "slate", code: "ORP" },
  orphan_reconciliation_failed: { color: "red", code: "ORP" },
  orphan_reattach:    { color: "slate", code: "ORP" },
  orphan_settled:     { color: "slate", code: "ORP" },
  // Tick telemetry
  tick_received:      { color: "slate", code: "TCK" },
  paused_tick_skipped: { color: "amber", code: "SKP" },
  trade_lock_tick_skipped: { color: "amber", code: "SKP" },
  // Session end
  session_end:        { color: "red",   code: "END" },
  // Virtual trade
  virtual_trade_result: { color: "purple", code: "VRT" },
  // Stake adjustments
  stake_adjusted:     { color: "blue",  code: "STK" },
  stake_adjusted_meta: { color: "blue", code: "05B" },
  stake_adjusted_stop: { color: "blue", code: "05C" },
  // Errors
  fatal_deriv_error:  { color: "red",   code: "29" },
  critical_execution_error: { color: "red", code: "29A" },
  contract_switch:    { color: "teal",  code: "10" },
  // Hydration
  hydration:          { color: "slate", code: "HYD" },
};

export const defaultEventMeta: EventMeta = { color: "slate", code: "LOG" };
