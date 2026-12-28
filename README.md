# Tidebound

A browser-based multiplayer game with two update rates. A Cloudflare Worker validates board actions and commits them to D1. Browsers exchange transient movement over WebRTC and render the same island from overhead or at eye level.

[Run locally](#run-locally) · [Board sizes](#island-generation-and-paired-turns) · [Trace a turn](#trace-a-turn) · [Rendering](#rendering-one-island-twice) · [Motion protocol](docs/motion.md) · [Tests](#verification) · [Controls and hosting](docs/operations.md)

## Mechanics at a glance

| Board game | First-person exploration |
| --- | --- |
| [![Dice fall onto the island and production updates the hand](docs/media/turn.webp)](docs/media/turn.mp4) | [![An explorer takes a punch, tumbles and gets back up](docs/media/motion.webp)](docs/media/motion.mp4) |
| Roll for resources from adjacent tiles. Trade with players or ports, connect settlements by road and upgrade them to cities. A seven brings the robber into play. Reach **10 points on your turn** to win. | Walk the same island with **WASD**. Sprint with **Shift**, crouch or slide with **C**, and jump with **Space**. Click or press **F** to punch. Steer a tumble with WASD while the match continues. |
| [Trace the turn](#trace-a-turn) | [Follow a pose across the network](#real-time-motion) |

## Island generation and paired turns

| Layout | Seats | Tiles / deserts | Vertices / edges | Ports | Stock per resource | Development cards |
| --- | --- | --- | --- | --- | --- | --- |
| Standard | 2–4 | 19 / 1 | 54 / 72 | 9 | 19 | 25 |
| Expanded | 5–6 | 30 / 2 | 80 / 109 | 11 | 24 | 34 |

**Generation.** The [Worker](src/worker.template.js) draws a seed from 1 to 1,000,000 at creation. `island(variant, expanded)` scores 24 candidate layouts per seed. **New map** rejects repeated terrain, even if the initial draw repeats. The host can switch sizes in the lobby while the group fits.

**Turn order.** The Worker shuffles the seats once when the host starts a game. The first shuffled seat starts on a standard island. Expanded games use the [2022 paired-player rules](https://www.catan.com/sites/default/files/2024-03/Catan%20Game%205-6%20Rules%202022%20240313.pdf) with randomized setup. Opening rolls pick the starter. After two placement passes in opposite directions, one production roll serves both players.

| Active seat | Trade | Build and play |
| --- | --- | --- |
| Player 1 · `primary` | Players, bank and ports | Build, buy cards, play one eligible card |
| Player 2 · `(primary + 3) % seats` | Bank and ports only | Same actions, no second roll |

The server closes open offers before the handoff. Each player can win during their portion. Once Player 2 finishes, both roles advance one seat.

**Check the rules** · [Seed and topology checks](tests/boards.cjs) · [Five- and six-seat rotations](tests/expansion.cjs) · [Concurrent sessions](tests/multiplayer.cjs)

## Architecture

```mermaid
flowchart LR
  A[Browser A] <-->|Room API| W[Cloudflare Worker]
  B[Browser B] <-->|Room API| W
  A <-->|WebRTC poses| B
  W -->|Conditional write| R[(D1 room state)]
  W -->|Signaling and pose batches| P[(D1 presence)]
```

| State | Owner | What happens on interruption |
| --- | --- | --- |
| Turns, inventories, trades, chat | [Worker](src/worker.template.js) | A client can reload its filtered room snapshot. |
| Explorer position and actions | [Presence client](src/tide-presence.js) | The browser falls back to the room relay when a direct channel stalls. Stale explorers expire. |
| Camera, lighting, dice and articulated bodies | [Browser renderer](src/tide-renderer.js) | Clients reconstruct the scene locally. Rejoining shows the settled dice. |

## Run locally

Requires **Node.js 24** and **Python 3.11+**. The local server uses Node's built-in SQLite adapter. No package install is needed for this path.

```sh
python scripts/build.py
node scripts/play.mjs
```

Open [localhost:8788/catan](http://localhost:8788/catan) in desktop Chrome and use the temporary password printed in the terminal. Join the same room in a second browser profile to exercise multiplayer. Stopping the server discards the local database.

## Trace a turn

[![Four-player board after a roll of twelve. The turn log shows a clay payout and the hand reflects the new total.](docs/media/board.webp)](docs/media/turn.mp4)

**[Download the roll and payout · MP4, 5 s](https://raw.githubusercontent.com/sambitd07/tidebound/main/docs/media/turn.mp4)** · Seeded four-seat fixture running the game rules and UI in Chrome.

1. The browser submits a roll action. The [Worker](src/worker.template.js) checks the seat and phase, samples both dice, then computes production or enters the discard and robber flow.
2. The Worker writes the room only if its stored revision still matches the revision it read. A conflict sends the action back through validation against fresh state, with up to six attempts.
3. `view(s, id)` returns the caller's hand and private cards, public counts for opponents and offers involving that seat. The draw pile stays on the server.
4. [Dice animation](src/tide-dice.js) uses the committed pair to orient the meshes. [Harvest effects](src/tide-harvest.js) consume the production result. A repeated room refresh cannot award another payout.

**Check the boundary** · [Concurrent actions and private views](tests/multiplayer.cjs) · [Production rules](tests/production.cjs) · [All 36 dice pairs](tests/dice.cjs)

## Rendering one island twice

![The same timber pier from above and at eye level. WebGPU is on the left and Canvas on the right.](docs/media/renderers.webp)

*WebGPU on the left, Canvas on the right. The top row uses the board camera. The bottom row uses the first-person camera. Both paths draw the same planks, supports and boat.*

The [island generator](src/worker.template.js) deduplicates shared hex corners and edges. The resulting graph drives legal placements and mesh construction. Two roads that share an unoccupied vertex can form a curved junction when their owners match.

- **Geometry lifetime.** [`rebuildScene`](src/tide-renderer.js) caches terrain by room, island variant, tiles and ports. A separate key tracks pieces. Moving a robber leaves the landscape buffers intact.
- **Two draw paths.** [`paintGPU` and `paintFlat`](src/tide-renderer.js) consume the same triangle data. WebGPU runs WGSL shaders. The fallback rasterizes triangles into a pixel buffer for Canvas.
- **Collision.** A 512 × 512 height grid (640 × 640 on expanded islands) and separate overhead clearances support walking, stepping and sliding. The [pier mesh](src/tide-scenery.js) and [walking surface](src/tide-renderer.js) use the same ramp profile to bridge tiny gaps between planks.

## Real-time motion

**[Download the full-resolution clip · MP4, 5 s](https://raw.githubusercontent.com/sambitd07/tidebound/main/docs/media/motion.mp4)** · Two independent local sessions connected over a WebRTC data channel.

The [transport](src/tide-realtime.js) sends a 52-byte pose on an unordered channel. The [receiver](src/tide-presence.js) smooths timing differences before rendering. Board spectators get lower-frequency samples through their existing room refresh, so they can see explorers a few seconds behind.

A swing carries an action sequence. The [receiving client](src/tide-combat.js) checks distance, aim and cover. The [ragdoll solver](src/tide-ragdoll.js) advances 19 joints at a fixed 144 Hz simulation step. The visible mesh and first-person camera both read the solved joints. Knockdowns cannot alter the board economy.

**Relay budget.** With all seats directly connected, movement polling stops. With WebRTC unavailable, the [six-client simulation](tests/live-motion.cjs) measures 546 relay requests in a steady minute of continuous movement. This excludes board refreshes, initial negotiation and game actions. [Conditional polls](tests/presence.cjs) send only poses when movement changes but the room revision stays the same.

See [packet layout, timing and failure modes](docs/motion.md). Direct connections can expose network addresses to other explorers.

## Verification

```sh
python scripts/check.py
```

The [test runner](scripts/check.py) builds the Worker and runs the core suites. Coverage includes [500 seeded boards per size](tests/boards.cjs), [room caching](tests/cache.mjs), [motion interpolation](tests/live-motion.cjs), [terrain clearance](tests/props.cjs) and [ragdoll stability](tests/ragdoll.cjs).

For the optional rendering suites, install the test dependencies once. `--gpu` runs both Canvas and WebGPU and requires a compatible adapter.

```sh
npm install --no-save --no-package-lock jsdom@31.3.0 @napi-rs/canvas@1.2.1 webgpu@0.6.2
python scripts/check.py --frontend
python scripts/check.py --gpu
```

[Build and deployment notes](docs/operations.md) · [Capture details](docs/operations.md#capture-notes)
