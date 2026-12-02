"use strict";

const BOARD_SIZE = 10;
const ROOM_STORAGE_KEY = "sequence-online-player";
const PREFERENCES_STORAGE_KEY = "sequence-online-preferences";
const DEFAULT_PREFERENCES = {
  cardFontSize: "medium",
  chipSize: "medium",
  theme: "light",
};
const CARD_FONT_SIZES = {
  small: "15px",
  medium: "19px",
  large: "23px",
};
const BOARD_CARD_FONT_SIZES = {
  small: "8px",
  medium: "12px",
  large: "16px",
};
const TEAMS = [
  { name: "Team A", chip: "A", color: "player-one" },
  { name: "Team B", chip: "B", color: "player-two" },
  { name: "Team C", chip: "C", color: "player-three" },
];
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

const boardElement = document.querySelector("#board");
const handElement = document.querySelector("#hand");
const gameLayout = document.querySelector(".game-layout");
const footer = document.querySelector(".footer");
const modalBackdrop = document.querySelector("#modal-backdrop");
const preferencesBackdrop = document.querySelector("#preferences-backdrop");
const cardFontSizeInput = document.querySelector("#card-font-size-input");
const chipSizeInput = document.querySelector("#chip-size-input");
const themeInput = document.querySelector("#theme-input");
const preferenceStatus = document.querySelector("#preference-status");
const preferencesButton = document.querySelector("#preferences-button");
const lobbyPreferencesButton = document.querySelector("#lobby-preferences-button");
const preferencesDoneButton = document.querySelector("#preferences-done-button");
const modalEyebrow = document.querySelector("#modal-eyebrow");
const modalTitle = document.querySelector("#modal-title");
const modalCopy = document.querySelector("#modal-copy");
const modalButton = document.querySelector("#modal-button");
const noticeActions = document.querySelector("#notice-actions");
const lobbyActions = document.querySelector("#lobby-actions");
const publicRoomsPanel = document.querySelector("#public-rooms-panel");
const publicRoomList = document.querySelector("#public-room-list");
const roomSettings = document.querySelector("#room-settings");
const roomCodeCard = document.querySelector("#room-code-card");
const roomCodeValue = document.querySelector("#room-code-value");
const roomWaitMessage = document.querySelector("#room-wait-message");
const roomPlayerList = document.querySelector("#room-player-list");
const lobbyError = document.querySelector("#lobby-error");
const createRoomButton = document.querySelector("#create-room-button");
const publicRoomsButton = document.querySelector("#public-rooms-button");
const refreshPublicRoomsButton = document.querySelector("#refresh-public-rooms-button");
const publicRoomsBackButton = document.querySelector("#public-rooms-back-button");
const confirmCreateRoomButton = document.querySelector("#confirm-create-room-button");
const watchAiRoundButton = document.querySelector("#watch-ai-round-button");
const addAiPlayerButton = document.querySelector("#add-ai-player-button");
const waitingLeaveRoomButton = document.querySelector("#waiting-leave-room-button");
const playAgainButton = document.querySelector("#play-again-button");
const teamCountInput = document.querySelector("#team-count-input");
const playersPerTeamInput = document.querySelector("#players-per-team-input");
const aiPlayerCountInput = document.querySelector("#ai-player-count-input");
const countdownEnabledInput = document.querySelector("#countdown-enabled-input");
const countdownSecondsInput = document.querySelector("#countdown-seconds-input");
const publicRoomInput = document.querySelector("#public-room-input");
const settingsBackButton = document.querySelector("#settings-back-button");
const joinRoomForm = document.querySelector("#join-room-form");
const playerNameInput = document.querySelector("#player-name-input");
const roomCodeInput = document.querySelector("#room-code-input");
const copyCodeButton = document.querySelector("#copy-code-button");
const newGameButton = document.querySelector("#new-game-button");
const roomIndicator = document.querySelector("#room-indicator");
const discardButton = document.querySelector("#discard-button");
const teamLegend = document.querySelector("#team-legend");
const turnTimer = document.querySelector("#turn-timer");
const gameSubtitle = document.querySelector("#game-subtitle");
const footerSettings = document.querySelector("#footer-settings");
const rulesCopy = document.querySelector("#rules-copy");
const turnNote = document.querySelector("#turn-note");

let socket;
let socketConnected = false;
let reconnectTimer;
let requestId = 0;
let roomCode;
let playerToken;
let playerSeat;
let gameState;
let selectedCardId = null;
let pendingAction = false;
let modalAction;
let copyButtonResetTimer;
let preferenceStorageAvailable = true;
let preferences = loadPreferences();
let preferencesOpener;
const pendingRequests = new Map();

