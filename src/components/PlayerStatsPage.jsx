// ==================================
// PlayerStatsPage.jsx
// ==================================

import React, { useState, useMemo, useEffect } from 'react';
import { ArrowLeft, Trophy, TrendingUp, TrendingDown, Award, Target, ChevronDown, Flame, HeartCrack, Clover } from 'lucide-react';
import { Link, useOutletContext, useParams } from 'react-router-dom';

import { useLeague } from '../context/LeagueContext';
import { alltimePath, decodePlayerName } from '../routes';
import { longestStreaks, playerGames as collectPlayerGames, playerAwards } from '../stats/career';
import { playerRecordStats } from '../stats/records';

/** Out games never count toward an accolade, even with the Out filter on. */
const isAccoladeGame = (game) => game.gameType !== 'out';

/** Text colour for a result; a tie is neither a win nor a loss. */
const RESULT_TEXT = { win: 'text-green-600', loss: 'text-red-600', tie: 'text-gray-600' };

/** Card colour for a result. */
const RESULT_CARD = { win: 'bg-green-50', loss: 'bg-red-50', tie: 'bg-gray-50' };

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
function ordinal(n) {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
    return `${n}${suffix}`;
}

const recordText = ({ wins, losses, ties }) => `${wins}-${losses}${ties ? `-${ties}` : ''}`;

/**
 * PlayerStatsPage Component
 * Displays statistics for an individual player across all seasons.
 */

