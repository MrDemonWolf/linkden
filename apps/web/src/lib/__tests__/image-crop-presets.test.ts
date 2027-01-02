import { describe, expect, it } from "vitest";
import { CROP_PRESETS } from "../image-crop-presets";

describe("image crop presets", () => {
	it("saves banners at no more than twice the widest cover (672 px)", () => {
		expect(CROP_PRESETS.banner.maxSize).toBeLessThanOrEqual(1344);
	});

	it("frames a banner in about the shape the page draws", () => {
		expect(CROP_PRESETS.banner.aspect).toBe(3);
	});

	it("saves photos for visitors and chats as JPEG", () => {
		expect(CROP_PRESETS.avatar.format).toBe("jpeg");
		expect(CROP_PRESETS.og_image.format).toBe("jpeg");
	});

	it.each(Object.entries(CROP_PRESETS))("describes the size %s is saved at", (_, preset) => {
		const [width, height] = preset.dimensions.match(/\d+/g)!.map(Number);
		expect(width).toBe(preset.maxSize);
		// Open Graph's 1.91:1 is itself rounded: 1200 / 1.91 is 628, shown as 630.
		if (preset.aspect)
			expect(Math.abs(height! - preset.maxSize / preset.aspect)).toBeLessThanOrEqual(2);
	});
});
