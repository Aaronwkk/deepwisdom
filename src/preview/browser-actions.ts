import { z } from "zod";

export const browserActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fill"), label: z.string(), value: z.string(), selector: z.string().max(500).optional() }),
  z.object({
    kind: z.literal("click"),
    name: z.string().default(""),
    role: z.enum(["button", "link", "tab", "checkbox", "radio"]).default("button"),
    selector: z.string().max(500).optional(),
  }).refine((action) => action.name.length > 0 || !!action.selector),
  z.object({ kind: z.literal("select"), label: z.string(), value: z.string(), selector: z.string().max(500).optional() }),
  z.object({ kind: z.literal("expect_text"), text: z.string() }),
  z.object({ kind: z.literal("expect_hidden"), text: z.string().min(1).max(500) }),
  z.object({
    kind: z.literal("expect_text_order"),
    first: z.string().min(1).max(500),
    second: z.string().min(1).max(500),
  }),
]);
export const previewViewportSchema = z.object({
  width: z.number().int().min(320).max(1920),
  height: z.number().int().min(480).max(1440),
});
export type BrowserAction = z.infer<typeof browserActionSchema>;
export type Viewport = z.infer<typeof previewViewportSchema>;
