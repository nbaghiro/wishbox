/// <reference lib="dom" />
// The page the browsers and the WebView apps open: it fetches the runner's jobs, traces them and
// posts the results back.

import { traceJobs, type PageJob } from "./jobs.ts";

const jobs = (await (await fetch("/jobs")).json()) as PageJob[];
const run = await traceJobs(jobs, navigator.userAgent);
await fetch("/results", { method: "POST", body: JSON.stringify(run) });
