export const BOARD_SIZE = 10;
export const HAND_SIZE = 6;

const SUITS = [
  { symbol: "♠", color: "black" },
  { symbol: "♥", color: "red" },
  { symbol: "♦", color: "red" },
  { symbol: "♣", color: "black" },
];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Q", "K"];
const BOARD_SUITS = [SUITS[0], SUITS[2], SUITS[3], SUITS[1]];
const BOARD_RANKS = ["A", "K", "Q", "10", "9", "8", "7", "6", "5", "4", "3", "2"];
const FREE_CORNERS = new Set(["0,0", "0,9", "9,0", "9,9"]);
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function cardKey(card) {
  return `${card.rank}${card.suit}`;
}

function createDeck() {
  const cards = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      for (let copy = 0; copy < 2; copy += 1) {
        cards.push({ rank, suit: suit.symbol, color: suit.color, id: cards.length });
      }
    }
    for (let copy = 0; copy < 2; copy += 1) {
      cards.push({ rank: "J", suit: suit.symbol, color: suit.color, id: cards.length });
    }
  }
  return shuffle(cards);
}

function createBoard() {
  const cardCycle = BOARD_SUITS.flatMap((suit) =>
    BOARD_RANKS.map((rank) => ({ rank, suit: suit.symbol, color: suit.color })),
  );
  const cards = [...cardCycle, ...cardCycle];
  const board = Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, index) => {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    if (FREE_CORNERS.has(`${row},${col}`)) {
      return { row, col, free: true, owner: null, card: null };
    }
    return { row, col, free: false, owner: null, card: null };
  });

  let cardIndex = 0;
  for (const [row, col] of getClockwiseSpiral()) {
    if (FREE_CORNERS.has(`${row},${col}`)) continue;
    board[row * BOARD_SIZE + col].card = cards[cardIndex++];
  }
  return board;
}

function getClockwiseSpiral() {
  const positions = [];
  let top = 0;
  let bottom = BOARD_SIZE - 1;
  let left = 0;
  let right = BOARD_SIZE - 1;

  while (top <= bottom && left <= right) {
    for (let col = left; col <= right; col += 1) positions.push([top, col]);
    top += 1;
    for (let row = top; row <= bottom; row += 1) positions.push([row, right]);
    right -= 1;
    if (top <= bottom) {
      for (let col = right; col >= left; col -= 1) positions.push([bottom, col]);
      bottom -= 1;
    }
    if (left <= right) {
      for (let row = bottom; row >= top; row -= 1) positions.push([row, left]);
      left += 1;
    }
  }
  return positions;
}

export function createGame({
  teamCount = 2,
  playersPerTeam = 2,
  countdownSeconds = 0,
} = {}) {
  const playerCount = teamCount * playersPerTeam;
  return {
    status: "waiting",
    teamCount,
    playersPerTeam,
    playerCount,
    targetSequences: teamCount === 2 ? 2 : 1,
    countdownSeconds,
    players: Array(playerCount).fill(null),
    board: [],
    hands: Array(playerCount).fill(null),
    deck: [],
    discardPile: [],
    deckCount: 0,
    currentPlayer: 0,
    winnerTeam: null,
  };
}

export function addPlayer(game, name) {
  return addSeatPlayer(game, name, false);
}

export function addAiPlayer(game) {
  const aiCount = game.players.filter((player) => player?.isAi).length;
  return addSeatPlayer(game, `AI ${aiCount + 1}`, true);
}

export function replacePlayerWithAi(game, seat) {
  const player = game.players[seat];
  if (!player || player.isAi) {
    throw new Error("This seat does not contain a human player.");
  }
  const aiCount = game.players.filter((candidate) => candidate?.isAi).length;
  game.players[seat] = {
    name: `AI ${aiCount + 1}`,
    seat,
    team: player.team,
    connected: false,
    isAi: true,
  };
  if (game.status === "waiting" && game.players.every(Boolean)) startGame(game);
}

