import { z } from "zod";

export const mediaRoleSchema = z.enum(["question_paper", "answer_submission", "supporting_material"]);
export const mediaKindSchema = z.enum(["pdf", "image", "video"]);
export type MediaKind = z.infer<typeof mediaKindSchema>;

export const mediaDescriptorSchema = z.object({
  originalName: z.string().min(1).max(255),
  mimeType: z.string().min(3).max(120),
  byteSize: z.number().int().positive(),
  role: mediaRoleSchema,
  studentId: z.string().uuid().optional(),
});
export type MediaDescriptor = z.infer<typeof mediaDescriptorSchema>;

const acceptedMedia: Record<MediaKind, readonly string[]> = {
  pdf: ["application/pdf"],
  image: ["image/jpeg", "image/png", "image/webp", "image/heic"],
  video: ["video/mp4", "video/webm", "video/quicktime"],
};
const sizeLimit: Record<MediaKind, number> = { pdf: 50 * 1024 * 1024, image: 20 * 1024 * 1024, video: 100 * 1024 * 1024 };

export function classifyMedia(mimeType: string): MediaKind | null {
  return (Object.keys(acceptedMedia) as MediaKind[]).find(kind => acceptedMedia[kind].includes(mimeType)) ?? null;
}

export function validateMediaDescriptor(input: MediaDescriptor) {
  const descriptor = mediaDescriptorSchema.parse(input);
  const kind = classifyMedia(descriptor.mimeType);
  if (!kind) throw new Error("Use an approved PDF, image, or video format.");
  if (descriptor.byteSize > sizeLimit[kind]) throw new Error(`${kind.toUpperCase()} files must be ${Math.floor(sizeLimit[kind] / 1024 / 1024)} MB or smaller.`);
  if (descriptor.role === "answer_submission" && !descriptor.studentId) throw new Error("An answer submission must belong to a student.");
  return { ...descriptor, kind, maximumBytes: sizeLimit[kind] };
}

export function privateMediaPath(ownerId: string, assessmentId: string, mediaId: string, originalName: string) {
  const safeName = originalName.replace(/[^A-Za-z0-9._-]/g, "-").replace(/-+/g, "-");
  return `teachers/${ownerId}/assessments/${assessmentId}/${mediaId}-${safeName}`;
}
