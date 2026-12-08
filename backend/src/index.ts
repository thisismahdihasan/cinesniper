import { config } from "./config.js";
import { getDb } from "./database/db.js";
import { log } from "./utils/logger.js";
import { bootScheduler, shutdownScheduler } from "./monitor/monitor.js";
import { createServer } from "./api/server.js";
import { closeBrowser } from "./sources/pageVerifier.js";
import { telegramConfigured } from "./notifications/telegram.js";

getDb();
if (!config.adminToken) log.warn("ADMIN_TOKEN is not set: dashboard controls are unprotected. Set it before deploying.");
if (!telegramConfigured()) log.warn("Telegram is not configured: alerts will be recorded but not delivered.");

const server = createServer().listen(config.port, () => {
  log.info(`MovieAlert backend listening on :${config.port}`, {
    movie: config.movieSlug,
    intervalSeconds: config.checkIntervalSeconds,
    playwright: config.playwrightEnabled,
  });
  bootScheduler();
});

async function shutdown(signal: string) {
  log.info(`Received ${signal}, shutting down`);
  shutdownScheduler();
  server.close();
  await closeBrowser();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (r) => log.error("Unhandled rejection", { reason: String(r) }));
process.on("uncaughtException", (e) => log.error("Uncaught exception", { error: e.message, stack: e.stack?.slice(0, 500) }));
