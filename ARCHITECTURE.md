# Krikbuzz Live architecture

Krikbuzz Live runs one simulated Pakistan–India cricket match under the ID `demo`. A Node.js process generates deliveries, persists them in MongoDB and broadcasts committed results to browsers. The React dashboard reads the same delivery history over HTTP and WebSocket. No external cricket feed supplies the scores.

## System overview

```mermaid
flowchart LR
    Site["Static site · client/dist"] -->|HTML, CSS, JS| UI["Browser · React"]
    subgraph API["Node.js process · server/server.js"]
        HTTP["Express /api"]
        WS["ws /ws"]
        Live["Live service · timer and transactions"]
        Rules["Cricket rules"]
        Facts["Facts and moderation"]
        HTTP -->|snapshot, history, tick| Live
        Live --> Rules
        Live -->|committed balls| WS
        HTTP -->|chat, standings, commentary| WS
        HTTP --> Facts
    end
    UI <-->|Axios · JSON| HTTP
    WS -->|snapshot, replay, live events| UI
    HTTP <-->|Mongoose| DB[(MongoDB)]
    Live <-->|Mongoose| DB
    Facts <-->|optional choice selection| Groq["Groq Chat Completions"]
```

The [Render configuration](render.yaml) describes a Vite static build with an
`index.html` rewrite for browser routes and a single Node web service running
`npm start`. Express and WebSocket share a listener. The client uses build-time
`VITE_API_URL` and `VITE_WS_URL` origins and appends the paths itself. In development,
[Vite](client/vite.config.js) proxies both paths to `API_PROXY` or port 5000 on loopback.

## Where the code lives

| File | Responsibility |
| --- | --- |
| [client/src/main.jsx](client/src/main.jsx) | Mounts React in Strict Mode and imports global styles. |
| [client/src/App.jsx](client/src/App.jsx) | Defines routes, session and theme contexts, forms and dashboard components. The home, match and leaderboard routes share `Centre`. Login and signup share `Auth`. Theme preference lives in local storage. |
| [client/src/services/api.js](client/src/services/api.js) | Creates the shared Axios client, reads the current session and handles authorization failures. |
| [client/src/hooks/useWebSocket.js](client/src/hooks/useWebSocket.js) | Owns snapshot loading, cached preview, connection status, replay cursor, score, feed, chat and standings. |
| [server/server.js](server/server.js) | Configures CORS using `CLIENT_URL`, JSON parsing, routes, errors, startup and shutdown. |
| [server/config/db.js](server/config/db.js) | Connects Mongoose using `MONGO_URI` and initializes registered models and indexes. |
| [server/routes/authRoutes.js](server/routes/authRoutes.js) and [authController.js](server/controllers/authController.js) | Handle signup, login and current-user lookup. |
| [server/routes/matches.js](server/routes/matches.js) | Handles match endpoints, rate limits, prediction settlement, standings and the commentary queue. |
| [server/services/cricket.js](server/services/cricket.js) | Generates outcomes, advances innings, calculates scores and determines the next eligible over. Also maps legacy team labels on read. |
| [server/services/live.js](server/services/live.js) | Defines match-related models, runs the simulator, reads snapshots and manages WebSocket clients. |
| [server/services/facts.js](server/services/facts.js) | Computes answers, screens chat and calls Groq when configured. |

Startup validates the database URI and JWT secret, connects to MongoDB, creates
the demo state if absent and checks unsettled predictions. The server then starts
listening, attaches the socket hub, starts the simulator and attempts admin seeding.
On SIGINT or SIGTERM it stops the timer, closes sockets and shuts down HTTP and MongoDB.

## MongoDB models and relationships

[User](server/models/User.js) has its own schema. The other four models are
declared in [live.js](server/services/live.js) with `strict: false`. Their complete
document shapes also depend on the objects written by the cricket engine and routes.

| Model | Stored data and links |
| --- | --- |
| `User` | Unique normalized email, name, hidden-by-default password hash, role, creation time and `totalPoints`. Standings are computed from predictions independently of this field. |
| `Match` | One document keyed by `_id = "demo"`. Holds the current scoreboard in `state`, next tick time in `due` and a `revision` used by prediction transactions. |
| `Ball` | Many per match. Unique compound index on `(matchId, seq)`. Stores cycle, innings, zero-based over, position, players, outcome, batter runs, extras, legality, wicket details, timestamp, commentary and the resulting scoreboard. |
| `Prediction` | Links a user to one over. Unique on `(user, matchId, cycle, innings, over)`. Includes display name, selected bucket and settlement points. |
| `Chat` | Message UUID, user ID, display name, text and indexed timestamp. One shared history with no match or cycle field. |