function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return { ...DEFAULT_PREFERENCES };
    return {
      cardFontSize: Object.hasOwn(CARD_FONT_SIZES, saved.cardFontSize)
        ? saved.cardFontSize
        : DEFAULT_PREFERENCES.cardFontSize,
      chipSize: ["small", "medium", "large"].includes(saved.chipSize)
        ? saved.chipSize
        : DEFAULT_PREFERENCES.chipSize,
      theme: ["light", "dark"].includes(saved.theme)
        ? saved.theme
        : DEFAULT_PREFERENCES.theme,
    };
  } catch {
    preferenceStorageAvailable = false;
    return { ...DEFAULT_PREFERENCES };
  }
}

function updateAiPlayerOptions() {
  const capacity =
    Number(teamCountInput.value) * Number(playersPerTeamInput.value);
  const maxAiPlayers = Math.min(5, capacity - 1);
  for (const option of aiPlayerCountInput.options) {
    option.disabled = Number(option.value) > maxAiPlayers;
  }
  if (Number(aiPlayerCountInput.value) > maxAiPlayers) {
    aiPlayerCountInput.value = String(maxAiPlayers);
  }
}

function applyPreferences() {
  document.documentElement.style.setProperty(
    "--card-font-size",
    CARD_FONT_SIZES[preferences.cardFontSize],
  );
  document.documentElement.style.setProperty(
    "--board-card-font-size",
    BOARD_CARD_FONT_SIZES[preferences.cardFontSize],
  );
  document.body.dataset.chipSize = preferences.chipSize;
  document.body.dataset.theme = preferences.theme;
}

function savePreferences() {
  preferences = {
    cardFontSize: cardFontSizeInput.value,
    chipSize: chipSizeInput.value,
    theme: themeInput.value,
  };
  applyPreferences();
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    preferenceStorageAvailable = true;
    preferenceStatus.textContent = "Preferences saved on this device.";
  } catch {
    preferenceStorageAvailable = false;
    preferenceStatus.textContent = "Could not save preferences in this browser.";
  }
}

function openPreferences(event) {
  preferencesOpener = event.currentTarget;
  modalBackdrop.setAttribute("aria-hidden", "true");
  preferenceStatus.textContent = preferenceStorageAvailable
    ? "Changes save automatically on this device."
    : "Browser storage is unavailable; changes may not persist.";
  preferencesBackdrop.hidden = false;
  cardFontSizeInput.focus();
}

function closePreferences() {
  preferencesBackdrop.hidden = true;
  modalBackdrop.removeAttribute("aria-hidden");
  preferencesOpener?.focus();
}

function cardKey(card) {
  return `${card.rank}${card.suit}`;
}

function getCell(row, col) {
  return gameState.board[row * BOARD_SIZE + col];
}

function getCompletedLines(team) {
  const lines = [];
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      for (const [dr, dc] of DIRECTIONS) {
        const endRow = row + dr * 4;
        const endCol = col + dc * 4;
        if (
          endRow < 0 ||
          endRow >= BOARD_SIZE ||
          endCol < 0 ||
          endCol >= BOARD_SIZE
        ) {
          continue;
        }

        const line = [];
        for (let step = 0; step < 5; step += 1) {
          const cell = getCell(row + dr * step, col + dc * step);
          if (!cell.free && cell.owner !== team) break;
          line.push(`${cell.row},${cell.col}`);
        }
        if (line.length === 5) lines.push(line);
      }
    }
  }
  return lines;
}

function getSequenceCount(team) {
  const lines = getCompletedLines(team);
  for (let first = 0; first < lines.length; first += 1) {
    for (let second = first + 1; second < lines.length; second += 1) {
      const overlap = lines[first].filter((cell) => lines[second].includes(cell)).length;
      if (overlap <= 1) return 2;
    }
  }
  return lines.length > 0 ? 1 : 0;
}

function isInCompletedSequence(cell, team) {
  const key = `${cell.row},${cell.col}`;
  return getCompletedLines(team).some((line) => line.includes(key));
}

function isTwoEyedJack(card) {
  return card.rank === "J" && (card.suit === "♦" || card.suit === "♣");
}

function isOneEyedJack(card) {
  return card.rank === "J" && (card.suit === "♥" || card.suit === "♠");
}

function isDeadCard(card) {
  if (card.rank === "J") return false;
  return gameState.board
    .filter((cell) => !cell.free && cardKey(cell.card) === cardKey(card))
    .every((cell) => cell.owner !== null);
}

function isLegalTarget(card, cell, team) {
  if (!cell || cell.free) return false;
  if (isTwoEyedJack(card)) return cell.owner === null;
  if (isOneEyedJack(card)) {
    return (
      cell.owner !== null &&
      cell.owner !== team &&
      !isInCompletedSequence(cell, cell.owner)
    );
  }
  return cardKey(cell.card) === cardKey(card) && cell.owner === null;
}

