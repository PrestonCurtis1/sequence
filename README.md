# Sequence online

Four players can join a two-team game from separate devices using an eight-character room code. Players enter a name when creating or joining a room. The Node.js server serves the game and synchronizes moves over WebSockets. Each player receives only their own hand.

## Run locally

1. Install Node.js 20 or newer.
2. From this folder, install the WebSocket dependency and start the server:

   ```sh
   npm install
   npm start
   ```

3. Open `http://localhost:3000`. To play across devices on the same network, open the host computer's LAN address on each device and allow inbound connections on port 3000 in its firewall.

## Host online

Deploy this Node.js app to a service that supports persistent WebSocket connections. Share the deployed HTTPS URL; the browser automatically uses secure WebSockets (`wss`). The server keeps rooms in memory, so restarting or redeploying it ends active games. Rooms empty for three hours are also removed. One player creates a room and shares its eight-character code; three others join.

The server validates turns, card plays, Jacks, dead-card discards, and wins. The draw pile is not recycled; the game ends in a draw if all hands run out before a team makes two sequences. Room state is not persisted between server restarts.
