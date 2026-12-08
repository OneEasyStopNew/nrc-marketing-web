import type { ClientCreative, ClientReport } from '@/api/clientCreatives';
import type * as S from '@/api/schemas.gen';
import { COMPONENT_WORD, blockerWord, componentLook, mediaName, reportVerdict } from './clientRules';

/**
 * A self-contained HTML record of one report of a client post (NRC-41 on NRC-40), built in the
 * browser from the stored report: nothing is re-run. All text is escaped; there are no scripts or
 * remote resources. It is never called an approval.
 */
const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function finding(f: S.Finding): string {
  const where = f.offending_excerpt ? `<p>Text: “${esc(f.offending_excerpt)}”</p>` : '';
  const fix = f.suggested_correction ? `<p>Suggested: ${esc(f.suggested_correction)}</p>` : '';
  return `<li><strong>${esc(f.severity)} · ${esc(f.rule_id)} v${f.rule_version}</strong><p>${esc(f.explanation)}</p>${where}${fix}`
    + `<p class="src">Source ${esc(f.source.source_id)}, ${esc(f.source.clause)}</p></li>`;
}

export function clientCheckReport(creative: ClientCreative, report: ClientReport, studyTitle: string): string {
  const v = creative.current;
  const verdict = reportVerdict(creative, report);
  const parts = report.components.map((c) => {
    const look = componentLook(c);
    const detail = [c.detail, c.waits_on ? `Waits for ${c.waits_on}.` : null].filter(Boolean).map((t) => `<p>${esc(t!)}</p>`).join('');
    const gaps = c.coverage_gaps.length ? `<p><strong>Not assessed:</strong> ${c.coverage_gaps.map((g) => esc(g.reason)).join(' ')}</p>` : '';
    const list = c.findings.length ? `<ol>${c.findings.map(finding).join('')}</ol>` : '';
    return `<section><h2>${esc(COMPONENT_WORD[c.component])} · ${esc(look.label)}</h2>${detail}${list}${gaps}</section>`;
  }).join('');
  const blockers = report.blockers.length ? `<h2>What keeps it from being ready</h2><ul>${report.blockers.map((b) => `<li>${esc(blockerWord(b))}</li>`).join('')}</ul>` : '';
  const files = v.media.map((m) => `<li>${esc(mediaName(m, v.media.length))} · ${esc(m.kind)} · checksum ${esc(m.checksum_sha256)}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Check report, post version ${report.creative_version}</title>`
    + '<style>body{font:15px/1.5 system-ui,sans-serif;max-width:820px;margin:32px auto;padding:0 16px;color:#1f2937}'
    + 'h1{font-size:22px}h2{font-size:17px;margin-top:28px}li{margin:12px 0;overflow-wrap:anywhere}.src{color:#6b7280}'
    + 'dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px}dt{color:#6b7280}@media print{body{margin:0}}</style></head><body>'
    + '<h1>Check report: client post (validation only)</h1>'
    + `<p><strong>${esc(verdict.title)}</strong>. ${esc(verdict.text)} This is an automated check, not an approval. A reviewer approves separately.</p>`
    + `<dl><dt>Study</dt><dd>${esc(studyTitle)} (facts version ${report.study_snapshot_version ?? 'none approved'})</dd>`
    + `<dt>Policy rules</dt><dd>${report.policy_bundle_version != null ? `version ${report.policy_bundle_version}` : 'not reported'}</dd>`
    + `<dt>Post</dt><dd>version ${report.creative_version} · ${esc(v.channel)} ${esc(v.post_format)} · ${esc(v.language)}</dd>`
    + `<dt>Report</dt><dd>${esc(report.report_id)} · finished ${esc(report.completed_at ?? 'not yet')}</dd>`
    + `<dt>Content</dt><dd>sha256 ${esc(report.content_sha256)}</dd>`
    + '<dt>AI generation</dt><dd>None: checking never generates</dd></dl>'
    + `<h2>Caption checked</h2><p>${v.caption ? esc(v.caption).replace(/\n/g, '<br>') : 'No caption.'}</p>`
    + (files ? `<h2>Files checked</h2><ul>${files}</ul>` : '')
    + blockers + parts + '</body></html>';
}
