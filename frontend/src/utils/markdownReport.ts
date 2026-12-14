import { FullDiagnosticReport, HealthStatus } from "../types/network";

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "medium",
    });
  } catch {
    return iso;
  }
}

function fmtHealth(status: HealthStatus): string {
  switch (status) {
    case "healthy":
      return "Saudável (OK)";
    case "degraded":
      return "Degradado (Alerta)";
    case "critical":
      return "Crítico (Indisponível)";
  }
}

function fmtMs(val: number | null | undefined): string {
  return val === null || val === undefined ? "—" : `${val.toFixed(1)} ms`;
}

export function generateMarkdownReport(report: FullDiagnosticReport): string {
  const lines: string[] = [];

  lines.push(`# Relatório Técnico de Diagnóstico de Rede — NetCore NOC`);
  lines.push("");
  lines.push(`- **Alvo:** \`${report.target}\``);
  lines.push(`- **Data/Hora:** ${fmtDate(report.created_at)}`);
  lines.push(`- **Saúde da Conexão:** **${fmtHealth(report.health_status)}**`);
  lines.push(`- **Resumo:** ${report.summary || "Diagnóstico técnico concluído."}`);
  lines.push("");

  // 1. Latência / Jitter / Perda de Pacotes
  lines.push("## 1. Latência, Jitter e Perda de Pacotes (ICMP)");
  lines.push("");
  if (report.ping) {
    const p = report.ping;
    lines.push("| Métrica | Valor |");
    lines.push("| :--- | :--- |");
    lines.push(`| Status | **${p.status.toUpperCase()}** |`);
    lines.push(`| Pacotes Enviados / Recebidos | ${p.sent} / ${p.received} |`);
    lines.push(`| Perda de Pacotes | ${p.packet_loss_pct.toFixed(1)}% |`);
    lines.push(`| Latência Mínima | ${fmtMs(p.min_ms)} |`);
    lines.push(`| Latência Média | ${fmtMs(p.avg_ms)} |`);
    lines.push(`| Latência Máxima | ${fmtMs(p.max_ms)} |`);
    lines.push(`| Jitter Médio | ${fmtMs(p.jitter_ms)} |`);
  } else {
    lines.push("_Módulo de Ping ICMP não executado._");
  }
  lines.push("");

  // 2. DNS Benchmark e Registros
  lines.push("## 2. DNS Benchmark & Registros");
  lines.push("");
  if (report.dns) {
    const d = report.dns;
    if (d.is_ip) {
      lines.push(`> O alvo é um endereço IP. Registro reverso (PTR): \`${d.reverse_ptr || "Não encontrado"}\``);
      lines.push("");
    } else {
      if (d.benchmarks.length > 0) {
        lines.push("### Comparativo de Resolvedores");
        lines.push("");
        lines.push("| Resolvedor | IP | Latência | Status | Resposta (A) |");
        lines.push("| :--- | :--- | :---: | :---: | :--- |");
        for (const b of d.benchmarks) {
          const badge = b.fastest ? "Mais Rápido" : b.ok ? "OK" : `Erro (${b.error || "Falha"})`;
          const ans = b.answers.length ? `\`${b.answers.join(", ")}\`` : "—";
          lines.push(`| ${b.name} | \`${b.ip}\` | ${fmtMs(b.latency_ms)} | ${badge} | ${ans} |`);
        }
        lines.push("");
      }

      lines.push("### Registros DNS");
      lines.push("");
      lines.push("| Tipo | Valores |");
      lines.push("| :--- | :--- |");
      for (const [rtype, vals] of Object.entries(d.records)) {
        const formatted = vals.length > 0 ? vals.map((v) => `\`${v}\``).join("<br>") : "—";
        lines.push(`| **${rtype}** | ${formatted} |`);
      }
    }
  } else {
    lines.push("_Módulo DNS não executado._");
  }
  lines.push("");

  // 3. Portas TCP e HTTP/SSL
  lines.push("## 3. Scanner de Portas TCP & HTTP/HTTPS/SSL");
  lines.push("");
  if (report.ports) {
    const ps = report.ports;
    lines.push(
      `Total escaneado: **${ps.total_scanned}** portas em **${fmtMs(ps.duration_ms)}** | Abertas: **${ps.open_count}**`
    );
    lines.push("");
    const openPorts = ps.ports.filter((p) => p.status === "open");
    const tablePorts = openPorts.length > 0 ? openPorts : ps.ports;
    lines.push("| Porta | Serviço | Status | Tempo TCP |");
    lines.push("| :---: | :--- | :---: | :---: |");
    for (const item of tablePorts) {
      const st =
        item.status === "open"
          ? "Aberta"
          : item.status === "closed"
            ? "Fechada"
            : "Timeout";
      lines.push(`| \`${item.port}\` | ${item.service} | ${st} | ${fmtMs(item.response_ms)} |`);
    }
  } else {
    lines.push("_Módulo Scanner de Portas não executado._");
  }
  lines.push("");

  if (report.http_ssl) {
    const h = report.http_ssl;
    lines.push("### HTTP/HTTPS & Certificado SSL");
    lines.push("");
    lines.push("| Propriedade | Valor |");
    lines.push("| :--- | :--- |");
    lines.push(`| URL Testada | ${h.url_tested || "—"} |`);
    lines.push(`| URL Final | ${h.final_url || "—"} |`);
    lines.push(`| Status HTTP | ${h.status_code ?? "Sem resposta"} |`);
    lines.push(`| TTFB | ${fmtMs(h.ttfb_ms)} |`);
    lines.push(`| Tempo Total | ${fmtMs(h.total_ms)} |`);
    lines.push(`| Servidor | ${h.server || "—"} |`);
    lines.push(`| Redirecionamentos | ${h.redirects.length} |`);
    if (h.ssl) {
      lines.push(`| SSL Válido | ${h.ssl.valid ? "Sim" : "Não"} |`);
      lines.push(`| Emissor SSL | ${h.ssl.issuer || "—"} |`);
      lines.push(`| Protocolo TLS | ${h.ssl.protocol || "—"} |`);
      lines.push(
        `| Expira em | ${h.ssl.not_after ? `${fmtDate(h.ssl.not_after)} (${h.ssl.days_remaining ?? "?"} dias)` : "—"} |`
      );
    }
  }
  lines.push("");

  // 4. WHOIS / ASN / Geolocalização
  lines.push("## 4. WHOIS / ASN & Geolocalização IP");
  lines.push("");
  if (report.whois && !report.whois.error) {
    const w = report.whois;
    lines.push("```text");
    lines.push(`IP Resolvido : ${w.resolved_ip || "—"}`);
    lines.push(`ASN          : ${w.asn || "—"} ${w.as_name ? `(${w.as_name})` : ""}`);
    lines.push(`Organização  : ${w.org || "—"}`);
    lines.push(`Provedor/ISP : ${w.isp || "—"}`);
    lines.push(
      `Localização  : ${[w.city, w.region, w.country].filter(Boolean).join(", ") || "—"}`
    );
    lines.push(`Fuso Horário : ${w.timezone || "—"}`);
    lines.push(`Fonte        : ${w.source || "—"}`);
    lines.push("```");
  } else {
    lines.push(`_${report.whois?.error || "Módulo WHOIS/Geo não executado."}_`);
  }
  lines.push("");

  // 5. Traceroute
  lines.push("## 5. Traceroute Visual (Rota até o Destino)");
  lines.push("");
  if (report.traceroute && report.traceroute.hops.length > 0) {
    const tr = report.traceroute;
    lines.push(
      `Saltos: **${tr.total_hops}** | Duração: **${fmtMs(tr.duration_ms)}** | Destino alcançado: **${tr.completed ? "Sim" : "Parcial/Não"}**`
    );
    lines.push("");
    lines.push("```text");
    for (const hop of tr.hops) {
      const rtts = hop.latencies_ms
        .map((v) => (v === null ? "*" : `${v.toFixed(1)}ms`))
        .join(" / ");
      const ipStr = hop.ip || "Timeout (*)";
      const flag = hop.is_bottleneck ? "  <-- MAIOR LATÊNCIA" : "";
      lines.push(
        `Hop ${String(hop.hop).padStart(2, "0")} | ${ipStr.padEnd(18, " ")} | Média: ${fmtMs(hop.avg_ms).padEnd(9, " ")} | Amostras: ${rtts || "*"}${flag}`
      );
    }
    lines.push("```");
  } else {
    lines.push(`_${report.traceroute?.error || "Módulo Traceroute não executado."}_`);
  }

  // 6. Path MTU Discovery (v2.0)
  lines.push("## 6. Path MTU Discovery (Fragmentação)");
  lines.push("");
  if (report.mtu) {
    const m = report.mtu;
    lines.push("| Métrica | Valor |");
    lines.push("| :--- | :--- |");
    lines.push(`| MTU Máximo sem Fragmentação | **${m.mtu_bytes ? `${m.mtu_bytes} bytes` : "—"}** |`);
    lines.push(`| Payload ICMP Máximo | ${m.max_payload_bytes ? `${m.max_payload_bytes} bytes` : "—"} |`);
    lines.push(`| Classificação | ${m.classification} |`);
    lines.push(`| Análise | ${m.explanation || m.error || "—"} |`);
  } else {
    lines.push("_Módulo Path MTU Discovery não executado._");
  }
  lines.push("");

  // 7. Análise de Segurança HTTP & Cabeçalhos (v2.0)
  lines.push("## 7. Análise de Segurança HTTP & Cabeçalhos");
  lines.push("");
  if (report.http_security && !report.http_security.error) {
    const s = report.http_security;
    lines.push(
      `Nota de Segurança: **${s.grade} (${s.score}/100)** | TLS: **${s.tls_version || "—"}** | Expiração SSL: **${s.ssl_days_remaining !== null ? `${s.ssl_days_remaining} dias` : "—"}**`
    );
    lines.push("");
    lines.push("| Cabeçalho | Presente | Valor / Observação |");
    lines.push("| :--- | :---: | :--- |");
    for (const h of s.headers) {
      lines.push(`| ${h.name} | ${h.present ? "Sim" : "Não"} | \`${h.value || h.recommendation}\` |`);
    }
  } else {
    lines.push(`_${report.http_security?.error || "Módulo Segurança HTTP não executado."}_`);
  }

  lines.push("");
  lines.push("---");
  lines.push("_Gerado automaticamente por **NetCore NOC v2.0 — Central de Diagnóstico de Rede em Tempo Real**._");

  return lines.join("\n");
}

export function downloadJsonFile(report: FullDiagnosticReport): void {
  const json = JSON.stringify(report, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeTarget = report.target.replace(/[^a-zA-Z0-9.-]/g, "_");
  const stamp = new Date(report.created_at)
    .toISOString()
    .replace(/[:.]/g, "-")
    .slice(0, 19);
  const a = document.createElement("a");
  a.href = url;
  a.download = `netcore-noc_${safeTarget}_${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadMarkdownFile(report: FullDiagnosticReport): void {
  const md = generateMarkdownReport(report);
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeTarget = report.target.replace(/[^a-zA-Z0-9.-]/g, "_");
  const stamp = new Date(report.created_at)
    .toISOString()
    .replace(/[:.]/g, "-")
    .slice(0, 19);
  const a = document.createElement("a");
  a.href = url;
  a.download = `netcore-noc_${safeTarget}_${stamp}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
