// ==================================
// stats/records.js
// ==================================

/**
 * League records: the best and worst games, scores, weeks and runs across a
 * set of seasons. The season view passes one season, the all-time view passes
 * every season left on, and the same functions answer both.
 *
 * Regular season, playoff and toilet bowl games count. Out games never do:
 * they decide nothing. Nor do games against a botted slot: nobody managed it,
 * so its scores and the margins against it are no one's record. Nor do BYEs,
 * or games without two scores above zero (the unplayed rule db/standings.mjs
 * uses).
 *
 * Pure: plain data in, plain data out.
 */

import { isBye, managersOf, ownerLabel, teamsById } from './league';

/** How many places a list shows before ties are counted. */
const TOP = 5;

/** A list never grows past this, however many share the last place. */
const MAX_ROWS = 8;

/** Fewest games a team needs before its consistency is ranked. */
const MIN_GAMES = { season: 3, allTime: 10 };

/** Scores are stored to two decimals; compare them there, not in floats. */
const cents = (value) => Math.round(value * 100);

const yearsOf = (seasons) =>
  Object.keys(seasons ?? {}).filter((year) => !isNaN(Number(year)));

/** Newest first: the tie-break every list uses. */
const newestFirst = (a, b) => b.year - a.year || b.week - a.week;

/**
 * Every played game, oldest first.
 *
 * @param {Object} seasons - one league's seasons, keyed by year
 * @returns {Array<{year, week, gameType, sides: [Object, Object]}>}
 */
export function leagueGames(seasons) {
  const games = [];

  for (const year of yearsOf(seasons)) {
    const seasonData = seasons[year];
    const teams = teamsById(seasonData);
    const playoffStart = seasonData?.season?.playoff_start_week ?? Infinity;

    for (const [weekNum, weekData] of Object.entries(seasonData?.weeks ?? {})) {
      const week = Number(weekNum);

      for (const matchup of weekData?.matchups ?? []) {
        const { team1_id, team2_id, status } = matchup;
        if (isBye(matchup) || team1_id == null || team2_id == null) continue;

        const score1 = Number(matchup.team1_score);
        const score2 = Number(matchup.team2_score);
        if (!(score1 > 0 && score2 > 0)) continue;

        const isBotted = (id) => teams.get(id)?.status === 'botted';
        if (isBotted(team1_id) || isBotted(team2_id)) continue;

        const side = (id, score) => {
          const team = teams.get(id);
          return {
            teamId: id,
            label: ownerLabel(team) ?? 'Unknown',
            teamName: team?.team_name ?? null,
            managers: managersOf(team),
            score,
          };
        };

        // The same buckets career.js and the bracket use.
        const gameType = week < playoffStart ? 'regular' : status ?? 'out';
        if (gameType === 'out') continue;

        games.push({
          year: Number(year),
          week,
          gameType,
          sides: [side(team1_id, score1), side(team2_id, score2)],
        });
      }
    }
  }

  return games.sort((a, b) => a.year - b.year || a.week - b.week);
}

/**
 * The top of a list, with everyone tied for a place kept in it.
 *
 * Ranks are competition ranks (1, 2, 2, 4). Rows whose rank is within TOP are
 * kept; if ties push the list past MAX_ROWS it is cut and the rest counted.
 *
 * @param {Array} items
 * @param {(item) => number} valueOf
 * @param {'desc'|'asc'} direction
 * @returns {{rows: Array<{rank: number, item: Object}>, moreTied: number}}
 */
export function rankTop(items, valueOf, direction = 'desc') {
  const sign = direction === 'desc' ? -1 : 1;
  const sorted = [...items].sort(
    (a, b) => sign * (cents(valueOf(a)) - cents(valueOf(b))) || newestFirst(a, b)
  );

  const ranked = [];
  sorted.forEach((item, i) => {
    const previous = ranked[i - 1];
    const tied = previous && cents(valueOf(previous.item)) === cents(valueOf(item));
    ranked.push({ rank: tied ? previous.rank : i + 1, item });
  });

  const kept = ranked.filter(({ rank }) => rank <= TOP);
  if (kept.length <= MAX_ROWS) return { rows: kept, moreTied: 0 };
  return { rows: kept.slice(0, TOP), moreTied: kept.length - TOP };
}

