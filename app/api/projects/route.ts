import { NextResponse } from "next/server";
import { createProject, listProjects } from "@/lib/store";
import { readJsonBody, RequestBodyError } from "@/lib/http";
import { parseCreateProject, ValidationError } from "@/lib/validation";
import { enqueueProjectJob } from "@/lib/jobs";
import { publicProject } from "@/lib/public-project";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ projects: listProjects().map(publicProject) });
}

export async function POST(request: Request) {
  try {
    const input = parseCreateProject(await readJsonBody(request, 32_000));
    const project = createProject(input);
    if (project.pipelineMode === "real" && project.sourceType === "url") enqueueProjectJob(project.id);
    return NextResponse.json({ project: publicProject(project) }, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof RequestBodyError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Não foi possível criar o projeto." }, { status: 500 });
  }
}