function addSeatPlayer(game, name, isAi) {
  if (game.status !== "waiting") throw new Error("This game has already started.");
  const seat = game.players.findIndex((player) => player === null);
  if (seat < 0) throw new Error("This room is full.");

  game.players[seat] = {
    name: name || `Player ${seat + 1}`,
    seat,
    team: seat % game.teamCount,
    connected: false,
    isAi,
  };

  if (game.players.every(Boolean)) startGame(game);
  return seat;
}

function startGame(game) {
  game.deck = createDeck();
  const handSize =
    game.playerCount <= 4
      ? HAND_SIZE
      : game.playerCount <= 6
        ? 5
        : game.playerCount <= 8
          ? 4
          : 3;
  game.hands = Array.from({ length: game.playerCount }, () => []);
  game.players.forEach((_, seat) => {
    for (let card = 0; card < handSize; card += 1) {
      game.hands[seat].push(game.deck.pop());
    }
  });
  game.board = createBoard();
  game.deckCount = game.deck.length;
  game.status = "playing";
}

export function getClientState(game, seat) {
  return {
    status: game.status,
    teamCount: game.teamCount,
    playersPerTeam: game.playersPerTeam,
    playerCount: game.playerCount,
    targetSequences: game.targetSequences,
    countdownSeconds: game.countdownSeconds,
    players: game.players.map((player) =>
      player
        ? {
            name: player.name,
            seat: player.seat,
            team: player.team,
            connected: player.connected,
            isAi: player.isAi,
          }
        : null,
    ),
    currentPlayer: game.currentPlayer,
    board: game.board,
    deckCount: game.deckCount,
    winnerTeam: game.winnerTeam,
    hand: game.hands[seat] || [],
  };
}

function getCell(game, row, col) {
  return game.board[row * BOARD_SIZE + col];
}

function getCompletedLines(game, team) {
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
          const cell = getCell(game, row + dr * step, col + dc * step);
          if (!cell.free && cell.owner !== team) break;
          line.push(`${cell.row},${cell.col}`);
        }
        if (line.length === 5) lines.push(line);
      }
    }
  }
  return lines;
}

export function getSequenceCount(game, team) {
  const lines = getCompletedLines(game, team);
  for (let first = 0; first < lines.length; first += 1) {
    for (let second = first + 1; second < lines.length; second += 1) {
      const overlap = lines[first].filter((cell) => lines[second].includes(cell)).length;
      if (overlap <= 1) return 2;
    }
  }
  return lines.length > 0 ? 1 : 0;
}

function isInCompletedSequence(game, cell, team) {
  const key = `${cell.row},${cell.col}`;
  return getCompletedLines(game, team).some((line) => line.includes(key));
}

function matchingCells(game, card) {
  return game.board.filter(
    (cell) => !cell.free && cardKey(cell.card) === cardKey(card),
  );
}

function isDeadCard(game, card) {
  return card.rank !== "J" && matchingCells(game, card).every((cell) => cell.owner !== null);
}

function isLegalTarget(game, card, team, cell) {
  if (!cell || cell.free) return false;
  if (card.rank === "J" && (card.suit === "♦" || card.suit === "♣")) {
    return cell.owner === null;
  }
  if (card.rank === "J" && (card.suit === "♥" || card.suit === "♠")) {
    return (
      cell.owner !== null &&
      cell.owner !== team &&
      !isInCompletedSequence(game, cell, cell.owner)
    );
  }
  return cardKey(cell.card) === cardKey(card) && cell.owner === null;
}

function drawCard(game, seat) {
  const card = game.deck.pop();
  if (card) game.hands[seat].push(card);
  game.deckCount = game.deck.length;
}

