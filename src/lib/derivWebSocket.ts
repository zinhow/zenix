// Deriv WebSocket connection manager
const DERIV_APP_ID = "66294";
const DERIV_WS_URL = `wss://ws.derivws.com/websockets/v3?app_id=${DERIV_APP_ID}`;

export type DerivEventHandler = (event: string, data: any) => void;

export class DerivWebSocket {
  private ws: WebSocket | null = null;
  private token: string;
  private handlers: Map<string, ((data: any) => void)[]> = new Map();
  private reqId = 0;
  private pendingRequests: Map<number, { resolve: (v: any) => void; reject: (e: any) => void }> = new Map();
  private authorized = false;
  private tickSubscriptionId: string | null = null;

  constructor(token: string) {
    this.token = token;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(DERIV_WS_URL);

      this.ws.onopen = async () => {
        try {
          await this.authorize();
          resolve();
        } catch (e) {
          reject(e);
        }
      };

      this.ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        const reqId = data.req_id;

        // Handle pending request responses
        if (reqId && this.pendingRequests.has(reqId)) {
          const { resolve, reject } = this.pendingRequests.get(reqId)!;
          this.pendingRequests.delete(reqId);
          if (data.error) {
            reject(data.error);
          } else {
            resolve(data);
          }
        }

        // Handle stream data (ticks, proposals, contract updates)
        if (data.tick) {
          this.emit("tick", data.tick);
        }
        if (data.proposal_open_contract) {
          this.emit("contract_update", data.proposal_open_contract);
        }
        if (data.transaction) {
          this.emit("transaction", data.transaction);
        }
      };

      this.ws.onerror = (err) => {
        this.emit("error", err);
        reject(err);
      };

      this.ws.onclose = () => {
        this.authorized = false;
        this.emit("close", null);
      };
    });
  }

  private authorize(): Promise<any> {
    return this.send({ authorize: this.token }).then((data) => {
      this.authorized = true;
      return data;
    });
  }

  send(payload: any): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("WebSocket não conectado"));
        return;
      }
      const id = ++this.reqId;
      this.pendingRequests.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ ...payload, req_id: id }));
    });
  }

  on(event: string, handler: (data: any) => void) {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, []);
    }
    this.handlers.get(event)!.push(handler);
  }

  off(event: string, handler?: (data: any) => void) {
    if (!handler) {
      this.handlers.delete(event);
    } else {
      const arr = this.handlers.get(event);
      if (arr) {
        this.handlers.set(event, arr.filter((h) => h !== handler));
      }
    }
  }

  private emit(event: string, data: any) {
    const handlers = this.handlers.get(event);
    if (handlers) {
      handlers.forEach((h) => h(data));
    }
  }

  async getBalance(): Promise<{ balance: number; currency: string }> {
    const data = await this.send({ balance: 1 });
    return { balance: data.balance.balance, currency: data.balance.currency };
  }

  async subscribeTicks(symbol: string): Promise<void> {
    const data = await this.send({ ticks: symbol, subscribe: 1 });
    if (data.subscription) {
      this.tickSubscriptionId = data.subscription.id;
    }
  }

  async unsubscribeTicks(): Promise<void> {
    if (this.tickSubscriptionId) {
      try {
        await this.send({ forget: this.tickSubscriptionId });
      } catch { /* ignore */ }
      this.tickSubscriptionId = null;
    }
  }

  async getProposal(params: {
    contract_type: string;
    symbol: string;
    duration: number;
    duration_unit: string;
    amount: number;
    basis: string;
    currency: string;
    barrier?: string;
  }): Promise<any> {
    return this.send({ proposal: 1, ...params });
  }

  async buyContract(proposalId: string, price: number): Promise<any> {
    return this.send({ buy: proposalId, price });
  }

  async subscribeOpenContract(contractId: number): Promise<any> {
    return this.send({ proposal_open_contract: 1, contract_id: contractId, subscribe: 1 });
  }

  async subscribeTransactions(): Promise<void> {
    await this.send({ transaction: 1, subscribe: 1 });
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.handlers.clear();
    this.pendingRequests.clear();
    this.authorized = false;
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.authorized;
  }
}

// Market symbol mapping
export const MARKET_SYMBOLS: Record<string, string> = {
  "Volatility 10": "R_10",
  "Volatility 25": "R_25",
  "Volatility 50": "R_50",
  "Volatility 75": "R_75",
  "Volatility 100": "R_100",
  "Volatility 10 (1s)": "1HZ10V",
  "Volatility 25 (1s)": "1HZ25V",
  "Volatility 50 (1s)": "1HZ50V",
  "Volatility 75 (1s)": "1HZ75V",
  "Volatility 100 (1s)": "1HZ100V",
};

// Contract type mapping
export const CONTRACT_TYPES: Record<string, string> = {
  "Digit Over": "DIGITOVER",
  "Digit Under": "DIGITUNDER",
  "Even": "DIGITEVEN",
  "Odd": "DIGITODD",
  "Rise": "CALL",
  "Fall": "PUT",
  "Matches": "DIGITMATCH",
  "Differs": "DIGITDIFF",
};

// Duration unit mapping
export const DURATION_UNITS: Record<string, string> = {
  ticks: "t",
  segundos: "s",
  minutos: "m",
};
