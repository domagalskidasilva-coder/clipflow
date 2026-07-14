"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon, UploadIcon, WandIcon } from "@/components/icons";
import { formatFileSize } from "@/lib/format";
import type {
  AspectRatio,
  CaptionFont,
  CaptionPosition,
  CaptionStyle,
  ClipLength,
  ProjectResponse,
  SourceType,
} from "@/lib/types";

const demoSourceName = "podcast-demonstracao.mp4";
const demoProjectName = "Podcast — O futuro do conteúdo";

function parseHttpUrl(value: string): URL | null {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

function titleFromUrl(value: string): string {
  const parsed = parseHttpUrl(value);
  if (!parsed) return "";

  const youtubeId = parsed.hostname.includes("youtube.com")
    ? parsed.searchParams.get("v")
    : parsed.hostname === "youtu.be"
      ? parsed.pathname.split("/").filter(Boolean)[0]
      : null;
  if (youtubeId) return `Vídeo ${youtubeId}`;

  const rawLastPart = parsed.pathname.split("/").filter(Boolean).at(-1) ?? "";
  let decodedLastPart = rawLastPart;
  try {
    decodedLastPart = decodeURIComponent(rawLastPart);
  } catch {
    // Keep the encoded path when a pasted URL contains a malformed escape sequence.
  }
  const lastPart = decodedLastPart
    .replace(/\.[^.]+$/, "")
    .replaceAll(/[-_]+/g, " ")
    .trim();
  if (lastPart && lastPart.toLowerCase() !== "watch") {
    return lastPart.replace(/\b\w/g, (letter) => letter.toUpperCase()).slice(0, 80);
  }
  return `Vídeo de ${parsed.hostname.replace(/^www\./, "")}`.slice(0, 80);
}

function sourceNameFromUrl(value: string): string {
  const parsed = parseHttpUrl(value);
  if (!parsed) return "";
  const path = parsed.pathname === "/" ? "" : parsed.pathname;
  return `${parsed.hostname.replace(/^www\./, "")}${path}`.slice(0, 120);
}

function titleFromFile(filename: string): string {
  return filename.replace(/\.[^.]+$/, "").replaceAll(/[-_]+/g, " ").trim().slice(0, 80);
}

function uploadSource(projectId: string, file: File, onProgress: (percentage: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", `/api/projects/${projectId}/source`);
    request.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(100, Math.round(event.loaded / event.total * 100)));
    });
    request.addEventListener("error", () => reject(new Error("A conexão foi interrompida durante o upload.")));
    request.addEventListener("abort", () => reject(new Error("O upload foi cancelado.")));
    request.addEventListener("load", () => {
      let message = "Não foi possível enviar o vídeo.";
      try { message = (JSON.parse(request.responseText) as { error?: string }).error || message; } catch { /* resposta sem JSON */ }
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(message));
    });
    request.send(file);
  });
}