function finishAction(game, seat, card) {
  game.hands[seat].splice(
    game.hands[seat].findIndex((heldCard) => heldCard.id === card.id),
    1,
  );
  game.discardPile.push(card);
  drawCard(game, seat);

  const team = game.players[seat].team;
  if (getSequenceCount(game, team) >= game.targetSequences) {
    game.status = "finished";
    game.winnerTeam = team;
  } else if (game.hands.every((hand) => hand.length === 0)) {
    game.status = "finished";
  } else {
    game.currentPlayer = (seat + 1) % game.players.length;
  }
}

export function skipTurn(game) {
  if (game.status !== "playing") return false;
  game.currentPlayer = (game.currentPlayer + 1) % game.players.length;
  return true;
}

function getActiveCard(game, seat, cardId) {
  if (game.status !== "playing") throw new Error("This game is not active.");
  if (game.currentPlayer !== seat) throw new Error("It is not your turn.");
  const card = game.hands[seat].find((item) => item.id === cardId);
  if (!card) throw new Error("That card is not in your hand.");
  return card;
}

export function playCard(game, seat, cardId, row, col) {
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) {
    throw new Error("Choose a valid board space.");
  }
  const card = getActiveCard(game, seat, cardId);
  const team = game.players[seat].team;
  const cell = getCell(game, row, col);
  if (!isLegalTarget(game, card, team, cell)) {
    throw new Error("That space is not a legal play for this card.");
  }

  if (card.rank === "J" && (card.suit === "♥" || card.suit === "♠")) {
    cell.owner = null;
  } else {
    cell.owner = team;
  }
  finishAction(game, seat, card);
}

export function discardDeadCard(game, seat, cardId) {
  const card = getActiveCard(game, seat, cardId);
  if (!isDeadCard(game, card)) throw new Error("Only a dead card can be discarded.");
  finishAction(game, seat, card);
}

function getTeamPotential(game, team) {
  const weights = [0, 1, 5, 25, 200, 1000];
  let potential = 0;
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

        let friendly = 0;
        let blocked = false;
        for (let step = 0; step < 5; step += 1) {
          const cell = getCell(game, row + dr * step, col + dc * step);
          if (cell.free || cell.owner === team) friendly += 1;
          else if (cell.owner !== null) blocked = true;
        }
        if (!blocked) potential += weights[friendly];
      }
    }
  }
  return potential;
}

function evaluateBoard(game, team) {
  let score = getTeamPotential(game, team);
  for (let opponent = 0; opponent < game.teamCount; opponent += 1) {
    if (opponent !== team) score -= getTeamPotential(game, opponent) * 0.8;
  }
  return score;
}

export function chooseAiAction(game) {
  if (game.status !== "playing") throw new Error("This game is not active.");
  const seat = game.currentPlayer;
  if (!game.players[seat]?.isAi) throw new Error("It is not an AI player's turn.");
  const team = game.players[seat].team;
  let bestMove = null;
  let bestScore = -Infinity;
  const tiedMoves = [];

  for (const card of game.hands[seat]) {
    for (const cell of game.board) {
      if (!isLegalTarget(game, card, team, cell)) continue;
      const previousOwner = cell.owner;
      cell.owner =
        card.rank === "J" && (card.suit === "♥" || card.suit === "♠")
          ? null
          : team;
      const wins = getSequenceCount(game, team) >= game.targetSequences;
      const score = wins ? 1_000_000 : evaluateBoard(game, team);
      cell.owner = previousOwner;
      const move = { type: "playCard", cardId: card.id, row: cell.row, col: cell.col };
      if (score > bestScore) {
        bestScore = score;
        tiedMoves.length = 0;
        tiedMoves.push(move);
      } else if (score === bestScore) {
        tiedMoves.push(move);
      }
    }
  }

  if (tiedMoves.length > 0) {
    return tiedMoves[Math.floor(Math.random() * tiedMoves.length)];
  }
  const deadCard = game.hands[seat].find((card) => isDeadCard(game, card));
  if (deadCard) return { type: "discardDeadCard", cardId: deadCard.id };
  return { type: "skip" };
}