User IDs and match IDs are application-level links. Chat and prediction records
copy display names. A cycle identifies a two-innings game, while `seq` continues
across innings and cycles. The same over and ball position can occur more than
once because wides and no-balls advance the sequence without advancing legal balls.

## Delivery lifecycle

1. The simulator targets one attempt every 2.5 seconds. An in-process busy flag
   prevents overlapping ticks. A MongoDB transaction claims the due match by
   advancing `due`, inserts the ball and replaces `Match.state` with its scoreboard.
2. The engine adds batter runs and extras, tracks wickets, rotates strike and
   changes bowlers at over boundaries. Overs use six legal balls. Run rate is
   six times runs divided by legal balls, or zero before the first legal ball.
3. An innings ends at 120 legal balls, ten wickets or a successful chase.
   The next delivery starts the chase or a new cycle. The completed innings
   remains visible until that delivery.
4. After commit, the hub publishes the ball and scoreboard together. Over-end
   settlement and optional commentary enhancement run separately. Neither
   delays the initial broadcast.

## HTTP API

All paths below are relative to `/api`. The server accepts JSON bodies up to 8 KiB.

| Method and path | Access | Result or action |
| --- | --- | --- |
| GET `/health` | Public | Returns process status without querying MongoDB. |
| POST `/auth/signup`, POST `/auth/login` | Public | Returns token and public user fields. |
| GET `/auth/me` | Signed in | Returns the current database user’s public fields. |
| GET `/matches` | Public | Returns an array containing the demo teams, scoreboard, eligible over and recent deliveries. |
| GET `/matches/demo/balls?since=N` | Public | Returns deliveries with sequence greater than N in ascending order. Defaults to zero. |
| GET `/matches/demo/leaderboard` | Public | Returns ranked user totals across demo cycles. |
| GET `/matches/demo/chat` | Public | Returns the latest 40 messages in chronological order. |
| POST `/matches/demo/chat` | Signed in | Validates and moderates up to 300 characters, stores the message and broadcasts it. |
| POST `/matches/demo/predictions` | Fan | Records one eligible selection. Locked or duplicate submissions return 409. |
| POST `/matches/demo/ask` | Public | Answers a question of up to 240 characters using recorded facts. |
| POST `/matches/demo/simulate` | Admin | Attempts the same due-time-guarded tick as the automatic simulator. |

Prediction submission increments the match revision inside a transaction so it
contends with the tick that closes eligibility. The first attempt of an over
locks it, even when that delivery is illegal. Settlement looks up the matching
over-ending ball. The buckets are `0-5`, `6-10` and `11+`. Exact, adjacent and
opposite selections earn 10, 3 and 0 points respectively. An unplayed over
after an early innings finish receives −1. The leaderboard includes only
nonnegative results, groups by user ID and sorts by points, exact hits and user ID.

## Dashboard startup and WebSocket replay

The socket is a public event stream. Browser submissions use HTTP.

1. The hook can display a session-stored last-known score immediately. This
   preview never sets the replay cursor. It starts GET `/api/matches` and
   `/ws?matchId=demo&since=latest&ready=1` in parallel.
2. Both paths use `snapshot()`. It reads the latest 30 balls in descending
   sequence order, takes the newest embedded scoreboard and returns the active
   cycle and innings in chronological order. With no balls it reads match state
   and handles a first delivery committed between reads.
3. The hook validates sequence continuity and updates score and feed together.
   It ignores late REST results after initialization and skips older socket
   snapshots. A `ready` event signals completion of the socket catch-up.
4. Each `ball` carries a sequence, delivery and scoreboard. The hook ignores
   duplicates, closes on gaps and retains up to 30 deliveries. A change of
   innings or cycle starts a fresh feed.
5. On reconnect, `since` is the last contiguous sequence. The server buffers
   incoming deliveries while reading through the captured match sequence in
   batches of 64. It drains the buffer in order before sending `ready` and
   switching to direct delivery. The hook retries with exponential backoff
   and jitter. Its socket readiness timeout is 10 seconds, while the initial
   REST request allows 75 seconds.
