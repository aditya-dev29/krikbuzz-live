# Krikbuzz Live

An India vs Pakistan T20 simulation with generated players and deliveries. All scores belong to the demo. One Express process runs the persistent scoring engine, REST API, native ws hub, fan chat, points leaderboard and optional Groq integration. The React 19 client uses Vite, Router, Axios, Lucide, Context and CSS variables. See [DESIGN.md](DESIGN.md) for replay, grounding and scaling.

## Setup

Use Node 22.12+ and MongoDB Atlas or a local replica set. Transactions require a replica set. A standalone local server cannot run the simulator. From the repository root run `npm ci --prefix server` and `npm ci --prefix client`. On Windows use npm.cmd if script execution is restricted.

For a fresh local replica set, create an empty ignored directory with `mkdir .local-db/dev` and run `mongod --dbpath .local-db/dev --bind_ip 127.0.0.1 --port 27119 --replSet kb`. In another terminal run the following once for that new instance.

```sh
mongosh "mongodb://127.0.0.1:27119/?directConnection=true" --eval 'rs.initiate({_id:"kb",members:[{_id:0,host:"127.0.0.1:27119"}]})'
```

Use environment variables or a private server/.env. Preserve any existing file. See server/.env.example and client/.env.example. Process variables override dotenv.

| Variable | Value |
| --- | --- |
| MONGO_URI | Atlas URI including database or mongodb://127.0.0.1:27119/krikbuzz?directConnection=true |
| JWT_SECRET | Required private random signing key, at least 16 characters, use 32 random bytes or more |
| CLIENT_URL | Exact frontend origin including scheme and port, no path or trailing slash |
| PORT | Optional API port, default 5000, supplied by Render |
| ADMIN_EMAIL, ADMIN_PASSWORD | Optional admin seed settings |
| GROQ_API_KEY, GROQ_MODEL | Optional server-only provider and model override |
| VITE_API_URL, VITE_WS_URL | Public API HTTPS and WSS origins for separate hosting, omit locally |
| API_PROXY | Optional dev server backend origin, default http://127.0.0.1:5000 |
| TEST_MONGO_URI | Dedicated disposable replica-set database ending in _test |

Start with `npm run dev --prefix server` and `npm run dev --prefix client` in separate terminals. Open the Vite URL. Use `npm run seed-admin --prefix server` with private seed variables. Startup also seeds when both are present. Existing admins retain their password. Promoting an existing fan replaces the password with the configured admin password. Remove seed settings after setup.

## API

JSON requests and responses. Use Authorization Bearer with the returned token on protected calls. Failures return {error} and HTTP 400 invalid, 401 authentication, 403 role, 404 unknown, 409 conflict, 422 moderated or 429 limit.

| Method and path | Input and response |
| --- | --- |
| GET /api/health | {"status":"ok"} |
| POST /api/auth/signup | {email,password,name} → {token,user}, always fan |
| POST /api/auth/login | {email,password} → {token,user}, seven-day token |
| GET /api/auth/me | Authenticated → {user} |
| GET /api/matches | Array of {id,teams,scoreboard,eligible,recent} |
| GET /api/matches/demo/balls?since=0 | {balls} after exclusive sequence in ascending order |
| POST /api/matches/demo/predictions | Fan {innings,over,bucket,cycle?} → saved selection with user, name, matchId and cycle |
| GET /api/matches/demo/leaderboard | Array of {rank,name,points,correct,total} across cycles |
| GET /api/matches/demo/chat | Latest 40 messages oldest first |
| POST /api/matches/demo/chat | Authenticated {text} → {id,user,name,text,timestamp}, 300 characters, five attempts per rolling ten seconds |
| POST /api/matches/demo/ask | {question} → {answer} for current cycle, up to 240 characters |
| POST /api/matches/demo/simulate | Admin triggers a due tick → {advanced}, respects the interval |

The only match ID is demo. Overs in requests are zero-based. Select 0-5, 6-10 or 11+ before the first delivery of the eligible over. Correct, adjacent and other selections earn 10, 3 and 0 points. Unplayed overs are void. Leaderboard totals are derived from settled selections.

Connect to /ws?matchId=demo&since=0 without authentication. Use wss in production. Ball events contain {type:"ball",matchId,seq,ball,scoreboard}. Ball includes cycle, innings, over, position, outcome, batterRuns, extras, runs, legal, wicket, bowlerWicket, batter, bowler, timestamp in milliseconds, commentary and scoreboard. Other events carry {type:"commentary",seq,commentary}, {type:"chat",message} or {type:"leaderboard",leaderboard}. Resume at the last contiguous ball sequence.

## Verification

Set TEST_MONGO_URI to a fresh isolated database before running tests. Suites clear its collections. Run in server with `npm test`, or `npm test -- cricket.test` for scoring alone. Run `npm run contract -- http://127.0.0.1:5000` against a disposable instance because it creates accounts. Run `node scripts/load.js http://127.0.0.1:5000` for 50 sockets and one reconnect. Substitute the deployed API origin to verify production. Latency is measured from the server delivery timestamp and requires synchronized clocks.

In client run `npm run lint` and `npm run build`. For browser checks install playwright-core in a test environment with Edge and run `node tests/smoke.cjs http://127.0.0.1:5173`. It creates a temporary fan account, posts chat and may submit a selection. The smoke script uses a simulated network outage to check recovery.

## Render deployment

[render.yaml](render.yaml) defines a paid Starter web service with one instance and a static site. Review cost and authorize before provisioning. Connect the approved GitHub branch in Render. Configure Atlas database access for the backend and allow the service outbound addresses. Put MONGO_URI in the backend only. The blueprint generates JWT_SECRET. Set CLIENT_URL to the assigned static site HTTPS origin. Set VITE_API_URL to the backend HTTPS origin and VITE_WS_URL to its wss equivalent without /ws. Verify actual assigned domains before rebuilding. Keep private values out of Vite.

The backend runs `npm ci --omit=dev` then `npm start` from server. The static site builds with `npm ci && npm run build` in client and publishes dist with a wildcard rewrite to index.html. Check /api/health, refresh /match directly, verify WSS and run the load script against the backend. See [Render Blueprint reference](https://render.com/docs/blueprint-spec).

Once both services are live, run the read-only smoke check from the repository root, replacing both example origins with the assigned HTTPS origins without trailing slashes.

```sh
node server/scripts/verifyRender.js https://site.example.com https://api.example.com
node server/scripts/load.js https://api.example.com
```

The first check verifies the static site, direct dashboard access, compiled API and WSS origins, health, CORS preflight and two consecutive deliveries. The second tests 50 connections and deliberate reconnect replay.

## Limits

One API instance only. Rate limits and WebSocket subscriptions are in memory. Long history requests and full standings can grow large. Groq chooses from grounded templates and defaults to local wording without a key. No Redis, push notifications, offline mode, voice or innings summaries. Public deployment and a live provider call require separate verification.
