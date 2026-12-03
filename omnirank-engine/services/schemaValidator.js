import * as cheerio from "cheerio";

/**
 * Independent JSON-LD Schema.org validator (separate from heuristic page scoring).
 * Strictly checks:
 * 1. Valid JSON syntax per <script type="application/ld+json">
 * 2. Valid @context pointing to schema.org
 * 3. Valid @type declarations on every node (including @graph & nested mainEntity)
 * 4. Type-specific required fields (FAQPage, Question, Answer, WebPage, Organization)
 * 5. Visible-DOM parity: FAQ questions & accepted answers must visibly appear on the page
 */
export function validateJsonLdSchemas(html = "") {
  const rawHtml = String(html || "");
  const $ = cheerio.load(rawHtml || "<html><body></body></html>");

  // Extract visible body text only (strip hidden & non-rendered elements)
  const $vis = cheerio.load(rawHtml || "<html><body></body></html>");
  $vis("script, style, noscript, template, [hidden], [aria-hidden='true']").remove();
  $vis("[style]").each((_, el) => {
    const st = ($vis(el).attr("style") || "").toLowerCase();
    if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(st)) {
      $vis(el).remove();
    }
  });
  const visibleBodyNormalized = $vis("body").text().replace(/\s+/g, " ").trim().toLowerCase();

  const scripts = $('script[type="application/ld+json"]');
  const scriptCount = scripts.length;
  const errors = [];
  const warnings = [];
  const detectedTypes = [];

  let validJsonCount = 0;
  let validContextCount = 0;
  let validTypeNodesCount = 0;
  let nodeCount = 0;
  let faqCount = 0;
  let faqCompleteCount = 0;
  let faqVisibleMatchedCount = 0;

  const isSchemaOrgContext = (ctx) => {
    if (!ctx) return false;
    if (typeof ctx === "string") return /^https?:\/\/schema\.org\/?$/i.test(ctx.trim());
    if (Array.isArray(ctx)) return ctx.some((c) => isSchemaOrgContext(c));
    if (typeof ctx === "object" && typeof ctx["@vocab"] === "string") {
      return /^https?:\/\/schema\.org\/?$/i.test(ctx["@vocab"].trim());
    }
    return false;
  };

  const inspectNode = (node, scriptIdx) => {
    if (!node || typeof node !== "object") return;
    nodeCount++;

    const rawType = node["@type"];
    const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
    if (types.length === 0) {
      errors.push(`Script #${scriptIdx}: Missing "@type" on JSON-LD node.`);
      return;
    }

    validTypeNodesCount++;
    for (const t of types) {
      if (!detectedTypes.includes(String(t))) detectedTypes.push(String(t));
    }

    if (types.includes("WebPage")) {
      if (!node.name && !node.headline) {
        warnings.push(`Script #${scriptIdx}: WebPage node missing "name" or "headline".`);
      }
      if (!node.url) {
        warnings.push(`Script #${scriptIdx}: WebPage node missing "url".`);
      }
    }

    if (types.includes("Organization")) {
      if (!node.name) {
        errors.push(`Script #${scriptIdx}: Organization node missing required "name".`);
      }
    }

    if (types.includes("FAQPage")) {
      const items = Array.isArray(node.mainEntity)
        ? node.mainEntity
        : node.mainEntity
        ? [node.mainEntity]
        : [];
      if (items.length === 0) {
        errors.push(`Script #${scriptIdx}: FAQPage missing "mainEntity" array of Question items.`);
      }

      for (let qIdx = 0; qIdx < items.length; qIdx++) {
        const q = items[qIdx];
        faqCount++;
        const qType = q?.["@type"];
        const qName = String(q?.name || "").trim();
        const ansType = q?.acceptedAnswer?.["@type"];
        const ansText = String(q?.acceptedAnswer?.text || "").trim();

        const hasValidStructure =
          qType === "Question" &&
          qName.length >= 5 &&
          ansType === "Answer" &&
          ansText.length >= 10;

        if (!hasValidStructure) {
          errors.push(
            `Script #${scriptIdx} FAQ #${qIdx + 1}: Requires @type="Question", question "name", and acceptedAnswer (@type="Answer", non-empty "text").`
          );
          continue;
        }
        faqCompleteCount++;

        const qNorm = qName.replace(/\s+/g, " ").toLowerCase();
        const aNorm = ansText.replace(/\s+/g, " ").toLowerCase();
        const qVisible = visibleBodyNormalized.includes(qNorm);
        const aVisible = visibleBodyNormalized.includes(aNorm);

        if (qVisible && aVisible) {
          faqVisibleMatchedCount++;
        } else {
          const missingPart = !qVisible && !aVisible
            ? "both question & answer missing from visible DOM"
            : !qVisible
            ? "question text missing from visible DOM"
            : "answer text missing from visible DOM";
          errors.push(`Script #${scriptIdx} FAQ #${qIdx + 1}: Visible page parity FAILED (${missingPart}).`);
        }
      }
    }

    // Recurse into nested mainEntity if WebPage embeds FAQPage without @graph
    if (node.mainEntity && !types.includes("FAQPage")) {
      if (Array.isArray(node.mainEntity)) {
        node.mainEntity.forEach((child) => inspectNode(child, scriptIdx));
      } else if (typeof node.mainEntity === "object") {
        inspectNode(node.mainEntity, scriptIdx);
      }
    }
  };

  scripts.each((idx, el) => {
    const scriptNum = idx + 1;
    const content = ($(el).html() || "").trim();
    if (!content) {
      errors.push(`Script #${scriptNum}: Empty <script type="application/ld+json"> tag.`);
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
      validJsonCount++;
    } catch (err) {
      errors.push(`Script #${scriptNum}: Invalid JSON syntax (${err.message}).`);
      return;
    }

    const roots = Array.isArray(parsed) ? parsed : [parsed];
    for (const root of roots) {
      if (!root || typeof root !== "object") {
        errors.push(`Script #${scriptNum}: JSON-LD root must be an object or array of objects.`);
        continue;
      }

      if (isSchemaOrgContext(root["@context"])) {
        validContextCount++;
      } else {
        errors.push(`Script #${scriptNum}: Missing or invalid "@context" (expected https://schema.org).`);
      }

      if (Array.isArray(root["@graph"])) {
        root["@graph"].forEach((gNode) => inspectNode(gNode, scriptNum));
      } else {
        inspectNode(root, scriptNum);
      }
    }
  });

  if (scriptCount === 0) {
    errors.push('No <script type="application/ld+json"> structured data found on page.');
  }

  const checks = [
    {
      rule: "Valid JSON Syntax",
      passed: scriptCount > 0 && validJsonCount === scriptCount,
      detail: scriptCount > 0 ? `${validJsonCount}/${scriptCount} JSON-LD script(s) parse cleanly` : "No JSON-LD script found",
    },
    {
      rule: "Schema.org @context",
      passed: scriptCount > 0 && validContextCount >= scriptCount,
      detail: scriptCount > 0 ? `${validContextCount} root node(s) declare https://schema.org` : "Missing @context",
    },
    {
      rule: "Valid @type Declarations",
      passed: nodeCount > 0 && validTypeNodesCount === nodeCount,
      detail: nodeCount > 0 ? `${validTypeNodesCount}/${nodeCount} node(s) valid (${detectedTypes.join(", ") || "none"})` : "No typed schema nodes",
    },
    {
      rule: "FAQPage Question/Answer Structure",
      passed: faqCount > 0 && faqCompleteCount === faqCount,
      detail: faqCount > 0 ? `${faqCompleteCount}/${faqCount} Question/Answer item(s) structurally valid` : "No FAQPage Question items found",
    },
    {
      rule: "FAQ Visible DOM Parity (Matches Page Text)",
      passed: faqCount > 0 && faqVisibleMatchedCount === faqCount,
      detail:
        faqCount > 0
          ? `${faqVisibleMatchedCount}/${faqCount} FAQ Q&A pair(s) match visible body text`
          : "No visible FAQ parity to verify",
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;

  return {
    validatorName: "Independent JSON-LD Structural & Visible Parity Validator",
    scriptCount,
    nodeCount,
    validJsonCount,
    detectedTypes,
    passedCount,
    totalChecks: checks.length,
    valid: errors.length === 0 && checks.every((c) => c.passed),
    checks,
    errors,
    warnings,
  };
}
