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
    "/v1/ai/config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Every task with its chain, the layer of each part, model problems and eval scores */
        get: operations["getAiConfig"];
        /**
         * Replace the tenant's models for one task, or reset it to the default
         * @description Every model must be in the catalog, not ended, and able to do the task: else 422 E_MODEL_UNAVAILABLE or E_MODEL_CAPABILITY with the fields. A model without an eval result for the task needs `confirm_unevaluated`: else 409 E_MODEL_UNEVALUATED. The change is written to the history with source `ui`.
         */
        put: operations["putAiConfig"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/models": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The model catalog, filtered by capability, for the model picker
         * @description Models that have ended or are missing from OpenRouter are left out. With `task`, only models the task can use, each with its last eval score for the task. 403 E_FORBIDDEN for a member.
         */
        get: operations["listAiModels"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/samples": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The stored synthetic samples that "Try this model" runs a task on
         * @description Made-up notes, never data of the tenant. Empty for a task that cannot be tried yet.
         */
        get: operations["listAiSamples"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/speech-providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Every direct speech provider: on or off, its region, and whether a key is stored */
        get: operations["listSpeechProviders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/speech-providers/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Turn a provider on or off, and set the region of Azure
         * @description A region for another provider is 422 E_INVALID_REQUEST. Written to the history and the security trail.
         */
        put: operations["putSpeechProvider"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/speech-providers/{provider}/key": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Store or replace the key of a provider (write-only)
         * @description Stored encrypted in `tenant_secrets` and never returned: the answer says only that a key is set, and when. 503 E_UNAVAILABLE while the server has no master key.
         */
        put: operations["putSpeechProviderKey"];
        post?: never;
        /** Delete the key of a provider */
        delete: operations["deleteSpeechProviderKey"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/speech-providers/{provider}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Test the connection: the provider reads a 3-second Arabic sentence aloud and transcribes it back
         * @description A refusal of the provider is an answer with `ok: false` and a reason, not an error. Without a key (or the region of Azure): 422 E_INVALID_REQUEST. 503 E_UNAVAILABLE while the server has no master key.
         */
        post: operations["testSpeechProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ai/try": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Run a task on a stored sample with the current main model and with another, side by side
         * @description Each run pins one model by a per-request override (`override_source='settings_try'`) and keeps the tenant's parameters; the answers come with cost and latency, and a model that fails is a run with `error_code`. The model must be in the catalog and able to do the task (422 E_MODEL_UNAVAILABLE, E_MODEL_CAPABILITY); it need not be evaluated. 409 E_BUDGET_CAPPED once the month's AI cap is reached; 503 E_UNAVAILABLE while the server has no AI key.
         */
        post: operations["tryAiModel"];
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
    "/v1/auth/passkey/authenticate/options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A challenge for signing in with a passkey
         * @description No email needed: the passkey names its account. 20 a minute per address.
         */
        post: operations["passkeySignInOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/passkey/authenticate/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sign in with a passkey
         * @description Creates a session like the magic link (auth.sign_in with method passkey). Every refusal is 401 E_UNAUTHENTICATED. The web app (X-Dawwen-Client: web) gets the refresh token as the cookie.
         */
        post: operations["passkeySignIn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/passkey/register/options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start adding a passkey to this account
         * @description Needs the step-up of "adding a passkey" (403 E_STEP_UP_REQUIRED): Level 1 for the first passkey, Level 2 once the account has one. The challenge works once, for 5 minutes, on this device.
         */
        post: operations["passkeyRegisterOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/passkey/register/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Keep the passkey the browser made
         * @description Writes auth.passkey_registered and sends the out-of-band notice of a covered change. A credential that does not answer its challenge: 400 E_INVALID_REQUEST with fields ["credential"].
         */
        post: operations["passkeyRegisterVerify"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/passkeys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The user's passkeys */
        get: operations["listPasskeys"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/passkeys/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove a passkey
         * @description Level 2: otherwise a mailbox takeover could remove the passkeys and then pass every adaptive step-up with an email code. Not this user’s: 404 E_NOT_FOUND.
         */
        delete: operations["removePasskey"];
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
    "/v1/auth/step-up/passkey/options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A challenge for proving presence with one of the user's passkeys
         * @description 403 E_FORBIDDEN when the account has no passkey.
         */
        post: operations["passkeyStepUpOptions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/step-up/passkey/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Prove Level 2 with a passkey
         * @description Right: this device may make Level 1 and Level 2 changes for 5 minutes. Wrong: 400 E_INVALID_REQUEST with fields ["credential"].
         */
        post: operations["passkeyStepUp"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/devices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The user's signed-in devices and capture credentials (F0.4 devices screen)
         * @description Most recently seen first. `is_current` marks the device that asks.
         */
        get: operations["listDevices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/devices/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Revoke a device: it is signed out and deletes its local data
         * @description Ends its sessions, disables it and its push. Its next request answers 401 E_SESSION_REVOKED with wipe=true, and `/v1/sync/token` refuses it. The device that asks signs out instead: 400 E_INVALID_REQUEST with fields ["id"]. Not this user’s: 404 E_NOT_FOUND. A second revoke changes nothing.
         */
        delete: operations["revokeDevice"];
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
    "/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Find items by keywords, in Arabic, English or Franco
         * @description Every word is found by its folded form, its stem or its sound key (SPIKE-08), so spelling, other forms and Franco find the same items. First the items with all words, then those whose title has all words nearly, then those with any word, until `limit`. The later stages stop at a time limit: then `complete` is false. Deleted items are left out; nothing of another tenant is ever found.
         */
        get: operations["search"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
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
        AiConfig_Output: {
            tasks: components["schemas"]["AiTaskConfig_Output"][];
        };
        AiEvalScore_Output: {
            /** Format: date */
            evaluated_at: string;
            floors_met: boolean;
            /** @description Composite score, 0 to 100 (03-ai §6.4) */
            score: number;
        };
        AiModel_Output: {
            capabilities: ("tools" | "structured" | "audio_in" | "image_in" | "audio_out" | "embeddings" | "long_ctx" | "temperature")[];
            context_length: number | null;
            /** @description Only with `task`: the last eval result for that task; null when never evaluated */
            eval_score: components["schemas"]["AiEvalScore_Output"] | null;
            expires_on: string | null;
            has_batch: boolean;
            /** @description At least one provider keeps nothing at all (03-ai §7.5) */
            has_zdr: boolean;
            /** @enum {string} */
            kind: "chat" | "embedding" | "transcription" | "speech";
            model_id: string;
            /** @description As OpenRouter gives it: USD per token as text. A speech model's unit differs per model. */
            price: {
                [key: string]: unknown;
            };
            reasoning: {
                efforts: string[] | null;
                mandatory: boolean;
            } | null;
        };
        AiModelList_Output: {
            models: components["schemas"]["AiModel_Output"][];
        };
        AiModelState_Output: {
            /** @description Null: not evaluated for this task */
            eval_score: components["schemas"]["AiEvalScore_Output"] | null;
            model_id: string;
            /** @description Why the task cannot use it now, so it is skipped at run time; null when it can */
            problem: ("unknown_model" | "model_gone" | "missing_capability" | "provider_not_set_up" | "only_for_speech") | null;
        };
        AiParams_Output: {
            max_tokens?: number;
            /** @enum {string} */
            reasoning: "off" | "minimal" | "low" | "medium" | "high";
            temperature?: number;
        };
        AiSample_Output: {
            id: string;
            /** @enum {string} */
            source: "voice" | "typed";
            /** @description The made-up note, as the owner sees it */
            text: string;
        };
        AiSampleList_Output: {
            /** @description Empty for a task that cannot be tried yet (its prompt does not exist) */
            samples: components["schemas"]["AiSample_Output"][];
        };
        AiTaskConfig_Output: {
            budget_fallback: {
                /**
                 * @description The layer that set this part: code default, server environment or this tenant
                 * @enum {string}
                 */
                layer: "default" | "env" | "tenant";
                /** @description Null when it is no model */
                model: components["schemas"]["AiModelState_Output"] | null;
                without_model: ("greedy" | "template" | "pause") | null;
            };
            defaults: {
                budget_fallback: string;
                fallbacks: string[];
                params: components["schemas"]["AiParams_Output"];
                primary: string;
            };
            fallbacks: {
                /**
                 * @description The layer that set this part: code default, server environment or this tenant
                 * @enum {string}
                 */
                layer: "default" | "env" | "tenant";
                models: components["schemas"]["AiModelState_Output"][];
            };
            /** @enum {string} */
            latency: "L0" | "L1" | "L2" | "L3";
            /** @description Upper limit of `params.max_tokens` */
            max_output_tokens: number;
            /** @description The tenant changed something; "Reset to default" clears it */
            overridden: boolean;
            params: {
                /**
                 * @description The layer that set this part: code default, server environment or this tenant
                 * @enum {string}
                 */
                layer: "default" | "env" | "tenant";
                value: components["schemas"]["AiParams_Output"];
            };
            primary: {
                /**
                 * @description The layer that set this part: code default, server environment or this tenant
                 * @enum {string}
                 */
                layer: "default" | "env" | "tenant";
                model: components["schemas"]["AiModelState_Output"];
            };
            problems: {
                /** @enum {string} */
                kind: "model_skipped" | "default_chain_used" | "default_chain_unchecked";
                model?: string;
                reason?: string;
            }[];
            /** @description Read-only */
            prompt_version: string;
            requires: ("tools" | "structured" | "audio_in" | "image_in" | "audio_out" | "embeddings" | "long_ctx" | "temperature")[];
            /** @description What a call of this task runs with now */
            resolved: {
                budget_fallback: string;
                config_hash: string;
                enabled: boolean;
                max_cost_usd: number;
                models: string[];
                params: components["schemas"]["AiParams_Output"];
            };
            /**
             * @description Such as `extract.items` (03-ai §1.2)
             * @enum {string}
             */
            task_key: "stt.transcribe" | "stt.utterance" | "stt.diarize" | "text.cleanup" | "extract.items" | "extract.datetime" | "route.workspace" | "intent.whatsapp" | "parse.email" | "extract.image" | "agent.chat" | "agent.chat.deep" | "agent.tool_use" | "facts.sensitivity" | "search.rewrite" | "nudge.compose" | "agent.summarize" | "plan.daily" | "brief.morning.script" | "tts.speak" | "close.day" | "review.weekly" | "review.season" | "goal.match" | "letter.monthly" | "summarize.meeting" | "goal.breakdown" | "detect.conflicts" | "pulse.business" | "wrapped.yearly";
        };
        /** @description Replaces the tenant's layer for one task: a missing or null field takes the default again. With only `task_key`, it is "Reset to default". */
        AiTaskConfigChange: {
            /** @description A model, or `greedy`, `template` or `pause` (03-ai §1.2) */
            budget_fallback?: (("greedy" | "template" | "pause") | string) | null;
            /**
             * @description The owner confirmed a model that has no eval result for this task (F0.9 AC 3)
             * @default false
             */
            confirm_unevaluated: boolean;
            /** @description At most three, in order */
            fallbacks?: string[] | null;
            params?: {
                max_tokens?: number;
                /** @enum {string} */
                reasoning?: "off" | "minimal" | "low" | "medium" | "high";
                temperature?: number;
            } | null;
            primary?: string | null;
            /**
             * @description Such as `extract.items` (03-ai §1.2)
             * @enum {string}
             */
            task_key: "stt.transcribe" | "stt.utterance" | "stt.diarize" | "text.cleanup" | "extract.items" | "extract.datetime" | "route.workspace" | "intent.whatsapp" | "parse.email" | "extract.image" | "agent.chat" | "agent.chat.deep" | "agent.tool_use" | "facts.sensitivity" | "search.rewrite" | "nudge.compose" | "agent.summarize" | "plan.daily" | "brief.morning.script" | "tts.speak" | "close.day" | "review.weekly" | "review.season" | "goal.match" | "letter.monthly" | "summarize.meeting" | "goal.breakdown" | "detect.conflicts" | "pulse.business" | "wrapped.yearly";
        };
        AiTryRequest: {
            /** @description The model to try; it need not be evaluated */
            model: string;
            sample_id: string;
            /**
             * @description Such as `extract.items` (03-ai §1.2)
             * @enum {string}
             */
            task_key: "stt.transcribe" | "stt.utterance" | "stt.diarize" | "text.cleanup" | "extract.items" | "extract.datetime" | "route.workspace" | "intent.whatsapp" | "parse.email" | "extract.image" | "agent.chat" | "agent.chat.deep" | "agent.tool_use" | "facts.sensitivity" | "search.rewrite" | "nudge.compose" | "agent.summarize" | "plan.daily" | "brief.morning.script" | "tts.speak" | "close.day" | "review.weekly" | "review.season" | "goal.match" | "letter.monthly" | "summarize.meeting" | "goal.breakdown" | "detect.conflicts" | "pulse.business" | "wrapped.yearly";
        };
        AiTryResult_Output: {
            /** @description The tenant's current main model, with the tenant's parameters */
            current: components["schemas"]["AiTryRun_Output"];
            sample_id: string;
            /**
             * @description Such as `extract.items` (03-ai §1.2)
             * @enum {string}
             */
            task_key: "stt.transcribe" | "stt.utterance" | "stt.diarize" | "text.cleanup" | "extract.items" | "extract.datetime" | "route.workspace" | "intent.whatsapp" | "parse.email" | "extract.image" | "agent.chat" | "agent.chat.deep" | "agent.tool_use" | "facts.sensitivity" | "search.rewrite" | "nudge.compose" | "agent.summarize" | "plan.daily" | "brief.morning.script" | "tts.speak" | "close.day" | "review.weekly" | "review.season" | "goal.match" | "letter.monthly" | "summarize.meeting" | "goal.breakdown" | "detect.conflicts" | "pulse.business" | "wrapped.yearly";
            /** @description The model to try, with the same parameters */
            tried: components["schemas"]["AiTryRun_Output"];
        };
        AiTryRun_Output: {
            cost_source: ("provider_reported" | "estimated") | null;
            /** @description What every request of the run cost, repairs and retries included, whether it answered or not */
            cost_usd: number | null;
            /** @description Such as `E_AI_TIMEOUT` or `E_AI_BAD_ANSWER` when it failed */
            error_code: string | null;
            input_tokens: number | null;
            latency_ms: number;
            /** @description The same requests at the catalog's list price without the cached-input discount, to compare two models fairly */
            list_cost_usd: number | null;
            model: string;
            /** @description The task's structured answer; null when it failed */
            output: unknown;
            output_tokens: number | null;
            /** @description More than one after a repair or a retry */
            requests: number;
            served_model: string | null;
            /** @enum {string} */
            status: "done" | "failed";
            /** @description One line for the owner: the clean text, or the workspace and the reason */
            text: string | null;
        };
        Device_Output: {
            app_version: string | null;
            capture_kind: ("watch" | "share") | null;
            /** Format: date-time */
            created_at: string;
            /** @enum {string} */
            form_factor: "phone" | "tablet" | "desktop" | "watch" | "web";
            /** Format: uuid */
            id: string;
            /** @description The device that asks */
            is_current: boolean;
            last_seen_at: string | null;
            /** @enum {string} */
            platform: "ios" | "android" | "web" | "macos" | "windows" | "linux" | "watchos" | "wearos";
            /** @description Until then this device cannot export or delete the account (D-109) */
            restricted_until: string | null;
            /**
             * @description `full`: a signed-in app; `capture`: a watch or share credential
             * @enum {string}
             */
            scope: "full" | "capture";
            /** @description False for an app without a live session (expired, reused or logged out), listed for 180 days after it was last seen because it may still hold local data. Removing it still works */
            signed_in: boolean;
        };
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
        DeviceList_Output: {
            devices: components["schemas"]["Device_Output"][];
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
        Passkey_Output: {
            /** Format: date-time */
            created_at: string;
            /** Format: uuid */
            id: string;
            last_used_at: string | null;
            name: string | null;
        };
        PasskeyAssertion: {
            credential: components["schemas"]["PasskeyAuthenticationResponse"];
        };
        PasskeyAuthenticationResponse: {
            /** @enum {string} */
            authenticatorAttachment?: "platform" | "cross-platform";
            clientExtensionResults: {
                [key: string]: unknown;
            };
            id: string;
            rawId: string;
            response: {
                authenticatorData: string;
                clientDataJSON: string;
                signature: string;
                userHandle?: string;
            };
            /** @constant */
            type: "public-key";
        };
        /** @description Pass to navigator.credentials.create() (PublicKeyCredentialCreationOptionsJSON) */
        PasskeyCreationOptions_Output: {
            attestation?: string;
            authenticatorSelection?: unknown;
            challenge: string;
            excludeCredentials?: {
                id: string;
                transports?: string[];
                /** @description public-key */
                type: string;
            }[];
            extensions?: unknown;
            hints?: string[];
            pubKeyCredParams: {
                alg: number;
                type: string;
            }[];
            rp: {
                id?: string;
                name: string;
            };
            timeout?: number;
            user: {
                displayName: string;
                id: string;
                name: string;
            };
        };
        PasskeyList_Output: {
            passkeys: components["schemas"]["Passkey_Output"][];
        };
        PasskeyRegister: {
            credential: components["schemas"]["PasskeyRegistrationResponse"];
            /** @description How the owner recognises it, such as the device it was made on */
            name?: string;
        };
        PasskeyRegistrationResponse: {
            /** @enum {string} */
            authenticatorAttachment?: "platform" | "cross-platform";
            clientExtensionResults: {
                [key: string]: unknown;
            };
            id: string;
            rawId: string;
            response: {
                attestationObject: string;
                authenticatorData?: string;
                clientDataJSON: string;
                publicKey?: string;
                publicKeyAlgorithm?: number;
                transports?: ("ble" | "cable" | "hybrid" | "internal" | "nfc" | "smart-card" | "usb")[];
            };
            /** @constant */
            type: "public-key";
        };
        /** @description Pass to navigator.credentials.get() (PublicKeyCredentialRequestOptionsJSON) */
        PasskeyRequestOptions_Output: {
            allowCredentials?: {
                id: string;
                transports?: string[];
                /** @description public-key */
                type: string;
            }[];
            challenge: string;
            extensions?: unknown;
            hints?: string[];
            rpId?: string;
            timeout?: number;
            userVerification?: string;
        };
        PasskeySignIn: {
            credential: components["schemas"]["PasskeyAuthenticationResponse"];
            device: components["schemas"]["DeviceInput"];
        };
        Problem: {
            /** @enum {string} */
            code: "E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_WORKSPACE_PERSONAL_LOCKED" | "E_STATUS_TRANSITION" | "E_ITEM_PARENT" | "E_REMINDER_NO_DUE" | "E_RECURRENCE" | "E_PERSON_MERGED" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_MODEL_CAPABILITY" | "E_MODEL_UNAVAILABLE" | "E_MODEL_UNEVALUATED" | "E_BUDGET_CAPPED" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE";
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
        SearchHit_Output: {
            /** Format: date-time */
            created_at: string;
            /** @constant */
            entity_type: "item";
            /** Format: uuid */
            id: string;
            /** @description The part of the body around its first hit; null for an empty body */
            snippet: string | null;
            snippet_highlights: components["schemas"]["TextRange_Output"][];
            stage: components["schemas"]["SearchStage_Output"];
            status: ("inbox" | "todo" | "in_progress" | "waiting" | "done" | "cancelled" | "someday") | null;
            title: string;
            title_highlights: components["schemas"]["TextRange_Output"][];
            /** @enum {string} */
            type: "note" | "task" | "idea" | "event" | "decision" | "follow_up";
        };
        SearchResult_Output: {
            /** @description False when the time limit stopped the later stages: more items may match. The first stage always runs. */
            complete: boolean;
            /** @description By workspace, in the order of their best hit; hits best first */
            groups: {
                hits: components["schemas"]["SearchHit_Output"][];
                /** Format: uuid */
                workspace_id: string;
            }[];
        };
        /**
         * @description How the result was found (SPIKE-08): `all` words by any key, then `near`ly all words of the title (trigrams), then `any` word
         * @enum {string}
         */
        SearchStage_Output: "all" | "near" | "any";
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
        SpeechKey: {
            /** @description Write-only: stored encrypted and never returned */
            key: string;
        };
        SpeechProvider_Output: {
            enabled: boolean;
            key: components["schemas"]["SpeechProviderKey_Output"];
            /** @description Azure: a key belongs to one region */
            needs_region: boolean;
            /**
             * @description A speech provider that Dawwen calls directly (03-ai §3.1)
             * @enum {string}
             */
            provider: "elevenlabs" | "azure" | "google" | "soniox";
            region: string | null;
            /** @description On, with a key and, where needed, a region: a model chain may use it */
            usable: boolean;
        };
        SpeechProviderChange: {
            enabled: boolean;
            /** @description Azure only, such as `westeurope`. Left out: the region stays */
            region?: string | null;
        };
        SpeechProviderKey_Output: {
            set: boolean;
            /** @description When the key was stored or last replaced. Never the key, nor any piece of it */
            set_at: string | null;
        };
        SpeechProviderList_Output: {
            /** @description False while the server has no master key (DAWWEN_MASTER_KEY): keys can be neither stored nor tested */
            can_store_keys: boolean;
            providers: components["schemas"]["SpeechProvider_Output"][];
        };
        SpeechTest_Output: {
            /** @description What the provider heard when it read the test sentence back */
            heard: string | null;
            latency_ms: number;
            ok: boolean;
            /** @description Why the test failed. key_unreadable: the stored key cannot be opened with the master keys of the server, so the owner enters it again; nothing was sent */
            reason: ("key_rejected" | "rate_limited" | "request_rejected" | "provider_error" | "timeout" | "unreachable" | "empty_transcript" | "key_unreadable") | null;
            step: ("speak" | "transcribe") | null;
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
        /** @description `[start, end)` in UTF-16 code units of its text */
        TextRange_Output: [
            number,
            number
        ];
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
                error_code: ("E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_WORKSPACE_PERSONAL_LOCKED" | "E_STATUS_TRANSITION" | "E_ITEM_PARENT" | "E_REMINDER_NO_DUE" | "E_RECURRENCE" | "E_PERSON_MERGED" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_MODEL_CAPABILITY" | "E_MODEL_UNAVAILABLE" | "E_MODEL_UNEVALUATED" | "E_BUDGET_CAPPED" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE") | null;
                /** Format: uuid */
                id: string;
                id_remap: {
                    [key: string]: string;
                } | null;
                root_command_id: string | null;
                root_error_code: ("E_UNKNOWN_COMMAND" | "E_INVALID_ARGS" | "E_NOT_CLIENT_CALLABLE" | "E_SERVER_OWNED" | "E_NOT_FOUND" | "E_ALREADY_EXISTS" | "E_CONFLICT_NATURAL_KEY" | "E_WORKSPACE_PERSONAL_LOCKED" | "E_STATUS_TRANSITION" | "E_ITEM_PARENT" | "E_REMINDER_NO_DUE" | "E_RECURRENCE" | "E_PERSON_MERGED" | "E_DEPENDENCY_REJECTED" | "E_INVALID_REQUEST" | "E_UNAUTHENTICATED" | "E_SESSION_REVOKED" | "E_STEP_UP_REQUIRED" | "E_DEVICE_RESTRICTED" | "E_FORBIDDEN" | "E_TENANT_MISMATCH" | "E_MODEL_CAPABILITY" | "E_MODEL_UNAVAILABLE" | "E_MODEL_UNEVALUATED" | "E_BUDGET_CAPPED" | "E_TOO_LARGE" | "E_CLIENT_TOO_OLD" | "E_RATE_LIMITED" | "E_INTERNAL" | "E_UNAVAILABLE") | null;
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
    getAiConfig: {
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
                    "application/json": components["schemas"]["AiConfig_Output"];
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
    putAiConfig: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AiTaskConfigChange"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AiTaskConfig_Output"];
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
    listAiModels: {
        parameters: {
            query?: {
                /** @description Comma list of capabilities that every model must have */
                requires?: string;
                /** @description Only the models this task can use, each with its last eval score for the task. Implies the capabilities of the task. */
                task?: "stt.transcribe" | "stt.utterance" | "stt.diarize" | "text.cleanup" | "extract.items" | "extract.datetime" | "route.workspace" | "intent.whatsapp" | "parse.email" | "extract.image" | "agent.chat" | "agent.chat.deep" | "agent.tool_use" | "facts.sensitivity" | "search.rewrite" | "nudge.compose" | "agent.summarize" | "plan.daily" | "brief.morning.script" | "tts.speak" | "close.day" | "review.weekly" | "review.season" | "goal.match" | "letter.monthly" | "summarize.meeting" | "goal.breakdown" | "detect.conflicts" | "pulse.business" | "wrapped.yearly";
            };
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
                    "application/json": components["schemas"]["AiModelList_Output"];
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
    listAiSamples: {
        parameters: {
            query: {
                /** @description Such as `extract.items` (03-ai §1.2) */
                task: "stt.transcribe" | "stt.utterance" | "stt.diarize" | "text.cleanup" | "extract.items" | "extract.datetime" | "route.workspace" | "intent.whatsapp" | "parse.email" | "extract.image" | "agent.chat" | "agent.chat.deep" | "agent.tool_use" | "facts.sensitivity" | "search.rewrite" | "nudge.compose" | "agent.summarize" | "plan.daily" | "brief.morning.script" | "tts.speak" | "close.day" | "review.weekly" | "review.season" | "goal.match" | "letter.monthly" | "summarize.meeting" | "goal.breakdown" | "detect.conflicts" | "pulse.business" | "wrapped.yearly";
            };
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
                    "application/json": components["schemas"]["AiSampleList_Output"];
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
    listSpeechProviders: {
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
                    "application/json": components["schemas"]["SpeechProviderList_Output"];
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
    putSpeechProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A speech provider that Dawwen calls directly (03-ai §3.1) */
                provider: "elevenlabs" | "azure" | "google" | "soniox";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SpeechProviderChange"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeechProvider_Output"];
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
    putSpeechProviderKey: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A speech provider that Dawwen calls directly (03-ai §3.1) */
                provider: "elevenlabs" | "azure" | "google" | "soniox";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SpeechKey"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeechProvider_Output"];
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
    deleteSpeechProviderKey: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A speech provider that Dawwen calls directly (03-ai §3.1) */
                provider: "elevenlabs" | "azure" | "google" | "soniox";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeechProvider_Output"];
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
    testSpeechProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A speech provider that Dawwen calls directly (03-ai §3.1) */
                provider: "elevenlabs" | "azure" | "google" | "soniox";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SpeechTest_Output"];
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
    tryAiModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AiTryRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AiTryResult_Output"];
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
    passkeySignInOptions: {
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
                    "application/json": components["schemas"]["PasskeyRequestOptions_Output"];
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
    passkeySignIn: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasskeySignIn"];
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
    passkeyRegisterOptions: {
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
                    "application/json": components["schemas"]["PasskeyCreationOptions_Output"];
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
    passkeyRegisterVerify: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasskeyRegister"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Passkey_Output"];
                };
            };
            /** @description E_STEP_UP_REQUIRED: prove presence, then repeat */
            403: {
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
    listPasskeys: {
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
                    "application/json": components["schemas"]["PasskeyList_Output"];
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
    removePasskey: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description E_STEP_UP_REQUIRED: prove presence, then repeat */
            403: {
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
    passkeyStepUpOptions: {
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
                    "application/json": components["schemas"]["PasskeyRequestOptions_Output"];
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
    passkeyStepUp: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasskeyAssertion"];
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
    listDevices: {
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
                    "application/json": components["schemas"]["DeviceList_Output"];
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
    revokeDevice: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
    search: {
        parameters: {
            query: {
                /** @description Only items created at or after this moment */
                from?: string;
                /** @description The most results, over all workspaces */
                limit?: number;
                /** @description Only items that name this person */
                person_id?: string;
                /** @description What to look for, in Arabic, English or Franco: at most 200 characters and 32 words */
                q: string;
                /** @description Comma list of: inbox, todo, in_progress, waiting, done, cancelled, someday */
                status?: string;
                /** @description Only items with this tag */
                tag_id?: string;
                /** @description Only items created before this moment */
                to?: string;
                /** @description Comma list of: note, task, idea, event, decision, follow_up */
                type?: string;
                /** @description Only items of this workspace */
                workspace_id?: string;
            };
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
                    "application/json": components["schemas"]["SearchResult_Output"];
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
