export const BOARD_SIZE = 10;
export const HAND_SIZE = 6;

const SUITS = [
  { symbol: "♠", color: "black" },
  { symbol: "♥", color: "red" },
  { symbol: "♦", color: "red" },
  { symbol: "♣", color: "black" },
];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Q", "K"];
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
  const cards = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      cards.push({ rank, suit: suit.symbol, color: suit.color });
      cards.push({ rank, suit: suit.symbol, color: suit.color });
    }
  }
  shuffle(cards);

  let cardIndex = 0;
  return Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, index) => {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    if (FREE_CORNERS.has(`${row},${col}`)) {
      return { row, col, free: true, owner: null, card: null };
    }
    return { row, col, free: false, owner: null, card: cards[cardIndex++] };
  });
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
  if (game.status !== "waiting") throw new Error("This game has already started.");
  const seat = game.players.findIndex((player) => player === null);
  if (seat < 0) throw new Error("This room is full.");

  game.players[seat] = {
    name: name || `Player ${seat + 1}`,
    seat,
    team: seat % game.teamCount,
    connected: false,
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
