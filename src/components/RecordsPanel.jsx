import React, { useMemo, useState } from 'react';
import { Award } from 'lucide-react';

import { leagueRecords } from '../stats/records';

const GAME_TYPE_LABEL = {
  playoff: 'Playoffs',
  toilet: 'Toilet Bowl',
};

const GAME_TYPE_STYLE = {
  playoff: 'bg-amber-50 text-amber-700 border-amber-200',
  toilet: 'bg-stone-100 text-stone-600 border-stone-300',
};

const pts = (value) => value.toFixed(2);
const signed = (value) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;
const margin = (r) => (r.tie ? 'Tie' : `+${pts(r.margin)}`);
const record = ({ wins, losses, ties }) => `${wins}-${losses}${ties ? `-${ties}` : ''}`;

function GameTypeBadge({ type }) {
  if (!type || type === 'regular') return null;
  return (
    <span className={`ml-1.5 inline-block px-1.5 py-px rounded text-[10px] font-semibold border ${GAME_TYPE_STYLE[type]}`}>
      {GAME_TYPE_LABEL[type]}
    </span>
  );
}

// ------------------------------------------------------------------
// How each kind of row reads. `when` is "Wk 7" in a season, "2023 · Wk 7"
// across seasons.
// ------------------------------------------------------------------

const gameRow = (valueOf) => (r, when) => ({
  title: (
    <>
      <span className="font-semibold">{r.winner.label}</span>
      <span className="text-slate-500"> {pts(r.winner.score)} – {pts(r.loser.score)} </span>
      <span className="font-semibold">{r.loser.label}</span>
    </>
  ),
  meta: <>{when(r)}<GameTypeBadge type={r.gameType} /></>,
  value: valueOf(r),
});

const scoreRow = (s, when) => ({
  title: <span className="font-semibold">{s.team.label}</span>,
  meta: (
    <>
      {when(s)} · {s.result === 'win' ? 'W' : s.result === 'loss' ? 'L' : 'T'} vs {s.opponent.label}{' '}
      ({pts(s.opponent.score)})
      <GameTypeBadge type={s.gameType} />
    </>
  ),
  value: pts(s.team.score),
});

const weekRow = (w, when) => ({
  title: <span className="font-semibold">{when(w)}</span>,
  meta: <>High {w.high.team.label} {pts(w.high.team.score)} · Low {w.low.team.label} {pts(w.low.team.score)}</>,
  value: pts(w.average),
});

const luckRow = (t) => ({
  title: <span className="font-semibold">{t.label}</span>,
  meta: <>{record(t.record)} actual · {t.expected.toFixed(1)} expected wins · all-play {record(t.allPlay)}</>,
  value: signed(t.luck),
});

const consistencyRow = (t) => ({
  title: <span className="font-semibold">{t.label}</span>,
  meta: <>Avg {t.mean.toFixed(1)} over {t.games} games</>,
  value: `±${t.stdDev.toFixed(1)}`,
});

const streakRow = (s, when) => ({
  title: <span className="font-semibold">{s.label}</span>,
  meta: <>{when(s.start)} → {when(s.end)}</>,
  value: `${s.length} ${s.result === 'win' ? 'W' : 'L'}`,
});

const TABS = [
  {
    id: 'margins',
    label: 'Margins',
    lists: [
      { key: 'blowouts', title: 'Biggest Blowouts', row: gameRow(margin) },
      { key: 'closest', title: 'Closest Games', row: gameRow(margin) },
    ],
  },
  {
    id: 'scores',
    label: 'Team Scores',
    lists: [
      { key: 'highScores', title: 'Highest Scores', row: scoreRow },
      { key: 'lowScores', title: 'Lowest Scores', row: scoreRow },
    ],
  },
  {
    id: 'heartbreak',
    label: 'Heartbreakers',
    lists: [
      { key: 'unluckiestLosses', title: 'Highest Score in a Loss', row: gameRow((r) => pts(r.loser.score)) },
      { key: 'luckiestWins', title: 'Lowest Score in a Win', row: gameRow((r) => pts(r.winner.score)) },
    ],
  },
  {
    id: 'combined',
    label: 'Combined',
    lists: [
      { key: 'shootouts', title: 'Shootouts', row: gameRow((r) => pts(r.total)) },
      { key: 'snoozers', title: 'Snoozers', row: gameRow((r) => pts(r.total)) },
    ],
  },
  {
    id: 'weeks',
    label: 'League Weeks',
    lists: [
      { key: 'bestWeeks', title: 'Highest-Scoring Weeks', note: 'League average', row: weekRow },
      { key: 'worstWeeks', title: 'Lowest-Scoring Weeks', note: 'League average', row: weekRow },
    ],
  },
  {
    id: 'luck',
    label: 'Luck',
    lists: [
      { key: 'luckiest', title: 'Luckiest', note: 'Wins above all-play expectation', row: luckRow },
      { key: 'unluckiest', title: 'Unluckiest', note: 'Wins below all-play expectation', row: luckRow },
    ],
  },
  {
    id: 'consistency',
    label: 'Consistency',
    lists: [
      { key: 'steadiest', title: 'Most Consistent', note: 'Std. dev. of weekly score', row: consistencyRow },
      { key: 'wildest', title: 'Most Volatile', note: 'Std. dev. of weekly score', row: consistencyRow },
    ],
  },
  {
    id: 'streaks',
    label: 'Streaks',
    lists: [
      { key: 'winStreaks', title: 'Longest Win Streaks', row: streakRow },
      { key: 'lossStreaks', title: 'Longest Losing Streaks', row: streakRow },
    ],
  },
];

