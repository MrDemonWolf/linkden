import { z } from "zod";
import { hexColorSchema } from "./blocks";

/** The `theme` setting's shape: checked when it is saved, read by public.getPage and publishing. */
export const publicThemeSchema = z
	.object({
		preset: z.string().max(100).optional(),
		customColors: z
			.object({
				primary: hexColorSchema.optional(),
				secondary: hexColorSchema.optional(),
				accent: hexColorSchema.optional(),
				background: hexColorSchema.optional(),
			})
			.strict()
			.optional(),
	})
	.strict();