export function NewProjectForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [sourceType, setSourceType] = useState<SourceType>("url");
  const [sourceUrl, setSourceUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState(42);
  const [processingStartMinutes, setProcessingStartMinutes] = useState(0);
  const [processingEndMinutes, setProcessingEndMinutes] = useState(42);
  const [maxClips, setMaxClips] = useState(5);
  const [language, setLanguage] = useState<"pt-BR" | "en">("pt-BR");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [clipLength, setClipLength] = useState<ClipLength>("15-30");
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>("clean");
  const [captionFont, setCaptionFont] = useState<CaptionFont>("poppins");
  const [captionPosition, setCaptionPosition] = useState<CaptionPosition>("bottom");
  const [prompt, setPrompt] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState("");
  const [error, setError] = useState("");

  const parsedUrl = useMemo(() => parseHttpUrl(sourceUrl), [sourceUrl]);
  const sourceName = sourceType === "url"
    ? sourceNameFromUrl(sourceUrl)
    : sourceType === "upload"
      ? file?.name ?? ""
      : demoSourceName;
  const effectiveName = name.trim();
  const selectedMinutes = Math.max(0, processingEndMinutes - processingStartMinutes);
  const estimatedCredits = Math.max(1, Math.ceil(selectedMinutes));
  const sourceReady = sourceType === "url" ? Boolean(parsedUrl) : sourceType === "upload" ? Boolean(file) : true;
  const rangeReady = Number.isFinite(durationMinutes)
    && durationMinutes >= 1
    && durationMinutes <= 120
    && Number.isFinite(processingStartMinutes)
    && processingStartMinutes >= 0
    && Number.isFinite(processingEndMinutes)
    && processingEndMinutes > processingStartMinutes
    && processingEndMinutes <= durationMinutes;
  const readiness = [
    { label: sourceType === "url" ? "URL pública válida" : sourceType === "upload" ? "Arquivo selecionado" : "Demonstração selecionada", ready: sourceReady },
    { label: "Título do projeto", ready: effectiveName.length >= 3 && effectiveName.length <= 80 },
    { label: "Trecho dentro da duração", ready: rangeReady },
    { label: "Quantidade entre 1 e 10 clips", ready: Number.isInteger(maxClips) && maxClips >= 1 && maxClips <= 10 },
    ...(sourceType === "demo" ? [] : [{ label: "Direitos de uso confirmados", ready: rightsConfirmed }]),
  ];
  const isReady = readiness.every((item) => item.ready);

  useEffect(() => {
    if (!error) return;
    const frame = requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, [error]);

  function changeSourceType(nextType: SourceType) {
    setSourceType(nextType);
    setError("");
    setRightsConfirmed(false);
    if (nextType === "demo") {
      setDurationMinutes(58);
      setProcessingStartMinutes(0);
      setProcessingEndMinutes(58);
      if (!nameEdited) setName(demoProjectName);
    } else if (!nameEdited) {
      setName(nextType === "url" ? titleFromUrl(sourceUrl) : file ? titleFromFile(file.name) : "");
    }
  }

  function changeUrl(value: string) {
    setSourceUrl(value);
    setError("");
    if (!nameEdited) setName(titleFromUrl(value));
  }

  function chooseFile(selected?: File) {
    if (!selected) return;
    if (selected.size <= 0 || selected.size > 2 * 1024 * 1024 * 1024) {
      setError("O arquivo deve ter até 2 GB e não pode estar vazio.");
      return;
    }
    const extension = selected.name.split(".").pop()?.toLowerCase();
    if (!extension || !["mp4", "mov", "mkv", "webm"].includes(extension)) {
      setError("Use um arquivo MP4, MOV, MKV ou WebM.");
      return;
    }
    setError("");
    setFile(selected);
    if (!nameEdited) setName(titleFromFile(selected.name));
  }

  function changeDuration(value: number) {
    const previousDuration = durationMinutes;
    setDurationMinutes(value);
    if (processingEndMinutes === previousDuration || processingEndMinutes > value) {
      setProcessingEndMinutes(Math.max(1, value));
    }
    if (processingStartMinutes >= value) setProcessingStartMinutes(0);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (sourceType === "url" && !parsedUrl) {
      setError("Informe uma URL pública válida começando com http:// ou https://.");
      return;
    }
    if (sourceType === "upload" && !file) {
      setError("Selecione um arquivo de vídeo para representar a fonte local.");
      return;
    }
    if (effectiveName.length < 3 || effectiveName.length > 80) {
      setError("O nome do projeto deve ter entre 3 e 80 caracteres.");
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 120) {
      setError("Informe uma duração total estimada entre 1 e 120 minutos.");
      return;
    }
    if (!rangeReady) {
      setError("Defina um trecho válido, dentro da duração total estimada do vídeo.");
      return;
    }
    if (!Number.isInteger(maxClips) || maxClips < 1 || maxClips > 10) {
      setError("Escolha entre 1 e 10 clips.");
      return;
    }
    if (sourceType !== "demo" && !rightsConfirmed) {
      setError("Confirme que você tem direitos para processar este conteúdo.");
      return;
    }

    let createdProjectId = "";
    setSubmitting(true);
    setSubmitStage("Criando o projeto...");
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: effectiveName,
          sourceName,
          sourceType,
          sourceUrl: sourceType === "url" ? parsedUrl?.toString() : undefined,
          sourceSize: sourceType === "upload" ? file?.size : undefined,
          durationMinutes,
          processingStartMinutes,
          processingEndMinutes,
          maxClips,
          language,
          aspectRatio,
          clipLength,
          captionStyle,
          captionFont,
          captionPosition,
          prompt,
          rightsConfirmed: sourceType === "demo" ? true : rightsConfirmed,
        }),
      });
      const data = (await response.json()) as ProjectResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível criar o projeto.");
      createdProjectId = data.project.id;
      if (sourceType === "upload" && file) {
        setSubmitStage("Enviando o vídeo · 0%");
        await uploadSource(data.project.id, file, (percentage) => setSubmitStage(`Enviando o vídeo · ${percentage}%`));
      }
      setSubmitStage("Projeto criado");
      router.push(`/projects/${data.project.id}`);
      router.refresh();
    } catch (cause) {
      if (createdProjectId) {
        await fetch(`/api/projects/${createdProjectId}`, { method: "DELETE" }).catch(() => undefined);
      }
      setError(cause instanceof Error ? cause.message : "Erro inesperado.");
      setSubmitting(false);
      setSubmitStage("");
    }
  }

  return (
    <div className="page-wrap">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Novo projeto</p>
          <h1>Transforme um vídeo longo em clips prontos para revisar.</h1>
          <p>Configure a fonte e a saída. URLs e arquivos autorizados agora seguem para análise e renderização reais.</p>
        </div>
        <Link className="ghost-button" href="/"><ArrowLeftIcon />Voltar</Link>
      </div>

      <form className="form-layout" onSubmit={submit} noValidate>
        <div className="form-card">
          {error && <div className="error-banner" ref={errorRef} role="alert">{error}</div>}

          <section className="form-section" aria-labelledby="source-heading">
            <div className="form-section-head"><span className="section-number">1</span><div><h2 id="source-heading">Vídeo de origem</h2><p>Comece por uma URL pública, represente um arquivo local ou use a demonstração.</p></div></div>
            <div className="filter-group" role="tablist" aria-label="Tipo de fonte" style={{ width: "max-content", maxWidth: "100%", marginBottom: 16 }}>
              {(["url", "upload", "demo"] as SourceType[]).map((option) => {
                const labels = { url: "URL", upload: "Upload", demo: "Demo" };
                return <button aria-controls={`source-panel-${option}`} aria-selected={sourceType === option} className={sourceType === option ? "filter-button active" : "filter-button"} key={option} onClick={() => changeSourceType(option)} role="tab" type="button">{labels[option]}</button>;
              })}
            </div>

            {sourceType === "url" && (
              <div id="source-panel-url" role="tabpanel">
                <div className="field-full">
                  <label htmlFor="source-url">URL pública do vídeo</label>
                  <input id="source-url" inputMode="url" onChange={(event) => changeUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." required type="url" value={sourceUrl} />
                  <small>{sourceUrl && !parsedUrl ? "Use uma URL completa com http:// ou https://." : "YouTube, Vimeo ou um link público direto, desde que você tenha autorização para processá-lo."}</small>
                </div>
              </div>
            )}

            {sourceType === "upload" && (
              <div id="source-panel-upload" role="tabpanel">
                <label
                  className={dragging ? "dropzone dragging" : "dropzone"}
                  htmlFor="source-file"
                  onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files[0]); }}
                >
                  <input ref={inputRef} id="source-file" type="file" accept="video/mp4,video/quicktime,video/x-matroska,video/webm" onChange={(event) => chooseFile(event.target.files?.[0])} />
                  {file ? (
                    <div className="file-picked"><span className="upload-symbol"><UploadIcon /></span><span><strong>{file.name}</strong><small>{formatFileSize(file.size)} · metadados locais selecionados</small></span></div>
                  ) : (
                    <div><span className="upload-symbol"><UploadIcon /></span><strong>Arraste um vídeo ou clique para selecionar</strong><p>MP4, MOV, MKV ou WebM · até 2 GB</p><small>O arquivo será enviado ao armazenamento privado local e removido com o projeto.</small></div>
                  )}
                </label>
              </div>
            )}

            {sourceType === "demo" && (
              <div className="empty-state" id="source-panel-demo" role="tabpanel" style={{ padding: 28 }}>
                <span className="upload-symbol"><WandIcon /></span>
                <h2>Conteúdo demonstrativo pronto</h2>
                <p>Usaremos um podcast fictício de 58 minutos para percorrer o fluxo completo.</p>
              </div>
            )}
          </section>

          <section className="form-section" aria-labelledby="details-heading">
            <div className="form-section-head"><span className="section-number">2</span><div><h2 id="details-heading">Projeto e trecho</h2><p>O título é sugerido pela fonte e pode ser editado.</p></div></div>
            <div className="field-grid">
              <div className="field-full"><label htmlFor="project-name">Nome / título do projeto</label><input id="project-name" maxLength={80} minLength={3} onChange={(event) => { setNameEdited(true); setName(event.target.value); }} placeholder="Ex.: Episódio sobre estratégia" required value={name} /></div>
              <div className="field"><label htmlFor="duration">Duração total estimada</label><input id="duration" type="number" min="1" max="120" step="1" value={durationMinutes} onChange={(event) => changeDuration(Number(event.target.value))} /><small>em minutos, até 120</small></div>
              <div className="field"><label htmlFor="language">Idioma falado</label><select id="language" value={language} onChange={(event) => setLanguage(event.target.value as "pt-BR" | "en")}><option value="pt-BR">Português (Brasil)</option><option value="en">English</option></select></div>
              <div className="field"><label htmlFor="range-start">Início do trecho</label><input id="range-start" type="number" min="0" max={Math.max(0, durationMinutes - 1)} step="0.5" value={processingStartMinutes} onChange={(event) => setProcessingStartMinutes(Number(event.target.value))} /><small>minuto inicial</small></div>
              <div className="field"><label htmlFor="range-end">Fim do trecho</label><input id="range-end" type="number" min="1" max={durationMinutes} step="0.5" value={processingEndMinutes} onChange={(event) => setProcessingEndMinutes(Number(event.target.value))} /><small>até {durationMinutes} min</small></div>
              <div className="field-full"><label htmlFor="max-clips">Quantidade de clips</label><input id="max-clips" type="number" min="1" max="10" step="1" value={maxClips} onChange={(event) => setMaxClips(Number(event.target.value))} /><small>entre 1 e 10 sugestões</small></div>
            </div>
          </section>

          <section className="form-section" aria-labelledby="format-heading">
            <div className="form-section-head"><span className="section-number">3</span><div><h2 id="format-heading">Formato dos clips</h2><p>Defina a proporção, a duração e a aparência das legendas.</p></div></div>
            <div className="field-full" style={{ marginBottom: 16 }}>
              <label>Proporção</label>
              <div className="option-grid">
                {(["9:16", "1:1", "16:9"] as AspectRatio[]).map((option) => <label className={aspectRatio === option ? "option-card selected" : "option-card"} key={option}><input type="radio" name="aspect-ratio" checked={aspectRatio === option} onChange={() => setAspectRatio(option)} /><strong>{option}</strong><small>{option === "9:16" ? "Shorts e Reels" : option === "1:1" ? "Feed quadrado" : "Paisagem"}</small></label>)}
              </div>
            </div>
            <div className="field-full" style={{ marginBottom: 16 }}>
              <label>Duração de cada clip</label>
              <div className="option-grid">
                {(["15-30", "30-60", "60-90"] as ClipLength[]).map((option) => <label className={clipLength === option ? "option-card selected" : "option-card"} key={option}><input type="radio" name="clip-length" checked={clipLength === option} onChange={() => setClipLength(option)} /><strong>{option}s</strong><small>{option === "15-30" ? "Retenção · recomendado" : option === "30-60" ? "Mais contexto" : "Narrativa longa"}</small></label>)}
              </div>
            </div>
            <div className="field-full" style={{ marginBottom: 16 }}>
              <label>Estilo da legenda</label>
              <div className="option-grid">
                {(["impact", "clean", "minimal"] as CaptionStyle[]).map((option) => <label className={captionStyle === option ? "option-card selected" : "option-card"} key={option}><input type="radio" name="caption-style" checked={captionStyle === option} onChange={() => setCaptionStyle(option)} /><span className="caption-option-preview"><span>{option === "impact" ? "GRANDE" : option === "clean" ? "Clara" : "Leve"}</span><span>{option === "impact" ? " IDEIA" : ""}</span></span><small>{option === "impact" ? "Impacto" : option === "clean" ? "Clean" : "Minimal"}</small></label>)}
              </div>
            </div>
            <div className="field-grid">
              <div className="field"><label htmlFor="caption-font">Fonte</label><select id="caption-font" value={captionFont} onChange={(event) => setCaptionFont(event.target.value as CaptionFont)}><option value="manrope">Manrope</option><option value="montserrat">Montserrat</option><option value="poppins">Poppins</option><option value="bebas">Bebas Neue</option></select></div>
              <div className="field"><label htmlFor="caption-position">Posição</label><select id="caption-position" value={captionPosition} onChange={(event) => setCaptionPosition(event.target.value as CaptionPosition)}><option value="top">Topo</option><option value="center">Centro</option><option value="bottom">Base</option></select></div>
            </div>
          </section>

          <section className="form-section" aria-labelledby="direction-heading">
            <div className="form-section-head"><span className="section-number">4</span><div><h2 id="direction-heading">Direção editorial</h2><p>Opcional, mas ajuda o Gemini a priorizar os melhores momentos.</p></div></div>
            <div className="field-full"><label htmlFor="prompt">O que devemos procurar?</label><textarea id="prompt" maxLength={300} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ex.: opiniões fortes, exemplos práticos e conselhos que funcionem sem o contexto do episódio." /><small>{prompt.length}/300 caracteres</small></div>
            {sourceType !== "demo" && (
              <div className="field-full" style={{ marginTop: 18 }}>
                <label style={{ display: "flex", alignItems: "flex-start", gap: 10, lineHeight: 1.45, cursor: "pointer" }}>
                  <input checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} required style={{ width: 18, height: 18, flex: "0 0 auto", marginTop: 1 }} type="checkbox" />
                  <span>Confirmo que tenho os direitos ou a autorização necessária para processar este conteúdo.</span>
                </label>
              </div>
            )}
          </section>
        </div>

        <aside className="summary-card" aria-label="Resumo do projeto">
          <div className="summary-card-head"><h2>Resumo do projeto</h2></div>
          <div className="summary-card-body">
            <div className="summary-row"><span>Projeto</span><strong>{effectiveName || "Aguardando título"}</strong></div>
            <div className="summary-row"><span>Fonte</span><strong>{sourceName || (sourceType === "url" ? "Aguardando URL" : "Aguardando arquivo")}</strong></div>
            <div className="summary-row"><span>Trecho</span><strong>{processingStartMinutes}–{processingEndMinutes} min</strong></div>
            <div className="summary-row"><span>Clips</span><strong>{maxClips} · {clipLength}s</strong></div>
            <div className="summary-row"><span>Saída</span><strong>{aspectRatio} · {{ top: "topo", center: "centro", bottom: "base" }[captionPosition]}</strong></div>
            <div className="summary-row"><span>Legenda</span><strong>{{ impact: "Impacto", clean: "Clean", minimal: "Minimal" }[captionStyle]} · {{ manrope: "Manrope", montserrat: "Montserrat", poppins: "Poppins", bebas: "Bebas Neue" }[captionFont]}</strong></div>
            <div className="summary-row"><span>Idioma</span><strong>{language === "pt-BR" ? "Português" : "English"}</strong></div>
            <div className="credit-estimate"><span>Créditos estimados do trecho</span><strong>{estimatedCredits}</strong></div>
          </div>
          <div className="summary-actions">
            <div className={isReady ? "summary-readiness ready" : "summary-readiness"}>
              <div><span className="summary-readiness-dot" /><strong>{isReady ? "Pronto para gerar" : "Revise antes de gerar"}</strong><small>{readiness.filter((item) => item.ready).length}/{readiness.length}</small></div>
              <ul>{readiness.map((item) => <li className={item.ready ? "ready" : ""} key={item.label}><span>{item.ready ? "✓" : "·"}</span>{item.label}</li>)}</ul>
            </div>
            {sourceType !== "demo" && (
              <label className="summary-rights">
                <input checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} type="checkbox" />
                <span>Confirmo que tenho autorização para processar este conteúdo.</span>
              </label>
            )}
            <button className={isReady ? "primary-button" : "primary-button needs-input"} disabled={submitting} type="submit">{submitting ? submitStage : <><WandIcon />Gerar clips</>}</button>
            <p>{sourceType === "demo" ? "A demonstração continua usando resultados fictícios." : "O processamento real pode levar alguns minutos. Você pode acompanhar o progresso no projeto."}</p>
          </div>
        </aside>
      </form>
    </div>
  );
}
