import type { QueryInterface, Sequelize } from "sequelize";
import { SequelizeStorage, Umzug } from "umzug";

import type { Logger } from "../logger/logger.interface.js";

export function createMigrator(
  sequelize: Sequelize,
  migrationsGlob: string,
  logger: Logger,
): Umzug<QueryInterface> {
  return new Umzug({
    migrations: { glob: migrationsGlob },
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize }),
    logger: {
      debug: (event) => logger.debug("Migration event", event),
      info: (event) => logger.info("Migration event", event),
      warn: (event) => logger.warn("Migration event", event),
      error: (event) => logger.error("Migration event", event),
    },
  });
}