function RecordList({ title, note, ranked, row, when, fresh }) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="font-semibold text-slate-900 text-sm">{title}</h3>
        {note && <span className="text-xs text-slate-400">{note}</span>}
      </div>

      {ranked.rows.length === 0 ? (
        <p className="text-xs text-slate-500">Not enough games yet.</p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {ranked.rows.map(({ rank, item }, i) => {
            const { title: line, meta, value } = row(item, when);
            const tied = ranked.rows[i - 1]?.rank === rank || ranked.rows[i + 1]?.rank === rank;
            const isNew = fresh?.has(item.id);
            return (
              <li
                key={item.id ?? i}
                className={`flex items-center gap-3 py-2 ${isNew ? 'bg-accent-50 -mx-2 px-2 rounded' : ''}`}
              >
                <span className="w-7 shrink-0 text-xs font-semibold text-slate-400 tabular-nums">
                  {tied ? `T${rank}` : rank}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-slate-900 truncate">
                    {isNew && <NewPill />}
                    {line}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{meta}</div>
                </div>
                <span className="shrink-0 text-sm font-bold text-accent-700 tabular-nums">{value}</span>
              </li>
            );
          })}
        </ol>
      )}
      {ranked.moreTied > 0 && (
        <p className="text-xs text-slate-400 mt-1">+{ranked.moreTied} more tied</p>
      )}
    </div>
  );
}

function NewPill() {
  return (
    <span className="mr-1.5 inline-block px-1.5 py-px rounded text-[10px] font-semibold uppercase tracking-wide bg-accent-600 text-white align-[1px]">
      New
    </span>
  );
}

/** How many entries the latest week added to a tab's lists. */
const newCount = (records, tab) =>
  tab.lists.reduce((sum, list) => sum + (records.newEntries[list.key]?.size ?? 0), 0);

/**
 * The records card under the dashboard's table.
 *
 * @param {Object} seasons - the seasons to draw records from, keyed by year
 * @param {boolean} allTime - rank people across seasons, and say which year
 * @param {{year, week}|null} latest - the league's latest week; what it added
 *   to a list is highlighted, and its tab badged
 */
export default function RecordsPanel({ seasons, allTime, latest }) {
  const [tabId, setTabId] = useState(TABS[0].id);
  const records = useMemo(
    () => leagueRecords(seasons, { byPlayer: allTime, latest }),
    [seasons, allTime, latest]
  );
  const totalNew = records ? TABS.reduce((sum, t) => sum + newCount(records, t), 0) : 0;
  const tab = TABS.find((t) => t.id === tabId);

  const when = allTime
    ? (x) => `${x.year} · Wk ${x.week}`
    : (x) => `Wk ${x.week}`;

  return (
    <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-6 mt-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Award size={20} className="text-accent-600" />
            {allTime ? 'All-Time Records' : 'Season Records'}
          </h2>
          <p className="text-slate-500 text-sm mt-0.5">
            {records
              ? `From ${records.gameCount} games · playoffs and toilet bowl included, out games and botted teams excluded`
              : 'No game results are recorded for this season yet.'}
          </p>
          {totalNew > 0 && (
            <p className="text-accent-700 text-xs font-medium mt-1">
              {totalNew} new {totalNew === 1 ? 'entry' : 'entries'} from {allTime ? `${latest.year} · ` : ''}Wk {latest.week}
            </p>
          )}
        </div>
      </div>

      {records && (
        <>
          <div className="flex flex-wrap gap-1.5 mb-5">
            {TABS.map((t) => {
              const fresh = newCount(records, t);
              return (
                <button
                  key={t.id}
                  onClick={() => setTabId(t.id)}
                  className={`relative px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    t.id === tabId
                      ? 'bg-accent-600 text-white border-accent-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {t.label}
                  {fresh > 0 && (
                    <span
                      title={`${fresh} new this week`}
                      className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-4 text-center ring-2 ring-white"
                    >
                      {fresh}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {tab.lists.map((list) => (
              <RecordList
                key={list.key}
                title={list.title}
                note={list.note}
                ranked={records[list.key]}
                row={list.row}
                when={when}
                fresh={records.newEntries[list.key]}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
