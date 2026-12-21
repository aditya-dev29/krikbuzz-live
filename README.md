# Krikbuzz Live

AI-powered real-time cricket match centre built with the MERN stack (MongoDB, Express, React, Node.js) plus a native WebSocket server.

> **Status: Phase 1 (Project Setup) complete.** This README is extended after every phase.

## What the app will do

- A demo cricket match that runs forever, one ball every 3 seconds.
- Live scoreboard, ball-by-ball feed and AI commentary pushed over WebSocket.
- Fans predict the next over's runs and climb a leaderboard.
- Real-time fan chat with AI moderation.
- "Ask the Match" - AI answers grounded in real stored match data.
- Dark Mode (default) and Light Mode.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite 8, React Router, Axios, Lucide icons, plain CSS |
| Backend | Node.js, Express 5, Mongoose 9, JWT, bcrypt, `ws` (native WebSocket) |
| Database | MongoDB (local server for development, MongoDB Atlas for production) |
| AI | Gemini or Groq - called only from the backend |
| Testing | Jest, Supertest, custom WebSocket load test |

## Requirements

- **Node.js 22.12 or newer** and npm (this project was built with Node 22.22.3, npm 10.9.8)
- **MongoDB** - either a local server on `127.0.0.1:27017` or a MongoDB Atlas connection string

## Installation

```bash
# 1. Backend
cd server
npm install

# 2. Frontend (from the server folder)
cd ../client
npm install
```

## Environment variables

### Backend - `server/.env`

Copy the example file and fill in your own values:

```bash
cd server
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | yes | Port for the API and WebSocket server (default `5000`) |
| `MONGO_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes | Long random string used to sign login tokens |
| `CLIENT_URL` | yes | URL of the frontend |
| `GEMINI_API_KEY` | one of the two | Gemini key for AI features |
| `GROQ_API_KEY` | one of the two | Groq key for AI features |
| `ADMIN_EMAIL` | for admin | Email of the admin created by `scripts/seedAdmin.js` |
| `ADMIN_PASSWORD` | for admin | Password of that admin |
| `REDIS_URL` | no | Redis connection for running more than one backend instance |

Never commit a real `.env` file. It is already listed in `.gitignore`.

### Frontend - `client/.env`

Usually not needed locally: the Vite dev server proxies `/api` to the backend.
For production, set `VITE_API_URL` (backend origin) and `VITE_WS_URL` (`wss://` origin) - see `client/.env.example`.

## Running locally (two terminals)

**Terminal 1 - backend:**

```bash
cd server
npm run dev
# Krikbuzz Live API running on http://localhost:5000
```

**Terminal 2 - frontend:**

```bash
cd client
npm run dev
# Local: http://localhost:5173/
```

## Verify Phase 1

1. Open <http://localhost:5000/api/health> - it must show `{"status":"ok"}`.
2. Open <http://localhost:5173> - the page must show "Backend connected".

## Project structure

```
krikbuzz-live/
├── client/                  # React frontend (Vite)
│   ├── public/
│   └── src/
│       ├── assets/
│       ├── components/      # Navbar, LiveScoreboard, BallByBallFeed, ... (Phase 7)
│       ├── pages/           # Home, Login, Signup, MatchDashboard (Phase 7)
│       ├── context/         # AuthContext, ThemeContext (Phase 7)
│       ├── hooks/           # useWebSocket (Phase 4)
│       ├── services/        # api.js (Axios), socket.js (Phase 4)
│       ├── styles/          # global.css, themes.css, dashboard.css
│       ├── App.jsx
│       └── main.jsx
├── server/                  # Express backend
│   ├── config/              # db.js (Phase 2)
│   ├── models/              # User, Match, Ball, Prediction, Chat, Counter (Phase 2)
│   ├── controllers/         # request handlers (Phase 2+)
│   ├── routes/              # auth, match, prediction, chat routes (Phase 2+)
│   ├── middleware/          # auth, admin, rate limiter (Phase 2+)
│   ├── services/            # simulator, websocket, ai, scoring, moderation (Phase 3+)
│   ├── scripts/             # seedAdmin, loadTest50Clients, contractCheck
│   ├── tests/
│   ├── utils/
│   ├── .env.example
│   └── server.js            # entry point
├── .gitignore
└── README.md
```

## Phase checklist

- [x] **Phase 1** - Project setup (Vite + Express skeleton, dependencies, health check)
- [ ] **Phase 2** - Database and authentication
- [ ] **Phase 3** - Simulator and scoreboard
- [ ] **Phase 4** - WebSocket
- [ ] **Phase 5** - Predictions and chat
- [ ] **Phase 6** - AI
- [ ] **Phase 7** - React frontend
- [ ] **Phase 8** - Testing and deployment
- [ ] **Phase 9** - Optional features

## Testing

Test commands, API documentation and deployment instructions are added in Phase 8.
