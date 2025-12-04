import { AnalysisReport, SteamReview } from "../types";

export const analyzeReviewsWithGemini = async (
  gameName: string,
  reviews: SteamReview[],
  onProgress?: (receivedChars: number) => void
): Promise<AnalysisReport> => {
  
  // 1. Timeout Controller (60s)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  try {
    const rawKey = localStorage.getItem('user_deepseek_api_key') || '';
    const clientKey = rawKey.replace(/[^\x00-\x7F]/g, "").trim();
    
    console.log(`[AIService] Requesting analysis for ${gameName} (${reviews.length} reviews)...`);

    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'x-api-key': clientKey
      },
      body: JSON.stringify({ gameName, reviews }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      let errorMessage = `HTTP Error ${response.status}`;
      try {
          const errorData = await response.json();
          if (errorData.error) errorMessage = errorData.error;
      } catch {
          const text = await response.text();
          if (text) errorMessage = `Error: ${text.substring(0, 100)}`;
      }
      throw new Error(errorMessage);
    }

    if (!response.body) throw new Error("Server returned empty response");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = '';
    
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        
        if (chunk.includes("ERROR_BLOCK:")) {
            const parts = chunk.split("ERROR_BLOCK:");
            fullText += parts[0];
            // Don't throw immediately, try to use what we have, but log error
            console.error("Stream Error Block:", parts[1]);
            break;
        }

        fullText += chunk;
        if (onProgress) onProgress(fullText.length);
    }
    fullText += decoder.decode(); // Flush

    console.log("[AIService] Raw Response from AI:\n", fullText);

    // --- Parsing Logic ---
    let cleanText = fullText.trim();
    
    // Remove <think> tags
    cleanText = cleanText.replace(/<think>[\s\S]*?<\/think>/gi, '');
    // Remove Markdown
    cleanText = cleanText.replace(/```json/gi, '').replace(/```/g, '');
    
    // Attempt to extract JSON
    const firstOpen = cleanText.indexOf('{');
    const lastClose = cleanText.lastIndexOf('}');
    
    if (firstOpen !== -1 && lastClose !== -1) {
        cleanText = cleanText.substring(firstOpen, lastClose + 1);
    }

    try {
        // Try strict parse first
        const report = JSON.parse(cleanText) as AnalysisReport;
        return {
            summary: report.summary || "暂无总结",
            positivePoints: report.positivePoints || [],
            negativePoints: report.negativePoints || [],
            technicalIssues: report.technicalIssues || [],
            verdict: report.verdict || "建议观望",
            sentimentScore: typeof report.sentimentScore === 'number' ? report.sentimentScore : 0
        };
    } catch (e) {
        console.warn("[AIService] JSON Parse Failed. Using Brute Force Fallback.");
        
        // --- Brute Force Fallback ---
        // If JSON fails, the AI probably outputted raw text or broken JSON.
        // We will just display the raw text in the summary.
        
        const fallbackSummary = cleanText
            .replace(/[{}"[\],]/g, ' ') // Remove JSON chars
            .replace(/\s+/g, ' ')
            .substring(0, 1000);

        return {
            summary: `【解析异常 - 显示原始内容】\n${fallbackSummary}`,
            positivePoints: ["解析失败 (见总结)"],
            negativePoints: ["解析失败 (见总结)"],
            technicalIssues: ["无法提取"],
            verdict: "格式错误",
            sentimentScore: 0
        };
    }
    
  } catch (error) {
    console.error("[AIService] Error:", error);
    throw error;
  }
};