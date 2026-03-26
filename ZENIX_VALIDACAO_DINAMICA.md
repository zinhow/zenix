# VALIDAÇÃO DINÂMICA — STRATEGYENGINE

## 1. MATRIZ DE RISCOS REAIS

| # | Risco | Condição de Disparo | Impacto | Evidência no Código | Status |
|---|-------|---------------------|---------|---------------------|--------|
| 1 | **Pausa técnica perdida pós-restart** | Worker reinicia enquanto `pausaTimer` (setTimeout) está ativo | Sessão restaurada com status `paused` no DB, mas sem timer de retomada automática. Fica travada para sempre em `paused`, sem processar ticks. | `recoverSessions()` (sessionManager.ts:601) chama `engine.pause(runtime)` se `status === "paused"`, mas o `pause()` do StrategyEngine (index.ts:2348) é um **no-op** — apenas loga. **NÃO recria o `setTimeout`** que `pauseSession()` (index.ts:2274) criou originalmente. | **PROVADO INSEGURO** |
| 2 | **Recovery pós-restart com estado incompleto** | Worker reinicia no meio de um ciclo de recovery | `emRecuperacao` e `valorRecuperar` e `parcelaAtual` são restaurados do DB (sessionManager.ts:559-561). **MAS** `emRecuperacaoParcelada`, `prejuizoAcumuladoCiclo`, `parcelasExecutadas`, `consecutiveLossesRecovery` **NÃO são restaurados** — ficam com valor default 0/false do `buildRuntime()`. | `runtimeStateSnapshot()` (sessionLifecycle.ts:20-38) **NÃO persiste**: `emRecuperacaoParcelada`, `prejuizoAcumuladoCiclo`, `parcelasExecutadas`, `consecutiveLossesRecovery`, `nextRecoveryStake`. `recoverSessions()` **NÃO hidrata** esses campos. | **PROVADO INSEGURO** |
| 3 | **`exposureAtual` não persistido** | Worker reinicia durante recovery | `exposureAtual` (soma das stakes na recovery) reseta para 0. O Risk Engine verifica exposição acumulada — após restart, o limite fica artificialmente "liberado". | `runtimeStateSnapshot()` não inclui `exposureAtual`. `buildRuntime()` inicializa com 0. | **PROVADO INSEGURO** |
| 4 | **`nextRecoveryStake` não persistido** | Worker reinicia durante recovery | Sessão restaura `emRecuperacao=true` mas `nextRecoveryStake=0`. No próximo tick, `resolveStake()` recebe `nextRecoveryStake=0` → `isValidStake(0)=false` → cai para base stake ou fallback 0 → sessão pode parar. | `runtimeStateSnapshot()` não inclui `nextRecoveryStake`. `stakeManager.ts:48`: `emRecuperacao && isValidStake(nextRecoveryStake)` → false → não usa recovery stake. | **PROVADO INSEGURO** |
| 5 | **Perfil "fixo" cai como "moderado" no riskEngine** | Usuário configura perfil_risco = "fixo" | `resolveRiskProfile("fixo")` em riskProfiles.ts:61-65 → `mode` não é "conservador"/"moderado"/"agressivo" → **retorna `RISK_PROFILES.moderado`**. Perfil fixo recebe limites de risco do moderado (5% stake, 20% exposure, 25% stop loss, 6 perdas consecutivas). | riskProfiles.ts:62: `if (mode === "conservador" || mode === "moderado" || mode === "agressivo")` — "fixo" não está na lista. | **PROVADO INSEGURO** — O perfil fixo herda limites do moderado. Não causa bug funcional grave (é proteção "grátis"), mas o comportamento não corresponde à intenção. Com perfil fixo, o riskEngine pode pausar por consecutiveLosses=6, o que é inesperado para o usuário. |
| 6 | **Stop reason não persistido no campo correto** | Qualquer encerramento por proteção | O motivo vai para `engine_logs` (event_type `session_end`, `stop_gain_triggered`, etc.) e para o campo `status="stopped"` no DB. **MAS** não existe coluna `stop_reason` em `trading_sessions`. O motivo é reconstruído a partir dos logs no frontend. | `stopSession()` (index.ts:2212-2220): persiste `status:"stopped"`, `ended_at`, e `runtimeStateSnapshot` mas NÃO um campo `stop_reason`. O frontend usa `fetchTerminationReasonWithRetry()` para buscar o motivo nos logs. | **PARCIAL** — Funcional via logs, mas frágil se logs atrasarem. |
| 7 | **Risco de dupla execução após restart** | Restart com `current_contract_id` presente | `recoverSessions()` (sessionManager.ts:574-582): se `current_contract_id` existe, seta `tradeLock=true` e `currentContractId`. Depois `engine.initialize()` chama `handleOrphanContract()` (index.ts:136) que reconcilia via API. **Tradição bloqueada corretamente.** | tradeLock evita nova ordem. handleOrphanContract resolve ou reattacha. | **PROVADO SEGURO** |
| 8 | **Sessão órfã (running no DB, worker morto)** | Worker morre sem shutdown graceful | Sessão fica com `status=running` no DB sem worker vivo. **Mitigação**: `recoverSessions()` restaura sessões com status `running` ou `paused` no boot seguinte. | sessionManager.ts:497-500: `select * where status IN ["running","paused"]`. | **PROVADO SEGURO** (desde que novo worker suba) |
| 9 | **Recovery volta com stake errada** | Restart no meio da recovery | Combinação de riscos 2+4: `emRecuperacao=true` restaurado, mas `nextRecoveryStake=0` e `consecutiveLossesRecovery=0`. O stakeManager não tem recovery stake → usa base stake. Se o próximo trade for loss, `handleEntryLoss` é chamado (porque `lastPhase=entrada`), recalculando recovery do zero — perdendo o histórico de acumulação. | stakeManager.ts:48 + recoveryManager handleEntryLoss. | **PROVADO INSEGURO** |
| 10 | **`saldoInicial` restaurado corretamente?** | Restart | `saldoInicial` é persistido na coluna `saldo_inicial` da tabela. **MAS** `recoverSessions()` NÃO hidrata `runtime.saldoInicial` — fica 0. No `captureInitialBalance()` que roda em `initialize()`, sobrescreve com o saldo ATUAL (pós-trades), corrompendo a referência fixa de stop loss do riskEngine. | sessionManager.ts:552-572: hidrata lucroAtual, emRecuperacao, etc., mas **NÃO** saldoInicial. index.ts:445: `runtime.saldoInicial = balance` (balance ATUAL). | **PROVADO INSEGURO** |

