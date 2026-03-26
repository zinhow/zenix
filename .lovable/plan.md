

## Criador de Estratégias — Layout Base

### 1. Design System (Dark Fintech Theme)
- Background: `#0B0B0B`, content area: `#F5F5F5`
- Accent green: `#22C55E`, text: `#DFDFDF`
- Font: Inter, weights 400–600

### 2. Sidebar Fixa (300px, `#0B0B0B`)
- **Topo:** Logo "ZENIX" em branco
- **Menu principal** com ícones:
  - Markup, Admin, Estatísticas IAs, Experts, Clientes, Webhooks, Mercados, Gerenciar Academia
  - **Item ativo:** "Criador de Estratégias" com fundo verde escuro, borda arredondada
- **Parte inferior:** Itens de Suporte, Gerenciar Planos, Notificações, Sair
- Colapsável com trigger sempre visível

### 3. Topbar (topo, fundo `#0B0B0B`)
- Alinhada à direita: Saldo `$0,00`, ícone sino, avatar do usuário

### 4. Área de Conteúdo
- Fundo `#F5F5F5`, ocupa espaço restante
- Placeholder centralizado: "CONTEUDO DO CRIADOR DE ESTRATÉGIA"
- Scroll independente da sidebar

### 5. Routing
- Rota `/` → página Criador de Estratégias
- Rotas placeholder para os demais itens do menu

---

## Arquitetura Multi-Engine — Execution Engine Central

### Visão geral
O worker Zenix é o **Execution Engine central**, projetado para suportar 4 modalidades:

| Módulo | session_type | Status |
|---|---|---|
| IAs de Investimento (Estratégias) | `strategy` | 🔨 Em implementação |
| Agentes Autônomos | `agent` | 📋 Futuro |
| Copy Trading | `copy` | 📋 Futuro |
| Sinais com IA | `signal` | 📋 Futuro |

### Camadas compartilhadas (todos os motores)
- Conexão WebSocket com Deriv
- Execução de contratos (`proposal` + `buy`)
- Gestão de risco (stop loss, stop blindado)
- Gestão de stake (fixo, conservador, moderado, agressivo)
- Recuperação e martingale
- Persistência em banco (`trading_sessions`, `trade_history`)
- Logs e monitoramento

### Estrutura do worker
```
worker/
  src/
    index.ts                    # Entry point + recovery on boot
    config.ts                   # Environment config
    infra/
      supabaseClient.ts         # Supabase service-role client
      commandListener.ts        # Poll engine_commands (2s interval)
      logger.ts                 # Structured logging
    sessions/
      sessionManager.ts         # Cria/destrói sessões, delega ao router
      sessionRouter.ts          # Roteia session_type → engine correto
      sessionTypes.ts           # Interfaces (SessionRuntime, etc.)
      activeSessions.ts         # Map<sessionId, SessionRuntime> em memória
    deriv/
      derivClient.ts            # WebSocket connection manager
      contractExecutor.ts       # proposal + buy + result
      tickStream.ts             # Tick subscription
    risk/
      stakeManager.ts           # Cálculo de stake por perfil
      recoveryManager.ts        # Lógica de recuperação/martingale
      protectionManager.ts      # Stop loss, stop blindado
    execution/
      strategyEngine/
        index.ts                # Motor de IAs de investimento
        filterPipeline.ts       # Execução dos filtros
        tradingLoop.ts          # Loop principal de ticks
      autonomousAgentEngine/    # 📋 Futuro
      copyTradingEngine/        # 📋 Futuro
      signalEngine/             # 📋 Futuro
    filters/
      types.ts                  # FilterContext, FilterResult, TradingFilter
      filterEngine.ts           # Orquestrador de filtros
      registry.ts               # Mapa id → implementação
      digit/                    # DG-01 a DG-21
      price/                    # IN-01 a IN-12
      spike/                    # MK-01 a MK-05
      advanced/                 # AV-01 a AV-05
```

### Componentes arquiteturais obrigatórios

#### 1. Session Router (`sessionRouter.ts`)
- Módulo central que direciona sessões para o motor correto
- Mapeamento: `strategy` → strategyEngine, `agent` → agentEngine, etc.
- Único ponto de roteamento (não espalhado no código)

#### 2. Active Sessions Manager (`activeSessions.ts`)
- `Map<sessionId, SessionRuntime>` em memória
- Cada `SessionRuntime` contém: engine, websocket, tickBuffer, estado, config
- Permite múltiplas sessões simultâneas

#### 3. Worker Recovery (`index.ts` no boot)
- Ao iniciar: consulta `trading_sessions` com `status = 'running'`
- Reconstrói engines, reconecta WebSocket, retoma processamento
- Garante persistência da execução mesmo após restart do worker

### Fluxo de roteamento
```
Command recebido → sessionManager.handleCommand(cmd)
                 → sessionRouter.route(session_type)
                 → strategyEngine | agentEngine | copyEngine | signalEngine
                 → activeSessions.set(sessionId, runtime)
```

