import { supabase } from "@/lib/supabaseClient";
import {
  DerivWebSocket,
  MARKET_SYMBOLS,
  CONTRACT_TYPES,
  DURATION_UNITS,
} from "./derivWebSocket";

export type LogLevel = "info" | "success" | "error" | "warning" | "trade";

export interface LogEntry {
  timestamp: Date;
  level: LogLevel;
  message: string;
  data?: any;
}

export interface TradeRecord {
  contract_id?: string;
  tipo: string;
  mercado: string;
  direcao: string;
  preco_entrada?: number;
  preco_saida?: number;
  ultimo_digito?: number;
  valor_investido: number;
  lucro: number;
  resultado: "win" | "loss";
  modo: string;
  is_recuperacao: boolean;
}

export interface SessionState {
  id: string;
  status: "running" | "paused" | "stopped" | "completed";
  lucro_atual: number;
  lucro_maximo: number;
  total_trades: number;
  total_wins: number;
  total_losses: number;
  modo_atual: string;
  em_recuperacao: boolean;
  losses_recuperacao: number;
  valor_recuperar: number;
  blindado_ativo: boolean;
  blindado_valor: number;
  saldo_inicial: number;
  saldo_atual: number;
}

export type EngineEventHandler = (event: string, data: any) => void;

interface Strategy {
  id: string;
  nome: string;
  mercado_entrada: string;
  tipo_entrada: string;
  direcao_entrada: string;
  digit_prediction_entrada?: string;
  duration_entrada: number;
  duration_unit_entrada: string;
  valor_entrada: number;
  alvo_lucro: number;
  limite_perda: number;
  modo_negociacao: string;
  perfil_risco: string;
  filtros_entrada: string[];
  filtros_entrada_config: any;
  recuperacao_ativa: boolean;
  copiar_params: boolean;
  mercado_recuperacao?: string;
  tipo_recuperacao?: string;
  direcao_recuperacao?: string;
  digit_prediction_recuperacao?: string;
  duration_recuperacao?: number;
  duration_unit_recuperacao?: string;
  filtros_recuperacao: string[];
  filtros_recuperacao_config: any;
  
  pausa_tecnica: boolean;
  pausa_losses?: number;
  pausa_duracao?: number;
  delay_loss: boolean;
  delay_win?: number;
  delay_segundos?: number;
  stop_blindado: boolean;
  stop_ativar_pct?: number;
  stop_proteger_pct?: number;
  stop_loss_blindado: boolean;
  soros_level?: number;
  precisao_min?: number;
  precisao_max?: number;
  retorno_min?: number;
  retorno_max?: number;
}

export class TradingEngine {
  private deriv: DerivWebSocket | null = null;
  private strategy: Strategy | null = null;
  private session: SessionState | null = null;
  private userId: string;
  private logs: LogEntry[] = [];
  private handlers: Map<string, EngineEventHandler[]> = new Map();
  private running = false;
  private waitingForContract = false;
  private pausedUntil: number = 0;
  private consecutiveLosses = 0;
  private currentTick: { quote: number; epoch: number } | null = null;
  private ticks: Array<{ quote: number; epoch: number }> = [];

  constructor(userId: string) {
    this.userId = userId;
  }

