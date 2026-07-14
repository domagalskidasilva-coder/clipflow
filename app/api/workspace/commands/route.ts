import { readJsonBody } from "@/lib/http";
import { analyzeReference } from "@/lib/workspace/analysis";
import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { generateBlueprint, generateBlueprintPreview } from "@/lib/workspace/blueprints";
import { addMessage, workspaceState } from "@/lib/workspace/store";

export async function POST(request: Request) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const body = await readJsonBody(request, 32_000) as { projectId?: unknown; sessionId?: unknown; instruction?: unknown; referenceId?: unknown; analysisId?: unknown; blueprintId?: unknown };
    const projectId = String(body.projectId ?? "");
    const instruction = String(body.instruction ?? "").trim().slice(0, 5_000);
    if (!projectId || !instruction) throw new Error("Projeto e instrução são obrigatórios.");
    const state = workspaceState(projectId);
    if (body.sessionId && String(body.sessionId) !== state.session.id) throw new Error("Sessão inválida.");
    const intent = inferIntent(instruction);
    addMessage(state.session.id, "user", instruction, intent, { referenceId: body.referenceId, analysisId: body.analysisId, blueprintId: body.blueprintId });
    let result: Record<string, unknown> = {};
    let response: string;
    if (intent === "analyze" && body.referenceId) {
      const analysis = analyzeReference(String(body.referenceId));
      result = { analysis };
      response = "A análise estruturada foi concluída. Confira evidências e limitações antes de criar o blueprint.";
    } else if (intent === "blueprint" && body.analysisId) {
      const blueprint = generateBlueprint(String(body.analysisId));
      result = { blueprint };
      response = "Criei um blueprint editável e versionado. Gere o preview para liberar a aprovação.";
    } else if (intent === "preview" && body.blueprintId) {
      const preview = generateBlueprintPreview(String(body.blueprintId));
      result = { preview };
      response = "O preview esquemático está pronto. Ele mostra zonas e safe areas; o render de teste valida a mídia real depois da aplicação.";
    } else {
      response = "Entendi a instrução e preservei o contexto. Selecione uma referência, análise ou blueprint e use a ação correspondente; mudanças de pipeline continuam exigindo preview e aprovação.";
    }
    const assistant = addMessage(state.session.id, "assistant", response, intent, result);
    return Response.json({ intent, response: assistant, ...result });
  } catch (error) { return workspaceError(error); }
}

function inferIntent(instruction: string): "analyze" | "blueprint" | "preview" | "compare" | "edit" | "unknown" {
  const text = instruction.toLocaleLowerCase("pt-BR");
  if (/analis|layout|hook|ritmo|legenda/.test(text)) return "analyze";
  if (/blueprint|regra permanente|reutiliz/.test(text)) return "blueprint";
  if (/preview|prévia|visualiz/.test(text)) return "preview";
  if (/compar|padr[oõ]es/.test(text)) return "compare";
  if (/apli|ajust|alter|mudar|editar/.test(text)) return "edit";
  return "unknown";
}
