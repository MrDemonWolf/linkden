import { z } from "zod";

// A page with a strict Content-Security-Policy forbids eval. Left alone, zod tries it once,
// when the first object schema is built, and the browser reports the refusal on every editor
// page. Nothing gets slower where the app runs: Workers and that policy never allowed the
// compiled path. Every file here that builds an object schema must import this, or import a
// file that does.
z.config({ jitless: true });
