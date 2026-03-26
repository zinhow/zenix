type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR";

function formatTimestamp(): string {
  return new Date().toISOString();
}

function log(level: LogLevel, context: string, message: string, data?: Record<string, unknown>): void {
  const entry = {
    timestamp: formatTimestamp(),
    level,
    context,
    message,
    ...(data ? { data } : {}),
  };
  const line = JSON.stringify(entry);

  switch (level) {
    case "ERROR":
      console.error(line);
      break;
    case "WARN":
      console.warn(line);
      break;
    default:
      console.log(line);
  }
}

export const logger = {
  debug: (ctx: string, msg: string, data?: Record<string, unknown>) => log("DEBUG", ctx, msg, data),
  info: (ctx: string, msg: string, data?: Record<string, unknown>) => log("INFO", ctx, msg, data),
  warn: (ctx: string, msg: string, data?: Record<string, unknown>) => log("WARN", ctx, msg, data),
  error: (ctx: string, msg: string, data?: Record<string, unknown>) => log("ERROR", ctx, msg, data),
};