6. Socket opening triggers HTTP refreshes for chat and standings. The
   `chat`, `leaderboard` and `commentary` events do not advance the ball cursor.
   Commentary updates patch a visible ball by sequence.

## Authentication and authorization

Signup creates a fan and hashes the password with bcrypt at cost 10. Login
compares the submitted password with the stored hash. Both issue a seven-day
JWT containing user ID and role, signed with `JWT_SECRET`. The optional
[admin seed](server/scripts/seedAdmin.js) uses `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
It creates a missing admin, leaves an existing admin unchanged or promotes a
matching fan and replaces that account’s password hash.

The browser stores the user and token under `fan` in session storage. Axios reads
the latest token per request and sends `Authorization: Bearer <token>` except on
signup and login. Logout clears the session. A 401 clears it only when the
failed request used the current token, protecting a newer login from late errors.

[Authentication middleware](server/middleware/authMiddleware.js) verifies the
signature and expiry and reloads the user from MongoDB. Missing or invalid
credentials and deleted users return 401. Role checks use the database user.
The prediction route checks for a fan and [admin middleware](server/middleware/adminMiddleware.js)
guards simulation. Role mismatches return 403.

In-memory request limits cover auth routes (100 per minute per IP), Ask the
Match (40 per minute per IP) and chat submission (5 per 10 seconds per user).

## Groq integration

The server calls Groq Chat Completions when `GROQ_API_KEY` is configured.
`GROQ_MODEL` defaults to `llama-3.1-8b-instant`. The server supplies two options
and accepts only an index of 0 or 1. Missing credentials, exhausted capacity,
timeouts and invalid responses fall back to the first option. The helper caps
concurrency at three, tracks 25 attempts per minute and allows one retry for
server errors within budget. Each attempt has a 1.8-second timeout.

| Feature | Local processing | Data sent to Groq |
| --- | --- | --- |
| Commentary | Every ball starts with generated text. A queue holding up to eight waiting items processes optional changes serially. A changed line is saved and broadcast by sequence. | A task and two candidate lines. |
| Ask the Match | Matches a whole question locally, then derives a typed fact from the captured match state or its delivery history. Unsupported requests are refused locally. | Only the requested fact, an instruction and two answer variants. The original question stays on the server. |
| Fan chat | Normalizes and screens text locally first. A local rejection stops processing. | Chat text that passes the filter and the labels `safe` and `abusive`. The fallback is `safe`. |

### What grounds an answer

The Ask route reads the persisted `Match.state` once. Rates and chase requirements
come directly from that snapshot. Only player totals, boundaries and the last
completed over need a second query. That query selects `matchId = demo`, the
captured cycle and `seq <= state.seq`, in ascending order. A delivery committed
while the question is being answered cannot change those totals. Batter runs
exclude extras and bowler wickets exclude run-outs.

For example, a last-over question produces a fact containing the innings,
one-based over number, runs and wickets. The server formats both allowed
sentences from those fields before calling Groq. An arbitrary sentence, even
one containing a plausible score, fails the index check. Whole-question
matching can decline unfamiliar wording even when the data exists.

## Technical trade-offs

- **Single process.** The timer, connected clients, rate limits and commentary
  queue live in memory. Transactions protect stored state, but separate API
  instances would not share broadcasts or limits. Simulation pauses while
  the process is stopped.
- **Hosting.** The repository blueprint specifies Starter. A running service's
  plan is configured separately in Render. On a sleeping free instance, the
  browser can show a cached preview during startup but cannot receive new
  deliveries until the backend runs again. There is no background wake service.
- **Consistency and storage.** Storing a scoreboard on every ball makes a
  consistent snapshot cheap to read. It duplicates state and requires a
  transaction-capable MongoDB deployment. The HTTP history endpoint has no
  page limit, so a request from sequence zero grows with retained history.
- **Recovery and memory.** The hub checks peers every 25 seconds and terminates
  connections that exceed its pending-ball or outgoing-buffer limits. Ordered
  replay covers deliveries. A missed commentary edit to an older ball may
  require a fresh snapshot.
- **Startup and session lifetime.** Parallel startup can issue two snapshot
  reads, but either path can display the score first. The preview can be stale.
  Session storage survives refreshes and is accessible to page JavaScript.
  Logout removes the local token without revoking an already issued JWT.
- **Bounded AI output.** Choosing between prepared responses keeps score
  calculations under application control. Supported questions are limited to
  implemented rules, and local chat filtering can miss abuse when Groq is unavailable.