function suitName(suit) {
  return { "♠": "spades", "♥": "hearts", "♦": "diamonds", "♣": "clubs" }[suit];
}

function describeCard(card) {
  if (isTwoEyedJack(card)) return `Jack of ${suitName(card.suit)}, place a chip anywhere`;
  if (isOneEyedJack(card)) return `Jack of ${suitName(card.suit)}, remove an unprotected opponent chip`;
  return `${card.rank} of ${suitName(card.suit)}`;
}

function setTurnMessage(message) {
  document.querySelector("#turn-message").textContent = message;
}

function render() {
  if (!gameState || gameState.status === "waiting") return;
  renderBoard();
  renderHand();
  renderStatus();
}

function renderBoard() {
  const activePlayer = gameState.players[gameState.currentPlayer];
  const selectedCard = gameState.hand.find((card) => card.id === selectedCardId);
  const sequenceCells = Array.from({ length: gameState.teamCount }, (_, team) =>
    new Set(getCompletedLines(team).flat()),
  );
  boardElement.replaceChildren();

  for (const cell of gameState.board) {
    const button = document.createElement("button");
    const key = `${cell.row},${cell.col}`;
    button.type = "button";
    button.className = "space";
    button.setAttribute("role", "gridcell");

    if (cell.free) {
      button.classList.add("free-space");
      button.innerHTML = '<span aria-hidden="true">✦</span>';
      button.setAttribute("aria-label", "Free corner");
    } else {
      const redSuit = cell.card.color === "red";
      button.innerHTML = `<span class="space-rank">${cell.card.rank}</span><span class="space-suit${redSuit ? " suit-red" : ""}">${cell.card.suit}</span>`;
      button.setAttribute(
        "aria-label",
        `${cell.card.rank} of ${suitName(cell.card.suit)}${cell.owner === null ? "" : `, ${TEAMS[cell.owner].name} chip`}`,
      );
      if (
        selectedCard &&
        playerSeat === gameState.currentPlayer &&
        !pendingAction &&
        isLegalTarget(selectedCard, cell, activePlayer.team)
      ) {
        button.classList.add("is-target", "is-legal");
      }
      if (cell.owner !== null) {
        const chip = document.createElement("span");
        chip.className = `chip ${TEAMS[cell.owner].color}`;
        chip.textContent = TEAMS[cell.owner].chip;
        chip.setAttribute("aria-hidden", "true");
        button.append(chip);
        if (sequenceCells[cell.owner].has(key)) button.classList.add("is-sequence");
      }
    }

    button.addEventListener("click", () => playAt(cell.row, cell.col));
    boardElement.append(button);
  }
}

function renderHand() {
  handElement.replaceChildren();
  if (playerSeat === null) {
    const note = document.createElement("p");
    note.className = "spectator-hand-note";
    note.textContent = "Players' hands stay private while you watch.";
    handElement.append(note);
    discardButton.hidden = true;
    return;
  }

  if (
    selectedCardId !== null &&
    !gameState.hand.some((card) => card.id === selectedCardId)
  ) {
    selectedCardId = null;
  }

  for (const card of gameState.hand) {
    const selected = selectedCardId === card.id;
    const button = document.createElement("button");
    const redSuit = card.color === "red";
    button.type = "button";
    button.className = `playing-card${card.rank === "J" ? " jack-card" : ""}${selected ? " selected" : ""}`;
    button.disabled = playerSeat !== gameState.currentPlayer || pendingAction;
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    button.setAttribute("aria-label", describeCard(card));
    button.innerHTML = `<span class="card-rank${redSuit ? " suit-red" : ""}">${card.rank}</span><span class="card-suit${redSuit ? " suit-red" : ""}">${card.suit}</span>${card.rank === "J" ? `<span class="card-action">${isTwoEyedJack(card) ? "wild" : "remove"}</span>` : ""}`;
    button.addEventListener("click", () => selectCard(card.id));
    handElement.append(button);
  }

  const selectedCard = gameState.hand.find((card) => card.id === selectedCardId);
  discardButton.hidden =
    !selectedCard ||
    playerSeat !== gameState.currentPlayer ||
    !isDeadCard(selectedCard) ||
    pendingAction;
}

