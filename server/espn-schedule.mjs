// Reads the text of ESPN's League Schedule page, copied out of a browser.
//
// Select-all on fantasy.espn.com/football/league/schedule and paste: what comes
// across is one value per line, with the site's navigation above and its footer
// below. Between them, each week starts with a header —
//
//   NFL Week 3Edit                      a regular-season week
//   Playoff Round 1 (NFL Week 15)       a playoff week, by its NFL week number
//
// — then the column titles (AWAY TEAM, TEAM MANAGER(S), Score, Score, TEAM
// MANAGER(S), HOME TEAM), then one game after another:
//
//   Welsh Wales          away team
//   (4-2-0)              its record today, not that week's
//   Brett Lewis          away manager
//   137.62               away score   } both absent for a week not played yet
//   113.14               home score   }
//   Will Friedenberger   home manager
//   Woody "skid" ...     home team
//   (2-4-0)              its record
//
// A league with an odd number of teams gives one team a week off, and ESPN
// names it after the games with its points for the week — the team only, no
// manager or record. The page breaks the line in more than one place, so all of
// these are the same bye:
//
//   Bye:Hennything is possible(133.12 Pts)
//   Bye:Danger Russ Darts (88.52 Pts)
//   Bye:                                 on its own line, the rest on the next
//   She joshin on my jefferson (88.12 Pts)
//
// A playoff week can have more than one bye — the top seeds, and a team left
// over in the consolation games — and ESPN prints "Bye:" once, with each
// further team on its own line after it:
//
//   Bye:
//   Top Seed
//   Achane Saw Massacre(91.1 Pts)
//
// A line ending in "(… Pts)" is never part of a game, so it is read as a bye
// wherever it falls.
//
// Blank lines fall wherever the page's layout put them, so they are dropped and
// carry no meaning. A week not yet seeded reads "Matchups to be determined" and
// nothing else.
//
// A playoff week is read like any other. ESPN lists playoff and consolation
// games in one list with nothing to tell them apart, plus a "Bye:" line for the
// top seeds, so the week says only who played whom and for how much: whether a
// game is Playoff, Toilet Bowl or Out is set in the editor afterwards (the
// importer leaves each row's status alone, and a new bracket's rows start with
// none). A seed's bye may come without points.
//
// Nothing here knows about the database. It turns the text into weeks of games
// and reports what it could not read, with the line it was on; whether a name
// is on the roster is the importer's question.

const REGULAR_WEEK = /^NFL Week (\d{1,2})(?:Edit)?$/;
const PLAYOFF_WEEK = /^Playoff Round (\d{1,2}) \(NFL Week (\d{1,2})\)$/;
const RECORD = /^\(\d+-\d+-\d+\)$/;
const SCORE = /^\d{1,3}(?:\.\d{1,2})?$/;
const BYE_LABEL = "Bye:";
const BYE = /^Bye:\s*(.+?)\s*(?:\((\d{1,3}(?:\.\d{1,2})?) Pts\))?$/;
// A further bye under the same "Bye:" label: the team and its points, no label.
const MORE_BYE = /^(.+?)\s*\((\d{1,3}(?:\.\d{1,2})?) Pts\)$/;

const COLUMN_TITLES = new Set(["AWAY TEAM", "TEAM MANAGER(S)", "Score", "HOME TEAM"]);
const TO_BE_DETERMINED = "Matchups to be determined";

/** The first line of the page's footer, where the last week ends. */
const FOOTER = "Fantasy Football Support";

/**
 * `{ year, weeks, problems }`. A week is `{ week, playoff, line, determined,
 * complete, games, byes }`; a game is `{ line, away, home }`, and a side is `{ team, manager,
 * score }` with the score a number or null. A bye is `{ line, team, score }`. A problem is `{ line, message }`,
 * line counted from 1 in the pasted text, or null when it belongs to no line.
 */
export function parseSchedule(text) {
  const lines = text.split(/\r?\n/).map((value, index) => ({ value: value.trim(), line: index + 1 }));
  const problems = [];

  const year = seasonYear(lines, problems);
  const sections = weekSections(lines);

  if (sections.length === 0) {
    problems.push({
      line: null,
      message:
        "No weeks found. Copy the whole League Schedule page (select all), with " +
        '"All" chosen under Team Schedule.',
    });
  }

  const weeks = sections.map((section) => readWeek(section, problems));

  const seen = new Set();
  for (const week of weeks) {
    if (seen.has(week.week)) {
      problems.push({ line: week.line, message: `Week ${week.week} appears twice in the paste.` });
    }
    seen.add(week.week);
  }

  return { year, weeks, problems };
}

