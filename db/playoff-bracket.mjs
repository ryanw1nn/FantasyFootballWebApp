// The empty rows of a playoff bracket, for any season. No database in here: it
// turns a size into matchup rows, and the caller decides where they go.

/** The bracket sizes a season can have. The editor's panel offers the same list. */
export const PLAYOFF_SIZES = [4, 6, 7, 8];

// First-round pairings by seed, in the order the bracket draws them: each
// neighbouring pair of games feeds one game of the next round. A seed beyond
// the bracket's size is a BYE, which is how 6 and 7 come out of the 8 grid.
const FOUR_TEAM_PAIRINGS = [[1, 4], [2, 3]];
const EIGHT_TEAM_PAIRINGS = [[1, 8], [4, 5], [3, 6], [2, 7]];

const FINAL_LABEL = "Winner Matchup 1 vs Winner Matchup 2 - SUPER BOWL";
const THIRD_PLACE_LABEL = "loser Matchup 1 vs loser Matchup 2 - Third Place";

/** Who comes out of a first-round game: its winner, or the seed with the BYE. */
function advancing([high, low], size) {
  return low > size ? `#${high} SEED` : `winner #${high}/#${low}`;
}

/** The labels of each round's playoff games, first round first. */
function roundLabels(size) {
  if (size === 4) {
    return [FOUR_TEAM_PAIRINGS.map(([high, low]) => `#${high} SEED vs #${low} SEED`), [FINAL_LABEL]];
  }

  const firstRound = EIGHT_TEAM_PAIRINGS.map(([high, low]) =>
    low > size ? `#${high} SEED vs BYE` : `#${high} SEED vs #${low} SEED`
  );
  const [one, four, three, two] = EIGHT_TEAM_PAIRINGS.map((pairing) => advancing(pairing, size));
  return [firstRound, [`${one} vs ${four}`, `${two} vs ${three}`], [FINAL_LABEL]];
}

/**
 * Every playoff week's rows: `{ week, position, status, label }`.
 *
 * Each week also gets a row per game the remaining teams can play. Every row
 * starts with no status ("----" in the editor): the ESPN import fills the rows
 * in ESPN's order, which says nothing about which game is Playoff, Toilet Bowl
 * or Out, so the commissioner sets each one in the editor afterwards. The
 * labels are a starting point to edit, not a promise about who lands where.
 */
export function playoffBracket({ size, startWeek, teamCount }) {
  if (!PLAYOFF_SIZES.includes(size)) throw new Error(`no ${size}-team bracket`);

  const rounds = roundLabels(size);
  return rounds.flatMap((labels, round) => {
    // In round one the seeds with a BYE sit out, so only non-playoff teams are spare.
    const inBracket = round === 0 ? size : labels.length * 2;
    // Rounded up: an odd number left over gives one of them a bye, which the
    // ESPN import needs a row for.
    const spareGames = Math.max(0, Math.ceil((teamCount - inBracket) / 2));
    const isFinal = round === rounds.length - 1;

    const games = [
      ...labels.map((label) => ({ status: null, label })),
      ...Array.from({ length: spareGames }, (_, index) => ({
        status: null,
        label: isFinal && index === 0 ? THIRD_PLACE_LABEL : null,
      })),
    ];
    return games.map((game, position) => ({ week: startWeek + round, position, ...game }));
  });
}
