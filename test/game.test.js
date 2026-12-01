import assert from "node:assert/strict";
import test from "node:test";
import {
  addPlayer,
  createGame,
  discardDeadCard,
  getClientState,
  getSequenceCount,
  playCard,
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
  assert.equal(playerOneView.hand.length, 6);
  assert.equal(playerTwoView.hand.length, 6);
  assert.equal("hands" in playerOneView, false);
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
