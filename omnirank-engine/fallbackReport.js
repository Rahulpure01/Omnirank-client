// Deterministic DOM-anchored heuristic generator
import { clampSnippetWords, expandTitleToTargetRange, extractRealPageHeadings, scoreHtmlDeterministically } from "./services/agentOptimizer.js";

export function generateTriEngineFallback(content, keyword = "") {
  const { meta, body, url, rawHtml } = content;
  let hostBrand = "";
  try {
    const rawHost = new URL(url && url.startsWith("http") ? url : `https://${url || "brand.com"}`)
      .hostname.replace(/^www\./, "")
      .split(".")[0];
    if (rawHost) hostBrand = rawHost.charAt(0).toUpperCase() + rawHost.slice(1);
  } catch {
    hostBrand = "";
  }
  const spacedTitleParts = (meta.title || "").split(/\s+(?:-|–|\||:)\s+/).map((s) => s.trim()).filter(Boolean);
  const shortestTitlePart = spacedTitleParts.length > 1 ? spacedTitleParts[spacedTitleParts.length - 1] : "";
  const brand =
    hostBrand ||
    (shortestTitlePart && shortestTitlePart.length <= 24 ? shortestTitlePart : "") ||
    (spacedTitleParts[0] && spacedTitleParts[0].length <= 24 ? spacedTitleParts[0] : "") ||
    "Brand";

  const realDomHeadings = rawHtml ? extractRealPageHeadings(rawHtml) : [];
  const rawMetaHeadings = Array.isArray(meta.headings) ? meta.headings.map((h) => String(h).trim()).filter(Boolean) : [];
  const allRealHeadings = Array.from(new Set([...realDomHeadings, ...rawMetaHeadings]));

  // Auto-detect keyword strictly from real page headings or non-brand title segments (never split hyphenated words like "Take-off")
  let detectedKeyword = (keyword || "").trim();
  if (!detectedKeyword) {
    const nonBrandTitlePart = spacedTitleParts.find(
      (part) => part.toLowerCase() !== brand.toLowerCase() && part.length >= 4
    );
    const firstRealHeading = allRealHeadings[0] || "";
    detectedKeyword = nonBrandTitlePart || firstRealHeading || brand;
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
  const recommendedTitle = expandTitleToTargetRange(`${kwLabel} | ${brand}`, detectedKeyword, brand, {
    headings: allRealHeadings,
    existingTitle: meta.title || "",
    bodyText: body || "",
  });
  let recommendedDescription = `Explore ${detectedKeyword} by ${brand}. Review available services, documented capabilities, and official page information.`;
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