// ------------------------------------------------------------------
// Games
// ------------------------------------------------------------------

/** A game seen from its winner's side, or team1's on a tie. */
function asResult(game) {
  const [one, two] = game.sides;
  const [winner, loser] = one.score >= two.score ? [one, two] : [two, one];
  return {
    id: `${game.year}-${game.week}-${one.teamId}-${two.teamId}`,
    year: game.year,
    week: game.week,
    gameType: game.gameType,
    winner,
    loser,
    tie: cents(one.score) === cents(two.score),
    margin: winner.score - loser.score,
    total: winner.score + loser.score,
  };
}

/** One team's score in one game. */
function teamScores(games) {
  return games.flatMap((game) =>
    game.sides.map((side, i) => {
      const opponent = game.sides[1 - i];
      const diff = cents(side.score) - cents(opponent.score);
      return {
        id: `${game.year}-${game.week}-${side.teamId}`,
        year: game.year,
        week: game.week,
        gameType: game.gameType,
        team: side,
        opponent,
        result: diff > 0 ? 'win' : diff < 0 ? 'loss' : 'tie',
      };
    })
  );
}

// ------------------------------------------------------------------
// Weeks
// ------------------------------------------------------------------

/** Each week's scores together: the league's average, high and low. */
function leagueWeeks(scores) {
  const byWeek = new Map();
  for (const score of scores) {
    const key = `${score.year}-${score.week}`;
    if (!byWeek.has(key)) byWeek.set(key, { year: score.year, week: score.week, scores: [] });
    byWeek.get(key).scores.push(score);
  }

  return [...byWeek.values()].map((week) => {
    const sorted = [...week.scores].sort((a, b) => b.team.score - a.team.score);
    const sum = sorted.reduce((total, s) => total + s.team.score, 0);
    return {
      id: `${week.year}-${week.week}`,
      year: week.year,
      week: week.week,
      teams: sorted.length,
      average: sum / sorted.length,
      high: sorted[0],
      low: sorted[sorted.length - 1],
    };
  });
}

// ------------------------------------------------------------------
// Per team (season) or per player (all time)
// ------------------------------------------------------------------

/**
 * Who a score is credited to. A season ranks teams; all time ranks people,
 * crediting every manager of a co-managed team, as every career total does.
 * A botted slot is nobody, so it is left out of all-time rankings.
 */
function creditsFor(team, byPlayer) {
  if (!byPlayer) return [{ key: `team:${team.teamId}`, label: team.label, teamName: team.teamName }];
  return team.managers.map((name) => ({ key: `player:${name}`, label: name, teamName: null }));
}

function groupScores(scores, byPlayer) {
  const groups = new Map();
  for (const score of scores) {
    for (const credit of creditsFor(score.team, byPlayer)) {
      if (!groups.has(credit.key)) groups.set(credit.key, { ...credit, scores: [] });
      groups.get(credit.key).scores.push(score);
    }
  }
  return [...groups.values()];
}

/**
 * All-play: each score against every other score that week. Expected wins
 * are the all-play win share of each game, summed; luck is actual wins
 * (a tie is half) minus expected.
 */
function luckTable(scores, byPlayer) {
  const weekScores = new Map();
  for (const score of scores) {
    const key = `${score.year}-${score.week}`;
    if (!weekScores.has(key)) weekScores.set(key, []);
    weekScores.get(key).push(cents(score.team.score));
  }

  return groupScores(scores, byPlayer).map((group) => {
    let apWins = 0;
    let apLosses = 0;
    let apTies = 0;
    let expected = 0;
    let actual = 0;
    let wins = 0;
    let losses = 0;
    let ties = 0;

    for (const score of group.scores) {
      const mine = cents(score.team.score);
      const others = [...weekScores.get(`${score.year}-${score.week}`)];
      others.splice(others.indexOf(mine), 1);

      const beat = others.filter((other) => mine > other).length;
      const lost = others.filter((other) => mine < other).length;
      const even = others.length - beat - lost;
      apWins += beat;
      apLosses += lost;
      apTies += even;
      if (others.length > 0) expected += (beat + even / 2) / others.length;

      if (score.result === 'win') { actual += 1; wins += 1; }
      else if (score.result === 'loss') losses += 1;
      else { actual += 0.5; ties += 1; }
    }

    const apGames = apWins + apLosses + apTies;
    const last = group.scores[group.scores.length - 1];
    return {
      id: group.key,
      key: group.key,
      label: group.label,
      teamName: group.teamName,
      year: last.year,
      week: last.week,
      record: { wins, losses, ties },
      allPlay: { wins: apWins, losses: apLosses, ties: apTies },
      allPlayPct: apGames ? (apWins + apTies / 2) / apGames : 0,
      expected,
      luck: actual - expected,
    };
  });
}

