'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Search, Loader2, Gamepad2, Info, RefreshCw, BarChart3, Globe2, CheckCircle2, Cpu, Trash2, Clock, Download, Upload, Database, Lock, Terminal, Key, Play, AlertTriangle } from 'lucide-react';
import { getGameDetails, searchGames, fetchReviews, scanForHighTrafficGames } from '../services/steamService';
import { analyzeReviewsWithGemini } from '../services/geminiService';
import { SteamGame, SteamReview, FilterCriteria, AnalysisReport } from '../types';
import ReviewFilter from './ReviewFilter';
import AnalysisResult from './AnalysisResult';
import { PRESET_GAMES, PRESET_TIMESTAMP } from '../app/data/preset';

// Relaxed filters to include playtest/early access reviews from 2024
const INITIAL_FILTERS: FilterCriteria = {
  minPlaytimeHours: 0,
  maxPlaytimeHours: 9999,
  startDate: '2024-01-01', 
  endDate: new Date().toISOString().split('T')[0]
};

// CRITICAL: Updated key to force flush
const CACHE_KEY = 'steam_insight_cache_v20_strict_mode';

// Skeleton Component for Loading State
const SkeletonCard = () => (
  <div className="bg-[#1b2838] border border-gray-700 rounded-xl overflow-hidden h-full flex flex-col">
    <div className="aspect-video w-full bg-gray-800 animate-pulse relative">
       <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent animate-[shimmer_2s_infinite]"></div>
    </div>
    <div className="p-5 flex flex-col flex-grow gap-4">
      <div className="h-7 bg-gray-700 rounded w-3/4 animate-pulse"></div>
      
      <div className="space-y-3 flex-grow mt-2">
        <div className="flex justify-between">
            <div className="h-4 bg-gray-800 rounded w-16 animate-pulse"></div>
            <div className="h-4 bg-gray-800 rounded w-24 animate-pulse"></div>
        </div>
        <div className="flex justify-between">
            <div className="h-4 bg-gray-800 rounded w-20 animate-pulse"></div>
            <div className="h-4 bg-gray-800 rounded w-12 animate-pulse"></div>
        </div>
        <div className="flex justify-between">
            <div className="h-4 bg-gray-800 rounded w-24 animate-pulse"></div>
            <div className="h-4 bg-gray-800 rounded w-8 animate-pulse"></div>
        </div>
      </div>

      <div className="h-10 bg-gray-700 rounded w-full mt-4 animate-pulse"></div>
    </div>
  </div>
);

