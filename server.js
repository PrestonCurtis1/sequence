import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import {
  addPlayer,
  addAiPlayer,
  chooseAiAction,
  createGame,
  discardDeadCard,
  getClientState,
  playCard,
  replacePlayerWithAi,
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

function getPublicRooms() {
  return Array.from(rooms.values())
    .filter((room) => room.isPublic && room.game.status === "waiting")
    .map((room) => ({
      roomCode: room.code,
      playerCount: room.game.players.filter(Boolean).length,
      maxPlayers: room.game.playerCount,
    }));
}

function broadcastPublicRooms() {
  const message = { type: "publicRooms", rooms: getPublicRooms() };
  for (const socket of webSocketServer.clients) send(socket, message);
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
          rematchReady: room.rematchReady,
          turnDeadline: room.turnDeadline,
          skippedSeat: room.skippedSeat,
        },
      });
    }
  }
  for (const socket of room.spectators.values()) {
    if (socket?.readyState === WebSocket.OPEN) {
      send(socket, {
        type: "state",
        roomCode: room.code,
        state: {
          ...getClientState(room.game, null),
          rematchReady: room.rematchReady,
          turnDeadline: room.turnDeadline,
          skippedSeat: room.skippedSeat,
        },
      });
    }
  }
  room.skippedSeat = null;
  scheduleAiTurn(room);
  broadcastPublicRooms();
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
  socket.isSpectator = false;
  socket.spectatorToken = null;
  room.connections[seat] = socket;
  room.game.players[seat].connected = true;
  room.lastActivity = Date.now();
}

function attachSpectator(socket, room, token) {
  const previousSocket = room.spectators.get(token);
  if (previousSocket && previousSocket !== socket) {
    previousSocket.roomCode = null;
    previousSocket.spectatorToken = null;
    previousSocket.isSpectator = false;
    previousSocket.close(4001, "This spectator reconnected elsewhere.");
  }

  socket.roomCode = room.code;
  socket.seat = null;
  socket.isSpectator = true;
  socket.spectatorToken = token;
  room.spectators.set(token, socket);
  room.lastActivity = Date.now();
}

function getRoomForSocket(socket) {
  if (socket.isSpectator) throw new Error("Spectators cannot take player actions.");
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
  const {
    teamCount,
    playersPerTeam,
    aiPlayerCount = 0,
    spectator = false,
    isPublic = false,
    countdownEnabled,
    countdownSeconds,
  } = input || {};
  if (![2, 3].includes(teamCount) || ![2, 3, 4].includes(playersPerTeam)) {
    throw new Error("Choose two or three teams and two, three, or four players per team.");
  }
  if (typeof spectator !== "boolean") {
    throw new Error("Choose whether you are playing or spectating.");
  }
  if (typeof isPublic !== "boolean") {
    throw new Error("Choose whether the room is public.");
  }
  const playerCapacity = teamCount * playersPerTeam;
  if (
    !Number.isInteger(aiPlayerCount) ||
    aiPlayerCount < 0 ||
    (spectator
      ? aiPlayerCount !== playerCapacity
      : aiPlayerCount > 5 || aiPlayerCount >= playerCapacity)
  ) {
    throw new Error("Choose a valid number of AI players for the room.");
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
    aiPlayerCount,
    spectator,
    isPublic,
    countdownSeconds: countdownEnabled ? countdownSeconds : 0,
  };
}

function createRoom(socket, nameInput, settingsInput) {
  if (socket.roomCode) throw new Error("Leave your current room first.");
  const name = normalizePlayerName(nameInput);
  const settings = normalizeRoomSettings(settingsInput);
  const code = createRoomCode();
  const game = createGame(settings);
  const seat = settings.spectator ? null : addPlayer(game, name);
  for (let index = 0; index < settings.aiPlayerCount; index += 1) {
    addAiPlayer(game);
  }
  const token = createPlayerToken();
  const room = {
    code,
    game,
    isPublic: settings.isPublic,
    rematchReady: game.players.map((player) => Boolean(player?.isAi)),
    tokens: Array(game.playerCount).fill(null),
    connections: Array(game.playerCount).fill(null),
    lastActivity: Date.now(),
    turnTimer: null,
    timedSeat: null,
    turnDeadline: null,
    skippedSeat: null,
    aiTurnTimer: null,
    spectators: new Map(),
    spectatorTokens: new Set(),
  };
  rooms.set(code, room);
  if (settings.spectator) {
    room.spectatorTokens.add(token);
    attachSpectator(socket, room, token);
  } else {
    room.tokens[seat] = token;
    attachPlayer(socket, room, seat);
  }
  return {
    data: { roomCode: code, playerToken: token, seat, spectator: settings.spectator },
    room,
  };
}