---

## 2. RECOVER SESSIONS / BOOTSTRAP

### O que executa no boot

```
main() → recoverSessions() → para cada sessão running/paused:
  1. Carrega strategy do DB
  2. Carrega Deriv token
  3. Cria engine via createEngine("strategy")
  4. buildRuntime() com DEFAULTS zerados
  5. Hidrata runtime com campos persistidos do DB
  6. activeSessions.set()
  7. engine.initialize() → connectDeriv + captureInitialBalance + startHeartbeat
  8. Se status === "paused" → engine.pause() (que é NO-OP)
```

### Campos restaurados do DB ✅

| Campo Runtime | Coluna DB | Restaurado? |
|---|---|---|
| lucroAtual | lucro_atual | ✅ |
| lucroMaximo | lucro_maximo | ✅ |
| totalTrades | total_trades | ✅ |
| totalWins | total_wins | ✅ |
| totalLosses | total_losses | ✅ |
| consecutiveLosses | losses_recuperacao | ✅ |
| emRecuperacao | em_recuperacao | ✅ |
| valorRecuperar | valor_recuperar | ✅ |
| parcelaAtual | parcela_atual | ✅ |
| currentTradingMode | modo_atual | ✅ |
| consecutiveWins | consecutive_wins | ✅ |
| recoveryNormalLosses | recovery_normal_losses | ✅ |
| lastOutcome | last_outcome | ✅ |
| lastTradeAt | last_trade_at | ✅ |
| currentContractId + tradeLock | current_contract_id | ✅ |

### Campos NÃO persistidos e NÃO restaurados ❌