function consistencyTable(scores, byPlayer, minGames) {
  return groupScores(scores, byPlayer)
    .filter((group) => group.scores.length >= minGames)
    .map((group) => {
      const values = group.scores.map((s) => s.team.score);
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
      const last = group.scores[group.scores.length - 1];
      return {
        id: group.key,
        key: group.key,
        label: group.label,
        teamName: group.teamName,
        year: last.year,
        week: last.week,
        games: values.length,
        mean,
        stdDev: Math.sqrt(variance),
      };
    });
}

/**
 * Runs of wins and of losses. A tie ends a run, and a run carries over from
 * one season to the next. One game is not a streak.
 */
function streakTable(scores, byPlayer) {
  const streaks = [];

  for (const group of groupScores(scores, byPlayer)) {
    let current = null;
    for (const score of group.scores) {
      if (current?.result === score.result) {
        current.length += 1;
        current.end = score;
      } else {
        current = {
          key: group.key,
          label: group.label,
          teamName: group.teamName,
          result: score.result,
          length: 1,
          start: score,
          end: score,
        };
        streaks.push(current);
      }
    }
  }

  return streaks
    .filter((streak) => streak.result !== 'tie' && streak.length > 1)
    // rankTop breaks ties on year and week: the run's end. A run is the same
    // run however long it grows, so its id is where it started.
    .map((streak) => ({
      ...streak,
      id: `${streak.key}-${streak.start.year}-${streak.start.week}`,
      year: streak.end.year,
      week: streak.end.week,
    }));
}

// ------------------------------------------------------------------
// The lot
// ------------------------------------------------------------------

/** The lists for a set of games: what leagueRecords returns, less the extras. */
function recordsFromGames(games, byPlayer) {
  const results = games.map(asResult);
  const scores = teamScores(games); // oldest first, which streaks rely on
  const weeks = leagueWeeks(scores);
  const luck = luckTable(scores, byPlayer);
  const consistency = consistencyTable(scores, byPlayer, byPlayer ? MIN_GAMES.allTime : MIN_GAMES.season);
  const streaks = streakTable(scores, byPlayer);
  const decided = results.filter((r) => !r.tie);

  return {
    blowouts: rankTop(results, (r) => r.margin, 'desc'),
    closest: rankTop(results, (r) => r.margin, 'asc'),
    highScores: rankTop(scores, (s) => s.team.score, 'desc'),
    lowScores: rankTop(scores, (s) => s.team.score, 'asc'),
    unluckiestLosses: rankTop(decided, (r) => r.loser.score, 'desc'),
    luckiestWins: rankTop(decided, (r) => r.winner.score, 'asc'),
    shootouts: rankTop(results, (r) => r.total, 'desc'),
    snoozers: rankTop(results, (r) => r.total, 'asc'),
    bestWeeks: rankTop(weeks, (w) => w.average, 'desc'),
    worstWeeks: rankTop(weeks, (w) => w.average, 'asc'),
    luckiest: rankTop(luck, (t) => t.luck, 'desc'),
    unluckiest: rankTop(luck, (t) => t.luck, 'asc'),
    steadiest: rankTop(consistency, (t) => t.stdDev, 'asc'),
    wildest: rankTop(consistency, (t) => t.stdDev, 'desc'),
    winStreaks: rankTop(streaks.filter((s) => s.result === 'win'), (s) => s.length, 'desc'),
    lossStreaks: rankTop(streaks.filter((s) => s.result === 'loss'), (s) => s.length, 'desc'),
  };
}

