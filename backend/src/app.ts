import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFound } from "./middleware/not-found.js";
import { healthRouter } from "./routes/health.routes.js";
import { readyRouter } from "./routes/ready.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { deviceRouter } from "./routes/device.routes.js";
import { companionRouter, pairingRouter } from "./routes/pairing.routes.js";
import { googleStorageRouter } from "./routes/google-storage.routes.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
  credentials: true,
  origin(requestOrigin, callback) {
    if (requestOrigin === env.FRONTEND_ORIGIN) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
}));
app.use(express.json({ limit: "100kb" }));
app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev", {
  // OAuth callback query strings contain one-use credentials and must never enter logs.
  skip: (request) => /^\/api\/v1\/google-storage\/callback\/?$/i.test(request.originalUrl.split("?", 1)[0] ?? ""),
}));

app.use("/health", healthRouter);
app.use("/ready", readyRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/devices", deviceRouter);
app.use("/api/v1/pairing", pairingRouter);
app.use("/api/v1/companion", companionRouter);
app.use("/api/v1/google-storage", googleStorageRouter);

app.use(notFound);
app.use(errorHandler);
