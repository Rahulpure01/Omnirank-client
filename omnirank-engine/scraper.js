import * as cheerio from "cheerio";
import fs from "fs";

function findChromePath() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROME_PATH,
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {}
  }
  return undefined;
}

// Reuse a single warm browser instance across requests to avoid 3-5s cold launches
let sharedBrowserPromise = null;

async function getSharedBrowser(chromium) {
  if (sharedBrowserPromise) {
    try {
      const existing = await sharedBrowserPromise;
      if (existing && existing.isConnected()) return existing;
    } catch (_) {}
    sharedBrowserPromise = null;
  }

  const chromePath = findChromePath();
  const launchOptions = {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--single-process",
      "--no-zygote",
    ],
  };

  if (chromePath) {
    launchOptions.executablePath = chromePath;
  }

  sharedBrowserPromise = chromium.launch(launchOptions).catch((err) => {
    sharedBrowserPromise = null;
    throw err;
  });

  return sharedBrowserPromise;
}

/**
 * Intelligent HTML extractor:
 * 1. Pehle fast fetch se static page try karta hai (4s max).
 * 2. Agar page React/Vite/SPA hai (body text < 300 chars ya <div id="root">),
 *    to warm Playwright browser page open karke JavaScript execute karta hai.
 */
export async function getHtml(url) {
  let rawFetchHtml = "";

  // 1. Fast tareeka (Standard HTTP fetch)
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(14000),
    });

    if (res.ok) {
      rawFetchHtml = await res.text();
      const $ = cheerio.load(rawFetchHtml);
      $("script,style,noscript").remove();

      const isReactEmpty = rawFetchHtml.includes('id="root"') && $("body").text().trim().length < 200;
      if ($("body").text().trim().length > 300 && !isReactEmpty) {
        return { html: rawFetchHtml, method: "fast-fetch" };
      }
    }
  } catch (err) {
    console.warn(`[getHtml] Fast fetch notice for ${url}:`, err.message);
  }

  // 2. React / Vite / Client-rendered site: Warm browser mein fast DOM hydration
  let playwright;
  try {
    playwright = await import("playwright");
  } catch (_) {
    return {
      html: rawFetchHtml,
      method: "fetch-only",
    };
  }

  const chromium = playwright.chromium || playwright.default?.chromium;
  if (!chromium) {
    return { html: rawFetchHtml, method: "fetch-fallback" };
  }

  let context = null;
  try {
    console.log(`🌐 [Playwright] Rendering React/SPA DOM on: ${url}`);
    const browser = await getSharedBrowser(chromium);
    context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
    });
    let page = await context.newPage();

    // Abort heavy media, fonts, images & analytics trackers to render 5x faster
    await page.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (["image", "media", "font"].includes(type)) {
        return route.abort();
      }
      return route.continue();
    });

    let navFailedMsg = "";
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 12000 }).catch((navErr) => {
      navFailedMsg = navErr.message || "Navigation failed";
      console.warn(`[Playwright] Navigation notice (${navFailedMsg}), checking DOM...`);
    });

    if (page.url().startsWith("chrome-error://")) {
      throw new Error(navFailedMsg || `Could not reach ${url}`);
    }

    // Wait briefly for React #root / #__next / #app to mount rendered content
    await page.waitForFunction(() => {
      const el = document.querySelector("#root, #__next, #app, main, article") || document.body;
      return el && el.innerText && el.innerText.trim().length > 60;
    }, { timeout: 2500 }).catch(() => {});

    await page.waitForTimeout(100).catch(() => {});

    const renderedHtml = await page.content();
    if (!renderedHtml || renderedHtml.length < 300) {
      throw new Error("Empty rendered DOM from Playwright");
    }
    console.log(`✅ [Playwright] Extracted rendered HTML (${renderedHtml.length} bytes)`);
    return { html: renderedHtml, method: "playwright-browser" };
  } catch (err) {
    console.warn(`⚠️ [Playwright] Browser rendering error for ${url}: ${err.message}`);
    return { html: rawFetchHtml, method: "fetch-after-browser-error" };
  } finally {
    if (context) {
      try { await context.close(); } catch (_) {}
    }
  }
}

export async function scrapeUrl(url) {
  let targetUrl = (url || "").trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = "https://" + targetUrl;
  }

  const { html, method } = await getHtml(targetUrl);
  if (!html || html.length < 50) {
    throw new Error("Page scrape nahi ho paya (empty response ya connection fail). Audit nahi chalaya.");
  }

  const $ = cheerio.load(html);

  const title = $("title").first().text().trim() || $('meta[property="og:title"]').attr("content") || "";
  const description = $('meta[name="description"]').attr("content") || $('meta[property="og:description"]').attr("content") || "";

  // Check if the page is a bot-block or maintenance splash page
  const lowerHtml = html.toLowerCase();
  const isBlocked = lowerHtml.includes("access denied") ||
                    lowerHtml.includes("attention required! | cloudflare") ||
                    lowerHtml.includes("oops! something went wrong please contact your administrator") ||
                    (title.toLowerCase().includes("site maintenance") && html.length < 5000);

  if (isBlocked) {
    throw new Error(`Page scrape nahi ho paya (anti-bot / Cloudflare WAF block on ${targetUrl}). Audit nahi chalaya.`);
  }

  const meta = {
    title,
    description,
    canonical: $('link[rel="canonical"]').attr("href") || targetUrl,
    h1Count: $("h1").length,
    headings: $("h1,h2,h3,h4").map((_, el) => ({
      level: el.tagName.toUpperCase(),
      text: $(el).text().trim(),
    })).get().filter(h => h.text.length > 0).slice(0, 25),
    jsonLd: $('script[type="application/ld+json"]').map((_, el) => {
      try { return JSON.parse($(el).html()); } catch { return null; }
    }).get().filter(Boolean).slice(0, 5),
    isSpaHydrated: method === "playwright-browser",
  };

  $("script,style,nav,footer,header,svg,noscript,iframe").remove();
  const body = $("body").text().replace(/\s+/g, " ").trim().slice(0, 9000);

  if (!body || body.length < 300) {
    throw new Error("Page scrape nahi ho paya (JS-render ya anti-bot). Audit nahi chalaya.");
  }

  return {
    meta,
    body,
    url: targetUrl,
    rawHtml: html,
    renderMethod: method,
  };
}
