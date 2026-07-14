import { readJsonBody, RequestBodyError } from "@/lib/http";
import { analyzeReference } from "@/lib/workspace/analysis";
import { generateBlueprint, generateBlueprintPreview } from "@/lib/workspace/blueprints";
import { authorizeBridgeRequest, bridgeCorsHeaders, bridgeFailureHeaders, bridgeOptionsResponse, BridgeRequestError } from "@/lib/workspace/bridge";
import { createReferenceFromCapture, createTask, ensureWorkspaceSession, findTask } from "@/lib/workspace/store";
import { parseBrowserCapture, WorkspaceValidationError } from "@/lib/workspace/validation";
import { enqueueReferenceAnalysisJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) { return bridgeOptionsResponse(request); }

export async function POST(request: Request) {
  let origin = request.headers.get("origin") ?? "";
  try {
    origin = authorizeBridgeRequest(request, { rateLimit: 30 }).origin;
    const input = parseBrowserCapture(await readJsonBody(request, 24 * 1024 * 1024));
    const created = createReferenceFromCapture(input);
    let analysis;
    let blueprint;
    let preview;
    let deepAnalysisQueued = false;
    if (input.desiredAction !== "save_reference") analysis = analyzeReference(created.reference.id);
    if (input.desiredAction === "create_blueprint" && analysis) {
      blueprint = generateBlueprint(analysis.id);
      preview = generateBlueprintPreview(blueprint.id);
    }
    if (!created.duplicate && input.captureType === "video" && input.desiredAction !== "save_reference" && input.rightsConfirmed) {
      enqueueReferenceAnalysisJob(input.projectId, created.reference.id);
      const existingTask = findTask("DEEP_REFERENCE_ANALYSIS", created.reference.id);
      if (!existingTask || !["QUEUED", "RUNNING"].includes(existingTask.status)) {
        const session = ensureWorkspaceSession(input.projectId);
        createTask(input.projectId, session.id, "DEEP_REFERENCE_ANALYSIS", created.reference.id, { status: "QUEUED", progress: 0, stage: "Aguardando worker multimodal" });
      }
      deepAnalysisQueued = true;
    }
    return Response.json({ accepted: true, duplicate: created.duplicate, deepAnalysisQueued, reference: created.reference, analysis, blueprint, preview, workspaceUrl: `${new URL(request.url).origin}/workspace?projectId=${encodeURIComponent(input.projectId)}&referenceId=${encodeURIComponent(created.reference.id)}` }, { status: created.duplicate ? 200 : 201, headers: bridgeCorsHeaders(origin) });
  } catch (error) {
    const status = error instanceof BridgeRequestError ? error.status : error instanceof WorkspaceValidationError || error instanceof RequestBodyError ? (error instanceof RequestBodyError ? error.status : 400) : 500;
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível receber a captura." }, { status, headers: bridgeFailureHeaders(origin) });
  }
}
