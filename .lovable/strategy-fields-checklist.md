# Checklist de Campos do Criador de Estratégias

> Auditoria estrutural: UI → Banco → Motor  
> Atualizado: 2026-03-14

## Legenda de Status

| Ícone | Significado |
|-------|-------------|
| ✅ | Funcional no motor |
| 💾 | Salvo no banco, ainda NÃO usado no motor |
| ❌ | Não implementado |

---

## 1. Identificação

| Campo | Coluna DB (`strategies`) | Parte do Motor | Status |
|-------|--------------------------|----------------|--------|
| Nome da estratégia | `nome` | Logs/identificação | 💾 |
| Descrição | `descricao` | Nenhuma (metadata) | 💾 |
| Ícone | `icon_index` | Nenhuma (UI only) | 💾 |
| Status (ativa/rascunho/desativada) | `status` | SessionManager — só inicia se `ativa` (validação frontend + worker) | ✅ |

## 2. Precisão e Retorno

| Campo | Coluna DB | Parte do Motor | Status |
|-------|-----------|----------------|--------|
| Precisão mínima | `precisao_min` | contractExecutor — validateProposal filtra proposals com payout fora da faixa | ✅ |
| Precisão máxima | `precisao_max` | contractExecutor — validateProposal | ✅ |
| Retorno mínimo | `retorno_min` | contractExecutor — validateProposal | ✅ |
| Retorno máximo | `retorno_max` | contractExecutor — validateProposal | ✅ |

## 3. Análise de Entrada

| Campo | Coluna DB | Parte do Motor | Status |
|-------|-----------|----------------|--------|
| Mercado | `mercado_entrada` | StrategyEngine.connectDeriv → resolveDerivSymbol → TickStream.subscribe + contractExecutor.buildProposalParams | ✅ |
| Tipo de negociação | `tipo_entrada` | contractExecutor — persistido em trade_history.tipo | ✅ |
| Direção | `direcao_entrada` | decisionEngine → contractExecutor — contract_type (CALL/PUT/DIGITOVER etc) | ✅ |
| Previsão de dígito | `digit_prediction_entrada` | contractExecutor — campo `barrier` na proposal (fallback se resolvedDigit é null) | ✅ |
| Duração da operação | `duration_entrada` | contractExecutor — campo `duration` na proposal | ✅ |
| Unidade de duração | `duration_unit_entrada` | contractExecutor — campo `duration_unit` | ✅ |
| Nível de Soros | `soros_level` | stakeManager — multiplicar stake após wins consecutivos | 💾 |
| Delay Win | `delay_win` | decisionEngine — aguardar N ticks após win antes de nova entrada | 💾 |
| Filtros de entrada | `filtros_entrada` | tickProcessor — lista de filtros ativos para fase entrada | ✅ |
| Config dos filtros (por modo) | `filtros_entrada_config` | tickProcessor.resolveFiltersConfigForMode → filterEngine | ✅ |
| % de liberação (entrada) | `filtros_entrada_pct` | decisionEngine.makeTradeDecision — threshold de aprovação | ✅ |

## 4. Análise de Recuperação

| Campo | Coluna DB | Parte do Motor | Status |
|-------|-----------|----------------|--------|
| Ativar recuperação | `recuperacao_ativa` | recoveryManager — ativar lógica de recovery | 💾 |
| Copiar parâmetros | `copiar_params` | recoveryManager — usar mesmos params da entrada | 💾 |
| Mercado (recuperação) | `mercado_recuperacao` | contractExecutor — buildProposalParams usa mercado_recuperacao na fase recovery | ✅ |
| Tipo de negociação (rec.) | `tipo_recuperacao` | contractExecutor — persistido em trade_history.tipo na fase recovery | ✅ |
| Direção (recuperação) | `direcao_recuperacao` | decisionEngine → contractExecutor — direção para recovery | ✅ |
| Previsão de dígito (rec.) | `digit_prediction_recuperacao` | contractExecutor — barrier para recovery | ✅ |
| Duração (recuperação) | `duration_recuperacao` | contractExecutor — duration para recovery | ✅ |
| Unidade duração (rec.) | `duration_unit_recuperacao` | contractExecutor — duration_unit para recovery | ✅ |
| Martingale parcelas | `martingale_parcelas` | recoveryManager — número de níveis de martingale | 💾 |
| Divisão de recuperação | `divisao_recuperacao` | recoveryManager — dividir stake em parcelas | 💾 |
| Pausa técnica | `pausa_tecnica` | pauseManager — ativar pausa automática | 💾 |
| Pausar após X losses | `pausa_losses` | pauseManager — threshold de losses consecutivos | 💾 |
| Duração da pausa | `pausa_duracao` | pauseManager — tempo de pausa em segundos | 💾 |
| Delay após loss | `delay_loss` | decisionEngine — ativar delay após loss | 💾 |
| Delay segundos | `delay_segundos` | decisionEngine — tempo de delay em segundos | 💾 |
| Filtros de recuperação | `filtros_recuperacao` | tickProcessor — lista de filtros ativos para fase recuperação | ✅ |
| Config filtros rec. (por modo) | `filtros_recuperacao_config` | tickProcessor.resolveFiltersConfigForMode → filterEngine | ✅ |
| % liberação (recuperação) | `filtros_recuperacao_pct` | decisionEngine.makeTradeDecision — threshold para recovery | ✅ |

