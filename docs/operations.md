# Local development and deployment

[README](../README.md) / [Build script](../scripts/build.py) / [Local adapter](../scripts/play.mjs) / [Worker](../src/worker.template.js)

## Local runtime

```sh
python scripts/build.py
node scripts/play.mjs
```

The Python build expands the include directives in [tidebound.html](../src/tidebound.html) in document order. It embeds the game and login pages in the Worker and extracts the [audio archive](../src/tidebound-audio.zip) into `dist/catan/audio/`. Edit the source files, rebuild and restart the server after a change. Generated output is ignored by Git.

The development adapter binds to loopback and passes requests to the built Worker. It implements the database binding with in-memory SQLite and serves audio files, including byte ranges, from the build directory.

| Setting | Local behavior |
| --- | --- |
| `PORT` | Defaults to 8788. Use 0 to request a free port. |
| `TIDEBOUND_PASSWORD` | When omitted, the server generates a temporary password and prints it once. |
| Room state | In-memory only. Restarting clears rooms and sessions. |

Use separate browser profiles for different seats. Tabs in the same profile share the session cookie.

The start menu and pregame room show the number of signed-in sessions active across Tidebound in the last minute, including yours. The room seat count is separate. The menu checks every 15 seconds while visible. Inside a room, the client renews its lease on an existing room refresh. Only the total is displayed.

## Room lifetime

The roster grays out a disconnected seat and labels it **Offline** on the next refresh. Every seat has its own 30-second connection window, renewed at most once every 10 seconds by routine foreground polls. A background heartbeat grants 90 seconds. Status changes arrive in the `X-Tide-Offline` response header even on a 304. The bit at each roster index marks an offline seat. Shuffling seats preserves connections by player ID.

The five-minute grace period begins when the last connection window expires, for any number of seats. A single member returning before the deadline keeps the room open. Visible tabs renew the room through standard polling. Hidden tabs send one conditional request per minute while their browser allows background timers. Closing the last tab, leaving for the menu, losing connectivity or suspending all devices lets the timer run out. Rejoin from the same browser before expiry to recover a seat.

The Worker checks the deadline before serving the room, accepting a join or applying an action. Activity timestamps are separate from game revisions. The next request removes an expired room, and creating a new room also clears up to 32 expired records through an index. Existing rooms get a fresh grace period when the database first upgrades.

## Phones and tablets

Rotate a phone to landscape in a room to request fullscreen. If your browser needs a tap, tap the board or the fullscreen button beside Explore. Rotating back to portrait leaves board fullscreen. Explore keeps fullscreen until you return to the board.

The bottom bar follows the current phase. Tap the room code to copy it. **Players** opens the lobby and island settings. During a turn, **Details** shows the roster, offers, supply and history. Tap outside a panel to return to the board.

- Drag to orbit. Pinch to zoom, twist to rotate or slide two fingers to pan. Tap the crosshair to reset.
- Tap a highlighted site to place a piece. Zoom in before selecting closely spaced roads. **Cards** opens the full hand. Tall phones also show a scrollable hand above the controls.
- In **Explore**, move with the left thumb and look with the right. Tap **Sprint** to toggle running. Hold **Crouch** while running to slide. **Back to board** exits Explore even when the browser lacks fullscreen support.

## Interaction reference

| Context | Input |
| --- | --- |
| Strategy camera | Drag to orbit, Shift-drag to pan, wheel to zoom, Home to reset with the board focused. |
| Panels | H toggles the right sidebar. The left Build tab collapses independently. Chat opens at bottom left. |
| Cards | Choose a resource to trade or a playable development card to use it. New development cards become available on a later turn. |
| Robber | Drag to a different tile or select its number. Choose an eligible opponent if prompted and pick a face-down resource. |
| Explore | Enter fullscreen and mouse capture. Use WASD to move, Shift to sprint, C to crouch or slide during a sprint, Space to jump and Escape to exit. |
| Contact | Click or press F to punch. WASD steers during a tumble. The board match continues throughout. |

The effects slider controls movement and combat audio. Leaving Explore stops these sounds. See the [motion protocol](motion.md) for peer connectivity and privacy.

## Cloudflare Pages

1. Build with Python and deploy only `dist/` in Pages advanced mode. Include `_worker.js` and [`_routes.json`](../src/_routes.json).
2. Bind a dedicated D1 database as `GAME_DB`. The Worker initializes its tables.
3. Configure `TIDEBOUND_PASSWORD` for player access and a separate, long random `SESSION_SIGNING_KEY` for server-side session signing. Keep both values out of the repository.
4. Open `/catan` in a fresh browser profile. Check that the login page loads, unauthenticated API access returns 401 and two authenticated sessions can join one room.

## Capture notes

The [media directory](media/) contains viewport-only captures and renderer comparisons from [build b0e7804](https://github.com/sambitd07/tidebound/commit/b0e780442c1b3db477b37bcdbd45883f1feda578).

- The [board still](media/board.webp), [turn recording](media/turn.mp4) and [inline preview](media/turn.webp) use a seeded local fixture with four simulated seats. The fixture supplies a hand and controls the random draw so the roll produces a visible payout.
- [Motion recording](media/motion.mp4) uses two separate Chrome sessions on the loopback server with a connected WebRTC channel. The [inline animation](media/motion.webp) is a reduced-resolution copy. The recording demonstrates behavior on one machine and provides no wide-area latency measurement.
- [Renderer comparison](media/renderers.webp) pairs native WebGPU and Canvas captures of the same port. It exercises two camera projections with identical geometry.

The MP4 files are silent H.264 video at 1280 × 800. Capture frame rates are independent of the simulation step.
