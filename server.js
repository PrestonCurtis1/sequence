import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import {
  addPlayer,
  createGame,
  discardDeadCard,
  getClientState,
  playCard,
  skipTurn,
} from "./game.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const ROOM_CODE_LENGTH = 8;
const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_EXPIRY_MS = 3 * 60 * 60 * 1000;
const STATIC_FILES = new Set(["/index.html", "/style.css", "/script.js"]);
const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const rooms = new Map();

function createRoomCode() {
  let code;
  do {
    code = Array.from(
      { length: ROOM_CODE_LENGTH },
      () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)],
    ).join("");
  } while (rooms.has(code));
  return code;
}

function createPlayerToken() {
  return randomBytes(32).toString("base64url");
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function sendResponse(socket, id, result) {
  if (!id) return;
  if (result.error) {
    send(socket, { type: "response", id, ok: false, error: result.error });
  } else {
    send(socket, { type: "response", id, ok: true, data: result.data });
  }
}

function broadcastRoom(room) {
  updateTurnTimer(room);
  room.lastActivity = Date.now();
  for (let seat = 0; seat < room.connections.length; seat += 1) {
    const socket = room.connections[seat];
    if (socket?.readyState === WebSocket.OPEN) {
      send(socket, {
        type: "state",
        roomCode: room.code,
        state: {
          ...getClientState(room.game, seat),
          turnDeadline: room.turnDeadline,
          skippedSeat: room.skippedSeat,
        },
      });
    }
  }
  room.skippedSeat = null;
}

function updateTurnTimer(room) {
  const { game } = room;
  if (game.status !== "playing" || game.countdownSeconds === 0) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.timedSeat = null;
    room.turnDeadline = null;
    return;
  }
  if (room.turnTimer && room.timedSeat === game.currentPlayer) return;

  clearTimeout(room.turnTimer);
  const seat = game.currentPlayer;
  room.timedSeat = seat;
  room.turnDeadline = Date.now() + game.countdownSeconds * 1000;
  room.turnTimer = setTimeout(() => {
    if (rooms.get(room.code) !== room || game.currentPlayer !== seat) return;
    room.turnTimer = null;
    room.timedSeat = null;
    room.turnDeadline = null;
    if (skipTurn(game)) {
      room.skippedSeat = seat;
      broadcastRoom(room);
    }
  }, game.countdownSeconds * 1000);
  room.turnTimer.unref();
}

function attachPlayer(socket, room, seat) {
  const previousSocket = room.connections[seat];
  if (previousSocket && previousSocket !== socket) {
    previousSocket.roomCode = null;
    previousSocket.seat = null;
    previousSocket.close(4001, "This player reconnected elsewhere.");
  }

  socket.roomCode = room.code;
  socket.seat = seat;
  room.connections[seat] = socket;
  room.game.players[seat].connected = true;
  room.lastActivity = Date.now();
}

function getRoomForSocket(socket) {
  const room = rooms.get(socket.roomCode);
  if (!room || room.connections[socket.seat] !== socket) {
    throw new Error("Join a room before playing.");
  }
  return room;
}

function normalizePlayerName(input) {
  const name = typeof input === "string" ? input.trim() : "";
  if (
    !name ||
    Array.from(name).length > 20 ||
    /[\u0000-\u001f\u007f]/.test(name)
  ) {
    throw new Error("Enter a name between 1 and 20 characters.");
  }
  return name;
}

function normalizeRoomSettings(input) {
  const { teamCount, playersPerTeam, countdownEnabled, countdownSeconds } = input || {};
  if (![2, 3].includes(teamCount) || ![2, 3, 4].includes(playersPerTeam)) {
    throw new Error("Choose two or three teams and two, three, or four players per team.");
  }
  if (typeof countdownEnabled !== "boolean") {
    throw new Error("Choose whether to enable the turn countdown.");
  }
  if (
    countdownEnabled &&
    ![15, 30, 45, 60, 90, 120].includes(countdownSeconds)
  ) {
    throw new Error("Choose a countdown length between 15 and 120 seconds.");
  }
  return {
    teamCount,
    playersPerTeam,
    countdownSeconds: countdownEnabled ? countdownSeconds : 0,
  };
}

function createRoom(socket, nameInput, settingsInput) {
  if (socket.roomCode) throw new Error("Leave your current room first.");
  const name = normalizePlayerName(nameInput);
  const settings = normalizeRoomSettings(settingsInput);
  const code = createRoomCode();
  const game = createGame(settings);
  const seat = addPlayer(game, name);
  const token = createPlayerToken();
  const room = {
    code,
    game,
    tokens: Array(game.playerCount).fill(null),
    connections: Array(game.playerCount).fill(null),
    lastActivity: Date.now(),
    turnTimer: null,
    timedSeat: null,
    turnDeadline: null,
    skippedSeat: null,
  };
  room.tokens[seat] = token;
  rooms.set(code, room);
  attachPlayer(socket, room, seat);
  return { data: { roomCode: code, playerToken: token, seat }, room };
}

