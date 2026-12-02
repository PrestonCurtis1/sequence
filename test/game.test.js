import assert from "node:assert/strict";
import test from "node:test";
import {
  addPlayer,
  addAiPlayer,
  chooseAiAction,
  createGame,
  discardDeadCard,
  getClientState,
  getSequenceCount,
  playCard,
  replacePlayerWithAi,
  skipTurn,
} from "../game.js";

function startFourPlayerGame() {
  const game = createGame();
  const seats = Array.from({ length: 4 }, () => addPlayer(game));
  return { game, seats };
}

test("deals four private hands and alternates teammates", () => {
  const game = createGame();
  for (let seat = 0; seat < 3; seat += 1) addPlayer(game);
  assert.equal(game.status, "waiting");

  addPlayer(game);
  assert.equal(game.status, "playing");
  assert.deepEqual(game.players.map((player) => player.team), [0, 1, 0, 1]);
  assert.deepEqual(game.hands.map((hand) => hand.length), [6, 6, 6, 6]);
  assert.equal(game.deckCount, 80);
  assert.equal(game.targetSequences, 2);

  const playerOneView = getClientState(game, 0);
  const playerTwoView = getClientState(game, 1);
  const spectatorView = getClientState(game, null);
  assert.equal(playerOneView.hand.length, 6);
  assert.equal(playerTwoView.hand.length, 6);
  assert.deepEqual(spectatorView.hand, []);
  assert.equal("hands" in playerOneView, false);
});

test("lays out the board in a fixed clockwise inward card spiral", () => {
  const { game } = startFourPlayerGame();
  const cardAt = (row, col) => {
    const cell = game.board[row * 10 + col];
    return cell.free ? "free" : `${cell.card.rank}${cell.card.suit}`;
  };

  assert.deepEqual(
    [
      cardAt(0, 0),
      cardAt(0, 1),
      cardAt(0, 8),
      cardAt(1, 9),
      cardAt(4, 9),
      cardAt(5, 9),
      cardAt(9, 8),
      cardAt(8, 0),
      cardAt(1, 0),
      cardAt(1, 1),
      cardAt(1, 5),
      cardAt(8, 6),
      cardAt(9, 9),
    ],
    ["free", "A♠", "6♠", "5♠", "2♠", "A♦", "9♦", "A♣", "6♣", "5♣", "A♥", "A♠", "free"],
  );

  const frequencies = new Map();
  for (const cell of game.board) {
    if (cell.free) continue;
    const key = `${cell.card.rank}${cell.card.suit}`;
    frequencies.set(key, (frequencies.get(key) || 0) + 1);
  }
  assert.equal(frequencies.size, 48);
  assert.ok([...frequencies.values()].every((count) => count === 2));
  const { game: anotherGame } = startFourPlayerGame();
  assert.deepEqual(
    game.board.map((cell) => cell.card),
    anotherGame.board.map((cell) => cell.card),
  );
});

test("supports three teams and wins with one sequence", () => {
  const game = createGame({ teamCount: 3, playersPerTeam: 2 });
  for (let seat = 0; seat < 6; seat += 1) addPlayer(game, `Player ${seat + 1}`);

  assert.equal(game.status, "playing");
  assert.deepEqual(game.players.map((player) => player.team), [0, 1, 2, 0, 1, 2]);
  assert.deepEqual(game.hands.map((hand) => hand.length), [5, 5, 5, 5, 5, 5]);
  assert.equal(game.targetSequences, 1);

  const card = game.hands[0].find((item) => item.rank !== "J");
  for (let col = 0; col < 4; col += 1) game.board[10 + col].owner = 0;
  game.board[14].card = { rank: card.rank, suit: card.suit };

  playCard(game, 0, card.id, 1, 4);
  assert.equal(game.status, "finished");
  assert.equal(game.winnerTeam, 0);
});

test("skips a timed-out turn without changing the player's hand", () => {
  const { game } = startFourPlayerGame();
  const handSize = game.hands[0].length;

  assert.equal(skipTurn(game), true);
  assert.equal(game.currentPlayer, 1);
  assert.equal(game.hands[0].length, handSize);
});

test("stores the name chosen for a player seat", () => {
  const game = createGame();
  addPlayer(game, "Alex");
  assert.equal(game.players[0].name, "Alex");
});

test("adds AI players to room seats without starting until the room is full", () => {
  const game = createGame({ playersPerTeam: 2 });
  addPlayer(game, "Alex");
  addAiPlayer(game);

  assert.equal(game.status, "waiting");
  assert.deepEqual(game.players.map((player) => player?.isAi ?? null), [false, true, null, null]);
  assert.equal(game.players[1].team, 1);
  assert.equal(getClientState(game, 0).players[1].name, "AI 1");

  addPlayer(game, "Sam");
  addPlayer(game, "Riley");
  assert.equal(game.status, "playing");
});

test("replaces a waiting human with an AI without opening their seat", () => {
  const game = createGame({ playersPerTeam: 2 });
  addPlayer(game, "Alex");
  addPlayer(game, "Sam");
  addPlayer(game, "Riley");

  replacePlayerWithAi(game, 1);

  assert.equal(game.players[1].name, "AI 1");
  assert.equal(game.players[1].team, 1);
  assert.equal(game.players[1].isAi, true);
  assert.equal(game.players.filter(Boolean).length, 3);
  addPlayer(game, "Jordan");
  assert.equal(game.status, "playing");
});

