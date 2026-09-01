import { useEffect, useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useLocalDevelopmentWorkspace } from "@/contexts/LocalDevelopmentWorkflowContext";

export const MAXIMUM_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_EXAM_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "video/mp4", "video/webm", "video/quicktime"];

export function useExamWorkflow() {
  const { workspace } = useLocalDevelopmentWorkspace();
  const utils = trpc.useUtils();
  const [hasBootstrapped, setHasBootstrapped] = useState(false);
  const access = useMemo(() => workspace ? ({ workflowId: workspace.workflowId, workspaceKey: workspace.workspaceKey }) : null, [workspace]);
  const query = trpc.workflow.get.useQuery(access ?? { workflowId: "missing-workspace", workspaceKey: "missing-workspace-key" }, { enabled: Boolean(access && hasBootstrapped), retry: false });
  const bootstrap = trpc.workflow.bootstrap.useMutation({
    onSuccess: () => {
      setHasBootstrapped(true);
      utils.workflow.get.invalidate();
    },
  });

  useEffect(() => {
    if (!access || !workspace || hasBootstrapped || bootstrap.isPending) return;
    bootstrap.mutate({ ...access, teacherName: workspace.teacherName, teacherEmail: workspace.teacherEmail });
  }, [access, bootstrap, hasBootstrapped, workspace]);

  return {
    ...query,
    access,
    isPreparingWorkspace: Boolean(access) && (!hasBootstrapped || query.isLoading || bootstrap.isPending),
    refresh: () => utils.workflow.get.invalidate(),
  };
}

export async function toDataUrl(file: File) {
  if (!ACCEPTED_EXAM_FILE_TYPES.includes(file.type)) {
    throw new Error("Choose an approved PDF, image, or video file.");
  }
  if (file.size > MAXIMUM_UPLOAD_BYTES) {
    throw new Error("Use a file smaller than 5 MB in local development mode.");
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The selected file could not be read."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
