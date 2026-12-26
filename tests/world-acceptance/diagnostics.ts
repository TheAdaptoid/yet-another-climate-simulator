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
      const biomeBars = report.metrics.biomeCounts
        .map(
          (count, index) =>
            `<span title="Biome ${String(index)}: ${String(count)}" style="height:${String(Math.max(2, count))}px"></span>`,
        )
        .join('');
      const fixtureMetrics = report.fixtureInvariants;
      const plots = [
        plotBar('Mean delivered rain', report.metrics.meanDeliveredRain, 40),
        plotBar('Seam gradient delta', fixtureMetrics.seamGradientDelta, 10),
        plotBar(
          'Controlled rain-shadow ratio',
          fixtureMetrics.controlledRainShadowRatio,
          4,
        ),
      ].join('');
      return `<article><h2>${escapeHtml(label)} <b>${status}</b></h2><ul>${rows}</ul><p>Land ${formatPercent(report.metrics.landFraction)} · wetlands ${String(report.metrics.wetlandCount)} · upwind supply equal ${String(fixtureMetrics.equalUpwindSupply)}</p><section class="plots" aria-label="Synthetic fixture metrics">${plots}</section><p class="biome-label">Biome-count fixture plot</p><div class="bars" role="img" aria-label="Biome fixture counts">${biomeBars}</div></article>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>World acceptance diagnostics</title><style>body{font:16px system-ui;background:#f3efe4;color:#173b32;margin:40px}main{display:grid;grid-template-columns:1fr 1fr;gap:24px}article{background:#fffdf7;border:2px solid #173b32;border-radius:14px;padding:24px}b{float:right}li{margin:8px}.pass{color:#16734a}.fail{color:#b42318}.plots{display:grid;gap:8px;margin:20px 0}.plot{display:grid;grid-template-columns:190px 1fr 54px;gap:8px;align-items:center;font-size:13px}.track{height:12px;background:#e4e4da;border-radius:8px;overflow:hidden}.fill{height:100%;background:#d59a37}.biome-label{font-size:13px}.bars{height:60px;display:flex;align-items:end;gap:8px}.bars span{width:28px;background:#759b82}</style></head><body><h1>World acceptance fixture diagnostics</h1><p>Controlled synthetic fixtures · raw summary metrics and explicit fixture gates · not whole-world model acceptance.</p><main>${cards}</main></body></html>`;
}

function plotBar(label: string, value: number, scale: number): string {
  const width = Math.max(0, Math.min(100, (value / scale) * 100));
  return `<div class="plot"><span>${escapeHtml(label)}</span><div class="track"><div class="fill" style="width:${width.toFixed(1)}%"></div></div><strong>${value.toFixed(2)}</strong></div>`;
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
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