function renderStatus() {
  const activePlayer = gameState.players[gameState.currentPlayer];
  const team = TEAMS[activePlayer.team];
  const sequenceCount = getSequenceCount(activePlayer.team);
  const targetSequences = gameState.targetSequences;
  const isSpectator = playerSeat === null;
  document.querySelector("#current-player").textContent = activePlayer.name;
  document.querySelector("#current-team").textContent = team.name.toUpperCase();
  document.querySelector("#current-team").className =
    `team-label${["", " team-b", " team-c"][activePlayer.team]}`;
  document.querySelector("#sequence-label").textContent = `${team.name} sequences`;
  document.querySelector("#sequence-score").innerHTML =
    `${sequenceCount} <span>/ ${targetSequences}</span>`;
  document.querySelector("#score-fill").style.width = `${sequenceCount / targetSequences * 100}%`;
  document.querySelector("#hand-title").textContent = isSpectator
    ? "AI ROUND"
    : `${gameState.players[playerSeat].name}'s hand`;
  document.querySelector("#hand-caption").textContent = isSpectator
    ? "All players are AI"
    : "Select one to play";
  document.querySelector("#hand-count").textContent = isSpectator
    ? "Spectating"
    : `${gameState.hand.length} ${gameState.hand.length === 1 ? "card" : "cards"}`;
  document.querySelector("#deck-count").textContent = `${gameState.deckCount} cards left`;
  teamLegend.replaceChildren();
  for (let index = 0; index < gameState.teamCount; index += 1) {
    const label = document.createElement("span");
    const chip = document.createElement("i");
    chip.className = `legend-chip ${TEAMS[index].color}`;
    chip.setAttribute("aria-hidden", "true");
    label.append(chip, document.createTextNode(` ${TEAMS[index].name}`));
    teamLegend.append(label);
  }
  gameSubtitle.textContent =
    `${gameState.teamCount} teams of ${gameState.playersPerTeam}. Connect five chips; ${targetSequences === 1 ? "one sequence wins" : "two sequences win"}.`;
  footerSettings.textContent = `${gameState.playerCount} players · ${gameState.teamCount} teams of ${gameState.playersPerTeam}`;
  rulesCopy.textContent = `Five in a row makes a Sequence. ${targetSequences} ${targetSequences === 1 ? "sequence wins" : "sequences win"}. Corners are wild. Two-eyed Jacks place a chip anywhere; one-eyed Jacks remove an opponent team's chip.`;
  turnNote.textContent = isSpectator
    ? "You're watching an AI-only round. Each team plays automatically."
    : gameState.players.some((player) => player.isAi)
      ? "Each player sees only their own hand. AI players take their turns automatically."
    : `Each player sees only their own hand. Share the room code with ${gameState.playerCount - 1} other ${gameState.playerCount === 2 ? "player" : "players"}.`;
  updateTurnCountdown();

  if (!pendingAction && selectedCardId === null) {
    setTurnMessage(
      playerSeat === gameState.currentPlayer
        ? "Your turn — choose a card from your hand."
        : playerSeat === null
          ? `${activePlayer.name} is deciding on a move.`
          : `Waiting for ${activePlayer.name} to play.`,
    );
  }
}

function showLobby() {
  modalEyebrow.textContent = "ONLINE SEQUENCE";
  modalTitle.textContent = "Play together, apart.";
  modalCopy.textContent =
    "Create a room, choose the teams, and invite the other players with its code. Teammates share chips; every player has a private hand.";
  gameSubtitle.textContent = "Create a room, choose your teams, and connect five chips to win.";
  lobbyActions.hidden = false;
  publicRoomsPanel.hidden = true;
  roomSettings.hidden = true;
  roomCodeCard.hidden = true;
  noticeActions.hidden = true;
  playAgainButton.hidden = true;
  modalButton.hidden = true;
  modalBackdrop.hidden = false;
  setLobbyError("");
}

function initializePreferences() {
  cardFontSizeInput.value = preferences.cardFontSize;
  chipSizeInput.value = preferences.chipSize;
  themeInput.value = preferences.theme;
  applyPreferences();
  for (const input of [cardFontSizeInput, chipSizeInput, themeInput]) {
    input.addEventListener("change", savePreferences);
  }
  preferencesButton.addEventListener("click", openPreferences);
  lobbyPreferencesButton.addEventListener("click", openPreferences);
  preferencesDoneButton.addEventListener("click", closePreferences);
}

function showRoomSettings() {
  updateAiPlayerOptions();
  modalEyebrow.textContent = "ROOM SETTINGS";
  modalTitle.textContent = "Set up your game.";
  modalCopy.textContent = "Choose the teams and turn timer before creating your room.";
  lobbyActions.hidden = true;
  publicRoomsPanel.hidden = true;
  roomSettings.hidden = false;
  roomCodeCard.hidden = true;
  noticeActions.hidden = true;
  playAgainButton.hidden = true;
  modalButton.hidden = true;
  modalBackdrop.hidden = false;
  setLobbyError("");
}

