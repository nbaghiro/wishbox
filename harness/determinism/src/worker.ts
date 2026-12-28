// The Worker the workerd runner bundles. It takes the jobs as a POST body and answers with the
// run. workerd gives a Worker wasm only as compiled modules, which the runner's entry imports and
// `serve` passes to the engine unopened before tracing.

import { provideBuild } from "@wishbox/engine";
import type { PageJob } from "@wishbox/trace-compare";
import { traceJobs } from "./jobs.ts";

type Binding = Parameters<typeof provideBuild>[1];

export async function serve(
    request: Request,
    builds: { readonly sim: Binding; readonly schema: Binding },
): Promise<Response> {
    provideBuild("sim", builds.sim);
    provideBuild("schema", builds.schema);
    const jobs = (await request.json()) as PageJob[];
    return Response.json(await traceJobs(jobs, navigator.userAgent));
}