test("replacing an active player keeps their seat, hand, and turn", () => {
  const { game } = startFourPlayerGame();
  const hand = game.hands[1];
  game.currentPlayer = 1;

  replacePlayerWithAi(game, 1);

  assert.equal(game.players[1].isAi, true);
  assert.equal(game.players[1].team, 1);
  assert.equal(game.currentPlayer, 1);
  assert.equal(game.hands[1], hand);
});

test("AI chooses and plays a legal move on its turn", () => {
  const game = createGame({ playersPerTeam: 2 });
  addPlayer(game, "Alex");
  addAiPlayer(game);
  addPlayer(game, "Sam");
  addPlayer(game, "Riley");
  const humanCard = game.hands[0].find((item) => item.rank !== "J");
  const humanCell = game.board.find(
    (space) => !space.free && `${space.card.rank}${space.card.suit}` === `${humanCard.rank}${humanCard.suit}`,
  );
  playCard(game, 0, humanCard.id, humanCell.row, humanCell.col);

  const action = chooseAiAction(game);
  assert.equal(action.type, "playCard");
  assert.equal(game.players[game.currentPlayer].isAi, true);
  playCard(game, game.currentPlayer, action.cardId, action.row, action.col);
  assert.equal(game.currentPlayer, 2);
});

test("AI discards a dead card when none of its spaces are available", () => {
  const game = createGame({ playersPerTeam: 2 });
  addPlayer(game, "Alex");
  addAiPlayer(game);
  addPlayer(game, "Sam");
  addPlayer(game, "Riley");
  const deadCard = game.hands[1].find((item) => item.rank !== "J");
  game.hands[1] = [deadCard];
  game.currentPlayer = 1;
  for (const cell of game.board) {
    if (!cell.free && `${cell.card.rank}${cell.card.suit}` === `${deadCard.rank}${deadCard.suit}`) {
      cell.owner = 0;
    }
  }

  const action = chooseAiAction(game);
  assert.deepEqual(action, { type: "discardDeadCard", cardId: deadCard.id });
  discardDeadCard(game, 1, action.cardId);
  assert.equal(game.currentPlayer, 2);
});

test("validates the active seat and advances a legal card play", () => {
  const { game } = startFourPlayerGame();
  const card = game.hands[0].find((item) => item.rank !== "J");
  const cell = game.board.find(
    (space) => !space.free && `${space.card.rank}${space.card.suit}` === `${card.rank}${card.suit}`,
  );

  playCard(game, 0, card.id, cell.row, cell.col);
  assert.equal(cell.owner, 0);
  assert.equal(game.currentPlayer, 1);
  assert.equal(game.hands[0].length, 6);
  assert.equal(game.deckCount, 79);
  assert.throws(() => playCard(game, 0, 0, 1, 1), /not your turn/i);
});

test("dead cards can be discarded and draw replacements", () => {
  const { game } = startFourPlayerGame();
  const card = game.hands[0].find((item) => item.rank !== "J");
  const matches = game.board.filter(
    (space) => !space.free && `${space.card.rank}${space.card.suit}` === `${card.rank}${card.suit}`,
  );
  for (const cell of matches) cell.owner = 0;

  discardDeadCard(game, 0, card.id);
  assert.equal(game.currentPlayer, 1);
  assert.equal(game.hands[0].length, 6);
});

test("does not recycle discarded cards when the draw pile is empty", () => {
  const { game } = startFourPlayerGame();
  const card = game.hands[0].find((item) => item.rank !== "J");
  const cell = game.board.find(
    (space) => !space.free && `${space.card.rank}${space.card.suit}` === `${card.rank}${card.suit}`,
  );
  game.deck = [];
  game.deckCount = 0;
  game.discardPile = [{ rank: "A", suit: "♠", color: "black", id: 1000 }];

  playCard(game, 0, card.id, cell.row, cell.col);

  assert.equal(game.deckCount, 0);
  assert.equal(game.hands[0].length, 5);
  assert.equal(game.discardPile.length, 2);
});

test("ends in a draw when every hand is empty without a winner", () => {
  const { game } = startFourPlayerGame();
  const card = game.hands[0].find((item) => item.rank !== "J");
  const cell = game.board.find(
    (space) => !space.free && `${space.card.rank}${space.card.suit}` === `${card.rank}${card.suit}`,
  );
  game.deck = [];
  game.deckCount = 0;
  game.hands = [[card], [], [], []];

  playCard(game, 0, card.id, cell.row, cell.col);

  assert.equal(game.status, "finished");
  assert.equal(game.winnerTeam, null);
});

test("free corners can contribute to both teams' sequences", () => {
  const { game } = startFourPlayerGame();

  for (let col = 1; col <= 4; col += 1) game.board[col].owner = 0;
  for (let col = 5; col <= 8; col += 1) game.board[90 + col].owner = 1;

  assert.equal(getSequenceCount(game, 0), 1);
  assert.equal(getSequenceCount(game, 1), 1);
});

test("one-eyed Jacks cannot remove a chip in a completed sequence", () => {
  const { game } = startFourPlayerGame();
  const jack = { rank: "J", suit: "♥", color: "red", id: 1000 };
  game.hands[0][0] = jack;
  for (let col = 0; col < 5; col += 1) game.board[10 + col].owner = 1;
  game.board[22].owner = 1;

  assert.throws(() => playCard(game, 0, jack.id, 1, 0), /not a legal play/i);
  playCard(game, 0, jack.id, 2, 2);
  assert.equal(game.board[22].owner, null);
});
