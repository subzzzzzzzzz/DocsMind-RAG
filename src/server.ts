/**
 * Process entry point: load config, build the app, start listening.
 */
import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createApp } from './http/app.js';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const app = createApp();

app.listen(config.PORT, () => {
  logger.info({ port: config.PORT, store: config.STORE }, 'DocsMind listening');
});