| Campo Runtime | Persistido? | Restaurado? | Impacto |
|---|---|---|---|
| `saldoInicial` | ✅ (coluna `saldo_inicial`) | ❌ NÃO hidratado | **CRÍTICO**: captureInitialBalance() sobrescreve com saldo atual |
| `exposureAtual` | ❌ | ❌ | **ALTO**: risk engine perde contexto de exposição |
| `nextRecoveryStake` | ❌ | ❌ | **CRÍTICO**: recovery fica sem stake calculada |
| `emRecuperacaoParcelada` | ❌ | ❌ | **ALTO**: parceled recovery perde modo |
| `prejuizoAcumuladoCiclo` | ❌ | ❌ | **ALTO**: cálculo de parcelas fica errado |
| `parcelasExecutadas` | ❌ | ❌ | **MÉDIO**: parcelas reiniciam do zero |
| `consecutiveLossesRecovery` | ❌ | ❌ | **MÉDIO**: gatilho de parcelamento reinicia |
| `lastTradePayout` | ❌ | ❌ | **BAIXO**: fallback para default 0.80 |
| `lastTradeStake` | ❌ | ❌ | **BAIXO**: fallback para default 0.80 |
| `recoveryActivations` | ❌ | ❌ | **COSMÉTICO**: afeta só session_summary |
| `pauseCount` | ❌ | ❌ | **COSMÉTICO** |
| `maxConsecutiveLosses` | ❌ | ❌ | **COSMÉTICO** |
| `lucroMinimo` | ❌ | ❌ | **COSMÉTICO**: max drawdown no summary |
| `pausaTimer` | N/A (in-memory) | ❌ | **CRÍTICO**: pausa fica permanente |

### Resumo: Restaura timers? NÃO. Restaura pause corretamente? NÃO. Restaura recovery completo? PARCIAL (apenas 3 de 8 campos de recovery).

---

## 3. PLANO DE TESTE

### S1 — Happy Path

**Pré-condições:**
- Strategy: Volatility 10 Index (R_10), Digit Over 2, stake $0.35, meta $1, stop loss $1, modo NORMAL, perfil FIXO, sem filtros/recovery/pausas/delays
- Conta demo Deriv com saldo > $10
- Worker rodando com env vars corretas

**Passos:**
1. Frontend: criar estratégia S1 e iniciar sessão
2. Confirmar log `session_started` no engine_logs
3. Confirmar `saldo_inicial` gravado em trading_sessions
4. Aguardar ticks: confirmar `tick_received` (throttled) nos logs
5. Aguardar `data_collection` até buffer encher
6. Aguardar `filters_passed` ou `filters_blocked` (sem filtros = passagem direta)
7. Aguardar `signal_generated` → `order_sent` → `order_confirmed`
8. Aguardar settlement: `trade_result` (win ou loss)
9. Confirmar `trade_history` recebeu registro
10. Se win: confirmar lucroAtual > 0 em trading_sessions
11. Repetir até meta ($1) ou stop loss ($1)
12. Confirmar `stop_gain_triggered` ou `stop_loss_triggered`
13. Confirmar `session_end` → `session_summary` → `session_stopped`
14. Confirmar `status=stopped`, `ended_at` preenchido

**Logs esperados (ordem):**
`session_started` → N×(`tick_received`) → `data_collection` → `analysis_started` → `signal_generated` → `stake_resolved` → `pre_order_validation` → `order_sent` → `trade_lock_on` → `order_confirmed` → `contract_bought` → `trade_lock_off` → `trade_result` → `counter_update` → `state_snapshot` → ... → `stop_gain_triggered`/`stop_loss_triggered` → `session_end` → `session_summary` → `session_stopped`

**Estado esperado no banco:**
- `trading_sessions.status = "stopped"`
- `trading_sessions.ended_at IS NOT NULL`
- `trading_sessions.lucro_atual` próximo de ±$1
- `trade_history` com N registros
- `engine_logs` com sequência completa

**Critérios de aprovação:**
- [x] Todos os logs na ordem correta
- [x] trade_history.lucro soma = trading_sessions.lucro_atual
- [x] session termina por proteção, não por erro
- [x] saldo_atual reflete balance real da Deriv

