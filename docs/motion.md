# Explorer motion protocol

[README](../README.md) / [Transport](../src/tide-realtime.js) / [Playback](../src/tide-presence.js) / [Room endpoint](../src/worker.template.js)

An explorer publishes a compact pose. Each observer reconstructs the skeleton and runs its own local physics. This keeps the message size independent of the joint count. It also means two observers can see slightly different limb positions during a fall.

## Connection lifecycle

1. The browser starts a session when it enters Explore. The authenticated room endpoint exchanges recent poses and targeted WebRTC offers and answers.
2. The lower seat index initiates each pair. A connection key ties the answer to the right offer. The client uses Cloudflare STUN for discovery and requests a data channel named `tide-pose-v1` with `ordered: false` and `maxRetransmits: 0`.
3. The browser samples movement on a 33 ms timer. It suppresses identical poses for up to 400 ms and skips sends when a channel already has more than 1,600 bytes buffered. These are scheduler settings. Actual delivery varies with browser load and the network.
4. A solo explorer, or one with a live direct channel to every other seat, can skip movement HTTP requests. Normal turn synchronization continues.
5. Leaving Explore clears the timer, cancels an outstanding request, closes the peer connections and drops local tracks. A best-effort leave message clears the relay entry. The server filters out samples older than five seconds.

**Privacy.** A direct link can expose network addresses to other explorers. These connections carry data only. The game does not request microphone or camera access. The relay fallback sends batches through the game API.

## Binary data channel

The encoder uses big-endian `DataView` operations. Offsets are in bytes. Divide a signed integer by its scale to recover the transmitted value.

| Offset | Representation | Field | Scale |
| ---: | --- | --- | ---: |
| 0 | uint32 | Magic `0x54420100` with grounded flag in bit 0 | 1 |
| 4 | uint32 | Increasing sequence | 1 |
| 8 | float64 | Sender clock in milliseconds | 1 |
| 16 | 3 × int16 | Foot position x, y, z | 2,000 |
| 22 | int16 | Heading in radians | 5,000 |
| 24 | int16 | Pitch in radians | 10,000 |
| 26 | 4 × int16 | Gait, sprint, slide, jump height | 10,000 |
| 34 | int16 | Stride phase | 5,000 |
| 36 | 2 × int16 | Forward and lateral movement | 10,000 |
| 40 | 4 × int16 | Punch progress, fall progress, hit x, hit z | 10,000 |
| 48 | uint32 | Swing sequence | 1 |

The decoder accepts **52 bytes** or the older 40-byte prefix. Missing action fields default to zero. It rejects out-of-range components, malformed packets and non-increasing sequence numbers or timestamps. New packets carry complete poses, so losing one packet does not invalidate the next.

## Timing and fallback

| Path | Timing policy | Trade-off |
| --- | --- | --- |
| Direct | The playback buffer starts at 64 ms and adapts to variation in arrival intervals. | A small delay absorbs jitter. Horizontal extrapolation is capped at 45 ms for qualifying gaps. |
| Relay | A direct stream goes stale after 950 ms without a frame. Active relay polling targets 160 ms initially and slows after 10 seconds to 110 ms per seat, with a minimum interval of 300 ms. | Up to 10 samples travel together. Relay playback buffers an extra 30 ms beyond this interval. |
| Board spectator | The viewer requests `presence=1` on its existing room GET. When only passive seats need relay snapshots, the explorer generally publishes every 1.6 seconds after discovery. | Lower request volume costs freshness. A movement suffix in the ETag allows a changed pose to arrive without incrementing the game revision. |

Conditional requests from the game opt in with `X-Tide-Poll: compact`. When the room revision matches, D1 returns seat IDs instead of the saved room. The Worker checks membership and returns either a 304 or just the updated poses. A changed revision still sends a full private view. Signaling sends at most three descriptions per request, leaving extra peers queued for the next batch.

The combat receiver checks a swing against its own position, direction, reach and obstacles. An explorer controls its own reported pose, so these checks are suitable for a cosmetic interaction. They do not establish competitive hit authority. The Worker remains responsible for inventory, scoring and turn order.

## Reproduce the checks

Run from the repository root after building.

```sh
node tests/realtime.cjs
node tests/live-motion.cjs
node tests/presence.cjs
node tests/signaling.cjs
node tests/combat.cjs
node tests/ragdoll.cjs
```

For a live check, join a room from two browser profiles and enter Explore in both. Inspect the Network panel for `presence` POSTs after the direct channel opens. With both seats connected, these should go quiet. Return one seat to the board. Its ordinary room GETs now carry explorer samples, and the remaining explorer resumes low-rate publishing. The board viewer should hear no first-person effects.
