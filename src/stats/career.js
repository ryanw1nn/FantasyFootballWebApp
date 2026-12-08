// ==================================
// stats/career.js
// ==================================

/**
 * One player's games and awards across one league's seasons.
 *
 * Pure: the filtering, the head-to-head table and the notable games stay in
 * the component, and read only the games this module emits.
 */

import { isBye, isPlayerTeam, joinStandings, managersOf, ownerLabel, regularSeasonIsOver, teamsById } from './league';

/**
 * The ids a player managed in one season, alone or with a co-manager. A team id
 * belongs to a season, not to a person, so this is asked again for every year.
 *
 * The match is on the team's managers, never on the label: a botted slot is not
 * a person, so `/players/Botted Season` finds nothing and gets the empty state,
 * and "Alex & Blake" is two people's page, not a third.
 */
function teamIdsFor(seasonData, playerName) {
  const ids = new Set();
  for (const team of seasonData?.teams ?? []) {
    if (managersOf(team).includes(playerName)) ids.add(team.id);
  }
  return ids;
}

/**
 * Every game a player played, oldest season first.
 *
 * BYE weeks and games without two scores above zero are skipped, so a game here
 * is always a result. Zero means unplayed, the same rule db/standings.mjs books
 * a record by: without it a 0-0 placeholder reads as a tie.
 *
 * @param {Object} allData - one league's seasons, keyed by year
 * @param {string} playerName
 * @returns {Array} a game per matchup the player appeared in
 */
export function playerGames(allData, playerName) {
  const games = [];

  Object.entries(allData)
  .filter(([year]) => !isNaN(Number(year)))
  .forEach(([year, seasonData]) => {
    const weeks = seasonData?.weeks || {};
    const teams = teamsById(seasonData);
    const playoffStart = seasonData?.season?.playoff_start_week ?? Infinity;
    const mine = teamIdsFor(seasonData, playerName);
    if (mine.size === 0) return; // not in this season at all

    // Process each teams matchups
    Object.entries(weeks).forEach(([weekNum, weekData]) => {
      const matchups = weekData?.matchups || [];

      matchups.forEach((matchup) => {
        const { team1_id, team1_score, team2_id, team2_score, status, label } = matchup;

        // The week decides regular or not, and a playoff game with no status is
        // an Out game: the buckets db/standings.mjs and the bracket use.
        const gameType = Number(weekNum) < playoffStart ? 'regular' : status ?? 'out';

        // Check if player is in this matchup
        let isTeam1 = team1_id != null && mine.has(team1_id);
        let isTeam2 = team2_id != null && mine.has(team2_id);

        if (!isTeam1 && !isTeam2) return; // Player not involved
        if (isBye(matchup)) return; // Skip BYE weeks

        // The opponent is keyed by its label, not its id: ids are new every
        // season, and a head-to-head record spans them.
        const opponentTeam = teams.get(isTeam1 ? team2_id : team1_id);
        const opponent = ownerLabel(opponentTeam);
        const playerScore = isTeam1 ? team1_score : team2_score;
        const opponentScore = isTeam1 ? team2_score : team1_score;

        // Only include games that were played
        if (!(playerScore > 0 && opponentScore > 0)) return;

        // Determine result
        let result = 'tie';
        if (playerScore > opponentScore) result = 'win';
        else if (playerScore < opponentScore) result = 'loss';

        games.push({
          year: Number(year),
          week: Number(weekNum),
          opponent,
          // The opponent's own status, so the page can switch botted seasons
          // off by default without reading its label for the word.
          opponentStatus: opponentTeam?.status ?? null,
          playerScore: Number(playerScore),
          opponentScore: Number(opponentScore),
          result,
          gameType,
          label: label || null,
          margin: Math.abs(playerScore - opponentScore)
        });
      });
    });
  });

  return games;
}

/**
 * The longest winning and losing streaks in a run of games, ranked together.
 *
 * A streak carries over from one season to the next, and a tie ends it. One
 * game is not a streak. Streaks of equal length list the most recent first.
 *
 * @param {Array} games - the playerGames that count, oldest first
 * @param {number} [limit]
 * @returns {Array<{result: 'win'|'loss', length: number, start: Object, end: Object}>}
 */
export function longestStreaks(games, limit = 5) {
  const streaks = [];
  let current = null;

  for (const game of games) {
    if (current?.result === game.result) {
      current.length += 1;
      current.end = game;
    } else {
      current = { result: game.result, length: 1, start: game, end: game };
      streaks.push(current);
    }
  }

  return streaks
    .filter((streak) => streak.result !== 'tie' && streak.length > 1)
    .reverse() // newest first, which the stable sort keeps within a length
    .sort((a, b) => b.length - a.length)
    .slice(0, limit);
}

/**
 * A player's championships, playoff rounds and points-for titles.
 *
 * @param {Object} allData - one league's seasons, keyed by year
 * @param {string} playerName
 * @returns {{regularSeasonChampionships: Array, playoffChampionships: Array, playoffRounds: number, pfTitles: Array}}
 */
export function playerAwards(allData, playerName) {
  const awards = {
    regularSeasonChampionships: [],
    playoffChampionships: [],
    playoffRounds: 0,
    pfTitles: [],
  };

  const pfLeadersByYear = {};
  Object.entries(allData)
  .filter(([year]) => !isNaN(Number(year)))
  .forEach(([year, seasonData]) => {
    // No PF title until the regular season is over.
    if (!regularSeasonIsOver(seasonData)) return;

    const standings = joinStandings(seasonData);
    let maxPF = -1;
    let pfLeader = null;

    standings.forEach(team => {
      // A botted slot cannot hold an award, as in seasonLeaders.
      if (!isPlayerTeam(team)) return;
      if((team.pf || 0) > maxPF) {
        maxPF = team.pf || 0;
        pfLeader = managersOf(team);
      }
    });

    pfLeadersByYear[year] = pfLeader;
  });

  Object.entries(allData)
  .filter(([year]) => !isNaN(Number(year)))
  .forEach(([year, seasonData]) => {
    const teams = seasonData?.teams || [];
    const playerSeasonData = teams.find(t => managersOf(t).includes(playerName));
    if (!playerSeasonData) return;

    if(pfLeadersByYear[year]?.includes(playerName)) {
      awards.pfTitles.push(Number(year));
    }

    if (playerSeasonData.is_regular_champ) {
      awards.regularSeasonChampionships.push(Number(year));
    }

    // The same key the all-time table now sums, which is what makes the two
    // pages agree about a champion's rounds for the first time.
    awards.playoffRounds += playerSeasonData.playoff_rounds || 0;

    if (playerSeasonData.is_playoff_champ) {
      awards.playoffChampionships.push(Number(year));
    }
  });

  return awards;
}
