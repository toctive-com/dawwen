// SPDX-License-Identifier: AGPL-3.0-only
// Generated from openapi.json by `pnpm api-client`. Do not edit.
export interface paths {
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
    "/v1/sync/upload": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Run the commands that a device made offline (02-architecture §3.4)
         * @description One outcome per command, in order. A refused command is an outcome, not an error. Sending the same batch again is safe.
         */
        post: operations["uploadCommands"];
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
        Upload: {
            commands: {
                args: unknown;
                build_id: string;
                client_seq: number;
                /** Format: uuid */
                device_id: string;
                /** Format: uuid */
                id: string;
                /** Format: date-time */
                issued_at: string;
                name: string;
                v: number;
            }[];
            /** Format: date-time */
            sent_at: string;
        };
        UploadOutcomes_Output: {
            outcomes: {
                error_code: ("E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE") | null;
                /** Format: uuid */
                id: string;
                id_remap: {
                    [key: string]: string;
                } | null;
                root_command_id: string | null;
                root_error_code: ("E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE") | null;
                /** @enum {string} */
                status: "applied" | "reconciled" | "rejected";
            }[];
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
    uploadCommands: {
        parameters: {
            query?: never;
            header: {
                /** @description The build that sends, such as `ios-42` */
                "X-Dawwen-Build": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Upload"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UploadOutcomes_Output"];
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