## 5. Parâmetros Operacionais

| Campo | Coluna DB | Parte do Motor | Status |
|-------|-----------|----------------|--------|
| Valor de entrada | `valor_entrada` | contractExecutor — stake (amount) na proposal | ✅ |
| Alvo de lucro | `alvo_lucro` | protectionManager — stop gain (encerrar sessão ao atingir) | 💾 |
| Modo de negociação | `modo_negociacao` | tickProcessor — determina bypass de filtros (veloz/normal/preciso) | ✅ |
| Perfil de risco | `perfil_risco` | stakeManager — calcular stake dinâmico por perfil | 💾 |
| Limite de perda | `limite_perda` | protectionManager — stop loss (encerrar sessão) | 💾 |
| Stop loss blindado | `stop_loss_blindado` | protectionManager — ativar proteção blindada | 💾 |
| Stop blindado | `stop_blindado` | protectionManager — ativar stop blindado | 💾 |
| Stop ativar % | `stop_ativar_pct` | protectionManager — % de lucro para ativar blindagem | 💾 |
| Stop proteger % | `stop_proteger_pct` | protectionManager — % do lucro a proteger | 💾 |

## 6. Campos de Sessão (trading_sessions)

| Campo | Coluna DB | Parte do Motor | Status |
|-------|-----------|----------------|--------|
| em_recuperacao | `em_recuperacao` | tickProcessor — determinar fase (entrada/recuperação) | ✅ |
| last_tick_at | `last_tick_at` | StrategyEngine heartbeat — detectar sessão travada | ✅ |
| modo_atual | `modo_atual` | SessionManager — registra modo no início | ✅ |
| worker_id | `worker_id` | SessionManager — claim de sessão | ✅ |
| tradeLock | runtime only | contractExecutor — impedir operações simultâneas | ✅ |
| currentContractId | runtime only | contractExecutor — rastrear contrato ativo | ✅ |
| total_trades | `total_trades` | contractExecutor — incrementado após cada trade | ✅ |
| total_wins | `total_wins` | contractExecutor — incrementado após win | ✅ |
| total_losses | `total_losses` | contractExecutor — incrementado após loss | ✅ |
| lucro_atual | `lucro_atual` | contractExecutor — acumulado após cada trade | ✅ |
| saldo_atual | `saldo_atual` | contractExecutor — atualizado com profit | ✅ |
| lucro_maximo | `lucro_maximo` | contractExecutor — high watermark de lucro | ✅ |

---

## Resumo

| Status | Quantidade |
|--------|-----------|
| ✅ Funcional no motor | 33 |
| 💾 Salvo, falta motor | 14 |
| ❌ Não implementado | 0 |

**Todos os 47 campos estão sendo salvos no banco corretamente.**  
Os 14 campos 💾 restantes serão ativados nos módulos:
- `stakeManager` (valor entrada dinâmico, perfil risco, soros)
- `recoveryManager` (recuperação, martingale, divisão, copiar params)
- `protectionManager` (alvo lucro, limite perda, stop blindado)
- `pauseManager` (pausa técnica, losses, duração)
- `decisionEngine` (delay win, delay loss)

---

## Filtros Implementados no Worker

| Filtro | Status |
|--------|--------|
| av01 — Win Virtual | ✅ |
| av02 — Loss Virtual | ✅ |
| dg01 — Frequência de Dígito | ✅ |
| dg02 — Sequência de Dígitos | ✅ |
| in12 — Sequência de Ticks | ✅ |
| mk04 — Micro Tendência | ✅ |
| Demais 37 filtros | ❌ Não implementados (FAIL seguro) |

**Regra de segurança**: Filtro ativo sem implementação → FAIL (nunca PASS).
Frontend valida antes de iniciar. Worker bloqueia como segunda camada.

---

## Uso desta checklist

1. Antes de implementar cada módulo do motor, revisar os campos 💾 que dependem dele
2. Ao implementar, marcar como ✅
3. Na fase final, validar campo por campo que o dado flui: UI → banco → motor → execução
4. Ao implementar novo filtro: adicionar em `worker/src/filters/impl/`, importar no barrel, atualizar `src/lib/implementedFilters.ts`
