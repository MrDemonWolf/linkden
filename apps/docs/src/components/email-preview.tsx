"use client";

import { ContactNotification } from "@linkden/email";
import { render } from "@react-email/render";
import { createElement, useEffect, useId, useState } from "react";

const defaultData = {
	name: "Jane Smith",
	email: "jane@example.com",
	message:
		"Hi! I love your work and would like to discuss a potential collaboration. Let me know if you're available for a quick chat this week.",
	whereMet: "Conference",
	blockTitle: "Let's connect",
};

function Field({
	label,
	value,
	onChange,
	placeholder,
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
	placeholder?: string;
}) {
	const id = useId();
	return (
		<div>
			<label htmlFor={id} className="block text-sm font-medium text-fd-foreground mb-1.5">
				{label}
			</label>
			<input
				id={id}
				type="text"
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				className="w-full rounded-lg border border-(--ld-control-edge) bg-fd-background px-3 py-2 text-sm text-fd-foreground placeholder:text-fd-muted-foreground pointer-coarse:min-h-11"
			/>
		</div>
	);
}

/** Makes the frame as tall as the email, and keeps it so while the text or the width changes. */
function fitFrame(frame: HTMLIFrameElement) {
	const body = frame.contentDocument?.body;
	if (!body) return;
	new ResizeObserver(() => {
		frame.style.height = `${body.offsetHeight}px`;
	}).observe(body);
}

export function EmailPreview() {
	const [data, setData] = useState(defaultData);
	const [html, setHtml] = useState("");
	const messageId = useId();

	useEffect(() => {
		let cancelled = false;

		async function renderTemplate() {
			try {
				const element = createElement(ContactNotification, {
					name: data.name,
					email: data.email,
					message: data.message,
					siteUrl: "https://links.example.com",
					whereMet: data.whereMet || undefined,
					blockTitle: data.blockTitle || undefined,
				});
				const result = await render(element);
				if (!cancelled) setHtml(result);
			} catch {
				if (!cancelled) setHtml("<p>Error rendering template</p>");
			}
		}

		renderTemplate();
		return () => {
			cancelled = true;
		};
	}, [data]);

	return (
		<div className="not-prose mt-6">
			<noscript>
				<p className="text-sm text-fd-muted-foreground">This preview needs JavaScript.</p>
			</noscript>
			<div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5" data-ld-needs-js="">
				{/* Fields Panel */}
				<div className="space-y-4 rounded-xl border border-fd-border bg-fd-card p-5">
					<p className="text-sm font-semibold text-fd-foreground">Sample message</p>

					<Field label="Name" value={data.name} onChange={(v) => setData({ ...data, name: v })} />
					<Field
						label="Email"
						value={data.email}
						onChange={(v) => setData({ ...data, email: v })}
					/>
					<Field
						label="Where you met"
						value={data.whereMet}
						onChange={(v) => setData({ ...data, whereMet: v })}
						placeholder="Optional"
					/>
					<Field
						label="Form title"
						value={data.blockTitle}
						onChange={(v) => setData({ ...data, blockTitle: v })}
						placeholder="Optional"
					/>
					<div>
						<label
							htmlFor={messageId}
							className="block text-sm font-medium text-fd-foreground mb-1.5"
						>
							Message
						</label>
						<textarea
							id={messageId}
							value={data.message}
							onChange={(e) => setData({ ...data, message: e.target.value })}
							rows={4}
							className="w-full rounded-lg border border-(--ld-control-edge) bg-fd-background px-3 py-2 text-sm text-fd-foreground placeholder:text-fd-muted-foreground pointer-coarse:min-h-11 resize-none"
						/>
					</div>
				</div>

				{/* Preview Panel */}
				<div className="rounded-xl border border-fd-border bg-fd-card overflow-hidden">
					<div className="border-b border-fd-border px-4 py-2.5 text-sm font-semibold text-fd-foreground">
						Preview
					</div>
					{html ? (
						<iframe
							srcDoc={html}
							title="Email preview"
							className="w-full border-0"
							style={{ height: "650px" }}
							onLoad={(event) => fitFrame(event.currentTarget)}
							sandbox="allow-same-origin"
						/>
					) : (
						<div
							className="flex items-center justify-center text-fd-muted-foreground text-sm"
							style={{ height: "650px" }}
						>
							Loading preview…
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