const ClientApp: React.FC = () => {
  const [query, setQuery] = useState('');
  
  // Data State
  const [scannedGames, setScannedGames] = useState<SteamGame[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [isDataLoaded, setIsDataLoaded] = useState(false); // Track initial load
  const fileInputRef = useRef<HTMLInputElement>(null);

  // App Flow State
  const [searchResults, setSearchResults] = useState<SteamGame[]>([]);
  const [selectedGame, setSelectedGame] = useState<SteamGame | null>(null);
  const [manualAppId, setManualAppId] = useState<string>("");
  const [reviews, setReviews] = useState<SteamReview[]>([]);
  const [filteredReviews, setFilteredReviews] = useState<SteamReview[]>([]);
  const [filters, setFilters] = useState<FilterCriteria>(INITIAL_FILTERS);
  
  const [status, setStatus] = useState<'IDLE' | 'SCANNING' | 'SEARCHING' | 'FETCHING_REVIEWS' | 'ANALYZING' | 'DONE'>('IDLE');
  const [progressMsg, setProgressMsg] = useState<string>("");
  const [fetchCount, setFetchCount] = useState<number>(0); // Reviews fetching progress
  const [analysisProgress, setAnalysisProgress] = useState<number>(0); // AI Analysis progress (chars)
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AnalysisReport | null>(null);

  // Key Management State
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [userKey, setUserKey] = useState('');
  const [hasActiveKey, setHasActiveKey] = useState(false);

  // Live Terminal Log
  const [terminalLog, setTerminalLog] = useState<string[]>([]);
  const terminalRef = useRef<HTMLDivElement>(null);

  // Auto-scroll terminal
  useEffect(() => {
    if (terminalRef.current) {
        terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [terminalLog]);

  // 1. Initialize Data (Cache -> Preset)
  useEffect(() => {
    // Load API Key
    const storedKey = localStorage.getItem('user_deepseek_api_key');
    if (storedKey) {
        setUserKey(storedKey);
        setHasActiveKey(true);
    }

    const loadData = () => {
        const cached = localStorage.getItem(CACHE_KEY);
        let loadedFromCache = false;

        if (cached) {
        try {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed.games) && parsed.games.length > 0) {
            setScannedGames(parsed.games);
            setLastUpdated(parsed.timestamp || '未知时间');
            loadedFromCache = true;
            }
        } catch (e) {
            console.error("Cache load failed", e);
            localStorage.removeItem(CACHE_KEY);
        }
        }
        
        if (!loadedFromCache) {
        setScannedGames(PRESET_GAMES);
        setLastUpdated(PRESET_TIMESTAMP);
        localStorage.setItem(CACHE_KEY, JSON.stringify({
            timestamp: PRESET_TIMESTAMP,
            games: PRESET_GAMES
        }));
        }
        setIsDataLoaded(true);
    };

    setTimeout(loadData, 500); 
  }, []);

  const handleSaveKey = () => {
      // Clean input: trim and remove non-ASCII chars
      const trimmedKey = userKey.replace(/[^\x00-\x7F]/g, "").trim();
      
      if (trimmedKey) {
          localStorage.setItem('user_deepseek_api_key', trimmedKey);
          setUserKey(trimmedKey); // Update input to show cleaned key
          setHasActiveKey(true);
          setShowKeyModal(false);
          alert("DeepSeek API Key 已保存！");
          setError(null);
      } else {
          alert("请输入有效的 API Key (仅支持字母、数字和符号，不支持中文)");
      }
  };

  const handleClearKey = () => {
      localStorage.removeItem('user_deepseek_api_key');
      setUserKey("");
      setHasActiveKey(false);
      alert("API Key 已清除");
  };

  // 2. Filter Reviews Logic
  useEffect(() => {
    if (reviews.length === 0) {
      setFilteredReviews([]);
      return;
    }

    const filtered = reviews.filter(r => {
      const playtimeHours = r.author.playtime_forever / 60;
      const reviewDate = new Date(r.timestamp_created * 1000);
      const start = new Date(filters.startDate);
      const end = new Date(filters.endDate);
      end.setHours(23, 59, 59, 999);

      return (
        playtimeHours >= filters.minPlaytimeHours &&
        playtimeHours <= filters.maxPlaytimeHours &&
        reviewDate >= start &&
        reviewDate <= end
      );
    });

    setFilteredReviews(filtered);
  }, [reviews, filters]);

  const handleScan = async () => {
    setStatus('SCANNING');
    setError(null);
    setProgressMsg("正在连接 Steam 热销榜数据库...");
    
    try {
      const games = await scanForHighTrafficGames((msg) => setProgressMsg(msg));
      
      const newTimestamp = new Date().toLocaleString();
      setScannedGames(games);
      setLastUpdated(newTimestamp);
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        timestamp: newTimestamp,
        games: games
      }));
      
      setStatus('IDLE');
    } catch (err: any) {
      setError(err.message || '扫描失败，请稍后重试');
      setStatus('IDLE');
    }
  };

  const handleSelectGame = async (game: SteamGame) => {
    setSelectedGame(game);
    setManualAppId(game.appid.toString());
    setReviews([]);
    setFilteredReviews([]);
    setTerminalLog([]);
    setReport(null);
    setError(null);
    setStatus('FETCHING_REVIEWS');
    setFetchCount(0);
    
    fetchGameReviews(game.appid);
  };

  const fetchGameReviews = async (appId: number) => {
    setReviews([]);
    setFilteredReviews([]);
    setFetchCount(0);
    setStatus('FETCHING_REVIEWS');
    
    try {
        const fetched = await fetchReviews(appId, 3000, (count, chunk) => {
            setFetchCount(count);
            setReviews(prev => [...prev, ...chunk]);
            const newLogs = chunk.slice(0, 5).map(r => 
                `[${new Date(r.timestamp_created * 1000).toLocaleTimeString()}] GET /reviews/${r.recommendationid} - ${r.review.substring(0, 30).replace(/\n/g, ' ')}...`
            );
            setTerminalLog(prev => [...prev.slice(-50), ...newLogs]);
        });
        
        if (fetched.length > 0) {
            setReviews(fetched);
        } else {
            setError("未抓取到评论，可能是 Steam 接口限制或该游戏在该时段暂无评论。");
        }
        setStatus('IDLE');
    } catch (e: any) {
        setError(e.message);
        setStatus('IDLE');
    }
  };

  const handleManualIdSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (!manualAppId) return;
      const id = parseInt(manualAppId);
      if (!isNaN(id)) {
          fetchGameReviews(id);
      }
  };

  const handleAnalyze = async () => {
    if (!selectedGame) return;
    if (filteredReviews.length === 0) {
        setError("筛选后的评论列表为空，无法进行分析。请调整筛选条件（如日期范围）。");
        return;
    }

    setStatus('ANALYZING');
    setAnalysisProgress(0);
    setError(null);
    
    try {
      console.log(`Sending ${filteredReviews.length} reviews to analysis (will be sliced to 50)...`);
      
      // SLICE CLIENT SIDE: Prevent 413 Payload Too Large
      const sample = filteredReviews.slice(0, 50);
      
      const analysis = await analyzeReviewsWithGemini(
        selectedGame.name, 
        sample,
        (chars) => setAnalysisProgress(chars)
      );
      
      // Even if it is a fallback report (indicated by verdict '格式错误' or similar), we set it.
      setReport(analysis);
      setStatus('DONE');

      if (analysis.verdict === '格式错误' || analysis.verdict === 'AI输出格式异常') {
          setError("AI 响应格式异常，已显示原始输出。");
      }

    } catch (err: any) {
      console.error("Analysis failed:", err);
      setError(err.message || 'AI 分析失败');
      setStatus('DONE'); 
    }
  };

  const handleBack = () => {
    setSelectedGame(null);
    setReviews([]);
    setReport(null);
    setError(null);
    setStatus('IDLE');
  };

  const handleExport = () => {
    const dataStr = JSON.stringify({ timestamp: lastUpdated, games: scannedGames }, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `steam_insight_data_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        try {
            const parsed = JSON.parse(ev.target?.result as string);
            if (Array.isArray(parsed.games)) {
                setScannedGames(parsed.games);
                setLastUpdated(parsed.timestamp || "Imported Data");
                localStorage.setItem(CACHE_KEY, JSON.stringify(parsed));
                alert("数据导入成功！");
            } else {
                alert("文件格式不正确");
            }
        } catch (err) {
            alert("JSON 解析失败");
        }
    };
    reader.readAsText(file);
  };

  const handleClearCache = () => {
      if (confirm("确定要清除本地缓存并恢复默认列表吗？")) {
          localStorage.removeItem(CACHE_KEY);
          window.location.reload();
      }
  };

  // Views
  const renderHeader = () => (
    <div className="flex flex-col md:flex-row justify-between items-center mb-8 gap-4 bg-steam-light p-6 rounded-xl border border-gray-700 shadow-lg">
      <div>
        <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-steam-accent to-white flex items-center gap-3">
          <Gamepad2 size={32} className="text-steam-accent" />
          SteamInsight 2025
        </h1>
        <p className="text-gray-400 mt-2 text-sm">
          国产游戏舆情雷达 (DeepSeek Edition) · 上次更新: {lastUpdated}
        </p>
      </div>
      
      <div className="flex items-center gap-3">
        {status === 'SCANNING' ? (
          <div className="flex items-center gap-2 bg-steam-dark px-4 py-2 rounded border border-steam-accent/30 text-steam-accent animate-pulse">
            <Loader2 className="animate-spin" size={18} />
            <span className="text-sm font-medium">{progressMsg}</span>
          </div>
        ) : (
          <>
            <button 
                onClick={() => setShowKeyModal(true)}
                className={`flex items-center gap-2 px-4 py-2 rounded border text-sm transition-colors ${
                    hasActiveKey 
                    ? "bg-green-900/30 border-green-500/50 text-green-400 hover:bg-green-900/50" 
                    : "bg-gray-800 border-gray-600 text-gray-300 hover:bg-gray-700"
                }`}
            >
                <Key size={16} />
                {hasActiveKey ? "API Key 已配置" : "配置 API Key"}
            </button>
            <button
                onClick={handleScan}
                className="flex items-center gap-2 bg-steam-accent hover:bg-[#4cb3ef] text-white px-4 py-2 rounded shadow transition-colors text-sm font-bold"
            >
                <RefreshCw size={16} />
                更新数据
            </button>
            <div className="h-6 w-px bg-gray-700 mx-1"></div>
            <button onClick={handleExport} className="p-2 text-gray-400 hover:text-white" title="导出数据"><Upload size={18}/></button>
            <button onClick={handleImportClick} className="p-2 text-gray-400 hover:text-white" title="导入数据"><Download size={18}/></button>
            <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept=".json" />
            <button onClick={handleClearCache} className="p-2 text-gray-400 hover:text-red-400" title="重置"><Trash2 size={18}/></button>
          </>
        )}
      </div>
    </div>
  );

  const renderGameList = () => {
    if (!isDataLoaded) {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
           {[...Array(8)].map((_, i) => <SkeletonCard key={i} />)}
        </div>
      );
    }

    if (scannedGames.length === 0) {
      return (
        <div className="text-center py-20 bg-steam-light rounded-xl border border-dashed border-gray-700">
          <Globe2 size={48} className="mx-auto text-gray-600 mb-4" />
          <h3 className="text-xl font-bold text-gray-400">暂无 2025 年国产游戏数据</h3>
          <p className="text-gray-500 mt-2 max-w-md mx-auto">
             请点击右上角“更新数据”按钮，系统将自动扫描 Steam 2025 热销榜单中的国产游戏。
          </p>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 animate-fade-in">
        {scannedGames.map(game => (
          <div key={game.appid} className="group bg-[#1b2838] hover:bg-[#213145] border border-gray-700 hover:border-steam-accent rounded-xl overflow-hidden transition-all duration-300 shadow-lg hover:shadow-steam-accent/20 flex flex-col">
            <div className="relative aspect-video overflow-hidden">
              <img src={game.logo} alt={game.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" loading="lazy" />
              <div className="absolute top-2 right-2 bg-black/80 text-white text-xs px-2 py-1 rounded backdrop-blur-sm border border-white/10">
                {game.release_date}
              </div>
            </div>
            
            <div className="p-5 flex flex-col flex-grow">
              <h3 className="font-bold text-lg text-white leading-tight mb-1 line-clamp-2 min-h-[3.5rem]">{game.name}</h3>
              <p className="text-sm text-gray-400 mb-4 truncate">{game.developer}</p>
              
              <div className="mt-auto space-y-3">
                <div className="flex justify-between items-center text-sm bg-black/20 p-2 rounded">
                  <span className="text-gray-400">总体评测</span>
                  <span className={`font-bold ${
                      (game.review_summary?.includes('Positive') || game.review_summary?.includes('好评')) ? 'text-steam-accent' : 
                      (game.review_summary?.includes('Mixed') || game.review_summary?.includes('褒贬')) ? 'text-yellow-500' : 'text-gray-500'
                  }`}>
                    {game.review_summary || '暂无'}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm bg-black/20 p-2 rounded">
                  <span className="text-gray-400">评论数量</span>
                  <span className="font-mono text-gray-200">{game.total_reviews?.toLocaleString() || 0}</span>
                </div>
                
                <button
                  onClick={() => handleSelectGame(game)}
                  className="w-full py-2.5 bg-gradient-to-r from-steam-light to-[#2a475e] hover:from-steam-accent hover:to-[#4cb3ef] border border-gray-600 hover:border-transparent text-white rounded font-bold transition-all flex items-center justify-center gap-2 group-hover:shadow-lg"
                >
                  进入分析 <BarChart3 size={16} />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderDashboard = () => {
    if (!selectedGame) return null;

    const hasReviews = reviews.length > 0;

    return (
      <div className="animate-fade-in space-y-6">
        {/* Breadcrumb & Back */}
        <button onClick={handleBack} className="text-gray-400 hover:text-white flex items-center gap-2 mb-2 transition-colors">
            ← 返回列表
        </button>

        {/* Dashboard Header */}
        <div className="bg-[#1b2838] p-6 rounded-xl border border-gray-700 shadow-lg flex flex-col md:flex-row gap-6 items-start">
            <img src={selectedGame.logo} className="w-48 rounded shadow-lg border border-gray-800" alt="Cover" />
            <div className="flex-grow">
                <h2 className="text-3xl font-bold text-white mb-2">{selectedGame.name}</h2>
                <div className="flex flex-wrap gap-4 text-sm text-gray-400 mb-4">
                    <span className="bg-black/30 px-3 py-1 rounded">APPID: {selectedGame.appid}</span>
                    <span className="bg-black/30 px-3 py-1 rounded">开发商: {selectedGame.developer}</span>
                    <span className="bg-black/30 px-3 py-1 rounded">发布: {selectedGame.release_date}</span>
                </div>
                
                {/* Manual ID Input */}
                <form onSubmit={handleManualIdSubmit} className="flex items-center gap-2 mt-4 text-sm bg-black/20 p-2 rounded w-fit">
                    <span className="text-gray-500">抓取源ID:</span>
                    <input 
                        type="text" 
                        value={manualAppId} 
                        onChange={e => setManualAppId(e.target.value)}
                        className="bg-gray-800 border border-gray-600 rounded px-2 py-0.5 text-white w-24 text-center"
                    />
                    <button type="submit" className="text-steam-accent hover:text-white px-2">重新抓取</button>
                </form>
            </div>
            
            {/* Status Card */}
            <div className="bg-black/40 p-4 rounded-lg min-w-[200px] border border-gray-700/50">
                 <div className="text-xs text-gray-500 uppercase tracking-wider mb-1">Total Fetched</div>
                 <div className="text-3xl font-mono font-bold text-steam-accent">{reviews.length.toLocaleString()}</div>
                 {status === 'FETCHING_REVIEWS' && (
                     <div className="text-xs text-green-400 mt-1 animate-pulse flex items-center gap-1">
                         <span className="w-2 h-2 bg-green-400 rounded-full"></span>
                         Live Ingesting...
                     </div>
                 )}
            </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Col: Terminal & Charts */}
            <div className="lg:col-span-2 space-y-6">
                {/* Live Terminal */}
                <div className="bg-black border border-gray-800 rounded-lg overflow-hidden flex flex-col h-[300px] shadow-inner font-mono text-sm">
                    <div className="bg-gray-900 px-4 py-2 flex justify-between items-center border-b border-gray-800">
                        <div className="flex items-center gap-2 text-green-500">
                            <Terminal size={14} />
                            <span>DATA_STREAM_V3.0</span>
                        </div>
                        {status === 'FETCHING_REVIEWS' ? <Loader2 size={14} className="animate-spin text-green-500" /> : <div className="w-2 h-2 bg-gray-600 rounded-full"></div>}
                    </div>
                    <div ref={terminalRef} className="flex-grow overflow-y-auto p-4 space-y-1 text-xs text-green-400/80 scrollbar-thin">
                        {terminalLog.length === 0 && <div className="text-gray-600 italic">Waiting for data stream...</div>}
                        {terminalLog.map((log, i) => (
                            <div key={i} className="break-all border-b border-gray-800/30 pb-0.5">{log}</div>
                        ))}
                        {status === 'FETCHING_REVIEWS' && (
                             <div className="animate-pulse">_</div>
                        )}
                    </div>
                </div>

                {/* Filter */}
                {hasReviews && (
                    <ReviewFilter
                        filters={filters}
                        setFilters={setFilters}
                        totalReviews={reviews.length}
                        filteredCount={filteredReviews.length}
                    />
                )}
            </div>

            {/* Right Col: AI Action */}
            <div className="space-y-6">
                 <div className="bg-[#1b2838] p-6 rounded-xl border border-gray-700 shadow-lg h-full flex flex-col">
                      <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                          <Cpu className="text-purple-400" />
                          DeepSeek 智能分析
                      </h3>
                      
                      <div className="flex-grow space-y-4 text-gray-400 text-sm">
                          <p>AI 将分析筛选后的 {filteredReviews.length} 条评论，提取核心观点。</p>
                          <div className="bg-black/20 p-3 rounded border border-white/5">
                              <div className="flex justify-between mb-1"><span>状态</span> <span className={status === 'ANALYZING' ? 'text-purple-400' : 'text-gray-500'}>{status}</span></div>
                              <div className="flex justify-between mb-1"><span>有效样本</span> <span className="text-white">{filteredReviews.length}</span></div>
                              <div className="flex justify-between"><span>预估耗时</span> <span className="text-white">~5秒</span></div>
                          </div>
                          
                          {error && (
                            <div className="bg-red-900/20 border border-red-500/50 p-3 rounded text-red-200 text-xs break-words">
                                <div className="flex items-center gap-2 mb-1 font-bold"><AlertTriangle size={14}/> 分析中断</div>
                                {error}
                                {/* Key Config Button if Auth Error */}
                                {(error.includes("API_KEY") || error.includes("401")) && (
                                    <button 
                                        onClick={() => setShowKeyModal(true)}
                                        className="mt-2 w-full bg-red-900/50 hover:bg-red-800 border border-red-500/50 text-white py-1.5 rounded flex items-center justify-center gap-2 transition"
                                    >
                                        <Key size={14} /> 配置 Key
                                    </button>
                                )}
                            </div>
                          )}
                      </div>

                      <button
                        onClick={handleAnalyze}
                        disabled={status === 'ANALYZING' || status === 'FETCHING_REVIEWS' || filteredReviews.length === 0}
                        className={`mt-6 w-full py-4 rounded-lg font-bold text-lg flex items-center justify-center gap-2 transition-all shadow-lg ${
                            status === 'ANALYZING' || status === 'FETCHING_REVIEWS' || filteredReviews.length === 0
                            ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                            : 'bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white hover:shadow-purple-500/20'
                        }`}
                      >
                         {status === 'ANALYZING' ? (
                             <>
                                <Loader2 className="animate-spin" />
                                正在推理 ({analysisProgress} chars)...
                             </>
                         ) : status === 'FETCHING_REVIEWS' ? (
                             <>
                                <Loader2 className="animate-spin" />
                                等待数据抓取...
                             </>
                         ) : (
                             <>
                                <Play fill="currentColor" />
                                开始 AI 分析
                             </>
                         )}
                      </button>
                 </div>
            </div>
        </div>

        {/* Report Area */}
        {report && (
            <div id="report-section" className="mt-8">
                <AnalysisResult 
                    report={report} 
                    reviews={filteredReviews}
                    gameName={selectedGame.name}
                    filters={filters}
                />
            </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen pb-10 max-w-[1600px] mx-auto px-4 pt-6">
      {renderHeader()}
      {selectedGame ? renderDashboard() : renderGameList()}
      
      {/* API Key Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-[#1b2838] border border-gray-600 p-6 rounded-xl w-full max-w-md shadow-2xl">
                <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                    <Key className="text-steam-accent" /> 配置 DeepSeek API Key
                </h3>
                <p className="text-sm text-gray-400 mb-4">
                    Key 将仅存储在您的本地浏览器中，用于调用 DeepSeek V3 模型进行分析。
                    <a href="https://platform.deepseek.com/api_keys" target="_blank" className="text-steam-accent underline ml-1">获取 Key</a>
                </p>
                <input 
                    type="password" 
                    value={userKey}
                    onChange={(e) => setUserKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full bg-black/30 border border-gray-600 rounded p-3 text-white focus:border-steam-accent outline-none mb-4 font-mono"
                />
                <div className="flex gap-3">
                    <button onClick={handleSaveKey} className="flex-1 bg-steam-accent hover:bg-blue-400 text-white font-bold py-2 rounded">保存</button>
                    <button onClick={() => setShowKeyModal(false)} className="px-4 py-2 border border-gray-600 text-gray-300 rounded hover:bg-gray-800">取消</button>
                    {hasActiveKey && (
                        <button onClick={handleClearKey} className="px-3 py-2 text-red-400 hover:bg-red-900/20 rounded" title="清除Key"><Trash2 size={18}/></button>
                    )}
                </div>
            </div>
        </div>
      )}
    </div>
  );
};

export default ClientApp;