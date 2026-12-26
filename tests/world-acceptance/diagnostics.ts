import type { AcceptanceReport } from './contracts';

export type DiagnosticCapture = {
  readonly label: string;
  readonly report: AcceptanceReport;
};

export function renderDiagnosticHtml(
  captures: readonly DiagnosticCapture[],
): string {
  const cards = captures
    .map(({ label, report }) => {
      const status = report.accepted ? 'PASS' : 'FAIL';
      const rows = Object.entries(report.checks)
        .map(
          ([name, passed]) =>
            `<li class="${passed ? 'pass' : 'fail'}">${name}: ${passed ? 'pass' : 'fail'}</li>`,
        )
        .join('');
      const bars = report.metrics.biomeCounts
        .map(
          (count, index) =>
            `<span title="Biome ${String(index)}: ${String(count)}" style="height:${String(Math.max(2, count))}px"></span>`,
        )
        .join('');
      return `<article><h2>${escapeHtml(label)} <b>${status}</b></h2><ul>${rows}</ul><p>Seam delta ${report.metrics.seamGradientDelta.toFixed(3)} · rain-shadow ratio ${report.metrics.rainShadowRatio.toFixed(2)} · wetlands ${String(report.metrics.wetlandCount)}</p><div class="bars">${bars}</div></article>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>World acceptance diagnostics</title><style>body{font:16px system-ui;background:#f3efe4;color:#173b32;margin:40px}main{display:grid;grid-template-columns:1fr 1fr;gap:24px}article{background:#fffdf7;border:2px solid #173b32;border-radius:14px;padding:24px}b{float:right}li{margin:8px}.pass{color:#16734a}.fail{color:#b42318}.bars{height:100px;display:flex;align-items:end;gap:8px}.bars span{width:36px;background:#d59a37}</style></head><body><h1>World acceptance fixture diagnostics</h1><p>Controlled synthetic fixtures · hard gates only · not evidence of whole-world model acceptance.</p><main>${cards}</main></body></html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}
