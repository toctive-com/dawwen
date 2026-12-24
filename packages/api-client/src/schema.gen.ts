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
    "/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** End the sessions of this device */
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/magic-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Email a sign-in link and code
         * @description The answer is the same whether or not the email has an account; an unknown one gets no mail unless the sign-up mode lets it in. Limits: 5 an hour per email, 20 an hour per address.
         */
        post: operations["requestMagicLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/magic-link/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sign in with the link (after a tap) or with the code
         * @description Nothing happens on GET: only this POST uses up the link, so a mail scanner cannot. A code needs the nonce of its request; 5 wrong codes use up the row, and 20 failures in 24 hours lock code entry for 24 hours. Every refusal is 401 E_UNAUTHENTICATED.
         */
        post: operations["verifyMagicLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/new-device/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The one tap of a new-device alert: sign that device out and disable it
         * @description Needs no session and no step-up: the signed token of the alert is the permission. Invalid or expired: 401 E_UNAUTHENTICATED.
         */
        post: operations["revokeNewDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * New tokens for a refresh token, which is used up
         * @description A token used twice outside the 30-second grace ends every session of its device: 401 E_SESSION_REVOKED with wipe=false.
         */
        post: operations["refreshSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Who this access token belongs to */
        get: operations["getSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/step-up/email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Email a code that proves Level 1 on this web or desktop device
         * @description Refused (403 E_FORBIDDEN) on iOS and Android, whose proof is the device-bound biometric. A new request ends the previous code.
         */
        post: operations["requestStepUpCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/step-up/email/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Prove Level 1 with the emailed code
         * @description Right: this device may make Level 1 changes for 5 minutes. Wrong: 400 E_INVALID_REQUEST with fields ["code"]; 5 wrong codes use it up. Never enough for Level 2.
         */
        post: operations["verifyStepUpCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/devices/current": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Change what the server keeps about the signed-in device
         * @description The language that the server uses for what it sends to this device. The app also writes `user_settings.locale`, which the other devices follow.
         */
        patch: operations["updateCurrentDevice"];
        trace?: never;
    };
    "/v1/sync/token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A token for the PowerSync stream (02-architecture §3.3, §4.2)
         * @description Valid 10 minutes, only for PowerSync (`aud=powersync`): every API route refuses it. Ask again before it expires.
         */
        get: operations["getSyncToken"];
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
        DeviceChange: {
            /**
             * @description The language of the app on this device
             * @enum {string}
             */
            locale: "ar" | "en";
        };
        DeviceInput: {
            app_version?: string;
            /** @enum {string} */
            form_factor: "phone" | "tablet" | "desktop" | "watch" | "web";
            /**
             * Format: uuid
             * @description The device id of an earlier sign-in on this device
             */
            id?: string;
            /** @enum {string} */
            locale: "ar" | "en";
            /** @enum {string} */
            platform: "ios" | "android" | "web" | "macos" | "windows" | "linux" | "watchos" | "wearos";
        };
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
        MagicLinkRequest: {
            email: string;
            /** @description An invite for this email, when sign-up needs one. Ignored for an existing account. */
            invite?: string;
            /**
             * @description Language of the mail to an email that has no account yet. Default: ar.
             * @enum {string}
             */
            locale?: "ar" | "en";
        };
        MagicLinkSent_Output: {
            /** @description Native and desktop apps keep it in memory and send it with the code or with the link opened on this device. The web app gets the cookie `__Host-dawwen_nonce` instead. */
            nonce?: string;
        };
        MagicLinkVerify: {
            code?: string;
            device: components["schemas"]["DeviceInput"];
            email?: string;
            /** @description From the request, when this is the device that asked */
            nonce?: string;
            /**
             * Format: uuid
             * @description Only when the email has an account in several tenants
             */
            tenant_id?: string;
            /** @description From `#t=` of the link. Or send `email` and `code`. */
            token?: string;
        };
        NewDeviceRevoke: {
            /** @description From the deep link of the new-device alert */
            token: string;
        };
        Problem: {
            /** @enum {string} */
            code: "E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE";
            /** @description The parts of the request that are not valid, such as `patch.locale` */
            fields?: string[];
            /** @description Finds the request in our logs */
            request_id?: string;
            status: number;
            /** @description Only with E_STEP_UP_REQUIRED: the level to prove and the ways this device can prove it now. Empty methods: none yet (Level 2 needs a passkey or a second signed-in device) */
            step_up?: {
                level: 1 | 2;
                methods: ("passkey" | "biometric" | "email_code" | "push_approve")[];
            };
            /** @description The name of the HTTP status */
            title: string;
            /** @constant */
            type: "about:blank";
            /** @description Only with E_SESSION_REVOKED: true when the owner revoked this device, so the app deletes its local data; false when it only has to sign in again */
            wipe?: boolean;
        };
        RefreshRequest: {
            /** @description Native and desktop apps. The web app sends the cookie instead. */
            refresh_token?: string;
        };
        Session_Output: {
            /** @description JWT with aud=api, sent as `Authorization: Bearer` */
            access_token: string;
            /**
             * Format: uuid
             * @description Send it at the next sign-in on this device
             */
            device_id: string;
            /** @description Seconds until the access token expires */
            expires_in: number;
            /** @description Absent for the web app, which gets it as the cookie `__Host-dawwen_rt` */
            refresh_token?: string;
            /** Format: uuid */
            tenant_id: string;
            /** Format: uuid */
            user_id: string;
        };
        StepUpCode: {
            code: string;
        };
        StepUpProof_Output: {
            /**
             * Format: date-time
             * @description Until then this device may make changes of this level
             */
            expires_at: string;
            level: 1 | 2;
        };
        SyncToken_Output: {
            /**
             * Format: date-time
             * @description When PowerSync stops accepting it
             */
            expires_at: string;
            /** @description A JWT for PowerSync alone (`aud=powersync`) */
            token: string;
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
        WhoAmI_Output: {
            /** Format: uuid */
            device_id: string;
            /** Format: uuid */
            tenant_id: string;
            /** Format: uuid */
            user_id: string;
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
    logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefreshRequest"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    requestMagicLink: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MagicLinkRequest"];
            };
        };
        responses: {
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MagicLinkSent_Output"];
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
    verifyMagicLink: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MagicLinkVerify"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session_Output"];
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
    revokeNewDevice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NewDeviceRevoke"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    refreshSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RefreshRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session_Output"];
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
    getSession: {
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
                    "application/json": components["schemas"]["WhoAmI_Output"];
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
    requestStepUpCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    verifyStepUpCode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StepUpCode"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StepUpProof_Output"];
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
    updateCurrentDevice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeviceChange"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    getSyncToken: {
        parameters: {
            query?: never;
            header: {
                /** @description The build that asks, such as `ios-42` */
                "X-Dawwen-Build": string;
            };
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
                    "application/json": components["schemas"]["SyncToken_Output"];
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
