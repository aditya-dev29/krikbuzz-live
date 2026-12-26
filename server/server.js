// server.js is the entry point of the Krikbuzz Live backend.
// Start it with:  npm run dev   (restarts on every save)  or:  npm start

// 1. Load the variables from server/.env into process.env
require("dotenv").config();

const express = require("express");
const cors = require("cors");

const { connectDB } = require("./config/db");
const seedAdmin = require("./scripts/seedAdmin");
const authRoutes = require("./routes/authRoutes");

const app = express();

// 2. Middleware that runs for every request
const live = require("./services/live");
const matches = require("./routes/matches");
app.disable("x-powered-by");
if (process.env.RENDER) app.set("trust proxy", 1);
app.use(cors({ origin: process.env.CLIENT_URL || false }));
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  });
  next();
});
app.use(express.json({ limit: "8kb" }));
app.use("/api/auth", matches.limit(100, 60000));
app.use("/api/matches", matches.router);

// 3. Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});
app.use("/api/auth", authRoutes); // /api/auth/signup, /api/auth/login, /api/auth/me

// 4. Any /api route that does not exist gets a JSON 404 instead of an HTML page
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// 5. Central error handler - every error passed with next(err) or thrown in a route ends up here
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    // The request body was not valid JSON
    return res.status(400).json({ error: "Invalid JSON in request body" });
  }
  if (err.status && err.status < 500) {
    // A known client error (bad request, not logged in, ...) - safe to show its message
    return res.status(err.status).json({ error: err.message });
  }
  // Unknown server error - log the details, show a generic message
  console.error("Request failed");
  res.status(500).json({ error: "Internal server error" });
});

const PORT = process.env.PORT || 5000;

// Everything that must happen once at startup, in order
async function start() {
  // Secrets and settings come from .env only - there are no built-in defaults for them.
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is missing. Add it to server/.env");
    process.exit(1);
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    console.error(
      "JWT_SECRET is missing or shorter than 16 characters. Add a long random value to server/.env",
    );
    process.exit(1);
  }

  try {
    await connectDB();
  } catch (err) {
    console.error("Could not connect to MongoDB");
    process.exit(1);
  }

  await live.init();
  await matches.settle();
  const server = app.listen(PORT, () => {
    console.log(`Krikbuzz Live API running on http://localhost:${PORT}`);
  });

  const closeHub = live.attach(server);
  const stop = live.run(matches.after);
  const shutdown = () => {
    stop();
    closeHub();
    server.close(() => require("./config/db").closeDB());
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  try {
    await seedAdmin();
  } catch (err) {
    console.error("Admin seed failed");
  }
}

// Only start the server when this file is run directly (`node server.js`).
// Tests import the app without opening a port.
if (require.main === module) {
  start().catch(() => {
    console.error("Startup failed");
    process.exit(1);
  });
}

module.exports = app;
