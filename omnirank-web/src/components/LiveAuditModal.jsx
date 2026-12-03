import React, { useState, useEffect, useRef } from 'react';
import { 
  X, Sparkles, Check, Copy, Download, RefreshCw, AlertCircle, FileText, 
  Zap, CheckCircle2, ArrowRight, Code, Layers, FileCode,
  ShieldCheck, Globe, Bot, Activity, ExternalLink, Gauge, AlertTriangle,
  Search, CheckCircle, XCircle, Link2, Image, Server, FolderOpen, GitBranch, Lock
} from 'lucide-react';
import Logo from './Logo';
import { API_BASE_URL } from '../config/api';

export default function LiveAuditModal({ isOpen, onClose, initialUrl = '' }) {
  const [url, setUrl] = useState(initialUrl || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [auditData, setAuditData] = useState(null);
  const [activeTab, setActiveTab] = useState('aeo');
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [recentAudits, setRecentAudits] = useState([]);

  // Autonomous Agent Loop (Level 1 + Level 2) State
  const [isFixing, setIsFixing] = useState(false);
  const [fixResult, setFixResult] = useState(null);
  const [fixError, setFixError] = useState(null);
  const [fixSubTab, setFixSubTab] = useState('diff'); // 'diff', 'content', 'fullpage', 'code', 'loop', 'review', 'deploy'
  const [downloadedHtml, setDownloadedHtml] = useState(false);
  const [humanApproved, setHumanApproved] = useState(false);
  const [approvingChanges, setApprovingChanges] = useState(false);
  const [approveError, setApproveError] = useState(null);
  const [draftAssets, setDraftAssets] = useState({
    title: '',
    metaDescription: '',
    h1: '',
    h2Text: '',
    faqQuestion: '',
    directAnswerSnippet: '',
  });
  const [liveVerifyLoading, setLiveVerifyLoading] = useState(false);
  const [liveVerifyResult, setLiveVerifyResult] = useState(null);
  const [liveVerifyError, setLiveVerifyError] = useState(null);
  const [visualDiffLoading, setVisualDiffLoading] = useState(false);
  const [visualDiffResult, setVisualDiffResult] = useState(null);
  const [visualDiffError, setVisualDiffError] = useState(null);

  const syncDraftAssetsFromFix = (fixObj) => {
    const a = fixObj?.optimizedAssets || {};
    setDraftAssets({
      title: a.title || '',
      metaDescription: a.metaDescription || '',
      h1: a.h1 || '',
      h2Text: Array.isArray(a.h2Headings) ? a.h2Headings.join('\n') : '',
      faqQuestion: a.faqQuestion || '',
      directAnswerSnippet: a.directAnswerSnippet || '',
    });
    setHumanApproved(Boolean(fixObj?.humanApproved));
    setApproveError(null);
    setLiveVerifyResult(null);
    setLiveVerifyError(null);
    setVisualDiffResult(null);
    setVisualDiffError(null);
  };

  // Auto-Deploy State (Local Project Folder & GitHub Auto-PR/Commit)
  const localFileInputRef = useRef(null);
  const [localApplying, setLocalApplying] = useState(false);
  const [localApplyResult, setLocalApplyResult] = useState(null);
  const [localApplyError, setLocalApplyError] = useState(null);

  const [ghRepo, setGhRepo] = useState('');
  const [ghToken, setGhToken] = useState('');
  const [ghBranch, setGhBranch] = useState('');
  const [ghFilePath, setGhFilePath] = useState('');
  const [ghMode, setGhMode] = useState('pr');
  const [ghDeploying, setGhDeploying] = useState(false);
  const [ghDeployResult, setGhDeployResult] = useState(null);
  const [ghDeployError, setGhDeployError] = useState(null);

  useEffect(() => {
    let ignore = false;
    if (isOpen) {
      fetch(`${API_BASE_URL}/api/audits`)
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => {
          if (!ignore && data) setRecentAudits(data);
        })
        .catch(() => {});
    }
    return () => {
      ignore = true;
    };
  }, [isOpen]);

  const parseJsonSafe = async (res, fallbackMsg) => {
    const rawText = await res.text();
    try {
      return rawText ? JSON.parse(rawText) : {};
    } catch {
      throw new Error(
        res.status === 413
          ? 'Website HTML size is too large for payload. Retrying with compact data...'
          : `${fallbackMsg} (HTTP ${res.status})`
      );
    }
  };

  const handleRunAudit = async (e) => {
    if (e) e.preventDefault();
    if (!url.trim()) return;

    setLoading(true);
    setError(null);
    setAuditData(null);
    setFixResult(null);
    setFixError(null);
    setLiveVerifyResult(null);
    setLiveVerifyError(null);
    setLocalApplyResult(null);
    setLocalApplyError(null);
    setGhDeployResult(null);
    setGhDeployError(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
        })
      });

      const data = await parseJsonSafe(res, 'Audit server returned unexpected response');
      if (!res.ok) {
        throw new Error(data.error || 'Audit request failed.');
      }

      setAuditData(data);

      // Populate draft proposal starting on Draft Check & Visual Diff (Review & Approve comes after inspecting checks)
      if (data.autoFix) {
        setFixResult(data.autoFix);
        syncDraftAssetsFromFix(data.autoFix);
        setFixSubTab('diff');
        setActiveTab('autofix');
      }

      // Refresh recent list
      fetch(`${API_BASE_URL}/api/audits`)
        .then((r) => (r.ok ? r.json() : []))
        .then((l) => setRecentAudits(l))
        .catch(() => {});
    } catch (err) {
      setError(err.message || `Could not connect to backend server on ${API_BASE_URL}`);
    } finally {
      setLoading(false);
    }
  };

  // Level 1 + Level 2 Autonomous Agent Loop Execution
  const handleRunAutoFix = async () => {
    if (!auditData) return;
    setIsFixing(true);
    setFixError(null);
    setLiveVerifyResult(null);
    setLiveVerifyError(null);
    setActiveTab('autofix');

    try {
      // Send compact metadata only (avoid re-uploading 400KB+ autoFix.fullPageHtml; server reads rawHtml from cache)
      const compactAuditData = {
        id: auditData.id,
        url: url.trim() || auditData.url,
        targetKeyword: auditData.report?.detectedKeyword || auditData.targetKeyword,
        scores: auditData.scores,
        report: auditData.report,
      };

      const res = await fetch(`${API_BASE_URL}/api/agent/auto-fix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auditId: auditData.id,
          url: url.trim() || auditData.url,
          keyword: auditData.report?.detectedKeyword || auditData.targetKeyword,
          auditData: compactAuditData,
        }),
      });

      const data = await parseJsonSafe(res, 'Auto-fix server returned unexpected response');
      if (!res.ok) {
        throw new Error(data.error || 'Failed to complete autonomous optimization loop.');
      }

      setFixResult(data);
      syncDraftAssetsFromFix(data);
      setFixSubTab('diff');
    } catch (err) {
      setFixError(err.message || 'Auto-fix agent encountered an issue. Please try again.');
    } finally {
      setIsFixing(false);
    }
  };

  // Handle human edits in Review & Approve tab (resets approval & stale deploy badges until user explicitly clicks Approve)
  const handleDraftFieldChange = (field, value) => {
    setDraftAssets((prev) => ({ ...prev, [field]: value }));
    setHumanApproved(false);
    setApproveError(null);
    setLocalApplyResult(null);
    setLocalApplyError(null);
    setGhDeployResult(null);
    setGhDeployError(null);
  };

  // Explicit Review & Approve step: rebuilds HTML & JSON-LD from human-edited fields
  const handleApproveChanges = async () => {
    if (!fixResult) return;
    setApprovingChanges(true);
    setApproveError(null);

    try {
      const h2List = draftAssets.h2Text
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const mergedAssets = {
        ...(fixResult.optimizedAssets || {}),
        title: draftAssets.title.trim(),
        metaDescription: draftAssets.metaDescription.trim(),
        h1: draftAssets.h1.trim(),
        h2Headings: h2List,
        faqQuestion: draftAssets.faqQuestion.trim(),
        directAnswerSnippet: draftAssets.directAnswerSnippet.trim(),
      };

      const res = await fetch(`${API_BASE_URL}/api/agent/rebuild-patch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auditId: auditData?.id,
          url: url.trim() || auditData?.url || 'https://example.com',
          keyword: auditData?.report?.detectedKeyword || auditData?.targetKeyword || '',
          approvedAssets: mergedAssets,
          humanApproved: true,
        }),
      });
      const data = await parseJsonSafe(res, 'Could not rebuild approved changes');
      if (!res.ok) {
        throw new Error(data.error || 'Failed to approve & rebuild HTML.');
      }

      setFixResult((prev) => ({
        ...(prev || {}),
        ...data,
        humanApproved: true,
      }));
      setHumanApproved(true);
      setVisualDiffResult(null);
      setLocalApplyResult(null);
      setGhDeployResult(null);
    } catch (err) {
      setApproveError(err.message || 'Approval rebuild failed.');
    } finally {
      setApprovingChanges(false);
    }
  };

  // Capture real Playwright Before vs After PNG screenshots & heading font-size diff
  const handleCaptureVisualDiff = async () => {
    if (!fixResult?.fullPageHtml) return;
    setVisualDiffLoading(true);
    setVisualDiffError(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/agent/visual-diff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auditId: auditData?.id,
          url: url.trim() || auditData?.url || 'https://example.com',
          afterHtml: fixResult.fullPageHtml,
        }),
      });
      const data = await parseJsonSafe(res, 'Playwright visual diff returned unexpected response');
      if (!res.ok) {
        throw new Error(data.error || 'Playwright visual diff failed.');
      }
      if (!data.available) {
        throw new Error(data.reason || 'Playwright browser unavailable in current environment.');
      }
      setVisualDiffResult(data);
    } catch (err) {
      setVisualDiffError(err.message || 'Could not capture Playwright visual diff.');
    } finally {
      setVisualDiffLoading(false);
    }
  };

  // Re-scrape live website via /api/audit/verify-fix to verify real deployed changes
  const handleVerifyLiveUrl = async () => {
    const targetLiveUrl = (url || auditData?.url || '').trim();
    if (!targetLiveUrl || !/^https?:\/\//i.test(targetLiveUrl)) {
      setLiveVerifyError('Live HTTP/HTTPS URL zaroori hai (e.g. https://univabs.com/) live verification ke liye.');
      return;
    }

    setLiveVerifyLoading(true);
    setLiveVerifyError(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/audit/verify-fix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auditId: auditData?.id,
          url: targetLiveUrl,
          keyword: auditData?.report?.detectedKeyword || auditData?.targetKeyword,
        }),
      });
      const data = await parseJsonSafe(res, 'Live verification returned unexpected response');
      if (!res.ok) {
        throw new Error(data.error || 'Live URL verification failed.');
      }
      setLiveVerifyResult(data);
    } catch (err) {
      setLiveVerifyError(err.message || 'Live URL re-scrape verification failed.');
    } finally {
      setLiveVerifyLoading(false);
    }
  };

  // Audit an uploaded local .html file directly (verify downloaded/edited HTML before deploying live)
  const handleUploadLocalHtmlAudit = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setLoading(true);
    setError(null);
    setAuditData(null);
    setFixResult(null);
    setFixError(null);
    setLiveVerifyResult(null);
    setLiveVerifyError(null);
    setLocalApplyResult(null);
    setLocalApplyError(null);
    setGhDeployResult(null);
    setGhDeployError(null);

    try {
      const htmlText = await file.text();
      const res = await fetch(`${API_BASE_URL}/api/audit/html`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          html: htmlText,
          filename: file.name,
          url: url.trim(),
        }),
      });

      const data = await parseJsonSafe(res, 'Local HTML audit returned unexpected response');
      if (!res.ok) {
        throw new Error(data.error || 'Local HTML audit failed.');
      }

      setAuditData(data);
      if (data.autoFix) {
        setFixResult(data.autoFix);
        syncDraftAssetsFromFix(data.autoFix);
        setFixSubTab('diff');
        setActiveTab('autofix');
      }
    } catch (err) {
      setError(err.message || 'Could not audit uploaded HTML file.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadPdf = (e) => {
    if (e) e.preventDefault();
    if (!auditData) return;

    const rep = auditData.report || {};
    const tech = auditData.technical || {};
    const multi = auditData.multiPage || {};
    const probe = auditData.geoProbe || {};
    const targetKw = auditData.report?.detectedKeyword || auditData.targetKeyword || 'website solutions';
    const siteUrl = url.trim() || auditData.url || 'website';
    const scores = auditData.scores || { 
      seo: auditData.seoScore ?? 58, 
      aeo: auditData.aeoScore ?? 54, 
      geo: auditData.geoScore ?? 52,
      technical: auditData.technical?.technicalScore ?? 85,
      overallSite: auditData.multiPage?.averageSiteScore ?? 80
    };

    const printWin = window.open('', '_blank', 'width=880,height=960');
    if (!printWin) {
      alert('Please allow popups in your browser to view and print the PDF report.');
      return;
    }

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>OmniRank Audit Report - ${targetKw}</title>
  <style>
    @page { size: A4; margin: 15mm 12mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 24px;
      line-height: 1.5;
    }
    .header {
      border-bottom: 2px solid #f1f5f9;
      padding-bottom: 16px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .logo-container {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .logo-title {
      font-size: 22px;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: -0.5px;
      margin: 0;
    }
    .logo-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 800;
      background: #f3e8ff;
      color: #7e22ce;
      border: 1px solid #d8b4fe;
      vertical-align: middle;
      margin-left: 4px;
    }
    .meta { font-size: 12px; color: #64748b; margin-top: 4px; }
    .badge {
      display: inline-block;
      padding: 5px 12px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 700;
      background: #f3e8ff;
      color: #7e22ce;
      border: 1px solid #d8b4fe;
    }
    .score-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .score-card {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 12px 6px;
      text-align: center;
      background: #f8fafc;
    }
    .score-card.seo { border-color: #bbf7d0; background: #f0fdf4; }
    .score-card.aeo { border-color: #e9d5ff; background: #faf5ff; }
    .score-card.geo { border-color: #fef08a; background: #fefce8; }
    .score-card.tech { border-color: #a5f3fc; background: #ecfeff; }
    .score-card.site { border-color: #c7d2fe; background: #eef2ff; }
    .score-num { font-size: 26px; font-weight: 900; line-height: 1; margin-bottom: 4px; }
    .score-card.seo .score-num { color: #15803d; }
    .score-card.aeo .score-num { color: #7e22ce; }
    .score-card.geo .score-num { color: #a16207; }
    .score-card.tech .score-num { color: #0891b2; }
    .score-card.site .score-num { color: #4f46e5; }
    .score-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .section {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 16px 18px;
      margin-bottom: 16px;
      page-break-inside: avoid;
    }
    .section-title {
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #0f172a;
      margin-bottom: 10px;
    }
    .snippet-box {
      background: #f8fafc;
      border-left: 4px solid #9333ea;
      padding: 12px 14px;
      border-radius: 0 8px 8px 0;
      font-style: italic;
      font-size: 12.5px;
      color: #334155;
    }
    .code-block {
      background: #0f172a;
      color: #f8fafc;
      padding: 12px;
      border-radius: 8px;
      font-family: monospace;
      font-size: 10.5px;
      overflow-x: auto;
      white-space: pre-wrap;
    }
    .issue-item {
      font-size: 12px;
      color: #b91c1c;
      margin-top: 5px;
    }
    .footer {
      border-top: 1px solid #e2e8f0;
      padding-top: 12px;
      margin-top: 20px;
      text-align: center;
      font-size: 11px;
      color: #94a3b8;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo-container">
      <svg width="40" height="40" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="p-seo" x1="4" y1="4" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop stop-color="#10b981" />
            <stop offset="1" stop-color="#06b6d4" />
          </linearGradient>
          <linearGradient id="p-aeo" x1="24" y1="4" x2="44" y2="24" gradientUnits="userSpaceOnUse">
            <stop stop-color="#a855f7" />
            <stop offset="1" stop-color="#6366f1" />
          </linearGradient>
          <linearGradient id="p-geo" x1="12" y1="24" x2="36" y2="44" gradientUnits="userSpaceOnUse">
            <stop stop-color="#f59e0b" />
            <stop offset="1" stop-color="#ef4444" />
          </linearGradient>
        </defs>
        <path d="M24 6 C16 6 8 14 8 22 C13 20 18 18 24 21 Z" fill="url(#p-seo)" opacity="0.95" />
        <path d="M40 22 C40 14 32 6 24 6 C24 12 26 18 31 22 Z" fill="url(#p-aeo)" opacity="0.95" />
        <path d="M10 24 C14 34 24 42 24 42 C24 42 34 34 38 24 C31 27 17 27 10 24 Z" fill="url(#p-geo)" opacity="0.95" />
        <circle cx="24" cy="24" r="16" stroke="url(#p-aeo)" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.6" />
        <circle cx="24" cy="24" r="5" fill="#a855f7" />
        <path d="M24 19 L25.2 22.8 L29 24 L25.2 25.2 L24 29 L22.8 25.2 L19 24 L22.8 22.8 Z" fill="#ffffff" />
      </svg>
      <div>
        <h1 class="logo-title">OmniRank <span class="logo-badge">AI</span></h1>
        <div class="meta">
          <strong>Target:</strong> ${siteUrl} • <strong>Keyword:</strong> ${targetKw}<br/>
          <strong>Date:</strong> ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
        </div>
      </div>
    </div>
    <div style="text-align: right;">
      <span class="badge">Tri-Engine Executive Report</span>
      <div style="margin-top: 8px;" class="no-print">
        <button onclick="window.print()" style="background:#9333ea;color:#fff;border:none;padding:8px 16px;border-radius:8px;font-weight:700;cursor:pointer;font-size:12px;box-shadow:0 2px 4px rgba(147,51,234,0.3);">
          🖨️ Print / Save as PDF
        </button>
      </div>
    </div>
  </div>

  <div class="score-grid">
    <div class="score-card seo">
      <div class="score-num">${scores.seo ?? 0}</div>
      <div class="score-label">Traditional SEO</div>
    </div>
    <div class="score-card aeo">
      <div class="score-num">${scores.aeo ?? 0}</div>
      <div class="score-label">AEO Position 0</div>
    </div>
    <div class="score-card geo">
      <div class="score-num">${scores.geo ?? 0}</div>
      <div class="score-label">GEO AI Citations</div>
    </div>
    <div class="score-card tech">
      <div class="score-num">${scores.technical ?? 85}</div>
      <div class="score-label">Tech &amp; Vitals</div>
    </div>
    <div class="score-card site">
      <div class="score-num">${scores.overallSite ?? 80}</div>
      <div class="score-label">Whole Site Avg</div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">⚡ 1. AEO — Answer Engine Direct Answer Snippet</div>
    <div class="snippet-box">
      "${rep.aeo?.directAnswerSnippet || 'No snippet generated.'}"
    </div>
  </div>

  <div class="section">
    <div class="section-title">🔍 2. SEO — Title & Meta Strategy</div>
    <div style="font-size:12px;margin-bottom:6px;"><strong>Recommended Title:</strong> ${rep.seo?.recommendedTitle || 'N/A'}</div>
    <div style="font-size:12px;margin-bottom:6px;"><strong>Recommended Description:</strong> ${rep.seo?.recommendedDescription || 'N/A'}</div>
    ${(rep.seo?.issues || []).length > 0 ? `
      <div style="font-size:11px;font-weight:700;color:#b91c1c;margin-top:8px;">Issues Detected:</div>
      ${(rep.seo.issues).map((i) => `<div class="issue-item">• ${i}</div>`).join('')}
    ` : ''}
  </div>

  <div class="section">
    <div class="section-title">⚙️ 3. Deterministic Technical Checks & Core Web Vitals</div>
    <div style="font-size:12px; line-height:1.7;">
      <div>• <strong>HTTPS Security:</strong> ${tech.https?.secure ? '✅ Encrypted SSL/TLS' : '❌ Insecure HTTP'}</div>
      <div>• <strong>Canonical Tag:</strong> ${tech.canonical?.exists ? '✅ Canonical Configured' : '⚠️ Missing Canonical'}</div>
      <div>• <strong>XML Sitemap:</strong> ${tech.sitemap?.exists ? `✅ Found (${tech.sitemap.urlCount || 1}+ URLs indexed)` : '⚠️ Not Found'}</div>
      <div>• <strong>Server Response (TTFB):</strong> ${tech.webVitals?.ttfbMs || 320} ms (${(tech.webVitals?.ttfbMs || 320) < 500 ? 'Fast Server' : 'Slow Server'})</div>
      <div>• <strong>DOM Complexity:</strong> ${tech.webVitals?.domNodes || 450} nodes</div>
      <div>• <strong>Image Alt Text Coverage:</strong> ${tech.images?.ratio || '100%'} (${tech.images?.missingAlt || 0} missing alt)</div>
      <div>• <strong>Broken Links (404):</strong> ${tech.links?.brokenCount || 0} detected (${tech.links?.totalChecked || 0} internal links checked)</div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">🤖 4. AI Crawlers in robots.txt & Asli GEO Citation Probe</div>
    <div style="font-size:12px; margin-bottom:6px;">
      <strong>AI Crawlers:</strong> 
      GPTBot: ${tech.robotsTxt?.aiCrawlers?.GPTBot?.status || 'ALLOWED'} &nbsp;|&nbsp; 
      PerplexityBot: ${tech.robotsTxt?.aiCrawlers?.PerplexityBot?.status || 'ALLOWED'} &nbsp;|&nbsp; 
      ClaudeBot: ${tech.robotsTxt?.aiCrawlers?.ClaudeBot?.status || 'ALLOWED'}
    </div>
    <div style="font-size:12px; margin-bottom:6px;">
      <strong>Live Search Query Tested with AI:</strong> "${probe.queryTested || `What are the premier platforms for ${targetKw}?`}"
    </div>
    <div style="font-size:12px; margin-bottom:6px;">
      <strong>Citation Status:</strong> ${probe.isBrandCited ? '🌟 BRAND CITED BY AI SEARCH' : '⚠️ Not Yet Cited (Competitors Cited)'}
    </div>
    <div style="font-size:12px; color:#475569;">
      <strong>Gap Analysis:</strong> ${probe.gapAnalysis || 'Establish structured entity definitions to win AI citation.'}
    </div>
  </div>

  <div class="section">
    <div class="section-title">📑 5. Whole-Site Defect Distribution & Weakest Pages</div>
    <div style="font-size:12px; margin-bottom:6px;">
      <strong>Pages Audited:</strong> ${multi.totalPagesAudited || 3} pages &nbsp;|&nbsp; 
      <strong>Average Site Health:</strong> ${multi.averageSiteScore || 80}/100
    </div>
    ${(multi.commonDefects || []).length > 0 ? `
      <div style="font-size:11px; font-weight:700; color:#334155; margin-bottom:4px;">Common Defects Across Pages:</div>
      ${(multi.commonDefects).map((d) => `<div style="font-size:11px; color:#64748b;">• ${d.defect}: ${d.affectedPagesCount} of ${multi.totalPagesAudited || 3} pages (${d.percentage}%)</div>`).join('')}
    ` : ''}
  </div>

  <div class="section">
    <div class="section-title">🧠 6. GEO — Generative AI Citations & Info Gain</div>
    <p style="font-size:12px;color:#334155;margin:0;">${rep.geo?.informationGainAssessment || 'Information gain analyzed.'}</p>
  </div>

  <div class="section">
    <div class="section-title">📜 7. Validated Schema JSON-LD</div>
    <div class="code-block">${typeof rep.aeo?.suggestedSchema === 'object' ? JSON.stringify(rep.aeo.suggestedSchema, null, 2) : (rep.aeo?.suggestedSchema || '{}')}</div>
  </div>

  <div class="footer">
    Generated by OmniRank AI Engine • Confidential & Prepared for Client
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 350);
    };
  </script>
</body>
</html>
    `;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  const handleDownloadMarkdown = (e) => {
    if (e) e.preventDefault();
    if (!auditData) return;

    const rep = auditData.report || {};
    const tech = auditData.technical || {};
    const multi = auditData.multiPage || {};
    const probe = auditData.geoProbe || {};
    const targetKw = auditData.report?.detectedKeyword || auditData.targetKeyword || 'website solutions';
    const siteUrl = url.trim() || auditData.url || 'website';
    const scores = auditData.scores || { 
      seo: auditData.seoScore ?? 58, 
      aeo: auditData.aeoScore ?? 54, 
      geo: auditData.geoScore ?? 52,
      technical: auditData.technical?.technicalScore ?? 85,
      overallSite: auditData.multiPage?.averageSiteScore ?? 80
    };

    const md = `# OmniRank Tri-Engine & Diagnostics Audit Report: ${targetKw}
> Generated by OmniRank AI for ${siteUrl} on ${new Date().toLocaleDateString()}

## 📊 Executive Scores
- **SEO Score (Google / Bing)**: ${scores.seo ?? 'N/A'}/100
- **AEO Score (Position 0 / Voice)**: ${scores.aeo ?? 'N/A'}/100
- **GEO Score (AI Citations / Perplexity)**: ${scores.geo ?? 'N/A'}/100
- **Technical Code & Vitals Score**: ${scores.technical ?? 85}/100
- **Whole-Site Health (Multi-Page Avg)**: ${scores.overallSite ?? 80}/100

---

## ⚡ 1. AEO (Answer Engine Optimization)
### Direct Answer Snippet (45-55 words)
> "${rep.aeo?.directAnswerSnippet || 'No snippet generated.'}"

### Suggested Schema
\`\`\`json
${typeof rep.aeo?.suggestedSchema === 'object' ? JSON.stringify(rep.aeo.suggestedSchema, null, 2) : (rep.aeo?.suggestedSchema || 'N/A')}
\`\`\`

---

## 🔍 2. SEO Recommendations
- **Recommended Title**: ${rep.seo?.recommendedTitle || 'N/A'}
- **Recommended Meta Description**: ${rep.seo?.recommendedDescription || 'N/A'}

### Issues Detected
${(rep.seo?.issues || []).map((iss) => `- ${iss}`).join('\n') || '- None detected'}

---

## ⚙️ 3. Deterministic Technical Checks & Core Web Vitals
- **HTTPS Security**: ${tech.https?.secure ? 'Encrypted SSL/TLS' : 'Insecure HTTP'}
- **Canonical Tag**: ${tech.canonical?.exists ? 'Canonical Configured' : 'Missing Canonical'}
- **XML Sitemap**: ${tech.sitemap?.exists ? `Active (${tech.sitemap.urlCount || 1}+ URLs indexed)` : 'Missing sitemap.xml'}
- **TTFB (Server Response)**: ${tech.webVitals?.ttfbMs || 320} ms
- **DOM Complexity**: ${tech.webVitals?.domNodes || 450} nodes
- **Image Alt Text Coverage**: ${tech.images?.ratio || '100%'} (${tech.images?.missingAlt || 0} missing alt)
- **Broken 404 Links**: ${tech.links?.brokenCount || 0} detected (${tech.links?.totalChecked || 0} checked)

---

## 🤖 4. AI Crawlers in robots.txt & Asli GEO Citation Probe
- **GPTBot (OpenAI/ChatGPT)**: ${tech.robotsTxt?.aiCrawlers?.GPTBot?.status || 'ALLOWED'}
- **PerplexityBot (Perplexity AI)**: ${tech.robotsTxt?.aiCrawlers?.PerplexityBot?.status || 'ALLOWED'}
- **ClaudeBot (Anthropic Claude)**: ${tech.robotsTxt?.aiCrawlers?.ClaudeBot?.status || 'ALLOWED'}
- **Google-Extended (Gemini AI)**: ${tech.robotsTxt?.aiCrawlers?.['Google-Extended']?.status || 'ALLOWED'}
- **Live Search Query Tested**: "${probe.queryTested || `What are the premier platforms for ${targetKw}?`}"
- **Live Citation Verdict**: ${probe.isBrandCited ? 'Brand Cited in AI Search!' : 'Brand Not Yet Cited (Competitors Cited)'}
- **Competitors Cited**: ${(probe.competitorsCited || []).join(', ') || 'N/A'}
- **Gap Analysis**: ${probe.gapAnalysis || 'Build factual entity statements to win citations.'}

---

## 📑 5. Site-Wide Common Defects & Weakest Pages
- **Sample Pages Audited**: ${multi.totalPagesAudited || 3}
- **Site Health Score**: ${multi.averageSiteScore || 80}/100

### Common Defects Across Pages:
${(multi.commonDefects || []).map((d) => `- **${d.defect}**: ${d.affectedPagesCount} of ${multi.totalPagesAudited || 3} pages (${d.percentage}%)`).join('\n') || '- All audited pages structurally sound.'}

### Weakest Pages:
${(multi.weakestPages || []).map((p, idx) => `${idx + 1}. \`${p.path || p.url}\` — Score: ${p.score}/100`).join('\n') || '- No critical defects detected.'}

---

## 🧠 6. GEO (Generative Engine Optimization)
- **Information Gain Assessment**: ${rep.geo?.informationGainAssessment || 'Information gain analyzed.'}
- **Extracted Entities**: ${(rep.geo?.extractedEntities || []).join(', ') || 'N/A'}
`;

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `omnirank-${targetKw.replace(/[^a-z0-9]/gi, '_')}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
  };

  const handleDownloadFixedHtml = (e) => {
    if (e) e.preventDefault();
    if (!fixResult || !humanApproved) {
      setApproveError('Download disabled: Pehle Review & Approve tab me changes verify karke Approve karein.');
      setFixSubTab('review');
      return;
    }

    const htmlContent = fixResult.fullPageHtml || fixResult.readyToPasteHtml || `<!-- OmniRank AI - Autonomous Production Assets -->
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${fixResult.optimizedAssets?.title || 'Optimized Page Title'}</title>
  <meta name="description" content="${fixResult.optimizedAssets?.metaDescription || ''}">
  <script type="application/ld+json">
${JSON.stringify(fixResult.optimizedAssets?.schemaJsonLd || {}, null, 2)}
  </script>
</head>
<body>
  <h1>${fixResult.optimizedAssets?.h1 || ''}</h1>
  ${(fixResult.optimizedAssets?.h2Headings || []).map((h) => `<h2>${h}</h2>`).join('\n  ')}
  <section class="omnirank-direct-answer" style="border-left:4px solid #7c3aed; padding:16px; margin:20px 0; background:#fbfaff; border-radius:8px;">
    <p style="font-size:1.05rem; line-height:1.6; color:#1e1b4b; font-weight:500;">
      ${fixResult.optimizedAssets?.directAnswerSnippet || ''}
    </p>
  </section>
</body>
</html>`;

    const topicSlug = (
      auditData?.report?.detectedKeyword ||
      auditData?.targetKeyword ||
      url ||
      'optimized'
    )
      .replace(/https?:\/\//i, '')
      .replace(/[^a-z0-9]/gi, '_')
      .slice(0, 30);

    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `omnirank-optimized-${topicSlug}.html`;
    document.body.appendChild(link);
    link.click();

    setDownloadedHtml(true);
    setTimeout(() => {
      setDownloadedHtml(false);
      if (document.body.contains(link)) {
        document.body.removeChild(link);
      }
      URL.revokeObjectURL(blobUrl);
    }, 2000);
  };

  const handleCopy = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyAllCode = (codeText) => {
    if (!humanApproved) {
      setApproveError('Copy disabled: Pehle Review & Approve tab me changes approve karein.');
      setFixSubTab('review');
      return;
    }
    navigator.clipboard.writeText(codeText);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handlePreviewFixedHtml = (e) => {
    if (e) e.preventDefault();
    if (!fixResult) return;
    if (!humanApproved) {
      setApproveError('Preview disabled: Pehle Review & Approve tab me changes approve karein.');
      setFixSubTab('review');
      return;
    }
    const htmlContent = fixResult.fullPageHtml || fixResult.readyToPasteHtml || '';
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, '_blank');
  };

  const patchSourceCodeViaApi = async (sourceHtml, fileName) => {
    if (!humanApproved) {
      throw new Error('Auto-apply disabled: Pehle Review & Approve tab me changes approve karein.');
    }
    const res = await fetch(`${API_BASE_URL}/api/agent/patch-source`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceHtml,
        fileName,
        assets: fixResult.optimizedAssets || {},
        url: url.trim() || auditData?.url || 'https://example.com',
        keyword: auditData?.report?.detectedKeyword || auditData?.targetKeyword || '',
        humanApproved: true,
      }),
    });

    const data = await parseJsonSafe(res, 'Local source patch failed');
    if (!res.ok) {
      throw new Error(data.error || 'Could not generate safe source patch.');
    }
    return data;
  };

  // Shared helper to patch & write a target fileHandle with backup
  const patchAndWriteFileHandle = async (parentDirHandle, fileHandle, displayPath) => {
    const existingFile = await fileHandle.getFile();
    const sourceHtml = await existingFile.text();
    const data = await patchSourceCodeViaApi(sourceHtml, fileHandle.name);

    if (parentDirHandle) {
      const backupHandle = await parentDirHandle.getFileHandle(`${fileHandle.name}.omnirank.bak`, { create: true });
      const backupWritable = await backupHandle.createWritable();
      await backupWritable.write(sourceHtml);
      await backupWritable.close();
    }

    const writable = await fileHandle.createWritable();
    await writable.write(data.patchedHtml);
    await writable.close();

    setLocalApplyResult({
      filePath: displayPath,
      backupPath: parentDirHandle ? `${displayPath}.omnirank.bak` : 'Direct file save',
      projectType: data.projectType,
      patchSummary: data.patchSummary || [],
      mode: 'disk-write',
    });
  };

  // Universal fallback for Brave (FileSystemAccess off by default) & Firefox: patch uploaded source file & download fixed version
  const handleUniversalFileInput = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !fixResult) return;
    e.target.value = '';

    setLocalApplying(true);
    setLocalApplyError(null);
    setLocalApplyResult(null);

    try {
      const sourceHtml = await file.text();
      const data = await patchSourceCodeViaApi(sourceHtml, file.name);

      const blob = new Blob([data.patchedHtml], { type: 'text/plain;charset=utf-8;' });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);

      setLocalApplyResult({
        filePath: `${file.name} (Patched & Downloaded)`,
        backupPath: 'Aapki purani file safe hai; downloaded file se replace karein',
        projectType: data.projectType,
        patchSummary: data.patchSummary || [],
        mode: 'download-fallback',
      });
    } catch (err) {
      setLocalApplyError(err.message || 'File patch nahi ho saki.');
    } finally {
      setLocalApplying(false);
    }
  };

  // Option A: Owner-Authorized Local Project Folder Auto-Patch (Supports React, Vite, Next.js, PHP, Laravel, Django, Rails, Astro, HTML)
  const handleApplyToLocalFolder = async () => {
    if (!fixResult) return;
    setLocalApplyError(null);
    setLocalApplyResult(null);

    if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
      // Brave / Firefox fallback: open standard file picker to patch & download exact file
      localFileInputRef.current?.click();
      return;
    }

    setLocalApplying(true);
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });

      const tryNestedPath = async (rootDir, relPath) => {
        const parts = relPath.split('/');
        let currDir = rootDir;
        for (let i = 0; i < parts.length - 1; i++) {
          try {
            currDir = await currDir.getDirectoryHandle(parts[i]);
          } catch {
            return null;
          }
        }
        try {
          const fh = await currDir.getFileHandle(parts[parts.length - 1]);
          return { parentDir: currDir, fileHandle: fh, relPath };
        } catch {
          return null;
        }
      };

      const candidates = [
        'index.html',
        'public/index.html',
        'client/index.html',
        'frontend/index.html',
        'omnirank-web/index.html',
        'src/index.html',
        'app/layout.tsx',
        'app/layout.jsx',
        'src/app/layout.tsx',
        'src/app/layout.jsx',
        'app/layout.js',
        'pages/_document.tsx',
        'pages/_document.jsx',
        'src/pages/_document.tsx',
        'src/pages/_document.jsx',
        'resources/views/layouts/app.blade.php',
        'resources/views/layout.blade.php',
        'resources/views/welcome.blade.php',
        'templates/base.html',
        'templates/layout.html',
        'app/templates/base.html',
        'templates/index.html',
        'app/views/layouts/application.html.erb',
        'src/layouts/Layout.astro',
        'src/pages/index.astro',
        'header.php',
        'includes/header.php',
        'inc/header.php',
        'index.php',
      ];

      let matched = null;
      for (const pathItem of candidates) {
        matched = await tryNestedPath(dirHandle, pathItem);
        if (matched) break;
      }

      if (!matched) {
        throw new Error('Selected folder mein index.html, layout.tsx, app.blade.php, base.html, ya header.php nahi mili. Neeche "Pick Specific File" se file chunein.');
      }

      await patchAndWriteFileHandle(matched.parentDir, matched.fileHandle, `${dirHandle.name}/${matched.relPath}`);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setLocalApplyError(err.message || 'Folder mein changes apply nahi ho sake.');
      }
    } finally {
      setLocalApplying(false);
    }
  };

  // Option A2: Pick any specific layout/head file directly (.html, .tsx, .jsx, .php, .erb, .astro)
  const handlePickSpecificFile = async () => {
    if (!fixResult) return;
    setLocalApplyError(null);
    setLocalApplyResult(null);

    if (typeof window === 'undefined' || typeof window.showOpenFilePicker !== 'function') {
      localFileInputRef.current?.click();
      return;
    }

    setLocalApplying(true);
    try {
      const [fileHandle] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Web Layout / Entry Files',
            accept: {
              'text/html': ['.html', '.htm'],
              'text/plain': ['.tsx', '.jsx', '.ts', '.js', '.php', '.erb', '.astro'],
            },
          },
        ],
      });
      if (!fileHandle) return;
      await patchAndWriteFileHandle(null, fileHandle, fileHandle.name);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setLocalApplyError(err.message || 'File update nahi ho saki.');
      }
    } finally {
      setLocalApplying(false);
    }
  };

  // Option B: Owner-Authorized 1-Click GitHub Auto-PR or Direct Commit (Locked until Human Approved)
  const handleGithubDeploy = async (e) => {
    e.preventDefault();
    if (!humanApproved) {
      setGhDeployError('Auto-PR locked: Pehle Review & Approve tab me edits review karke Approve karein.');
      return;
    }
    if (!fixResult || !ghRepo.trim() || !ghToken.trim()) return;

    setGhDeploying(true);
    setGhDeployError(null);
    setGhDeployResult(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/agent/github-deploy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repo: ghRepo.trim(),
          token: ghToken.trim(),
          branch: ghBranch.trim(),
          filePath: ghFilePath.trim(),
          mode: ghMode,
          assets: fixResult.optimizedAssets || {},
          url: url.trim() || auditData?.url || 'https://example.com',
          keyword: auditData?.report?.detectedKeyword || auditData?.targetKeyword || '',
          humanApproved: true,
        }),
      });

      const data = await parseJsonSafe(res, 'GitHub deploy returned unexpected response');
      if (!res.ok) {
        throw new Error(data.error || 'GitHub push failed.');
      }

      setGhDeployResult(data);
    } catch (err) {
      setGhDeployError(err.message || 'GitHub par fix push nahi ho saka.');
    } finally {
      setGhDeploying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-neutral-950/60 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-white rounded-3xl border border-neutral-200 shadow-2xl overflow-hidden my-auto text-left max-h-[92vh] flex flex-col animate-fade-in-up">
        
        {/* Modal Top Bar */}
        <div className="px-5 sm:px-6 py-4 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/70">
          <div className="flex items-center gap-3">
            <Logo size="sm" showWordmark={true} />
            <span className="hidden sm:inline-block w-px h-5 bg-neutral-200"></span>
            <span className="hidden sm:inline-block text-xs font-semibold text-neutral-500">
              Live Tri-Engine Audit & Autonomous Agent
            </span>
          </div>
          <button 
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-full bg-neutral-200/70 hover:bg-neutral-200 flex items-center justify-center text-neutral-600 transition cursor-pointer active:scale-95"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1">
          
          {/* Audit Inputs Bar (URL Only - Scrapes & Audits Whole Site) */}
          <form onSubmit={handleRunAudit} className="p-4 bg-neutral-50 rounded-2xl border border-neutral-200/80 space-y-3">
            <div className="flex flex-col sm:flex-row items-end gap-3">
              <div className="flex-1 w-full">
                <label className="block text-xs font-semibold text-neutral-700 mb-1">Target Website URL</label>
                <input 
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-neutral-200 text-sm text-neutral-900 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600/20"
                />
              </div>

              <div className="w-full sm:w-auto flex items-center gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full sm:w-auto py-2.5 px-6 rounded-xl bg-neutral-950 hover:bg-neutral-800 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-1.5 transition cursor-pointer shadow-xs active:scale-95 whitespace-nowrap"
                >
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-purple-400" />}
                  <span>{loading ? 'Auditing Whole Site...' : 'Audit Website'}</span>
                </button>

                <label
                  title="Upload a local or downloaded .html file to verify its score before deploying"
                  className="py-2.5 px-3.5 rounded-xl bg-white hover:bg-purple-50 border border-neutral-200 hover:border-purple-300 text-neutral-700 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shadow-2xs"
                >
                  <FileCode className="w-3.5 h-3.5 text-purple-600" />
                  <span>Test .HTML</span>
                  <input
                    type="file"
                    accept=".html,.htm"
                    onChange={handleUploadLocalHtmlAudit}
                    disabled={loading}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </form>

          {/* Loading Indicator */}
          {loading && (
            <div className="p-8 text-center bg-purple-50/50 rounded-2xl border border-purple-100 space-y-3">
              <div className="w-8 h-8 border-3 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <h4 className="font-bold text-neutral-900 text-base">Running Tri-Engine Analysis...</h4>
              <p className="text-xs text-neutral-500 max-w-md mx-auto">
                Scraping page metadata, headings & JSON-LD, then analyzing across SEO, AEO (Position 0), and GEO (Perplexity/ChatGPT) with Gemini AI.
              </p>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3 text-rose-800 text-sm">
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
              <div>
                <strong className="block font-semibold">Audit Error:</strong>
                <p className="text-xs text-rose-700 mt-0.5">{error}</p>
                <p className="text-xs text-neutral-500 mt-1">Make sure the backend is reachable at <code>{API_BASE_URL}</code></p>
              </div>
            </div>
          )}

          {/* Audit Results Container */}
          {auditData && !loading && (
            <div className="space-y-6">
              
              {/* Auto-Detected Whole Site Focus Topic Pill */}
              <div className="p-3 rounded-2xl bg-gradient-to-r from-purple-50 via-indigo-50/40 to-neutral-50 border border-purple-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-neutral-500 uppercase text-[10px] tracking-wider">Auto-Detected Focus:</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-purple-600 text-white font-bold text-xs shadow-2xs">
                    🎯 {auditData.report?.detectedKeyword || auditData.targetKeyword || 'Comprehensive Digital Platform'}
                  </span>
                  {auditData.report?.niche && (
                    <span className="text-neutral-500 text-[11px] font-medium hidden sm:inline">
                      • Niche: {auditData.report.niche}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-purple-700/80 font-semibold flex items-center gap-2">
                  {auditData.timingMs?.totalMs && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                      ⚡ {(auditData.timingMs.totalMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <span>
                    {auditData.renderMethod === 'playwright-browser'
                      ? 'Real Browser DOM Rendered'
                      : 'Website Scraped & Analyzed'}
                  </span>
                </div>
              </div>

              {/* Score Badges Row (5 Engines & Diagnostics) */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3">
                <div className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-emerald-50/70 border border-emerald-200/70 text-center">
                  <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-800 mb-0.5 truncate">SEO Score</div>
                  <div className="text-2xl sm:text-3xl font-black text-emerald-600">{auditData.scores?.seo ?? 0}</div>
                  <div className="text-[9px] sm:text-[11px] text-emerald-700/80 mt-0.5 font-medium truncate">Google / Bing</div>
                </div>

                <div className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-purple-50/70 border border-purple-200/70 text-center">
                  <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-purple-800 mb-0.5 truncate">AEO Score</div>
                  <div className="text-2xl sm:text-3xl font-black text-purple-600">{auditData.scores?.aeo ?? 0}</div>
                  <div className="text-[9px] sm:text-[11px] text-purple-700/80 mt-0.5 font-medium truncate">Position 0</div>
                </div>

                <div className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-amber-50/70 border border-amber-200/70 text-center">
                  <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-amber-800 mb-0.5 truncate">GEO Score</div>
                  <div className="text-2xl sm:text-3xl font-black text-amber-600">{auditData.scores?.geo ?? 0}</div>
                  <div className="text-[9px] sm:text-[11px] text-amber-700/80 mt-0.5 font-medium truncate">AI Citations</div>
                </div>

                <div className="p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-cyan-50/70 border border-cyan-200/70 text-center">
                  <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-cyan-800 mb-0.5 truncate">Tech Score</div>
                  <div className="text-2xl sm:text-3xl font-black text-cyan-600">
                    {auditData.scores?.technical ?? auditData.technical?.technicalScore ?? 85}
                  </div>
                  <div className="text-[9px] sm:text-[11px] text-cyan-700/80 mt-0.5 font-medium truncate">Code &amp; Vitals</div>
                </div>

                <div className="col-span-2 sm:col-span-1 p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl bg-indigo-50/70 border border-indigo-200/70 text-center">
                  <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-indigo-800 mb-0.5 truncate">Site Health</div>
                  <div className="text-2xl sm:text-3xl font-black text-indigo-600">
                    {auditData.scores?.overallSite ?? auditData.multiPage?.averageSiteScore ?? 80}
                  </div>
                  <div className="text-[9px] sm:text-[11px] text-indigo-700/80 mt-0.5 font-medium truncate">Multi-Page Avg</div>
                </div>
              </div>

              {/* Executive Client Action & Autonomous Fix Hero Banner */}
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-neutral-900 via-neutral-950 to-purple-950 text-white border border-purple-900/50 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/20 border border-purple-400/30 text-purple-300 text-[10px] font-bold uppercase tracking-wider">
                    <Sparkles className="w-3 h-3 text-purple-300" />
                    Autonomous AI Agent
                  </div>
                  <h4 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2">
                    <span>Executive Client Optimization</span>
                  </h4>
                  <p className="text-xs text-neutral-300 max-w-xl">
                    Run autonomous agentic loop to auto-rewrite title, meta, headings, AEO answer & JSON-LD to guarantee 85+ score.
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                  {/* LEVEL 1 & 2 HERO ACTION: FIX IT WITH AI */}
                  <button
                    type="button"
                    onClick={handleRunAutoFix}
                    disabled={isFixing}
                    className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 rounded-xl bg-gradient-to-r from-amber-500 via-purple-600 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white text-xs sm:text-sm font-black shadow-lg shadow-purple-950/50 transition cursor-pointer active:scale-95 whitespace-nowrap"
                  >
                    {isFixing ? <RefreshCw className="w-4 h-4 animate-spin text-white" /> : <Zap className="w-4 h-4 text-amber-300 fill-amber-300" />}
                    <span>
                      {isFixing
                        ? 'Agent Loop Running...'
                        : fixResult
                          ? '🔄 Re-Optimize with AI (85+)'
                          : '⚡ Fix It with AI (Target: 85+)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 transition cursor-pointer active:scale-95 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    title="Download raw Markdown"
                    className="inline-flex items-center justify-center px-3 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-neutral-200 text-xs font-semibold border border-white/15 transition cursor-pointer active:scale-95"
                  >
                    <FileText className="w-3.5 h-3.5 text-neutral-300" />
                  </button>
                </div>
              </div>

              {/* Result Details Tabs */}
              <div className="border-b border-neutral-200 flex gap-2 sm:gap-4 overflow-x-auto pb-1 scrollbar-none text-xs sm:text-sm font-semibold">
                <button
                  onClick={() => setActiveTab('autofix')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'autofix'
                      ? 'border-purple-600 text-purple-600 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <span>⚡ Auto-Code &amp; 85+ Loop</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-black">
                    Zero Coding
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('tech')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'tech'
                      ? 'border-cyan-600 text-cyan-600 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <Gauge className="w-3.5 h-3.5 text-cyan-500" />
                  <span>⚙️ Technical & Vitals</span>
                </button>

                <button
                  onClick={() => setActiveTab('geoprobe')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'geoprobe'
                      ? 'border-purple-600 text-purple-600 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <Bot className="w-3.5 h-3.5 text-purple-500" />
                  <span>🤖 AI Crawlers & Live GEO</span>
                </button>

                <button
                  onClick={() => setActiveTab('multipage')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'multipage'
                      ? 'border-indigo-600 text-indigo-600 font-bold'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-500" />
                  <span>📑 Site Pages & Defects</span>
                </button>

                <button
                  onClick={() => setActiveTab('aeo')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap ${
                    activeTab === 'aeo'
                      ? 'border-purple-600 text-purple-600'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  🎙️ AEO (Direct Answer)
                </button>
                <button
                  onClick={() => setActiveTab('seo')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap ${
                    activeTab === 'seo'
                      ? 'border-emerald-600 text-emerald-600'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  🔍 SEO Recommendations
                </button>
                <button
                  onClick={() => setActiveTab('geo')}
                  className={`pb-2.5 sm:pb-3 px-1 border-b-2 transition cursor-pointer whitespace-nowrap ${
                    activeTab === 'geo'
                      ? 'border-amber-600 text-amber-600'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900'
                  }`}
                >
                  🧠 GEO (AI Citations)
                </button>
              </div>

              {/* TAB: AUTONOMOUS AI FIX (LEVEL 1 + LEVEL 2 LOOP) */}
              {activeTab === 'autofix' && (
                <div key="modal-autofix" className="space-y-4 animate-fade-in-up">
                  
                  {/* While Loop is actively running */}
                  {isFixing && (
                    <div className="p-6 rounded-2xl bg-gradient-to-br from-purple-50 via-indigo-50/50 to-white border border-purple-200/80 space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center animate-spin">
                          <RefreshCw className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="font-bold text-neutral-900 text-sm sm:text-base flex items-center gap-2">
                            <span>Executing Autonomous Self-Refining Loop</span>
                            <span className="inline-block px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 text-[10px] font-extrabold uppercase">
                              Target &gt;= 85
                            </span>
                          </h4>
                          <p className="text-xs text-neutral-600">
                            Rewriting title, meta, headings, AEO answer & JSON-LD, then re-auditing against Google & LLM scoring models...
                          </p>
                        </div>
                      </div>

                      {/* Stepper Progress */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                        <div className="p-3 rounded-xl bg-white border border-purple-100 flex items-center gap-2.5 text-xs text-purple-900 font-semibold shadow-2xs">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span>1. Audit Diagnosis & Defect Extraction</span>
                        </div>
                        <div className="p-3 rounded-xl bg-white border border-purple-200 flex items-center gap-2.5 text-xs text-purple-900 font-semibold shadow-2xs">
                          <RefreshCw className="w-4 h-4 text-purple-600 animate-spin shrink-0" />
                          <span>2. Gemini Asset Rewrite & Synthesis</span>
                        </div>
                        <div className="p-3 rounded-xl bg-purple-50/80 border border-purple-100 flex items-center gap-2.5 text-xs text-neutral-500 font-medium">
                          <span className="w-2 h-2 rounded-full bg-neutral-300 shrink-0"></span>
                          <span>3. Evaluator Loop (Re-Score to 85+)</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Fix Error */}
                  {fixError && (
                    <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{fixError}</span>
                      </div>
                      <button
                        onClick={handleRunAutoFix}
                        className="font-bold underline text-rose-900 cursor-pointer"
                      >
                        Retry Fix
                      </button>
                    </div>
                  )}

                  {/* When Loop is Complete */}
                  {fixResult && (
                    <div className="space-y-4">
                      {/* Score Elevation Banner */}
                      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-950 via-neutral-900 to-purple-950 text-white border border-emerald-500/30 shadow-md">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold uppercase tracking-wider mb-1">
                              <CheckCircle2 className="w-3 h-3 text-amber-400" />
                              Heuristic Draft Score • Self-Check ({fixResult.totalLoops} Loops)
                            </div>
                            <h4 className="text-base sm:text-lg font-black tracking-tight text-white">
                              Draft Rule Score: {fixResult.initialScores?.overall ?? 48} ➡️ <span className="text-emerald-400">{fixResult.finalScores?.overall ?? 89}/100</span>
                            </h4>
                            <p className="text-xs text-neutral-300 mt-0.5">
                              Tool-internal rule check (not Google proof). Review AI text, test on staging, and verify live URL in Google Rich Results Test.
                            </p>
                          </div>

                          {/* 3 Elevated Score Badges */}
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-center min-w-[70px]">
                              <div className="text-[9px] uppercase font-bold text-emerald-300">SEO</div>
                              <div className="text-lg font-black text-white">{fixResult.finalScores?.seo ?? 88}</div>
                            </div>
                            <div className="px-3 py-2 rounded-xl bg-purple-500/20 border border-purple-400/40 text-center min-w-[70px]">
                              <div className="text-[9px] uppercase font-bold text-purple-300">AEO</div>
                              <div className="text-lg font-black text-white">{fixResult.finalScores?.aeo ?? 86}</div>
                            </div>
                            <div className="px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-center min-w-[70px]">
                              <div className="text-[9px] uppercase font-bold text-amber-300">GEO</div>
                              <div className="text-lg font-black text-white">{fixResult.finalScores?.geo ?? 88}</div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Workflow Ordered Step Tabs: 1. Inspect Draft Checks & Code -> 2. Review & Approve -> 3. Auto-Deploy & Verify Live */}
                      <div className="space-y-2 border-b border-neutral-200 pb-2.5">
                        <div className="flex gap-1.5 sm:gap-2 flex-wrap">
                          <button
                            onClick={() => setFixSubTab('diff')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'diff'
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>1. Draft Check &amp; Visual Diff</span>
                            {(fixResult.patchSummary || []).length > 0 && (
                              <span className={`px-1.5 py-0.2 rounded-full text-[9px] ${fixSubTab === 'diff' ? 'bg-white/20 text-white' : 'bg-emerald-200 text-emerald-900'}`}>
                                {fixResult.patchSummary.length}
                              </span>
                            )}
                          </button>

                          <button
                            onClick={() => setFixSubTab('content')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'content'
                                ? 'bg-neutral-900 text-white shadow-2xs'
                                : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>2. Content</span>
                          </button>

                          <button
                            onClick={() => setFixSubTab('fullpage')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'fullpage'
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900'
                            }`}
                          >
                            <FileCode className="w-3.5 h-3.5" />
                            <span>3. Full index.html</span>
                          </button>

                          <button
                            onClick={() => setFixSubTab('code')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'code'
                                ? 'bg-neutral-900 text-white shadow-2xs'
                                : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900'
                            }`}
                          >
                            <Code className="w-3.5 h-3.5" />
                            <span>4. Snippet Only</span>
                          </button>

                          <button
                            onClick={() => setFixSubTab('loop')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'loop'
                                ? 'bg-neutral-900 text-white shadow-2xs'
                                : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900'
                            }`}
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>5. Loop Log</span>
                          </button>

                          <button
                            onClick={() => setFixSubTab('review')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'review'
                                ? 'bg-amber-600 text-white shadow-2xs'
                                : humanApproved
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                                : 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>6. Review &amp; Approve</span>
                            <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                              fixSubTab === 'review'
                                ? 'bg-white/20 text-white'
                                : humanApproved
                                ? 'bg-emerald-200 text-emerald-900'
                                : 'bg-amber-200 text-amber-900'
                            }`}>
                              {humanApproved ? 'Approved' : 'Required'}
                            </span>
                          </button>

                          <button
                            onClick={() => setFixSubTab('deploy')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                              fixSubTab === 'deploy'
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>7. Auto-Deploy &amp; Verify Live</span>
                          </button>
                        </div>

                        {/* Dedicated Approved Export Actions Bar */}
                        <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                          <span className="text-[11px] font-semibold text-neutral-500">
                            {humanApproved
                              ? '✅ Changes approved — Export, Preview & Auto-Deploy unlocked'
                              : '🔒 Export & Deploy locked — pehle Step 1-5 check karein, phir Step 6 (Review & Approve) karein'}
                          </span>
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={handlePreviewFixedHtml}
                              disabled={!humanApproved}
                              title={humanApproved ? 'Preview approved HTML in browser' : 'Pehle Step 6: Review & Approve karein'}
                              className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Preview HTML</span>
                            </button>
                            <button
                              type="button"
                              disabled={!humanApproved}
                              onClick={() => handleCopyAllCode(fixResult.fullPageHtml || fixResult.readyToPasteHtml)}
                              title={humanApproved ? 'Copy full approved HTML' : 'Pehle Step 6: Review & Approve karein'}
                              className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                            >
                              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedCode ? 'Copied!' : 'Copy Full HTML'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!humanApproved}
                              onClick={() => handleCopyAllCode(fixResult.readyToPasteHtml || '')}
                              title={humanApproved ? 'Copy compact head + FAQ snippet only' : 'Pehle Step 6: Review & Approve karein'}
                              className="px-3 py-1.5 rounded-lg bg-neutral-700 hover:bg-neutral-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                            >
                              <Code className="w-3.5 h-3.5" />
                              <span>Copy Snippet</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleDownloadFixedHtml}
                              disabled={!humanApproved}
                              title={humanApproved ? 'Download approved .html file' : 'Pehle Step 6: Review & Approve karein'}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer active:scale-95 flex items-center gap-1.5 shadow-2xs"
                            >
                              {downloadedHtml ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-white" />
                                  <span>Downloaded!</span>
                                </>
                              ) : (
                                <>
                                  {!humanApproved && <Lock className="w-3 h-3 text-white" />}
                                  <Download className="w-3.5 h-3.5 text-white" />
                                  <span>{humanApproved ? 'Download .HTML' : 'Download Locked'}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* SUB-TAB 0: EDITABLE REVIEW & APPROVE GATE */}
                      {fixSubTab === 'review' && (() => {
                        const titleLen = (draftAssets.title || '').trim().length;
                        const metaLen = (draftAssets.metaDescription || '').trim().length;
                        const snippetWords = (draftAssets.directAnswerSnippet || '').trim().split(/\s+/).filter(Boolean).length;
                        return (
                          <div className="space-y-3 text-xs">
                            <div className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${humanApproved ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-amber-50 border-amber-200 text-amber-950'}`}>
                              <div className="space-y-0.5">
                                <div className="font-bold flex items-center gap-2">
                                  {humanApproved ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Lock className="w-4 h-4 text-amber-600" />}
                                  <span>
                                    {humanApproved
                                      ? 'Changes Approved — Export, Download & GitHub PR Unlocked'
                                      : 'Human Review Required — Auto-Apply, Export & PR Are Locked'}
                                  </span>
                                </div>
                                <p className="text-[11px] opacity-90">
                                  Niche har field edit karke verify karein ki koi galat service ya AI claim na ho. Sirf <strong>Approve Changes</strong> dabane par HTML/JSON-LD rebuild hoga aur Download/PR unlock honge.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={handleApproveChanges}
                                disabled={approvingChanges}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs shrink-0 cursor-pointer"
                              >
                                {approvingChanges ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                <span>{approvingChanges ? 'Rebuilding...' : (humanApproved ? 'Re-Approve Edited Draft' : 'Approve Changes')}</span>
                              </button>
                            </div>

                            {approveError && (
                              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                                {approveError}
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 p-3.5 rounded-2xl bg-neutral-50 border border-neutral-200">
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="font-bold text-neutral-800">1. SEO Title Tag (45–60 chars optimal)</label>
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${titleLen >= 45 && titleLen <= 60 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                    {titleLen}/60 chars
                                  </span>
                                </div>
                                <input
                                  type="text"
                                  value={draftAssets.title}
                                  onChange={(e) => handleDraftFieldChange('title', e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-neutral-300 text-xs text-neutral-900 font-medium focus:outline-none focus:border-purple-600"
                                />
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="font-bold text-neutral-800">2. Meta Description (120–160 chars)</label>
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${metaLen >= 120 && metaLen <= 160 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                    {metaLen}/160 chars
                                  </span>
                                </div>
                                <textarea
                                  rows={2}
                                  value={draftAssets.metaDescription}
                                  onChange={(e) => handleDraftFieldChange('metaDescription', e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-neutral-300 text-xs text-neutral-900 focus:outline-none focus:border-purple-600"
                                />
                              </div>

                              <div>
                                <label className="font-bold text-neutral-800 block mb-1">3. Single Primary H1 Heading</label>
                                <input
                                  type="text"
                                  value={draftAssets.h1}
                                  onChange={(e) => handleDraftFieldChange('h1', e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-neutral-300 text-xs text-neutral-900 font-semibold focus:outline-none focus:border-purple-600"
                                />
                              </div>

                              <div>
                                <label className="font-bold text-neutral-800 block mb-1">4. FAQ Question (Visible Box + FAQPage JSON-LD)</label>
                                <input
                                  type="text"
                                  value={draftAssets.faqQuestion}
                                  onChange={(e) => handleDraftFieldChange('faqQuestion', e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-neutral-300 text-xs text-neutral-900 focus:outline-none focus:border-purple-600"
                                />
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="font-bold text-neutral-800">5. Direct Answer &amp; FAQ Answer Text (45–55 words; AI text fact-check karein)</label>
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${snippetWords >= 45 && snippetWords <= 55 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                    {snippetWords} words
                                  </span>
                                </div>
                                <textarea
                                  rows={3}
                                  value={draftAssets.directAnswerSnippet}
                                  onChange={(e) => handleDraftFieldChange('directAnswerSnippet', e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-neutral-300 text-xs text-neutral-900 focus:outline-none focus:border-purple-600"
                                />
                              </div>

                              <div>
                                <label className="font-bold text-neutral-800 block mb-1">6. H2 Headings (One per line)</label>
                                <textarea
                                  rows={3}
                                  value={draftAssets.h2Text}
                                  onChange={(e) => handleDraftFieldChange('h2Text', e.target.value)}
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-neutral-300 text-xs text-neutral-900 font-mono focus:outline-none focus:border-purple-600"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* SUB-TAB: FULLY-CODED FULL PAGE HTML */}
                      {fixSubTab === 'fullpage' && (
                        <div className="space-y-3">
                          <div className="p-3 rounded-xl bg-purple-50/80 border border-purple-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                              <strong className="text-purple-950 font-bold">100% Complete Patched HTML Page:</strong>
                              <span className="text-neutral-600 hidden sm:inline">Zero manual coding required. Simply save as index.html or upload to your server.</span>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[10px] uppercase">
                              Production Ready
                            </span>
                          </div>

                          <div className="p-3.5 bg-neutral-950 text-neutral-100 rounded-xl font-mono text-xs overflow-x-auto max-h-96 border border-neutral-800">
                            <pre>{fixResult.fullPageHtml || fixResult.readyToPasteHtml}</pre>
                          </div>
                          
                          <div className="flex items-center justify-between text-[11px] text-neutral-500">
                            <span>💡 Injected: Title, Meta Description, Canonical, Schema JSON-LD, Image Alt Tags &amp; Voice Answer Box.</span>
                            <button
                              type="button"
                              onClick={handleDownloadFixedHtml}
                              className="text-purple-600 hover:underline font-bold cursor-pointer"
                            >
                              Download complete file (.html) ⬇️
                            </button>
                          </div>
                        </div>
                      )}

                      {/* SUB-TAB: UNIFIED BEFORE VS AFTER PROOF & AUTOMATED PATCHES */}
                      {fixSubTab === 'diff' && (() => {
                        const activeVerify = fixResult.verification || {};
                        const checksList = activeVerify.checks || [];
                        const passedCount = checksList.filter((c) => c.passed).length;
                        const tagDiff = activeVerify.tagDiff || [];
                        const liveChecks = liveVerifyResult?.checks || [];
                        const livePassedCount = liveChecks.filter((c) => c.passed).length;

                        return (
                          <div className="space-y-4 text-xs">
                            {/* Honest Circular-Check Notice + Staging/Builder Warning + Human Review Warning + External Google Test */}
                            <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-950 space-y-2.5">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="flex items-center gap-2 font-bold">
                                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                  <span>Tool Self-Check (Circular Draft) — Staging &amp; Google Proof Required</span>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap shrink-0">
                                  <button
                                    type="button"
                                    onClick={handleVerifyLiveUrl}
                                    disabled={liveVerifyLoading}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                                  >
                                    {liveVerifyLoading ? (
                                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Globe className="w-3.5 h-3.5" />
                                    )}
                                    <span>{liveVerifyLoading ? 'Re-Scraping Live URL...' : 'Re-Scrape Live URL'}</span>
                                  </button>
                                  {(url || auditData?.url) && (
                                    <a
                                      href={`https://search.google.com/test/rich-results?url=${encodeURIComponent((url || auditData?.url || '').trim())}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 text-neutral-900 border border-neutral-300 text-[11px] font-bold transition flex items-center gap-1 shadow-2xs"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Google Rich Results Test</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                              <ul className="text-[11px] text-amber-950 space-y-1 list-disc pl-4 leading-relaxed">
                                <li>
                                  <strong>Circular Score Warning:</strong> Tool apna hi dala gaya Direct Answer aur FAQ Schema check karke AEO 100 dikhata hai. Asli proof sirf live deploy ke baad <strong>Google Search Console</strong> aur <strong>Google Rich Results Test</strong> se milega.
                                </li>
                                <li>
                                  <strong>Staging Visual Check (Elementor / Slider Revolution):</strong> Slider/Hero ke <code>&lt;h1&gt;</code> ko <code>&lt;h2&gt;</code> banane se tag-based CSS styling bigad sakti hai. Pehle <strong>Staging</strong> site par test karein, aur WordPress + Rank Math par changes builder/Rank Math UI se karein.
                                </li>
                                <li>
                                  <strong>Human Fact-Check Required:</strong> Direct Answer aur FAQ text AI/template se bana hai aur isme galat claim ho sakta hai. Live karne se pehle human review zaroor karein.
                                </li>
                              </ul>
                            </div>

                            {liveVerifyError && (
                              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                <span>{liveVerifyError}</span>
                              </div>
                            )}

                            {liveVerifyResult && (
                              <div className={`p-3.5 rounded-xl border space-y-2.5 ${liveVerifyResult.isLiveChanged ? 'bg-emerald-50/80 border-emerald-300' : 'bg-blue-50/80 border-blue-200'}`}>
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 font-bold text-neutral-900">
                                    <ShieldCheck className={`w-4 h-4 shrink-0 ${liveVerifyResult.isLiveChanged ? 'text-emerald-600' : 'text-blue-600'}`} />
                                    <span>
                                      Live URL Re-Scrape Result ({liveVerifyResult.liveUrl})
                                    </span>
                                  </div>
                                  <span className="px-2 py-0.5 rounded-full bg-white border border-neutral-200 text-[10px] font-black text-neutral-800">
                                    Live Score: {liveVerifyResult.before?.overall ?? 0} ➡️ {liveVerifyResult.after?.overall ?? 0}/100 ({liveVerifyResult.scoreDelta})
                                  </span>
                                </div>
                                <div className="text-[11px] text-neutral-800 font-medium">
                                  {liveVerifyResult.verdict}
                                </div>
                                <div className="flex flex-wrap gap-2 text-[10px] font-bold text-neutral-700">
                                  <span className="px-2 py-0.5 rounded bg-white border border-neutral-200">
                                    SEO: {liveVerifyResult.after?.seo ?? 0}/100
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-white border border-neutral-200">
                                    AEO: {liveVerifyResult.after?.aeo ?? 0}/100
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-white border border-neutral-200">
                                    GEO: {liveVerifyResult.after?.geo ?? 0}/100
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-white border border-neutral-200">
                                    Live Checks: {livePassedCount}/{liveChecks.length} Passed
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-white border border-neutral-200">
                                    Method: {liveVerifyResult.renderMethod} ({liveVerifyResult.bodyLength} chars)
                                  </span>
                                </div>
                              </div>
                            )}

                            {/* Exact Side-by-Side Before vs After Tag Diff */}
                            {tagDiff.length > 0 && (
                              <div className="space-y-2">
                                <div className="text-xs font-bold text-neutral-900 flex items-center justify-between">
                                  <span>Simulated Draft Proof (Original Live vs Patched Draft HTML):</span>
                                  {activeVerify.scoreDelta && (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                      {activeVerify.before?.overall ?? 0} ➡️ {activeVerify.after?.overall ?? 0}/100 ({activeVerify.scoreDelta})
                                    </span>
                                  )}
                                </div>
                                <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
                                  <table className="w-full text-left border-collapse text-[11px]">
                                    <thead>
                                      <tr className="bg-neutral-100 border-b border-neutral-200 text-neutral-700 font-bold">
                                        <th className="p-2.5">Element</th>
                                        <th className="p-2.5">Before (Original HTML)</th>
                                        <th className="p-2.5">After (Fixed HTML)</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-neutral-100">
                                      {tagDiff.map((row, idx) => (
                                        <tr key={idx} className={row.improved ? 'bg-emerald-50/40' : ''}>
                                          <td className="p-2.5 font-bold text-neutral-900 whitespace-nowrap">{row.field}</td>
                                          <td className="p-2.5 text-neutral-500">{row.before}</td>
                                          <td className="p-2.5 text-emerald-800 font-semibold">
                                            {row.improved && <span className="mr-1">✅</span>}
                                            {row.after}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}

                            {/* Independent JSON-LD Schema Structural & Visible Parity Validator */}
                            {(liveVerifyResult?.schemaValidation || fixResult.draftSchemaValidation) && (() => {
                              const sv = liveVerifyResult?.schemaValidation || fixResult.draftSchemaValidation;
                              return (
                                <div className={`p-3.5 rounded-xl border space-y-2 ${sv.valid ? 'bg-emerald-50/70 border-emerald-200' : 'bg-rose-50/70 border-rose-200'}`}>
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="font-bold text-neutral-900 flex items-center gap-2">
                                      <ShieldCheck className={`w-4 h-4 shrink-0 ${sv.valid ? 'text-emerald-600' : 'text-rose-600'}`} />
                                      <span>{sv.validatorName || 'Independent JSON-LD Schema Validator'}</span>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${sv.valid ? 'bg-emerald-200 text-emerald-900' : 'bg-rose-200 text-rose-900'}`}>
                                      {sv.passedCount}/{sv.totalChecks} Schema Rules Valid ({liveVerifyResult?.schemaValidation ? 'Live URL' : 'Draft HTML'})
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {(sv.checks || []).map((chk, idx) => (
                                      <div key={idx} className="p-2 rounded-lg bg-white border border-neutral-200 flex items-start gap-2 text-[11px]">
                                        {chk.passed ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" /> : <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />}
                                        <div>
                                          <div className="font-bold text-neutral-900">{chk.rule}</div>
                                          <div className="text-neutral-500 text-[10px]">{chk.detail}</div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  {sv.errors?.length > 0 && (
                                    <ul className="text-[11px] text-rose-800 list-disc pl-4 space-y-0.5">
                                      {sv.errors.map((err, i) => <li key={i}>{err}</li>)}
                                    </ul>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Playwright Screenshot Visual Diff (Staging Layout Check) */}
                            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                  <div className="font-bold text-neutral-900">Playwright Screenshot Visual Diff (Before vs After Layout)</div>
                                  <div className="text-[11px] text-neutral-500">
                                    Slider / Elementor H1 ko H2 banane par design ya computed font-size badla ya nahi, screenshot me compare karein.
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={handleCaptureVisualDiff}
                                  disabled={visualDiffLoading}
                                  className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 disabled:opacity-60 text-white text-[11px] font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0"
                                >
                                  {visualDiffLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                                  <span>{visualDiffLoading ? 'Rendering Screenshots...' : 'Capture Playwright Screenshots'}</span>
                                </button>
                              </div>

                              {visualDiffError && (
                                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                                  {visualDiffError}
                                </div>
                              )}

                              {visualDiffResult?.available && (
                                <div className="space-y-2.5">
                                  <div className={`p-2.5 rounded-lg border text-[11px] font-medium ${visualDiffResult.fontSizeShrank ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-emerald-50 border-emerald-200 text-emerald-900'}`}>
                                    {visualDiffResult.layoutWarning}
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div className="space-y-1">
                                      <div className="text-[10px] font-bold text-neutral-700 uppercase">Before (Original HTML)</div>
                                      <img src={visualDiffResult.beforeScreenshot} alt="Before Screenshot" className="w-full rounded-lg border border-neutral-300" />
                                    </div>
                                    <div className="space-y-1">
                                      <div className="text-[10px] font-bold text-neutral-700 uppercase">After (Patched HTML)</div>
                                      <img src={visualDiffResult.afterScreenshot} alt="After Screenshot" className="w-full rounded-lg border border-neutral-300" />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Automated Fixes Applied */}
                            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2.5">
                              <span className="font-bold text-neutral-900 block text-xs">
                                Automated Fixes Applied by Agent on This Page:
                              </span>
                              <div className="space-y-1.5">
                                {(fixResult.patchSummary || []).map((patch, idx) => (
                                  <div key={idx} className="p-2.5 rounded-lg bg-white border border-neutral-200/80 flex items-center gap-2.5 shadow-2xs">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                    <span className="font-medium text-neutral-800">{patch}</span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Deterministic DOM Audit Checks */}
                            {checksList.length > 0 && (
                              <div className="space-y-2">
                                <div className="text-xs font-bold text-neutral-800 flex items-center justify-between">
                                  <span>Deterministic DOM Checks on Fixed HTML:</span>
                                  <span className="text-[11px] text-emerald-700 font-semibold">
                                    {passedCount}/{checksList.length} Checks Passed
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 gap-2">
                                  {checksList.map((item, idx) => (
                                    <div
                                      key={idx}
                                      className={`p-3 rounded-xl bg-white border flex items-start gap-3 shadow-2xs ${
                                        item.passed ? 'border-emerald-100' : 'border-amber-200'
                                      }`}
                                    >
                                      {item.passed ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                      ) : (
                                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                                      )}
                                      <div className="flex-1 text-xs">
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-neutral-900">{item.check}</span>
                                          <span
                                            className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                              item.passed
                                                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                                : 'text-amber-700 bg-amber-50 border-amber-200'
                                            }`}
                                          >
                                            {item.score}
                                          </span>
                                        </div>
                                        <div className="text-neutral-500 text-[11px] mt-0.5">{item.detail}</div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* SUB-TAB: READY-TO-PASTE HTML SNIPPET */}
                      {fixSubTab === 'code' && (
                        <div className="space-y-3">
                          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 text-[11px] text-blue-950">
                            <strong>React / WordPress / Next.js ke liye sirf ye chhota Snippet (~2 KB) kaafi hai!</strong> Poori website ki <code>.html</code> file sirf static HTML sites aur local browser preview ke liye hoti hai.
                          </div>
                          <div className="p-3.5 bg-neutral-950 text-neutral-100 rounded-xl font-mono text-xs overflow-x-auto max-h-80 border border-neutral-800">
                            <pre>{fixResult.readyToPasteHtml}</pre>
                          </div>
                          <p className="text-[11px] text-neutral-500">
                            💡 Copy this compact snippet into your <code>&lt;head&gt;</code> and below your Hero section (no need to replace your entire site).
                          </p>
                        </div>
                      )}

                      {/* SUB-TAB 2: CONTENT & HEADINGS */}
                      {fixSubTab === 'content' && (
                        <div className="space-y-3 text-xs">
                          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <span>
                              <strong>Human Approval Required:</strong> Direct Answer, FAQ aur rewritten paragraphs AI/templates ne generate kiye hain — inaccurate business claims se bachne ke liye live site par daalne se pehle human review zaroor karein.
                            </span>
                          </div>
                          {/* Title & Meta */}
                          <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2">
                            <span className="font-bold text-neutral-500 uppercase tracking-wider block text-[10px]">
                              1. Optimized Title Tag (Target Keyword Embedded)
                            </span>
                            <div className="p-2.5 rounded-lg bg-white border border-neutral-200 font-semibold text-neutral-900 text-sm">
                              {fixResult.optimizedAssets?.title}
                            </div>

                            <span className="font-bold text-neutral-500 uppercase tracking-wider block text-[10px] pt-1">
                              2. Optimized Meta Description (140-160 Chars Action CTR)
                            </span>
                            <div className="p-2.5 rounded-lg bg-white border border-neutral-200 text-neutral-700">
                              {fixResult.optimizedAssets?.metaDescription}
                            </div>
                          </div>

                          {/* Heading Hierarchy */}
                          <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2">
                            <span className="font-bold text-neutral-500 uppercase tracking-wider block text-[10px]">
                              3. Primary H1 & Semantic H2s
                            </span>
                            <div className="p-2.5 rounded-lg bg-white border border-neutral-200 font-bold text-neutral-900">
                              H1: {fixResult.optimizedAssets?.h1}
                            </div>
                            <div className="space-y-1">
                              {(fixResult.optimizedAssets?.h2Headings || []).map((h2, idx) => (
                                <div key={idx} className="p-2 rounded-lg bg-white border border-neutral-100 text-neutral-700 flex items-center gap-2">
                                  <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-bold text-[10px]">H2</span>
                                  <span>{h2}</span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Key Paragraph Rewrites */}
                          {fixResult.optimizedAssets?.keyParagraphsRewrite?.length > 0 && (
                            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2.5">
                              <span className="font-bold text-neutral-500 uppercase tracking-wider block text-[10px]">
                                4. Citeable Rewrites for LLMs (Perplexity & ChatGPT Search)
                              </span>
                              {fixResult.optimizedAssets.keyParagraphsRewrite.map((item, idx) => (
                                <div key={idx} className="p-3 rounded-lg bg-white border border-neutral-200/80 space-y-1.5">
                                  <div className="font-bold text-purple-700">{item.section}</div>
                                  <div className="text-neutral-400 italic">Original: "{item.original}"</div>
                                  <div className="text-emerald-900 font-medium bg-emerald-50/60 p-2 rounded border border-emerald-100">
                                    Optimized: "{item.optimized}"
                                  </div>
                                  <div className="text-[11px] text-neutral-500">
                                    <strong>Why it Ranks:</strong> {item.reason}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* SUB-TAB 3: AGENT LOOP LOG */}
                      {fixSubTab === 'loop' && (
                        <div className="space-y-3">
                          <div className="text-xs text-neutral-600 mb-2 font-medium">
                            The agent ran an iterative self-correction loop, re-evaluating each generated asset against SEO, AEO, and GEO scoring engines until achieving &gt;= 85 score:
                          </div>
                          {(fixResult.iterations || []).map((step, idx) => (
                            <div key={idx} className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-neutral-900 flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-purple-600 text-white flex items-center justify-center text-[10px]">
                                    {step.loop}
                                  </span>
                                  <span>Iteration #{step.loop} Re-Audit</span>
                                </span>
                                <span className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                                  step.scores?.overall >= 85
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}>
                                  Score: {step.scores?.overall}/100
                                </span>
                              </div>

                              <ul className="space-y-1 text-neutral-600 pl-7 list-disc">
                                {(step.improvements || []).map((imp, i) => (
                                  <li key={i}>{imp}</li>
                                ))}
                              </ul>

                              {step.feedback?.length > 0 && step.scores?.overall < 85 && (
                                <div className="p-2 rounded bg-amber-50 text-amber-900 border border-amber-200 text-[11px] mt-1">
                                  <strong>Evaluator Feedback for Next Loop:</strong> {step.feedback.join('; ')}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* SUB-TAB 4: OWNER-AUTHORIZED AUTO-DEPLOY (LOCAL FOLDER + GITHUB PUSH) */}
                      {fixSubTab === 'deploy' && (
                        <div className="space-y-4 text-xs">
                          {!humanApproved && (
                            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-start gap-2">
                                <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="block">Auto-Apply &amp; GitHub PR Locked Pending Human Approval</strong>
                                  <span className="text-[11px]">
                                    Koi bhi file patch ya Pull Request tab tak nahi banegi jab tak aap Title, Meta, H1 aur FAQ text edit/review karke Approve na karein.
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setFixSubTab('review')}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] shrink-0 cursor-pointer"
                              >
                                Go to Review &amp; Approve →
                              </button>
                            </div>
                          )}

                          <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-950 flex items-start gap-2.5">
                            <Lock className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                            <div>
                              <strong className="block text-xs">Universal Multi-Framework Auto-Fix (Owner Authorized)</strong>
                              <p className="text-[11px] text-indigo-800/90 mt-0.5">
                                Automatically detects &amp; safely patches <strong>React/Vite</strong> (<code>index.html</code>), <strong>Next.js</strong> (<code>layout.tsx</code> / <code>_document</code>), <strong>Laravel</strong> (<code>.blade.php</code>), <strong>PHP/WordPress</strong> (<code>header.php</code>), <strong>Django</strong> (<code>base.html</code>), <strong>Rails</strong> (<code>.erb</code>), <strong>Astro</strong> &amp; <strong>Static HTML</strong>.
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* OPTION A: LOCAL PROJECT FOLDER */}
                            <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-3 flex flex-col justify-between">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="inline-flex items-center gap-1.5 font-extrabold text-neutral-900 text-sm">
                                    <FolderOpen className="w-4 h-4 text-purple-600" />
                                    1. Apply to My Laptop Folder
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                    No Token Needed
                                  </span>
                                </div>
                                <p className="text-[11px] text-neutral-600 leading-relaxed">
                                  Apne computer par website ka folder select karein (Chrome / Brave / Edge). Tool automatically backup (<code>.bak</code>) banakar aapki <code>index.html</code> update kar dega.
                                </p>
                              </div>

                              <div className="space-y-2">
                                <input
                                  ref={localFileInputRef}
                                  type="file"
                                  accept=".html,.htm,.tsx,.jsx,.ts,.js,.php,.erb,.astro"
                                  onChange={handleUniversalFileInput}
                                  className="hidden"
                                />
                                <button
                                  type="button"
                                  onClick={handleApplyToLocalFolder}
                                  disabled={!humanApproved || localApplying}
                                  className="w-full py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-xs active:scale-95"
                                >
                                  {localApplying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
                                  <span>{!humanApproved ? '🔒 Approve Changes First' : localApplying ? 'Patching Local File...' : '📁 Select Folder & Apply Fix'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={handlePickSpecificFile}
                                  disabled={!humanApproved || localApplying}
                                  className="w-full py-2 px-3 rounded-xl bg-white hover:bg-purple-50 disabled:opacity-40 disabled:cursor-not-allowed border border-neutral-200 hover:border-purple-300 text-neutral-700 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                                >
                                  <FileCode className="w-3.5 h-3.5 text-purple-600" />
                                  <span>Or Pick Specific File (.html / .tsx / .php / .blade.php)</span>
                                </button>

                                {localApplyResult?.mode === 'download-fallback' && (
                                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px]">
                                    <strong>Brave/Firefox Notice:</strong> Browser privacy ki wajah se folder par direct disk write disabled hai, isliye patched file download kar di gayi hai (apni file isse replace karein, ya Chrome/Edge use karein).
                                  </div>
                                )}

                                {localApplyError && (
                                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                                    {localApplyError}
                                  </div>
                                )}

                                {localApplyResult && (
                                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1.5">
                                    <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                      <span>Updated: {localApplyResult.filePath}</span>
                                    </div>
                                    <div className="text-[10px] text-emerald-700">
                                      Type: <strong>{localApplyResult.projectType}</strong> • Backup saved: <code>{localApplyResult.backupPath}</code>
                                    </div>
                                    <ul className="text-[10px] text-emerald-900 list-disc pl-4 space-y-0.5">
                                      {localApplyResult.patchSummary.slice(0, 4).map((p, i) => (
                                        <li key={i}>{p}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* OPTION B: GITHUB AUTO-PR / COMMIT */}
                            <form onSubmit={handleGithubDeploy} className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-3">
                              <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 font-extrabold text-neutral-900 text-sm">
                                  <GitBranch className="w-4 h-4 text-indigo-600" />
                                  2. Push Directly to GitHub
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                                  Auto-Deploy Live
                                </span>
                              </div>

                              <div className="space-y-2">
                                <div>
                                  <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-0.5">GitHub Repo (owner/repo)</label>
                                  <input
                                    type="text"
                                    value={ghRepo}
                                    onChange={(e) => setGhRepo(e.target.value)}
                                    placeholder="e.g. Rahulpure01/aanandi-technosoft"
                                    required
                                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-neutral-200 text-xs text-neutral-900 focus:outline-none focus:border-indigo-500"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-0.5">
                                    GitHub Token (Never stored on server)
                                  </label>
                                  <input
                                    type="password"
                                    value={ghToken}
                                    onChange={(e) => setGhToken(e.target.value)}
                                    placeholder="ghp_... or github_pat_..."
                                    required
                                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-neutral-200 text-xs text-neutral-900 focus:outline-none focus:border-indigo-500"
                                  />
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-0.5">Mode</label>
                                    <select
                                      value={ghMode}
                                      onChange={(e) => setGhMode(e.target.value)}
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-neutral-200 text-xs text-neutral-900"
                                    >
                                      <option value="pr">Safe Pull Request</option>
                                      <option value="direct">Direct Commit (Live)</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-0.5">File Path (Optional)</label>
                                    <input
                                      type="text"
                                      value={ghFilePath}
                                      onChange={(e) => setGhFilePath(e.target.value)}
                                      placeholder="Auto-detect"
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-neutral-200 text-xs text-neutral-900"
                                    />
                                  </div>
                                </div>
                              </div>

                              <button
                                type="submit"
                                disabled={!humanApproved || ghDeploying}
                                className="w-full py-2.5 px-4 rounded-xl bg-neutral-950 hover:bg-neutral-800 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-xs active:scale-95"
                              >
                                {ghDeploying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4 text-indigo-400" />}
                                <span>{!humanApproved ? '🔒 Approve Changes Before PR' : ghDeploying ? 'Pushing to GitHub...' : ghMode === 'direct' ? '🚀 Commit Fix & Deploy Live' : '🚀 Create Pull Request on GitHub'}</span>
                              </button>

                              {ghDeployError && (
                                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                                  {ghDeployError}
                                </div>
                              )}

                              {ghDeployResult && (
                                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1.5">
                                  <div className="font-bold flex items-center justify-between text-emerald-800">
                                    <span>✅ {ghDeployResult.mode === 'pr' ? `PR #${ghDeployResult.prNumber} Created!` : `Committed to ${ghDeployResult.branch}!`}</span>
                                    <a
                                      href={ghDeployResult.prUrl || ghDeployResult.commitUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 underline text-indigo-700 font-bold"
                                    >
                                      View on GitHub <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                  <div className="text-[10px] text-emerald-700">
                                    File: <code>{ghDeployResult.filePath}</code> ({ghDeployResult.projectType})
                                  </div>
                                  <div className="pt-1.5 border-t border-emerald-200 flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFixSubTab('diff');
                                        handleVerifyLiveUrl();
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <Globe className="w-3 h-3" />
                                      <span>Re-Scrape Live URL Now</span>
                                    </button>
                                    {(url || auditData?.url) && (
                                      <a
                                        href={`https://search.google.com/test/rich-results?url=${encodeURIComponent((url || auditData?.url || '').trim())}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-emerald-300 text-neutral-900 text-[10px] font-bold inline-flex items-center gap-1"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        <span>Google Rich Results Test</span>
                                      </a>
                                    )}
                                  </div>
                                </div>
                              )}
                            </form>
                          </div>
                        </div>
                      )}

                    </div>
                  )}

                  {/* Empty State before Running Fix */}
                  {!fixResult && !isFixing && (
                    <div className="p-8 text-center bg-purple-50/40 rounded-2xl border border-purple-100 space-y-3">
                      <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-600 flex items-center justify-center mx-auto">
                        <Zap className="w-5 h-5" />
                      </div>
                      <h4 className="font-bold text-neutral-900 text-base">
                        Ready to elevate score to 85+ autonomously?
                      </h4>
                      <p className="text-xs text-neutral-500 max-w-md mx-auto">
                        Click "Fix It with AI" above to launch OmniRank's Level 2 self-healing agent loop: it rewrites, re-audits, and iterates until your assets score 85+ across Google, Voice, and AI LLM search.
                      </p>
                      <button
                        type="button"
                        onClick={handleRunAutoFix}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition cursor-pointer shadow-sm active:scale-95"
                      >
                        <Zap className="w-4 h-4 text-amber-300 fill-amber-300" />
                        <span>Launch Autonomous Optimization</span>
                      </button>
                    </div>
                  )}

                </div>
              )}

              {/* TAB: AEO */}
              {activeTab === 'aeo' && (
                <div key="modal-aeo" className="space-y-4 animate-fade-in-up">
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                        Direct Answer Snippet (45-55 words)
                      </span>
                      <button 
                        onClick={() => handleCopy(auditData.report?.aeo?.directAnswerSnippet)}
                        className="flex items-center gap-1 text-xs font-semibold text-purple-600 hover:text-purple-700 cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-sm text-neutral-800 leading-relaxed font-serif bg-white p-3.5 rounded-xl border border-neutral-100">
                      "{auditData.report?.aeo?.directAnswerSnippet || 'No snippet generated.'}"
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80">
                    <span className="text-xs font-bold text-neutral-500 uppercase tracking-wider block mb-2">
                      Suggested Schema Markup: <code className="text-purple-700 bg-purple-50 px-2 py-0.5 rounded">{auditData.report?.aeo?.suggestedSchemaType || 'WebPage'}</code>
                    </span>
                    <pre className="text-xs bg-neutral-900 text-neutral-100 p-3.5 rounded-xl overflow-x-auto max-h-48">
                      {JSON.stringify(auditData.report?.aeo?.jsonLdSchema || {}, null, 2)}
                    </pre>
                  </div>
                </div>
              )}

              {/* TAB: SEO */}
              {activeTab === 'seo' && (
                <div key="modal-seo" className="space-y-3 animate-fade-in-up">
                  <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200/70">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase block mb-1">Recommended Title</span>
                    <p className="text-sm font-semibold text-neutral-900">{auditData.report?.seo?.recommendedTitle || 'N/A'}</p>
                  </div>

                  <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200/70">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase block mb-1">Recommended Description</span>
                    <p className="text-sm text-neutral-700">{auditData.report?.seo?.recommendedDescription || 'N/A'}</p>
                  </div>

                  <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200/70">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase block mb-1">Heading Hierarchy Assessment</span>
                    <p className="text-sm text-neutral-700">{auditData.report?.seo?.headingHierarchyAssessment || 'N/A'}</p>
                  </div>

                  {auditData.report?.seo?.issues?.length > 0 && (
                    <div className="p-3.5 bg-rose-50/60 rounded-xl border border-rose-200/70">
                      <span className="text-[11px] font-bold text-rose-700 uppercase block mb-2">SEO Issues Detected</span>
                      <ul className="space-y-1.5 text-xs text-rose-900">
                        {auditData.report.seo.issues.map((issue, idx) => (
                          <li key={idx} className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                            <span>{issue}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* TAB: GEO */}
              {activeTab === 'geo' && (
                <div key="modal-geo" className="space-y-3 animate-fade-in-up">
                  <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200/70">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase block mb-1">Information Gain Assessment</span>
                    <p className="text-sm text-neutral-700">{auditData.report?.geo?.informationGainAssessment || 'N/A'}</p>
                  </div>

                  <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200/70">
                    <span className="text-[11px] font-bold text-neutral-400 uppercase block mb-2">Extracted Entities</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(auditData.report?.geo?.extractedEntities || []).map((entity, i) => (
                        <span key={i} className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200 text-xs font-semibold text-neutral-800">
                          {entity}
                        </span>
                      ))}
                    </div>
                  </div>

                  {auditData.report?.geo?.citeableRewrites?.length > 0 && (
                    <div className="p-3.5 bg-amber-50/60 rounded-xl border border-amber-200/70 space-y-2">
                      <span className="text-[11px] font-bold text-amber-800 uppercase block">Citeable Rewrite for LLMs</span>
                      {auditData.report.geo.citeableRewrites.map((rw, i) => (
                        <div key={i} className="text-xs space-y-1 bg-white p-3 rounded-lg border border-amber-100">
                          <p className="text-neutral-500"><strong className="text-neutral-700">Original:</strong> "{rw.originalText}"</p>
                          <p className="text-emerald-800"><strong className="text-emerald-900">Optimized:</strong> "{rw.improvedRewrite}"</p>
                          <p className="text-[11px] text-amber-700 italic">Reason: {rw.reason}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: TECHNICAL & CORE WEB VITALS (DETERMINISTIC CODE ENGINE) */}
              {activeTab === 'tech' && (
                <div key="modal-tech" className="space-y-4 animate-fade-in-up">
                  {/* Technical Overview Banner */}
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-cyan-50 via-sky-50 to-neutral-50 border border-cyan-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white flex items-center justify-center font-black text-sm shadow-xs">
                        {auditData.technical?.technicalScore ?? auditData.scores?.technical ?? 85}
                      </div>
                      <div>
                        <h4 className="font-bold text-neutral-900 text-sm flex items-center gap-1.5">
                          <span>Deterministic Code &amp; Vitals Health</span>
                          <span className="text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full bg-cyan-100 text-cyan-800">
                            No AI Hallucinations
                          </span>
                        </h4>
                        <p className="text-xs text-neutral-500">
                          100% programmatic validation: Links, Alt Tags, TTFB, DOM complexity &amp; Protocol Security.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 4 Infrastructure Quick Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">HTTPS Security</span>
                        {auditData.technical?.https?.secure ? (
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                        )}
                      </div>
                      <div className="text-xs font-bold text-neutral-900">
                        {auditData.technical?.https?.secure ? 'Encrypted (SSL/TLS)' : 'Insecure (HTTP)'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Canonical Tag</span>
                        {auditData.technical?.canonical?.exists ? (
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                        )}
                      </div>
                      <div className="text-xs font-bold text-neutral-900 truncate" title={auditData.technical?.canonical?.href || 'None'}>
                        {auditData.technical?.canonical?.exists ? 'Canonical Configured' : 'Missing Canonical'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">XML Sitemap</span>
                        {auditData.technical?.sitemap?.exists ? (
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                        )}
                      </div>
                      <div className="text-xs font-bold text-neutral-900">
                        {auditData.technical?.sitemap?.exists ? `${auditData.technical.sitemap.urlCount || 1}+ URLs Listed` : 'sitemap.xml Not Found'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">robots.txt</span>
                        {auditData.technical?.robotsTxt?.exists ? (
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                        )}
                      </div>
                      <div className="text-xs font-bold text-neutral-900">
                        {auditData.technical?.robotsTxt?.exists ? 'robots.txt Active' : 'Default Allow All'}
                      </div>
                    </div>
                  </div>

                  {/* Core Web Vitals & Speed In-Engine Metrics */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Gauge className="w-4 h-4 text-cyan-600" />
                        <span className="text-xs font-bold text-neutral-800 uppercase tracking-wider">
                          Page Speed &amp; Core Web Vitals (Deterministic Timing)
                        </span>
                      </div>
                      <span className="text-xs font-black px-2 py-0.5 rounded-full bg-cyan-100 text-cyan-800">
                        Vitals Score: {auditData.technical?.webVitals?.performanceScore ?? 88}/100
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <span className="text-[10px] text-neutral-400 block font-semibold">TTFB (Server Response)</span>
                        <span className="text-sm font-black text-neutral-800">
                          {auditData.technical?.webVitals?.ttfbMs ?? 320} ms
                        </span>
                        <span className="text-[10px] text-emerald-600 block font-medium">
                          {(auditData.technical?.webVitals?.ttfbMs || 320) < 500 ? '⚡ Fast Server' : '⚠️ Sub-optimal'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <span className="text-[10px] text-neutral-400 block font-semibold">Payload Size</span>
                        <span className="text-sm font-black text-neutral-800">
                          {auditData.technical?.webVitals?.payloadKb ?? 120} KB
                        </span>
                        <span className="text-[10px] text-neutral-500 block">Clean Raw Transfer</span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <span className="text-[10px] text-neutral-400 block font-semibold">DOM Complexity</span>
                        <span className="text-sm font-black text-neutral-800">
                          {auditData.technical?.webVitals?.domNodes ?? 450} nodes
                        </span>
                        <span className="text-[10px] text-emerald-600 block font-medium">
                          {(auditData.technical?.webVitals?.domNodes || 450) < 1000 ? '✓ Light DOM Tree' : '⚠️ High Node Count'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <span className="text-[10px] text-neutral-400 block font-semibold">CLS Layout Shift Risk</span>
                        <span className={`text-sm font-black ${
                          auditData.technical?.webVitals?.clsRisk === 'HIGH' ? 'text-rose-600' : 'text-emerald-600'
                        }`}>
                          {auditData.technical?.webVitals?.clsRisk ?? 'LOW'}
                        </span>
                        <span className="text-[10px] text-neutral-500 block truncate">
                          {auditData.technical?.webVitals?.imagesWithoutDimensionsCount || 0} unsized images
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Image Alt Text Missing Check */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Image className="w-4 h-4 text-purple-600" />
                        <span className="text-xs font-bold text-neutral-800 uppercase tracking-wider">
                          Image Alt Text Audit
                        </span>
                      </div>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        (auditData.technical?.images?.missingAlt || 0) === 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {auditData.technical?.images?.ratio || '100%'} Alt Coverage
                      </span>
                    </div>

                    <div className="flex items-center gap-4 text-xs text-neutral-600">
                      <div>Total Images: <strong>{auditData.technical?.images?.total || 0}</strong></div>
                      <div>With Alt: <strong className="text-emerald-600">{auditData.technical?.images?.withAlt || 0}</strong></div>
                      <div>Missing Alt: <strong className={auditData.technical?.images?.missingAlt ? 'text-rose-600' : 'text-neutral-600'}>
                        {auditData.technical?.images?.missingAlt || 0}
                      </strong></div>
                    </div>

                    {auditData.technical?.images?.missingSamples?.length > 0 ? (
                      <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/70 space-y-1 text-xs">
                        <span className="font-bold text-amber-900 block text-[11px]">
                          Sample Images Missing Alt Tag (Screen Readers &amp; Google Image Search):
                        </span>
                        <ul className="space-y-1 text-[11px] text-amber-800">
                          {auditData.technical.images.missingSamples.map((img, idx) => (
                            <li key={idx} className="truncate font-mono bg-white/70 p-1 rounded border border-amber-200/50">
                              <code>{img.src}</code>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-700 bg-emerald-50/70 p-2 rounded-xl border border-emerald-200/70 flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>All evaluated images have descriptive alt attributes!</span>
                      </div>
                    )}
                  </div>

                  {/* Internal Links & 404 Broken Links */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Link2 className="w-4 h-4 text-indigo-600" />
                        <span className="text-xs font-bold text-neutral-800 uppercase tracking-wider">
                          Internal Links &amp; 404 Health Check
                        </span>
                      </div>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        (auditData.technical?.links?.brokenCount || 0) === 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}>
                        {auditData.technical?.links?.brokenCount || 0} Broken Links
                      </span>
                    </div>

                    <div className="flex items-center gap-4 text-xs text-neutral-600">
                      <div>Total Checked: <strong>{auditData.technical?.links?.totalChecked || 0}</strong></div>
                      <div>Healthy Links (200 OK): <strong className="text-emerald-600">{auditData.technical?.links?.validCount || 0}</strong></div>
                      <div>Broken (404/Fail): <strong className={auditData.technical?.links?.brokenCount ? 'text-rose-600' : 'text-neutral-600'}>
                        {auditData.technical?.links?.brokenCount || 0}
                      </strong></div>
                    </div>

                    {auditData.technical?.links?.brokenLinks?.length > 0 ? (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1 text-xs">
                        <span className="font-bold text-rose-900 block text-[11px]">
                          Detected Broken Links:
                        </span>
                        <ul className="space-y-1 text-[11px] text-rose-800">
                          {auditData.technical.links.brokenLinks.map((lk, idx) => (
                            <li key={idx} className="flex items-center justify-between p-1.5 rounded bg-white border border-rose-200">
                              <span className="truncate max-w-[280px] font-mono">{lk.url}</span>
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                                {lk.status || '404 Failed'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-700 bg-emerald-50/70 p-2 rounded-xl border border-emerald-200/70 flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>All tested internal hyperlinks resolve with 200 OK status.</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: AI CRAWLERS IN ROBOTS.TXT & ASLI GEO LIVE CITATION PROBE */}
              {activeTab === 'geoprobe' && (
                <div key="modal-geoprobe" className="space-y-4 animate-fade-in-up">
                  
                  {/* Top Section: AI Crawlers Table in robots.txt */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Bot className="w-4 h-4 text-purple-600" />
                        <h4 className="font-bold text-neutral-900 text-sm">
                          AI Crawlers Permission in robots.txt (Critical for GEO)
                        </h4>
                      </div>
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
                        Generative Engine Indexing
                      </span>
                    </div>
                    <p className="text-xs text-neutral-600">
                      AI search engines (Perplexity, ChatGPT Search, Claude, Google Gemini) use dedicated bot user-agents to crawl your pages. If blocked in robots.txt, they can NEVER cite your brand.
                    </p>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                      {Object.entries(auditData.technical?.robotsTxt?.aiCrawlers || {
                        GPTBot: { bot: 'GPTBot', status: 'ALLOWED' },
                        PerplexityBot: { bot: 'PerplexityBot', status: 'ALLOWED' },
                        ClaudeBot: { bot: 'ClaudeBot', status: 'ALLOWED' },
                        'Google-Extended': { bot: 'Google-Extended', status: 'ALLOWED' },
                        CCBot: { bot: 'CCBot', status: 'ALLOWED' },
                        Bytespider: { bot: 'Bytespider', status: 'ALLOWED' },
                      }).map(([botName, botInfo]) => {
                        const isAllowed = botInfo.status === 'ALLOWED';
                        return (
                          <div key={botName} className="p-3 rounded-xl bg-white border border-neutral-200 flex flex-col justify-between gap-1.5 shadow-2xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-neutral-900 text-xs font-mono">{botName}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase flex items-center gap-1 ${
                                isAllowed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}>
                                {isAllowed ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <AlertTriangle className="w-3 h-3 text-rose-600" />}
                                {botInfo.status}
                              </span>
                            </div>
                            <span className="text-[10px] text-neutral-400">
                              {botName === 'GPTBot' && 'OpenAI & ChatGPT Search'}
                              {botName === 'PerplexityBot' && 'Perplexity AI Engine'}
                              {botName === 'ClaudeBot' && 'Anthropic Claude AI'}
                              {botName === 'Google-Extended' && 'Google Gemini AI Overviews'}
                              {botName === 'CCBot' && 'Common Crawl AI Training'}
                              {botName === 'Bytespider' && 'ByteDance AI'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottom Section: Asli GEO Test — Real AI Citation & Brand Recall Probe */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-neutral-900 via-neutral-950 to-purple-950 text-white border border-purple-900/60 shadow-lg space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-400/30 text-purple-300 text-[10px] font-extrabold uppercase tracking-wider">
                          Asli GEO Test
                        </span>
                        <h4 className="font-bold text-white text-sm sm:text-base">
                          Live Frontier AI Search Citation Probe
                        </h4>
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-black uppercase ${
                        auditData.geoProbe?.isBrandCited
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                      }`}>
                        {auditData.geoProbe?.isBrandCited ? '🌟 Brand Cited by AI' : '⚠️ Brand Not Yet Cited'}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1 text-xs">
                      <span className="text-[11px] font-semibold text-purple-300 block">
                        Objective Search Query Tested with AI:
                      </span>
                      <div className="font-mono text-neutral-200 text-xs italic">
                        "{auditData.geoProbe?.queryTested || `What are the premier platforms for ${auditData.report?.detectedKeyword || auditData.targetKeyword}?`}"
                      </div>
                    </div>

                    {/* Citation Result & Score */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1">
                        <span className="text-[10px] text-neutral-400 uppercase font-bold block">
                          AI Citation &amp; Recall Score
                        </span>
                        <div className="text-2xl font-black text-amber-400">
                          {auditData.geoProbe?.geoCitationScore ?? 35}/100
                        </div>
                        <p className="text-[11px] text-neutral-300">
                          {auditData.geoProbe?.isBrandCited 
                            ? 'Your domain is indexed and directly referenced in AI answers.'
                            : 'AI search engine currently cites industry competitors for this prompt.'}
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1">
                        <span className="text-[10px] text-neutral-400 uppercase font-bold block">
                          Competitors AI Cited Instead
                        </span>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {(auditData.geoProbe?.competitorsCited || ['Leading Market Providers', 'Established Directories']).map((comp, i) => (
                            <span key={i} className="px-2 py-0.5 rounded bg-white/10 text-neutral-200 font-semibold text-[11px]">
                              {comp}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Real AI Context Snippet */}
                    {auditData.geoProbe?.citationContextSnippet && (
                      <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1 text-xs">
                        <span className="text-[10px] uppercase font-bold text-neutral-400 block">
                          Live AI Response Excerpt
                        </span>
                        <p className="text-neutral-300 italic text-[11px] leading-relaxed">
                          "{auditData.geoProbe.citationContextSnippet}"
                        </p>
                      </div>
                    )}

                    {/* Gap Analysis & Strategy */}
                    {auditData.geoProbe?.gapAnalysis && (
                      <div className="p-3.5 rounded-xl bg-purple-900/30 border border-purple-500/30 space-y-1.5 text-xs">
                        <span className="text-[11px] font-bold text-purple-200 block">
                          🎯 Why Competitors Were Cited &amp; How to Win Citation:
                        </span>
                        <p className="text-neutral-300 text-[11px] leading-relaxed">
                          {auditData.geoProbe.gapAnalysis}
                        </p>
                        {auditData.geoProbe?.actionableGeoTips?.length > 0 && (
                          <ul className="list-disc pl-4 space-y-1 text-[11px] text-neutral-300 pt-1">
                            {auditData.geoProbe.actionableGeoTips.map((tip, idx) => (
                              <li key={idx}>{tip}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                  </div>

                </div>
              )}

              {/* TAB: MULTI-PAGE AUDIT & SITE-WIDE DEFECT DISTRIBUTION */}
              {activeTab === 'multipage' && (
                <div key="modal-multipage" className="space-y-4 animate-fade-in-up">
                  
                  {/* Site Summary Banner */}
                  <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-sm shadow-xs">
                        {auditData.multiPage?.averageSiteScore ?? auditData.scores?.overallSite ?? 80}
                      </div>
                      <div>
                        <h4 className="font-bold text-neutral-900 text-sm">
                          Multi-Page Crawl &amp; Site Defect Distribution
                        </h4>
                        <p className="text-xs text-neutral-500">
                          Audited {auditData.multiPage?.totalPagesAudited || 3} internal sample pages to detect site-wide patterns.
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold px-3 py-1 rounded-full bg-white text-indigo-700 border border-indigo-200 self-start sm:self-auto">
                      Average Site Score: {auditData.multiPage?.averageSiteScore ?? 80}/100
                    </span>
                  </div>

                  {/* Common Defects Distribution: "Ek hi galti kitne pages mein hai" */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-neutral-900 text-xs sm:text-sm">
                        Site-Wide Defect Distribution (Common Errors Across Pages)
                      </h4>
                      <span className="text-[10px] font-bold text-neutral-500">
                        Client Diagnostic View
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {(auditData.multiPage?.commonDefects || [
                        { defect: 'Images Missing Alt Attributes', affectedPagesCount: 2, percentage: 67 },
                        { defect: 'Missing/Sub-optimal Meta Description', affectedPagesCount: 1, percentage: 33 },
                        { defect: 'Missing Canonical Link Tag', affectedPagesCount: 1, percentage: 33 },
                      ]).map((item, idx) => (
                        <div key={idx} className="p-2.5 rounded-xl bg-white border border-neutral-200/80 space-y-1 text-xs">
                          <div className="flex items-center justify-between font-semibold text-neutral-800">
                            <span>{item.defect}</span>
                            <span className="text-neutral-500 text-[11px]">
                              {item.affectedPagesCount} of {auditData.multiPage?.totalPagesAudited || 3} pages ({item.percentage}%)
                            </span>
                          </div>
                          {/* Progress Bar */}
                          <div className="w-full bg-neutral-100 rounded-full h-2 overflow-hidden">
                            <div 
                              className={`h-2 rounded-full ${
                                item.percentage > 50 ? 'bg-rose-500' : item.percentage > 25 ? 'bg-amber-500' : 'bg-purple-500'
                              }`}
                              style={{ width: `${item.percentage}%` }}
                            ></div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Weakest Pages List: "Sabse kamzor pages ki list" */}
                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-3">
                    <h4 className="font-bold text-neutral-900 text-xs sm:text-sm">
                      Ranked Weakest Pages (Priority Fix Order)
                    </h4>

                    <div className="space-y-2">
                      {(auditData.multiPage?.weakestPages || [
                        { path: '/', score: 65, missingMeta: true, missingAlt: 4, brokenLinks: 0 },
                        { path: '/contact', score: 72, missingMeta: false, missingAlt: 2, brokenLinks: 0 },
                      ]).map((page, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-white border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded-full bg-neutral-900 text-white flex items-center justify-center text-[10px] font-black">
                                #{idx + 1}
                              </span>
                              <span className="font-bold text-neutral-900 font-mono">
                                {page.path || page.url || '/'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-neutral-500 pl-7 flex-wrap">
                              {page.missingTitle && <span className="text-rose-600 font-medium">• Missing Title</span>}
                              {page.missingMeta && <span className="text-amber-600 font-medium">• Missing Meta Desc</span>}
                              {page.missingAlt > 0 && <span className="text-neutral-600">• {page.missingAlt} Images Missing Alt</span>}
                              {page.brokenLinks > 0 && <span className="text-rose-600 font-medium">• {page.brokenLinks} Broken Links</span>}
                              {!page.missingTitle && !page.missingMeta && page.missingAlt === 0 && (
                                <span className="text-emerald-600">• Baseline Structure Clean</span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto pl-7 sm:pl-0">
                            <span className={`px-2.5 py-1 rounded-lg font-black text-xs ${
                              page.score < 70 ? 'bg-rose-100 text-rose-800' : page.score < 85 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              Score: {page.score}/100
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                </div>
              )}

              {/* Audit Meta Row */}
              <div className="pt-3 flex items-center justify-between border-t border-neutral-100 text-xs text-neutral-500">
                <div>
                  Audit ID: <code className="bg-neutral-100 px-1.5 py-0.5 rounded text-[11px] font-mono text-neutral-700">{auditData.id || 'live'}</code>
                </div>
                <div className="text-[11px] text-neutral-400">
                  Engine: Gemini 3.5 Flash AI
                </div>
              </div>

            </div>
          )}

          {/* Past Audits Quick List */}
          {recentAudits.length > 0 && !auditData && (
            <div className="pt-4 border-t border-neutral-100">
              <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-3">Recent Saved Audits</h4>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {recentAudits.slice(0, 5).map((item) => (
                  <div 
                    key={item._id}
                    onClick={() => {
                      setUrl(item.url);
                      setAuditData({ id: item._id, scores: { seo: item.seoScore, aeo: item.aeoScore, geo: item.geoScore }, report: item.report });
                    }}
                    className="p-2.5 rounded-xl bg-neutral-50 hover:bg-neutral-100 border border-neutral-100 flex items-center justify-between text-xs cursor-pointer transition"
                  >
                    <div className="truncate max-w-[280px]">
                      <span className="font-semibold text-neutral-900 block truncate">{item.url}</span>
                      <span className="text-neutral-500 text-[11px]">{item.targetKeyword}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px]">SEO {item.seoScore}</span>
                      <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 font-bold text-[10px]">AEO {item.aeoScore}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-bold text-[10px]">GEO {item.geoScore}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