function showWaitingRoom() {
  modalEyebrow.textContent = "ROOM CREATED";
  modalTitle.textContent = "Invite your team.";
  modalCopy.textContent = `Share the code below. The game starts when all ${gameState.playerCount} players have joined.`;
  lobbyActions.hidden = true;
  publicRoomsPanel.hidden = true;
  roomSettings.hidden = true;
  roomCodeCard.hidden = false;
  noticeActions.hidden = true;
  modalButton.hidden = true;
  playAgainButton.hidden = true;
  roomCodeValue.textContent = roomCode;

  const seated = gameState.players.filter(Boolean).length;
  const openSpots = gameState.playerCount - seated;
  const aiCount = gameState.players.filter((player) => player?.isAi).length;
  const ownPlayer = gameState.players[playerSeat];
  const seatMessage = ownPlayer
    ? `You're ${ownPlayer.name} on ${TEAMS[ownPlayer.team].name}. `
    : "";
  roomWaitMessage.textContent = `${seatMessage}Waiting for ${openSpots} more ${openSpots === 1 ? "player" : "players"} to join.`;
  roomPlayerList.replaceChildren();
  gameState.players.forEach((player, index) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const status = document.createElement("span");
    name.textContent = player ? `${player.name} · ${TEAMS[player.team].name}` : `Player ${index + 1}`;
    status.className = `player-status${player?.connected || player?.isAi ? " connected" : ""}`;
    status.textContent = player
      ? player.isAi
        ? "AI"
        : player.connected
          ? "Connected"
          : "Reconnecting"
      : "Waiting";
    item.append(name, status);
    roomPlayerList.append(item);
  });
  addAiPlayerButton.disabled =
    !socketConnected || playerSeat === null || openSpots === 0 || aiCount >= 5;
  waitingLeaveRoomButton.disabled = !socketConnected;
  modalBackdrop.hidden = false;
  setLobbyError("");
}

function showNotice({
  eyebrow,
  title,
  copy,
  button,
  action,
  playAgain = false,
  playAgainLabel = "Play again",
  playAgainDisabled = false,
}) {
  modalEyebrow.textContent = eyebrow;
  modalTitle.textContent = title;
  modalCopy.textContent = copy;
  lobbyActions.hidden = true;
  publicRoomsPanel.hidden = true;
  roomSettings.hidden = true;
  roomCodeCard.hidden = true;
  noticeActions.hidden = false;
  playAgainButton.hidden = !playAgain;
  playAgainButton.textContent = playAgainLabel;
  playAgainButton.disabled = playAgainDisabled;
  modalButton.innerHTML = `${button} <span aria-hidden="true">→</span>`;
  modalButton.hidden = false;
  modalAction = action;
  modalBackdrop.hidden = false;
}

function hideModal() {
  modalBackdrop.hidden = true;
  modalAction = null;
  setLobbyError("");
}

function setLobbyError(message) {
  lobbyError.textContent = message;
  lobbyError.hidden = !message;
}

function updateTurnCountdown() {
  if (!gameState?.turnDeadline || gameState.status !== "playing") {
    turnTimer.hidden = true;
    return;
  }
  const secondsLeft = Math.max(
    0,
    Math.ceil((gameState.turnDeadline - Date.now()) / 1000),
  );
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, "0");
  turnTimer.textContent = `Turn skips in ${minutes}:${seconds}`;
  turnTimer.hidden = false;
}

function updateLobbyControls() {
  createRoomButton.disabled = !socketConnected;
  publicRoomsButton.disabled = !socketConnected;
  refreshPublicRoomsButton.disabled = !socketConnected;
  confirmCreateRoomButton.disabled = !socketConnected;
  watchAiRoundButton.disabled = !socketConnected;
  joinRoomForm.querySelector("button[type='submit']").disabled = !socketConnected;
}

function renderPublicRooms(rooms) {
  publicRoomList.replaceChildren();
  if (!rooms.length) {
    const empty = document.createElement("li");
    empty.className = "public-room-empty";
    empty.textContent = "No public rooms are waiting for players.";
    publicRoomList.append(empty);
    return;
  }

  for (const room of rooms) {
    const item = document.createElement("li");
    const details = document.createElement("span");
    const code = document.createElement("strong");
    const count = document.createElement("span");
    const joinButton = document.createElement("button");
    details.className = "public-room-details";
    code.textContent = room.roomCode;
    count.textContent = `${room.playerCount}/${room.maxPlayers} players`;
    joinButton.type = "button";
    joinButton.className = "secondary-button";
    joinButton.textContent = "Join";
    joinButton.setAttribute("aria-label", `Join room ${room.roomCode}`);
    joinButton.disabled = !socketConnected;
    joinButton.addEventListener("click", () => joinRoom(room.roomCode));
    details.append(code, count);
    item.append(details, joinButton);
    publicRoomList.append(item);
  }
}

