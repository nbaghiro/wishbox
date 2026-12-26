// The image lane, server side: the providers and their shared request shape.

export type ProviderId = "nb3" | "gpt26";

export interface ImageRequest {
    readonly prompt: string;
    readonly width: number;
    readonly height: number;
}

export interface ImageProvider {
    readonly id: ProviderId;
    generate(request: ImageRequest): Promise<Uint8Array>;
}

export const PROVIDERS: readonly ProviderId[] = ["nb3", "gpt26"];

// The next provider to try after one fails, or undefined when every one has.
export function failover(tried: readonly ProviderId[]): ProviderId | undefined {
    return PROVIDERS.find((p) => !tried.includes(p));
}
