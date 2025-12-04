import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Extend timeout for Vercel

export async function POST(request: Request) {
  try {
    // 1. Get API Key
    const clientKey = request.headers.get('x-api-key');
    const serverKey = process.env.DEEPSEEK_API_KEY || process.env.API_KEY; 
    const apiKey = (clientKey || serverKey || "").trim();
    
    // 2. Auth Check
    if (!apiKey) {
      console.error("[API/Analyze] CRITICAL: API_KEY is missing.");
      return NextResponse.json(
        { error: "API_KEY_MISSING: 请点击右上角钥匙图标配置 DeepSeek API Key。" }, 
        { status: 401 }
      );
    }

    const body = await request.json();
    const { gameName, reviews } = body;

    // 3. Input Validation
    if (!reviews || !Array.isArray(reviews) || reviews.length === 0) {
        return NextResponse.json({ error: "NO_DATA: 没有评论数据可供分析。" }, { status: 400 });
    }

    // 4. Input Slicing (Ensure strict limit on server side too)
    const effectiveReviews = reviews.slice(0, 50).map((r: any) => {
      const vote = r.voted_up ? "POS" : "NEG";
      const cleanContent = (r.review || "")
        .replace(/[\r\n\t]/g, " ")
        .replace(/["\\]/g, "") 
        .substring(0, 150); 
      return `[${vote}] ${cleanContent}`;
    });

    const reviewsText = effectiveReviews.join("\n");
    
    // 5. System Prompt
    const systemPrompt = `你是一个游戏舆情分析师。请分析评论并输出纯JSON。

必须包含以下字段：
{
  "summary": "总结(100字)",
  "positivePoints": ["优点1", "优点2"],
  "negativePoints": ["缺点1", "缺点2"],
  "technicalIssues": ["问题1"],
  "verdict": "购买建议",
  "sentimentScore": 80
}

严禁使用Markdown。严禁输出 <think>。`;

    const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

    console.log(`[API/Analyze] Streaming request to DeepSeek for ${gameName}...`);

    const response = await fetch(DEEPSEEK_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: "deepseek-chat",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: `游戏名：${gameName}\n评论样本：\n${reviewsText}` }
            ],
            stream: true,
            temperature: 0.2,
            max_tokens: 2000
        })
    });

    if (!response.ok) {
        const errText = await response.text();
        console.error("[API/Analyze] Upstream Error:", response.status, errText);
        return NextResponse.json({ error: `DeepSeek API Error: ${response.status}` }, { status: response.status });
    }

    if (!response.body) {
        throw new Error("DeepSeek returned empty body");
    }

    // 6. SSE Parsing Stream (Robust Implementation)
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    
    const stream = new ReadableStream({
        async start(controller) {
            const reader = response.body?.getReader();
            if (!reader) {
                controller.close();
                return;
            }

            let buffer = '';

            const processBuffer = () => {
                const lines = buffer.split('\n');
                // We keep the last part in buffer because it might be incomplete
                // UNLESS the buffer ends with \n, in which case the last part is empty string
                
                // If the buffer doesn't end with \n, the last element is the incomplete chunk
                // We must pop it back to buffer
                buffer = lines.pop() || '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    if (trimmed === 'data: [DONE]') continue;
                    
                    if (trimmed.startsWith('data:')) {
                        try {
                            const jsonStr = trimmed.slice(5).trim();
                            const json = JSON.parse(jsonStr);
                            if (json.choices?.[0]?.delta?.content) {
                                controller.enqueue(encoder.encode(json.choices[0].delta.content));
                            }
                        } catch (e) {
                            // Partial JSON or error in chunk, skip safely
                        }
                    }
                }
            };

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    
                    buffer += decoder.decode(value, { stream: true });
                    processBuffer();
                }
                
                // Flush remaining buffer logic
                // Sometimes the last chunk comes without a newline
                if (buffer.trim().startsWith('data:')) {
                     const trimmed = buffer.trim();
                     if (trimmed !== 'data: [DONE]') {
                         try {
                             const jsonStr = trimmed.slice(5).trim();
                             const json = JSON.parse(jsonStr);
                             if (json.choices?.[0]?.delta?.content) {
                                 controller.enqueue(encoder.encode(json.choices[0].delta.content));
                             }
                         } catch (e) {}
                     }
                }

            } catch (e: any) {
                console.error("Stream reading error", e);
                const errorJson = JSON.stringify({ error: e.message || "Stream Interrupted" });
                controller.enqueue(encoder.encode(`\n\nERROR_BLOCK:${errorJson}`)); 
            } finally {
                controller.close();
            }
        }
    });

    return new Response(stream, {
        headers: { 
            'Content-Type': 'text/plain; charset=utf-8',
            'Connection': 'keep-alive',
            'Cache-Control': 'no-cache'
        }
    });

  } catch (error: any) {
    console.error("[API/Analyze] Internal Server Error:", error);
    return NextResponse.json({ error: `SERVER_ERROR: ${error.message}` }, { status: 500 });
  }
}