**Critérios de reprovação:**
- [ ] session fica em "running" sem trades
- [ ] erro fatal na conexão Deriv
- [ ] trade executado mas não persistido
- [ ] session não encerra ao atingir meta/stop

---

### S2 — Restart em Pausa Técnica

**Pré-condições:**
- Strategy: mesma S1, MAS com `pausa_tecnica=true`, `pausa_losses=3`, `pausa_duracao=60`
- Perfil CONSERVADOR (recovery ativo, martingale 2 parcelas)
- Worker rodando

**Passos:**
1. Iniciar sessão
2. Forçar 3 losses consecutivos (mercado faz)
3. Confirmar log `pausa_tecnica_triggered`
4. Confirmar `status=paused` no DB
5. **ANTES do timer expirar (< 60s)**: matar o worker (SIGTERM/SIGKILL)
6. Reiniciar o worker
7. Observar `recoverSessions()` encontrar sessão com status=paused

**Resultado esperado (SEGURO):**
- `recoverSessions()` restaura sessão com status=paused
- `engine.pause()` é chamado → mas é NO-OP
- Sessão fica em `paused` recebendo ticks que são descartados (ok)
- **PROBLEMA**: NÃO existe timer para retomar automaticamente
- Sessão fica travada em `paused` indefinidamente

**Resultado real previsto:**
- Sessão morta. Sem timer, nunca volta para `running`
- Requer intervenção manual (comando `resume`)

**Critérios de aprovação:**
- [ ] Sessão retoma automaticamente após X segundos pós-restart ← **VAI FALHAR**
- [x] Sessão não executa trades enquanto pausada (safe)

**Critérios de reprovação:**
- [x] Sessão fica travada em paused para sempre ← **PREVISTO**

---

### S3 — Restart em Recovery

**Pré-condições:**
- Strategy: Volatility 10, Digit Over 2, stake $0.35, recovery ativo
- Perfil MODERADO com percentual_lucro_recuperacao = 15%
- Worker rodando

**Passos:**
1. Iniciar sessão
2. Aguardar loss na entrada → confirmar `recovery_entered`
3. Confirmar `em_recuperacao=true`, `valor_recuperar > 0` no DB
4. **Matar o worker** (SIGTERM)
5. Reiniciar o worker
6. Observar `recoverSessions()`

**Estado esperado vs real:**

| Campo | Valor salvo no DB | Valor restaurado no runtime | Correto? |
|---|---|---|---|
| emRecuperacao | true | true | ✅ |
| valorRecuperar | ex: 0.35 | 0.35 | ✅ |
| parcelaAtual | 1 | 1 | ✅ |
| nextRecoveryStake | — | 0 (default) | ❌ |
| emRecuperacaoParcelada | — | false (default) | ❌ se estava em parcelada |
| prejuizoAcumuladoCiclo | — | 0 (default) | ❌ |
| parcelasExecutadas | — | 0 (default) | ❌ |
| consecutiveLossesRecovery | — | 0 (default) | ❌ |
| saldoInicial | $X (correto) | sobrescrito com saldo ATUAL | ❌ |
| exposureAtual | — | 0 (default) | ❌ |

**Resultado real previsto:**
- Recovery detecta `emRecuperacao=true` mas `nextRecoveryStake=0`
- `resolveStake()` recebe recovery stake inválida → fallback para base stake
- Trade acontece com base stake ($0.35) em vez da stake de recovery calculada
- Se win: recovery deduz do valorRecuperar — pode funcionar acidentalmente
- Se loss: `evaluateRecoveryPostTrade` chamada com `lastPhase=entrada` ou `recuperacao` — recalcula do zero, potencialmente resetando o ciclo

**Critérios de aprovação:**
- [ ] Recovery continua com stake correta pós-restart ← **VAI FALHAR**
- [ ] saldoInicial mantém valor original ← **VAI FALHAR**

**Critérios de reprovação:**
- [x] Recovery perde contexto ← **PREVISTO**
- [x] saldoInicial corrompido ← **PREVISTO**

