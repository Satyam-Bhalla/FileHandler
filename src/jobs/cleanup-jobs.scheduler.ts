import type { Logger } from "../logger/logger.interface.js";

interface CleanupJob {
  run(): Promise<void>;
}

export function startCleanupJobs(
  jobs: CleanupJob[],
  intervalSeconds: number,
  logger: Logger,
): NodeJS.Timeout {
  let running = false;

  const runJobs = async (): Promise<void> => {
    if (running) {
      logger.warn("Cleanup cycle skipped because the previous cycle is running");
      return;
    }

    running = true;
    try {
      for (const job of jobs) {
        await job.run();
      }
    } catch (error) {
      logger.error("Cleanup cycle failed", { error });
    } finally {
      running = false;
    }
  };

  void runJobs();
  const timer = setInterval(() => void runJobs(), intervalSeconds * 1000);
  timer.unref();
  return timer;
}