async function showPublicRooms() {
  modalEyebrow.textContent = "JOIN A GAME";
  modalTitle.textContent = "Public rooms.";
  modalCopy.textContent = "Join a room that is waiting for players.";
  lobbyActions.hidden = true;
  publicRoomsPanel.hidden = false;
  roomSettings.hidden = true;
  roomCodeCard.hidden = true;
  noticeActions.hidden = true;
  modalButton.hidden = true;
  playAgainButton.hidden = true;
  modalBackdrop.hidden = false;
  setLobbyError("");
  try {
    const result = await sendRequest("listPublicRooms");
    renderPublicRooms(result.rooms);
  } catch (error) {
    setLobbyError(error.message);
  }
}

function getPlayerName() {
  const name = playerNameInput.value.trim();
  if (!name || Array.from(name).length > 20) {
    setLobbyError("Enter a name between 1 and 20 characters.");
    playerNameInput.focus();
    return null;
  }
  return name;
}

function saveIdentity() {
  try {
    localStorage.setItem(ROOM_STORAGE_KEY, JSON.stringify({ roomCode, playerToken }));
  } catch (error) {
    setLobbyError(`Joined the room, but could not save your reconnect token: ${error.message}`);
  }
}

function clearSavedIdentity() {
  try {
    localStorage.removeItem(ROOM_STORAGE_KEY);
  } catch (error) {
    setLobbyError(`Could not clear the saved room: ${error.message}`);
  }
}

function getSavedIdentity() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROOM_STORAGE_KEY) || "null");
    return saved && typeof saved.roomCode === "string" && typeof saved.playerToken === "string"
      ? saved
      : null;
  } catch (error) {
    setLobbyError(`Could not restore your saved room: ${error.message}`);
    return null;
  }
}

function sendRequest(type, payload = {}) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error("Not connected to the game server."));
  }

  const id = String(++requestId);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error("The server did not respond. Please try again."));
    }, 12000);
    pendingRequests.set(id, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id, type, ...payload }));
  });
}

function receiveMessage(event) {
  let message;
  try {
    message = JSON.parse(event.data);
  } catch {
    setLobbyError("Received an invalid message from the server.");
    return;
  }

  if (message.type === "response") {
    const pending = pendingRequests.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    pendingRequests.delete(message.id);
    if (message.ok) pending.resolve(message.data);
    else pending.reject(new Error(message.error || "The request failed."));
    return;
  }

  if (message.type === "state") {
    const previousCurrentPlayer = gameState?.currentPlayer;
    roomCode = message.roomCode;
    gameState = message.state;
    if (!gameState.hand) gameState.hand = [];
    if (previousCurrentPlayer === playerSeat && gameState.currentPlayer !== playerSeat) {
      selectedCardId = null;
    }
    roomIndicator.textContent = `ROOM ${roomCode}`;
    roomIndicator.hidden = false;
    newGameButton.hidden = false;
    if (selectedCardId !== null && !gameState.hand.some((card) => card.id === selectedCardId)) {
      selectedCardId = null;
    }

    if (gameState.status === "waiting") {
      gameLayout.hidden = true;
      footer.hidden = true;
      showWaitingRoom();
    } else {
      gameLayout.hidden = false;
      footer.hidden = false;
      render();
      if (message.state.skippedSeat !== null && message.state.skippedSeat !== undefined) {
        setTurnMessage(
          `${gameState.players[message.state.skippedSeat].name}'s turn was skipped because time ran out.`,
        );
      }
      if (gameState.status === "finished") {
        const hasWinner = gameState.winnerTeam !== null;
        const humanPlayerCount = gameState.players.filter(
          (player) => player && !player.isAi,
        ).length;
        const readyCount = gameState.players.filter(
          (player, seat) => player && !player.isAi && gameState.rematchReady?.[seat],
        ).length;
        const alreadyReady =
          playerSeat !== null && Boolean(gameState.rematchReady?.[playerSeat]);
        const rematchCopy = humanPlayerCount
          ? `${readyCount} of ${humanPlayerCount} players are ready. Each player must choose Play again to start another game.`
          : "This room has no human players to ready a rematch.";
        showNotice({
          eyebrow: hasWinner ? "SEQUENCE!" : "GAME OVER",
          title: hasWinner ? `${TEAMS[gameState.winnerTeam].name} wins!` : "No cards left",
          copy: `${hasWinner
            ? `${gameState.targetSequences} ${gameState.targetSequences === 1 ? "sequence" : "sequences"} of five. Nicely played, team.`
            : `The draw pile and all hands are empty. No team made ${gameState.targetSequences === 1 ? "a sequence" : "two sequences"}.`} ${rematchCopy}`,
          button: "Back to rooms",
          action: leaveRoom,
          playAgain: playerSeat !== null,
          playAgainLabel: alreadyReady
            ? `Ready (${readyCount}/${humanPlayerCount})`
            : `Play again (${readyCount}/${humanPlayerCount})`,
          playAgainDisabled: alreadyReady,
        });
      } else {
        hideModal();
      }
    }
    return;
  }

  if (message.type === "publicRooms") {
    renderPublicRooms(message.rooms);
    return;
  }

  if (message.type === "error") setLobbyError(message.error);
}