### Banco de dados
- `trading_sessions.session_type` — enum: `strategy`, `agent`, `copy`, `signal`
- Default: `strategy` (compatibilidade retroativa)

---

## Arquitetura de Execução — Worker Persistente

### Decisões aprovadas
- **Plataforma:** Railway (Node.js TypeScript)
- **Frontend:** apenas controle (iniciar/pausar/parar/monitorar)
- **Backend worker:** conexão WebSocket Deriv, execução de estratégia, recuperação, stake, blindado, pausa técnica
- **Comunicação:** tabela `engine_commands` como fila de comandos
- **Monitoramento:** Supabase Realtime em `trading_sessions`

### Etapas concluídas
- ✅ Etapa 1: tabela `engine_commands`, enums, RLS, Edge Function `session-command`, service `sessionCommandService.ts`
- ✅ Etapa 2: Estrutura base do worker (infra, sessions, router, activeSessions, recovery)

### Etapas pendentes
- Etapa 3: Migração do tradingEngine.ts para o worker (strategyEngine)
- Etapa 4: Hook `useSessionMonitor` no frontend (Realtime)
- Etapa 5: Integração e testes end-to-end

---

## Diretrizes Obrigatórias — Motor de Execução e Filtros

### 1. Campos da estratégia = comportamento do motor
- Todos os campos do criador de estratégia devem impactar diretamente o motor de execução
- A estratégia salva no banco é a **única fonte de verdade** do comportamento da IA
- Nada hardcoded no motor — todo parâmetro vem da estratégia:
  - mercado, tipo de contrato, direção, duração
  - stake inicial, perfil de risco
  - recuperação, martingale, soros
  - stop loss, alvo de lucro, stop blindado
  - pausa técnica, delays
  - todos os filtros configurados

### 2. Filtros com lógica real
- Cada filtro selecionado deve ter lógica de avaliação implementada no motor
- O motor verifica os filtros antes de cada entrada e decide: executar ou bloquear
- Filtros sem lógica implementada devem aparecer nos logs/código como pendentes

### 3. Campos de configuração específicos por filtro
- Cada filtro tem apenas os campos necessários para sua lógica específica
- Não usar estrutura genérica para todos os filtros
- Exemplos: valor mínimo, intervalo min/max, quantidade de ticks, direção, condição

### 4. Tooltips explicativos obrigatórios
- Todo campo de configuração de filtro deve ter tooltip explicando:
  - significado do campo
  - como influencia a decisão da IA
  - linguagem simples para o usuário

### 5. Revisão de consistência antes da fase final
Antes de concluir o motor, confirmar:
- [ ] Todos os campos da tabela `strategies` são utilizados pelo engine
- [ ] Todos os filtros disponíveis possuem lógica implementada
- [ ] Todos os campos de configuração possuem tooltips
- [ ] Não existe divergência entre configuração do usuário e execução do motor

---

## Arquitetura do Filter Engine (Worker)

### Interface padrão
```typescript
interface FilterContext {
  ticks: number[];           // últimos ticks de preço
  digits: number[];          // últimos dígitos (último dígito de cada tick)
  prices: number[];          // preços completos
  currentTick: number;
  currentDigit: number;
  tradeType: string;
  direction: string;
  config: Record<string, any>; // configuração específica do filtro vinda da estratégia
}

interface FilterResult {
  passed: boolean;
  filterId: string;
  reason: string;
  data?: Record<string, any>; // dados extras (ex: dígito sugerido, direção)
}

interface TradingFilter {
  id: string;
  name: string;
  category: string;
  evaluate(context: FilterContext): FilterResult;
}
```

### Fluxo de execução
1. Tick recebido → construção do `FilterContext`
2. Iteração sequencial dos filtros ativos da estratégia
3. Se **qualquer** filtro retornar `passed: false` → entrada bloqueada
4. Se **todos** passarem → motor libera decisão de compra

### Estrutura de diretórios no worker
```
worker/
  filters/
    types.ts           # interfaces compartilhadas
    filterEngine.ts    # orquestrador: carrega filtros, executa pipeline
    registry.ts        # mapa id → implementação
    digit/             # DG-01 a DG-21
    price/             # IN-01 a IN-12
    spike/             # MK-01 a MK-05
    advanced/          # AV-01 a AV-05
```

### Catálogo completo (42 filtros)
| Categoria | IDs | Qtd |
|---|---|---|
| Análise de Dígitos | DG-01 a DG-21 | 21 |
| Análise de Preço | IN-01 a IN-12 | 12 |
| Mercados Específicos | MK-01 a MK-05 | 5 |
| Filtros Avançados | AV-01 a AV-05 | 4* |

*AV-05 = último (total 42 considerando DG 21 + IN 12 + MK 5 + AV 5 = 43)

### Regras
- Configuração vem **exclusivamente** de `strategy.filtros_entrada_config` / `filtros_recuperacao_config`
- Motor não depende da interface para funcionar
- Cada filtro é um módulo independente com arquivo próprio
- Filtros não implementados logam `[FILTER:PENDING] {id}` e retornam `passed: true`
