import { LoggerService } from "../logger/logger.service.js";

export const testLogger = new LoggerService("Test", "ERROR", () => {});