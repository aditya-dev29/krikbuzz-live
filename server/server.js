// server.js is the entry point of the Krikbuzz Live backend.
// Start it with:  npm run dev   (restarts on every save)  or:  npm start

// 1. Load the variables from server/.env into process.env
require('dotenv').config();

const express = require('express');
const cors = require('cors');

const app = express();

// 2. Middleware that runs for every request
app.use(cors()); // allow the React frontend (a different origin) to call this API
app.use(express.json()); // turn JSON request bodies into req.body

// 3. Routes (auth, match, prediction and chat routes are added in later phases)
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 4. Any /api route that does not exist gets a JSON 404 instead of an HTML page
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// 5. Central error handler - every error passed with next(err) or thrown in a route ends up here
app.use((err, req, res, next) => {
  if (err.status && err.status < 500) {
    // A known client error (bad request, not logged in, ...) - safe to show its message
    return res.status(err.status).json({ error: err.message });
  }
  // Unknown server error - log the details, show a generic message
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 5000;

// Only open a port when this file is run directly (`node server.js`).
// Tests import the app without starting a server.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Krikbuzz Live API running on http://localhost:${PORT}`);
  });
}

module.exports = app;
