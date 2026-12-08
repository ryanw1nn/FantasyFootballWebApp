// The league-scoped routes, and since Phase 7 the only ones: they speak the
// database's own terms — team ids, playoff_rounds as the rung reached, status
// rather than state, null opponents rather than "BYE". The compatibility aliases
// that spoke src/data/seasons.json's dialect were deleted once the client had
// stopped calling them, and nothing here should learn their quirks back.
//
// Every handler runs the query layer and differs from the next only in how it
// reads and writes the payload — the serializer it hands the bundle to, and the
// row reader it gives the write. Two implementations of "fetch a season" is how
// one dialect becomes two behaviours.
import express from "express";
import {
  addTeam,
  allLeagues,
  changeTeam,
  createSeason,
  importSeason,
  leagueBySlug,
  loadSeason,
  loadSeasons,
  matchupFromIds,
  pool,
  previewSeason,
  removeTeam,
  replaceWeek,
  seasonsOfLeague,
  setPlayoffs,
} from "../queries.mjs";
import {
  apiLeague,
  apiLeagues,
  apiSeason,
  apiSeasons,
  apiStandings,
  apiWeeks,
} from "../serialize-api.mjs";

export const router = express.Router();

// :slug, :year and :week go to the query layer as the strings they arrive as;
// it parses them and throws the 400 before any of them reaches the pool.

// GET every league
router.get("/api/leagues", async (req, res) => {
  res.json({ leagues: apiLeagues(await allLeagues(pool)) });
});

// GET one league and the shape of each of its seasons
router.get("/api/leagues/:slug", async (req, res) => {
  const league = await leagueBySlug(pool, req.params.slug);
  if (league === null) return res.status(404).json({ error: "League not found" });

  const seasons = await seasonsOfLeague(pool, league.slug);
  res.json(apiLeague(league, seasons));
});

// GET every season of one league, keyed by year. Three queries whatever the
// season count, so a whole league costs the same round trips as one season of
// it — which is what lets a view read a league in a single visit.
router.get("/api/leagues/:slug/seasons", async (req, res) => {
  const league = await leagueBySlug(pool, req.params.slug);
  if (league === null) return res.status(404).json({ error: "League not found" });

  // A league with no seasons is an empty object, not a 404: the league exists.
  const seasons = await seasonsOfLeague(pool, league.slug);
  const bundles = await loadSeasons(pool, seasons);

  res.json({ seasons: apiSeasons(seasons.map((season) => bundles.get(season.id))) });
});

// GET one season — teams, standings and weeks
router.get("/api/leagues/:slug/seasons/:year", async (req, res) => {
  const bundle = await loadLeagueSeason(req, res);
  if (bundle === null) return;

  res.json(apiSeason(bundle));
});

// GET one season's weeks, which is all the edit page needs
router.get("/api/leagues/:slug/seasons/:year/weeks", async (req, res) => {
  const bundle = await loadLeagueSeason(req, res);
  if (bundle === null) return;

  res.json({ weeks: apiWeeks(bundle) });
});

// UPDATE one week. server/guard.mjs has already checked for the unlock.
router.put("/api/leagues/:slug/seasons/:year/weeks/:week", async (req, res) => {
  const { matchups } = req.body ?? {};

  const bundle = await replaceWeek(
    req.params.slug,
    req.params.year,
    req.params.week,
    matchups,
    matchupFromIds
  );
  res.json({ standings: apiStandings(bundle) });
});

// GET what creating a season of :year would start from: the nearest season's
// roster, the weeks, and any warnings. A year that exists is a 409, so the
// editor learns that before the commissioner has edited anything.
router.get("/api/leagues/:slug/seasons/:year/preview", async (req, res) => {
  const league = await leagueBySlug(pool, req.params.slug);
  if (league === null) return res.status(404).json({ error: "League not found" });

  res.json(await previewSeason(league.slug, req.params.year));
});

// CREATE a season, past or present. server/guard.mjs has already checked for
// the unlock; the body is { year, drop, add, rename }, as db:season's flags.
router.post("/api/leagues/:slug/seasons", async (req, res) => {
  const created = await createSeason(req.params.slug, req.body);
  res.status(201).json(created);
});

// The roster of one season. server/guard.mjs has already checked for the
// unlock; each answers with the whole season, since an add or a remove changes
// its weeks and standings too. :teamId must be a team of that season, or 404.

// CHANGE a team in this season only: rename it, set who manages it, or both.
// The body is { teamName?, players?: [{ id } | { name }] }.
router.patch("/api/leagues/:slug/seasons/:year/teams/:teamId", async (req, res) => {
  const bundle = await changeTeam(req.params.slug, req.params.year, req.params.teamId, req.body);
  res.json(apiSeason(bundle));
});

// ADD a team. The body is { teamName, players: [{ id } | { name }] }, one
// player or two for a co-managed team.
router.post("/api/leagues/:slug/seasons/:year/teams", async (req, res) => {
  const bundle = await addTeam(req.params.slug, req.params.year, req.body);
  res.status(201).json(apiSeason(bundle));
});

// SET the playoffs: an empty bracket of 4, 6, 7 or 8 teams. The body is
// { teams, startWeek, replaceImportedStandings? }; a scored bracket is a 409.
router.put("/api/leagues/:slug/seasons/:year/playoffs", async (req, res) => {
  const bundle = await setPlayoffs(req.params.slug, req.params.year, req.body);
  res.json(apiSeason(bundle));
});

// IMPORT scores from a pasted ESPN schedule page. The body is { text, apply }.
// Without apply it is the report and writes nothing; with it, the import writes
// only if the report has no problems, and otherwise answers 409 with the report
// so the editor can list every one.
router.post("/api/leagues/:slug/seasons/:year/import", async (req, res) => {
  const report = await importSeason(req.params.slug, req.params.year, req.body);
  const refused = req.body.apply === true && report.problems.length > 0;

  if (refused) {
    return res.status(409).json({
      error: `Nothing was imported: ${report.problems.length} problem(s) to fix first.`,
      ...report,
    });
  }
  res.json(report);
});

// REMOVE a team that has no scored matchup this season; one that has is a 409.
router.delete("/api/leagues/:slug/seasons/:year/teams/:teamId", async (req, res) => {
  const bundle = await removeTeam(req.params.slug, req.params.year, req.params.teamId);
  res.json(apiSeason(bundle));
});

/**
 * The season both read routes want, or null once a 404 has been answered. An
 * unknown slug and an unknown year are separate mistakes and say so.
 */
async function loadLeagueSeason(req, res) {
  const league = await leagueBySlug(pool, req.params.slug);
  if (league === null) {
    res.status(404).json({ error: "League not found" });
    return null;
  }

  const bundle = await loadSeason(pool, league.slug, req.params.year);
  if (bundle === null) {
    res.status(404).json({ error: "Season not found" });
    return null;
  }

  return bundle;
}
