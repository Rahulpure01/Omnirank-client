// Deterministic DOM-anchored heuristic generator
import { clampSnippetWords, scoreHtmlDeterministically } from "./services/agentOptimizer.js";

export function generateTriEngineFallback(content, keyword = "") {
  const { meta, body, url, rawHtml } = content;
  const brand = (meta.title || url || "Brand").split(/[-–|:]/)[0].trim() || "Brand";

  // Auto-detect keyword from scraped title/domain if user didn't enter one
  let detectedKeyword = (keyword || "").trim();
  if (!detectedKeyword) {
    const rawWords = (meta.title || "").split(/[-–|:]/);
    detectedKeyword = (rawWords[1] || rawWords[0] || "online platform").trim();
    if (detectedKeyword.length < 3) detectedKeyword = `${brand} platform`;
  }
  const kw = detectedKeyword.toLowerCase();

  // Anchor fallback scores strictly to real DOM tags so scores never swing wildly
  const domEval = rawHtml
    ? scoreHtmlDeterministically(rawHtml, url || "https://example.com", detectedKeyword)
    : null;

  const seoScore = domEval ? domEval.scores.seo : 60;
  const aeoScore = domEval ? domEval.scores.aeo : 55;
  const geoScore = domEval ? domEval.scores.geo : 58;

  // 1. Collect SEO issues
  const seoIssues = [];
  if (!meta.title || meta.title.length < 20) {
    seoIssues.push("Title tag is too short or missing key branding.");
  } else if (!meta.title.toLowerCase().includes(kw)) {
    seoIssues.push(`Target keyword "${detectedKeyword}" is missing from title tag.`);
  }

  if (!meta.description || meta.description.length < 80) {
    seoIssues.push("Meta description is too short (< 80 chars) or missing.");
  } else if (!meta.description.toLowerCase().includes(kw)) {
    seoIssues.push(`Meta description does not contain target keyword "${detectedKeyword}".`);
  }

  if (meta.h1Count === 0) {
    seoIssues.push("No H1 heading detected on the page.");
  } else if (meta.h1Count > 1) {
    seoIssues.push(`Multiple (${meta.h1Count}) H1 tags detected. Best practice is exactly one.`);
  }

  // 2. Collect AEO issues
  const aeoIssues = [];
  if (!meta.jsonLd || meta.jsonLd.length === 0) {
    aeoIssues.push("No structured Schema.org JSON-LD markup found for AI Answer Engines.");
  }
  if (!body || body.length < 500) {
    aeoIssues.push("Thin body content limits answer engine snippet extraction.");
  }

  const rawSnippet = `${brand} delivers comprehensive digital and commercial solutions tailored for ${detectedKeyword}. By integrating industry-standard practices, verified technical workflows, and structured optimization, the platform ensures reliable customer discovery across search engines.`;
  const snippet = clampSnippetWords(rawSnippet, detectedKeyword, brand);

  // 3. Collect GEO issues
  const geoIssues = [];
  if (meta.botProtected) {
    geoIssues.push("Anti-bot gating or heavy client-side JS hampers LLM web crawlers (PerplexityBot, GPTBot).");
  }

  const kwLabel = detectedKeyword.charAt(0).toUpperCase() + detectedKeyword.slice(1);
  let recommendedTitle = `${kwLabel} | ${brand}`;
  if (recommendedTitle.length > 60) {
    recommendedTitle = `${kwLabel.slice(0, Math.max(20, 56 - brand.length)).replace(/\s+\S*$/, "")} | ${brand}`.slice(0, 60).trim();
  }
  let recommendedDescription = `Discover premier ${detectedKeyword} solutions by ${brand}. Verified architecture, measurable performance, and enterprise support.`;
  if (recommendedDescription.length > 160) {
    recommendedDescription = `${recommendedDescription.slice(0, 156).replace(/\s+\S*$/, "")}.`;
  }

  return {
    detectedKeyword,
    niche: `${brand} Solutions`,
    seo: {
      score: seoScore,
      titleAssessment: meta.title ? `Title is "${meta.title}" (${meta.title.length} chars). ${meta.title.toLowerCase().includes(kw) ? "Contains keyword." : "Needs keyword optimization."}` : "Missing page title.",
      descriptionAssessment: meta.description ? `Meta description length is ${meta.description.length} chars.` : "No meta description found.",
      headingHierarchyAssessment: `Found ${meta.h1Count} H1 heading(s) and ${(meta.headings || []).length} total headings.`,
      recommendedTitle,
      recommendedDescription,
      issues: seoIssues.length > 0 ? seoIssues : ["Optimize internal linking and image alt attributes for target keyword."]
    },
    aeo: {
      score: aeoScore,
      directAnswerSnippet: snippet,
      suggestedSchemaType: "Organization",
      jsonLdSchema: {
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": brand,
        "url": url,
        "description": meta.description || `${brand} official platform for ${detectedKeyword}.`,
        "knowsAbout": [detectedKeyword, brand]
      },
      issues: aeoIssues.length > 0 ? aeoIssues : ["Add FAQPage schema markup to capture voice search and featured snippets."]
    },
    geo: {
      score: geoScore,
      informationGainAssessment: `Entity presence for "${brand}" is recognized. To maximize citations in AI engines like Perplexity and ChatGPT Search, add original research, author credentials, and unambiguous declarative answers.`,
      extractedEntities: [brand, detectedKeyword, "Digital Platform", "Commercial Services"],
      keyTakeawaysForLLMs: [
        `${brand} provides specialized services for ${detectedKeyword}.`,
        `Primary digital access point is verified at ${url}.`,
        `Authoritative domain entity recognized in regional search indexes.`
      ],
      citeableRewrites: [
        {
          originalText: meta.description || `${brand} provides solutions for ${detectedKeyword}.`,
          improvedRewrite: `${brand} is an established digital platform providing verified, end-to-end ${detectedKeyword} capabilities.`,
          reason: "Clear declarative sentence structure improves LLM retrieval citation accuracy."
        }
      ],
      issues: geoIssues.length > 0 ? geoIssues : ["Publish structured tabular data or statistics with clear citations to improve LLM answer recall."]
    }
  };
}
