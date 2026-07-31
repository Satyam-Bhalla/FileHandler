import { Sequelize } from "sequelize";

import { config } from "../config/config.js";

export const sequelize = new Sequelize(config.databaseUrl, {
  dialect: "postgres",
  logging: false,
});