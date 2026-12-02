# Sequence online

Players can join a two- or three-team game from separate devices using an eight-character room code or browse public rooms that are waiting for players. The room creator chooses two to four players per team and can enable a turn countdown; any seated player can add AI players while the room is waiting. A player who runs out of time has their turn skipped. Two-team games require two sequences to win, while three-team games require one. Players enter a name when creating or joining a room. The Node.js server serves the game and synchronizes moves over WebSockets. Each player receives only their own hand.

## Run locally

1. Install Node.js 20 or newer.
2. From this folder, install the WebSocket dependency and start the server:

   ```sh
   npm install
   npm start
   ```

3. Open `http://localhost:3000`. To play across devices on the same network, open the host computer's LAN address on each device and allow inbound connections on port 3000 in its firewall.

## Host online

Deploy this Node.js app to a service that supports persistent WebSocket connections. Share the deployed HTTPS URL; the browser automatically uses secure WebSockets (`wss`). The server keeps rooms in memory, so restarting or redeploying it ends active games. Rooms empty for three hours are also removed. One player creates a private room and shares its eight-character code, or marks it public so others can find it in the lobby; players can join until the room is full. Waiting players can add AI players to open seats or leave the room. When a game ends, players can start another game with the same room and roster.

The server validates room settings, turns, card plays, Jacks, dead-card discards, and wins. The draw pile is not recycled; the game ends in a draw if all hands run out before a team reaches its sequence target. Room state is not persisted between server restarts.

Players can adjust card font size, chip size, and light or dark appearance from Preferences. These choices are saved in the browser's local storage.

Rooms can include up to five AI players. They occupy seats in the selected room; the game starts when all seats are filled, and AI players take their turns automatically.

To spectate a full AI-only round, choose “Watch a full AI-only round” in the room settings. All seats are filled with AI players, and the viewer can watch without receiving a private hand.

The board follows a fixed clockwise spiral from its outer edge to the center. Card suits cycle Spades, Diamonds, Clubs, Hearts, with ranks descending from Ace to 2; the cycle repeats twice around the four free corners.