function connect() {
  if (location.protocol === "file:") {
    updateLobbyControls();
    setLobbyError("Start the Node server with npm start, then open http://localhost:3000.");
    return;
  }

  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}`);
  updateLobbyControls();

  socket.addEventListener("open", async () => {
    socketConnected = true;
    updateLobbyControls();
    const saved = getSavedIdentity();
    if (!saved) {
      setLobbyError("");
      return;
    }

    try {
      const identity = await sendRequest("resumeRoom", saved);
      roomCode = identity.roomCode;
      playerToken = identity.playerToken;
      playerSeat = identity.seat;
      saveIdentity();
    } catch (error) {
      clearSavedIdentity();
      showLobby();
      setLobbyError(`Could not rejoin your last room: ${error.message}`);
    }
  });

  socket.addEventListener("message", receiveMessage);
  socket.addEventListener("error", () => {
    setLobbyError("Could not connect to the game server.");
  });
  socket.addEventListener("close", () => {
    socketConnected = false;
    updateLobbyControls();
    for (const [id, pending] of pendingRequests) {
      clearTimeout(pending.timeout);
      pending.reject(new Error("Connection to the server was lost."));
      pendingRequests.delete(id);
    }
    if (roomCode) {
      showNotice({
        eyebrow: "CONNECTION LOST",
        title: "Reconnecting…",
        copy: "Keep this tab open. Your room will be restored automatically.",
        button: "Leave room",
        action: leaveRoom,
      });
    } else {
      showLobby();
      setLobbyError("Connection lost. Reconnecting…");
    }
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 2000);
  });
}

function openRoomSettings() {
  const name = getPlayerName();
  if (!name) return;
  showRoomSettings();
}

async function createRoom({ spectator = false } = {}) {
  const name = getPlayerName();
  if (!name) return;
  confirmCreateRoomButton.disabled = true;
  watchAiRoundButton.disabled = true;
  setLobbyError("");
  try {
    const identity = await sendRequest("createRoom", {
      name,
      settings: {
        teamCount: Number(teamCountInput.value),
        playersPerTeam: Number(playersPerTeamInput.value),
        aiPlayerCount: spectator
          ? Number(teamCountInput.value) * Number(playersPerTeamInput.value)
          : Number(aiPlayerCountInput.value),
        spectator,
        isPublic: publicRoomInput.checked && !spectator,
        countdownEnabled: countdownEnabledInput.checked,
        countdownSeconds: Number(countdownSecondsInput.value),
      },
    });
    roomCode = identity.roomCode;
    playerToken = identity.playerToken;
    playerSeat = identity.seat;
    saveIdentity();
  } catch (error) {
    setLobbyError(error.message);
  } finally {
    updateLobbyControls();
  }
}

async function addAiPlayerToRoom() {
  addAiPlayerButton.disabled = true;
  setLobbyError("");
  try {
    await sendRequest("addAiPlayer");
  } catch (error) {
    setLobbyError(error.message);
    addAiPlayerButton.disabled = false;
  }
}

async function startNewGame() {
  playAgainButton.disabled = true;
  setLobbyError("");
  try {
    await sendRequest("readyForRematch");
  } catch (error) {
    setLobbyError(error.message);
    playAgainButton.disabled = false;
  }
}

async function joinRoom(code) {
  const name = getPlayerName();
  if (!name) return;
  const joinButton = joinRoomForm.querySelector("button[type='submit']");
  joinButton.disabled = true;
  createRoomButton.disabled = true;
  setLobbyError("");
  try {
    const identity = await sendRequest("joinRoom", { roomCode: code, name });
    roomCode = identity.roomCode;
    playerToken = identity.playerToken;
    playerSeat = identity.seat;
    saveIdentity();
  } catch (error) {
    setLobbyError(error.message);
  } finally {
    updateLobbyControls();
  }
}

function selectCard(cardId) {
  if (!gameState || playerSeat !== gameState.currentPlayer || pendingAction) return;
  selectedCardId = selectedCardId === cardId ? null : cardId;
  render();
  if (selectedCardId === null) {
    setTurnMessage("Your turn — choose a card from your hand.");
    return;
  }

  const card = gameState.hand.find((item) => item.id === selectedCardId);
  if (isDeadCard(card)) {
    setTurnMessage("This card has no open spaces. Discard it, then draw a replacement.");
  } else if (isTwoEyedJack(card)) {
    setTurnMessage("Choose any open space for your chip.");
  } else if (isOneEyedJack(card)) {
    setTurnMessage("Choose an opponent chip to remove. Completed sequences are protected.");
  } else {
    setTurnMessage("Choose an open space showing this card.");
  }
}

async function submitAction(type, payload = {}) {
  if (pendingAction || selectedCardId === null) return;
  pendingAction = true;
  render();
  setTurnMessage("Sending your move…");
  try {
    await sendRequest(type, { cardId: selectedCardId, ...payload });
    selectedCardId = null;
  } catch (error) {
    setTurnMessage(error.message);
  } finally {
    pendingAction = false;
    render();
  }
}

function playAt(row, col) {
  if (!gameState || playerSeat !== gameState.currentPlayer || pendingAction) return;
  if (selectedCardId === null) {
    setTurnMessage("Choose a card from your hand first.");
    return;
  }

  const card = gameState.hand.find((item) => item.id === selectedCardId);
  const cell = getCell(row, col);
  if (!isLegalTarget(card, cell, gameState.players[playerSeat].team)) {
    setTurnMessage("That space is not a legal play for this card.");
    return;
  }
  submitAction("playCard", { row, col });
}

function discardSelectedCard() {
  const card = gameState?.hand.find((item) => item.id === selectedCardId);
  if (card && isDeadCard(card)) submitAction("discardDeadCard");
}

async function leaveRoom() {
  if (socketConnected && roomCode) {
    try {
      await sendRequest("leaveRoom");
    } catch (error) {
      setLobbyError(`Left the room locally, but the server did not confirm: ${error.message}`);
    }
  }
  clearSavedIdentity();
  roomCode = null;
  playerToken = null;
  playerSeat = null;
  gameState = null;
  selectedCardId = null;
  pendingAction = false;
  gameLayout.hidden = true;
  footer.hidden = true;
  roomIndicator.hidden = true;
  newGameButton.hidden = true;
  boardElement.replaceChildren();
  handElement.replaceChildren();
  discardButton.hidden = true;
  showLobby();
}

createRoomButton.addEventListener("click", openRoomSettings);
publicRoomsButton.addEventListener("click", showPublicRooms);
refreshPublicRoomsButton.addEventListener("click", showPublicRooms);
publicRoomsBackButton.addEventListener("click", showLobby);
confirmCreateRoomButton.addEventListener("click", createRoom);
watchAiRoundButton.addEventListener("click", () => createRoom({ spectator: true }));
addAiPlayerButton.addEventListener("click", addAiPlayerToRoom);
waitingLeaveRoomButton.addEventListener("click", leaveRoom);
playAgainButton.addEventListener("click", startNewGame);
settingsBackButton.addEventListener("click", showLobby);
teamCountInput.addEventListener("change", updateAiPlayerOptions);
playersPerTeamInput.addEventListener("change", updateAiPlayerOptions);
countdownEnabledInput.addEventListener("change", () => {
  countdownSecondsInput.disabled = !countdownEnabledInput.checked;
});

joinRoomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  joinRoom(roomCodeInput.value.trim().toUpperCase());
});

roomCodeInput.addEventListener("input", () => {
  roomCodeInput.value = roomCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
});

function copyTextFallback(text) {
  const temporaryInput = document.createElement("textarea");
  temporaryInput.value = text;
  temporaryInput.setAttribute("readonly", "");
  temporaryInput.style.position = "fixed";
  temporaryInput.style.opacity = "0";
  document.body.append(temporaryInput);
  temporaryInput.select();
  temporaryInput.setSelectionRange(0, text.length);

  let copied;
  try {
    copied = document.execCommand("copy");
  } finally {
    temporaryInput.remove();
  }
  if (!copied) throw new Error("Clipboard access is unavailable in this browser.");
}

copyCodeButton.addEventListener("click", async () => {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(roomCode);
      } catch {
        copyTextFallback(roomCode);
      }
    } else {
      copyTextFallback(roomCode);
    }
    copyCodeButton.textContent = "Copied";
    clearTimeout(copyButtonResetTimer);
    copyButtonResetTimer = setTimeout(() => {
      copyCodeButton.textContent = "Copy";
    }, 2000);
  } catch (error) {
    setLobbyError(`Could not copy the room code: ${error.message}`);
  }
});

modalButton.addEventListener("click", () => {
  if (modalAction) modalAction();
});

newGameButton.addEventListener("click", leaveRoom);
discardButton.addEventListener("click", discardSelectedCard);

initializePreferences();
showLobby();
setInterval(updateTurnCountdown, 1000);
connect();
