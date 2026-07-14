import { NextResponse } from "next/server";
import { deleteProject, getProject, updateProject } from "@/lib/store";
import { cancelProjectJobs, enqueueProjectJob } from "@/lib/jobs";
import { removeProjectMedia } from "@/lib/artifacts";
import { publicProject } from "@/lib/public-project";
import { removeWorkspaceProjectFiles } from "@/lib/workspace/files";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  const project = getProject(projectId);
  if (!project) return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
  return NextResponse.json({ project: publicProject(project) });
}

export async function DELETE(_request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  cancelProjectJobs(projectId);
  if (!deleteProject(projectId)) {
    return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
  }
  removeProjectMedia(projectId);
  removeWorkspaceProjectFiles(projectId);
  return new NextResponse(null, { status: 204 });
}

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== requestUrl.host) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  if (!origin && !["127.0.0.1", "localhost", "[::1]"].includes(requestUrl.hostname)) return NextResponse.json({ error: "Origem obrigatória." }, { status: 403 });
  const { projectId } = await context.params;
  const project = getProject(projectId);
  if (!project) return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
  if (project.pipelineMode !== "real" || !project.sourceReady) return NextResponse.json({ error: "Este projeto ainda não pode ser reprocessado." }, { status: 409 });
  const updated = updateProject(projectId, { status: "QUEUED", progress: 5, currentStage: "Reprocessamento enfileirado", failureReason: undefined, clips: [] });
  enqueueProjectJob(projectId);
  return NextResponse.json({ project: updated ? publicProject(updated) : updated }, { status: 202 });
}
