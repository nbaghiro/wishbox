// The client and server contract: what crosses HTTP and SSE, and validators for each shape.

export interface ApiError {
    readonly code: string;
    readonly message: string;
}

export interface Turn {
    readonly id: string;
    readonly gameId: string;
    readonly text: string;
}

export type TurnEvent =
    | { readonly kind: "started"; readonly turnId: string }
    | { readonly kind: "finished"; readonly turnId: string }
    | { readonly kind: "failed"; readonly turnId: string; readonly error: ApiError };

export interface VersionUpload {
    readonly gameId: string;
    readonly recipe: unknown;
}

export interface ShareRequest {
    readonly gameId: string;
    readonly version: number;
}

// POST /api/review: a recipe and seed in, the verdict's claim classes out (spec/abi-v1.md 12.4).
export interface ReviewRequest {
    readonly recipe: unknown;
    readonly seed: string;
}

export interface ReviewResponse {
    readonly claims: readonly number[];
}

// Claim classes (spec/abi-v1.md 12.4).
export const ClaimClass = { Proved: 1, Unknown: 6 } as const;

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isApiError(value: unknown): value is ApiError {
    return (
        record(value) && typeof value["code"] === "string" && typeof value["message"] === "string"
    );
}

export function isTurn(value: unknown): value is Turn {
    return (
        record(value) &&
        typeof value["id"] === "string" &&
        typeof value["gameId"] === "string" &&
        typeof value["text"] === "string"
    );
}

export function isReviewRequest(value: unknown): value is ReviewRequest {
    return (
        record(value) &&
        record(value["recipe"]) &&
        typeof value["seed"] === "string" &&
        /^[0-9]{1,20}$/.test(value["seed"])
    );
}

export function isReviewResponse(value: unknown): value is ReviewResponse {
    return (
        record(value) &&
        Array.isArray(value["claims"]) &&
        value["claims"].every((c: unknown) => typeof c === "number")
    );
}
