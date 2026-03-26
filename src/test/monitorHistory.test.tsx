import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MonitorHistory } from "@/components/monitor/MonitorHistory";

const realTrade = {
  id: "real-1",
  created_at: "2026-03-18T10:00:00.000Z",
  mercado: "R_100",
  tipo: "DIGITOVER",
  direcao: "DIGITOVER",
  preco_entrada: 608.11,
  preco_saida: 608.32,
  ultimo_digito: 8,
  valor_investido: 10,
  lucro: 2.5,
  resultado: "win",
  contract_id: "123",
  is_recuperacao: false,
  stake_source: "base",
} as const;

const virtualLog = {
  id: "virtual-1",
  created_at: "2026-03-18T10:01:00.000Z",
  event_type: "virtual_trade_result",
  severity: "info",
  title: "RESULTADO VIRTUAL",
  message: "Simulação",
  phase: "entrada",
  symbol: "R_25",
  contract_id: null,
  metadata: {
    data: {
      virtual: true,
      outcome: "win_virtual",
      symbol: "R_25",
      contract_type: "DIGITOVER",
      direction: "DIGITOVER",
      phase: "entrada",
      trade_mode: "normal",
      stake_reference: 10,
      reference_tick_price: 608.51,
      reference_tick_digit: 9,
    },
  },
} as const;

describe("MonitorHistory", () => {
  it("prioriza o preço exibido para derivar o último dígito em trades reais e eventos virtuais", () => {
    render(<MonitorHistory trades={[realTrade]} logs={[virtualLog]} currency="USD" />);

    const realRow = screen.getByText("$608.32").closest("tr");
    const virtualRow = screen.getByText("$608.51").closest("tr");

    expect(realRow).not.toBeNull();
    expect(virtualRow).not.toBeNull();

    expect(within(realRow!).getByText("$608.11")).toBeInTheDocument();
    expect(within(realRow!).getByText(/^2$/)).toBeInTheDocument();
    expect(within(realRow!).queryByText(/^8$/)).not.toBeInTheDocument();

    expect(within(virtualRow!).getByText(/^1$/)).toBeInTheDocument();
    expect(within(virtualRow!).queryByText(/^9$/)).not.toBeInTheDocument();
  });

  it("usa item.lastDigit apenas como fallback quando o preço visível está ausente", () => {
    render(
      <MonitorHistory
        trades={[
          {
            ...realTrade,
            id: "real-fallback",
            mercado: "R_50",
            preco_saida: null,
            ultimo_digito: 4,
          },
        ]}
        logs={[
          {
            ...virtualLog,
            id: "virtual-fallback",
            symbol: "R_75",
            metadata: {
              data: {
                virtual: true,
                outcome: "loss_virtual",
                symbol: "R_75",
                contract_type: "DIGITOVER",
                direction: "DIGITOVER",
                phase: "entrada",
                trade_mode: "normal",
                stake_reference: 10,
                reference_tick_price: null,
                reference_tick_digit: 6,
              },
            },
          },
        ]}
        currency="USD"
      />,
    );

    const realRow = screen.getByText("R_50").closest("tr");
    const virtualRow = screen.getByText("R_75").closest("tr");

    expect(realRow).not.toBeNull();
    expect(virtualRow).not.toBeNull();

    expect(within(realRow!).getByText(/^4$/)).toBeInTheDocument();
    expect(within(virtualRow!).getByText(/^6$/)).toBeInTheDocument();
  });
});
