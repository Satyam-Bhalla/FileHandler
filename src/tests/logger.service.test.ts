import { LoggerService } from "../logger/logger.service.js";
import { runWithRequestId } from "../logger/request-context.js";
import type { LogLevel } from "../logger/logger.interface.js";

describe("LoggerService", () => {
  it("filters entries below the configured level", () => {
    const entries: string[] = [];
    const logger = new LoggerService(
      "UploadService",
      "WARN",
      (_level, entry) => entries.push(entry),
    );

    logger.info("Ignored message");
    logger.warn("Visible message");

    expect(entries).toHaveLength(1);
    expect(entries[0]).toContain("WARN UploadService - Visible message");
  });

  it("includes the request ID and structured context", () => {
    const entries: Array<{ level: LogLevel; entry: string }> = [];
    const logger = new LoggerService("DownloadService", "DEBUG", (level, entry) =>
      entries.push({ level, entry }),
    );

    runWithRequestId("request-123", () => {
      logger.info("Download started", { uploadId: "upload-1" });
    });

    expect(entries[0]?.level).toBe("INFO");
    expect(entries[0]?.entry).toContain("[RequestId: request-123]");
    expect(entries[0]?.entry).toContain('"uploadId":"upload-1"');
  });
});