function joinRoom(socket, codeInput, nameInput) {
  if (socket.roomCode) throw new Error("Leave your current room first.");
  const code = String(codeInput || "").trim().toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH || !/^[A-Z0-9]+$/.test(code)) {
    throw new Error("Enter a valid eight-character room code.");
  }
  const name = normalizePlayerName(nameInput);
  const room = rooms.get(code);
  if (!room) throw new Error("That room code was not found.");

  const seat = addPlayer(room.game, name);
  const token = createPlayerToken();
  room.tokens[seat] = token;
  attachPlayer(socket, room, seat);
  return { data: { roomCode: code, playerToken: token, seat }, room };
}

function resumeRoom(socket, codeInput, tokenInput) {
  if (socket.roomCode) throw new Error("Leave your current room first.");
  const code = String(codeInput || "").trim().toUpperCase();
  const token = String(tokenInput || "");
  const room = rooms.get(code);
  if (!room) throw new Error("That room is no longer available.");
  const seat = room.tokens.indexOf(token);
  if (seat < 0 || !token) throw new Error("This player session could not be verified.");

  attachPlayer(socket, room, seat);
  return { data: { roomCode: code, playerToken: token, seat }, room };
}

function leaveRoom(socket) {
  if (!socket.roomCode) return { data: {} };
  const room = getRoomForSocket(socket);
  const seat = socket.seat;
  room.connections[seat] = null;
  room.game.players[seat].connected = false;
  socket.roomCode = null;
  socket.seat = null;
  return { data: {}, room };
}

function performMove(socket, request) {
  const room = getRoomForSocket(socket);
  playCard(
    room.game,
    socket.seat,
    Number(request.cardId),
    Number(request.row),
    Number(request.col),
  );
  room.skippedSeat = null;
  return { data: {}, room };
}

function performDiscard(socket, request) {
  const room = getRoomForSocket(socket);
  discardDeadCard(room.game, socket.seat, Number(request.cardId));
  room.skippedSeat = null;
  return { data: {}, room };
}

function handleRequest(socket, request) {
  switch (request.type) {
    case "createRoom":
      return createRoom(socket, request.name, request.settings);
    case "joinRoom":
      return joinRoom(socket, request.roomCode, request.name);
    case "resumeRoom":
      return resumeRoom(socket, request.roomCode, request.playerToken);
    case "leaveRoom":
      return leaveRoom(socket);
    case "playCard":
      return performMove(socket, request);
    case "discardDeadCard":
      return performDiscard(socket, request);
    default:
      throw new Error("Unknown request.");
  }
}

function onMessage(socket, rawMessage) {
  let request;
  try {
    request = JSON.parse(rawMessage.toString());
  } catch {
    send(socket, { type: "error", error: "The server received an invalid message." });
    return;
  }

  if (!request || typeof request !== "object" || typeof request.type !== "string") {
    send(socket, { type: "error", error: "The server received an invalid message." });
    return;
  }

  try {
    const result = handleRequest(socket, request);
    sendResponse(socket, request.id, result);
    if (result.room) broadcastRoom(result.room);
  } catch (error) {
    sendResponse(socket, request.id, { error: error.message });
  }
}

const httpServer = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }

  let pathname;
  try {
    pathname = new URL(request.url, "http://localhost").pathname;
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return;
  }
  if (pathname === "/") pathname = "/index.html";
  if (!STATIC_FILES.has(pathname)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  try {
    const body = await readFile(resolve(ROOT, `.${pathname}`));
    response.writeHead(200, {
      "Cache-Control": "no-cache",
      "Content-Type": CONTENT_TYPES[extname(pathname)],
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error("Could not serve static file:", error);
    response.writeHead(500);
    response.end("Could not load the game.");
  }
});

const webSocketServer = new WebSocketServer({
  noServer: true,
  maxPayload: 8 * 1024,
  perMessageDeflate: false,
});

httpServer.on("upgrade", (request, socket, head) => {
  let origin;
  let pathname;
  try {
    origin = request.headers.origin ? new URL(request.headers.origin) : null;
    pathname = new URL(request.url, "http://localhost").pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (
    pathname !== "/" ||
    (origin && origin.host !== request.headers.host)
  ) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }

  webSocketServer.handleUpgrade(request, socket, head, (client) => {
    webSocketServer.emit("connection", client, request);
  });
});

webSocketServer.on("connection", (socket) => {
  socket.on("message", (message) => onMessage(socket, message));
  socket.on("close", () => {
    const room = rooms.get(socket.roomCode);
    if (!room || room.connections[socket.seat] !== socket) return;
    room.connections[socket.seat] = null;
    room.game.players[socket.seat].connected = false;
    broadcastRoom(room);
  });
  socket.on("error", (error) => {
    console.error("WebSocket connection error:", error.message);
  });
});

setInterval(() => {
  const cutoff = Date.now() - ROOM_EXPIRY_MS;
  for (const [code, room] of rooms) {
    if (room.lastActivity < cutoff && room.connections.every((socket) => !socket)) {
      rooms.delete(code);
    }
  }
}, 10 * 60 * 1000).unref();

const port = Number(process.env.PORT) || 3000;
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Sequence server listening on port ${port}`);
});