function scheduleAiTurn(room) {
  const seat = room.game.currentPlayer;
  if (
    room.game.status !== "playing" ||
    !room.game.players[seat]?.isAi ||
    room.aiTurnTimer
  ) {
    return;
  }

  room.aiTurnTimer = setTimeout(() => {
    room.aiTurnTimer = null;
    if (
      rooms.get(room.code) !== room ||
      room.game.status !== "playing" ||
      room.game.currentPlayer !== seat ||
      !room.game.players[seat]?.isAi
    ) {
      return;
    }

    const action = chooseAiAction(room.game);
    if (action.type === "playCard") {
      playCard(room.game, seat, action.cardId, action.row, action.col);
    } else if (action.type === "discardDeadCard") {
      discardDeadCard(room.game, seat, action.cardId);
    } else {
      skipTurn(room.game);
    }
    broadcastRoom(room);
  }, 450);
  room.aiTurnTimer.unref();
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
  room.rematchReady[seat] = false;
  attachPlayer(socket, room, seat);
  return { data: { roomCode: code, playerToken: token, seat }, room };
}

function addAiToRoom(socket) {
  const room = getRoomForSocket(socket);
  if (room.game.status !== "waiting") {
    throw new Error("AI players can only be added while the room is waiting.");
  }
  if (room.game.players.filter((player) => player?.isAi).length >= 5) {
    throw new Error("A room can have no more than five AI players.");
  }
  const seat = addAiPlayer(room.game);
  room.rematchReady[seat] = true;
  return { data: {}, room };
}

function startNewGame(room) {
  const previousGame = room.game;
  const game = createGame({
    teamCount: previousGame.teamCount,
    playersPerTeam: previousGame.playersPerTeam,
    countdownSeconds: previousGame.countdownSeconds,
  });
  for (const player of previousGame.players) {
    if (player.isAi) addAiPlayer(game);
    else addPlayer(game, player.name);
  }
  game.players.forEach((player, seat) => {
    player.connected = Boolean(room.connections[seat]);
  });
  room.game = game;
  room.rematchReady = game.players.map((player) => Boolean(player.isAi));
  room.turnDeadline = null;
  room.skippedSeat = null;
}

function maybeStartNewGame(room) {
  if (
    room.game.status === "finished" &&
    room.game.players.every(
      (player, seat) => player.isAi || room.rematchReady[seat],
    )
  ) {
    startNewGame(room);
  }
}

function readyForRematch(socket) {
  const room = getRoomForSocket(socket);
  if (room.game.status !== "finished") {
    throw new Error("Play again is available after the game is finished.");
  }
  room.rematchReady[socket.seat] = true;
  maybeStartNewGame(room);
  return { data: {}, room };
}

function resumeRoom(socket, codeInput, tokenInput) {
  if (socket.roomCode) throw new Error("Leave your current room first.");
  const code = String(codeInput || "").trim().toUpperCase();
  const token = String(tokenInput || "");
  const room = rooms.get(code);
  if (!room) throw new Error("That room is no longer available.");
  const seat = room.tokens.indexOf(token);
  if (!token) throw new Error("This player session could not be verified.");
  if (seat < 0) {
    if (!room.spectatorTokens.has(token)) {
      throw new Error("This player session could not be verified.");
    }
    attachSpectator(socket, room, token);
    return { data: { roomCode: code, playerToken: token, seat: null, spectator: true }, room };
  }

  attachPlayer(socket, room, seat);
  return { data: { roomCode: code, playerToken: token, seat }, room };
}

function leaveRoom(socket) {
  if (!socket.roomCode) return { data: {} };
  if (socket.isSpectator) {
    const room = rooms.get(socket.roomCode);
    const token = socket.spectatorToken;
    if (!room || room.spectators.get(token) !== socket) {
      throw new Error("Join a room before leaving.");
    }
    room.spectators.delete(token);
    room.spectatorTokens.delete(token);
    socket.roomCode = null;
    socket.seat = null;
    socket.spectatorToken = null;
    socket.isSpectator = false;
    return { data: {}, room };
  }
  const room = getRoomForSocket(socket);
  const seat = socket.seat;
  room.connections[seat] = null;
  room.tokens[seat] = null;
  replacePlayerWithAi(room.game, seat);
  room.rematchReady[seat] = true;
  socket.roomCode = null;
  socket.seat = null;
  maybeStartNewGame(room);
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
    case "listPublicRooms":
      return { data: { rooms: getPublicRooms() } };
    case "addAiPlayer":
      return addAiToRoom(socket);
    case "readyForRematch":
      return readyForRematch(socket);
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
  send(socket, { type: "publicRooms", rooms: getPublicRooms() });
  socket.on("close", () => {
    const room = rooms.get(socket.roomCode);
    if (!room) return;
    if (socket.isSpectator) {
      if (room.spectators.get(socket.spectatorToken) === socket) {
        room.spectators.set(socket.spectatorToken, null);
      }
      return;
    }
    if (room.connections[socket.seat] !== socket) return;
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
    if (
      room.lastActivity < cutoff &&
      room.connections.every((socket) => !socket) &&
      Array.from(room.spectators.values()).every((socket) => !socket)
    ) {
      rooms.delete(code);
    }
  }
}, 10 * 60 * 1000).unref();

const port = Number(process.env.PORT) || 3000;
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Sequence server listening on port ${port}`);
});
