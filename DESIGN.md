# Match centre design

## Commit and reconnect

The demo document holds the scoreboard, sequence and next eligible tick time. A MongoDB transaction claims the due tick and writes the updated document and immutable delivery facts together. The unique matchId and seq index rejects duplicate sequence numbers. Commentary may change separately. A prediction transaction writes the same match document before checking eligibility, forcing a conflict and retry when the first delivery wins the race. Settlement updates only unscored selections. A negative sentinel excludes unplayed overs from totals.

The browser requests REST and opens WebSocket in parallel. The first valid snapshot supplies the score and up to 30 deliveries from the same cycle and innings. Both paths use the scoreboard persisted with the latest ball. A late REST response cannot overwrite live data. Session storage supplies a labeled preview only. The optional WebSocket query `since=latest&ready=1` requests a snapshot followed by a readiness event after buffered deliveries drain.

During a reconnect the browser sends its last contiguous numeric sequence. The server installs a temporary buffer before reading the committed high-water mark. It reads up to 64 records per batch through that mark, discards duplicate sequence numbers and drains the buffer synchronously before switching to direct sends. A gap terminates the connection so the client can replay from its cursor. Buffer limits are 128 pending events and 512 KiB of queued socket data. Ping and pong detect stale peers. Chat, leaderboard and commentary do not move the cursor. Chat history and standings refresh on reconnect. Missed commentary edits may require a page reload.

## Grounding

A supported question maps to a calculation on the stored cycle through a captured sequence. Totals count batter runs separately from extras, and exclude run-outs from bowler wickets. The optional provider can select between two server-generated sentences. Only an exact allowed index is accepted. The original question is never sent to the model. Timeout, invalid output and missing credentials keep deterministic wording. Chat is classified separately and always passes a local filter first. The filter cannot detect all abusive language.

## Scaling beyond one process

At 100,000 fans, socket memory, descriptor limits, network fan-out and event-loop delays compete with HTTP and the simulator. Reconnect storms amplify database reads. Full standings broadcasts and unbounded REST history become expensive. Measure queue depth, event-loop lag, replay duration and delivery latency before increasing capacity.

Separate the single fenced writer from a pool of stateless WebSocket gateways. Keep MongoDB as durable history with a transactional outbox and publish committed sequence references over Redis pub/sub. A dropped pub/sub notification is recoverable by comparing gateway cursors to committed high-water marks and reading gaps from durable storage. Cache recent event windows and sorted leaderboard pages, coalesce concurrent reads and send standings deltas. Apply distributed rate limits, per-peer backpressure and randomized reconnect delays. Scale gateways by connections, memory and egress. Rolling deployments need connection draining and replay. Until that design is implemented, run one API instance.
