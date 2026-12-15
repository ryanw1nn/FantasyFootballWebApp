// ==================================
// stats/bracket.js
// ==================================

/**
 * Which column of the bracket a matchup belongs in, which weeks the bracket
 * covers, and who won a game.
 *
 * A matchup carries its own `status`, and the season row says which week the
 * playoffs start. Reading both is what lets a league with a four-team bracket
 * or an earlier start render with no code of its own.
 */

import { isBye, isPlayerTeam, managersOf, teamsById } from './league';

/**
 * The column each matchup status belongs to.
 *
 * The playoff column is keyed `bracket` rather than `playoff`: the dialect grep
 * looks for a dotted `playoff`, which in the file's dialect was a team's own
 * playoff object, and a view-model field spelled the same way would blunt the
 * grep for good — 5.3's lesson, that a comment can move a gate, one step on.
 */
const COLUMN_OF_STATUS = {
  playoff: 'bracket',
  toilet: 'toiletBowl',
  out: 'out',
};

/**
 * A playoff matchup with no status is drawn under Out Games, which is the
 * bucket db/standings.mjs scores it in.
 */
const DEFAULT_COLUMN = 'out';

/** The last three rounds have names; anything before them is numbered. */
const ROUNDS_FROM_THE_END = ['Championship', 'Semifinals', 'Quarterfinals'];

/**
 * The weeks the bracket draws: from the season's playoff start through the
 * last week that has matchups.
 *
 * @param {Object} seasonData - one season of the league payload
 * @returns {number[]} week numbers, ascending
 */
export function playoffWeeks(seasonData) {
  const start = seasonData?.season?.playoff_start_week;
  if (start == null) return [];

  const played = Object.entries(seasonData?.weeks ?? {})
    .filter(([, week]) => (week?.matchups?.length ?? 0) > 0)
    .map(([number]) => Number(number))
    .filter((week) => week >= start);

  if (played.length === 0) return [];

  const weeks = [];
  for (let week = start; week <= Math.max(...played); week += 1) weeks.push(week);
  return weeks;
}

/**
 * Whether any of a season's playoff weeks has a game to draw.
 *
 * A season can have playoff weeks laid out and nothing in them: 2020's
 * standings were imported rather than played out here, so its weeks carry
 * labelled placeholders with neither side filled and no score. That is a
 * bracket with nothing in it, and it is a fact about the data rather than about
 * the year — which is what lets the bracket say so without naming 2020.
 *
 * @param {Object} seasonData - one season of the league payload
 * @param {number[]} weeks - the weeks the bracket covers
 * @returns {boolean}
 */
export function hasBracketGames(seasonData, weeks) {
  return weeks.some((week) =>
    (seasonData?.weeks?.[week]?.matchups ?? []).some(
      (matchup) =>
        matchup.team1_id != null ||
        matchup.team2_id != null ||
        matchup.team1_score != null ||
        matchup.team2_score != null,
    ),
  );
}

/**
 * What to call a round. The last one is the final, whatever number it is.
 *
 * @param {number} round - 1 for the first playoff week
 * @param {number} rounds - how many rounds the bracket has
 * @returns {string}
 */
export function roundTitle(round, rounds) {
  return ROUNDS_FROM_THE_END[rounds - round] ?? `Round ${round}`;
}

/**
 * Split a week's matchups into the bracket's three columns, by each matchup's
 * own status and in position order within a column.
 *
 * @param {Object} weekMatchups - one week of the season, or null
 * @returns {{bracket: Array, toiletBowl: Array, out: Array}}
 */
export function categorizeMatchups(weekMatchups) {
  const columns = { bracket: [], toiletBowl: [], out: [] };

  const matchups = [...(weekMatchups?.matchups ?? [])]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  for (const matchup of matchups) {
    columns[COLUMN_OF_STATUS[matchup.status] ?? DEFAULT_COLUMN].push(matchup);
  }

  return columns;
}

/**
 * The side that won a matchup, or null while it is undecided.
 *
 * A side with a score and no opponent is a BYE, and wins.
 *
 * @param {Object} matchup
 * @returns {'team1'|'team2'|null}
 */
