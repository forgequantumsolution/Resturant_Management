import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import mongoose from "mongoose";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { errorHandler, notFoundHandler } from "./core/http";
import { buildOpenApi } from "./core/swagger";
import { UPLOAD_DIR } from "./modules/common/upload.routes";
import { MOUNTS, apiRouter } from "./routes";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  if (env.NODE_ENV !== "test")
    app.use(
      pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === "/health" },
        customLogLevel: (_q, r, e) =>
          e || r.statusCode >= 500
            ? "error"
            : r.statusCode >= 400
            ? "warn"
            : "silent",
      })
    );
  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: 600,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.get("/health", (_req, res) =>
    res.json({
      status: "ok",
      db: mongoose.connection.readyState === 1 ? "up" : "down",
      uptime: process.uptime(),
    })
  );
  app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "7d" }));
  app.use("/api", apiRouter());
  const spec = buildOpenApi(MOUNTS);
  app.get("/api/docs.json", (_req, res) => res.json(spec));
  app.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(spec, { customSiteTitle: "RMS API" })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