/**
 * The league's most recent week with a counted game, across every season.
 *
 * @param {Object} seasons - one league's seasons, keyed by year
 * @returns {{year: number, week: number}|null}
 */
export function latestRecordWeek(seasons) {
  const games = leagueGames(seasons);
  const last = games[games.length - 1];
  return last ? { year: last.year, week: last.week } : null;
}

/**
 * Which entries the latest week put on each list: the ids on a list now that
 * were not on it before that week was played. An entry that only moved up is
 * not new; a team that climbed onto the luck table, or a run that grew long
 * enough to make the streaks, is.
 *
 * Nothing is new when the latest week is not in these games (an older season,
 * or the newest one hidden), or when it is the only week (everything would be).
 */
function newEntriesIn(games, records, byPlayer, latest) {
  const isLatest = (g) => g.year === latest?.year && g.week === latest?.week;
  if (!games.some(isLatest)) return {};

  const before = games.filter((g) => !isLatest(g));
  if (before.length === 0) return {};

  const prior = recordsFromGames(before, byPlayer);
  const entries = {};
  for (const [key, ranked] of Object.entries(records)) {
    const had = new Set(prior[key].rows.map(({ item }) => item.id));
    const added = ranked.rows.map(({ item }) => item.id).filter((id) => !had.has(id));
    if (added.length > 0) entries[key] = new Set(added);
  }
  return entries;
}

/**
 * Every records list for a set of seasons.
 *
 * @param {Object} seasons - one league's seasons, keyed by year
 * @param {{byPlayer?: boolean, latest?: {year, week}|null}} [options] - rank
 *   people across seasons rather than teams; the league's latest week, whose
 *   additions are reported in `newEntries`
 * @returns {Object|null} the lists, `gameCount`, and `newEntries` (list key →
 *   Set of entry ids), or null when no game has been played
 */
export function leagueRecords(seasons, { byPlayer = false, latest = null } = {}) {
  const games = leagueGames(seasons);
  if (games.length === 0) return null;

  const records = recordsFromGames(games, byPlayer);
  return {
    ...records,
    gameCount: games.length,
    latest,
    newEntries: newEntriesIn(games, records, byPlayer, latest),
  };
}

// ------------------------------------------------------------------
// One player
// ------------------------------------------------------------------

/** 1 for the best, ties sharing a place, as rankTop counts. */
function placeOf(rows, mine, valueOf, direction) {
  const sign = direction === 'desc' ? 1 : -1;
  const tenths = (row) => Math.round(valueOf(row) * 10);
  return 1 + rows.filter((row) => sign * (tenths(row) - tenths(mine)) > 0).length;
}

/**
 * A player's line from the all-time luck and consistency tables, with where
 * it ranks among everyone's. The same games the records panel counts, so the
 * two pages agree: out games and botted teams left out.
 *
 * @param {Object} seasons - one league's seasons, keyed by year
 * @param {string} playerName
 * @returns {Object|null} null when the player has no counted game
 */
export function playerRecordStats(seasons, playerName) {
  const games = leagueGames(seasons);
  if (games.length === 0) return null;

  const scores = teamScores(games);
  const key = `player:${playerName}`;
  const luck = luckTable(scores, true);
  const mine = luck.find((row) => row.key === key);
  if (!mine) return null;

  const consistency = consistencyTable(scores, true, MIN_GAMES.allTime);
  const steady = consistency.find((row) => row.key === key) ?? null;

  return {
    record: mine.record,
    allPlay: mine.allPlay,
    allPlayPct: mine.allPlayPct,
    expected: mine.expected,
    luck: mine.luck,
    luckPlace: placeOf(luck, mine, (row) => row.luck, 'desc'),
    players: luck.length,
    consistency: steady && {
      mean: steady.mean,
      stdDev: steady.stdDev,
      games: steady.games,
      place: placeOf(consistency, steady, (row) => row.stdDev, 'asc'),
      players: consistency.length,
    },
    minGames: MIN_GAMES.allTime,
  };
}
