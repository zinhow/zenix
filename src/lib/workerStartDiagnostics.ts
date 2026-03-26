import type { WorkerStatus } from "@/hooks/useWorkerStatus";

export type StartFailureReason = "timeout" | "offline" | "misconfigured" | "checking";

export function getWorkerStartBlockMessage(status: WorkerStatus): string | null {
  switch (status) {
    case "offline":
      return "O motor de execução está offline. Inicie o worker antes de tentar novamente.";
    case "misconfigured":
      return "O motor respondeu, mas está conectado ao backend errado. Corrija a configuração do worker.";
    case "checking":
      return "Ainda estou verificando a conexão com o motor. Aguarde alguns segundos e tente novamente.";
    default:
      return null;
  }
}

export function resolveStartFailureReason(status: WorkerStatus): Exclude<StartFailureReason, "checking"> {
  switch (status) {
    case "offline":
      return "offline";
    case "misconfigured":
      return "misconfigured";
    default:
      return "timeout";
  }
}

export function getMonitorStartErrorCopy(reason: Exclude<StartFailureReason, "checking">): {
  title: string;
  description: string;
} {
  switch (reason) {
    case "offline":
      return {
        title: "Motor offline",
        description: "O motor de execução está offline e não conseguiu consumir o comando de start.",
      };
    case "misconfigured":
      return {
        title: "Motor conectado ao backend errado",
        description: "O motor respondeu no healthcheck, mas está apontando para outro backend e não consome os comandos desta aplicação.",
      };
    default:
      return {
        title: "Erro ao iniciar IA",
        description: "O motor de execução não respondeu a tempo.",
      };
  }
}