---

## 4. BLOQUEADORES REAIS DE PRODUÇÃO

### CRÍTICOS (bloqueiam conta real)

1. **`saldoInicial` corrompido pós-restart**
   - Risk Engine usa `initialBankroll` para calcular stop loss global
   - Após restart, `saldoInicial` é sobrescrito com saldo atual
   - Se sessão estava em perda (-$50) e reinicia, o novo saldoInicial é $950 em vez de $1000
   - Stop loss efetivo fica menor do que o configurado
   - **FIX**: hidratar `runtime.saldoInicial` do DB em `recoverSessions()`

2. **Pausa técnica permanente pós-restart**
   - Sessão fica travada em `paused` sem timer de retomada
   - Requer intervenção manual do usuário (resume command)
   - **FIX**: em `recoverSessions()`, se status=paused E pausa_tecnica está ativa, rearmar setTimeout OU auto-resume

3. **Recovery sem `nextRecoveryStake` pós-restart**
   - Recovery fica sem stake → usa base stake ou para a sessão
   - Pode causar trade com valor errado (base em vez de recovery)
   - **FIX**: persistir `nextRecoveryStake` no DB + hidratar no recovery

### ALTOS (afetam integridade financeira)

4. **`exposureAtual` reiniciado**
   - Risk Engine perde rastreamento de exposição acumulada
   - Pode permitir exposição acima do limite real do perfil
   - **FIX**: persistir no snapshot + hidratar

5. **Estado de recovery parcelada perdido**
   - `emRecuperacaoParcelada`, `prejuizoAcumuladoCiclo`, `parcelasExecutadas` resetam
   - Parcelamento reinicia do zero em vez de continuar
   - Pode causar recalculação incorreta da dívida
   - **FIX**: persistir os 5 campos de installment no snapshot

6. **Perfil "fixo" tratado como "moderado" no riskEngine**
   - Não é um bug funcional grave (adiciona proteção extra gratuita)
   - MAS pode causar pausas inesperadas por consecutiveLosses=6
   - Comportamento não corresponde à expectativa do usuário
   - **FIX**: adicionar `"fixo"` ao resolver com limites adequados (ou sem limites riskEngine)

### MÉDIOS (aceitáveis para demo, corrigir antes de produção)

7. **stop_reason não tem coluna dedicada**
   - Frontend reconstrói via logs — frágil se logs atrasarem
   - **FIX**: adicionar coluna `stop_reason` em trading_sessions

---

## 5. AÇÕES OBRIGATÓRIAS

### Antes de Conta Real

| Prioridade | Ação | Complexidade |
|---|---|---|
| P0 | Hidratar `runtime.saldoInicial` do DB em `recoverSessions()` | 2 linhas |
| P0 | Persistir `nextRecoveryStake` no `runtimeStateSnapshot()` e hidratar | 4 linhas |
| P0 | Persistir campos de installment recovery no snapshot + colunas DB + hidratar | Migração + ~15 linhas |
| P0 | Rearmar `pausaTimer` em `recoverSessions()` para sessões paused com pausa_tecnica | ~20 linhas |
| P1 | Persistir `exposureAtual` no snapshot + coluna DB + hidratar | Migração + 4 linhas |
| P1 | Resolver perfil "fixo" no riskProfiles.ts (adicionar perfil dedicado ou skip) | 5-10 linhas |
| P2 | Adicionar coluna `stop_reason` em trading_sessions | Migração |
| P2 | Executar teste S1 em demo | Manual |
| P2 | Executar teste S2 em demo (pós-fix de P0) | Manual |
| P2 | Executar teste S3 em demo (pós-fix de P0) | Manual |

### Aceitáveis para Demo

O sistema está **SEGURO para demo** nos cenários onde:
- O worker não reinicia durante a sessão
- A sessão executa do início ao fim sem interrupção
- Proteções (stop gain, stop loss, blindado) funcionam corretamente no loop vivo

**NÃO está seguro** para sessões longas em produção onde o worker pode reiniciar.

### Estimativa total para P0+P1: ~50 linhas de código + 1 migração de banco
