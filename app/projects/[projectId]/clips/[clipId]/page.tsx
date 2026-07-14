import { ClipEditor } from "@/components/clip-editor";

export default async function ClipEditorPage({ params }: { params: Promise<{ projectId: string; clipId: string }> }) {
  const { projectId, clipId } = await params;
  return <ClipEditor projectId={projectId} clipId={clipId} />;
}
