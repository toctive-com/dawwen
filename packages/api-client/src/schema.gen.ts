// SPDX-License-Identifier: AGPL-3.0-only
// Generated from openapi.json by `pnpm api-client`. Do not edit.
export interface paths {
    "/.well-known/jwks.json": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public keys of access and sync tokens */
        get: operations["getJwks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/healthz": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Liveness probe */
        get: operations["getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        Health_Output: {
            /** @constant */
            status: "ok";
        };
        Jwks_Output: {
            keys: {
                /** @constant */
                alg: "RS256";
                e: string;
                kid: string;
                /** @constant */
                kty: "RSA";
                n: string;
                /** @constant */
                use: "sig";
            }[];
        };
        Problem: {
            /** @enum {string} */
            code: "E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE";
            /** @description The parts of the request that are not valid, such as `patch.locale` */
            fields?: string[];
            /** @description Finds the request in our logs */
            request_id?: string;
            status: number;
            /** @description The name of the HTTP status */
            title: string;
            /** @constant */
            type: "about:blank";
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getJwks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Jwks_Output"];
                };
            };
            /** @description Refused or failed */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health_Output"];
                };
            };
            /** @description Refused or failed */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
}