export default function PlayerStatsPage() {
    // Who comes from the URL and the seasons from the league's layout, so a
    // player page is a link that can be sent rather than a state reached by
    // clicking.
    const { slug } = useLeague();
    const playerName = decodePlayerName(useParams().name);
    const { seasons: allData, urlYear } = useOutletContext();

    // ==================================
    // STATE MANAGEMENT
    // ==================================

    const [selectedGameTypes, setSelecetedGameTypes] = useState(['regular', 'playoff', 'toilet']);
    const [showGameTypeDropdown, setShowGameTypeDropdown] = useState(false);
    const [opponentFilters, setOpponentFilters] = useState({});
    const [showOpponentDropdown, setShowOpponentDropdown] = useState(false);
    const [h2hSortConfig, setH2hSortConfig] = useState({ key: 'winPct', direction: 'desc' });

    // ==================================
    // DATA CALCULATION - ALL GAMES
    // ==================================

    /**
     * Processes all games across all seasons to extract player-specific data
     * Returns comprehensive game history with opponent info, scores, and metadata
    */

    const playerGames = useMemo(
        () => collectPlayerGames(allData, playerName),
        [allData, playerName]
    );

    // Initialize opponent filters
    useEffect(() => {
        if (playerGames.length > 0 && Object.keys(opponentFilters).length === 0) {
            const initialFilters = {};
            playerGames.forEach(game => {
                // Keyed on the opponent's status, not on its label reading
                // "botted": the label is a presentation choice, the status is
                // what the season actually was.
                initialFilters[game.opponent] = game.opponentStatus !== 'botted';
            });
            setOpponentFilters(initialFilters);
        }       
    }, [playerGames]);

    // ==================================
    // DATA CALCULATION - FILTERED GAMES
    // ==================================

    /**
     * Filters games based on selected game type filters
     */
    const filteredGames = useMemo(() => {
        return playerGames.filter(game => 
        selectedGameTypes.includes(game.gameType) &&
        opponentFilters[game.opponent] !== false
        );
    }, [playerGames, selectedGameTypes, opponentFilters]);

    // ==================================
    // DATA CALCULATION - OVERALL STATS
    // ==================================

    /**
     * Calcualtes overall career statistics from filtered games
     */
    const overallStats = useMemo(() => {
        const wins = filteredGames.filter(g => g.result === 'win').length;
        const losses = filteredGames.filter(g => g.result === 'loss').length;
        const ties = filteredGames.filter(g => g.result === 'tie').length;
        const totalGames = wins + losses + ties;
        
        const totalPF = filteredGames.reduce((sum, g) => sum + g.playerScore, 0);
        const totalPA = filteredGames.reduce((sum, g) => sum + g.opponentScore, 0);

        const winPct = totalGames > 0 ? (wins + 0.5 * ties) / totalGames : 0;
        const pfpg = totalGames > 0 ? (totalPF / totalGames) : 0;
        const papg = totalGames > 0 ? (totalPA / totalGames) : 0;

        return {
            wins,
            losses,
            ties,
            totalGames,
            totalPF,
            totalPA,
            winPct,
            pfpg,
            papg
        };
    }, [filteredGames]);
        
    // ==================================
    // DATA CALCULATION - HEAD-TO-HEAD STATS
    // ==================================

    /**
     * Calculates head-to-head statistics against each opponent
     */
    const headToHeadStats = useMemo(() => {
        const h2h = {};

        filteredGames.forEach(game => {
            if (!h2h[game.opponent]) {
                h2h[game.opponent] = {
                    opponent: game.opponent,
                    wins: 0,
                    losses: 0,
                    ties: 0,
                    pf: 0,
                    pa: 0
                };
            }

            const record = h2h[game.opponent];
            if (game.result === 'win') record.wins += 1;
            else if (game.result === 'loss') record.losses += 1;
            else record.ties++;

            record.pf += game.playerScore;
            record.pa += game.opponentScore;
        });

        // Convert to array and add calculated fields
        let h2hArray = Object.values(h2h).map(record => {
            const totalGames = record.wins + record.losses + record.ties;
            const winPct = totalGames > 0 ? (record.wins + 0.5 * record.ties) / totalGames : 0;
            const pfpg = totalGames > 0 ? record.pf / totalGames : 0;
            const papg = totalGames > 0 ? record.pa / totalGames : 0;

            return {
                ...record,
                totalGames,
                winPct,
                pfpg,
                papg
            };
        });

        // Apply sorting
        h2hArray.sort((a, b) => {
            const aVal = a[h2hSortConfig.key];
            const bVal = b[h2hSortConfig.key];

            if (aVal === bVal) return 0;
            if (h2hSortConfig.direction === 'asc') {
                return aVal < bVal ? -1 : 1;
            } else {
                return aVal > bVal ? -1 : 1;
            }
        });
            
        return h2hArray;
    }, [filteredGames, h2hSortConfig]);

    // ==================================
    // DATA CALCULATION - AWARDS
    // ==================================
            
    /**
     * Extracts all awards and achievements from season data
     */

    const awards = useMemo(
        () => playerAwards(allData, playerName),
        [allData, playerName]
    );

    // Luck and consistency are measured against the whole league, so the
    // page's filters do not apply: they are the records panel's numbers.
    const leagueRank = useMemo(
        () => playerRecordStats(allData, playerName),
        [allData, playerName]
    );

    // ==================================
    // DATA CALCULATION - NOTABLE GAMES
    // ==================================

    const notableGames = useMemo(() => {
        const games = filteredGames.filter(isAccoladeGame);

        if (games.length === 0) {
            return {
                closestGames: [],
                biggestBlowouts: [],
                bestPerformances: [],
                worstPerformances: [],
                toughestLosses: [],
                luckiestWins: []
            };
        }

        // Sort by margin (ascending for closest, descending for blowouts)
        const sortedByMargin = [...games].sort((a, b) => a.margin - b.margin);
        const closestGames = sortedByMargin.slice(0, 5);

        const sortedByMarginDesc = [...games].sort((a, b) => b.margin - a.margin);
        const biggestBlowouts = sortedByMarginDesc.slice(0, 5);

        // Best performances and worst performances by score
        const sortedByScore = [...games].sort((a, b) => b.playerScore - a.playerScore);
        const bestPerformances = sortedByScore.slice(0, 5);
        const worstPerformances = [...games].sort((a, b) => a.playerScore - b.playerScore).slice(0, 5);  

        // Highest scores that still lost, lowest that still won.
        const toughestLosses = games
            .filter(g => g.result === 'loss')
            .sort((a, b) => b.playerScore - a.playerScore)
            .slice(0, 5);
        const luckiestWins = games
            .filter(g => g.result === 'win')
            .sort((a, b) => a.playerScore - b.playerScore)
            .slice(0, 5);

        return {
            closestGames,
            biggestBlowouts,
            bestPerformances,
            worstPerformances,
            toughestLosses,
            luckiestWins
        };
    }, [filteredGames]);

    // Every game that counts, whatever the filters say: a streak with games
    // hidden from the middle of it is not a streak.
    const streaks = useMemo(
        () => longestStreaks(playerGames.filter(isAccoladeGame)),
        [playerGames]
    );

    // ==================================
    // EVENT HANDLERS
    // ==================================

    /**
     * Toggles a game type filter on/off
     */
    const toggleGameTypeFilter = (type) => {
        setSelecetedGameTypes(prev =>
            prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
        );
    };

    const toggleOpponentFilter = (opponent) => {
        setOpponentFilters(prev => ({
            ...prev,
            [opponent]: !(prev[opponent] !== false)
        }));
    }

    const selectAllOpponents = () => {
        const newFilters = {};
        Object.keys(opponentFilters).forEach(opp => {
            newFilters[opp] = true;
        });
        setOpponentFilters(newFilters);
    }

    const deselectAllOpponents = () => {
        const newFilters = {};
        Object.keys(opponentFilters).forEach(opp => {
            newFilters[opp] = false;
        });
        setOpponentFilters(newFilters);
    }

    /**
     * Handles column header click for head-to-head sorting
     */
    const handleH2HSort = (key) => {
        setH2hSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc'
        }));
    };

    /**
     * Renders a sort indicator icon for table headers
     */
    const renderSortIcon = (key) => {
        if (h2hSortConfig.key !== key) return null;
        return h2hSortConfig.direction === 'asc' ? ' ▲' : ' ▼';
    }

    const gameTypeFilters = { regular: 'Regular', playoff: 'Playoff', toilet: 'Toilet Bowl', out: 'Out' }

    // Close dropdowns when clicking outside
    useEffect(() => {
    const handleClickOutside = (e) => {
        if (!e.target.closest('.dropdown-container')) {
        setShowGameTypeDropdown(false);
        setShowOpponentDropdown(false);
        }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
    }, []);


    // ==================================
    // RENDER
    // ==================================


  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      <div className="max-w-6xl mx-auto p-3">
        
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <Link to={alltimePath(slug, urlYear)} className="flex items-center gap-1 text-indigo-600 hover:text-indigo-800 text-sm">
            <ArrowLeft size={16} /> Back
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Trophy className="text-yellow-500" size={24}/> {playerName}
          </h1>
          <div className="w-16"></div>
        </div>

        {/* Filters Row */}
        <div className="bg-white rounded-lg shadow p-2 mb-3 flex flex-wrap gap-2 items-center">
          {/* Game Type Dropdown */}
          <div className="relative dropdown-container" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => { setShowGameTypeDropdown(!showGameTypeDropdown); setShowOpponentDropdown(false); }}
              className="px-2 py-1.5 border border-gray-300 rounded flex items-center gap-1 hover:bg-gray-50 text-xs"
            >
              Games ({selectedGameTypes.length}) <ChevronDown size={14} />
            </button>
            {showGameTypeDropdown && (
              <div className="absolute top-full left-0 mt-1 bg-white border rounded shadow-lg z-50 min-w-[140px]">
                {Object.entries(gameTypeFilters).map(([type, label]) => (
                  <label key={type} className="flex items-center gap-2 px-2 py-1.5 hover:bg-gray-50 cursor-pointer text-xs">
                    <input type="checkbox" checked={selectedGameTypes.includes(type)} onChange={() => toggleGameTypeFilter(type)} className="rounded border-gray-300 text-indigo-600" />
                    {label}
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Opponent Filter Dropdown */}
          <div className="relative dropdown-container" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => { setShowOpponentDropdown(!showOpponentDropdown); setShowGameTypeDropdown(false); }}
              className="px-2 py-1.5 border border-gray-300 rounded flex items-center gap-1 hover:bg-gray-50 text-xs"
            >
              Opponents ({Object.values(opponentFilters).filter(Boolean).length}) <ChevronDown size={14} />
            </button>
            {showOpponentDropdown && (
              <div className="absolute top-full left-0 mt-1 bg-white border rounded shadow-lg z-50 min-w-[180px] max-h-[250px] overflow-y-auto">
                <div className="flex gap-2 p-1.5 border-b bg-gray-50">
                  <button onClick={selectAllOpponents} className="text-xs text-indigo-600 hover:underline">All</button>
                  <button onClick={deselectAllOpponents} className="text-xs text-indigo-600 hover:underline">None</button>
                </div>
                {Object.keys(opponentFilters).sort().map(opponent => (
                  <label key={opponent} className="flex items-center gap-2 px-2 py-1 hover:bg-gray-50 cursor-pointer text-xs">
                    <input type="checkbox" checked={opponentFilters[opponent]} onChange={() => toggleOpponentFilter(opponent)} className="rounded border-gray-300 text-indigo-600" />
                    {opponent}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Stats + Awards Row */}
        <div className="grid grid-cols-4 md:grid-cols-8 gap-2 mb-3">
          <div className="bg-white rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-blue-600">{overallStats.wins}-{overallStats.losses}-{overallStats.ties}</div>
            <div className="text-[10px] text-gray-500">Record</div>
          </div>
          <div className="bg-white rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-green-600">{(overallStats.winPct * 100).toFixed(1)}%</div>
            <div className="text-[10px] text-gray-500">Win%</div>
          </div>
          <div className="bg-white rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-purple-600">{overallStats.pfpg.toFixed(1)}</div>
            <div className="text-[10px] text-gray-500">PFPG</div>
          </div>
          <div className="bg-white rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-orange-600">{overallStats.totalGames}</div>
            <div className="text-[10px] text-gray-500">Games</div>
          </div>
          <div className="bg-green-50 rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-green-700">{awards.pfTitles.length > 0 ? awards.pfTitles.join(', ') : '-'}</div>
            <div className="text-[10px] text-gray-500">PF Titles</div>
          </div>
          <div className="bg-blue-50 rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-blue-700">{awards.regularSeasonChampionships.length > 0 ? awards.regularSeasonChampionships.join(', ') : '-'}</div>
            <div className="text-[10px] text-gray-500">RS Champ</div>
          </div>
          <div className="bg-yellow-50 rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-yellow-700">{awards.playoffChampionships.length > 0 ? awards.playoffChampionships.join(', ') : '-'}</div>
            <div className="text-[10px] text-gray-500">PO Champ</div>
          </div>
          <div className="bg-purple-50 rounded shadow p-2 text-center">
            <div className="text-lg font-bold text-purple-700">{awards.playoffRounds}</div>
            <div className="text-[10px] text-gray-500">PO Rounds</div>
          </div>
        </div>

        {/* Luck & Consistency */}
        {leagueRank && (
          <div className="bg-white rounded-lg shadow p-3 mb-3">
            <div className="flex items-baseline justify-between mb-2 gap-2">
              <h2 className="text-sm font-bold text-gray-900">Luck &amp; Consistency</h2>
              <span className="text-[10px] text-gray-400 text-right">
                Ranked among all {leagueRank.players} players · out games and botted teams excluded · filters don't apply
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div className="bg-slate-50 rounded p-2 text-center">
                <div className="text-lg font-bold text-indigo-600">{recordText(leagueRank.allPlay)}</div>
                <div className="text-[10px] text-gray-500">All-Play ({(leagueRank.allPlayPct * 100).toFixed(1)}%)</div>
              </div>
              <div className="bg-slate-50 rounded p-2 text-center">
                <div className="text-lg font-bold text-slate-700">{leagueRank.expected.toFixed(1)}</div>
                <div className="text-[10px] text-gray-500">Expected Wins ({recordText(leagueRank.record)} actual)</div>
              </div>
              <div className={`rounded p-2 text-center ${leagueRank.luck >= 0 ? 'bg-green-50' : 'bg-red-50'}`}>
                <div className={`text-lg font-bold ${leagueRank.luck >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                  {leagueRank.luck >= 0 ? '+' : '−'}{Math.abs(leagueRank.luck).toFixed(1)}
                </div>
                <div className="text-[10px] text-gray-500">
                  Luck · {ordinal(leagueRank.luckPlace)} luckiest of {leagueRank.players}
                </div>
              </div>
              <div className="bg-slate-50 rounded p-2 text-center">
                {leagueRank.consistency ? (
                  <>
                    <div className="text-lg font-bold text-slate-700">±{leagueRank.consistency.stdDev.toFixed(1)}</div>
                    <div className="text-[10px] text-gray-500">
                      Std. dev. · {ordinal(leagueRank.consistency.place)} steadiest of {leagueRank.consistency.players}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-lg font-bold text-slate-400">–</div>
                    <div className="text-[10px] text-gray-500">Consistency needs {leagueRank.minGames} games</div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Head-to-Head */}
        <div className="bg-white rounded-lg shadow p-3 mb-3">
          <h2 className="text-sm font-bold text-gray-900 mb-2">Head-to-Head Records</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="px-2 py-1.5 text-left cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('opponent')}>Opp{renderSortIcon('opponent')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('winPct')}>Win%{renderSortIcon('winPct')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('wins')}>W{renderSortIcon('wins')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('losses')}>L{renderSortIcon('losses')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('ties')}>T{renderSortIcon('ties')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('totalGames')}>GP{renderSortIcon('totalGames')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('pfpg')}>PFPG{renderSortIcon('pfpg')}</th>
                  <th className="px-2 py-1.5 text-center cursor-pointer hover:bg-gray-100" onClick={() => handleH2HSort('papg')}>PAPG{renderSortIcon('papg')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {headToHeadStats.map((record, idx) => (
                  <tr key={record.opponent} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                    <td className="px-2 py-1.5 font-medium">{record.opponent}</td>
                    <td className="px-2 py-1.5 text-center">
                      <span className={`font-semibold ${record.winPct >= 0.6 ? 'text-green-600' : record.winPct >= 0.5 ? 'text-blue-600' : 'text-gray-600'}`}>
                        {(record.winPct * 100).toFixed(0)}%
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-center text-green-600">{record.wins}</td>
                    <td className="px-2 py-1.5 text-center text-red-600">{record.losses}</td>
                    <td className="px-2 py-1.5 text-center text-gray-500">{record.ties}</td>
                    <td className="px-2 py-1.5 text-center">{record.totalGames}</td>
                    <td className="px-2 py-1.5 text-center">{record.pfpg.toFixed(1)}</td>
                    <td className="px-2 py-1.5 text-center">{record.papg.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Notable Games - 2x2 Grid */}
        <div className="grid grid-cols-2 gap-3">
          {/* Closest Games */}
          <div className="bg-white rounded-lg shadow p-3">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <Target className="text-blue-500" size={16} /> Closest Games
            </h3>
            <div className="space-y-1.5">
              {notableGames.closestGames.map((game, idx) => (
                <div key={idx} className="p-2 bg-blue-50 rounded text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium">vs {game.opponent}</span>
                    <span className={`font-semibold ${RESULT_TEXT[game.result]}`}>
                      {game.result.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-gray-600">
                    {game.playerScore.toFixed(2)} - {game.opponentScore.toFixed(2)} 
                    <span className="ml-1 text-blue-600 font-medium">({game.margin.toFixed(2)})</span>
                  </div>
                  <div className="text-[10px] text-gray-400">Wk {game.week}, {game.year}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Biggest Blowouts */}
          <div className="bg-white rounded-lg shadow p-3">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <TrendingUp className="text-purple-500" size={16} /> Biggest Blowouts
            </h3>
            <div className="space-y-1.5">
              {notableGames.biggestBlowouts.map((game, idx) => (
                <div key={idx} className={`p-2 rounded text-xs ${RESULT_CARD[game.result]}`}>
                  <div className="flex justify-between">
                    <span className="font-medium">vs {game.opponent}</span>
                    <span className={`font-semibold ${RESULT_TEXT[game.result]}`}>
                      {game.result.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-gray-600">
                    {game.playerScore.toFixed(1)} - {game.opponentScore.toFixed(1)} 
                    <span className={`ml-1 font-medium ${RESULT_TEXT[game.result]}`}>({game.margin.toFixed(1)})</span>
                  </div>
                  <div className="text-[10px] text-gray-400">Wk {game.week}, {game.year}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Best Performances */}
          <div className="bg-white rounded-lg shadow p-3">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <TrendingUp className="text-green-500" size={16} /> Best Performances
            </h3>
            <div className="space-y-1.5">
              {notableGames.bestPerformances.map((game, idx) => (
                <div key={idx} className="p-2 bg-green-50 rounded text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium">vs {game.opponent}</span>
                    <span className="text-xl font-bold text-green-600">{game.playerScore.toFixed(1)}</span>
                  </div>
                  <div className="text-gray-600">
                    Opp: {game.opponentScore.toFixed(1)}
                    <span className={`ml-1 ${RESULT_TEXT[game.result]}`}>({game.result.toUpperCase()})</span>
                  </div>
                  <div className="text-[10px] text-gray-400">Wk {game.week}, {game.year}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Worst Performances */}
          <div className="bg-white rounded-lg shadow p-3">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <TrendingDown className="text-red-500" size={16} /> Worst Performances
            </h3>
            <div className="space-y-1.5">
              {notableGames.worstPerformances.map((game, idx) => (
                <div key={idx} className="p-2 bg-red-50 rounded text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium">vs {game.opponent}</span>
                    <span className="text-xl font-bold text-red-600">{game.playerScore.toFixed(1)}</span>
                  </div>
                  <div className="text-gray-600">
                    Opp: {game.opponentScore.toFixed(1)}
                    <span className={`ml-1 ${RESULT_TEXT[game.result]}`}>({game.result.toUpperCase()})</span>
                  </div>
                  <div className="text-[10px] text-gray-400">Wk {game.week}, {game.year}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Toughest Losses */}
          <div className="bg-white rounded-lg shadow p-3">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <HeartCrack className="text-rose-500" size={16} /> Toughest Losses
            </h3>
            {notableGames.toughestLosses.length === 0 && <p className="text-xs text-gray-500">No losses.</p>}
            <div className="space-y-1.5">
              {notableGames.toughestLosses.map((game, idx) => (
                <div key={idx} className="p-2 bg-rose-50 rounded text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium">vs {game.opponent}</span>
                    <span className="text-xl font-bold text-rose-600">{game.playerScore.toFixed(1)}</span>
                  </div>
                  <div className="text-gray-600">Lost to {game.opponentScore.toFixed(1)}</div>
                  <div className="text-[10px] text-gray-400">Wk {game.week}, {game.year}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Luckiest Wins */}
          <div className="bg-white rounded-lg shadow p-3">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <Clover className="text-emerald-500" size={16} /> Luckiest Wins
            </h3>
            {notableGames.luckiestWins.length === 0 && <p className="text-xs text-gray-500">No wins.</p>}
            <div className="space-y-1.5">
              {notableGames.luckiestWins.map((game, idx) => (
                <div key={idx} className="p-2 bg-emerald-50 rounded text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium">vs {game.opponent}</span>
                    <span className="text-xl font-bold text-emerald-600">{game.playerScore.toFixed(1)}</span>
                  </div>
                  <div className="text-gray-600">Beat {game.opponentScore.toFixed(1)}</div>
                  <div className="text-[10px] text-gray-400">Wk {game.week}, {game.year}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Biggest Streaks */}
          <div className="bg-white rounded-lg shadow p-3 col-span-2">
            <h3 className="text-sm font-bold text-gray-900 mb-2 flex items-center gap-1">
              <Flame className="text-orange-500" size={16} /> Biggest Streaks
            </h3>
            {streaks.length === 0 && <p className="text-xs text-gray-500">No streaks yet.</p>}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-1.5">
              {streaks.map(({ result, length, start, end }) => (
                <div key={`${start.year}-${start.week}`} className={`p-2 rounded text-xs ${RESULT_CARD[result]}`}>
                  <div className={`text-xl font-bold ${RESULT_TEXT[result]}`}>
                    {length}{result === 'win' ? 'W' : 'L'}
                  </div>
                  <div className="text-[10px] text-gray-500">
                    Wk {start.week}, {start.year} – Wk {end.week}, {end.year}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
