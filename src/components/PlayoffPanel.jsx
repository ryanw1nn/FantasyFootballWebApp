import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Trophy } from 'lucide-react';

import { ApiError, setPlayoffs } from '../api/client';

/** The sizes the server accepts (db/playoff-bracket.mjs). */
const PLAYOFF_SIZES = [4, 6, 7, 8];
const DEFAULT_SIZE = 6;

/**
 * PlayoffPanel Component
 *
 * Sets how many teams a season's playoffs have and which week they start. The
 * server replaces the playoff weeks with an empty bracket of that size, and lays
 * out the regular season too if the season has no weeks. It refuses once a
 * playoff game has a score.
 *
 * A season whose standings were entered by hand can be set up the same way.
 * That makes its scores editable, and its table is computed from them from the
 * first save on, so it asks for a tick first.
 *
 * `onChanged(season)` gets the season as it now stands; `onSessionEnded()` runs
 * on a 401.
 */
export default function PlayoffPanel({ slug, year, season, weeks, onChanged, onSessionEnded }) {
  const hasWeeks = Object.keys(weeks).length > 0;
  const firstPossibleWeek = season.regular_season_weeks + 1;
  const isImported = season.standings_are_imported;

  const [open, setOpen] = useState(!hasWeeks);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const [startWeek, setStartWeek] = useState(String(season.playoff_start_week));
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setOpen(!hasWeeks);
    setSize(bracketSize(weeks, season.playoff_start_week) ?? DEFAULT_SIZE);
    setStartWeek(String(season.playoff_start_week));
    setAccepted(false);
    setError('');
    // Only when another season, or a newly saved shape, is loaded: typing into
    // a week must not reset the form.
  }, [year, season]);

  async function apply() {
    if (
      hasWeeks &&
      !window.confirm(
        `Replace ${year}'s playoff weeks with an empty ${size}-team bracket? ` +
          `Playoff pairings and labels, and any unsaved changes on this page, will be lost.`
      )
    ) {
      return;
    }

    setBusy(true);
    setError('');
    try {
      onChanged(
        await setPlayoffs(slug, year, {
          teams: size,
          startWeek: Number(startWeek),
          replaceImportedStandings: isImported && accepted,
        })
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionEnded();
        return;
      }
      console.error('Failed to set playoffs:', err);
      setError(err instanceof ApiError ? err.message : 'Network error while setting the playoffs');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white rounded-lg shadow-md overflow-hidden mb-6">
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-6 py-4 flex items-center gap-3 hover:bg-gray-50 transition-colors"
      >
        {open ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
        <h2 className="text-lg font-semibold text-gray-900">{year} playoffs</h2>
        <span className="text-sm text-gray-500">
          {hasWeeks ? 'Bracket size and first week' : 'Set up the weeks and bracket'}
        </span>
      </button>

      {open && (
        <div className="px-6 py-4 border-t border-gray-200 space-y-4">
          <div className="flex flex-wrap gap-4">
            <label className="text-sm font-medium text-gray-700">
              Playoff teams
              <select
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
                className="mt-1 block px-3 py-2 border border-gray-300 rounded bg-white"
              >
                {PLAYOFF_SIZES.map((option) => (
                  <option key={option} value={option}>{option} teams</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-gray-700">
              First playoff week
              <input
                type="number"
                min={firstPossibleWeek}
                value={startWeek}
                onChange={(e) => setStartWeek(e.target.value)}
                className="mt-1 block w-32 px-3 py-2 border border-gray-300 rounded"
              />
            </label>
          </div>

          <p className="text-sm text-gray-600">
            The regular season is weeks 1–{season.regular_season_weeks}. A week between it and the
            first playoff week is left out, so a play-in round there doesn't count. Games outside
            the bracket start as Out; switch any to Toilet Bowl in its week.
          </p>

          {isImported && (
            <label className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
                className="mt-1"
              />
              <span>
                {year}'s standings were entered by hand. I'll re-enter its scores: from the first
                saved week, they replace its records, playoff results and titles.
              </span>
            </label>
          )}

          {error && <div className="p-3 rounded-lg bg-red-100 text-red-800 text-sm">{error}</div>}

          <div className="flex justify-end">
            <button
              onClick={apply}
              disabled={busy || startWeek === '' || (isImported && !accepted)}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:bg-gray-400 transition-colors flex items-center gap-2 text-sm"
            >
              <Trophy size={16} />
              {busy ? 'Saving...' : hasWeeks ? 'Replace bracket' : 'Set up weeks'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The size of the bracket a season has now, or null if it isn't one on offer.
 * A first round of two games is four teams; one of four rows is eight, less one
 * for each BYE.
 */
function bracketSize(weeks, startWeek) {
  const firstRound = (weeks[startWeek]?.matchups ?? []).filter((m) => m.status === 'playoff');
  const byes = firstRound.filter((m) => /\bbye\b/i.test(m.label ?? '')).length;
  const size = firstRound.length * 2 - byes;
  return PLAYOFF_SIZES.includes(size) ? size : null;
}
