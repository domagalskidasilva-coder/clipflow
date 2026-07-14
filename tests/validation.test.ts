import { describe, expect, it } from "vitest";
import { formatDuration, formatFileSize } from "@/lib/format";
import { parseCreateProject, ValidationError } from "@/lib/validation";

const validProject = {
  name: "Podcast sobre estratégia",
  sourceName: "episodio.mp4",
  sourceType: "upload",
  sourceSize: 42_000,
  durationMinutes: 58,
  processingStartMinutes: 0,
  processingEndMinutes: 58,
  language: "pt-BR",
  aspectRatio: "9:16",
  clipLength: "30-60",
  captionStyle: "impact",
  captionFont: "manrope",
  captionPosition: "bottom",
  maxClips: 5,
  rightsConfirmed: true,
  prompt: "Encontre ideias práticas.",
};

describe("parseCreateProject", () => {
  it("aceita uma configuração válida", () => {
    expect(parseCreateProject(validProject)).toMatchObject({
      name: "Podcast sobre estratégia",
      durationMinutes: 58,
      language: "pt-BR",
    });
  });

  it("rejeita vídeos acima do limite do MVP", () => {
    expect(() => parseCreateProject({ ...validProject, durationMinutes: 121 })).toThrow(ValidationError);
  });

  it("rejeita formatos de saída desconhecidos", () => {
    expect(() => parseCreateProject({ ...validProject, aspectRatio: "4:3" })).toThrow("Formato de saída inválido");
  });

  it.each(["9:16", "1:1", "16:9"])("aceita o formato de saída %s", (aspectRatio) => {
    expect(parseCreateProject({ ...validProject, aspectRatio })).toMatchObject({ aspectRatio });
  });

  it("limita a direção editorial a 300 caracteres", () => {
    const result = parseCreateProject({ ...validProject, prompt: "a".repeat(500) });
    expect(result.prompt).toHaveLength(300);
  });

  it("aceita uma URL pública HTTP ou HTTPS", () => {
    const result = parseCreateProject({
      ...validProject,
      sourceType: "url",
      sourceName: "Vídeo remoto",
      sourceUrl: "https://media.example.com/videos/episodio.mp4",
    });

    expect(result).toMatchObject({
      sourceType: "url",
      sourceUrl: "https://media.example.com/videos/episodio.mp4",
      rightsConfirmed: true,
    });
  });

  it("exige URL quando a fonte é URL", () => {
    expect(() => parseCreateProject({ ...validProject, sourceType: "url", sourceUrl: "" })).toThrow(
      "Informe a URL do vídeo",
    );
  });

  it("aceita somente URLs HTTP ou HTTPS", () => {
    expect(() => parseCreateProject({ ...validProject, sourceType: "url", sourceUrl: "ftp://example.com/video.mp4" })).toThrow(
      "HTTP ou HTTPS",
    );
  });

  it("rejeita credenciais embutidas na URL", () => {
    expect(() => parseCreateProject({ ...validProject, sourceType: "url", sourceUrl: "https://user:secret@example.com/video.mp4" })).toThrow(
      "não pode conter credenciais",
    );
  });

  it.each([
    "http://localhost/video.mp4",
    "http://video.internal/episodio",
    "http://intranet/episodio",
    "http://127.0.0.1/video.mp4",
    "http://10.1.2.3/video.mp4",
    "http://169.254.169.254/latest/meta-data",
    "http://192.168.1.10/video.mp4",
    "http://[::1]/video.mp4",
    "http://[fd00::1]/video.mp4",
    "http://[::ffff:127.0.0.1]/video.mp4",
  ])("rejeita destino local ou privado: %s", (sourceUrl) => {
    expect(() => parseCreateProject({ ...validProject, sourceType: "url", sourceUrl })).toThrow(
      "rede privada/interna",
    );
  });

  it("exige confirmação de direitos para URL e upload", () => {
    expect(() => parseCreateProject({ ...validProject, rightsConfirmed: false })).toThrow(
      "Confirme que você possui os direitos",
    );
    expect(() => parseCreateProject({
      ...validProject,
      sourceType: "url",
      sourceUrl: "https://example.com/video.mp4",
      rightsConfirmed: false,
    })).toThrow("Confirme que você possui os direitos");
  });

  it("não exige confirmação de direitos para a demonstração", () => {
    const demoProject: Record<string, unknown> = { ...validProject };
    delete demoProject.rightsConfirmed;
    expect(parseCreateProject({ ...demoProject, sourceType: "demo" }).rightsConfirmed).toBe(false);
  });

  it("valida a faixa de processamento", () => {
    expect(() => parseCreateProject({ ...validProject, processingStartMinutes: -1 })).toThrow(
      "maior ou igual a zero",
    );
    expect(() => parseCreateProject({ ...validProject, processingStartMinutes: 20, processingEndMinutes: 20 })).toThrow(
      "maior que o início",
    );
    expect(() => parseCreateProject({ ...validProject, processingEndMinutes: 59 })).toThrow(
      "não pode ultrapassar a duração",
    );
  });

  it("valida fonte e posição da legenda", () => {
    expect(() => parseCreateProject({ ...validProject, captionFont: "comic-sans" })).toThrow(
      "Fonte da legenda inválida",
    );
    expect(() => parseCreateProject({ ...validProject, captionPosition: "left" })).toThrow(
      "Posição da legenda inválida",
    );
  });

  it.each([0, 11, 2.5])("rejeita maxClips inválido: %s", (maxClips) => {
    expect(() => parseCreateProject({ ...validProject, maxClips })).toThrow(
      "inteiro entre 1 e 10",
    );
  });
});

describe("formatters", () => {
  it("formata duração em minutos e segundos", () => {
    expect(formatDuration(65_000)).toBe("1:05");
  });

  it("formata tamanho de arquivo", () => {
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});
