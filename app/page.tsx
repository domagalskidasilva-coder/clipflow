import { Dashboard } from "@/components/dashboard";
import { listProjects } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function DashboardPage() {
  const projects = listProjects();
  return <Dashboard projects={projects} />;
}
