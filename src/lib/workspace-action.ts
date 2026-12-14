import { z } from "zod";

export const actionSchema = z.object({ date: z.iso.date(), view: z.enum(["month", "week"]) });
export type WorkspaceAction = z.infer<typeof actionSchema>;

export const viewActionSchema = z.object({
  command: z.union([
    z.object({ action: z.literal("theme"), theme: z.enum(["dark", "light", "system"]) }),
    z.object({ action: z.literal("open"), id: z.string().min(1) }),
    z.object({ action: z.literal("select"), id: z.string().min(1).nullable() }),
    z.object({ action: z.literal("today") }),
  ]),
});
