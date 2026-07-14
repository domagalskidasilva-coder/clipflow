import { BLUEPRINT_SCHEMA_VERSION, type ReactVideoBlueprintDocument, type WorkspaceBlueprint } from "@/lib/workspace/contracts";
import { createBlueprint, createPreview, getAnalysis, getBlueprint, getBlueprintForAnalysis, getReference, reviseBlueprint } from "@/lib/workspace/store";

export function generateBlueprint(analysisId: string, options: { refreshDraft?: boolean } = {}): WorkspaceBlueprint {
  const analysis = getAnalysis(analysisId);
  if (!analysis?.result) throw new Error("Análise concluída não encontrada.");
  const reference = getReference(analysis.referenceId);
  if (!reference) throw new Error("Referência de origem não encontrada.");
  const result = analysis.result;
  const react = result.classification.type === "react";
  const document: ReactVideoBlueprintDocument = {
    schema: BLUEPRINT_SCHEMA_VERSION,
    type: react ? "react_vertical" : "video_vertical",
    version: 1,
    origin: { analysisId, referenceId: reference.id, capturedAt: String(reference.metadata.capturedAt ?? reference.createdAt) },
    author: "clipflow",
    confidence: result.confidence,
    canvas: { aspect_ratio: "9:16", safe_areas: true, background: "#101916" },
    zones: react ? [
      { id: "creator_camera", position: "top", height_ratio: 0.34, fit: "cover", face_tracking: true },
      { id: "hook", position: "middle", height_ratio: 0.12, fit: "contain", max_lines: 2 },
      { id: "source_video", position: "bottom", height_ratio: 0.54, fit: "cover", smart_crop: true },
    ] : [{ id: "content", position: "top", height_ratio: 1, fit: "cover", face_tracking: true, smart_crop: true }],
    captions: { position: result.captions.position, max_lines: Math.max(1, Math.min(2, result.captions.maxLines)), highlight_keywords: true, style: "clean", font: "manrope" },
    editing: { hook_max_seconds: Math.round(Math.min(3, Math.max(0.8, result.hook.durationSeconds)) * 10) / 10, dynamic_reframes: true, cut_strategy: "semantic_and_rhythm", average_cut_seconds: result.rhythm.estimatedCutSeconds },
    rules: [
      "Preservar a fala e o sentido do material de origem.",
      react ? "Manter o criador visualmente dominante no primeiro terço." : "Priorizar rosto ou assunto principal dentro da safe area.",
      "Limitar legendas a duas linhas e evitar a área de controles da plataforma.",
      "Usar mudanças de enquadramento apenas em transições semânticas ou rítmicas.",
    ],
    exceptions: ["Não aplicar zoom se o rosto sair da safe area.", "Não reproduzir marca, texto ou identidade visual da referência."],
    compatibility: { pipeline: "clipflow", minimumVersion: "0.1.0", requires: react ? ["single_source_fallback", "captions", "smart_crop"] : ["captions", "smart_crop"] },
    preview: { status: "pending" },
    rollback: { supported: true, strategy: "pipeline_snapshot" },
  };
  const existing = getBlueprintForAnalysis(analysisId);
  if (existing) {
    if (options.refreshDraft && existing.status === "DRAFT") return reviseBlueprint(existing.id, { ...document, version: existing.version }, "Blueprint atualizado após análise multimodal profunda.");
    return existing;
  }
  return createBlueprint(reference.projectId, analysisId, `${reference.title.slice(0, 70)} — ${react ? "React vertical" : "Vertical"}`, document);
}

export function generateBlueprintPreview(blueprintId: string) {
  const blueprint = getBlueprint(blueprintId);
  if (!blueprint) throw new Error("Blueprint não encontrado.");
  const svg = renderBlueprintSvg(blueprint);
  return createPreview(blueprint, svg, { zones: blueprint.document.zones.length, aspectRatio: blueprint.document.canvas.aspect_ratio, captionPosition: blueprint.document.captions.position, note: "Preview esquemático; gere o render de teste após aplicar para validar a mídia real." });
}

export function renderBlueprintSvg(blueprint: WorkspaceBlueprint): string {
  const document = blueprint.document;
  const width = 540;
  const height = document.canvas.aspect_ratio === "9:16" ? 960 : document.canvas.aspect_ratio === "1:1" ? 540 : 304;
  let cursor = 0;
  const palette = ["#27483d", "#d9ef78", "#365b75", "#ff8064", "#59645f"];
  const zones = document.zones.map((zone, index) => {
    const zoneHeight = Math.round(height * zone.height_ratio);
    const y = cursor;
    cursor += zone.position === "overlay" ? 0 : zoneHeight;
    const label = escapeXml(zone.id.replaceAll("_", " ").toUpperCase());
    return `<g><rect x="0" y="${y}" width="${width}" height="${zoneHeight}" fill="${palette[index % palette.length]}"/><text x="${width / 2}" y="${y + zoneHeight / 2}" text-anchor="middle" dominant-baseline="middle" fill="${index === 1 ? "#17211d" : "#ffffff"}" font-family="Arial, sans-serif" font-size="${Math.max(14, Math.min(25, zoneHeight / 6))}" font-weight="700" letter-spacing="1">${label}</text><text x="${width - 18}" y="${y + 25}" text-anchor="end" fill="${index === 1 ? "#40513c" : "#dce7e2"}" font-family="Arial, sans-serif" font-size="12">${Math.round(zone.height_ratio * 100)}%</text></g>`;
  }).join("");
  const captionY = document.captions.position === "top" ? height * 0.18 : document.captions.position === "center" ? height * 0.55 : height * 0.84;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Preview ${escapeXml(blueprint.name)}"><rect width="100%" height="100%" fill="${escapeXml(document.canvas.background)}"/>${zones}<rect x="48" y="${captionY - 34}" width="${width - 96}" height="68" rx="12" fill="#111a" stroke="#ffffff33"/><text x="${width / 2}" y="${captionY - 5}" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif" font-weight="800" font-size="22">LEGENDA EM ÁREA SEGURA</text><text x="${width / 2}" y="${captionY + 20}" text-anchor="middle" fill="#d9ef78" font-family="Arial, sans-serif" font-weight="800" font-size="18">PALAVRA-CHAVE</text><rect x="12" y="12" width="${width - 24}" height="${height - 24}" rx="18" fill="none" stroke="#ffffff66" stroke-dasharray="8 7"/></svg>`;
}

function escapeXml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&apos;", '"': "&quot;" }[character]!));
}
