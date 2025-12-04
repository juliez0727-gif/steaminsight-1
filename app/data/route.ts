import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic'; // Prevent static caching

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get('url');

  if (!targetUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  try {
    // Determine content type based on target URL to set headers appropriately
    const isJson = targetUrl.includes('json=1') || targetUrl.includes('api/');

    const response = await fetch(targetUrl, {
      headers: {
        // Pretend to be a browser to avoid some basic blocks
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': isJson ? 'application/json' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Upstream error: ${response.status}` },
        { status: response.status }
      );
    }

    // Forward the content
    if (isJson) {
        const data = await response.json();
        return NextResponse.json(data);
    } else {
        const text = await response.text();
        // Return HTML as text inside a JSON wrapper to simplify client handling
        // or return raw text with correct content-type. 
        // Here we return JSON wrapper for consistency with steamService expectations.
        return NextResponse.json({ contents: text });
    }

  } catch (error: any) {
    console.error('Proxy error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}