export function getWinner(matchup) {
  if (isBye(matchup) && matchup.team2_id == null && matchup.team1_score != null) {
    return 'team1';
  }

  if (matchup.team1_score == null || matchup.team2_score == null) return null;
  return matchup.team1_score > matchup.team2_score ? 'team1' : 'team2';
}

/**
 * A season's toilet bowl final: the one toilet game in the last week that has
 * any. More than one toilet game in that week means there is no single final.
 *
 * @param {Object} seasonData - one season of the league payload
 * @returns {Object|null} the final's matchup
 */
function toiletBowlFinal(seasonData) {
  const finalWeek = playoffWeeks(seasonData)
    .filter((week) => categorizeMatchups(seasonData.weeks?.[week]).toiletBowl.length > 0)
    .pop();
  if (finalWeek == null) return null;

  const finals = categorizeMatchups(seasonData.weeks[finalWeek]).toiletBowl;
  return finals.length === 1 ? finals[0] : null;
}

/**
 * The side that lost a matchup, or null while it is undecided or a BYE.
 *
 * @param {Object} matchup
 * @returns {'team1'|'team2'|null}
 */
function getLoser(matchup) {
  const winner = getWinner(matchup);
  if (!winner) return null;

  const loser = winner === 'team1' ? 'team2' : 'team1';
  return matchup[`${loser}_id`] == null ? null : loser;
}

/**
 * Each season's toilet bowl champion: the LOSER of the toilet bowl final, so
 * a season whose final is still unplayed has no champion yet.
 *
 * @param {Object} seasons - one league's payload, keyed by year
 * @returns {Object} year -> the champion's managers
 */
export function toiletBowlChampions(seasons) {
  const championsByYear = {};

  for (const [year, seasonData] of Object.entries(seasons ?? {})) {
    if (isNaN(Number(year))) continue;

    const final = toiletBowlFinal(seasonData);
    const loser = final && getLoser(final);
    if (!loser) continue;

    const team = teamsById(seasonData).get(final[`${loser}_id`]);
    if (isPlayerTeam(team)) championsByYear[year] = managersOf(team);
  }

  return championsByYear;
}

/**
 * Each season's toilet bowl rounds per player:
 *   +1 for playing in the toilet bowl at all
 *   +1 for playing in the toilet bowl final
 *   +1 for losing that final (winning the toilet bowl)
 *
 * @param {Object} seasons - one league's payload, keyed by year
 * @returns {Object} year -> { manager name -> rounds }
 */
export function toiletBowlRounds(seasons) {
  const roundsByYear = {};

  for (const [year, seasonData] of Object.entries(seasons ?? {})) {
    if (isNaN(Number(year))) continue;

    const roundsByTeam = new Map();
    const addRound = (teamId) => {
      if (teamId == null) return;
      roundsByTeam.set(teamId, (roundsByTeam.get(teamId) ?? 0) + 1);
    };

    const toiletTeams = new Set();
    for (const week of playoffWeeks(seasonData)) {
      for (const matchup of categorizeMatchups(seasonData.weeks?.[week]).toiletBowl) {
        if (matchup.team1_id != null) toiletTeams.add(matchup.team1_id);
        if (matchup.team2_id != null) toiletTeams.add(matchup.team2_id);
      }
    }
    toiletTeams.forEach(addRound);

    const final = toiletBowlFinal(seasonData);
    if (final) {
      addRound(final.team1_id);
      addRound(final.team2_id);

      const loser = getLoser(final);
      if (loser) addRound(final[`${loser}_id`]);
    }

    const teams = teamsById(seasonData);
    const roundsByManager = {};
    for (const [teamId, rounds] of roundsByTeam) {
      const team = teams.get(teamId);
      if (!isPlayerTeam(team)) continue;
      for (const name of managersOf(team)) roundsByManager[name] = rounds;
    }

    if (Object.keys(roundsByManager).length > 0) roundsByYear[year] = roundsByManager;
  }

  return roundsByYear;
}
