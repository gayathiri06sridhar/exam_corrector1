import { Orbit } from "lucide-react";

export function WorkflowLoading({ label = "Preparing assessment workspace" }: { label?: string }) {
  return (
    <div className="workflow-loading" role="status">
      <Orbit className="animate-spin" size={24} />
      <span>{label}</span>
    </div>
  );
}
