import { SteamGame, SteamReview } from '../types';

// Helper to fetch via robust proxy chain
const fetchWithProxy = async (targetUrl: string): Promise<any> => {
  const strategies = [
    {
      name: 'Internal',
      // Try local Next.js API route first (Best for CORS and Header control)
      getUrl: (u: string) => `/api/proxy?url=${encodeURIComponent(u)}`
    },
    {
      name: 'ThingProxy',
      // Good fallback
      getUrl: (u: string) => `https://thingproxy.freeboard.io/fetch/${u}`
    },
    {
      name: 'CorsProxy',
      // Fast external proxy
      getUrl: (u: string) => `https://corsproxy.io/?${encodeURIComponent(u)}`
    },
    {
      name: 'CodeTabs',
      // Reliable backup
      getUrl: (u: string) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`
    }
  ];

  let lastError;

  // Optimized: Try Internal first, if that fails immediately try CorsProxy as it is usually fast.
  // We want to fail fast and rotate.
  for (const strategy of strategies) {
    try {
      const proxyUrl = strategy.getUrl(targetUrl);
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 8000); // 8s timeout per request

      const response = await fetch(proxyUrl, { signal: controller.signal });
      clearTimeout(id);
      
      if (!response.ok) {
        throw new Error(`Status ${response.status}`);
      }

      // Attempt to parse response
      const text = await response.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        // If not JSON, it might be raw HTML
        data = { contents: text };
      }

      // --- Unpacking Logic ---
      if (data.contents) {
          if (typeof data.contents === 'string') {
              try {
                  const inner = JSON.parse(data.contents);
                  if (inner.results_html || inner.success || inner.items) {
                      return inner;
                  }
                  return inner; 
              } catch {
                  // Raw HTML string inside contents
              }
          }
          return data;
      }

      if (data.results_html || data.success || data.items || data.reviews) {
          return data;
      }

      return data;

    } catch (e) {
      // console.warn(`Proxy strategy ${strategy.name} failed for ${targetUrl}:`, e);
      lastError = e;
    }
  }

  console.error("All proxy strategies failed");
  throw lastError || new Error("无法连接到 Steam 服务器，请检查网络连接。");
};

// Known Chinese Publishers/Developers whitelist
const KNOWN_CN_ENTITIES = [
  'bilibili', 'gamera', 'lightning games', 'yooreka', 'thermite', 'raytheon', 
  'chillyroom', 'coconut island', 'martian', 'giant network', 'giant interactive', 'mihoyo', 'netease', 'tencent',
  'game science', 'playism', 'indieark', 'sapling', 'east2west', 'leiting', 'youth',
  'perfect world', 'wanmei', 'x.d. network', 'xd', 'hypergryph', 'manjuu', 'yongshi',
  'sunborn', 'papergames', 'kuro', 'hero entertainment', 'hero games', 'oasis', 'pixmain', '24 entertainment',
  'pathea', 'recreate', 'pixpil', 'leenzee', 'everstone', 'joyone', 'yixian', 'astrolabe', 
  '2p games', 'duoyi', 'seasun', 'kingsoft', 'century', 'snail', 'loong', 'zlong',
  '505 games', 'microids', 'ce-asia', 'hk', 'taiwan', 'beijing', 'shanghai', 'shenzhen',
  'tanxun', '2P', 'zk', 'zh', 'cn', 'china', 'beijing', 'chengdu', 'hangzhou', 'guangzhou',
  'infold', 'day1 studio', 'team jade', 'amazing seasun', 'starry studio', 'tiya',
  'tanxun', 'cyber step', 'softstar', 'domo', 'cube', 'fyeqr', 'etime',
  'fire wo', 'leikoo', 'vialgames', 'personae', 'arrowiz', 'soda', 'spotlight',
  'gamepoch', 'shanghai', 'beijing', 'chengdu', 'wuhan', 'tips', 'tipsworks', 
  'darkstar', 'thinkingstars', 'ultizero', 'surgical scalpel', 'zh', 'cn',
  'badmud', 's-game', 'gryphline', 'spiral up', '663 games', 'okjoy', 'gcores', 
  'indiegenius', 'cubejoy', 'xoyobox', 'cmge', 'ourpalm', 'kunlun', 'long entertainment',
  'azure flame', 'ebbie', 'zh', 'cn', 'china'
];

// Cultural keywords in English titles that strongly suggest Chinese origin
const CULTURAL_KEYWORDS = [
  'wuxia', 'xianxia', 'jianghu', 'three kingdoms', 'dynasty', 'cultivation', 
  'myth', 'wukong', 'wuchang', 'guzheng', 'taoist', 'immortal', 'jade', 
  'shanhai', 'yanyun', 'sixteen tones', 'swordsman', 'emperor', 'shaolin',
  'records of', 'legend of', 'sword and fairy', 'gujian', 'shengshi', 'tianxia',
  'matchless', 'kung fu', 'eastern', 'oriental', 'loong', 'dragon', 'ming', 'song', 'tang', 'han',
  'bustling world', 'jiu', 'shen', 'gu', 'dao', 'xiuzhen', 'fate', 
  'muchang'
];

// Specific App IDs or Name substrings that MUST be included (VIP List)
const VIP_WHITELIST = [
    'wuchang', 'fallen feathers', 
    'where winds meet', 'sixteen tones', 'yanyun',
    'shengshi', 'prosperity', 'tianxia', 'bustling world',
    'phantom blade', 'arknights', 'endfield',
    'fragpunk', 'delta force', 'marvel rivals', 'infinity nikki',
    'ballad of antara', 'unending dawn'
];

// Exclude these unless developer is explicitly Chinese
const FOREIGN_PUBLISHER_BLOCKLIST = [
    'supergiant', 'supergiant games', // Hades 2
    'ubisoft', 'assassin', 'creed', 'shadows', // AC
    'creative assembly', 'koei tecmo', 'sega', 'total war', 
    'capcom', 'bandai namco', 'square enix', 'electronic arts', 'ea sports',
    'microsoft', 'xbox', 'sony', 'playstation', 'nintendo', 'take-two', '2k', 'rockstar',
    'bethesda', 'activision', 'blizzard', 'warner bros', 'focus entertainment', 
    'thq nordic', 'paradox interactive', 'fromsoftware', 'larian', 'remedy', 'cd projekt',
    'valve', 'konami', 'arcsystemworks', 'falcom', 'spike chunsoft', 'xseed',
    'devolver', 'team17', 'raw fury', 'klei', 'daedalic', 'nacon', 'tinybuild',
    'annapurna', 'humble games', 'curve games', 'playway', 'focus', 'hooded horse',
    'chucklefish', 'coffee stain', 'new blood', 'finji', 'ace entertainment',
    'nexon', 'ncsoft', 'smilegate', 'krafton', 'pearl abyss', 'kakao', 'line games', 'gravity'
];

/**
 * Detailed fetching of game info to verify if it is a "Domestic" (Chinese) game.
 */
const verifyDomesticGame = async (game: SteamGame): Promise<SteamGame | null> => {
  try {
    const url = `https://store.steampowered.com/api/appdetails?appids=${game.appid}&l=schinese&cc=CN`;
    const response = await fetchWithProxy(url);
    
    const gameDataWrapper = response.contents ? JSON.parse(response.contents) : response;

    if (!gameDataWrapper || !gameDataWrapper[game.appid] || !gameDataWrapper[game.appid].success) {
      return null;
    }

    const data = gameDataWrapper[game.appid].data;
    const developers: string[] = data.developers || [];
    const publishers: string[] = data.publishers || [];
    const supportInfo = data.support_info || {};
    const supportedLangs = data.supported_languages || ""; 
    const name = data.name || "";
    const website = (data.website || "").toLowerCase();
    const shortDesc = (data.short_description || "").toLowerCase();
    const aboutTheGame = (data.about_the_game || "").toLowerCase();
    
    // Normalize strings for check
    const lowerName = name.toLowerCase();
    const lowerDevs = developers.map(d => d.toLowerCase());
    const lowerPubs = publishers.map(p => p.toLowerCase());

    // --- FOREIGN FILTER ---
    // Strict blocklist check for Title keywords as well (e.g. Hades, Assassin)
    const isBlockedTitle = FOREIGN_PUBLISHER_BLOCKLIST.some(block => lowerName.includes(block));
    const isBlockedPub = FOREIGN_PUBLISHER_BLOCKLIST.some(block => 
        lowerPubs.some(p => p.includes(block)) || lowerDevs.some(d => d.includes(block))
    );
    
    if (isBlockedTitle || isBlockedPub) return null;
    
    // VIP Override
    const isVip = VIP_WHITELIST.some(k => lowerName.includes(k));

    let score = 0;
    
    const hasChineseChars = (str: string) => /[\u4e00-\u9fa5]/.test(str);
    const isKnownEntity = (str: string) => KNOWN_CN_ENTITIES.some(k => str.includes(k));

    // VIP PASS
    if (isVip) return { ...game, name: data.name, developer: developers.join(', '), publishers: publishers, score: 999 };

    // 1. Title Check
    if (hasChineseChars(name)) score += 15;
    
    // 2. Developer/Publisher Name Check
    const devHasChinese = developers.some(d => hasChineseChars(d));
    const pubHasChinese = publishers.some(p => hasChineseChars(p));
    const devIsKnown = lowerDevs.some(d => isKnownEntity(d));
    const pubIsKnown = lowerPubs.some(p => isKnownEntity(p));
    
    if (devHasChinese) score += 60;
    if (pubHasChinese) score += 40;
    if (devIsKnown) score += 50; 
    if (pubIsKnown) score += 35;

    // 3. Support Info & Website Check
    const email = (supportInfo.email || "").toLowerCase();
    const supportUrl = (supportInfo.url || "").toLowerCase();
    
    // Strict check for support info
    const hasDomesticContact = 
        email.endsWith('.cn') || email.includes('qq.com') || email.includes('163.com') || email.includes('aliyun') || email.includes('netease') ||
        supportUrl.includes('.cn') || supportUrl.includes('weibo') || supportUrl.includes('bilibili') ||
        website.includes('.cn') || website.includes('weibo') || website.includes('bilibili');

    if (hasDomesticContact) {
      score += 50;
    }

    // 4. Description Check for Domestic Signals (QQ Group, WeChat, etc.)
    const hasDomesticSignals = 
        shortDesc.includes('qq群') || shortDesc.includes('官方群') || shortDesc.includes('微信') || 
        shortDesc.includes('bilibili') || shortDesc.includes('weibo') ||
        aboutTheGame.includes('qq群') || aboutTheGame.includes('官方群');

    if (hasDomesticSignals) {
        score += 40;
    }

    // --- STRICT FILTER LOGIC ---
    // We reject games where the developer name is purely English 
    // AND they are not in our whitelist 
    // AND they don't have domestic contact info.
    // This removes generic English indie games or foreign AAA games.
    
    const devNameIsEnglishOnly = !developers.some(d => hasChineseChars(d));
    
    if (devNameIsEnglishOnly && !devIsKnown && !hasDomesticContact && !hasDomesticSignals && !isVip) {
        return null; // REJECT
    }

    // Threshold
    if (score >= 25) {
      return {
        ...game,
        name: data.name,
        developer: developers.join(', '),
        publishers: publishers,
        score
      };
    }
    
    return null;

  } catch (e) {
    // Fail silently to keep speed up
    return null;
  }
}

/**
 * Fetch and parse a single search results page
 */
const fetchSearchPage = async (pageIndex: number, batchSize: number): Promise<SteamGame[]> => {
    try {
        const start = pageIndex * batchSize;
        // Query for 2025 release range is hard to do via params, so we scan top sellers and filter by date text
        const searchUrl = `https://store.steampowered.com/search/results/?query=&start=${start}&count=${batchSize}&dynamic_data=&sort_by=&filter=topsellers&supportedlang=schinese&category1=998&infinite=1&l=schinese&cc=CN&json=1`;
        
        const data = await fetchWithProxy(searchUrl);
        
        let html = "";
        if (data.results_html) {
            html = data.results_html;
        } else if (data.contents) {
             if (typeof data.contents === 'string') {
                 try {
                     const parsed = JSON.parse(data.contents);
                     html = parsed.results_html || "";
                 } catch {
                     html = data.contents;
                 }
             } else {
                 html = "";
             }
        }

        if (!html) return [];

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const rows = doc.querySelectorAll('a.search_result_row');
        
        const found: SteamGame[] = [];

        rows.forEach(row => {
            const appidStr = row.getAttribute('data-ds-appid');
            if (!appidStr) return;
            
            const dateEl = row.querySelector('.search_released');
            const releaseDate = dateEl?.textContent?.trim() || "";
            
            // STRICT DATE MATCHING: 2025 and beyond ONLY.
            // Matches 2025, 2026, ... 2099
            const yearMatch = releaseDate.match(/20(2[5-9]|[3-9][0-9])/); 
            if (!yearMatch) return;

            const reviewSummarySpan = row.querySelector('.search_review_summary');
            let tooltip = "";
            if (reviewSummarySpan) {
                tooltip = reviewSummarySpan.getAttribute('data-tooltip-html') || 
                          reviewSummarySpan.getAttribute('data-store-tooltip') || "";
            } else {
                const reviewDiv = row.querySelector('.search_reviewscore');
                tooltip = reviewDiv?.getAttribute('data-store-tooltip') || "";
            }
            
            let reviewCount = 0;
            if (tooltip) {
                const reviewCountMatch = tooltip.match(/([0-9,]+)\s*(?:user reviews|篇用户评测)/);
                if (reviewCountMatch && reviewCountMatch[1]) {
                    reviewCount = parseInt(reviewCountMatch[1].replace(/,/g, ''));
                }
            }

            const titleEl = row.querySelector('.title');
            const name = titleEl?.textContent?.trim() || "Unknown";
            const lowerName = name.toLowerCase();

            const isVip = VIP_WHITELIST.some(k => lowerName.includes(k));

            // VIPs bypass review count check (might be unreleased)
            // Regular games need > 1000 reviews (Strict per user request)
            if (!isVip && reviewCount < 1000) return; 

            const imgEl = row.querySelector('img');
            const imgSrc = imgEl?.getAttribute('src') || "";
            
            const appIdInt = parseInt(appidStr.split(',')[0]);

            found.push({
                appid: appIdInt, 
                name: name,
                logo: imgSrc,
                release_date: releaseDate,
                total_reviews: reviewCount,
                review_summary: tooltip.split('<br>')[0] || "Unknown"
            });
        });

        return found;
    } catch (e) {
        console.warn(`Page ${pageIndex} scan failed`, e);
        return [];
    }
}

/**
 * Scans Steam for games meeting the criteria.
 */
export const scanForHighTrafficGames = async (onProgress?: (msg: string) => void): Promise<SteamGame[]> => {
  const candidates: SteamGame[] = [];
  const validGames: SteamGame[] = [];
  const BATCH_SIZE = 50;
  // Reduce scan depth to 8 pages (top 400) for "Lightning Mode" speed
  const MAX_PAGES = 8; 
  const PAGE_CONCURRENCY = 8; 
  
  try {
    for (let page = 0; page < MAX_PAGES; page += PAGE_CONCURRENCY) {
      const endPage = Math.min(page + PAGE_CONCURRENCY, MAX_PAGES);
      if (onProgress) onProgress(`正在高速扫描热销榜 (${page+1} - ${endPage} / ${MAX_PAGES} 页) - 筛选2025年新作...`);
      
      const promises = [];
      for (let p = page; p < endPage; p++) {
          promises.push(fetchSearchPage(p, BATCH_SIZE));
      }
      
      const results = await Promise.all(promises);
      results.flat().forEach(g => {
          if (!candidates.some(c => c.appid === g.appid)) {
              candidates.push(g);
          }
      });
    }

    if (candidates.length === 0) {
        if (onProgress) onProgress("未发现 2025 年发布且评论数 > 1000 的游戏。");
        return [];
    }

    if (onProgress) onProgress(`扫描完成，正在验证 ${candidates.length} 款游戏的国产身份...`);
    
    const CHUNK_SIZE = 20; 
    for (let i = 0; i < candidates.length; i += CHUNK_SIZE) {
        const chunk = candidates.slice(i, i + CHUNK_SIZE);
        const currentCount = Math.min(i + CHUNK_SIZE, candidates.length);
        if (onProgress) onProgress(`极速验证中: ${currentCount} / ${candidates.length} ...`);
        
        const results = await Promise.all(chunk.map(game => verifyDomesticGame(game)));
        
        results.forEach(res => {
            if (res) {
                 validGames.push(res);
            }
        });
    }

  } catch (error) {
    console.error("Error scanning games:", error);
    if (validGames.length > 0) return validGames;
    throw error;
  }

  return validGames.sort((a, b) => (b.total_reviews || 0) - (a.total_reviews || 0));
};

export const searchGames = async (query: string): Promise<SteamGame[]> => {
  try {
    const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&l=schinese&cc=CN`;
    const data = await fetchWithProxy(url);

    if (data && data.items) {
      return data.items.map((item: any) => ({
        appid: item.id,
        name: item.name,
        logo: item.tiny_image, 
      }));
    }
    return [];
  } catch (error) {
    console.error("Error searching games:", error);
    return [];
  }
};

export const fetchReviews = async (appId: number, limit: number = 500, onProgress?: (count: number, newReviews: SteamReview[]) => void): Promise<SteamReview[]> => {
  let reviews: SteamReview[] = [];
  let cursor = '*';
  const batchSize = 100;
  const maxBatches = Math.ceil(limit / batchSize); 

  try {
    for (let i = 0; i < maxBatches; i++) {
      const targetUrl = `https://store.steampowered.com/appreviews/${appId}?json=1&cursor=${encodeURIComponent(cursor)}&language=schinese&day_range=9223372036854775807&num_per_page=${batchSize}&review_type=all&purchase_type=all`;
      const data = await fetchWithProxy(targetUrl);
      
      if (!data || data.success !== 1 || !data.reviews || data.reviews.length === 0) {
        break;
      }

      reviews = [...reviews, ...data.reviews];
      cursor = data.cursor;

      if (onProgress) {
        // Pass both total count AND the new chunk of reviews for real-time display
        onProgress(reviews.length, data.reviews);
      }

      if (reviews.length >= limit) break;
    }
  } catch (error) {
    console.error("Error fetching reviews:", error);
    if (reviews.length > 0) return reviews;
    throw new Error("无法抓取评论数据，请检查网络或Steam服务状态。");
  }

  return reviews;
};

export const getGameDetails = async (appId: number): Promise<SteamGame | null> => {
  try {
    const url = `https://store.steampowered.com/api/appdetails?appids=${appId}&l=schinese&cc=CN`;
    const response = await fetchWithProxy(url);
    const data = response.contents ? JSON.parse(response.contents) : response;
    
    if (data && data[appId] && data[appId].success) {
      const details = data[appId].data;
      return {
        appid: details.steam_appid,
        name: details.name,
        logo: details.header_image,
        release_date: details.release_date?.date || "Unknown",
        developer: details.developers?.[0] || "Unknown"
      };
    }
    return null;
  } catch (error) {
    console.error("Error fetching game details:", error);
    return null;
  }
}