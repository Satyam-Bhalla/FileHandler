import { config } from "../config/config.js";
import { LoggerService } from "./logger.service.js";

export const appLogger = new LoggerService("Application", config.logLevel);