/** The year under "Season:", which the page prints on a line of its own. */
function seasonYear(lines, problems) {
  const label = lines.findIndex((entry) => entry.value === "Season:");
  const value = label === -1 ? undefined : lines.slice(label + 1).find((entry) => entry.value !== "");

  if (value === undefined || !/^\d{4}$/.test(value.value)) {
    problems.push({
      line: label === -1 ? null : lines[label].line,
      message: 'Could not find the season\'s year (the "Season:" line near the top of the page).',
    });
    return null;
  }
  return Number(value.value);
}

/** Each week's header and the non-blank lines under it, up to the next header or the footer. */
function weekSections(lines) {
  const sections = [];
  let current = null;

  for (const entry of lines) {
    if (entry.value === FOOTER && current !== null) break;

    const regular = entry.value.match(REGULAR_WEEK);
    const playoff = entry.value.match(PLAYOFF_WEEK);

    if (regular || playoff) {
      current = {
        week: Number(regular ? regular[1] : playoff[2]),
        playoff: Boolean(playoff),
        line: entry.line,
        body: [],
      };
      sections.push(current);
      continue;
    }

    if (current !== null && entry.value !== "") current.body.push(entry);
  }

  return sections;
}

function readWeek(section, problems) {
  const body = section.body.filter((entry) => !COLUMN_TITLES.has(entry.value));
  const week = {
    week: section.week,
    playoff: section.playoff,
    line: section.line,
    determined: !body.some((entry) => entry.value === TO_BE_DETERMINED),
    // False when a game could not be read: the games after it are unknown, so
    // nothing can be said about who is missing from the week.
    complete: true,
    games: [],
    byes: [],
  };
  if (!week.determined) return week;

  let i = 0;
  while (i < body.length) {
    const bye = readBye(body, i);
    if (bye !== null) {
      week.byes.push(bye.bye);
      i = bye.next;
      continue;
    }

    const game = readGame(body, i);
    if (game === null) {
      problems.push({
        line: body[i].line,
        message:
          `Week ${section.week}: could not read a game starting at "${body[i].value}". ` +
          `Expected team, (record), manager, two scores, manager, team, (record).`,
      });
      week.complete = false;
      break;
    }
    week.games.push(game.game);
    i = game.next;
  }

  return week;
}

/** A bye from position `i` — on one line, split after "Bye:", or a further team under it — or null. */
function readBye(body, i) {
  const first = body[i].value;

  if (!first.startsWith(BYE_LABEL)) {
    const more = first.match(MORE_BYE);
    if (more === null) return null;
    return { bye: { line: body[i].line, team: more[1], score: Number(more[2]) }, next: i + 1 };
  }

  const split = first === BYE_LABEL && body[i + 1] !== undefined;
  const match = (split ? `${first}${body[i + 1].value}` : first).match(BYE);
  if (match === null) return null;

  return {
    bye: {
      line: body[i].line,
      team: match[1],
      score: match[2] === undefined ? null : Number(match[2]),
    },
    next: i + (split ? 2 : 1),
  };
}

/** One game from position `i`, or null when the lines there are not one. */
function readGame(body, i) {
  const value = (offset) => body[i + offset]?.value;
  const isName = (offset) => {
    const v = value(offset);
    return v !== undefined && !RECORD.test(v) && !SCORE.test(v);
  };

  if (!isName(0) || !RECORD.test(value(1) ?? "") || !isName(2)) return null;

  const scored = SCORE.test(value(3) ?? "") && SCORE.test(value(4) ?? "");
  const home = scored ? 5 : 3;

  if (!isName(home) || !isName(home + 1) || !RECORD.test(value(home + 2) ?? "")) return null;

  return {
    game: {
      line: body[i].line,
      away: { team: value(0), manager: value(2), score: scored ? Number(value(3)) : null },
      home: { team: value(home + 1), manager: value(home), score: scored ? Number(value(4)) : null },
    },
    next: i + home + 3,
  };
}
