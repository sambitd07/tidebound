# Tidebound

A multiplayer island game for 2-4 players. Build settlements, trade resources and connect towns on a 3D board. Switch to Explore to walk through the same island as daylight and weather change.

## Play locally

Use Python 3.11+ and Node.js 24. No package installation is required for local play.

~~~sh
python scripts/build.py
node scripts/play.mjs
~~~

Open [localhost:8788/catan](http://localhost:8788/catan) in desktop Chrome and enter the temporary password printed by the server. Create a room, then join with its code from another browser profile or a private window. Each player needs a separate cookie session.

The development server listens on loopback and keeps rooms in memory. Stopping it clears the rooms. Set PORT to change the port or TIDEBOUND_PASSWORD to use your own local password. Rebuild and restart after source changes.

Press H to collapse or reopen the right sidebar. The Build tab on the left folds separately. Open Chat at bottom left to message the room. The latest 40 messages are visible to everyone in that room.

Your hand shows a stack for each resource or development card you hold. Select a resource to trade or a playable development card to use it. Newly drawn cards become playable next turn.

After moving the robber, choose an eligible opponent if prompted, then pick one face-down resource card from their shuffled hand.

## Explore

Choose **Explore** to enter fullscreen. Move with WASD, look with the mouse, hold Shift to sprint and hold C to crouch. Press C during a sprint to slide, then keep holding C to stay crouched. Press Space to jump, including mid-slide. Slide under low branches and step over small rocks. Left-click with the mouse captured or press F to punch. A hit launches the other explorer. Use WASD while tumbling to steer in midair and wriggle on landing until you get back up. This has no effect on cards or turns. Escape returns to the board. Board viewers see explorers as small figures with colored markers. Their movement updates with the room refresh, so it can trail the live first-person view by a few seconds. Footsteps, jumps, slides and combat effects only play in Explore and follow the Effects slider. Players in Explore share movement and display their names to others exploring the same room. Direct WebRTC connections can reveal network addresses to other explorers. The game uses Cloudflare STUN for connection discovery and falls back to the room server if a direct connection fails. No camera or microphone is requested. Leaving Explore removes your character. Disconnected characters expire after a few seconds. Use **Guide** for the board rules.

## Tests

Run `python scripts/check.py` to rebuild and run the core suites. For optional rendering tests, install the test dependencies and run either command below. The GPU option includes the Canvas tests and requires a compatible graphics adapter.

~~~sh
npm install --no-save --no-package-lock jsdom@31.3.0 @napi-rs/canvas@1.2.1 webgpu@0.6.2
python scripts/check.py --frontend
python scripts/check.py --gpu
~~~

## Host a game

Build with Python as above and deploy only the generated dist directory to Cloudflare Pages in advanced mode. Bind a dedicated D1 database as GAME_DB and set two independent secrets, TIDEBOUND_PASSWORD for players and a long random SESSION_SIGNING_KEY for the server. The Worker initializes its tables. Keep both secrets outside the repository.

The root redirects to /catan. The Worker serves the interface, API and audio under that path. The build inlines the modules referenced by src/tidebound.html and unpacks src/tidebound-audio.zip. Edit the files under src and rebuild to change the game.