  on(event: string, handler: EngineEventHandler) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event)!.push(handler);
  }

  off(event: string) {
    this.handlers.delete(event);
  }

  private emit(event: string, data: any) {
    this.handlers.get(event)?.forEach((h) => h(event, data));
  }

  private log(level: LogLevel, message: string, data?: any) {
    const entry: LogEntry = { timestamp: new Date(), level, message, data };
    this.logs.push(entry);
    this.emit("log", entry);
  }

  getLogs(): LogEntry[] {
    return [...this.logs];
  }

  getSession(): SessionState | null {
    return this.session ? { ...this.session } : null;
  }

  async start(strategyId: string, derivToken: string): Promise<void> {
    if (this.running) throw new Error("Já existe uma sessão em execução");

    // Load strategy
    const { data: strat, error: stratErr } = await supabase
      .from("strategies")
      .select("*")
      .eq("id", strategyId)
      .single();

    if (stratErr || !strat) throw new Error("Estratégia não encontrada");
    this.strategy = strat as unknown as Strategy;

    this.log("info", `Estratégia "${this.strategy.nome}" carregada`);

    // Connect to Deriv
    this.deriv = new DerivWebSocket(derivToken);
    try {
      await this.deriv.connect();
      this.log("success", "Conectado à Deriv com sucesso");
    } catch (e: any) {
      this.log("error", `Falha na conexão: ${e.message || e.code}`);
      throw new Error("Falha ao conectar com a Deriv");
    }

    // Get balance
    const { balance, currency } = await this.deriv.getBalance();
    this.log("info", `Saldo: ${balance} ${currency}`);

    // Create session in DB
    const { data: sessionData, error: sessionErr } = await supabase
      .from("trading_sessions")
      .insert({
        user_id: this.userId,
        strategy_id: strategyId,
        status: "running",
        saldo_inicial: balance,
        saldo_atual: balance,
        modo_atual: this.strategy.modo_negociacao || "normal",
      })
      .select()
      .single();

    if (sessionErr) throw new Error("Erro ao criar sessão");

    this.session = {
      id: sessionData.id,
      status: "running",
      lucro_atual: 0,
      lucro_maximo: 0,
      total_trades: 0,
      total_wins: 0,
      total_losses: 0,
      modo_atual: this.strategy.modo_negociacao || "normal",
      em_recuperacao: false,
      losses_recuperacao: 0,
      valor_recuperar: 0,
      blindado_ativo: false,
      blindado_valor: 0,
      saldo_inicial: balance,
      saldo_atual: balance,
    };

    this.running = true;
    this.consecutiveLosses = 0;
    this.log("success", "Sessão iniciada");
    this.emit("session_update", this.session);

    // Subscribe to ticks
    const symbol = MARKET_SYMBOLS[this.strategy.mercado_entrada] || this.strategy.mercado_entrada;
    if (!symbol) {
      this.log("error", "Mercado não configurado");
      await this.stop("Mercado não configurado");
      return;
    }

    this.deriv.on("tick", (tick: any) => this.handleTick(tick));
    this.deriv.on("close", () => {
      if (this.running) {
        this.log("warning", "Conexão WebSocket perdida");
        this.emit("disconnected", null);
      }
    });

    await this.deriv.subscribeTicks(symbol);
    this.log("info", `Inscrito em ticks: ${this.strategy.mercado_entrada} (${symbol})`);
  }

  private async handleTick(tick: { quote: number; epoch: number; symbol: string }) {
    if (!this.running || !this.strategy || !this.session || !this.deriv) return;
    if (this.waitingForContract) return;

    this.currentTick = tick;
    this.ticks.push(tick);
    if (this.ticks.length > 500) this.ticks.shift();

    this.emit("tick", tick);

    // Check pausa
    if (Date.now() < this.pausedUntil) return;

    // Check meta (alvo de lucro)
    if (this.strategy.alvo_lucro && this.session.lucro_atual >= this.strategy.alvo_lucro) {
      this.log("success", `🎯 Meta atingida: ${this.session.lucro_atual.toFixed(2)}`);
      await this.stop("Meta atingida");
      return;
    }

    // Check stop loss
    if (this.strategy.limite_perda && this.session.lucro_atual <= -this.strategy.limite_perda) {
      this.log("error", `🛑 Stop loss atingido: ${this.session.lucro_atual.toFixed(2)}`);
      await this.stop("Stop loss atingido");
      return;
    }

    // Check stop blindado
    if (this.strategy.stop_blindado && this.session.blindado_ativo) {
      if (this.session.lucro_atual <= this.session.blindado_valor) {
        this.log("warning", `🛡️ Stop blindado ativado em ${this.session.blindado_valor.toFixed(2)}`);
        await this.stop("Stop blindado ativado");
        return;
      }
    }

    // Activate blindado if needed
    if (
      this.strategy.stop_blindado &&
      !this.session.blindado_ativo &&
      this.strategy.alvo_lucro &&
      this.strategy.stop_ativar_pct
    ) {
      const ativarEm = (this.strategy.alvo_lucro * (this.strategy.stop_ativar_pct / 100));
      if (this.session.lucro_atual >= ativarEm) {
        const protegerPct = this.strategy.stop_proteger_pct || 50;
        this.session.blindado_ativo = true;
        this.session.blindado_valor = this.session.lucro_maximo * (protegerPct / 100);
        this.log("info", `🛡️ Blindado ativado. Protegendo ${protegerPct}% do lucro máximo`);
      }
    }

    // Update blindado value on new highs
    if (this.session.blindado_ativo && this.session.lucro_atual > this.session.lucro_maximo) {
      const protegerPct = this.strategy.stop_proteger_pct || 50;
      this.session.blindado_valor = this.session.lucro_atual * (protegerPct / 100);
    }

    // Execute trade
    await this.executeTrade();
  }

  private async executeTrade() {
    if (!this.strategy || !this.session || !this.deriv || this.waitingForContract) return;

    const isRecovery = this.session.em_recuperacao;
    const mercado = isRecovery && !this.strategy.copiar_params
      ? (this.strategy.mercado_recuperacao || this.strategy.mercado_entrada)
      : this.strategy.mercado_entrada;
    const tipo = isRecovery && !this.strategy.copiar_params
      ? (this.strategy.tipo_recuperacao || this.strategy.tipo_entrada)
      : this.strategy.tipo_entrada;
    const direcao = isRecovery && !this.strategy.copiar_params
      ? (this.strategy.direcao_recuperacao || this.strategy.direcao_entrada)
      : this.strategy.direcao_entrada;
    const duration = isRecovery && !this.strategy.copiar_params
      ? (this.strategy.duration_recuperacao || this.strategy.duration_entrada)
      : this.strategy.duration_entrada;
    const durationUnit = isRecovery && !this.strategy.copiar_params
      ? (this.strategy.duration_unit_recuperacao || this.strategy.duration_unit_entrada)
      : this.strategy.duration_unit_entrada;

    const symbol = MARKET_SYMBOLS[mercado] || mercado;
    const contractType = CONTRACT_TYPES[direcao] || direcao;
    const derivDurationUnit = DURATION_UNITS[durationUnit] || "t";

    // Calculate stake
    let stake = this.strategy.valor_entrada;

    if (!stake || stake <= 0) {
      this.log("error", "Valor de entrada inválido");
      return;
    }

    // Validate balance
    if (this.session.saldo_atual < stake) {
      this.log("error", "Saldo insuficiente");
      await this.stop("Saldo insuficiente");
      return;
    }

    // Build proposal params
    const proposalParams: any = {
      contract_type: contractType,
      symbol,
      duration: duration,
      duration_unit: derivDurationUnit,
      amount: stake,
      basis: "stake",
      currency: "USD",
    };

    // Add barrier for digit contracts
    if (["DIGITOVER", "DIGITUNDER", "DIGITMATCH", "DIGITDIFF"].includes(contractType)) {
      const prediction = isRecovery && !this.strategy.copiar_params
        ? (this.strategy.digit_prediction_recuperacao || this.strategy.digit_prediction_entrada)
        : this.strategy.digit_prediction_entrada;
      if (prediction) {
        proposalParams.barrier = prediction;
      }
    }

    this.log("info", `📊 Solicitando proposal: ${tipo} ${direcao} em ${mercado}`);

    try {
      this.waitingForContract = true;

      // Get proposal
      const proposal = await this.deriv.getProposal(proposalParams);
      if (!proposal.proposal) {
        this.log("error", `Proposal rejeitada: ${JSON.stringify(proposal.error || "unknown")}`);
        this.waitingForContract = false;
        return;
      }

      const proposalId = proposal.proposal.id;
      const askPrice = proposal.proposal.ask_price;

      this.log("info", `✅ Proposal recebida. Preço: ${askPrice}`);

      // Buy contract
      const buyResult = await this.deriv.buyContract(proposalId, askPrice);
      if (!buyResult.buy) {
        this.log("error", `Compra rejeitada: ${JSON.stringify(buyResult.error || "unknown")}`);
        this.waitingForContract = false;
        return;
      }

      const contractId = buyResult.buy.contract_id;
      const buyPrice = buyResult.buy.buy_price;

      this.log("trade", `📈 Contrato aberto #${contractId} | Investido: ${buyPrice}`);

      // Subscribe to contract updates and wait for settlement
      await this.waitForContractSettlement(contractId, {
        tipo: tipo,
        mercado: mercado,
        direcao: direcao,
        valor_investido: buyPrice,
        modo: this.session.modo_atual,
        is_recuperacao: isRecovery,
      });
    } catch (e: any) {
      this.log("error", `Erro na operação: ${e.message || JSON.stringify(e)}`);
      this.waitingForContract = false;

      // Apply delay after error
      await this.applyDelay(false);
    }
  }

  private async waitForContractSettlement(
    contractId: number,
    tradeInfo: Partial<TradeRecord>
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (!this.deriv) {
        this.waitingForContract = false;
        resolve();
        return;
      }

      const handler = async (data: any) => {
        if (data.contract_id !== contractId) return;

        if (data.is_sold || data.status === "sold") {
          this.deriv?.off("contract_update", handler);
          this.waitingForContract = false;

          const profit = data.profit || (data.sell_price - data.buy_price);
          const isWin = profit > 0;

          const trade: TradeRecord = {
            contract_id: String(contractId),
            tipo: tradeInfo.tipo || "",
            mercado: tradeInfo.mercado || "",
            direcao: tradeInfo.direcao || "",
            preco_entrada: data.entry_spot,
            preco_saida: data.exit_spot || data.sell_spot,
            ultimo_digito: data.exit_spot ? Number(String(data.exit_spot).slice(-1)) : undefined,
            valor_investido: tradeInfo.valor_investido || data.buy_price,
            lucro: profit,
            resultado: isWin ? "win" : "loss",
            modo: tradeInfo.modo || "normal",
            is_recuperacao: tradeInfo.is_recuperacao || false,
          };

          await this.processTradeResult(trade);
          resolve();
        }
      };

      this.deriv.on("contract_update", handler);
      this.deriv.subscribeOpenContract(contractId).catch(() => {
        this.waitingForContract = false;
        resolve();
      });
    });
  }

  private async processTradeResult(trade: TradeRecord) {
    if (!this.session || !this.strategy) return;

    // Update session state
    this.session.total_trades++;
    this.session.lucro_atual += trade.lucro;
    this.session.saldo_atual += trade.lucro;

    if (trade.resultado === "win") {
      this.session.total_wins++;
      this.consecutiveLosses = 0;
      this.log("success", `✅ WIN +${trade.lucro.toFixed(2)} | Lucro sessão: ${this.session.lucro_atual.toFixed(2)}`);

      // Check if recovery target is met
      if (this.session.em_recuperacao) {
        if (this.session.lucro_atual >= 0) {
          this.session.em_recuperacao = false;
          this.session.losses_recuperacao = 0;
          this.session.valor_recuperar = 0;
          this.session.modo_atual = this.strategy.modo_negociacao || "normal";
          this.log("info", "🔄 Recuperação concluída. Voltando ao modo inicial.");
        }
      }
    } else {
      this.session.total_losses++;
      this.consecutiveLosses++;
      this.log("error", `❌ LOSS ${trade.lucro.toFixed(2)} | Lucro sessão: ${this.session.lucro_atual.toFixed(2)}`);

      // Handle recovery logic
      if (this.strategy.recuperacao_ativa) {
        if (!this.session.em_recuperacao) {
          // Enter recovery after first loss
          this.session.em_recuperacao = true;
          this.session.losses_recuperacao = 0;
          this.session.valor_recuperar = Math.abs(trade.lucro);
          this.session.modo_atual = "normal";
          this.log("warning", `🔄 Entrando em recuperação. Valor a recuperar: ${this.session.valor_recuperar.toFixed(2)}`);
        } else {
          this.session.losses_recuperacao++;
          this.session.valor_recuperar += Math.abs(trade.lucro);

          // After 2 losses in recovery on NORMAL, switch to PRECISO
          if (this.session.losses_recuperacao >= 2 && this.session.modo_atual === "normal") {
            this.session.modo_atual = "preciso";
            this.log("warning", "⚠️ 2 losses na recuperação. Modo alterado para PRECISO.");
          }
        }
      }

      // Check pausa técnica
      if (
        this.strategy.pausa_tecnica &&
        this.strategy.pausa_losses &&
        this.consecutiveLosses >= this.strategy.pausa_losses
      ) {
        // pausa_duracao is stored in MINUTES (frontend contract)
        const pausaDuracaoMinutos = this.strategy.pausa_duracao || 1;
        const pausaDuracaoMs = pausaDuracaoMinutos * 60 * 1000;
        this.pausedUntil = Date.now() + pausaDuracaoMs;
        this.consecutiveLosses = 0;
        this.log("warning", `⏸️ Pausa técnica ativada por ${pausaDuracaoMinutos} minuto(s)`);
      }
    }

    // Update lucro máximo
    if (this.session.lucro_atual > this.session.lucro_maximo) {
      this.session.lucro_maximo = this.session.lucro_atual;
    }

    // Save trade to DB
    try {
      await supabase.from("trade_history").insert({
        session_id: this.session.id,
        user_id: this.userId,
        contract_id: trade.contract_id,
        tipo: trade.tipo,
        mercado: trade.mercado,
        direcao: trade.direcao,
        preco_entrada: trade.preco_entrada,
        preco_saida: trade.preco_saida,
        ultimo_digito: trade.ultimo_digito,
        valor_investido: trade.valor_investido,
        lucro: trade.lucro,
        resultado: trade.resultado,
        modo: trade.modo,
        is_recuperacao: trade.is_recuperacao,
      });
    } catch (e) {
      console.error("Erro ao salvar trade:", e);
    }

    // Update session in DB
    await this.persistSession();
    this.emit("trade", trade);
    this.emit("session_update", this.getSession());

    // Apply delay
    await this.applyDelay(trade.resultado === "win");
  }

  private async applyDelay(isWin: boolean) {
    if (!this.strategy) return;

    let delay = 0;

    if (isWin && this.strategy.delay_win) {
      delay = this.strategy.delay_win * 1000;
    } else if (!isWin && this.strategy.delay_loss && this.strategy.delay_segundos) {
      delay = this.strategy.delay_segundos * 1000;
    }

    if (delay > 0) {
      this.log("info", `⏳ Delay de ${delay / 1000}s antes da próxima operação`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  private async persistSession() {
    if (!this.session) return;
    try {
      await supabase
        .from("trading_sessions")
        .update({
          status: this.session.status,
          lucro_atual: this.session.lucro_atual,
          lucro_maximo: this.session.lucro_maximo,
          total_trades: this.session.total_trades,
          total_wins: this.session.total_wins,
          total_losses: this.session.total_losses,
          modo_atual: this.session.modo_atual,
          em_recuperacao: this.session.em_recuperacao,
          losses_recuperacao: this.session.losses_recuperacao,
          valor_recuperar: this.session.valor_recuperar,
          blindado_ativo: this.session.blindado_ativo,
          blindado_valor: this.session.blindado_valor,
          saldo_atual: this.session.saldo_atual,
        })
        .eq("id", this.session.id);
    } catch (e) {
      console.error("Erro ao persistir sessão:", e);
    }
  }

  async stop(reason?: string) {
    this.running = false;
    this.log("info", `🔴 Sessão encerrada${reason ? `: ${reason}` : ""}`);

    if (this.deriv) {
      await this.deriv.unsubscribeTicks();
      this.deriv.disconnect();
      this.deriv = null;
    }

    if (this.session) {
      this.session.status = "stopped";
      this.session = { ...this.session, status: "stopped" };
      await this.persistSession();

      await supabase
        .from("trading_sessions")
        .update({ status: "stopped", ended_at: new Date().toISOString() })
        .eq("id", this.session.id);
    }

    this.emit("session_update", this.getSession());
    this.emit("stopped", { reason });
  }

  async resume(sessionId: string, derivToken: string): Promise<void> {
    // Load session from DB
    const { data: sessionData } = await supabase
      .from("trading_sessions")
      .select("*")
      .eq("id", sessionId)
      .eq("status", "running")
      .single();

    if (!sessionData) throw new Error("Sessão não encontrada ou já encerrada");

    // Load strategy
    const { data: strat } = await supabase
      .from("strategies")
      .select("*")
      .eq("id", sessionData.strategy_id)
      .single();

    if (!strat) throw new Error("Estratégia não encontrada");

    this.strategy = strat as unknown as Strategy;
    this.session = {
      id: sessionData.id,
      status: sessionData.status as any,
      lucro_atual: Number(sessionData.lucro_atual) || 0,
      lucro_maximo: Number(sessionData.lucro_maximo) || 0,
      total_trades: sessionData.total_trades || 0,
      total_wins: sessionData.total_wins || 0,
      total_losses: sessionData.total_losses || 0,
      modo_atual: sessionData.modo_atual || "normal",
      em_recuperacao: sessionData.em_recuperacao || false,
      losses_recuperacao: sessionData.losses_recuperacao || 0,
      valor_recuperar: Number(sessionData.valor_recuperar) || 0,
      blindado_ativo: sessionData.blindado_ativo || false,
      blindado_valor: Number(sessionData.blindado_valor) || 0,
      saldo_inicial: Number(sessionData.saldo_inicial) || 0,
      saldo_atual: Number(sessionData.saldo_atual) || 0,
    };

    this.log("info", `🔄 Reconectando à sessão "${this.strategy.nome}"`);

    // Reconnect to Deriv
    this.deriv = new DerivWebSocket(derivToken);
    await this.deriv.connect();
    this.log("success", "Reconectado à Deriv");

    this.running = true;

    const symbol = MARKET_SYMBOLS[this.strategy.mercado_entrada] || this.strategy.mercado_entrada;
    this.deriv.on("tick", (tick: any) => this.handleTick(tick));
    this.deriv.on("close", () => {
      if (this.running) {
        this.log("warning", "Conexão WebSocket perdida");
        this.emit("disconnected", null);
      }
    });

    await this.deriv.subscribeTicks(symbol);
    this.log("success", "Sessão retomada com sucesso");
    this.emit("session_update", this.getSession());
  }

  get isRunning(): boolean {
    return this.running;
  }

  getTicks(): Array<{ quote: number; epoch: number }> {
    return [...this.ticks];
  }

  getCurrentTick() {
    return this.currentTick;
  }
}
