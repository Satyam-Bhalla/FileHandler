import type {
  LogContext,
  Logger,
  LogLevel,
} from "./logger.interface.js";
import { getRequestId } from "./request-context.js";

type LogWriter = (level: LogLevel, entry: string) => void;

const levelPriorities: Record<LogLevel, number> = {
  DEBUG: 10,
  INFO: 20,
  WARN: 30,
  ERROR: 40,
};

function writeToConsole(level: LogLevel, entry: string): void {
  if (level === "ERROR") {
    console.error(entry);
  } else if (level === "WARN") {
    console.warn(entry);
  } else {
    console.log(entry);
  }
}

export class LoggerService implements Logger {
  constructor(
    private readonly component: string,
    private readonly minimumLevel: LogLevel = "INFO",
    private readonly write: LogWriter = writeToConsole,
  ) {}

  debug(message: string, context?: LogContext): void {
    this.log("DEBUG", message, context);
  }

  info(message: string, context?: LogContext): void {
    this.log("INFO", message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.log("WARN", message, context);
  }

  error(message: string, context?: LogContext): void {
    this.log("ERROR", message, context);
  }

  child(component: string): Logger {
    return new LoggerService(component, this.minimumLevel, this.write);
  }

  private log(
    level: LogLevel,
    message: string,
    context?: LogContext,
  ): void {
    if (levelPriorities[level] < levelPriorities[this.minimumLevel]) {
      return;
    }

    const requestId = getRequestId();
    const requestPart = requestId ? ` [RequestId: ${requestId}]` : "";
    const contextPart = context
      ? ` ${JSON.stringify(this.normalizeContext(context))}`
      : "";
    const entry = `${new Date().toISOString()} ${level}${requestPart} ${this.component} - ${message}${contextPart}`;

    this.write(level, entry);
  }

  private normalizeContext(context: LogContext): LogContext {
    return Object.fromEntries(
      Object.entries(context).map(([key, value]) => [
        key,
        value instanceof Error ? value.message : value,
      ]),
    );
  }
}