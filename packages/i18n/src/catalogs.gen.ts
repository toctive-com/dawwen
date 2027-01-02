// SPDX-License-Identifier: AGPL-3.0-only
// Generated from catalogs/ by `pnpm i18n`. Do not edit.

/** The values that each message needs. */
export interface Messages {
  "ai_models.add_fallback": undefined;
  "ai_models.back": undefined;
  "ai_models.batch": undefined;
  "ai_models.budget_fallback": { "name": string };
  "ai_models.cancel": undefined;
  "ai_models.capability.audio_in": undefined;
  "ai_models.capability.audio_out": undefined;
  "ai_models.capability.embeddings": undefined;
  "ai_models.capability.image_in": undefined;
  "ai_models.capability.long_ctx": undefined;
  "ai_models.capability.structured": undefined;
  "ai_models.capability.temperature": undefined;
  "ai_models.capability.tools": undefined;
  "ai_models.chain_heading": undefined;
  "ai_models.chain_hint": undefined;
  "ai_models.change_primary": undefined;
  "ai_models.choose_fallback": undefined;
  "ai_models.choose_primary": undefined;
  "ai_models.context": { "tokens": string };
  "ai_models.eval_below_floor": { "score": number };
  "ai_models.eval_not_evaluated": undefined;
  "ai_models.eval_score": { "score": number };
  "ai_models.fallback": { "position": number };
  "ai_models.fallback_down": { "model": string };
  "ai_models.fallback_remove": { "model": string };
  "ai_models.fallback_up": { "model": string };
  "ai_models.fallbacks_full": undefined;
  "ai_models.fallbacks_none": undefined;
  "ai_models.intro": undefined;
  "ai_models.latency.l0": undefined;
  "ai_models.latency.l1": undefined;
  "ai_models.latency.l2": undefined;
  "ai_models.latency.l3": undefined;
  "ai_models.layer.default": undefined;
  "ai_models.layer.env": undefined;
  "ai_models.layer.tenant": undefined;
  "ai_models.loading": undefined;
  "ai_models.max_tokens": undefined;
  "ai_models.max_tokens_hint": { "max": number };
  "ai_models.max_tokens_invalid": { "max": number };
  "ai_models.models_empty": undefined;
  "ai_models.models_more": { "count": number };
  "ai_models.models_search": undefined;
  "ai_models.needs_online": undefined;
  "ai_models.no_model.greedy": undefined;
  "ai_models.no_model.pause": undefined;
  "ai_models.no_model.template": undefined;
  "ai_models.params_heading": undefined;
  "ai_models.price": { "input": string; "output": string };
  "ai_models.price_speech": undefined;
  "ai_models.primary": undefined;
  "ai_models.problem.default_chain": undefined;
  "ai_models.problem.missing_capability": undefined;
  "ai_models.problem.model_gone": undefined;
  "ai_models.problem.only_for_speech": undefined;
  "ai_models.problem.provider_not_set_up": undefined;
  "ai_models.problem.unknown_model": undefined;
  "ai_models.prompt_version": { "version": string };
  "ai_models.purpose.agent_chat": undefined;
  "ai_models.purpose.agent_chat_deep": undefined;
  "ai_models.purpose.agent_summarize": undefined;
  "ai_models.purpose.agent_tool_use": undefined;
  "ai_models.purpose.brief_morning_script": undefined;
  "ai_models.purpose.close_day": undefined;
  "ai_models.purpose.detect_conflicts": undefined;
  "ai_models.purpose.extract_datetime": undefined;
  "ai_models.purpose.extract_image": undefined;
  "ai_models.purpose.extract_items": undefined;
  "ai_models.purpose.goal_breakdown": undefined;
  "ai_models.purpose.goal_match": undefined;
  "ai_models.purpose.intent_whatsapp": undefined;
  "ai_models.purpose.letter_monthly": undefined;
  "ai_models.purpose.nudge_compose": undefined;
  "ai_models.purpose.parse_email": undefined;
  "ai_models.purpose.plan_daily": undefined;
  "ai_models.purpose.pulse_business": undefined;
  "ai_models.purpose.review_season": undefined;
  "ai_models.purpose.review_weekly": undefined;
  "ai_models.purpose.route_workspace": undefined;
  "ai_models.purpose.search_rewrite": undefined;
  "ai_models.purpose.stt_diarize": undefined;
  "ai_models.purpose.stt_transcribe": undefined;
  "ai_models.purpose.stt_utterance": undefined;
  "ai_models.purpose.summarize_meeting": undefined;
  "ai_models.purpose.text_cleanup": undefined;
  "ai_models.purpose.tts_speak": undefined;
  "ai_models.purpose.wrapped_yearly": undefined;
  "ai_models.reasoning": undefined;
  "ai_models.reasoning_level.high": undefined;
  "ai_models.reasoning_level.low": undefined;
  "ai_models.reasoning_level.medium": undefined;
  "ai_models.reasoning_level.minimal": undefined;
  "ai_models.reasoning_level.off": undefined;
  "ai_models.requires": { "list": string };
  "ai_models.reset": undefined;
  "ai_models.reset_done": undefined;
  "ai_models.retry": undefined;
  "ai_models.save": undefined;
  "ai_models.saved": undefined;
  "ai_models.task.agent_chat": undefined;
  "ai_models.task.agent_chat_deep": undefined;
  "ai_models.task.agent_summarize": undefined;
  "ai_models.task.agent_tool_use": undefined;
  "ai_models.task.brief_morning_script": undefined;
  "ai_models.task.close_day": undefined;
  "ai_models.task.detect_conflicts": undefined;
  "ai_models.task.extract_datetime": undefined;
  "ai_models.task.extract_image": undefined;
  "ai_models.task.extract_items": undefined;
  "ai_models.task.goal_breakdown": undefined;
  "ai_models.task.goal_match": undefined;
  "ai_models.task.intent_whatsapp": undefined;
  "ai_models.task.letter_monthly": undefined;
  "ai_models.task.nudge_compose": undefined;
  "ai_models.task.parse_email": undefined;
  "ai_models.task.plan_daily": undefined;
  "ai_models.task.pulse_business": undefined;
  "ai_models.task.review_season": undefined;
  "ai_models.task.review_weekly": undefined;
  "ai_models.task.route_workspace": undefined;
  "ai_models.task.search_rewrite": undefined;
  "ai_models.task.stt_diarize": undefined;
  "ai_models.task.stt_transcribe": undefined;
  "ai_models.task.stt_utterance": undefined;
  "ai_models.task.summarize_meeting": undefined;
  "ai_models.task.text_cleanup": undefined;
  "ai_models.task.tts_speak": undefined;
  "ai_models.task.wrapped_yearly": undefined;
  "ai_models.tasks_heading": undefined;
  "ai_models.temperature": undefined;
  "ai_models.temperature_hint": undefined;
  "ai_models.temperature_invalid": undefined;
  "ai_models.try.choose": undefined;
  "ai_models.try.choose_title": undefined;
  "ai_models.try.compare.cheaper": undefined;
  "ai_models.try.compare.dearer": undefined;
  "ai_models.try.compare.same": undefined;
  "ai_models.try.cost": { "cost": string; "runs": number };
  "ai_models.try.cost_estimated": { "cost": string; "runs": number };
  "ai_models.try.cost_unknown": undefined;
  "ai_models.try.current": undefined;
  "ai_models.try.failed": { "code": string };
  "ai_models.try.heading": undefined;
  "ai_models.try.hint": undefined;
  "ai_models.try.latency": { "ms": number };
  "ai_models.try.model": { "model": string };
  "ai_models.try.model_none": undefined;
  "ai_models.try.open": undefined;
  "ai_models.try.requests": { "count": number };
  "ai_models.try.results": undefined;
  "ai_models.try.run": undefined;
  "ai_models.try.same_model": undefined;
  "ai_models.try.samples": undefined;
  "ai_models.try.samples_loading": undefined;
  "ai_models.try.samples_none": undefined;
  "ai_models.try.source.typed": undefined;
  "ai_models.try.source.voice": undefined;
  "ai_models.try.tokens": { "input": number; "output": number };
  "ai_models.try.tried": undefined;
  "ai_models.unevaluated_body": { "models": string };
  "ai_models.unevaluated_confirm": undefined;
  "ai_models.unevaluated_title": undefined;
  "ai_models.zdr": undefined;
  "alerts.action": undefined;
  "alerts.count": { "count": number };
  "alerts.device": { "device": string };
  "alerts.device_none": undefined;
  "alerts.intro": undefined;
  "alerts.kind": { "kind": string };
  "alerts.network": { "network": string };
  "alerts.runbook": { "url": string };
  "alerts.subject_capture_credential_reuse": undefined;
  "alerts.subject_grants": undefined;
  "alerts.subject_other": undefined;
  "alerts.subject_probe_credential_misuse": undefined;
  "alerts.subject_rate_limit": undefined;
  "alerts.subject_rejected_inbound": undefined;
  "alerts.subject_sign_in_failures": undefined;
  "alerts.subject_token_reuse": undefined;
  "alerts.summary_intro": undefined;
  "alerts.summary_line": { "kind": string; "time": string };
  "alerts.summary_subject": { "count": number };
  "alerts.when": { "time": string };
  "app.close": undefined;
  "app.language_later": undefined;
  "app.name": undefined;
  "app.safari_storage": undefined;
  "app.safari_storage_hide": undefined;
  "auth.burst_body": undefined;
  "auth.burst_subject": undefined;
  "auth.change_body": undefined;
  "auth.change_subject": undefined;
  "auth.link_action": undefined;
  "auth.link_code": { "code": string };
  "auth.link_how": undefined;
  "auth.link_ignore": undefined;
  "auth.link_subject": undefined;
  "auth.locked_body": undefined;
  "auth.locked_subject": undefined;
  "auth.other_device_body": undefined;
  "auth.other_device_subject": undefined;
  "auth.reuse_body": undefined;
  "auth.reuse_subject": undefined;
  "auth.step_up_code": { "code": string };
  "auth.step_up_how": undefined;
  "auth.step_up_ignore": undefined;
  "auth.step_up_subject": undefined;
  "calendar.action_earlier_day": undefined;
  "calendar.action_earlier_time": undefined;
  "calendar.action_later_day": undefined;
  "calendar.action_later_time": undefined;
  "calendar.action_longer": undefined;
  "calendar.action_open": undefined;
  "calendar.action_shorter": undefined;
  "calendar.actions": { "title": string };
  "calendar.all_day": undefined;
  "calendar.continues": { "when": string };
  "calendar.day_label": { "count": number; "date": string; "off": "other" | "yes" };
  "calendar.day_off": undefined;
  "calendar.empty": undefined;
  "calendar.entry_label": { "done": "other" | "yes"; "kind": "deadline" | "event" | "other" | "task"; "title": string; "when": string };
  "calendar.failed": undefined;
  "calendar.fewer": undefined;
  "calendar.head_label": { "label": string; "shown": string };
  "calendar.more": { "count": number };
  "calendar.more_label": { "count": number };
  "calendar.more_show_label": { "count": number };
  "calendar.move_to": undefined;
  "calendar.moved": { "day": string };
  "calendar.next": undefined;
  "calendar.open": undefined;
  "calendar.previous": undefined;
  "calendar.projects": undefined;
  "calendar.range": { "from": string; "to": string };
  "calendar.read_only": undefined;
  "calendar.time_range": { "from": string; "to": string };
  "calendar.today": undefined;
  "calendar.undo": undefined;
  "calendar.undone": undefined;
  "calendar.view_day": undefined;
  "calendar.view_month": undefined;
  "calendar.view_three_days": undefined;
  "calendar.view_week": undefined;
  "calendar.views": undefined;
  "capture.suggestion_also": { "name": string };
  "capture.suggestion_new_person": { "name": string };
  "capture.suggestion_new_tag": { "name": string };
  "capture.suggestions": undefined;
  "captures.action.discard": undefined;
  "captures.action.record_again": undefined;
  "captures.action.retry": undefined;
  "captures.failure_body.audio_missing": undefined;
  "captures.failure_body.empty_audio": undefined;
  "captures.failure_body.media_rejected": undefined;
  "captures.failure_body.no_zdr_provider": undefined;
  "captures.failure_body.stt_failed": undefined;
  "captures.failure_body.stt_partial": undefined;
  "captures.failure_body.unknown": undefined;
  "captures.failure_title.audio_missing": undefined;
  "captures.failure_title.empty_audio": undefined;
  "captures.failure_title.media_rejected": undefined;
  "captures.failure_title.no_zdr_provider": undefined;
  "captures.failure_title.stt_failed": undefined;
  "captures.failure_title.stt_partial": undefined;
  "captures.failure_title.unknown": undefined;
  "captures.slow.attempt": { "count": number };
  "captures.slow.body": undefined;
  "captures.slow.offline": undefined;
  "captures.slow.title": undefined;
  "captures.state.cleaning": undefined;
  "captures.state.extracting": undefined;
  "captures.state.failed": undefined;
  "captures.state.filed": undefined;
  "captures.state.needs_review": undefined;
  "captures.state.normalizing": undefined;
  "captures.state.pending": undefined;
  "captures.state.routing": undefined;
  "captures.state.transcribing": undefined;
  "captures.transcript.audio_deleted": { "days": number };
  "captures.transcript.empty": undefined;
  "captures.transcript.local_audio": undefined;
  "captures.transcript.low_confidence": undefined;
  "captures.transcript.no_timing": undefined;
  "captures.transcript.pause": undefined;
  "captures.transcript.pending": undefined;
  "captures.transcript.play": undefined;
  "captures.transcript.retranscribe": undefined;
  "captures.transcript.show_clean": undefined;
  "captures.transcript.show_raw": undefined;
  "captures.transcript.title": undefined;
  "dates.add_time": undefined;
  "dates.chip": { "date": string; "relative": string };
  "dates.clear": undefined;
  "dates.close": undefined;
  "dates.day_off": undefined;
  "dates.day_period": undefined;
  "dates.done": undefined;
  "dates.due": undefined;
  "dates.hour": undefined;
  "dates.minute": undefined;
  "dates.next_month": undefined;
  "dates.none": undefined;
  "dates.previous_month": undefined;
  "dates.quick": undefined;
  "dates.quick_after_dhuhr": undefined;
  "dates.quick_after_eid": undefined;
  "dates.quick_next_week": undefined;
  "dates.quick_tomorrow": undefined;
  "dates.quick_week_end": undefined;
  "dates.remove_time": undefined;
  "dates.today": undefined;
  "devices.cancel": undefined;
  "devices.current": undefined;
  "devices.empty": undefined;
  "devices.heading": undefined;
  "devices.intro": undefined;
  "devices.last_seen": { "time": string };
  "devices.last_seen_version": { "time": string; "version": string };
  "devices.never_seen": undefined;
  "devices.platform_android": undefined;
  "devices.platform_android_tablet": undefined;
  "devices.platform_ios": undefined;
  "devices.platform_ipad": undefined;
  "devices.platform_linux": undefined;
  "devices.platform_macos": undefined;
  "devices.platform_share": undefined;
  "devices.platform_watchos": undefined;
  "devices.platform_wearos": undefined;
  "devices.platform_web": undefined;
  "devices.platform_windows": undefined;
  "devices.restricted": { "time": string };
  "devices.revoke": undefined;
  "devices.revoke_body": undefined;
  "devices.revoke_confirm": undefined;
  "devices.revoke_title": { "device": string };
  "devices.revoked": undefined;
  "devices.signed_out": undefined;
  "due.clock": { "part": "afternoon" | "evening" | "morning" | "night" | "noon" | "other"; "time": string };
  "due.fuzzy": { "state": "near" | "other" };
  "due.month_end": { "which": "next" | "other" };
  "due.overdue_days": { "count": number };
  "due.overdue_since": { "when": string };
  "due.week_end": { "which": "next" | "other" };
  "energy.all_off": undefined;
  "energy.brush_hint": undefined;
  "energy.brush_label": undefined;
  "energy.custom": undefined;
  "energy.discard": undefined;
  "energy.heading": undefined;
  "energy.hint": undefined;
  "energy.hours_label": undefined;
  "energy.level_high": undefined;
  "energy.level_low": undefined;
  "energy.level_medium": undefined;
  "energy.level_off": undefined;
  "energy.preset_morning": undefined;
  "energy.preset_night": undefined;
  "energy.preset_usual": undefined;
  "energy.presets_label": undefined;
  "energy.save": undefined;
  "energy.saved": undefined;
  "energy.span": { "end": string; "level": string; "start": string };
  "errors.already_exists": undefined;
  "errors.budget_capped": undefined;
  "errors.client_too_old": undefined;
  "errors.conflict_natural_key": undefined;
  "errors.dependency_rejected": undefined;
  "errors.device_restricted": undefined;
  "errors.forbidden": undefined;
  "errors.internal": undefined;
  "errors.invalid_args": undefined;
  "errors.invalid_request": undefined;
  "errors.item_parent": undefined;
  "errors.model_capability": undefined;
  "errors.model_unavailable": undefined;
  "errors.model_unevaluated": undefined;
  "errors.not_client_callable": undefined;
  "errors.not_found": undefined;
  "errors.person_merged": undefined;
  "errors.rate_limited": undefined;
  "errors.recurrence": undefined;
  "errors.reminder_no_due": undefined;
  "errors.server_owned": undefined;
  "errors.session_revoked": undefined;
  "errors.status_transition": undefined;
  "errors.step_up_required": undefined;
  "errors.tenant_mismatch": undefined;
  "errors.too_large": undefined;
  "errors.unauthenticated": undefined;
  "errors.unavailable": undefined;
  "errors.unknown": undefined;
  "errors.unknown_command": undefined;
  "errors.workspace_personal_locked": undefined;
  "format.after_tomorrow": undefined;
  "format.am": undefined;
  "format.before_yesterday": undefined;
  "format.day_and_time": { "day": string; "time": string };
  "format.hours": { "count": number };
  "format.hours_and_minutes": { "hours": string; "minutes": string };
  "format.hours_and_part": { "hours": string; "part": "half" | "other" | "quarter" | "third" };
  "format.minutes": { "count": number };
  "format.part_of_hour": { "part": "half" | "other" | "quarter" | "third" | "three_quarters" };
  "format.pm": undefined;
  "format.pounds": { "amount": string };
  "format.today": undefined;
  "format.tomorrow": undefined;
  "format.yesterday": undefined;
  "items.chip_no_priority": undefined;
  "items.chip_no_project": undefined;
  "items.chip_no_tags": undefined;
  "items.chip_parent": { "title": string };
  "items.chip_priority": { "priority": string };
  "items.chip_project": { "project": string };
  "items.chip_status": { "status": string };
  "items.chip_tags": undefined;
  "items.detail_chips": undefined;
  "items.detail_close": undefined;
  "items.detail_complete": { "title": string };
  "items.detail_deleted": undefined;
  "items.detail_done_at": { "when": string };
  "items.detail_loading": undefined;
  "items.detail_offline": undefined;
  "items.detail_reopen": { "title": string };
  "items.menu_actions": { "title": string };
  "items.menu_complete": undefined;
  "items.menu_no_tags": undefined;
  "items.menu_open": undefined;
  "items.menu_open_parent": undefined;
  "items.menu_parent": undefined;
  "items.menu_priority": undefined;
  "items.menu_reopen": undefined;
  "items.menu_status": undefined;
  "items.menu_tags": undefined;
  "items.menu_top_level": undefined;
  "items.priority_1": undefined;
  "items.priority_2": undefined;
  "items.priority_3": undefined;
  "items.priority_4": undefined;
  "items.status_cancelled": undefined;
  "items.status_done": undefined;
  "items.status_in_progress": undefined;
  "items.status_inbox": undefined;
  "items.status_someday": undefined;
  "items.status_todo": undefined;
  "items.status_waiting": undefined;
  "items.subtasks_complete_parent": undefined;
  "items.subtasks_complete_rest": { "count": number };
  "items.subtasks_progress": { "done": number; "total": number };
  "items.type_decision": undefined;
  "items.type_event": undefined;
  "items.type_follow_up": undefined;
  "items.type_idea": undefined;
  "items.type_note": undefined;
  "items.type_task": undefined;
  "items.write_failed": undefined;
  "location.abroad": undefined;
  "location.change": undefined;
  "location.denied": undefined;
  "location.egypt": undefined;
  "location.far": undefined;
  "location.hint": undefined;
  "location.keep": undefined;
  "location.locating": undefined;
  "location.no_results": undefined;
  "location.privacy": undefined;
  "location.same": undefined;
  "location.search": undefined;
  "location.selected": undefined;
  "location.suggest": { "city": string };
  "location.title": undefined;
  "location.unavailable": undefined;
  "location.use_location": undefined;
  "lock.after": { "count": number };
  "lock.body": undefined;
  "lock.cancel": undefined;
  "lock.failed": undefined;
  "lock.immediately": undefined;
  "lock.off": undefined;
  "lock.reason": undefined;
  "lock.setting_hint": undefined;
  "lock.title": undefined;
  "lock.unavailable": undefined;
  "lock.unavailable_web": undefined;
  "lock.unlock": undefined;
  "notifications.dismiss": undefined;
  "notifications.empty_message": undefined;
  "notifications.empty_title": undefined;
  "notifications.failed": undefined;
  "notifications.loading": undefined;
  "notifications.mark_all_read": undefined;
  "notifications.mark_read": undefined;
  "notifications.title": undefined;
  "notifications.unread": undefined;
  "notifications.unread_count": { "count": number };
  "notifications.untitled": undefined;
  "nudges.deadline_risk.body": { "due": string; "title": string };
  "nudges.deadline_risk.cta": undefined;
  "nudges.deadline_risk.title": undefined;
  "nudges.deadline_risk.title_overdue": undefined;
  "nudges.postponement.body": { "title": string };
  "nudges.postponement.body_carried": { "times": string; "title": string };
  "nudges.postponement.cta": undefined;
  "nudges.postponement.times": { "count": number };
  "nudges.postponement.title": { "times": string };
  "nudges.postponement.title_carried": undefined;
  "nudges.review_inbox.body": { "count": number };
  "nudges.review_inbox.cta": undefined;
  "nudges.review_inbox.title": { "count": number };
  "passkeys.add": undefined;
  "passkeys.added": undefined;
  "passkeys.added_on": { "date": string };
  "passkeys.back": undefined;
  "passkeys.cancelled": undefined;
  "passkeys.code": undefined;
  "passkeys.code_sent": undefined;
  "passkeys.confirm_body": undefined;
  "passkeys.confirm_passkey": undefined;
  "passkeys.confirm_send_code": undefined;
  "passkeys.confirm_submit": undefined;
  "passkeys.confirm_title": undefined;
  "passkeys.confirm_unavailable": undefined;
  "passkeys.confirmed": undefined;
  "passkeys.empty": undefined;
  "passkeys.failed": undefined;
  "passkeys.intro": undefined;
  "passkeys.item": undefined;
  "passkeys.remove": undefined;
  "passkeys.removed": undefined;
  "passkeys.title": undefined;
  "passkeys.unsupported": undefined;
  "people.alias_add": undefined;
  "people.alias_added": { "alias": string };
  "people.alias_exists": undefined;
  "people.alias_failed": undefined;
  "people.alias_hint": undefined;
  "people.alias_new": undefined;
  "people.alias_remove": { "alias": string };
  "people.alias_removed": { "alias": string };
  "people.aliases": undefined;
  "people.aliases_offline": undefined;
  "people.aliases_soon": undefined;
  "people.businesses": undefined;
  "people.call": undefined;
  "people.call_unavailable": undefined;
  "people.cancel": undefined;
  "people.clear_filters": undefined;
  "people.count": { "count": number };
  "people.delete": undefined;
  "people.delete_message": undefined;
  "people.delete_title": { "name": string };
  "people.deleted": { "name": string };
  "people.edit": undefined;
  "people.error_email": undefined;
  "people.error_required": undefined;
  "people.error_too_long": { "max": number };
  "people.facts_accept": undefined;
  "people.facts_accepted": undefined;
  "people.facts_add_sensitive": undefined;
  "people.facts_cancel": undefined;
  "people.facts_confirm_message": undefined;
  "people.facts_confirm_save": undefined;
  "people.facts_confirm_title": undefined;
  "people.facts_delete": { "fact": string };
  "people.facts_delete_confirm": undefined;
  "people.facts_delete_title": undefined;
  "people.facts_deleted": undefined;
  "people.facts_dismiss": undefined;
  "people.facts_dismissed": undefined;
  "people.facts_edit": { "fact": string };
  "people.facts_error_required": undefined;
  "people.facts_failed": undefined;
  "people.facts_field": undefined;
  "people.facts_offline": undefined;
  "people.facts_save": undefined;
  "people.facts_saved": undefined;
  "people.facts_saved_sensitive": undefined;
  "people.facts_sensitive": undefined;
  "people.facts_sensitive_field": undefined;
  "people.facts_sensitive_hint": undefined;
  "people.facts_sensitive_marker": undefined;
  "people.facts_soon": undefined;
  "people.facts_suggested": undefined;
  "people.facts_unmark": undefined;
  "people.facts_unmark_confirm": undefined;
  "people.facts_unmark_message": undefined;
  "people.facts_unmark_title": undefined;
  "people.facts_unmarked": undefined;
  "people.field_email": undefined;
  "people.field_name": undefined;
  "people.field_name_alt": undefined;
  "people.field_notes": undefined;
  "people.field_phone": undefined;
  "people.field_relationship": undefined;
  "people.field_role": { "business": string };
  "people.field_wa_id": undefined;
  "people.filter_business": undefined;
  "people.filter_relationship": undefined;
  "people.filter_waiting": undefined;
  "people.filters": undefined;
  "people.gone": undefined;
  "people.loading": undefined;
  "people.merge": undefined;
  "people.merge_businesses": { "count": number };
  "people.merge_confirm_message": { "from": string; "into": string };
  "people.merge_confirm_title": { "from": string; "into": string };
  "people.merge_empty": undefined;
  "people.merge_facts": { "count": number };
  "people.merge_failed": undefined;
  "people.merge_fields": undefined;
  "people.merge_fields_hint": undefined;
  "people.merge_goes": { "name": string };
  "people.merge_items": { "count": number };
  "people.merge_items_shared": { "count": number };
  "people.merge_keep": undefined;
  "people.merge_keep_hint": undefined;
  "people.merge_moves": { "name": string };
  "people.merge_names": { "count": number };
  "people.merge_nobody": undefined;
  "people.merge_option": { "field": string; "value": string };
  "people.merge_other": undefined;
  "people.merge_pick": { "name": string };
  "people.merge_pick_list": undefined;
  "people.merge_same": undefined;
  "people.merge_stays": undefined;
  "people.merge_undo_failed": undefined;
  "people.merge_undone": undefined;
  "people.merged": { "from": string; "into": string };
  "people.names": undefined;
  "people.names_none": undefined;
  "people.names_old": undefined;
  "people.names_other": undefined;
  "people.names_own": undefined;
  "people.names_own_hint": undefined;
  "people.no_match": undefined;
  "people.personal_hint": undefined;
  "people.phone_hint": undefined;
  "people.phone_invalid": undefined;
  "people.phone_kept": undefined;
  "people.phone_saved_as": { "e164": string };
  "people.relationship_client": undefined;
  "people.relationship_family": undefined;
  "people.relationship_other": undefined;
  "people.relationship_partner": undefined;
  "people.relationship_staff": undefined;
  "people.relationship_supplier": undefined;
  "people.role_hint": undefined;
  "people.save": undefined;
  "people.save_failed": undefined;
  "people.saved": undefined;
  "people.search": undefined;
  "people.search_hint": undefined;
  "people.section_assigned": undefined;
  "people.section_count": { "count": number };
  "people.section_empty": undefined;
  "people.section_facts": undefined;
  "people.section_mentioned": undefined;
  "people.section_notes": undefined;
  "people.section_owed": undefined;
  "people.section_waiting": undefined;
  "people.undo": undefined;
  "people.waiting_count": { "count": number };
  "people.whatsapp": undefined;
  "people.whatsapp_unavailable": undefined;
  "prayer.anchors_off": undefined;
  "prayer.announce": { "duration": string; "prayer": string };
  "prayer.buffers_heading": undefined;
  "prayer.buffers_hint": undefined;
  "prayer.chip": { "duration": string; "prayer": string };
  "prayer.chip_reader": { "duration": string; "prayer": string; "time": string };
  "prayer.jumuah_heading": undefined;
  "prayer.jumuah_hint": undefined;
  "prayer.jumuah_minutes": undefined;
  "prayer.jumuah_off": undefined;
  "prayer.less": { "name": string };
  "prayer.marker": { "prayer": string; "time": string };
  "prayer.minutes_off": undefined;
  "prayer.more": { "name": string };
  "prayer.quiet_heading": undefined;
  "prayer.quiet_hint": undefined;
  "prayer.quiet_minutes": undefined;
  "prayer.switches_heading": undefined;
  "prayer.switches_hint": undefined;
  "prayer.switches_off": undefined;
  "projects.action_archive": undefined;
  "projects.action_done": undefined;
  "projects.action_move": undefined;
  "projects.action_pause": undefined;
  "projects.action_reopen": undefined;
  "projects.action_resume": undefined;
  "projects.actions": undefined;
  "projects.cancel": undefined;
  "projects.choose": undefined;
  "projects.count": { "count": number };
  "projects.done_close": undefined;
  "projects.done_move": undefined;
  "projects.done_prompt": { "count": number };
  "projects.done_prompt_message": undefined;
  "projects.empty": undefined;
  "projects.failed": undefined;
  "projects.goal_linked": undefined;
  "projects.group_count": { "count": number };
  "projects.group_create": undefined;
  "projects.group_created_toast": { "name": string };
  "projects.group_delete": undefined;
  "projects.group_delete_message": { "count": number };
  "projects.group_delete_ok": undefined;
  "projects.group_delete_title": { "name": string };
  "projects.group_deleted_toast": { "name": string };
  "projects.group_more": { "name": string };
  "projects.group_move_down": undefined;
  "projects.group_move_up": undefined;
  "projects.group_moved_toast": { "name": string };
  "projects.group_name": undefined;
  "projects.group_name_required": undefined;
  "projects.group_new": undefined;
  "projects.group_of": { "project": string };
  "projects.group_rename": undefined;
  "projects.group_rename_title": { "name": string };
  "projects.group_renamed_toast": { "name": string };
  "projects.group_save": undefined;
  "projects.group_undo_partial": { "count": number };
  "projects.groups_empty": undefined;
  "projects.groups_intro": undefined;
  "projects.groups_loading": undefined;
  "projects.groups_manage": undefined;
  "projects.groups_no_projects": undefined;
  "projects.groups_projects": undefined;
  "projects.hide_archived": undefined;
  "projects.items_closed": undefined;
  "projects.items_empty": undefined;
  "projects.items_open": undefined;
  "projects.loading": undefined;
  "projects.move_count": { "count": number };
  "projects.move_ok": undefined;
  "projects.move_title": { "project": string; "workspace": string };
  "projects.no_goal": undefined;
  "projects.no_group": undefined;
  "projects.no_progress": undefined;
  "projects.progress": { "done": number; "total": number };
  "projects.progress_label": undefined;
  "projects.regrouped_toast": { "group": string; "project": string };
  "projects.show_archived": { "count": number };
  "projects.status_active": undefined;
  "projects.status_archived": undefined;
  "projects.status_done": undefined;
  "projects.status_paused": undefined;
  "projects.subtasks": { "done": number; "total": number };
  "projects.title": undefined;
  "projects.undo": undefined;
  "projects.undo_failed": undefined;
  "projects.undone": undefined;
  "projects.why": undefined;
  "quick_capture.external": undefined;
  "quick_capture.mode": undefined;
  "quick_capture.mode_ai": undefined;
  "quick_capture.mode_plain": undefined;
  "quick_capture.open": undefined;
  "quick_capture.placeholder": undefined;
  "quick_capture.priority": { "priority": number };
  "quick_capture.save": undefined;
  "quick_capture.save_empty": undefined;
  "quick_capture.save_failed": undefined;
  "quick_capture.save_keys": { "keys": string };
  "quick_capture.save_no_workspace": undefined;
  "quick_capture.saved": undefined;
  "quick_capture.saved_note": undefined;
  "quick_capture.saved_offline": undefined;
  "quick_capture.text": undefined;
  "quick_capture.title": undefined;
  "quick_capture.undo": undefined;
  "quick_capture.undo_failed": undefined;
  "quick_capture.undone_note": undefined;
  "quick_capture.workspace": undefined;
  "quick_capture.workspace_auto": undefined;
  "quick_capture.workspace_choose": undefined;
  "quick_capture.workspace_none_found": undefined;
  "quick_capture.workspace_search": undefined;
  "report.details": undefined;
  "report.details_hint": undefined;
  "report.ids_title": undefined;
  "report.nothing_sent": undefined;
  "report.open": undefined;
  "report.private_note_later": undefined;
  "report.public_notice": undefined;
  "report.title": undefined;
  "settings.a11y_contrast": undefined;
  "settings.a11y_contrast_hint": undefined;
  "settings.a11y_device_note": undefined;
  "settings.a11y_earcons": undefined;
  "settings.a11y_earcons_hint": undefined;
  "settings.a11y_haptics": undefined;
  "settings.a11y_haptics_hint": undefined;
  "settings.a11y_motion": undefined;
  "settings.a11y_motion_hint": undefined;
  "settings.a11y_off": undefined;
  "settings.a11y_on": undefined;
  "settings.a11y_spoken": undefined;
  "settings.a11y_spoken_hint": undefined;
  "settings.a11y_spoken_waiting": undefined;
  "settings.a11y_text": undefined;
  "settings.a11y_text_default": undefined;
  "settings.a11y_text_hint": undefined;
  "settings.a11y_text_large": undefined;
  "settings.a11y_text_larger": undefined;
  "settings.a11y_text_largest": undefined;
  "settings.about_licence": undefined;
  "settings.about_source": undefined;
  "settings.about_version": undefined;
  "settings.about_version_unknown": undefined;
  "settings.address_form": undefined;
  "settings.address_form_enta": undefined;
  "settings.address_form_hadretak": undefined;
  "settings.address_form_hint": undefined;
  "settings.address_gender": undefined;
  "settings.address_gender_female": undefined;
  "settings.address_gender_hint": undefined;
  "settings.address_gender_male": undefined;
  "settings.address_gender_unset": undefined;
  "settings.agent_waiting": undefined;
  "settings.app_lock": undefined;
  "settings.bare_hour": undefined;
  "settings.bare_hour_ask": undefined;
  "settings.bare_hour_hint_ask": undefined;
  "settings.bare_hour_hint_waking": undefined;
  "settings.bare_hour_waking": undefined;
  "settings.day_rollover": undefined;
  "settings.day_rollover_fajr": undefined;
  "settings.day_rollover_hint": undefined;
  "settings.day_rollover_midnight": undefined;
  "settings.language": undefined;
  "settings.language_ar": undefined;
  "settings.language_en": undefined;
  "settings.month_end": undefined;
  "settings.month_end_value": undefined;
  "settings.nothing_chosen": undefined;
  "settings.numerals": undefined;
  "settings.numerals_arab": undefined;
  "settings.numerals_latn": undefined;
  "settings.open_linked": { "name": string };
  "settings.region_waiting": undefined;
  "settings.reply_voice": undefined;
  "settings.reply_voice_always": undefined;
  "settings.reply_voice_auto": undefined;
  "settings.reply_voice_hint": undefined;
  "settings.reply_voice_never": undefined;
  "settings.reply_voice_waiting": undefined;
  "settings.search": undefined;
  "settings.search_count": { "count": number };
  "settings.search_none": { "query": string };
  "settings.section_about": undefined;
  "settings.section_about_keywords": undefined;
  "settings.section_about_summary": undefined;
  "settings.section_accessibility": undefined;
  "settings.section_accessibility_keywords": undefined;
  "settings.section_accessibility_summary": undefined;
  "settings.section_account": undefined;
  "settings.section_account_keywords": undefined;
  "settings.section_account_summary": undefined;
  "settings.section_agent": undefined;
  "settings.section_agent_keywords": undefined;
  "settings.section_agent_summary": undefined;
  "settings.section_ai_models": undefined;
  "settings.section_ai_models_keywords": undefined;
  "settings.section_ai_models_summary": undefined;
  "settings.section_capture": undefined;
  "settings.section_capture_keywords": undefined;
  "settings.section_capture_summary": undefined;
  "settings.section_language": undefined;
  "settings.section_language_keywords": undefined;
  "settings.section_language_summary": undefined;
  "settings.section_notifications": undefined;
  "settings.section_notifications_keywords": undefined;
  "settings.section_notifications_summary": undefined;
  "settings.section_prayer": undefined;
  "settings.section_prayer_keywords": undefined;
  "settings.section_prayer_summary": undefined;
  "settings.section_privacy": undefined;
  "settings.section_privacy_keywords": undefined;
  "settings.section_privacy_summary": undefined;
  "settings.section_time": undefined;
  "settings.section_time_keywords": undefined;
  "settings.section_time_summary": undefined;
  "settings.section_usage": undefined;
  "settings.section_usage_keywords": undefined;
  "settings.section_usage_summary": undefined;
  "settings.section_workday": undefined;
  "settings.section_workday_keywords": undefined;
  "settings.section_workday_summary": undefined;
  "settings.section_workspaces": undefined;
  "settings.section_workspaces_keywords": undefined;
  "settings.section_workspaces_summary": undefined;
  "settings.sections": undefined;
  "settings.theme": undefined;
  "settings.theme_dark": undefined;
  "settings.theme_light": undefined;
  "settings.theme_system": undefined;
  "settings.time_zone": undefined;
  "settings.time_zone_change": undefined;
  "settings.time_zone_hint": undefined;
  "settings.time_zone_none": { "query": string };
  "settings.time_zone_search": undefined;
  "settings.time_zone_use_device": { "city": string };
  "settings.time_zone_value": { "city": string; "offset": string };
  "settings.travel_keep": { "city": string };
  "settings.travel_message": { "current": string; "device": string };
  "settings.travel_switch": { "city": string };
  "settings.travel_title": undefined;
  "settings.tts_speed": undefined;
  "settings.tts_speed_hint": undefined;
  "settings.tts_speed_other": { "speed": string };
  "settings.tts_speed_value": { "speed": string };
  "settings.tts_voice": undefined;
  "settings.tts_voice_default": undefined;
  "settings.tts_voice_hint": undefined;
  "settings.update_available": { "version": string };
  "settings.update_channel": undefined;
  "settings.update_channel_beta": undefined;
  "settings.update_channel_hint": undefined;
  "settings.update_channel_stable": undefined;
  "settings.update_check": undefined;
  "settings.update_checking": undefined;
  "settings.update_current": undefined;
  "settings.update_download": undefined;
  "settings.update_downloading": { "version": string };
  "settings.update_heading": undefined;
  "settings.update_install": undefined;
  "settings.update_installing": { "version": string };
  "settings.update_later": undefined;
  "settings.update_offline": undefined;
  "settings.update_problem_manual": undefined;
  "settings.update_problem_off": undefined;
  "settings.update_problem_refused": undefined;
  "settings.update_problem_unavailable": undefined;
  "settings.update_starting": undefined;
  "settings.update_uploading": undefined;
  "settings.week_end": undefined;
  "settings.week_end_value": { "weekday": string };
  "settings.week_monday": undefined;
  "settings.week_saturday": undefined;
  "settings.week_start": undefined;
  "settings.week_sunday": undefined;
  "shell.add_person": undefined;
  "shell.add_workspace": undefined;
  "shell.all_people": undefined;
  "shell.back": undefined;
  "shell.frame_failed": undefined;
  "shell.frame_retry": undefined;
  "shell.group_plan": undefined;
  "shell.group_reflect": undefined;
  "shell.group_system": undefined;
  "shell.inbox": undefined;
  "shell.inbox_empty": undefined;
  "shell.item": undefined;
  "shell.item_missing": undefined;
  "shell.me": undefined;
  "shell.me_empty": undefined;
  "shell.navigation": undefined;
  "shell.not_yet": undefined;
  "shell.people": undefined;
  "shell.people_empty": undefined;
  "shell.person": undefined;
  "shell.person_edit": undefined;
  "shell.person_merge": undefined;
  "shell.person_missing": undefined;
  "shell.person_names": undefined;
  "shell.portfolio": undefined;
  "shell.project": undefined;
  "shell.project_groups": undefined;
  "shell.project_missing": undefined;
  "shell.record_first": undefined;
  "shell.search": undefined;
  "shell.search_empty": undefined;
  "shell.settings": undefined;
  "shell.settings_empty": undefined;
  "shell.settings_section_soon": undefined;
  "shell.tags": undefined;
  "shell.tags_empty": undefined;
  "shell.today": undefined;
  "shell.today_empty": undefined;
  "shell.workspace": undefined;
  "shell.workspace_missing": undefined;
  "shell.workspaces": undefined;
  "shell.workspaces_empty": undefined;
  "shell.write_it": undefined;
  "sign_in.again": undefined;
  "sign_in.code": undefined;
  "sign_in.code_hint": undefined;
  "sign_in.code_invalid": undefined;
  "sign_in.code_wrong": undefined;
  "sign_in.email": undefined;
  "sign_in.email_invalid": undefined;
  "sign_in.intro": undefined;
  "sign_in.link_body": undefined;
  "sign_in.link_missing": undefined;
  "sign_in.link_title": undefined;
  "sign_in.link_used": undefined;
  "sign_in.other_email": undefined;
  "sign_in.passkey": undefined;
  "sign_in.passkey_cancelled": undefined;
  "sign_in.passkey_failed": undefined;
  "sign_in.passkeys": undefined;
  "sign_in.removed": undefined;
  "sign_in.resend": undefined;
  "sign_in.resent": undefined;
  "sign_in.send": undefined;
  "sign_in.sent_body": { "email": string };
  "sign_in.sent_title": undefined;
  "sign_in.sign_out": undefined;
  "sign_in.submit": undefined;
  "sign_in.title": undefined;
  "sign_in.to_sign_in": undefined;
  "speech.cost_rule": undefined;
  "speech.heading": undefined;
  "speech.intro": undefined;
  "speech.key_cancel": undefined;
  "speech.key_hint": undefined;
  "speech.key_invalid": undefined;
  "speech.key_label": undefined;
  "speech.key_none": undefined;
  "speech.key_remove": undefined;
  "speech.key_removed": undefined;
  "speech.key_replace": undefined;
  "speech.key_save": undefined;
  "speech.key_saved": undefined;
  "speech.key_set": { "time": string };
  "speech.name_azure": undefined;
  "speech.name_elevenlabs": undefined;
  "speech.name_google": undefined;
  "speech.name_soniox": undefined;
  "speech.no_master_key": undefined;
  "speech.off": undefined;
  "speech.on": undefined;
  "speech.region_hint": undefined;
  "speech.region_invalid": undefined;
  "speech.region_label": undefined;
  "speech.region_save": undefined;
  "speech.state_needs_key": undefined;
  "speech.state_needs_region": undefined;
  "speech.state_off": undefined;
  "speech.state_ready": undefined;
  "speech.switch_label": { "provider": string };
  "speech.test": undefined;
  "speech.test_about": undefined;
  "speech.test_empty_transcript": undefined;
  "speech.test_key_rejected": undefined;
  "speech.test_key_unreadable": undefined;
  "speech.test_ok": { "heard": string; "seconds": string };
  "speech.test_provider_error": undefined;
  "speech.test_rate_limited": undefined;
  "speech.test_request_rejected": undefined;
  "speech.test_timeout": undefined;
  "speech.test_unreachable": undefined;
  "switcher.failed": undefined;
  "switcher.manage": undefined;
  "switcher.no_match": { "query": string };
  "switcher.search": undefined;
  "switcher.shortcut": { "keys": string };
  "switcher.title": undefined;
  "switcher.unavailable": undefined;
  "sync.count": { "count": number };
  "sync.details": undefined;
  "sync.error": undefined;
  "sync.last_synced": undefined;
  "sync.lost_edits": { "date": string };
  "sync.never_synced": undefined;
  "sync.offline": undefined;
  "sync.offline_pending": { "count": number };
  "sync.pending": undefined;
  "sync.rejected_notice": { "count": number };
  "sync.status": undefined;
  "sync.sync_now": undefined;
  "sync.synced": undefined;
  "sync.syncing": undefined;
  "sync.title": undefined;
  "sync.update_required": undefined;
  "sync.waiting_for_update": { "count": number };
  "sync.waiting_for_update_hint": undefined;
  "tags.all_workspaces": undefined;
  "tags.cancel": undefined;
  "tags.delete": undefined;
  "tags.delete_message": { "count": number };
  "tags.delete_ok": undefined;
  "tags.delete_title": { "name": string };
  "tags.deleted_toast": { "name": string };
  "tags.empty": undefined;
  "tags.failed": undefined;
  "tags.intro": undefined;
  "tags.items": { "count": number };
  "tags.loading": undefined;
  "tags.merge": undefined;
  "tags.merge_already": { "count": number };
  "tags.merge_choose": { "name": string };
  "tags.merge_gone": { "from": string };
  "tags.merge_instead": { "name": string };
  "tags.merge_moving": { "count": number; "into": string };
  "tags.merge_ok": undefined;
  "tags.merge_ok_bulk": { "count": number };
  "tags.merge_targets": undefined;
  "tags.merge_title": { "from": string; "into": string };
  "tags.merge_total": { "count": number; "into": string };
  "tags.merged_toast": { "from": string; "into": string };
  "tags.more": { "name": string };
  "tags.name": undefined;
  "tags.name_required": undefined;
  "tags.name_taken": { "name": string };
  "tags.rename": undefined;
  "tags.rename_title": { "name": string };
  "tags.renamed_toast": { "name": string };
  "tags.save": undefined;
  "tags.undo": undefined;
  "tags.undo_failed": undefined;
  "tags.undone": undefined;
  "time_settings.asr": undefined;
  "time_settings.asr_method": undefined;
  "time_settings.asr_shafi": undefined;
  "time_settings.brief_time": undefined;
  "time_settings.close_day_time": undefined;
  "time_settings.day_period": undefined;
  "time_settings.days_off_heading": undefined;
  "time_settings.days_off_hint": undefined;
  "time_settings.days_off_last": undefined;
  "time_settings.days_off_none": undefined;
  "time_settings.dhuhr": undefined;
  "time_settings.fajr": undefined;
  "time_settings.holiday_may_move": undefined;
  "time_settings.holiday_range": { "end": string; "start": string };
  "time_settings.holidays_heading": undefined;
  "time_settings.holidays_hint": undefined;
  "time_settings.hour": undefined;
  "time_settings.isha": undefined;
  "time_settings.jumuah": undefined;
  "time_settings.maghrib": undefined;
  "time_settings.method": undefined;
  "time_settings.method_egyptian": undefined;
  "time_settings.minute": undefined;
  "time_settings.next": undefined;
  "time_settings.prayer_heading": undefined;
  "time_settings.prayer_hidden": undefined;
  "time_settings.quiet_hours_heading": undefined;
  "time_settings.quiet_hours_hint": undefined;
  "time_settings.review_after": { "duration": string; "prayer": string; "weekday": string };
  "time_settings.review_at": { "time": string; "weekday": string };
  "time_settings.review_before": { "duration": string; "prayer": string; "weekday": string };
  "time_settings.review_heading": undefined;
  "time_settings.rituals_heading": undefined;
  "time_settings.save": { "name": string; "time": string };
  "time_settings.saved": undefined;
  "time_settings.today_in": { "city": string };
  "time_settings.waiting": undefined;
  "tools.items.set_status": { "count": number; "status": string };
  "tools.people.create": { "name": string };
  "tools.people.get": undefined;
  "tools.people.merge": { "count": number };
  "tools.people.search": { "query": string };
  "tools.people.update": { "count": number };
  "tools.projects.create": { "name": string };
  "tools.projects.list": undefined;
  "tools.projects.move": undefined;
  "tools.projects.set_status": { "status": string };
  "tools.projects.update": { "count": number };
  "tools.projects.update_and_set_status": { "count": number; "status": string };
  "tools.tags.apply": { "count": number; "tag": string };
  "tools.tags.remove": { "count": number; "tag": string };
  "vocabulary_kinds.brand": undefined;
  "vocabulary_kinds.jargon": undefined;
  "vocabulary_kinds.place": undefined;
  "vocabulary_kinds.product": undefined;
  "when.explain": { "date": string; "phrase": string };
  "when.explain_before": { "date": string; "phrase": string };
  "when.explain_by": { "date": string; "phrase": string };
  "when.explain_calendar_unconfirmed": { "event": "eid" | "other" };
  "when.explain_dst": { "shift": "other" | "skipped"; "time": string };
  "when.explain_fuzzy": { "phrase": string };
  "when.explain_holiday_unconfirmed": undefined;
  "when.explain_not_workday": { "date": string; "phrase": string; "weekday": string };
  "when.explain_rollover_today": { "date": string; "phrase": string };
  "when.explain_rollover_tomorrow": { "date": string; "phrase": string };
  "when.explain_week_end": { "date": string; "phrase": string };
  "when.explain_week_start": { "date": string; "phrase": string };
  "when.explain_window": { "from": string; "phrase": string; "time": string; "to": string };
  "when.option": { "date": string; "which": "later" | "nearer" | "other" };
  "when.question": { "first": string; "second": string };
  "work_week.apply_all": undefined;
  "work_week.change_hours": { "weekday": string };
  "work_week.day_off": undefined;
  "work_week.days_label": undefined;
  "work_week.different": undefined;
  "work_week.discard": undefined;
  "work_week.done": undefined;
  "work_week.end": undefined;
  "work_week.follows_mine": undefined;
  "work_week.follows_saved": { "name": string };
  "work_week.hours_label": undefined;
  "work_week.hours_of": { "weekday": string };
  "work_week.hours_value": { "end": string; "start": string };
  "work_week.hours_value_next_day": { "end": string; "start": string };
  "work_week.mine_heading": undefined;
  "work_week.mine_hint": undefined;
  "work_week.own": undefined;
  "work_week.problem_no_workday": undefined;
  "work_week.problem_same_time": undefined;
  "work_week.save": undefined;
  "work_week.saved": undefined;
  "work_week.start": undefined;
  "work_week.waiting": undefined;
  "work_week.workspace_hours": { "name": string };
  "work_week.workspaces_heading": undefined;
  "work_week.workspaces_hint": undefined;
  "work_week.workspaces_none": undefined;
  "workspace_colors.amber": undefined;
  "workspace_colors.blue": undefined;
  "workspace_colors.green": undefined;
  "workspace_colors.lime": undefined;
  "workspace_colors.orange": undefined;
  "workspace_colors.pink": undefined;
  "workspace_colors.purple": undefined;
  "workspace_colors.red": undefined;
  "workspace_colors.sky": undefined;
  "workspace_colors.slate": undefined;
  "workspace_colors.teal": undefined;
  "workspace_colors.violet": undefined;
  "workspace_icons.briefcase": undefined;
  "workspace_icons.building_2": undefined;
  "workspace_icons.camera": undefined;
  "workspace_icons.car": undefined;
  "workspace_icons.code": undefined;
  "workspace_icons.coffee": undefined;
  "workspace_icons.factory": undefined;
  "workspace_icons.graduation_cap": undefined;
  "workspace_icons.hammer": undefined;
  "workspace_icons.heart": undefined;
  "workspace_icons.house": undefined;
  "workspace_icons.megaphone": undefined;
  "workspace_icons.palette": undefined;
  "workspace_icons.plane": undefined;
  "workspace_icons.scale": undefined;
  "workspace_icons.scissors": undefined;
  "workspace_icons.shirt": undefined;
  "workspace_icons.shopping_cart": undefined;
  "workspace_icons.sprout": undefined;
  "workspace_icons.stethoscope": undefined;
  "workspace_icons.store": undefined;
  "workspace_icons.truck": undefined;
  "workspace_icons.user": undefined;
  "workspace_icons.utensils": undefined;
  "workspace_icons.wallet": undefined;
  "workspaces.archive": undefined;
  "workspaces.archived_badge": undefined;
  "workspaces.archived_hint": undefined;
  "workspaces.archived_title": undefined;
  "workspaces.archived_toast": { "name": string };
  "workspaces.color": undefined;
  "workspaces.create": undefined;
  "workspaces.created_toast": { "name": string };
  "workspaces.delete_message": undefined;
  "workspaces.delete_ok": undefined;
  "workspaces.delete_permanently": undefined;
  "workspaces.delete_title": { "name": string };
  "workspaces.edit": undefined;
  "workspaces.empty_message": undefined;
  "workspaces.empty_title": undefined;
  "workspaces.icon": undefined;
  "workspaces.loading": undefined;
  "workspaces.more": { "name": string };
  "workspaces.move_down": undefined;
  "workspaces.move_up": undefined;
  "workspaces.name": undefined;
  "workspaces.name_alt": undefined;
  "workspaces.name_alt_hint": undefined;
  "workspaces.name_hint": undefined;
  "workspaces.name_required": undefined;
  "workspaces.name_taken": undefined;
  "workspaces.new": undefined;
  "workspaces.order_failed": undefined;
  "workspaces.personal": undefined;
  "workspaces.restore": undefined;
  "workspaces.restored_toast": { "name": string };
  "workspaces.save": undefined;
  "workspaces.saved_toast": undefined;
  "workspaces.sheet_edit": undefined;
  "workspaces.sheet_new": undefined;
  "workspaces.term": undefined;
  "workspaces.term_add": undefined;
  "workspaces.term_kind": undefined;
  "workspaces.term_remove": { "term": string };
  "workspaces.term_required": undefined;
  "workspaces.term_taken": undefined;
  "workspaces.term_too_many_variants": { "max": number };
  "workspaces.term_variant_too_long": { "max": number };
  "workspaces.term_variants": undefined;
  "workspaces.term_variants_hint": undefined;
  "workspaces.title": undefined;
  "workspaces.vocabulary": undefined;
  "workspaces.vocabulary_count": { "count": number; "max": number };
  "workspaces.vocabulary_empty": undefined;
  "workspaces.vocabulary_full": { "max": number };
  "workspaces.vocabulary_hint": undefined;
}

export const catalogs: Record<'ar' | 'en', Record<keyof Messages, string>> = {
  ar: {
    "ai_models.add_fallback": "إضافة نموذج احتياطي",
    "ai_models.back": "كل المهام",
    "ai_models.batch": "دفعات",
    "ai_models.budget_fallback": "لما الميزانية تخلص: {name}",
    "ai_models.cancel": "إلغاء",
    "ai_models.capability.audio_in": "سماع الصوت",
    "ai_models.capability.audio_out": "الكلام",
    "ai_models.capability.embeddings": "التضمين",
    "ai_models.capability.image_in": "قراءة الصور",
    "ai_models.capability.long_ctx": "سياق طويل",
    "ai_models.capability.structured": "مخرجات منظمة",
    "ai_models.capability.temperature": "درجة الحرارة",
    "ai_models.capability.tools": "الأدوات",
    "ai_models.chain_heading": "سلسلة النماذج",
    "ai_models.chain_hint": "أول نموذج هو اللي بيرد. لو فشل، اللي بعده في القائمة بيجرب، بالترتيب.",
    "ai_models.change_primary": "تغيير النموذج الأساسي",
    "ai_models.choose_fallback": "اختيار نموذج احتياطي",
    "ai_models.choose_primary": "اختيار النموذج الأساسي",
    "ai_models.context": "سياق {tokens} ألف",
    "ai_models.eval_below_floor": "التقييم {score, number}، تحت الحد الأدنى",
    "ai_models.eval_not_evaluated": "غير مُقيَّم",
    "ai_models.eval_score": "التقييم {score, number}",
    "ai_models.fallback": "احتياطي {position, number}",
    "ai_models.fallback_down": "تأخير {model}",
    "ai_models.fallback_remove": "إزالة {model}",
    "ai_models.fallback_up": "تقديم {model}",
    "ai_models.fallbacks_full": "السلسلة فيها 3 نماذج احتياطية بالكتير.",
    "ai_models.fallbacks_none": "مفيش نموذج احتياطي: لو النموذج الأساسي فشل، المهمة بتستنى.",
    "ai_models.intro": "اختيار النموذج اللي ورا كل مهمة ذكاء اصطناعي. كل نموذج بيظهر بسعره وسياقه وآخر تقييم ليه في المهمة.",
    "ai_models.latency.l0": "تفاعلي",
    "ai_models.latency.l1": "خطوة معالجة",
    "ai_models.latency.l2": "في الخلفية",
    "ai_models.latency.l3": "خلال يوم",
    "ai_models.layer.default": "الافتراضي",
    "ai_models.layer.env": "الخادم",
    "ai_models.layer.tenant": "اختيارك",
    "ai_models.loading": "جاري تحميل المهام…",
    "ai_models.max_tokens": "أقصى عدد توكنز للرد",
    "ai_models.max_tokens_hint": "لحد {max, number}. فاضي = حد المهمة.",
    "ai_models.max_tokens_invalid": "رقم صحيح من 1 لـ {max, number}.",
    "ai_models.models_empty": "مفيش نموذج بيطابق.",
    "ai_models.models_more": "و{count, number} كمان. البحث بيضيّق القائمة.",
    "ai_models.models_search": "البحث في النماذج",
    "ai_models.needs_online": "الإعدادات دي بتشتغل بالإنترنت بس.",
    "ai_models.no_model.greedy": "كود عادي من غير نموذج",
    "ai_models.no_model.pause": "إيقاف لحد الشهر الجاي",
    "ai_models.no_model.template": "نص ثابت",
    "ai_models.params_heading": "الإعدادات الفنية",
    "ai_models.price": "{input} دخل · {output} خرج لكل مليون توكن",
    "ai_models.price_speech": "السعر حسب الاستخدام",
    "ai_models.primary": "النموذج الأساسي",
    "ai_models.problem.default_chain": "السلسلة الافتراضية هي اللي شغالة",
    "ai_models.problem.missing_capability": "مايقدرش يعمل المهمة دي",
    "ai_models.problem.model_gone": "مبقاش متاح",
    "ai_models.problem.only_for_speech": "للكلام بس",
    "ai_models.problem.provider_not_set_up": "المزود مش متجهز",
    "ai_models.problem.unknown_model": "نموذج غير معروف",
    "ai_models.prompt_version": "إصدار التعليمات {version}",
    "ai_models.purpose.agent_chat": "ردود المساعد، مع قراءة حاجاتك وتعديلها.",
    "ai_models.purpose.agent_chat_deep": "ردود المساعد اللي فيها تفكير أكتر.",
    "ai_models.purpose.agent_summarize": "ملخص قصير وعنوان لمحادثة طويلة مع المساعد.",
    "ai_models.purpose.agent_tool_use": "مهام مجدولة وتعديلات بالجملة بيعملها المساعد من غير محادثة.",
    "ai_models.purpose.brief_morning_script": "كتابة ملخص الصبح المسموع في دقيقتين.",
    "ai_models.purpose.close_day": "ملخص اللي اتعمل واللي اتأجل وليه.",
    "ai_models.purpose.detect_conflicts": "شرح التعارض بين الأنشطة والأهداف اللي مش واخدة وقت.",
    "ai_models.purpose.extract_datetime": "قراءة تعبير تاريخ أو وقت القواعد الجاهزة ماقدرتش عليه.",
    "ai_models.purpose.extract_image": "قراءة لقطات الشاشة والفواتير والسبورات وصور المستندات.",
    "ai_models.purpose.extract_items": "تحويل التسجيل لمهام وملاحظات وتذكيرات بتفاصيلها.",
    "ai_models.purpose.goal_breakdown": "تقسيم الهدف لمراحل وعادات.",
    "ai_models.purpose.goal_match": "اقتراح الهدف اللي المهمة تبعه.",
    "ai_models.purpose.intent_whatsapp": "تحديد هل رسالة WhatsApp تسجيل ولا أمر ولا رد.",
    "ai_models.purpose.letter_monthly": "كتابة ملخص الشهر وأنماطه.",
    "ai_models.purpose.nudge_compose": "كتابة تنبيه واحد قصير ومحدد.",
    "ai_models.purpose.parse_email": "تحويل إيميل متحوّل لتسجيل.",
    "ai_models.purpose.plan_daily": "تخطيط اليوم حسب الطاقة والصلوات وآخر المواعيد.",
    "ai_models.purpose.pulse_business": "كتابة نبض الأسبوع لكل نشاط.",
    "ai_models.purpose.review_season": "محادثة بداية ونهاية موسم الـ12 أسبوع.",
    "ai_models.purpose.review_weekly": "محادثة المراجعة الأسبوعية، والخطة قصاد اللي حصل.",
    "ai_models.purpose.route_workspace": "نقل الحاجة لمساحة العمل والمشروع الصح.",
    "ai_models.purpose.search_rewrite": "تحويل السؤال لكلمات بحث وفلاتر.",
    "ai_models.purpose.stt_diarize": "تفريغ تسجيل طويل وتمييز المتكلمين.",
    "ai_models.purpose.stt_transcribe": "تحويل التسجيل الصوتي لكلامه بالظبط.",
    "ai_models.purpose.stt_utterance": "سماع أمر أو رد قصير.",
    "ai_models.purpose.summarize_meeting": "القرارات والمهام لكل شخص والمتابعات من الاجتماع.",
    "ai_models.purpose.text_cleanup": "علامات الترقيم والحشو وتحويل الفرانكو لحروف عربي.",
    "ai_models.purpose.tts_speak": "قراءة الردود وملخص الصبح بصوت عالي باللهجة المصرية.",
    "ai_models.purpose.wrapped_yearly": "حكاية سنتك.",
    "ai_models.reasoning": "التفكير",
    "ai_models.reasoning_level.high": "عالي",
    "ai_models.reasoning_level.low": "قليل",
    "ai_models.reasoning_level.medium": "متوسط",
    "ai_models.reasoning_level.minimal": "أقل حاجة",
    "ai_models.reasoning_level.off": "مقفول",
    "ai_models.requires": "المطلوب: {list}",
    "ai_models.reset": "رجوع للافتراضي",
    "ai_models.reset_done": "رجع للافتراضي",
    "ai_models.retry": "إعادة المحاولة",
    "ai_models.save": "حفظ",
    "ai_models.saved": "اتحفظ",
    "ai_models.task.agent_chat": "محادثة المساعد",
    "ai_models.task.agent_chat_deep": "المساعد، الأسئلة الأصعب",
    "ai_models.task.agent_summarize": "ملخص المحادثة",
    "ai_models.task.agent_tool_use": "شغل المساعد في الخلفية",
    "ai_models.task.brief_morning_script": "نص ملخص الصبح",
    "ai_models.task.close_day": "قفل اليوم",
    "ai_models.task.detect_conflicts": "التعارضات",
    "ai_models.task.extract_datetime": "التواريخ والمواعيد",
    "ai_models.task.extract_image": "الصور",
    "ai_models.task.extract_items": "استخراج الحاجات",
    "ai_models.task.goal_breakdown": "تقسيم الهدف",
    "ai_models.task.goal_match": "ربط بالهدف",
    "ai_models.task.intent_whatsapp": "رسايل WhatsApp",
    "ai_models.task.letter_monthly": "الرسالة الشهرية",
    "ai_models.task.nudge_compose": "التنبيهات",
    "ai_models.task.parse_email": "البريد الوارد",
    "ai_models.task.plan_daily": "خطة اليوم",
    "ai_models.task.pulse_business": "نبض النشاط",
    "ai_models.task.review_season": "مراجعة الموسم",
    "ai_models.task.review_weekly": "المراجعة الأسبوعية",
    "ai_models.task.route_workspace": "اختيار مساحة العمل",
    "ai_models.task.search_rewrite": "أسئلة البحث",
    "ai_models.task.stt_diarize": "تفريغ الاجتماعات",
    "ai_models.task.stt_transcribe": "التفريغ",
    "ai_models.task.stt_utterance": "الأوامر الصوتية القصيرة",
    "ai_models.task.summarize_meeting": "ملخص الاجتماع",
    "ai_models.task.text_cleanup": "تنظيف النص",
    "ai_models.task.tts_speak": "الصوت",
    "ai_models.task.wrapped_yearly": "حصاد السنة",
    "ai_models.tasks_heading": "المهام",
    "ai_models.temperature": "درجة الحرارة",
    "ai_models.temperature_hint": "من 0 لـ 2. فاضي = الافتراضي بتاع النموذج.",
    "ai_models.temperature_invalid": "رقم من 0 لـ 2.",
    "ai_models.try.choose": "اختيار نموذج للتجربة",
    "ai_models.try.choose_title": "اختيار نموذج للتجربة",
    "ai_models.try.compare.cheaper": "أرخص من النموذج الحالي",
    "ai_models.try.compare.dearer": "أغلى من النموذج الحالي",
    "ai_models.try.compare.same": "تقريبًا نفس تكلفة النموذج الحالي",
    "ai_models.try.cost": "{cost} لكل {runs, number} تشغيل",
    "ai_models.try.cost_estimated": "{cost} لكل {runs, number} تشغيل، تقديري",
    "ai_models.try.cost_unknown": "التكلفة لسه مش معروفة",
    "ai_models.try.current": "النموذج الحالي",
    "ai_models.try.failed": "مفيش رد ينفع ({code})",
    "ai_models.try.heading": "تجربة نموذج",
    "ai_models.try.hint": "بتشغّل ملاحظة متألفة على النموذج الأساسي الحالي وعلى نموذج تاني، علشان تتقارن الردود والتكلفة والسرعة قبل الحفظ. التجربة بتتحسب من ميزانية الذكاء الاصطناعي للشهر ده.",
    "ai_models.try.latency": "{ms, number} مللي ثانية",
    "ai_models.try.model": "النموذج تحت التجربة: {model}",
    "ai_models.try.model_none": "لسه مفيش نموذج متختار للتجربة.",
    "ai_models.try.open": "تجربة نموذج",
    "ai_models.try.requests": "عدد الطلبات: {count, number}",
    "ai_models.try.results": "الردود جنب بعض",
    "ai_models.try.run": "تشغيل الاتنين",
    "ai_models.try.same_model": "ده النموذج الأساسي الحالي، فالجهتين بيعرضوا نفس التشغيل.",
    "ai_models.try.samples": "ملاحظة للتجربة",
    "ai_models.try.samples_loading": "جاري تحميل الملاحظات…",
    "ai_models.try.samples_none": "المهمة دي لسه مالهاش ملاحظة محفوظة للتجربة، فمينفعش تتجرب هنا.",
    "ai_models.try.source.typed": "مكتوبة",
    "ai_models.try.source.voice": "متسجّلة بالصوت",
    "ai_models.try.tokens": "{input, number} توكن داخل، {output, number} خارج",
    "ai_models.try.tried": "النموذج تحت التجربة",
    "ai_models.unevaluated_body": "النماذج دي ملهاش نتيجة تقييم في المهمة دي، فمحدش عارف أداءها: {models}. التغيير بيتسجل.",
    "ai_models.unevaluated_confirm": "استخدام على أي حال",
    "ai_models.unevaluated_title": "استخدام نموذج ما اتقيّمش؟",
    "ai_models.zdr": "ZDR",
    "alerts.action": "مراجعة الأجهزة",
    "alerts.count": "عدد الأحداث: {count, number}",
    "alerts.device": "الجهاز: {device}",
    "alerts.device_none": "الجهاز: ليس جهازًا واحدًا",
    "alerts.intro": "رصد دوّن حدثًا أمنيًا. التفاصيل أدناه رموز وأوقات فقط.",
    "alerts.kind": "الحدث: {kind}",
    "alerts.network": "الشبكة: {network}",
    "alerts.runbook": "الخطوات: {url}",
    "alerts.subject_capture_credential_reuse": "استُخدمت بيانات التقاط منسوخة",
    "alerts.subject_grants": "صلاحية جديدة على هذا الحساب",
    "alerts.subject_other": "تنبيه أمني",
    "alerts.subject_probe_credential_misuse": "رُفضت بيانات المسبار",
    "alerts.subject_rate_limit": "رُفضت طلبات كثيرة",
    "alerts.subject_rejected_inbound": "رُفضت رسائل من الخارج",
    "alerts.subject_sign_in_failures": "محاولات دخول فاشلة كثيرة",
    "alerts.subject_token_reuse": "استُخدم رمز دخول قديم",
    "alerts.summary_intro": "وصلت تنبيهات أمنية أكثر مما يمكن إرساله في رسالة لكل تنبيه. هي مدرجة أدناه، وكلها في سجل النشاط الأمني.",
    "alerts.summary_line": "{kind}: {time}",
    "alerts.summary_subject": "{count, plural, zero {لا تنبيهات أمنية أخرى} one {تنبيه أمني آخر} two {تنبيهان أمنيان آخران} few {# تنبيهات أمنية أخرى} many {# تنبيهًا أمنيًا آخر} other {# تنبيه أمني آخر}}",
    "alerts.when": "الوقت: {time}",
    "app.close": "اقفل",
    "app.language_later": "هيتطبّق بعد ما التسجيل يخلص",
    "app.name": "دوّن",
    "app.safari_storage": "{gender, select, m {سفاري بيمسح بيانات أي موقع متفتحش ٧ أيام، ومعاها التعديلات اللي لسه متبعتتش. ثبّت دوّن كتطبيق (مشاركة ← إضافة إلى الشاشة الرئيسية، أو ملف ← إضافة إلى Dock)، أو استخدم تطبيق الكمبيوتر.} f {سفاري بيمسح بيانات أي موقع متفتحش ٧ أيام، ومعاها التعديلات اللي لسه متبعتتش. ثبّتي دوّن كتطبيق (مشاركة ← إضافة إلى الشاشة الرئيسية، أو ملف ← إضافة إلى Dock)، أو استخدمي تطبيق الكمبيوتر.} other {سفاري بيمسح بيانات أي موقع متفتحش ٧ أيام، ومعاها التعديلات اللي لسه متبعتتش. الأفضل تثبيت دوّن كتطبيق (مشاركة ← إضافة إلى الشاشة الرئيسية، أو ملف ← إضافة إلى Dock)، أو استخدام تطبيق الكمبيوتر.}}",
    "app.safari_storage_hide": "تمام",
    "auth.burst_body": "طُلب رابط دخول لهذا الحساب 5 مرات خلال ساعة. إذا لم تكن الطلبات معروفة، يمكن تجاهل رسائلها: لا يمكن الدخول بدون الرابط أو الكود.",
    "auth.burst_subject": "طلبات دخول كثيرة لهذا الحساب",
    "auth.change_body": "تم تغيير إعداد أمان في هذا الحساب الآن، بعد تأكيد على أحد أجهزته. إذا لم يكن ذلك معروفًا، يمكن تسجيل الخروج من كل الأجهزة من الإعدادات ومراجعة الأجهزة.",
    "auth.change_subject": "تم تغيير إعداد أمان",
    "auth.link_action": "تسجيل الدخول",
    "auth.link_code": "كود الدخول: {code}",
    "auth.link_how": "يمكن كتابة الكود في التطبيق، أو الضغط على الزر. الكود والرابط صالحان مرة واحدة لمدة 15 دقيقة.",
    "auth.link_ignore": "إذا لم يكن الطلب معروفًا، يمكن تجاهل هذه الرسالة.",
    "auth.link_subject": "تسجيل الدخول إلى دوّن",
    "auth.locked_body": "حد بيحاول يدخل الحساب بكود — الكود اتقفل 24 ساعة. رابط آخر رسالة دخول ما زال يعمل.",
    "auth.locked_subject": "الدخول بالكود مقفل 24 ساعة",
    "auth.other_device_body": "استُخدم رابط الدخول على جهاز غير الذي طلبه. إذا لم يكن ذلك معروفًا، يمكن إلغاء هذا الجهاز من الإعدادات.",
    "auth.other_device_subject": "تسجيل دخول من جهاز آخر",
    "auth.reuse_body": "استُخدم رمز دخول قديم لأحد الأجهزة، فأُلغي تسجيل الدخول عليه احتياطًا. البيانات على الجهاز محفوظة، ويلزم تسجيل الدخول عليه مرة أخرى. إذا لم يكن ذلك متوقعًا، يمكن مراجعة الأجهزة من الإعدادات.",
    "auth.reuse_subject": "أُلغي تسجيل الدخول على أحد الأجهزة",
    "auth.step_up_code": "كود التأكيد: {code}",
    "auth.step_up_how": "يُكتب الكود في التطبيق الذي طلبه. صالح مرة واحدة لمدة 15 دقيقة.",
    "auth.step_up_ignore": "إذا لم يكن الطلب معروفًا، فقد يكون أحد الأجهزة المسجلة مستخدمًا من شخص آخر: يمكن مراجعة الأجهزة من الإعدادات.",
    "auth.step_up_subject": "تأكيد تغيير في دوّن",
    "calendar.action_earlier_day": "رجّعه يوم",
    "calendar.action_earlier_time": "قدّمه ربع ساعة",
    "calendar.action_later_day": "انقله يوم لقدام",
    "calendar.action_later_time": "أخّره ربع ساعة",
    "calendar.action_longer": "طوّله ربع ساعة",
    "calendar.action_open": "فتح",
    "calendar.action_shorter": "قصّره ربع ساعة",
    "calendar.actions": "إجراءات {title}",
    "calendar.all_day": "طول اليوم",
    "calendar.continues": "{when}، مكمّل",
    "calendar.day_label": "{date}{off, select, yes {، أجازة} other {}}، {count, plural, =0 {مفيش حاجة} zero {مفيش حاجة} one {حاجة واحدة} two {حاجتين} few {# حاجات} many {# حاجة} other {# حاجة}}",
    "calendar.day_off": "أجازة",
    "calendar.empty": "مفيش حاجة في الأيام دي لسه.",
    "calendar.entry_label": "{title}، {kind, select, event {موعد} task {مهمة} deadline {ميعاد تسليم} other {من تقويم تاني}}، {when}{done, select, yes {، خلصت} other {}}",
    "calendar.failed": "النقل ما تمّش، ومفيش حاجة اتغيّرت.",
    "calendar.fewer": "اعرض أقل",
    "calendar.head_label": "{shown}، {label}",
    "calendar.more": "+{count, number}",
    "calendar.more_label": "{count, plural, zero {# حاجة كمان} one {# حاجة كمان} two {# حاجة كمان} few {# حاجات كمان} many {# حاجة كمان} other {# حاجة كمان}}، افتح اليوم",
    "calendar.more_show_label": "{count, plural, zero {# حاجة كمان} one {# حاجة كمان} two {# حاجة كمان} few {# حاجات كمان} many {# حاجة كمان} other {# حاجة كمان}}، اعرضها كلها",
    "calendar.move_to": "نقل إلى",
    "calendar.moved": "اتنقلت لـ{day}",
    "calendar.next": "التالي",
    "calendar.open": "التقويم",
    "calendar.previous": "السابق",
    "calendar.projects": "المشاريع",
    "calendar.range": "{from} – {to}",
    "calendar.read_only": "دي ما تتنقلش من هنا.",
    "calendar.time_range": "من {from} لـ{to}",
    "calendar.today": "النهارده",
    "calendar.undo": "تراجع",
    "calendar.undone": "النقل اتلغى",
    "calendar.view_day": "يوم",
    "calendar.view_month": "شهر",
    "calendar.view_three_days": "3 أيام",
    "calendar.view_week": "أسبوع",
    "calendar.views": "عرض التقويم",
    "capture.suggestion_also": "اسمه برضه {name}",
    "capture.suggestion_new_person": "شخص جديد؟ «{name}»",
    "capture.suggestion_new_tag": "تاج جديد «{name}»",
    "capture.suggestions": "اقتراحات",
    "captures.action.discard": "حذف التسجيل",
    "captures.action.record_again": "تسجيل جديد",
    "captures.action.retry": "إعادة المحاولة",
    "captures.failure_body.audio_missing": "{gender, select, m {الملف اتمسح من الجهاز قبل ما يترفع، فمفيش حاجة تتحوّل لنص. لو فاكر اللي قلته، سجّله تاني.} f {الملف اتمسح من الجهاز قبل ما يترفع، فمفيش حاجة تتحوّل لنص. لو فاكرة اللي قلتيه، سجّليه تاني.} other {الملف اتمسح من الجهاز قبل ما يترفع، فمفيش حاجة تتحوّل لنص. ممكن تسجيل الفكرة من جديد.}}",
    "captures.failure_body.empty_audio": "{gender, select, m {لو كنت بتتكلم، سجّل تاني وقرّب الموبايل منك.} f {لو كنتي بتتكلمي، سجّلي تاني وقرّبي الموبايل منك.} other {لو كان فيه كلام، ممكن تسجيل جديد والموبايل أقرب.}}",
    "captures.failure_body.media_rejected": "الملف مش بصيغة صوت معروفة أو أكبر من الحد المسموح. الملف الأصلي محفوظ، وممكن إعادة المحاولة.",
    "captures.failure_body.no_zdr_provider": "التسجيل ده فيه صوت ناس تانية، فبيتبعت بس لخدمة مابتحتفظش بأي حاجة منه، ومفيش خدمة زي دي متاحة دلوقتي. الصوت محفوظ ومااتبعتش لحد، وممكن إعادة المحاولة بعدين.",
    "captures.failure_body.stt_failed": "خدمة تحويل الصوت لنص ماقدرتش تخلّص دلوقتي. الصوت محفوظ، وممكن إعادة المحاولة بعد شوية.",
    "captures.failure_body.stt_partial": "الباقي اتحوّل لنص ومستني مراجعة. إعادة المحاولة بتحوّل الجزء الناقص بس.",
    "captures.failure_body.unknown": "الصوت محفوظ. ممكن سماعه أو إعادة المحاولة.",
    "captures.failure_title.audio_missing": "الصوت مش موجود على الجهاز",
    "captures.failure_title.empty_audio": "التسجيل فاضي — مفيش كلام اتسمع",
    "captures.failure_title.media_rejected": "الملف ده ماينفعش يتفتح",
    "captures.failure_title.no_zdr_provider": "مفيش مزوّد آمن يحوّل الصوت ده لنص دلوقتي",
    "captures.failure_title.stt_failed": "التسجيل ماتحوّلش لنص",
    "captures.failure_title.stt_partial": "جزء من التسجيل ماتحوّلش لنص",
    "captures.failure_title.unknown": "تعذّر فهم التسجيل",
    "captures.slow.attempt": "المحاولة رقم {count, number}",
    "captures.slow.body": "كل تسجيل بيعدّي على كذا خطوة: تجهيز الصوت، تحويله لنص، فهمه، وتوزيعه على مكانه. الخطوة الحالية مكتوبة فوق. لما النت يكون ضعيف أو الخدمة زحمة بياخد وقت أطول، والتسجيل محفوظ في كل الأحوال.",
    "captures.slow.offline": "الجهاز مش متصل دلوقتي. التسجيل محفوظ عليه، وهيكمّل أول ما النت يرجع.",
    "captures.slow.title": "ليه واخد وقت؟",
    "captures.state.cleaning": "بيترتّب النص…",
    "captures.state.extracting": "بيتفهم…",
    "captures.state.failed": "ما اتعالجش",
    "captures.state.filed": "اتسجلت ✓",
    "captures.state.needs_review": "مستني مراجعة",
    "captures.state.normalizing": "بيجهّز الصوت…",
    "captures.state.pending": "مستني دوره…",
    "captures.state.routing": "بيتوزّع على مكانه…",
    "captures.state.transcribing": "بيتحوّل لنص…",
    "captures.transcript.audio_deleted": "{days, plural, zero {الصوت اتمسح — النص لسه موجود} one {الصوت اتمسح بعد يوم — النص لسه موجود} two {الصوت اتمسح بعد يومين — النص لسه موجود} few {الصوت اتمسح بعد # أيام — النص لسه موجود} many {الصوت اتمسح بعد # يوم — النص لسه موجود} other {الصوت اتمسح بعد # يوم — النص لسه موجود}}",
    "captures.transcript.empty": "مفيش نص في التسجيل ده",
    "captures.transcript.local_audio": "الصوت من الجهاز — لسه ماترفعش",
    "captures.transcript.low_confidence": "كلمة مش أكيدة",
    "captures.transcript.no_timing": "مفيش توقيت دقيق للتسجيل ده",
    "captures.transcript.pause": "إيقاف مؤقت",
    "captures.transcript.pending": "النص هيظهر هنا أول ما التحويل يخلص.",
    "captures.transcript.play": "تشغيل",
    "captures.transcript.retranscribe": "إعادة التحويل لنص",
    "captures.transcript.show_clean": "النص المرتّب",
    "captures.transcript.show_raw": "النص الأصلي",
    "captures.transcript.title": "النص",
    "dates.add_time": "إضافة وقت",
    "dates.chip": "{date} · {relative}",
    "dates.clear": "إزالة الميعاد",
    "dates.close": "إغلاق",
    "dates.day_off": "يوم إجازة",
    "dates.day_period": "صباحًا أو مساءً",
    "dates.done": "تم",
    "dates.due": "ميعاد التسليم",
    "dates.hour": "الساعة",
    "dates.minute": "الدقائق",
    "dates.next_month": "الشهر التالي",
    "dates.none": "من غير ميعاد",
    "dates.previous_month": "الشهر السابق",
    "dates.quick": "اختيارات سريعة",
    "dates.quick_after_dhuhr": "بعد الضهر",
    "dates.quick_after_eid": "بعد العيد",
    "dates.quick_next_week": "الأسبوع الجاي",
    "dates.quick_tomorrow": "بكرة",
    "dates.quick_week_end": "آخر الأسبوع",
    "dates.remove_time": "إزالة الوقت",
    "dates.today": "النهارده",
    "devices.cancel": "إبقاء الجهاز",
    "devices.current": "الجهاز ده",
    "devices.empty": "مفيش جهاز تاني مسجّل دخوله.",
    "devices.heading": "الأجهزة المسجّل دخولها",
    "devices.intro": "إزالة جهاز ضاع أو مبقاش مستخدم. للخروج من الجهاز ده: تسجيل الخروج.",
    "devices.last_seen": "آخر نشاط {time}",
    "devices.last_seen_version": "آخر نشاط {time} · الإصدار {version}",
    "devices.never_seen": "لسه ما اتستخدمش",
    "devices.platform_android": "موبايل أندرويد",
    "devices.platform_android_tablet": "تابلت أندرويد",
    "devices.platform_ios": "iPhone",
    "devices.platform_ipad": "iPad",
    "devices.platform_linux": "كمبيوتر Linux",
    "devices.platform_macos": "Mac",
    "devices.platform_share": "قائمة المشاركة",
    "devices.platform_watchos": "Apple Watch",
    "devices.platform_wearos": "ساعة Wear OS",
    "devices.platform_web": "متصفح ويب",
    "devices.platform_windows": "كمبيوتر Windows",
    "devices.restricted": "محدود لحد {time}",
    "devices.revoke": "إزالة",
    "devices.revoke_body": "سيُسجَّل خروج الجهاز، وعند اتصاله التالي تُحذف كل بيانات دوّن المحفوظة عليه، ومنها التسجيلات التي لم تُرفع بعد.",
    "devices.revoke_confirm": "إزالة ومسح",
    "devices.revoke_title": "إزالة {device}؟",
    "devices.revoked": "اتشال الجهاز",
    "devices.signed_out": "تم تسجيل الخروج",
    "due.clock": "{time} {part, select, morning {الصبح} noon {الضهر} afternoon {العصر} evening {المغرب} night {بالليل} other {}}",
    "due.fuzzy": "{state, select, near {قرّب} other {قريب}}",
    "due.month_end": "{which, select, next {آخر الشهر الجاي} other {آخر الشهر}}",
    "due.overdue_days": "{count, plural, =0 {متأخرة} zero {متأخرة} one {متأخرة يوم} two {متأخرة يومين} few {متأخرة # أيام} many {متأخرة # يوم} other {متأخرة # يوم}}",
    "due.overdue_since": "متأخرة من {when}",
    "due.week_end": "{which, select, next {آخر الأسبوع الجاي} other {آخر الأسبوع}}",
    "energy.all_off": "كل الساعات راحة: مفيش شغل هيتخطط.",
    "energy.brush_hint": "{gender, select, m {اختار مستوى، وبعدين دوس على الساعات اللي تناسبه.} f {اختاري مستوى، وبعدين دوسي على الساعات اللي تناسبه.} other {الخطوة الأولى اختيار المستوى، وبعدها الضغط على الساعات اللي تناسبه.}}",
    "energy.brush_label": "المستوى المطلوب",
    "energy.custom": "مخصص",
    "energy.discard": "إلغاء التغييرات",
    "energy.heading": "الطاقة على مدار اليوم",
    "energy.hint": "دوّن بيحط الشغل التقيل في ساعات طاقتك العالية، والخفيف زي المكالمات والردود في الساعات القليلة. مفيش شغل بيتخطط في ساعات الراحة.",
    "energy.hours_label": "الطاقة بالساعة",
    "energy.level_high": "عالية",
    "energy.level_low": "قليلة",
    "energy.level_medium": "متوسطة",
    "energy.level_off": "راحة",
    "energy.preset_morning": "صباحي",
    "energy.preset_night": "بالليل",
    "energy.preset_usual": "عادي",
    "energy.presets_label": "قوالب جاهزة",
    "energy.save": "حفظ مستوى الطاقة",
    "energy.saved": "اتحفظ مستوى الطاقة",
    "energy.span": "{start} – {end}: {level}",
    "errors.already_exists": "هذا العنصر موجود بالفعل.",
    "errors.budget_capped": "ميزانية الذكاء الاصطناعي لهذا الشهر انتهت، لذلك تجربة الموديلات متوقفة حتى رفع الحد أو بداية الشهر الجديد.",
    "errors.client_too_old": "هذا الإصدار قديم. يلزم تحديث التطبيق للمتابعة، والتعديلات محفوظة على الجهاز.",
    "errors.conflict_natural_key": "يوجد عنصر مطابق بالفعل. يلزم تغيير البيانات ثم المحاولة مرة أخرى.",
    "errors.dependency_rejected": "لم يُحفظ هذا التعديل لأنه يعتمد على تعديل آخر لم يُقبل.",
    "errors.device_restricted": "هذا الإجراء مقفل مؤقتًا على هذا الجهاز الجديد. يمكن تأكيده من جهاز آخر أو بمفتاح المرور.",
    "errors.forbidden": "هذا الإجراء غير مسموح لهذا الحساب.",
    "errors.internal": "حدث خطأ من جهتنا. يمكن المحاولة مرة أخرى بعد قليل.",
    "errors.invalid_args": "تعذّر حفظ التعديل: بعض البيانات غير صحيحة. يلزم مراجعتها.",
    "errors.invalid_request": "تعذّر تنفيذ الطلب: بعض البيانات غير صحيحة. يلزم مراجعتها.",
    "errors.item_parent": "لا يمكن وضعه تحت هذا العنصر: المهام الفرعية تكون تحت مهمة أو متابعة فقط، بحد أقصى 3 مستويات، في مساحة الشغل نفسها، وليس تحت إحدى مهامه الفرعية.",
    "errors.model_capability": "هذا الموديل لا يستطيع تنفيذ هذه المهمة. يلزم اختيار موديل من المعروض لها.",
    "errors.model_unavailable": "هذا الموديل لم يعد متاحًا. يلزم اختيار موديل آخر.",
    "errors.model_unevaluated": "هذا الموديل لم يُقيَّم لهذه المهمة بعد. يلزم تأكيد استخدامه رغم ذلك.",
    "errors.not_client_callable": "هذا الإجراء غير متاح من التطبيق.",
    "errors.not_found": "هذا العنصر لم يعد موجودًا.",
    "errors.person_merged": "الشخص ده اتدمج في شخص تاني. تراجع عن الدمج علشان يرجع بروابطه وأسمائه.",
    "errors.rate_limited": "محاولات كثيرة في وقت قصير. يمكن المحاولة مرة أخرى بعد قليل.",
    "errors.recurrence": "لا يمكن تغيير هذا العنصر المتكرر بهذه الطريقة. يلزم تحديثه والمحاولة مرة أخرى.",
    "errors.reminder_no_due": "لا يمكن التذكير قبل الموعد لأن هذا العنصر ليس له موعد. يلزم تحديد وقت للتذكير.",
    "errors.server_owned": "هذه البيانات لا تتغير من التطبيق.",
    "errors.session_revoked": "انتهى تسجيل الدخول على هذا الجهاز. يلزم تسجيل الدخول مرة أخرى.",
    "errors.status_transition": "لا يمكن الانتقال إلى هذه الحالة من الحالة الحالية. يلزم اختيار حالة أخرى أو إعادة الفتح أولًا.",
    "errors.step_up_required": "يلزم تأكيد الهوية قبل هذا الإجراء.",
    "errors.tenant_mismatch": "هذا العنصر لا يخص هذا الحساب.",
    "errors.too_large": "الحجم أكبر من الحد المسموح. يلزم تقليله ثم المحاولة مرة أخرى.",
    "errors.unauthenticated": "يلزم تسجيل الدخول للمتابعة.",
    "errors.unavailable": "الخدمة غير متاحة الآن. يمكن المحاولة مرة أخرى بعد قليل.",
    "errors.unknown": "حدث خطأ غير متوقع.",
    "errors.unknown_command": "هذا التعديل غير معروف للخادم. يلزم تحديث التطبيق.",
    "errors.workspace_personal_locked": "مساحة الشغل الشخصية لا يمكن أرشفتها أو حذفها، فهي المكان المتاح دائمًا لحفظ أي شيء.",
    "format.after_tomorrow": "بعد بكرة",
    "format.am": "ص",
    "format.before_yesterday": "أول امبارح",
    "format.day_and_time": "{day} {time}",
    "format.hours": "{count, plural, zero {# ساعة} one {ساعة} two {ساعتين} few {# ساعات} many {# ساعة} other {# ساعة}}",
    "format.hours_and_minutes": "{hours} و{minutes}",
    "format.hours_and_part": "{part, select, quarter {{hours} وربع} third {{hours} وتلت} half {{hours} ونص} other {{hours}}}",
    "format.minutes": "{count, plural, zero {# دقيقة} one {دقيقة} two {دقيقتين} few {# دقايق} many {# دقيقة} other {# دقيقة}}",
    "format.part_of_hour": "{part, select, quarter {ربع ساعة} third {تلت ساعة} half {نص ساعة} three_quarters {ساعة إلا ربع} other {}}",
    "format.pm": "م",
    "format.pounds": "{amount} ج.م",
    "format.today": "النهارده",
    "format.tomorrow": "بكرة",
    "format.yesterday": "امبارح",
    "items.chip_no_priority": "بدون أولوية",
    "items.chip_no_project": "بدون مشروع",
    "items.chip_no_tags": "بدون وسوم",
    "items.chip_parent": "تحت: {title}",
    "items.chip_priority": "الأولوية: {priority}",
    "items.chip_project": "المشروع: {project}",
    "items.chip_status": "الحالة: {status}",
    "items.chip_tags": "الوسوم",
    "items.detail_chips": "التفاصيل",
    "items.detail_close": "إغلاق",
    "items.detail_complete": "إكمال «{title}»",
    "items.detail_deleted": "اتمسحت",
    "items.detail_done_at": "اتقفلت {when}",
    "items.detail_loading": "جاري تحميل العنصر…",
    "items.detail_offline": "مفيش نت. التعديلات محفوظة على الجهاز وهتتزامن بعدين.",
    "items.detail_reopen": "إعادة فتح «{title}»",
    "items.menu_actions": "إجراءات «{title}»",
    "items.menu_complete": "إكمال",
    "items.menu_no_tags": "مفيش وسوم في الشغل ده لسه.",
    "items.menu_open": "فتح",
    "items.menu_open_parent": "فتح المهمة الأم",
    "items.menu_parent": "المهمة الأم",
    "items.menu_priority": "الأولوية",
    "items.menu_reopen": "إعادة فتح",
    "items.menu_status": "الحالة",
    "items.menu_tags": "الوسوم",
    "items.menu_top_level": "نقل للمستوى الأعلى",
    "items.priority_1": "عاجل جداً",
    "items.priority_2": "مهم",
    "items.priority_3": "عادي",
    "items.priority_4": "منخفض",
    "items.status_cancelled": "ملغاة",
    "items.status_done": "مكتملة",
    "items.status_in_progress": "قيد التنفيذ",
    "items.status_inbox": "مش متصنّف",
    "items.status_someday": "لاحقاً",
    "items.status_todo": "للتنفيذ",
    "items.status_waiting": "بانتظار شخص",
    "items.subtasks_complete_parent": "كل المهام الفرعية خلصت — أقفل المهمة؟",
    "items.subtasks_complete_rest": "{count, plural, zero {أخلّص الباقي؟} one {فيه مهمة فرعية لسه مفتوحة — أخلّص الباقي؟} two {فيه مهمتين فرعيتين لسه مفتوحين — أخلّص الباقي؟} few {فيه # مهام فرعية لسه مفتوحة — أخلّص الباقي؟} many {فيه # مهمة فرعية لسه مفتوحة — أخلّص الباقي؟} other {فيه # مهمة فرعية لسه مفتوحة — أخلّص الباقي؟}}",
    "items.subtasks_progress": "{done, number} من {total, number}",
    "items.type_decision": "قرار",
    "items.type_event": "موعد",
    "items.type_follow_up": "متابعة",
    "items.type_idea": "فكرة",
    "items.type_note": "ملاحظة",
    "items.type_task": "مهمة",
    "items.write_failed": "محصلش. جرّب تاني.",
    "location.abroad": "برّه مصر",
    "location.change": "تغيير المدينة",
    "location.denied": "من غير إذن الموقع، المدينة بتتختار من القائمة.",
    "location.egypt": "مصر",
    "location.far": "مفيش مدينة في القائمة قريبة من الموقع ده. المدينة ممكن تتختار من القائمة.",
    "location.hint": "مواقيت الصلاة والطقس بتتحسب على المدينة دي.",
    "location.keep": "مش دلوقتي",
    "location.locating": "بنحدد أقرب مدينة…",
    "location.no_results": "مفيش مدينة بالاسم ده.",
    "location.privacy": "الموقع بيتحوّل لمدينة على الجهاز ده، والمدينة بس هي اللي بتتحفظ.",
    "location.same": "المدينة المختارة لسه مظبوطة.",
    "location.search": "البحث عن مدينة",
    "location.selected": "مختارة",
    "location.suggest": "أقرب مدينة هي {city}. نغيّر المدينة؟",
    "location.title": "المدينة",
    "location.unavailable": "تعذّر تحديد الموقع دلوقتي. المدينة ممكن تتختار من القائمة.",
    "location.use_location": "استخدام موقعي",
    "lock.after": "{count, plural, zero {فورًا} one {بعد دقيقة} two {بعد دقيقتين} few {بعد # دقائق} many {بعد # دقيقة} other {بعد # دقيقة}}",
    "lock.body": "يُفتح بالوجه أو البصمة أو رمز قفل الجهاز.",
    "lock.cancel": "إلغاء",
    "lock.failed": "لم يتم التحقق من الهوية.",
    "lock.immediately": "فورًا",
    "lock.off": "إيقاف",
    "lock.reason": "فتح دوّن",
    "lock.setting_hint": "على هذا الجهاز فقط. التسجيل يعمل والتطبيق مقفول، ولا يعرض أي شيء آخر.",
    "lock.title": "دوّن مقفول",
    "lock.unavailable": "لا يوجد قفل شاشة على هذا الجهاز، فلا يمكن قفل التطبيق. يمكن ضبط رمز قفل من إعدادات الجهاز.",
    "lock.unavailable_web": "تطبيق الويب ليس له قفل: يعتمد على تسجيل الدخول وملف المتصفح.",
    "lock.unlock": "فتح",
    "notifications.dismiss": "إخفاء",
    "notifications.empty_message": "التذكيرات والتنبيهات بتظهر هنا.",
    "notifications.empty_title": "مفيش تنبيهات",
    "notifications.failed": "ما اتنفذش. ممكن المحاولة تاني.",
    "notifications.loading": "التنبيهات بتتحمّل…",
    "notifications.mark_all_read": "تعليم الكل كمقروء",
    "notifications.mark_read": "تعليم كمقروء",
    "notifications.title": "التنبيهات",
    "notifications.unread": "مش مقروء",
    "notifications.unread_count": "{count, plural, zero {مفيش تنبيهات جديدة} one {تنبيه جديد} two {تنبيهين جداد} few {# تنبيهات جديدة} many {# تنبيه جديد} other {# تنبيه جديد}}",
    "notifications.untitled": "تنبيه",
    "nudges.deadline_risk.body": "«{title}»: {due}. {gender, select, m {تحب تبدأ فيها دلوقتي ولا تغيّر الميعاد؟} f {تحبي تبدئي فيها دلوقتي ولا تغيّري الميعاد؟} other {نبدأ فيها دلوقتي ولا نغيّر الميعاد؟}}",
    "nudges.deadline_risk.cta": "فتح المهمة",
    "nudges.deadline_risk.title": "آخر موعد قرّب",
    "nudges.deadline_risk.title_overdue": "آخر موعد فات",
    "nudges.postponement.body": "«{title}». {gender, select, m {تحب تبدأ بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟} f {تحبي تبدئي بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟} other {نبدأ بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟}}",
    "nudges.postponement.body_carried": "«{title}» اتأجلت {times}. {gender, select, m {تحب تبدأ بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟} f {تحبي تبدئي بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟} other {نبدأ بخطوة صغيرة دلوقتي، ولا نقسّمها، ولا نسيبها لبعدين؟}}",
    "nudges.postponement.cta": "الاختيارات",
    "nudges.postponement.times": "{count, plural, zero {ولا مرة} one {مرة واحدة} two {مرتين} few {# مرات} many {# مرة} other {# مرة}}",
    "nudges.postponement.title": "الحاجة دي اتأجلت {times}",
    "nudges.postponement.title_carried": "الحاجة دي بتترحّل من يوم ليوم",
    "nudges.review_inbox.body": "{count, plural, zero {كل حاجة في مكانها.} one {دوّن مش متأكد من ملاحظة واحدة. نظرة سريعة وتتحط في مكانها.} two {دوّن مش متأكد من ملاحظتين. نظرة سريعة ويتحطوا في مكانهم.} few {دوّن مش متأكد من # ملاحظات. نظرة سريعة ويتحطوا في مكانهم.} many {دوّن مش متأكد من # ملاحظة. نظرة سريعة ويتحطوا في مكانهم.} other {دوّن مش متأكد من # ملاحظة. نظرة سريعة ويتحطوا في مكانهم.}}",
    "nudges.review_inbox.cta": "فتح المراجعة",
    "nudges.review_inbox.title": "{count, plural, zero {مفيش حاجات للمراجعة} one {حاجة واحدة للمراجعة} two {حاجتين للمراجعة} few {# حاجات للمراجعة} many {# حاجة للمراجعة} other {# حاجة للمراجعة}}",
    "passkeys.add": "إضافة مفتاح مرور",
    "passkeys.added": "اتضاف مفتاح المرور ✓",
    "passkeys.added_on": "اتضاف {date}",
    "passkeys.back": "رجوع",
    "passkeys.cancelled": "اتلغت العملية، ومفيش حاجة اتغيّرت.",
    "passkeys.code": "الكود اللي في البريد",
    "passkeys.code_sent": "اتبعت كود على بريد الحساب، بيشتغل 15 دقيقة.",
    "passkeys.confirm_body": "التغيير ده لازمه تأكيد جديد، بيفضل شغال 5 دقايق.",
    "passkeys.confirm_passkey": "التأكيد بمفتاح المرور",
    "passkeys.confirm_send_code": "إرسال كود على البريد",
    "passkeys.confirm_submit": "تأكيد",
    "passkeys.confirm_title": "تأكيد الهوية",
    "passkeys.confirm_unavailable": "التغيير ده لازمه مفتاح مرور أو جهاز تاني مسجّل دخوله، والجهاز ده مش بيقدر يستخدمهم لسه.",
    "passkeys.confirmed": "تم التأكيد. الخطوة الجاية: «إضافة مفتاح مرور».",
    "passkeys.empty": "مفيش مفتاح مرور لسه.",
    "passkeys.failed": "مفتاح المرور ما اتقبلش. ممكن المحاولة تاني.",
    "passkeys.intro": "مفتاح المرور بيسجّل الدخول ببصمة الإصبع أو الوجه أو قفل الشاشة على الجهاز، من غير بريد، وبيأكّد التغييرات الأمنية.",
    "passkeys.item": "مفتاح مرور",
    "passkeys.remove": "إزالة",
    "passkeys.removed": "اتشال مفتاح المرور",
    "passkeys.title": "مفاتيح المرور",
    "passkeys.unsupported": "المتصفح أو التطبيق ده مش بيدعم مفاتيح المرور لسه.",
    "people.alias_add": "إضافة",
    "people.alias_added": "اتضاف «{alias}» ✓",
    "people.alias_exists": "الاسم ده موجود بالفعل.",
    "people.alias_failed": "الاسم ماتحفظش، ومفيش حاجة اتغيرت.",
    "people.alias_hint": "زي «الواد حسن» أو «7assan». دوّن بيعرف الشخص بيه في التسجيلات.",
    "people.alias_new": "اسم أو لقب جديد",
    "people.alias_remove": "إزالة «{alias}»",
    "people.alias_removed": "اتشال «{alias}».",
    "people.aliases": "أسماء تانية",
    "people.aliases_offline": "إضافة الأسماء وإزالتها بتشتغل بالإنترنت بس.",
    "people.aliases_soon": "إضافة الألقاب وإزالتها جاية قريب. لحد دلوقتي، الاسم التاني في «تعديل» بيتعرف عليه زي الاسم.",
    "people.businesses": "الشغل",
    "people.call": "اتصال",
    "people.call_unavailable": "مفيش تطبيق مكالمات على الجهاز ده.",
    "people.cancel": "إلغاء",
    "people.clear_filters": "مسح البحث والفلاتر",
    "people.count": "{count, plural, zero {مفيش حد} one {شخص واحد} two {شخصين} few {# أشخاص} many {# شخص} other {# شخص}}",
    "people.delete": "حذف",
    "people.delete_message": "المهام اللي الشخص ده متذكر فيها هتفضل بالاسم المكتوب من غير ربط، ودوّن مش هيتعرف على أسماؤه تاني.",
    "people.delete_title": "حذف «{name}»؟",
    "people.deleted": "اتمسح «{name}».",
    "people.edit": "تعديل",
    "people.error_email": "البريد ده مش مكتوب صح، زي name@example.com.",
    "people.error_required": "الاسم مطلوب.",
    "people.error_too_long": "أطول من اللازم: {max, number} حرف بالكتير.",
    "people.facts_accept": "احفظ",
    "people.facts_accepted": "اتحفظت ✓",
    "people.facts_add_sensitive": "ضيف معلومة حساسة",
    "people.facts_cancel": "إلغاء",
    "people.facts_confirm_message": "هتتحفظ كمعلومة حساسة: بتظهر هنا بس، مخفية عن الـAI، وبتتمسح مع بيانات الشخص.",
    "people.facts_confirm_save": "أيوه، احفظها",
    "people.facts_confirm_title": "أحفظ المعلومة دي؟ دي معلومة حساسة",
    "people.facts_delete": "مسح «{fact}»",
    "people.facts_delete_confirm": "امسحها",
    "people.facts_delete_title": "أمسح المعلومة دي؟",
    "people.facts_deleted": "اتمسحت.",
    "people.facts_dismiss": "لأ",
    "people.facts_dismissed": "مش هتتحفظ.",
    "people.facts_edit": "تعديل «{fact}»",
    "people.facts_error_required": "المعلومة فاضية.",
    "people.facts_failed": "ماتحفظتش، ومفيش حاجة اتغيرت.",
    "people.facts_field": "المعلومة",
    "people.facts_offline": "حفظ المعلومات وتعديلها بيشتغل بالإنترنت بس.",
    "people.facts_save": "حفظ",
    "people.facts_saved": "اتحفظت ✓",
    "people.facts_saved_sensitive": "اتحفظت كمعلومة حساسة، مخفية عن الـAI ✓",
    "people.facts_sensitive": "معلومات حساسة",
    "people.facts_sensitive_field": "المعلومة الحساسة",
    "people.facts_sensitive_hint": "عن الصحة أو الدين أو السياسة. بتتحفظ على السيرفر بس، ودوّن مش بيستخدمها.",
    "people.facts_sensitive_marker": "حساسة",
    "people.facts_soon": "قبول الاقتراحات وتعديل المعلومات جاي قريب.",
    "people.facts_suggested": "اقتراحات: أحفظها؟",
    "people.facts_unmark": "مش حساسة",
    "people.facts_unmark_confirm": "أيوه، مش حساسة",
    "people.facts_unmark_message": "هتبقى معلومة عادية: هتظهر على أجهزتك ودوّن هيقدر يستخدمها.",
    "people.facts_unmark_title": "المعلومة دي مش حساسة؟",
    "people.facts_unmarked": "بقت معلومة عادية.",
    "people.field_email": "البريد الإلكتروني",
    "people.field_name": "الاسم",
    "people.field_name_alt": "اسم تاني (بالإنجليزي مثلًا)",
    "people.field_notes": "ملاحظات",
    "people.field_phone": "رقم التليفون",
    "people.field_relationship": "العلاقة",
    "people.field_role": "الوظيفة في «{business}»",
    "people.field_wa_id": "واتساب",
    "people.filter_business": "حسب الشغل",
    "people.filter_relationship": "حسب العلاقة",
    "people.filter_waiting": "في الانتظار",
    "people.filters": "الفلاتر",
    "people.gone": "الشخص ده اتمسح من جهاز تاني.",
    "people.loading": "الناس بيتحمّلوا…",
    "people.merge": "دمج",
    "people.merge_businesses": "{count, plural, zero {مفيش أنشطة جديدة} one {نشاط جديد واحد} two {نشاطين جداد} few {# أنشطة جديدة} many {# نشاط جديد} other {# نشاط جديد}}",
    "people.merge_confirm_message": "كل حاجات «{from}» وأسماؤه هتتنقل لـ«{into}» بالبيانات اللي اتختارت، و«{from}» هيتشال من الناس.",
    "people.merge_confirm_title": "دمج «{from}» في «{into}»؟",
    "people.merge_empty": "فاضي",
    "people.merge_facts": "{count, plural, zero {مفيش معلومات} one {معلومة واحدة} two {معلومتين} few {# معلومات} many {# معلومة} other {# معلومة}}",
    "people.merge_failed": "الدمج ماتمّش، ومفيش حاجة اتغيرت.",
    "people.merge_fields": "البيانات المختلفة",
    "people.merge_fields_hint": "القيمة المختارة هي اللي هتفضل للشخص.",
    "people.merge_goes": "«{name}» هيتشال من الناس، والتراجع بيرجّع كل حاجة زي ما كانت.",
    "people.merge_items": "{count, plural, zero {مفيش حاجات مربوطة} one {حاجة واحدة مربوطة} two {حاجتين مربوطين} few {# حاجات مربوطة} many {# حاجة مربوطة} other {# حاجة مربوطة}}",
    "people.merge_items_shared": "{count, plural, zero {ولا حاجة منهم على الاتنين.} one {منهم حاجة واحدة على الاتنين أصلًا.} two {منهم حاجتين على الاتنين أصلًا.} few {منهم # حاجات على الاتنين أصلًا.} many {منهم # حاجة على الاتنين أصلًا.} other {منهم # حاجة على الاتنين أصلًا.}}",
    "people.merge_keep": "مين اللي يفضل",
    "people.merge_keep_hint": "حاجات التاني وأسماؤه وأنشطته هتتنقل للي هيفضل.",
    "people.merge_moves": "اللي هيتنقل لـ«{name}»",
    "people.merge_names": "{count, plural, zero {مفيش أسماء جديدة} one {اسم جديد واحد} two {اسمين جداد} few {# أسماء جديدة} many {# اسم جديد} other {# اسم جديد}}",
    "people.merge_nobody": "مفيش حد تاني في الناس يتدمج معاه.",
    "people.merge_option": "{field}: {value}",
    "people.merge_other": "اختيار شخص تاني",
    "people.merge_pick": "مين نفس الشخص «{name}»؟",
    "people.merge_pick_list": "الناس اللي ينفع الدمج معاهم",
    "people.merge_same": "البيانات واحدة، مفيش حاجة تتختار.",
    "people.merge_stays": "هيفضل",
    "people.merge_undo_failed": "التراجع عن الدمج ماتمّش.",
    "people.merge_undone": "الدمج اترجع",
    "people.merged": "«{from}» اتدمج في «{into}»",
    "people.names": "الأسماء",
    "people.names_none": "مفيش أسماء تانية لسه.",
    "people.names_old": "اسم قديم",
    "people.names_other": "أسماء تانية وألقاب",
    "people.names_own": "من الاسم",
    "people.names_own_hint": "دي بتتغير من «تعديل».",
    "people.no_match": "مفيش حد بالاسم ده أو في الفلاتر دي.",
    "people.personal_hint": "من غير شغل، الشخص بيبان تحت «شخصي».",
    "people.phone_hint": "الرقم المصري بيتكتب زي ما هو، زي 010 1234 5678، وكود مصر بيتحط لوحده.",
    "people.phone_invalid": "الرقم ده مش صحيح. لو اتحفظ كده، هيتحط في الملاحظات.",
    "people.phone_kept": "الرقم ده مش صحيح، فاتحفظ في الملاحظات بدل خانة الرقم.",
    "people.phone_saved_as": "هيتسجل {e164}",
    "people.relationship_client": "عميل",
    "people.relationship_family": "العيلة",
    "people.relationship_other": "غير ذلك",
    "people.relationship_partner": "شريك",
    "people.relationship_staff": "موظف",
    "people.relationship_supplier": "مورّد",
    "people.role_hint": "زي «مدير الفرع» أو «محاسب».",
    "people.save": "حفظ",
    "people.save_failed": "الحفظ ما نجحش، ومفيش حاجة اتغيرت.",
    "people.saved": "اتحفظ ✓",
    "people.search": "بحث في الناس",
    "people.search_hint": "بالعربي أو بالإنجليزي أو فرانكو، وبأي اسم أو لقب.",
    "people.section_assigned": "المهام اللي عنده",
    "people.section_count": "{count, number}",
    "people.section_empty": "مفيش حاجة هنا.",
    "people.section_facts": "معلومات عنه",
    "people.section_mentioned": "اتذكر مؤخرًا",
    "people.section_notes": "ملاحظات",
    "people.section_owed": "عليّا ليه",
    "people.section_waiting": "مستنيه منه",
    "people.undo": "تراجع",
    "people.waiting_count": "في الانتظار: {count, number}",
    "people.whatsapp": "WhatsApp",
    "people.whatsapp_unavailable": "WhatsApp مش بيفتح على الجهاز ده.",
    "prayer.anchors_off": "ميزة مواعيد الصلاة مقفولة، فالقيمة دي مش مستخدمة دلوقتي.",
    "prayer.announce": "{prayer} بعد {duration}",
    "prayer.buffers_heading": "وقت كل صلاة في الخطة",
    "prayer.buffers_hint": "الخطة بتسيب الوقت ده فاضي عند كل صلاة في ساعات الشغل.",
    "prayer.chip": "{prayer} بعد {duration}",
    "prayer.chip_reader": "الصلاة الجاية: {prayer} الساعة {time}، بعد {duration}",
    "prayer.jumuah_heading": "صلاة الجمعة",
    "prayer.jumuah_hint": "يوم الجمعة بيتحجز الوقت ده بدل وقت الضهر، ويبدأ قبل الأذان بربع ساعة.",
    "prayer.jumuah_minutes": "مدة بلوك الجمعة",
    "prayer.jumuah_off": "بلوك الجمعة مقفول، فالقيمة دي مش مستخدمة دلوقتي.",
    "prayer.less": "تقليل {name}",
    "prayer.marker": "{prayer} الساعة {time}",
    "prayer.minutes_off": "مقفول",
    "prayer.more": "زيادة {name}",
    "prayer.quiet_heading": "الهدوء بعد الأذان",
    "prayer.quiet_hint": "مفيش تنبيهات تشجيع في الوقت ده بعد كل أذان. التذكيرات بتوصل في معادها.",
    "prayer.quiet_minutes": "مدة الهدوء",
    "prayer.switches_heading": "المزايا الدينية",
    "prayer.switches_hint": "تشغيل وإيقاف كل ميزة في «الوقت والصلاة».",
    "prayer.switches_off": "المزايا الدينية مقفولة، فالقيم دي مخفية ومحفوظة زي ما هي. التشغيل من «الوقت والصلاة».",
    "projects.action_archive": "أرشفة",
    "projects.action_done": "إنهاء المشروع",
    "projects.action_move": "نقل لشغل تاني",
    "projects.action_pause": "إيقاف مؤقت",
    "projects.action_reopen": "إعادة فتح",
    "projects.action_resume": "استئناف",
    "projects.actions": "إجراءات المشروع",
    "projects.cancel": "إلغاء",
    "projects.choose": "المشروع اللي يتختار من القائمة بيظهر هنا.",
    "projects.count": "{count, plural, zero {مفيش مشاريع} one {مشروع واحد} two {مشروعين} few {# مشاريع} many {# مشروع} other {# مشروع}}",
    "projects.done_close": "إقفالها",
    "projects.done_move": "نقلها برّه المشروع",
    "projects.done_prompt": "{count, plural, zero {مفيش حاجات مفتوحة} one {فيه حاجة واحدة لسه مفتوحة — أقفلها ولا أنقلها؟} two {فيه حاجتين لسه مفتوحين — أقفلهم ولا أنقلهم؟} few {فيه # حاجات لسه مفتوحة — أقفلهم ولا أنقلهم؟} many {فيه # حاجة لسه مفتوحة — أقفلهم ولا أنقلهم؟} other {فيه # حاجة لسه مفتوحة — أقفلهم ولا أنقلهم؟}}",
    "projects.done_prompt_message": "النقل بيطلّعهم من المشروع ويسيبهم في نفس الشغل من غير مشروع.",
    "projects.empty": "لسه مفيش مشاريع في الشغل ده. المشاريع اللي بتتعمل بتظهر هنا.",
    "projects.failed": "التغيير ماتمّش، ومفيش حاجة اتغيّرت.",
    "projects.goal_linked": "مربوط بهدف.",
    "projects.group_count": "{count, number}",
    "projects.group_create": "إنشاء",
    "projects.group_created_toast": "المجموعة «{name}» اتعملت",
    "projects.group_delete": "حذف",
    "projects.group_delete_message": "{count, plural, zero {مفيش مشاريع فيها.} one {مشروع واحد هيفضل من غير مجموعة، ومش هيتحذف.} two {مشروعين هيفضلوا من غير مجموعة، ومش هيتحذفوا.} few {# مشاريع هيفضلوا من غير مجموعة، ومش هيتحذفوا.} many {# مشروع هيفضلوا من غير مجموعة، ومش هيتحذفوا.} other {# مشروع هيفضلوا من غير مجموعة، ومش هيتحذفوا.}}",
    "projects.group_delete_ok": "حذف",
    "projects.group_delete_title": "حذف «{name}»؟",
    "projects.group_deleted_toast": "«{name}» اتحذفت",
    "projects.group_more": "إجراءات «{name}»",
    "projects.group_move_down": "نقل لأسفل",
    "projects.group_move_up": "نقل لأعلى",
    "projects.group_moved_toast": "«{name}» اتنقلت",
    "projects.group_name": "اسم المجموعة",
    "projects.group_name_required": "الاسم مطلوب.",
    "projects.group_new": "مجموعة جديدة",
    "projects.group_of": "مجموعة «{project}»",
    "projects.group_rename": "تغيير الاسم",
    "projects.group_rename_title": "تغيير اسم «{name}»",
    "projects.group_renamed_toast": "الاسم اتغيّر لـ«{name}»",
    "projects.group_save": "حفظ",
    "projects.group_undo_partial": "{count, plural, zero {كل المشاريع رجعت للمجموعة.} one {مشروع واحد مرجعش للمجموعة: اتحذف أو اتنقل لشغل تاني.} two {مشروعين مرجعوش للمجموعة: اتحذفوا أو اتنقلوا لشغل تاني.} few {# مشاريع مرجعوش للمجموعة: اتحذفوا أو اتنقلوا لشغل تاني.} many {# مشروع مرجعوش للمجموعة: اتحذفوا أو اتنقلوا لشغل تاني.} other {# مشروع مرجعوش للمجموعة: اتحذفوا أو اتنقلوا لشغل تاني.}}",
    "projects.groups_empty": "مفيش مجموعات لسه.",
    "projects.groups_intro": "المجموعات بترتّب مشاريع الشغل. حذف مجموعة بيسيب مشاريعها من غير مجموعة، وعمره ما بيحذفها.",
    "projects.groups_loading": "المجموعات بتتحمّل…",
    "projects.groups_manage": "إدارة المجموعات",
    "projects.groups_no_projects": "مفيش مشاريع في الشغل ده لسه.",
    "projects.groups_projects": "مشاريع كل مجموعة",
    "projects.hide_archived": "إخفاء المؤرشف",
    "projects.items_closed": "اللي اتقفل",
    "projects.items_empty": "مفيش حاجات في المشروع ده لسه.",
    "projects.items_open": "المفتوح",
    "projects.loading": "المشاريع بتتحمّل…",
    "projects.move_count": "{count, plural, zero {مفيش حاجات هتتنقل} one {حاجة واحدة هتتنقل} two {حاجتين هيتنقلوا} few {# حاجات هتتنقل} many {# حاجة هتتنقل} other {# حاجة هتتنقل}}",
    "projects.move_ok": "نقل",
    "projects.move_title": "نقل «{project}» لـ«{workspace}»",
    "projects.no_goal": "مش مربوط بهدف لسه.",
    "projects.no_group": "من غير مجموعة",
    "projects.no_progress": "مفيش مهام لسه",
    "projects.progress": "{done, number} من {total, number}",
    "projects.progress_label": "التقدّم",
    "projects.regrouped_toast": "«{project}» اتنقل لـ«{group}»",
    "projects.show_archived": "عرض المؤرشف ({count, number})",
    "projects.status_active": "نشط",
    "projects.status_archived": "مؤرشف",
    "projects.status_done": "مكتمل",
    "projects.status_paused": "متوقف مؤقتاً",
    "projects.subtasks": "{done, number}/{total, number} مهام فرعية",
    "projects.title": "المشاريع",
    "projects.undo": "تراجع",
    "projects.undo_failed": "التراجع ماتمّش.",
    "projects.undone": "التغيير اترجع",
    "projects.why": "ليه؟",
    "quick_capture.external": "ده كلام حد تاني",
    "quick_capture.mode": "طريقة الحفظ",
    "quick_capture.mode_ai": "افهمها",
    "quick_capture.mode_plain": "ملاحظة بس",
    "quick_capture.open": "كتابة سريعة",
    "quick_capture.placeholder": "اللي في دماغك… #وسم @شخص !1",
    "quick_capture.priority": "أولوية {priority, number}",
    "quick_capture.save": "حفظ",
    "quick_capture.save_empty": "مفيش كلام يتحفظ لسه.",
    "quick_capture.save_failed": "{gender, select, m {ما اتحفظش. الكلام لسه موجود، جرّب تاني.} f {ما اتحفظش. الكلام لسه موجود، جرّبي تاني.} other {ما اتحفظش. الكلام لسه موجود، والحفظ ممكن يتعاد.}}",
    "quick_capture.save_keys": "{keys} للحفظ",
    "quick_capture.save_no_workspace": "مساحات الشغل لسه ما وصلتش. الحفظ يتعاد بعد لحظة.",
    "quick_capture.saved": "اتسجّل ✓",
    "quick_capture.saved_note": "اتحفظت الملاحظة ✓",
    "quick_capture.saved_offline": "اتسجّل ✓ — هيتفهم أول ما النت يرجع",
    "quick_capture.text": "الفكرة",
    "quick_capture.title": "كتابة سريعة",
    "quick_capture.undo": "تراجع",
    "quick_capture.undo_failed": "التراجع ما نفعش. الملاحظة لسه موجودة.",
    "quick_capture.undone_note": "الملاحظة اتشالت",
    "quick_capture.workspace": "رايحة فين",
    "quick_capture.workspace_auto": "دوّن يختار",
    "quick_capture.workspace_choose": "اختيار مساحة شغل",
    "quick_capture.workspace_none_found": "مفيش مساحة شغل بالاسم ده",
    "quick_capture.workspace_search": "بحث في مساحات الشغل",
    "report.details": "إيه اللي حصل؟",
    "report.details_hint": "مثلاً «التفريغ غلط» أو «اتحط في مكان غلط». من غير نقل كلام التسجيل، لأن المشكلة هتبقى عامة.",
    "report.ids_title": "اللي في المسودة",
    "report.nothing_sent": "مفيش حاجة بتتبعت من التطبيق لوحدها: المشكلة بتتبعت من GitHub بس، لو اتأكدت منها.",
    "report.open": "فتح المسودة على GitHub",
    "report.private_note_later": "الملاحظة الخاصة جوه دوّن، ومعاها التفريغ عند الطلب، جاية مع شاشة التسجيل.",
    "report.public_notice": "المشكلة هتتفتح على GitHub، وده مكان عام. المسودة فيها أرقام تعريفية بس، ومفيهاش أي حاجة اتقالت أو اتكتبت في دوّن.",
    "report.title": "بلّغ عن مشكلة",
    "settings.a11y_contrast": "تباين عالي",
    "settings.a11y_contrast_hint": "ألوان أقوى للكلام والأزرار.",
    "settings.a11y_device_note": "الاختيارات دي على الجهاز ده بس، ما عدا التأكيد بالصوت، فده على كل أجهزتك.",
    "settings.a11y_earcons": "أصوات التسجيل",
    "settings.a11y_earcons_hint": "صوت لما التسجيل يبدأ ويقف ويتحفظ.",
    "settings.a11y_haptics": "الاهتزاز",
    "settings.a11y_haptics_hint": "اهتزازة خفيفة لما التسجيل يبدأ أو يتقفل.",
    "settings.a11y_motion": "تقليل الحركة",
    "settings.a11y_motion_hint": "الحركات والانتقالات بتظهر على طول.",
    "settings.a11y_off": "مقفول",
    "settings.a11y_on": "شغّال",
    "settings.a11y_spoken": "تأكيد بالصوت",
    "settings.a11y_spoken_hint": "يقول «تمام، اتسجّلت» بعد كل تسجيل، حتى برّه وضع العربية.",
    "settings.a11y_spoken_waiting": "هيبقى متاح أول ما إعداداتك تتزامن على الجهاز ده.",
    "settings.a11y_text": "حجم الخط",
    "settings.a11y_text_default": "عادي",
    "settings.a11y_text_hint": "فوق حجم الخط اللي على الجهاز.",
    "settings.a11y_text_large": "كبير",
    "settings.a11y_text_larger": "أكبر",
    "settings.a11y_text_largest": "أكبر حاجة",
    "settings.about_licence": "الترخيص",
    "settings.about_source": "الكود المصدري",
    "settings.about_version": "الإصدار",
    "settings.about_version_unknown": "غير معروف",
    "settings.address_form": "طريقة الخطاب",
    "settings.address_form_enta": "{gender, select, m {«إنت» (غير رسمي)} f {«إنتي» (غير رسمي)} other {«إنت/إنتي» (غير رسمي)}}",
    "settings.address_form_hadretak": "«حضرتك» (رسمي)",
    "settings.address_form_hint": "بيستخدمها دوّن في ردوده وملخصاته وتنبيهاته.",
    "settings.address_gender": "صيغة التذكير والتأنيث",
    "settings.address_gender_female": "مؤنّث",
    "settings.address_gender_hint": "بتحدّد صيغة الكلام في التطبيق وفي ردود دوّن. من غير اختيار، الصياغة بتفضل محايدة.",
    "settings.address_gender_male": "مذكّر",
    "settings.address_gender_unset": "من غير تحديد (صياغة محايدة)",
    "settings.agent_waiting": "هتبقى متاحة أول ما الإعدادات تتزامن على الجهاز ده.",
    "settings.app_lock": "قفل التطبيق",
    "settings.bare_hour": "الساعة من غير ص أو م",
    "settings.bare_hour_ask": "اسأل دايمًا",
    "settings.bare_hour_hint_ask": "«الساعة 5» تبقى 5 العصر. من 7 لـ 11 دوّن بيسأل دايمًا: الصبح ولا بالليل؟",
    "settings.bare_hour_hint_waking": "«الساعة 5» تبقى 5 العصر. من 7 لـ 11 بيختار الأقرب بين 7 الصبح و11 بالليل، ولو الاتنين قريبين بيسأل.",
    "settings.bare_hour_waking": "حسب ساعات الصحيان",
    "settings.day_rollover": "بداية «بكرة»",
    "settings.day_rollover_fajr": "مع الفجر",
    "settings.day_rollover_hint": "مع الفجر، الساعات اللي بعد نص الليل تابعة لليلة اللي فاتت: «بكرة» ساعتها يعني النهار اللي جاي.",
    "settings.day_rollover_midnight": "من نص الليل",
    "settings.language": "اللغة",
    "settings.language_ar": "العربية",
    "settings.language_en": "English",
    "settings.month_end": "«آخر الشهر»",
    "settings.month_end_value": "آخر يوم في الشهر",
    "settings.nothing_chosen": "كل قسم بيتفتح هنا.",
    "settings.numerals": "الأرقام",
    "settings.numerals_arab": "هندية (١٢٣)",
    "settings.numerals_latn": "غربية (123)",
    "settings.open_linked": "فتح {name}",
    "settings.region_waiting": "هتبقى متاحة أول ما الإعدادات تتزامن على الجهاز ده.",
    "settings.reply_voice": "الرد بالصوت",
    "settings.reply_voice_always": "دايمًا",
    "settings.reply_voice_auto": "تلقائي",
    "settings.reply_voice_hint": "«تلقائي» بيرد بالصوت على الرسايل الصوتية، وفي وضع العربية، وفي ملخص الصبح. الرد بيظهر مكتوب دايمًا كمان.",
    "settings.reply_voice_never": "أبدًا",
    "settings.reply_voice_waiting": "هيبقى متاح أول ما إعداداتك تتزامن على الجهاز ده.",
    "settings.search": "البحث في الإعدادات",
    "settings.search_count": "{count, plural, zero {مفيش نتايج} one {نتيجة واحدة} two {نتيجتين} few {# نتايج} many {# نتيجة} other {# نتيجة}}",
    "settings.search_none": "مفيش إعداد بيطابق «{query}».",
    "settings.section_about": "عن دوّن",
    "settings.section_about_keywords": "إصدار، تحديث، تجريبية، AGPL، GitHub، مشكلة",
    "settings.section_about_summary": "الإصدار والترخيص والكود المصدري",
    "settings.section_accessibility": "سهولة الوصول والاستجابة",
    "settings.section_accessibility_keywords": "خط، تباين، اهتزاز، صوت، حركة",
    "settings.section_accessibility_summary": "حجم الخط والحركة والاهتزاز والأصوات",
    "settings.section_account": "الحساب والأجهزة",
    "settings.section_account_keywords": "تسجيل الخروج، مفتاح مرور، بصمة، قفل، أمان",
    "settings.section_account_summary": "مفاتيح المرور والأجهزة وقفل التطبيق",
    "settings.section_agent": "المساعد",
    "settings.section_agent_keywords": "مخاطبة، صوت، سرعة، نوع",
    "settings.section_agent_summary": "صيغة الخطاب اللي بيستخدمها دوّن، وصوته",
    "settings.section_ai_models": "نماذج الذكاء الاصطناعي",
    "settings.section_ai_models_keywords": "موديل، مزود، مفتاح، تجربة، OpenRouter، ElevenLabs",
    "settings.section_ai_models_summary": "النموذج لكل مهمة ومزودو الكلام",
    "settings.section_capture": "التسجيل",
    "settings.section_capture_keywords": "صوت، ميكروفون، عربية، ساعة، بريد، اختصار",
    "settings.section_capture_summary": "التسجيل الصوتي والويدجت والاختصارات والبريد الوارد",
    "settings.section_language": "اللغة والمنطقة",
    "settings.section_language_keywords": "عربي، إنجليزي، داكن، فاتح، أول الأسبوع، السبت، المنطقة الزمنية",
    "settings.section_language_summary": "اللغة والأرقام والمظهر والتوقيت",
    "settings.section_notifications": "الإشعارات",
    "settings.section_notifications_keywords": "تذكير، هدوء، إزعاج، بريد، WhatsApp",
    "settings.section_notifications_summary": "التنبيهات وساعات الهدوء ومحتوى الإشعارات",
    "settings.section_prayer": "الصلاة والمواسم",
    "settings.section_prayer_keywords": "أذان، فجر، ضهر، عصر، مغرب، عشا، جمعة، مهلة، مواقيت",
    "settings.section_prayer_summary": "مواقيت النهارده، وقت كل صلاة في الخطة، بلوك الجمعة والهدوء بعد الأذان",
    "settings.section_privacy": "الخصوصية والبيانات",
    "settings.section_privacy_keywords": "حذف الحساب، تصدير، احتفاظ، حقائق حساسة، سجل",
    "settings.section_privacy_summary": "سياسة بيانات الذكاء الاصطناعي والاحتفاظ والتصدير والحذف",
    "settings.section_time": "الوقت والصلاة",
    "settings.section_time_keywords": "فجر، رمضان، جمعة، أذان، عطلة، الملخص الصباحي، المراجعة الأسبوعية",
    "settings.section_time_summary": "المدينة ومواقيت الصلاة والإجازات والمزايا الدينية",
    "settings.section_usage": "الاستخدام والميزانية",
    "settings.section_usage_keywords": "تكلفة، دولار، حد، فلوس",
    "settings.section_usage_summary": "تكلفة الشهر وحد الإنفاق",
    "settings.section_workday": "يوم العمل والطاقة",
    "settings.section_workday_keywords": "ساعات، دوام، أسبوع، تركيز، طاقة، تعب، صباحي، بالليل",
    "settings.section_workday_summary": "أيام العمل وساعاته ومستوى الطاقة",
    "settings.section_workspaces": "مساحات الشغل",
    "settings.section_workspaces_keywords": "شركة، نشاط، ألوان",
    "settings.section_workspaces_summary": "إضافة مساحات الشغل وترتيبها",
    "settings.sections": "أقسام الإعدادات",
    "settings.theme": "المظهر",
    "settings.theme_dark": "داكن",
    "settings.theme_light": "فاتح",
    "settings.theme_system": "حسب الجهاز",
    "settings.time_zone": "المنطقة الزمنية",
    "settings.time_zone_change": "تغيير المنطقة الزمنية",
    "settings.time_zone_hint": "التذكيرات والخطط ومواعيد الصلاة بتمشي على التوقيت ده. لو الجهاز على توقيت تاني، دوّن بيسأل الأول.",
    "settings.time_zone_none": "مفيش منطقة زمنية بتطابق «{query}».",
    "settings.time_zone_search": "البحث في المناطق الزمنية",
    "settings.time_zone_use_device": "استخدام توقيت الجهاز ({city})",
    "settings.time_zone_value": "{city} · {offset}",
    "settings.travel_keep": "الإبقاء على {city}",
    "settings.travel_message": "الجهاز ده على توقيت {device}، ودوّن شغّال بتوقيت {current}. التذكيرات والخطط بتمشي على توقيت دوّن.",
    "settings.travel_switch": "التحويل لـ{city}",
    "settings.travel_title": "{gender, select, m {إنت مسافر؟ نغيّر التوقيت؟} f {إنتي مسافرة؟ نغيّر التوقيت؟} other {في سفر؟ نغيّر التوقيت؟}}",
    "settings.tts_speed": "سرعة الكلام",
    "settings.tts_speed_hint": "على كل الأجهزة، وممكن تتغيّر كمان أثناء السماع.",
    "settings.tts_speed_other": "السرعة دلوقتي {speed}، ومش من الاختيارات دي.",
    "settings.tts_speed_value": "{speed}×",
    "settings.tts_voice": "الصوت",
    "settings.tts_voice_default": "صوت دوّن",
    "settings.tts_voice_hint": "أصوات تانية هتيجي بعد ما نختار أحسن صوت مصري.",
    "settings.update_available": "النسخة {version} متاحة.",
    "settings.update_channel": "قناة التحديثات",
    "settings.update_channel_beta": "التجريبية",
    "settings.update_channel_hint": "التجريبية بتوصلها كل نسخة جديدة قبل المستقرة بأسبوع تقريبًا.",
    "settings.update_channel_stable": "المستقرة",
    "settings.update_check": "البحث عن تحديثات",
    "settings.update_checking": "بندوّر على تحديثات…",
    "settings.update_current": "دي أحدث نسخة.",
    "settings.update_download": "فتح صفحة الإصدار",
    "settings.update_downloading": "جارٍ تنزيل النسخة {version}…",
    "settings.update_heading": "التحديثات",
    "settings.update_install": "تثبيت وإعادة التشغيل",
    "settings.update_installing": "جارٍ تثبيت النسخة {version}…",
    "settings.update_later": "بعدين",
    "settings.update_offline": "الجهاز مش متصل ولسه فيه تعديلات ما اترفعتش. التحديث هيتثبت أول ما تترفع.",
    "settings.update_problem_manual": "النسخة دي مش بتحدّث نفسها. النسخة الجديدة موجودة في صفحة الإصدار.",
    "settings.update_problem_off": "النسخة دي مش بتحدّث نفسها: مفيهاش مفتاح التحديث.",
    "settings.update_problem_refused": "اترفض التحديث: توقيعه مش صحيح.",
    "settings.update_problem_unavailable": "تعذّر البحث عن تحديثات دلوقتي.",
    "settings.update_starting": "مستنيين المزامنة تعدّ التعديلات اللي لسه ما اترفعتش…",
    "settings.update_uploading": "بنرفع تعديلاتك الأول…",
    "settings.week_end": "«آخر الأسبوع»",
    "settings.week_end_value": "آخر يوم عمل في الأسبوع: {weekday}",
    "settings.week_monday": "الإثنين",
    "settings.week_saturday": "السبت",
    "settings.week_start": "أول يوم في الأسبوع",
    "settings.week_sunday": "الأحد",
    "shell.add_person": "إضافة شخص",
    "shell.add_workspace": "إضافة شغل",
    "shell.all_people": "كل الناس",
    "shell.back": "رجوع",
    "shell.frame_failed": "التطبيق ماتحمّلش. اتأكد من النت وجرّب تاني.",
    "shell.frame_retry": "جرّب تاني",
    "shell.group_plan": "تخطيط",
    "shell.group_reflect": "تأمل",
    "shell.group_system": "النظام",
    "shell.inbox": "الوارد",
    "shell.inbox_empty": "الوارد فاضي. أي حاجة لازم تتراجع هتظهر هنا.",
    "shell.item": "التفاصيل",
    "shell.item_missing": "الحاجة دي مش موجودة.",
    "shell.me": "أنا",
    "shell.me_empty": "مفيش حاجة هنا لسه.",
    "shell.navigation": "التنقل",
    "shell.not_yet": "الحتة دي لسه مش موجودة",
    "shell.people": "الناس",
    "shell.people_empty": "{gender, select, m {لسه مفيش ناس هنا — ضيف أول حد بتشتغل معاه} f {لسه مفيش ناس هنا — ضيفي أول حد بتشتغلي معاه} other {لسه مفيش ناس هنا. أول شخص يتضاف هيظهر هنا.}}",
    "shell.person": "شخص",
    "shell.person_edit": "تعديل شخص",
    "shell.person_merge": "دمج شخصين",
    "shell.person_missing": "الشخص ده مش موجود.",
    "shell.person_names": "الأسماء والألقاب",
    "shell.portfolio": "كل الشركات",
    "shell.project": "مشروع",
    "shell.project_groups": "مجموعات المشاريع",
    "shell.project_missing": "المشروع ده مش موجود.",
    "shell.record_first": "تسجيل أول فكرة",
    "shell.search": "بحث",
    "shell.search_empty": "البحث في الملاحظات والمهام والناس جاي قريب.",
    "shell.settings": "الإعدادات",
    "shell.settings_empty": "باقي الإعدادات جاية هنا قريب.",
    "shell.settings_section_soon": "القسم ده جاي قريب.",
    "shell.tags": "الوسوم",
    "shell.tags_empty": "مفيش وسوم لسه.",
    "shell.today": "النهارده",
    "shell.today_empty": "مفيش حاجة النهارده لسه. اللي بيتسجّل بيظهر هنا.",
    "shell.workspace": "شغل",
    "shell.workspace_missing": "الشغل ده مش موجود.",
    "shell.workspaces": "الشغل",
    "shell.workspaces_empty": "مفيش غير «شخصي» لسه. كل شغل بيتضاف بيظهر هنا.",
    "shell.write_it": "كتابة ملاحظة",
    "sign_in.again": "{gender, select, m {لازم تسجّل دخول تاني — ملفاتك محفوظة.} f {لازم تسجّلي دخول تاني — ملفاتك محفوظة.} other {لازم تسجيل الدخول تاني — الملفات اللي على الجهاز محفوظة.}}",
    "sign_in.code": "الكود (6 أرقام)",
    "sign_in.code_hint": "الرابط اللي في الرسالة بيشتغل كمان على الجهاز ده.",
    "sign_in.code_invalid": "الكود 6 أرقام.",
    "sign_in.code_wrong": "الكود ده غلط أو انتهى. ممكن طلب كود جديد.",
    "sign_in.email": "البريد الإلكتروني",
    "sign_in.email_invalid": "يلزم عنوان بريد كامل، مثل name@example.com.",
    "sign_in.intro": "يصل رابط دخول وكود من 6 أرقام إلى البريد المكتوب هنا.",
    "sign_in.link_body": "الرابط بيشتغل مرة واحدة. الدخول بيبدأ بعد الضغط على الزر بس.",
    "sign_in.link_missing": "الرابط ده ناقص. ممكن طلب رابط جديد من صفحة الدخول.",
    "sign_in.link_title": "تسجيل الدخول على الجهاز ده",
    "sign_in.link_used": "الرابط ده اتستخدم قبل كده أو انتهى. ممكن طلب رابط جديد من صفحة الدخول.",
    "sign_in.other_email": "بريد آخر",
    "sign_in.passkey": "الدخول بمفتاح المرور",
    "sign_in.passkey_cancelled": "اتلغى الدخول بمفتاح المرور.",
    "sign_in.passkey_failed": "مفتاح المرور ده ما اشتغلش. ممكن المحاولة تاني، أو الدخول بالكود اللي في البريد.",
    "sign_in.passkeys": "مفاتيح المرور",
    "sign_in.removed": "{gender, select, m {الجهاز ده اتفصل من حسابك.} f {الجهاز ده اتفصل من حسابك.} other {الجهاز ده اتفصل من الحساب.}}",
    "sign_in.resend": "إعادة الإرسال",
    "sign_in.resent": "رابط وكود جداد في الطريق، والقدام مبقوش شغالين.",
    "sign_in.send": "إرسال الرابط",
    "sign_in.sent_body": "اتبعت رابط وكود على {email}. بيشتغلوا مرة واحدة لمدة 15 دقيقة.",
    "sign_in.sent_title": "اتبعت الرابط والكود",
    "sign_in.sign_out": "تسجيل الخروج",
    "sign_in.submit": "تسجيل الدخول",
    "sign_in.title": "تسجيل الدخول",
    "sign_in.to_sign_in": "صفحة الدخول",
    "speech.cost_rule": "قاعدة تكلفة الصوت: الصوت اللي بيتستخدم في كل حتة بيفضل جوّه الميزانية الشهرية. صوت مميّز لملخّص الصبح بس لما يكون فيه توفير معروف بيغطّيه، ومن غير ما نعدّي حد الـ 50 دولار من وراك أبداً.",
    "speech.heading": "مزوّدين الصوت",
    "speech.intro": "دوّن يقدر كمان يبعت الصوت لمزوّدين دول على طول بمفتاح الحساب. المفتاح بيتحفظ متشفّر على السيرفر ومش بيظهر تاني أبداً، ولا حتى على الجهاز ده.",
    "speech.key_cancel": "إلغاء",
    "speech.key_hint": "الصقه مرة واحدة. مش هيظهر تاني.",
    "speech.key_invalid": "الصق المفتاح كله من غير مسافات.",
    "speech.key_label": "مفتاح الـ API",
    "speech.key_none": "لسه مفيش مفتاح",
    "speech.key_remove": "امسح المفتاح",
    "speech.key_removed": "المفتاح اتمسح",
    "speech.key_replace": "غيّر المفتاح",
    "speech.key_save": "احفظ المفتاح",
    "speech.key_saved": "المفتاح اتحفظ",
    "speech.key_set": "المفتاح اتحفظ {time}",
    "speech.name_azure": "Azure Speech",
    "speech.name_elevenlabs": "ElevenLabs",
    "speech.name_google": "Google Cloud speech",
    "speech.name_soniox": "Soniox",
    "speech.no_master_key": "السيرفر ده لسه مايقدرش يحفظ مفاتيح. اللي مشغّله لازم يحط المفتاح الرئيسي الأول.",
    "speech.off": "مقفول",
    "speech.on": "شغّال",
    "speech.region_hint": "زي ما هي في بوابة Azure، مثلاً westeurope.",
    "speech.region_invalid": "حروف إنجليزي صغيرة وأرقام بس، مثلاً westeurope.",
    "speech.region_label": "المنطقة",
    "speech.region_save": "احفظ المنطقة",
    "speech.state_needs_key": "ناقصه مفتاح",
    "speech.state_needs_region": "ناقصه منطقة",
    "speech.state_off": "مقفول",
    "speech.state_ready": "جاهز",
    "speech.switch_label": "استخدم {provider}",
    "speech.test": "جرّب الاتصال",
    "speech.test_about": "التجربة بتخلّي المزوّد يقرا جملة عربي طولها 3 ثواني بصوت عالي وبعدين يكتبها تاني. بتتكلّف سعر المزوّد للـ 3 ثواني دول.",
    "speech.test_empty_transcript": "المزوّد ردّ بس ماسمعش حاجة.",
    "speech.test_key_rejected": "المزوّد رفض المفتاح.",
    "speech.test_key_unreadable": "المفتاح المحفوظ مش بيتقري. لازم يتدخل تاني.",
    "speech.test_ok": "شغّال. سمع: «{heard}» ({seconds} ث)",
    "speech.test_provider_error": "المزوّد عنده مشكلة. جرّب تاني بعدين.",
    "speech.test_rate_limited": "طلبات كتير للمزوّد. جرّب تاني بعدين.",
    "speech.test_request_rejected": "المزوّد رفض الطلب. راجع المنطقة.",
    "speech.test_timeout": "المزوّد اتأخّر في الرد.",
    "speech.test_unreachable": "مقدرناش نوصل للمزوّد.",
    "switcher.failed": "التغيير ما اتحفظش، والشركة زي ما هي.",
    "switcher.manage": "إدارة الشركات",
    "switcher.no_match": "مفيش شركة اسمها «{query}»",
    "switcher.search": "البحث في الشركات",
    "switcher.shortcut": "الاختصار: {keys}",
    "switcher.title": "تغيير الشركة",
    "switcher.unavailable": "القايمة ما اتحمّلتش. هتظهر لما النت يرجع.",
    "sync.count": "{count, number}",
    "sync.details": "التفاصيل",
    "sync.error": "مشكلة في المزامنة",
    "sync.last_synced": "آخر مزامنة",
    "sync.lost_edits": "التعديلات اللي اتعملت على الجهاز ده قبل {date} ولسه ماكانتش اتزامنت ماينفعش ترجع. كل اللي كان اتزامن رجع.",
    "sync.never_synced": "لسه ما حصلتش",
    "sync.offline": "غير متصل",
    "sync.offline_pending": "{count, plural, zero {غير متصل} one {غير متصل · تعديل واحد مستني} two {غير متصل · تعديلين مستنيين} few {غير متصل · # تعديلات مستنية} many {غير متصل · # تعديل مستني} other {غير متصل · # تعديل مستني}}",
    "sync.pending": "تعديلات مستنية الرفع",
    "sync.rejected_notice": "{count, plural, zero {مفيش تعديلات مستنية تحديث} one {تعديل واحد مستني تحديث التطبيق، ومحفوظ على الجهاز.} two {تعديلين مستنيين تحديث التطبيق، ومحفوظين على الجهاز.} few {# تعديلات مستنية تحديث التطبيق، ومحفوظة على الجهاز.} many {# تعديل مستني تحديث التطبيق، ومحفوظ على الجهاز.} other {# تعديل مستني تحديث التطبيق، ومحفوظ على الجهاز.}}",
    "sync.status": "الحالة",
    "sync.sync_now": "مزامنة الآن",
    "sync.synced": "متزامن",
    "sync.syncing": "جاري المزامنة…",
    "sync.title": "المزامنة",
    "sync.update_required": "المزامنة واقفة لحد تحديث التطبيق. التسجيلات والتعديلات محفوظة على الجهاز.",
    "sync.waiting_for_update": "{count, plural, zero {مفيش تعديلات مستنية تحديث} one {تعديل واحد مستني تحديث} two {تعديلين مستنيين تحديث} few {# تعديلات مستنية تحديث} many {# تعديل مستني تحديث} other {# تعديل مستني تحديث}}",
    "sync.waiting_for_update_hint": "محفوظة على الجهاز، وهتتبعت لوحدها بعد تحديث التطبيق.",
    "tags.all_workspaces": "كل الشغل",
    "tags.cancel": "إلغاء",
    "tags.delete": "حذف",
    "tags.delete_message": "{count, plural, zero {مش على أي حاجة.} one {هيتشال من حاجة واحدة.} two {هيتشال من حاجتين.} few {هيتشال من # حاجات.} many {هيتشال من # حاجة.} other {هيتشال من # حاجة.}}",
    "tags.delete_ok": "حذف",
    "tags.delete_title": "حذف «{name}»؟",
    "tags.deleted_toast": "«{name}» اتحذف",
    "tags.empty": "مفيش وسوم لسه. أي #وسم بيتكتب في حاجة بيظهر هنا.",
    "tags.failed": "التغيير ماتمّش، ومفيش حاجة اتغيّرت.",
    "tags.intro": "الوسوم بتلم الحاجات من أي شغل. من هنا الوسم يتغيّر اسمه أو يتدمج في وسم تاني أو يتحذف.",
    "tags.items": "{count, plural, zero {مفيش حاجات} one {حاجة واحدة} two {حاجتين} few {# حاجات} many {# حاجة} other {# حاجة}}",
    "tags.loading": "الوسوم بتتحمّل…",
    "tags.merge": "دمج في وسم تاني",
    "tags.merge_already": "{count, plural, zero {ولا حاجة منهم عليها الوسمين.} one {حاجة واحدة منهم عليها الوسمين، وهيفضل عليها وسم واحد.} two {حاجتين منهم عليهم الوسمين، وهيفضل على كل واحدة وسم واحد.} few {# حاجات منهم عليهم الوسمين، وهيفضل على كل واحدة وسم واحد.} many {# حاجة منهم عليهم الوسمين، وهيفضل على كل واحدة وسم واحد.} other {# حاجة منهم عليهم الوسمين، وهيفضل على كل واحدة وسم واحد.}}",
    "tags.merge_choose": "دمج «{name}» في…",
    "tags.merge_gone": "«{from}» هيتحذف، والتراجع بيرجّعه على حاجاته.",
    "tags.merge_instead": "دمج في «{name}»",
    "tags.merge_moving": "{count, plural, zero {مفيش حاجات هتاخد «{into}».} one {حاجة واحدة هتاخد «{into}».} two {حاجتين هياخدوا «{into}».} few {# حاجات هتاخد «{into}».} many {# حاجة هتاخد «{into}».} other {# حاجة هتاخد «{into}».}}",
    "tags.merge_ok": "دمج",
    "tags.merge_ok_bulk": "{count, plural, zero {دمج} one {دمج حاجة واحدة} two {دمج حاجتين} few {دمج # حاجات} many {دمج # حاجة} other {دمج # حاجة}}",
    "tags.merge_targets": "الوسوم اللي ينفع الدمج فيها",
    "tags.merge_title": "دمج «{from}» في «{into}»",
    "tags.merge_total": "{count, plural, zero {بعد الدمج «{into}» مش هيبقى على أي حاجة.} one {بعد الدمج «{into}» هيبقى على حاجة واحدة.} two {بعد الدمج «{into}» هيبقى على حاجتين.} few {بعد الدمج «{into}» هيبقى على # حاجات.} many {بعد الدمج «{into}» هيبقى على # حاجة.} other {بعد الدمج «{into}» هيبقى على # حاجة.}}",
    "tags.merged_toast": "«{from}» اتدمج في «{into}»",
    "tags.more": "إجراءات «{name}»",
    "tags.name": "الاسم",
    "tags.name_required": "الاسم مطلوب.",
    "tags.name_taken": "فيه وسم تاني بالاسم ده: «{name}».",
    "tags.rename": "تغيير الاسم",
    "tags.rename_title": "تغيير اسم «{name}»",
    "tags.renamed_toast": "الاسم اتغيّر لـ«{name}»",
    "tags.save": "حفظ",
    "tags.undo": "تراجع",
    "tags.undo_failed": "التراجع ماتمّش.",
    "tags.undone": "التغيير اترجع",
    "time_settings.asr": "العصر",
    "time_settings.asr_method": "وقت العصر",
    "time_settings.asr_shafi": "الجمهور (الشافعي)",
    "time_settings.brief_time": "ملخص الصبح",
    "time_settings.close_day_time": "قفلة اليوم",
    "time_settings.day_period": "الصبح ولا بالليل",
    "time_settings.days_off_heading": "أيام الإجازة",
    "time_settings.days_off_hint": "أي يوم تاني يوم شغل. من غير أيام إجازة، كل الأيام أيام شغل.",
    "time_settings.days_off_last": "لازم يفضل يوم شغل واحد على الأقل.",
    "time_settings.days_off_none": "مفيش أيام إجازة",
    "time_settings.dhuhr": "الضهر",
    "time_settings.fajr": "الفجر",
    "time_settings.holiday_may_move": "ممكن يتأخر يوم حسب رؤية الهلال",
    "time_settings.holiday_range": "{start} – {end}",
    "time_settings.holidays_heading": "الإجازات المصرية",
    "time_settings.holidays_hint": "قائمة جاهزة. رمضان والعيدين وباقي المناسبات الإسلامية بتتحسب من التقويم الهجري.",
    "time_settings.hour": "الساعة",
    "time_settings.isha": "العشا",
    "time_settings.jumuah": "الجمعة",
    "time_settings.maghrib": "المغرب",
    "time_settings.method": "طريقة الحساب",
    "time_settings.method_egyptian": "الهيئة المصرية العامة للمساحة",
    "time_settings.minute": "الدقايق",
    "time_settings.next": "الجاية",
    "time_settings.prayer_heading": "مواقيت الصلاة",
    "time_settings.prayer_hidden": "مواقيت الصلاة مش ظاهرة: المزايا الدينية مقفولة.",
    "time_settings.quiet_hours_heading": "ساعات الهدوء",
    "time_settings.quiet_hours_hint": "ساعات الهدوء بتتظبط من الإشعارات.",
    "time_settings.review_after": "{weekday}، بعد {prayer} بـ{duration}",
    "time_settings.review_at": "{weekday} الساعة {time}",
    "time_settings.review_before": "{weekday}، قبل {prayer} بـ{duration}",
    "time_settings.review_heading": "مراجعة الأسبوع",
    "time_settings.rituals_heading": "ملخص الصبح وقفلة اليوم",
    "time_settings.save": "حفظ {name} الساعة {time}",
    "time_settings.saved": "اتحفظ",
    "time_settings.today_in": "النهارده في {city}",
    "time_settings.waiting": "المدينة وأيام الإجازة ومواعيد اليوم هتبقى متاحة أول ما الإعدادات تتزامن على الجهاز ده.",
    "tools.items.set_status": "{count, plural, zero {تغيير الحالة إلى «{status}»} one {تغيير حالة حاجة إلى «{status}»} two {تغيير حالة حاجتين إلى «{status}»} few {تغيير حالة # حاجات إلى «{status}»} many {تغيير حالة # حاجة إلى «{status}»} other {تغيير حالة # حاجة إلى «{status}»}}",
    "tools.people.create": "إضافة «{name}» للناس",
    "tools.people.get": "قراءة بيانات شخص",
    "tools.people.merge": "{count, plural, zero {دمج أشخاص} one {دمج شخص في شخص تاني} two {دمج شخصين في شخص واحد} few {دمج # أشخاص في شخص واحد} many {دمج # شخص في شخص واحد} other {دمج # شخص في شخص واحد}}",
    "tools.people.search": "البحث عن «{query}» في الناس",
    "tools.people.update": "{count, plural, zero {تعديل بيانات شخص} one {تعديل خانة في بيانات شخص} two {تعديل خانتين في بيانات شخص} few {تعديل # خانات في بيانات شخص} many {تعديل # خانة في بيانات شخص} other {تعديل # خانة في بيانات شخص}}",
    "tools.projects.create": "بدء مشروع «{name}»",
    "tools.projects.list": "عرض المشاريع",
    "tools.projects.move": "نقل مشروع بكل حاجاته لنشاط تاني",
    "tools.projects.set_status": "تغيير حالة مشروع إلى «{status}»",
    "tools.projects.update": "{count, plural, zero {تعديل بيانات مشروع} one {تعديل خانة في بيانات مشروع} two {تعديل خانتين في بيانات مشروع} few {تعديل # خانات في بيانات مشروع} many {تعديل # خانة في بيانات مشروع} other {تعديل # خانة في بيانات مشروع}}",
    "tools.projects.update_and_set_status": "{count, plural, zero {تعديل بيانات مشروع وتغيير حالته إلى «{status}»} one {تعديل خانة في بيانات مشروع وتغيير حالته إلى «{status}»} two {تعديل خانتين في بيانات مشروع وتغيير حالته إلى «{status}»} few {تعديل # خانات في بيانات مشروع وتغيير حالته إلى «{status}»} many {تعديل # خانة في بيانات مشروع وتغيير حالته إلى «{status}»} other {تعديل # خانة في بيانات مشروع وتغيير حالته إلى «{status}»}}",
    "tools.tags.apply": "{count, plural, zero {وضع وسم «{tag}»} one {وضع وسم «{tag}» على حاجة} two {وضع وسم «{tag}» على حاجتين} few {وضع وسم «{tag}» على # حاجات} many {وضع وسم «{tag}» على # حاجة} other {وضع وسم «{tag}» على # حاجة}}",
    "tools.tags.remove": "{count, plural, zero {شيل وسم «{tag}»} one {شيل وسم «{tag}» من حاجة} two {شيل وسم «{tag}» من حاجتين} few {شيل وسم «{tag}» من # حاجات} many {شيل وسم «{tag}» من # حاجة} other {شيل وسم «{tag}» من # حاجة}}",
    "vocabulary_kinds.brand": "علامة تجارية",
    "vocabulary_kinds.jargon": "مصطلح",
    "vocabulary_kinds.place": "مكان",
    "vocabulary_kinds.product": "منتج",
    "when.explain": "الميعاد: «{phrase}» = {date}",
    "when.explain_before": "الميعاد: «{phrase}» = لحد {date}",
    "when.explain_by": "الميعاد: «{phrase}» = {date} بالكتير",
    "when.explain_calendar_unconfirmed": "{gender, select, m {حسب التقويم — أكّد {event, select, eid {ميعاد العيد} other {بداية رمضان}}} f {حسب التقويم — أكّدي {event, select, eid {ميعاد العيد} other {بداية رمضان}}} other {حسب التقويم — {event, select, eid {ميعاد العيد} other {بداية رمضان}} لسه محتاج تأكيد}}",
    "when.explain_dst": "{time}، {shift, select, skipped {عشان الساعة اتقدمت اليوم ده} other {أول مرة، عشان الساعة اترجعت اليوم ده}}",
    "when.explain_fuzzy": "الميعاد: «{phrase}» = من غير ميعاد محدد",
    "when.explain_holiday_unconfirmed": "حسب القايمة — ممكن تتغيّر بقرار",
    "when.explain_not_workday": "الميعاد: «{phrase}» = {date}، وده يوم {weekday} ومش من أيام الشغل",
    "when.explain_rollover_today": "الميعاد: «{phrase}» = لحد الفجر ({date})، عشان النهار لسه ماطلعش",
    "when.explain_rollover_tomorrow": "الميعاد: «{phrase}» = {date}، عشان لسه قبل الفجر",
    "when.explain_week_end": "الميعاد: «{phrase}» = {date}، آخر يوم شغل في الأسبوع",
    "when.explain_week_start": "الميعاد: «{phrase}» = {date}، أول يوم شغل في الأسبوع",
    "when.explain_window": "الميعاد: «{phrase}» = {time}، ما بين {from} و{to}",
    "when.option": "{which, select, nearer {{date}، الأقرب} later {{date}، اللي بعده} other {{date}}}",
    "when.question": "{gender, select, m {تقصد {first} ولا {second}؟} f {تقصدي {first} ولا {second}؟} other {المقصود {first} ولا {second}؟}}",
    "work_week.apply_all": "نفس الساعات لكل أيام العمل",
    "work_week.change_hours": "تغيير ساعات {weekday}",
    "work_week.day_off": "إجازة",
    "work_week.days_label": "أيام العمل",
    "work_week.different": "ساعات مختلفة",
    "work_week.discard": "إلغاء التغييرات",
    "work_week.done": "تم",
    "work_week.end": "النهاية",
    "work_week.follows_mine": "مواعيدي",
    "work_week.follows_saved": "«{name}» رجعت على مواعيدك العادية.",
    "work_week.hours_label": "ساعات العمل",
    "work_week.hours_of": "ساعات {weekday}",
    "work_week.hours_value": "{start} – {end}",
    "work_week.hours_value_next_day": "{start} – {end} (اليوم التالي)",
    "work_week.mine_heading": "أسبوع العمل",
    "work_week.mine_hint": "منه بيتحسب «آخر النهار» و«آخر الأسبوع» والتخطيط. لو النهاية قبل البداية، الشغل بيخلص بعد نص الليل.",
    "work_week.own": "مواعيد خاصة",
    "work_week.problem_no_workday": "لازم يفضل يوم شغل واحد على الأقل.",
    "work_week.problem_same_time": "البداية والنهاية لازم يختلفوا.",
    "work_week.save": "حفظ أيام العمل وساعاته",
    "work_week.saved": "اتحفظت أيام وساعات الشغل",
    "work_week.start": "البداية",
    "work_week.waiting": "هتبقى متاحة أول ما الإعدادات تتزامن على الجهاز ده.",
    "work_week.workspace_hours": "مواعيد {name}",
    "work_week.workspaces_heading": "مواعيد مساحات العمل",
    "work_week.workspaces_hint": "مساحة العمل ممكن يبقى ليها أيام وساعات خاصة، زي مواعيد فتح مطعم. المهام اللي فيها بتمشي على مواعيدها.",
    "work_week.workspaces_none": "مفيش مساحات عمل لسه.",
    "workspace_colors.amber": "كهرماني",
    "workspace_colors.blue": "أزرق",
    "workspace_colors.green": "أخضر",
    "workspace_colors.lime": "ليموني",
    "workspace_colors.orange": "برتقالي",
    "workspace_colors.pink": "وردي",
    "workspace_colors.purple": "أرجواني",
    "workspace_colors.red": "أحمر",
    "workspace_colors.sky": "سماوي",
    "workspace_colors.slate": "رمادي",
    "workspace_colors.teal": "أخضر مزرق",
    "workspace_colors.violet": "بنفسجي",
    "workspace_icons.briefcase": "حقيبة",
    "workspace_icons.building_2": "مبنى مكاتب",
    "workspace_icons.camera": "كاميرا",
    "workspace_icons.car": "عربية",
    "workspace_icons.code": "برمجة",
    "workspace_icons.coffee": "قهوة",
    "workspace_icons.factory": "مصنع",
    "workspace_icons.graduation_cap": "تعليم",
    "workspace_icons.hammer": "شاكوش",
    "workspace_icons.heart": "قلب",
    "workspace_icons.house": "بيت",
    "workspace_icons.megaphone": "مكبر صوت",
    "workspace_icons.palette": "ألوان",
    "workspace_icons.plane": "سفر",
    "workspace_icons.scale": "قانون",
    "workspace_icons.scissors": "مقص",
    "workspace_icons.shirt": "ملابس",
    "workspace_icons.shopping_cart": "عربة تسوق",
    "workspace_icons.sprout": "زراعة",
    "workspace_icons.stethoscope": "عيادة",
    "workspace_icons.store": "محل",
    "workspace_icons.truck": "شاحنة",
    "workspace_icons.user": "شخص",
    "workspace_icons.utensils": "مطعم",
    "workspace_icons.wallet": "فلوس",
    "workspaces.archive": "أرشفة",
    "workspaces.archived_badge": "مؤرشف",
    "workspaces.archived_hint": "الشغل المؤرشف بيفضل بكل تاريخه وبيظهر في البحث. استرجعه عشان يرجع في قائمة التبديل.",
    "workspaces.archived_title": "المؤرشفة",
    "workspaces.archived_toast": "«{name}» اتأرشف",
    "workspaces.color": "اللون",
    "workspaces.create": "إنشاء",
    "workspaces.created_toast": "«{name}» اتعمل",
    "workspaces.delete_message": "الحذف النهائي للنشاط غير متاح بعد. وعند إتاحته، سيُنتظر 7 أيام قبل حذف أي شيء. وحتى ذلك الحين، تُبعد الأرشفة النشاط عن الطريق، ويمكن استرجاعه في أي وقت.",
    "workspaces.delete_ok": "حسنًا",
    "workspaces.delete_permanently": "حذف نهائي",
    "workspaces.delete_title": "حذف «{name}» نهائيًا؟",
    "workspaces.edit": "تعديل",
    "workspaces.empty_message": "مساحات الشغل الجديدة هتظهر هنا.",
    "workspaces.empty_title": "مفيش مساحات شغل لسه",
    "workspaces.icon": "الأيقونة",
    "workspaces.loading": "مساحات الشغل بتتحمّل…",
    "workspaces.more": "المزيد عن {name}",
    "workspaces.move_down": "نقل لأسفل",
    "workspaces.move_up": "نقل لأعلى",
    "workspaces.name": "الاسم",
    "workspaces.name_alt": "الاسم باللغة التانية",
    "workspaces.name_alt_hint": "اختياري، مثلًا «Zayed Kitchen» لـ«مطبخ زايد».",
    "workspaces.name_hint": "حتى 60 حرفًا.",
    "workspaces.name_required": "الاسم مطلوب.",
    "workspaces.name_taken": "فيه مساحة شغل تانية بنفس الاسم.",
    "workspaces.new": "مساحة شغل جديدة",
    "workspaces.order_failed": "تعذّر تغيير الترتيب. حاول مرة أخرى.",
    "workspaces.personal": "شخصي",
    "workspaces.restore": "استرجاع",
    "workspaces.restored_toast": "«{name}» رجع",
    "workspaces.save": "حفظ",
    "workspaces.saved_toast": "اتحفظ ✓",
    "workspaces.sheet_edit": "تعديل مساحة الشغل",
    "workspaces.sheet_new": "مساحة شغل جديدة",
    "workspaces.term": "الكلمة",
    "workspaces.term_add": "إضافة كلمة",
    "workspaces.term_kind": "نوع الكلمة",
    "workspaces.term_remove": "إزالة «{term}»",
    "workspaces.term_required": "الكلمة مطلوبة.",
    "workspaces.term_taken": "الكلمة دي موجودة في القائمة.",
    "workspaces.term_too_many_variants": "حتى {max, number} كتابات للكلمة.",
    "workspaces.term_variant_too_long": "كل كتابة حتى {max, number} حرفًا.",
    "workspaces.term_variants": "كتابات تانية",
    "workspaces.term_variants_hint": "اختياري. افصل بينها بفاصلة، مثلًا «Maadi، el ma3adi».",
    "workspaces.title": "مساحات الشغل",
    "workspaces.vocabulary": "المفردات",
    "workspaces.vocabulary_count": "{count, number} من {max, number} كلمة",
    "workspaces.vocabulary_empty": "مفيش كلمات لسه.",
    "workspaces.vocabulary_full": "القائمة مليانة: {max, number} كلمة بالأكثر.",
    "workspaces.vocabulary_hint": "كلمات الشغل ده اللي التفريغ والتصنيف لازم يعرفوها: الفروع، المنتجات، أسامي الموردين.",
  },
  en: {
    "ai_models.add_fallback": "Add fallback",
    "ai_models.back": "All tasks",
    "ai_models.batch": "Batch",
    "ai_models.budget_fallback": "When the budget runs out: {name}",
    "ai_models.cancel": "Cancel",
    "ai_models.capability.audio_in": "Hears audio",
    "ai_models.capability.audio_out": "Speaks",
    "ai_models.capability.embeddings": "Embeddings",
    "ai_models.capability.image_in": "Reads images",
    "ai_models.capability.long_ctx": "Long context",
    "ai_models.capability.structured": "Structured output",
    "ai_models.capability.temperature": "Temperature",
    "ai_models.capability.tools": "Tools",
    "ai_models.chain_heading": "Model chain",
    "ai_models.chain_hint": "The first model answers. When it fails, the next one in the list tries, in order.",
    "ai_models.change_primary": "Change main model",
    "ai_models.choose_fallback": "Choose a fallback",
    "ai_models.choose_primary": "Choose the main model",
    "ai_models.context": "{tokens}K context",
    "ai_models.eval_below_floor": "Eval {score, number}, below a floor",
    "ai_models.eval_not_evaluated": "Not evaluated",
    "ai_models.eval_score": "Eval {score, number}",
    "ai_models.fallback": "Fallback {position, number}",
    "ai_models.fallback_down": "Move {model} later",
    "ai_models.fallback_remove": "Remove {model}",
    "ai_models.fallback_up": "Move {model} earlier",
    "ai_models.fallbacks_full": "A chain has at most three fallbacks.",
    "ai_models.fallbacks_none": "No fallback: when the main model fails, the task waits.",
    "ai_models.intro": "Choose the model behind each AI task. Each model shows its price, its context and its last eval score for the task.",
    "ai_models.latency.l0": "Interactive",
    "ai_models.latency.l1": "Pipeline",
    "ai_models.latency.l2": "Background",
    "ai_models.latency.l3": "Within a day",
    "ai_models.layer.default": "Default",
    "ai_models.layer.env": "Server",
    "ai_models.layer.tenant": "Yours",
    "ai_models.loading": "Loading tasks…",
    "ai_models.max_tokens": "Max output tokens",
    "ai_models.max_tokens_hint": "Up to {max, number}. Empty uses the task's limit.",
    "ai_models.max_tokens_invalid": "A whole number from 1 to {max, number}.",
    "ai_models.models_empty": "No model matches.",
    "ai_models.models_more": "{count, number} more. Type to narrow the list.",
    "ai_models.models_search": "Search models",
    "ai_models.needs_online": "These settings need an internet connection.",
    "ai_models.no_model.greedy": "plain code, no model",
    "ai_models.no_model.pause": "pause until next month",
    "ai_models.no_model.template": "a fixed text",
    "ai_models.params_heading": "Parameters",
    "ai_models.price": "{input} in · {output} out per 1M tokens",
    "ai_models.price_speech": "Priced per use",
    "ai_models.primary": "Main model",
    "ai_models.problem.default_chain": "The default chain is used",
    "ai_models.problem.missing_capability": "Can't do this task",
    "ai_models.problem.model_gone": "No longer available",
    "ai_models.problem.only_for_speech": "Only for speech",
    "ai_models.problem.provider_not_set_up": "Provider not set up",
    "ai_models.problem.unknown_model": "Unknown model",
    "ai_models.prompt_version": "Prompt version {version}",
    "ai_models.purpose.agent_chat": "The assistant's replies, with reading and changing your things.",
    "ai_models.purpose.agent_chat_deep": "Turns of the assistant that need more thought.",
    "ai_models.purpose.agent_summarize": "A short summary and title of a long chat with the assistant.",
    "ai_models.purpose.agent_tool_use": "Scheduled jobs and bulk changes the assistant does without a chat.",
    "ai_models.purpose.brief_morning_script": "Writes the two-minute spoken morning brief.",
    "ai_models.purpose.close_day": "Summarises what was done, what moved and why.",
    "ai_models.purpose.detect_conflicts": "Explains clashes between businesses and goals that get no time.",
    "ai_models.purpose.extract_datetime": "Reads a date or time phrase the built-in rules could not.",
    "ai_models.purpose.extract_image": "Reads screenshots, receipts, whiteboards and photos of documents.",
    "ai_models.purpose.extract_items": "Turns a note into tasks, notes and reminders with their details.",
    "ai_models.purpose.goal_breakdown": "Breaks a goal into milestones and habits.",
    "ai_models.purpose.goal_match": "Suggests the goal a task belongs to.",
    "ai_models.purpose.intent_whatsapp": "Decides whether a WhatsApp message is a capture, a command or a reply.",
    "ai_models.purpose.letter_monthly": "Writes the monthly recap and its patterns.",
    "ai_models.purpose.nudge_compose": "Writes one short, specific nudge.",
    "ai_models.purpose.parse_email": "Turns a forwarded email into a capture.",
    "ai_models.purpose.plan_daily": "Plans the day around capacity, energy, prayers and deadlines.",
    "ai_models.purpose.pulse_business": "Writes the weekly health pulse of each business.",
    "ai_models.purpose.review_season": "The conversation that opens and closes a 12-week season.",
    "ai_models.purpose.review_weekly": "The weekly review conversation and plan against actual.",
    "ai_models.purpose.route_workspace": "Moves an item to the right workspace and project.",
    "ai_models.purpose.search_rewrite": "Turns a question into search queries and filters.",
    "ai_models.purpose.stt_diarize": "Transcribes long audio and tells the speakers apart.",
    "ai_models.purpose.stt_transcribe": "Turns a voice note into its exact words.",
    "ai_models.purpose.stt_utterance": "Hears a short spoken command or answer.",
    "ai_models.purpose.summarize_meeting": "Decisions, action items per person and follow-ups of a meeting.",
    "ai_models.purpose.text_cleanup": "Punctuation, filler words and Franco to Arabic letters.",
    "ai_models.purpose.tts_speak": "Reads replies and the morning brief aloud in Egyptian Arabic.",
    "ai_models.purpose.wrapped_yearly": "The story of your year.",
    "ai_models.reasoning": "Reasoning",
    "ai_models.reasoning_level.high": "High",
    "ai_models.reasoning_level.low": "Low",
    "ai_models.reasoning_level.medium": "Medium",
    "ai_models.reasoning_level.minimal": "Minimal",
    "ai_models.reasoning_level.off": "Off",
    "ai_models.requires": "Needs: {list}",
    "ai_models.reset": "Reset to default",
    "ai_models.reset_done": "Back to the default",
    "ai_models.retry": "Try again",
    "ai_models.save": "Save",
    "ai_models.saved": "Saved",
    "ai_models.task.agent_chat": "Assistant chat",
    "ai_models.task.agent_chat_deep": "Assistant, harder questions",
    "ai_models.task.agent_summarize": "Chat summary",
    "ai_models.task.agent_tool_use": "Background assistant runs",
    "ai_models.task.brief_morning_script": "Morning brief script",
    "ai_models.task.close_day": "Close the day",
    "ai_models.task.detect_conflicts": "Conflicts",
    "ai_models.task.extract_datetime": "Dates and times",
    "ai_models.task.extract_image": "Images",
    "ai_models.task.extract_items": "Extract items",
    "ai_models.task.goal_breakdown": "Goal breakdown",
    "ai_models.task.goal_match": "Goal match",
    "ai_models.task.intent_whatsapp": "WhatsApp messages",
    "ai_models.task.letter_monthly": "Monthly letter",
    "ai_models.task.nudge_compose": "Nudges",
    "ai_models.task.parse_email": "Email in",
    "ai_models.task.plan_daily": "Daily plan",
    "ai_models.task.pulse_business": "Business pulse",
    "ai_models.task.review_season": "Season review",
    "ai_models.task.review_weekly": "Weekly review",
    "ai_models.task.route_workspace": "Choose workspace",
    "ai_models.task.search_rewrite": "Search questions",
    "ai_models.task.stt_diarize": "Meeting transcription",
    "ai_models.task.stt_transcribe": "Transcription",
    "ai_models.task.stt_utterance": "Short voice commands",
    "ai_models.task.summarize_meeting": "Meeting summary",
    "ai_models.task.text_cleanup": "Clean up text",
    "ai_models.task.tts_speak": "Voice",
    "ai_models.task.wrapped_yearly": "Year wrapped",
    "ai_models.tasks_heading": "Tasks",
    "ai_models.temperature": "Temperature",
    "ai_models.temperature_hint": "From 0 to 2. Empty uses the model's default.",
    "ai_models.temperature_invalid": "A number from 0 to 2.",
    "ai_models.try.choose": "Choose a model to try",
    "ai_models.try.choose_title": "Choose a model to try",
    "ai_models.try.compare.cheaper": "Cheaper than the current model",
    "ai_models.try.compare.dearer": "Costs more than the current model",
    "ai_models.try.compare.same": "About the same cost as the current model",
    "ai_models.try.cost": "{cost} per {runs, number} runs",
    "ai_models.try.cost_estimated": "{cost} per {runs, number} runs, estimated",
    "ai_models.try.cost_unknown": "Cost not known yet",
    "ai_models.try.current": "Current model",
    "ai_models.try.failed": "No usable answer ({code})",
    "ai_models.try.heading": "Try a model",
    "ai_models.try.hint": "Runs a made-up note with the current main model and with another, so their answers, cost and speed can be compared before saving. The runs count toward this month's AI budget.",
    "ai_models.try.latency": "{ms, number} ms",
    "ai_models.try.model": "Model to try: {model}",
    "ai_models.try.model_none": "No model chosen to try yet.",
    "ai_models.try.open": "Try a model",
    "ai_models.try.requests": "Requests: {count, number}",
    "ai_models.try.results": "Answers side by side",
    "ai_models.try.run": "Run both",
    "ai_models.try.same_model": "This is the current main model, so both sides show the same run.",
    "ai_models.try.samples": "Sample note",
    "ai_models.try.samples_loading": "Loading the samples…",
    "ai_models.try.samples_none": "This task has no stored sample yet, so it cannot be tried here.",
    "ai_models.try.source.typed": "Typed",
    "ai_models.try.source.voice": "Spoken",
    "ai_models.try.tokens": "{input, number} tokens in, {output, number} out",
    "ai_models.try.tried": "Model on trial",
    "ai_models.unevaluated_body": "These models have no eval result for this task, so nobody knows how well they do it: {models}. The change is recorded.",
    "ai_models.unevaluated_confirm": "Use anyway",
    "ai_models.unevaluated_title": "Use a model that was not evaluated?",
    "ai_models.zdr": "ZDR",
    "alerts.action": "Check devices",
    "alerts.count": "Events: {count, number}",
    "alerts.device": "Device: {device}",
    "alerts.device_none": "Device: not one device",
    "alerts.intro": "Dawwen noticed a security event. The details below are codes and times only.",
    "alerts.kind": "What: {kind}",
    "alerts.network": "Network: {network}",
    "alerts.runbook": "What to do: {url}",
    "alerts.subject_capture_credential_reuse": "A copied capture credential was used",
    "alerts.subject_grants": "New access to this account",
    "alerts.subject_other": "Security alert",
    "alerts.subject_probe_credential_misuse": "The probe credential was refused",
    "alerts.subject_rate_limit": "Many requests were refused",
    "alerts.subject_rejected_inbound": "Messages from outside were rejected",
    "alerts.subject_sign_in_failures": "Many failed sign-ins",
    "alerts.subject_token_reuse": "An old sign-in token was used",
    "alerts.summary_intro": "More security alerts arrived than one email each can show. They are listed below, and all of them are in the security activity.",
    "alerts.summary_line": "{kind}: {time}",
    "alerts.summary_subject": "{count, plural, one {# more security alert} other {# more security alerts}}",
    "alerts.when": "When: {time}",
    "app.close": "Close",
    "app.language_later": "It will change when the recording ends",
    "app.name": "Dawwen",
    "app.safari_storage": "Safari deletes a site’s data after 7 days without a visit, including changes that are not sent yet. Install Dawwen as an app (Share → Add to Home Screen, or File → Add to Dock), or use the desktop app.",
    "app.safari_storage_hide": "Got it",
    "auth.burst_body": "A sign-in link for this account was requested 5 times within an hour. If you do not know these requests, ignore their emails: nobody can sign in without the link or the code.",
    "auth.burst_subject": "Many sign-in requests for this account",
    "auth.change_body": "A security setting of this account was just changed, after a confirmation on one of its devices. If this was not you, sign out everywhere in Settings and check the devices.",
    "auth.change_subject": "A security setting was changed",
    "auth.link_action": "Sign in",
    "auth.link_code": "Sign-in code: {code}",
    "auth.link_how": "Type the code in the app, or press the button. The code and the link work once, for 15 minutes.",
    "auth.link_ignore": "If you did not ask for this, you can ignore this email.",
    "auth.link_subject": "Sign in to Dawwen",
    "auth.locked_body": "Someone is trying to sign in to this account with a code, so codes are locked for 24 hours. The link of the latest sign-in email still works.",
    "auth.locked_subject": "Sign-in codes locked for 24 hours",
    "auth.other_device_body": "A sign-in link was used on another device than the one that asked for it. If this was not you, revoke that device in Settings.",
    "auth.other_device_subject": "Sign-in on another device",
    "auth.reuse_body": "An old sign-in token of one of your devices was used, so that device was signed out to be safe. Its data is kept, and it needs to sign in again. If you did not expect this, check your devices in Settings.",
    "auth.reuse_subject": "Sign-in ended on one of your devices",
    "auth.step_up_code": "Confirmation code: {code}",
    "auth.step_up_how": "Type it in the app that asked for it. It works once, for 15 minutes.",
    "auth.step_up_ignore": "If you did not ask for it, someone may be using a signed-in device: check your devices in Settings.",
    "auth.step_up_subject": "Confirm a change in Dawwen",
    "calendar.action_earlier_day": "One day earlier",
    "calendar.action_earlier_time": "15 minutes earlier",
    "calendar.action_later_day": "One day later",
    "calendar.action_later_time": "15 minutes later",
    "calendar.action_longer": "15 minutes longer",
    "calendar.action_open": "Open",
    "calendar.action_shorter": "15 minutes shorter",
    "calendar.actions": "Actions for {title}",
    "calendar.all_day": "All day",
    "calendar.continues": "{when}, continues",
    "calendar.day_label": "{date}{off, select, yes {, day off} other {}}, {count, plural, =0 {nothing planned} one {# entry} other {# entries}}",
    "calendar.day_off": "Day off",
    "calendar.empty": "Nothing in these days yet.",
    "calendar.entry_label": "{title}, {kind, select, event {event} task {task} deadline {deadline} other {calendar event}}, {when}{done, select, yes {, done} other {}}",
    "calendar.failed": "The move did not go through; nothing changed.",
    "calendar.fewer": "Show fewer",
    "calendar.head_label": "{shown}, {label}",
    "calendar.more": "+{count, number}",
    "calendar.more_label": "{count, plural, one {# more} other {# more}}, open the day",
    "calendar.more_show_label": "{count, plural, one {# more} other {# more}}, show them all",
    "calendar.move_to": "Move to",
    "calendar.moved": "Moved to {day}",
    "calendar.next": "Next",
    "calendar.open": "Calendar",
    "calendar.previous": "Previous",
    "calendar.projects": "Projects",
    "calendar.range": "{from} – {to}",
    "calendar.read_only": "This one cannot be moved here.",
    "calendar.time_range": "{from} to {to}",
    "calendar.today": "Today",
    "calendar.undo": "Undo",
    "calendar.undone": "The move is undone",
    "calendar.view_day": "Day",
    "calendar.view_month": "Month",
    "calendar.view_three_days": "3 days",
    "calendar.view_week": "Week",
    "calendar.views": "Calendar view",
    "capture.suggestion_also": "Also called {name}",
    "capture.suggestion_new_person": "New person? “{name}”",
    "capture.suggestion_new_tag": "New tag “{name}”",
    "capture.suggestions": "Suggestions",
    "captures.action.discard": "Delete recording",
    "captures.action.record_again": "Record again",
    "captures.action.retry": "Retry",
    "captures.failure_body.audio_missing": "The file was removed from the device before it uploaded, so there is nothing to turn into text. If you remember what you said, record it again.",
    "captures.failure_body.empty_audio": "If you were speaking, record again with the phone closer.",
    "captures.failure_body.media_rejected": "It isn't a known audio format, or it's over the size limit. The original file is kept, and you can retry.",
    "captures.failure_body.no_zdr_provider": "This recording has other people's voices, so it only goes to a service that keeps nothing of it, and none is available right now. The audio is kept and was not sent anywhere; you can retry later.",
    "captures.failure_body.stt_failed": "The speech-to-text service couldn't finish right now. The audio is kept, and you can retry in a little while.",
    "captures.failure_body.stt_partial": "The rest is in text and waiting for review. Retry converts only the missing part.",
    "captures.failure_body.unknown": "The audio is kept. You can listen to it or retry.",
    "captures.failure_title.audio_missing": "The audio is missing from the device",
    "captures.failure_title.empty_audio": "The recording is empty — no speech was heard",
    "captures.failure_title.media_rejected": "This file can't be opened",
    "captures.failure_title.no_zdr_provider": "No private service can turn this audio into text right now",
    "captures.failure_title.stt_failed": "The recording wasn't turned into text",
    "captures.failure_title.stt_partial": "Part of the recording wasn't turned into text",
    "captures.failure_title.unknown": "Couldn't understand the recording",
    "captures.slow.attempt": "Attempt {count, number}",
    "captures.slow.body": "Every recording goes through a few steps: preparing the audio, turning it into text, understanding it and filing it. The current step is shown above. A weak connection or a busy service makes it slower, and the recording is kept either way.",
    "captures.slow.offline": "This device is offline. The recording is kept on it and continues once the connection is back.",
    "captures.slow.title": "Why is this taking a while?",
    "captures.state.cleaning": "Tidying the text…",
    "captures.state.extracting": "Understanding…",
    "captures.state.failed": "Not processed",
    "captures.state.filed": "Saved ✓",
    "captures.state.needs_review": "Waiting for review",
    "captures.state.normalizing": "Preparing the audio…",
    "captures.state.pending": "Waiting…",
    "captures.state.routing": "Finding where it goes…",
    "captures.state.transcribing": "Turning into text…",
    "captures.transcript.audio_deleted": "{days, plural, one {The audio was deleted after # day — the text is still here} other {The audio was deleted after # days — the text is still here}}",
    "captures.transcript.empty": "There's no text in this recording",
    "captures.transcript.local_audio": "Playing from this device — not uploaded yet",
    "captures.transcript.low_confidence": "Uncertain word",
    "captures.transcript.no_timing": "This recording has no exact timing",
    "captures.transcript.pause": "Pause",
    "captures.transcript.pending": "The text will appear here once it's ready.",
    "captures.transcript.play": "Play",
    "captures.transcript.retranscribe": "Re-transcribe",
    "captures.transcript.show_clean": "Clean text",
    "captures.transcript.show_raw": "Original text",
    "captures.transcript.title": "Transcript",
    "dates.add_time": "Add time",
    "dates.chip": "{date} · {relative}",
    "dates.clear": "Clear date",
    "dates.close": "Close",
    "dates.day_off": "Day off",
    "dates.day_period": "AM or PM",
    "dates.done": "Done",
    "dates.due": "Due date",
    "dates.hour": "Hour",
    "dates.minute": "Minutes",
    "dates.next_month": "Next month",
    "dates.none": "No date",
    "dates.previous_month": "Previous month",
    "dates.quick": "Quick picks",
    "dates.quick_after_dhuhr": "After Dhuhr",
    "dates.quick_after_eid": "After Eid",
    "dates.quick_next_week": "Next week",
    "dates.quick_tomorrow": "Tomorrow",
    "dates.quick_week_end": "End of the week",
    "dates.remove_time": "Remove time",
    "dates.today": "Today",
    "devices.cancel": "Keep it",
    "devices.current": "This device",
    "devices.empty": "No other device is signed in.",
    "devices.heading": "Signed-in devices",
    "devices.intro": "Remove a device you lost or no longer use. To leave this one, sign out.",
    "devices.last_seen": "Last active {time}",
    "devices.last_seen_version": "Last active {time} · version {version}",
    "devices.never_seen": "Not used yet",
    "devices.platform_android": "Android phone",
    "devices.platform_android_tablet": "Android tablet",
    "devices.platform_ios": "iPhone",
    "devices.platform_ipad": "iPad",
    "devices.platform_linux": "Linux computer",
    "devices.platform_macos": "Mac",
    "devices.platform_share": "Share menu",
    "devices.platform_watchos": "Apple Watch",
    "devices.platform_wearos": "Wear OS watch",
    "devices.platform_web": "Web browser",
    "devices.platform_windows": "Windows computer",
    "devices.restricted": "Limited until {time}",
    "devices.revoke": "Remove",
    "devices.revoke_body": "It is signed out, and at its next connection everything Dawwen keeps on it is deleted, including recordings that have not uploaded yet.",
    "devices.revoke_confirm": "Remove and erase",
    "devices.revoke_title": "Remove {device}?",
    "devices.revoked": "Device removed",
    "devices.signed_out": "Signed out",
    "due.clock": "{time}{part, select, morning {} noon {} afternoon {} evening {} night {} other {}}",
    "due.fuzzy": "{state, select, near {Due soon} other {Soon}}",
    "due.month_end": "{which, select, next {End of next month} other {End of the month}}",
    "due.overdue_days": "{count, plural, =0 {Overdue} one {# day overdue} other {# days overdue}}",
    "due.overdue_since": "Overdue since {when}",
    "due.week_end": "{which, select, next {End of next week} other {End of the week}}",
    "energy.all_off": "Every hour is off: no work is planned.",
    "energy.brush_hint": "Choose a level, then tap the hours it fits.",
    "energy.brush_label": "Level to set",
    "energy.custom": "Custom",
    "energy.discard": "Discard changes",
    "energy.heading": "Energy through the day",
    "energy.hint": "Dawwen puts demanding work in your high hours and light work, such as calls and replies, in the low ones. No work is planned in the off hours.",
    "energy.hours_label": "Energy by hour",
    "energy.level_high": "High",
    "energy.level_low": "Low",
    "energy.level_medium": "Medium",
    "energy.level_off": "Off",
    "energy.preset_morning": "Morning person",
    "energy.preset_night": "Night owl",
    "energy.preset_usual": "Usual",
    "energy.presets_label": "Presets",
    "energy.save": "Save energy profile",
    "energy.saved": "Energy profile saved",
    "energy.span": "{start} – {end}: {level}",
    "errors.already_exists": "This item already exists.",
    "errors.budget_capped": "This month's AI budget is used up, so trying models waits until the cap is raised or the month ends.",
    "errors.client_too_old": "This version is too old. Please update the app to continue. Your changes are safe on this device.",
    "errors.conflict_natural_key": "A matching item already exists. Please change the details and try again.",
    "errors.dependency_rejected": "This change was not saved because it depends on another change that was refused.",
    "errors.device_restricted": "This action is locked on this new device for now. Approve it from another device or use a passkey.",
    "errors.forbidden": "This account is not allowed to do this.",
    "errors.internal": "Something went wrong on our side. Please try again in a little while.",
    "errors.invalid_args": "The change could not be saved: some of the details are not valid. Please check them.",
    "errors.invalid_request": "The request could not be completed: some of the details are not valid. Please check them.",
    "errors.item_parent": "It cannot go under that item: only tasks and follow-ups hold subtasks, at most 3 levels deep, in the same workspace, and never under one of its own subtasks.",
    "errors.model_capability": "This model cannot do this task. Please choose one of the models offered for it.",
    "errors.model_unavailable": "This model is no longer available. Please choose another one.",
    "errors.model_unevaluated": "This model has not been evaluated for this task yet. Please confirm that you want to use it anyway.",
    "errors.not_client_callable": "This action is not available in the app.",
    "errors.not_found": "This item no longer exists.",
    "errors.person_merged": "This person was merged into another. Undo the merge to bring them back with their links and names.",
    "errors.rate_limited": "Too many attempts in a short time. Please try again in a little while.",
    "errors.recurrence": "This repeating item cannot be changed this way. Please reload it and try again.",
    "errors.reminder_no_due": "This item has no due date or time, so a reminder cannot be set before it. Please pick a time for the reminder.",
    "errors.server_owned": "The app cannot change this information.",
    "errors.session_revoked": "This device has been signed out. Please sign in again.",
    "errors.status_transition": "It cannot move to that status from its current one. Choose another status, or reopen it first.",
    "errors.step_up_required": "Please confirm that it is you before this action.",
    "errors.tenant_mismatch": "This item does not belong to this account.",
    "errors.too_large": "This is larger than the limit. Please make it smaller and try again.",
    "errors.unauthenticated": "Please sign in to continue.",
    "errors.unavailable": "The service is not available right now. Please try again in a little while.",
    "errors.unknown": "Something unexpected went wrong.",
    "errors.unknown_command": "The server does not know this change. Please update the app.",
    "errors.workspace_personal_locked": "The Personal workspace cannot be archived or deleted: it is where everything can always be filed.",
    "format.after_tomorrow": "In 2 days",
    "format.am": "AM",
    "format.before_yesterday": "2 days ago",
    "format.day_and_time": "{day}, {time}",
    "format.hours": "{count, plural, one {# hour} other {# hours}}",
    "format.hours_and_minutes": "{hours} {minutes}",
    "format.hours_and_part": "{part, select, quarter {{hours} 15 minutes} third {{hours} 20 minutes} half {{hours} 30 minutes} other {{hours}}}",
    "format.minutes": "{count, plural, one {# minute} other {# minutes}}",
    "format.part_of_hour": "{part, select, quarter {15 minutes} third {20 minutes} half {30 minutes} three_quarters {45 minutes} other {}}",
    "format.pm": "PM",
    "format.pounds": "EGP {amount}",
    "format.today": "Today",
    "format.tomorrow": "Tomorrow",
    "format.yesterday": "Yesterday",
    "items.chip_no_priority": "No priority",
    "items.chip_no_project": "No project",
    "items.chip_no_tags": "No tags",
    "items.chip_parent": "Under: {title}",
    "items.chip_priority": "Priority: {priority}",
    "items.chip_project": "Project: {project}",
    "items.chip_status": "Status: {status}",
    "items.chip_tags": "Tags",
    "items.detail_chips": "Details",
    "items.detail_close": "Close",
    "items.detail_complete": "Complete “{title}”",
    "items.detail_deleted": "Deleted",
    "items.detail_done_at": "Done {when}",
    "items.detail_loading": "Loading the item…",
    "items.detail_offline": "Offline. Changes are kept on this device and sync later.",
    "items.detail_reopen": "Reopen “{title}”",
    "items.menu_actions": "Actions for “{title}”",
    "items.menu_complete": "Complete",
    "items.menu_no_tags": "No tags in this workspace yet.",
    "items.menu_open": "Open",
    "items.menu_open_parent": "Open the parent task",
    "items.menu_parent": "Parent task",
    "items.menu_priority": "Priority",
    "items.menu_reopen": "Reopen",
    "items.menu_status": "Status",
    "items.menu_tags": "Tags",
    "items.menu_top_level": "Move to the top level",
    "items.priority_1": "Urgent",
    "items.priority_2": "High",
    "items.priority_3": "Normal",
    "items.priority_4": "Low",
    "items.status_cancelled": "Cancelled",
    "items.status_done": "Done",
    "items.status_in_progress": "In progress",
    "items.status_inbox": "Unfiled",
    "items.status_someday": "Someday",
    "items.status_todo": "To do",
    "items.status_waiting": "Waiting",
    "items.subtasks_complete_parent": "All subtasks are done. Complete the task?",
    "items.subtasks_complete_rest": "{count, plural, one {One subtask is still open. Complete it too?} other {# subtasks are still open. Complete them too?}}",
    "items.subtasks_progress": "{done, number} of {total, number}",
    "items.type_decision": "Decision",
    "items.type_event": "Event",
    "items.type_follow_up": "Follow-up",
    "items.type_idea": "Idea",
    "items.type_note": "Note",
    "items.type_task": "Task",
    "items.write_failed": "That did not work. Try again.",
    "location.abroad": "Outside Egypt",
    "location.change": "Change city",
    "location.denied": "Without location access, pick the city from the list.",
    "location.egypt": "Egypt",
    "location.far": "No city on the list is near this location. Pick one from the list.",
    "location.hint": "Prayer times and the weather use this city.",
    "location.keep": "Not now",
    "location.locating": "Finding the nearest city…",
    "location.no_results": "No city by that name.",
    "location.privacy": "Your location becomes a city on this device. Only the city is saved.",
    "location.same": "Your city is still the right one.",
    "location.search": "Search for a city",
    "location.selected": "Selected",
    "location.suggest": "The nearest city is {city}. Change to it?",
    "location.title": "City",
    "location.unavailable": "Could not find a location right now. Pick the city from the list.",
    "location.use_location": "Use my location",
    "lock.after": "{count, plural, one {After 1 minute} other {After # minutes}}",
    "lock.body": "Open it with your face, your fingerprint or the passcode of this device.",
    "lock.cancel": "Cancel",
    "lock.failed": "That did not work.",
    "lock.immediately": "Immediately",
    "lock.off": "Off",
    "lock.reason": "Unlock Dawwen",
    "lock.setting_hint": "On this device only. Recording still works while the app is locked, and shows nothing else.",
    "lock.title": "Dawwen is locked",
    "lock.unavailable": "This device has no screen lock, so the app cannot lock. Set a passcode in the settings of the device.",
    "lock.unavailable_web": "The web app has no app lock: it relies on your sign-in and your browser profile.",
    "lock.unlock": "Unlock",
    "notifications.dismiss": "Dismiss",
    "notifications.empty_message": "Reminders and alerts show up here.",
    "notifications.empty_title": "No notifications",
    "notifications.failed": "That did not go through. Try again.",
    "notifications.loading": "Loading notifications…",
    "notifications.mark_all_read": "Mark all as read",
    "notifications.mark_read": "Mark as read",
    "notifications.title": "Notifications",
    "notifications.unread": "Unread",
    "notifications.unread_count": "{count, plural, =0 {No new notifications} one {1 new notification} other {# new notifications}}",
    "notifications.untitled": "Notification",
    "nudges.deadline_risk.body": "“{title}”: {due}. Start on it now, or move the deadline?",
    "nudges.deadline_risk.cta": "Open task",
    "nudges.deadline_risk.title": "Deadline coming up",
    "nudges.deadline_risk.title_overdue": "Deadline passed",
    "nudges.postponement.body": "“{title}”. Start with a small step now, split it, or leave it for later?",
    "nudges.postponement.body_carried": "“{title}” moved {times}. Start with a small step now, split it, or leave it for later?",
    "nudges.postponement.cta": "See options",
    "nudges.postponement.times": "{count, plural, one {once} other {# times}}",
    "nudges.postponement.title": "Postponed {times}",
    "nudges.postponement.title_carried": "This one keeps moving day to day",
    "nudges.review_inbox.body": "{count, plural, one {Dawwen isn’t sure about one note. A quick look puts it in place.} other {Dawwen isn’t sure about # notes. A quick look puts them in place.}}",
    "nudges.review_inbox.cta": "Open review",
    "nudges.review_inbox.title": "{count, plural, one {# item to review} other {# items to review}}",
    "passkeys.add": "Add a passkey",
    "passkeys.added": "Passkey added ✓",
    "passkeys.added_on": "Added {date}",
    "passkeys.back": "Back",
    "passkeys.cancelled": "Cancelled. Nothing was changed.",
    "passkeys.code": "Code from the email",
    "passkeys.code_sent": "A code went to the account's email. It works for 15 minutes.",
    "passkeys.confirm_body": "This change needs a fresh confirmation, valid for 5 minutes.",
    "passkeys.confirm_passkey": "Confirm with a passkey",
    "passkeys.confirm_send_code": "Send a code by email",
    "passkeys.confirm_submit": "Confirm",
    "passkeys.confirm_title": "Confirm it is you",
    "passkeys.confirm_unavailable": "This change needs a passkey or another signed-in device, which this device cannot use yet.",
    "passkeys.confirmed": "Confirmed. Tap “Add a passkey” to make it now.",
    "passkeys.empty": "No passkey yet.",
    "passkeys.failed": "The passkey was not accepted. Try again.",
    "passkeys.intro": "A passkey signs in with the fingerprint, face or screen lock of a device, without an email. It also confirms security changes.",
    "passkeys.item": "Passkey",
    "passkeys.remove": "Remove",
    "passkeys.removed": "Passkey removed",
    "passkeys.title": "Passkeys",
    "passkeys.unsupported": "This browser or app cannot use passkeys yet.",
    "people.alias_add": "Add",
    "people.alias_added": "Added “{alias}” ✓",
    "people.alias_exists": "This name is there already.",
    "people.alias_failed": "The name was not saved, and nothing changed.",
    "people.alias_hint": "Such as “Hassan” or “7assan”. Dawwen then recognizes the person by it in recordings.",
    "people.alias_new": "New name or nickname",
    "people.alias_remove": "Remove “{alias}”",
    "people.alias_removed": "Removed “{alias}”.",
    "people.aliases": "Other names",
    "people.aliases_offline": "Adding and removing names needs the internet.",
    "people.aliases_soon": "Adding and removing nicknames is coming soon. Until then, the other spelling in Edit is recognized like the name.",
    "people.businesses": "Businesses",
    "people.call": "Call",
    "people.call_unavailable": "No app on this device can make calls.",
    "people.cancel": "Cancel",
    "people.clear_filters": "Clear search and filters",
    "people.count": "{count, plural, one {# person} other {# people}}",
    "people.delete": "Delete",
    "people.delete_message": "Items that mention this person keep the name as written, without the link, and Dawwen stops recognizing their names.",
    "people.delete_title": "Delete “{name}”?",
    "people.deleted": "Deleted “{name}”.",
    "people.edit": "Edit",
    "people.error_email": "This email does not look right, such as name@example.com.",
    "people.error_required": "A name is needed.",
    "people.error_too_long": "Too long: at most {max, number} characters.",
    "people.facts_accept": "Keep",
    "people.facts_accepted": "Kept ✓",
    "people.facts_add_sensitive": "Add a sensitive fact",
    "people.facts_cancel": "Cancel",
    "people.facts_confirm_message": "It is saved as a sensitive fact: shown only here, hidden from the AI, and erased with the person’s data.",
    "people.facts_confirm_save": "Yes, save it",
    "people.facts_confirm_title": "Save this? It is a sensitive fact",
    "people.facts_delete": "Delete “{fact}”",
    "people.facts_delete_confirm": "Delete",
    "people.facts_delete_title": "Delete this fact?",
    "people.facts_deleted": "Deleted.",
    "people.facts_dismiss": "No",
    "people.facts_dismissed": "Not kept.",
    "people.facts_edit": "Edit “{fact}”",
    "people.facts_error_required": "Type the fact.",
    "people.facts_failed": "It was not saved, and nothing changed.",
    "people.facts_field": "Fact",
    "people.facts_offline": "Saving and editing facts needs the internet.",
    "people.facts_save": "Save",
    "people.facts_saved": "Saved ✓",
    "people.facts_saved_sensitive": "Saved as a sensitive fact, hidden from the AI ✓",
    "people.facts_sensitive": "Sensitive facts",
    "people.facts_sensitive_field": "Sensitive fact",
    "people.facts_sensitive_hint": "About health, religion or politics. It is kept on the server only, and Dawwen does not use it.",
    "people.facts_sensitive_marker": "Sensitive",
    "people.facts_soon": "Keeping suggestions and editing facts is coming soon.",
    "people.facts_suggested": "Suggestions: keep them?",
    "people.facts_unmark": "Not sensitive",
    "people.facts_unmark_confirm": "Yes, not sensitive",
    "people.facts_unmark_message": "It becomes an ordinary fact: it shows on your devices and Dawwen can use it.",
    "people.facts_unmark_title": "Is this fact not sensitive?",
    "people.facts_unmarked": "It is an ordinary fact now.",
    "people.field_email": "Email",
    "people.field_name": "Name",
    "people.field_name_alt": "Other spelling (in English, for example)",
    "people.field_notes": "Notes",
    "people.field_phone": "Phone number",
    "people.field_relationship": "Relationship",
    "people.field_role": "Role at “{business}”",
    "people.field_wa_id": "WhatsApp",
    "people.filter_business": "By business",
    "people.filter_relationship": "By relationship",
    "people.filter_waiting": "Waiting on them",
    "people.filters": "Filters",
    "people.gone": "This person was deleted on another device.",
    "people.loading": "Loading people…",
    "people.merge": "Merge",
    "people.merge_businesses": "{count, plural, one {# new business} other {# new businesses}}",
    "people.merge_confirm_message": "Everything of “{from}” and their names move to “{into}”, with the chosen fields, and “{from}” is removed from People.",
    "people.merge_confirm_title": "Merge “{from}” into “{into}”?",
    "people.merge_empty": "Empty",
    "people.merge_facts": "{count, plural, one {# fact} other {# facts}}",
    "people.merge_failed": "The merge did not go through, and nothing changed.",
    "people.merge_fields": "Fields that differ",
    "people.merge_fields_hint": "The chosen value is the one the person keeps.",
    "people.merge_goes": "“{name}” is removed from People; undo puts everything back as it was.",
    "people.merge_items": "{count, plural, one {# linked item} other {# linked items}}",
    "people.merge_items_shared": "{count, plural, one {# of them is on both already.} other {# of them are on both already.}}",
    "people.merge_keep": "Who stays",
    "people.merge_keep_hint": "The other one’s items, names and businesses move to the one who stays.",
    "people.merge_moves": "What moves to “{name}”",
    "people.merge_names": "{count, plural, one {# new name} other {# new names}}",
    "people.merge_nobody": "There is nobody else in People to merge with.",
    "people.merge_option": "{field}: {value}",
    "people.merge_other": "Choose someone else",
    "people.merge_pick": "Who is the same person as “{name}”?",
    "people.merge_pick_list": "People to merge with",
    "people.merge_same": "Their fields are the same: nothing to choose.",
    "people.merge_stays": "Stays",
    "people.merge_undo_failed": "The merge could not be undone.",
    "people.merge_undone": "Merge undone",
    "people.merged": "“{from}” merged into “{into}”",
    "people.names": "Names",
    "people.names_none": "No other names yet.",
    "people.names_old": "Old name",
    "people.names_other": "Other names and nicknames",
    "people.names_own": "From the name",
    "people.names_own_hint": "These change in Edit.",
    "people.no_match": "Nobody matches this name or these filters.",
    "people.personal_hint": "With no business, the person is under Personal.",
    "people.phone_hint": "Type an Egyptian number as it is, such as 010 1234 5678: the +20 is added for you.",
    "people.phone_invalid": "This number is not valid. Saved like this, it goes into the notes.",
    "people.phone_kept": "This number is not valid, so it was kept in the notes instead.",
    "people.phone_saved_as": "Saved as {e164}",
    "people.relationship_client": "Client",
    "people.relationship_family": "Family",
    "people.relationship_other": "Other",
    "people.relationship_partner": "Partner",
    "people.relationship_staff": "Staff",
    "people.relationship_supplier": "Supplier",
    "people.role_hint": "Such as “Branch manager” or “Accountant”.",
    "people.save": "Save",
    "people.save_failed": "Saving did not work, and nothing changed.",
    "people.saved": "Saved ✓",
    "people.search": "Search people",
    "people.search_hint": "In Arabic, English or Franco, by any name or nickname.",
    "people.section_assigned": "Assigned to them",
    "people.section_count": "{count, number}",
    "people.section_empty": "Nothing here.",
    "people.section_facts": "Facts",
    "people.section_mentioned": "Mentioned recently",
    "people.section_notes": "Notes",
    "people.section_owed": "I owe them",
    "people.section_waiting": "Waiting on them",
    "people.undo": "Undo",
    "people.waiting_count": "Waiting: {count, number}",
    "people.whatsapp": "WhatsApp",
    "people.whatsapp_unavailable": "WhatsApp does not open on this device.",
    "prayer.anchors_off": "Prayer anchors are off, so this value is not used for now.",
    "prayer.announce": "{prayer} in {duration}",
    "prayer.buffers_heading": "Time kept for each prayer",
    "prayer.buffers_hint": "The plan keeps this time free at each prayer within work hours.",
    "prayer.chip": "{prayer} in {duration}",
    "prayer.chip_reader": "Next prayer: {prayer} at {time}, in {duration}",
    "prayer.jumuah_heading": "Jumu'ah",
    "prayer.jumuah_hint": "On Fridays this time is kept instead of Dhuhr's, from 15 minutes before the adhan.",
    "prayer.jumuah_minutes": "Jumu'ah block",
    "prayer.jumuah_off": "The Jumu'ah block is off, so this value is not used for now.",
    "prayer.less": "Less {name}",
    "prayer.marker": "{prayer} at {time}",
    "prayer.minutes_off": "Off",
    "prayer.more": "More {name}",
    "prayer.quiet_heading": "Quiet after the adhan",
    "prayer.quiet_hint": "No nudges for this long after each adhan. Your own reminders still come on time.",
    "prayer.quiet_minutes": "Quiet time",
    "prayer.switches_heading": "Religious features",
    "prayer.switches_hint": "Each feature is turned on or off in Time & prayer.",
    "prayer.switches_off": "The religious features are off, so these values are hidden and kept as they are. Turn them on in Time & prayer.",
    "projects.action_archive": "Archive",
    "projects.action_done": "Mark as done",
    "projects.action_move": "Move to another workspace",
    "projects.action_pause": "Pause",
    "projects.action_reopen": "Reopen",
    "projects.action_resume": "Resume",
    "projects.actions": "Project actions",
    "projects.cancel": "Cancel",
    "projects.choose": "The project chosen in the list shows here.",
    "projects.count": "{count, plural, one {# project} other {# projects}}",
    "projects.done_close": "Close them",
    "projects.done_move": "Move out of the project",
    "projects.done_prompt": "{count, plural, one {# item is still open — close it or move it?} other {# items are still open — close them or move them?}}",
    "projects.done_prompt_message": "Moving takes them out of the project; they stay in the same workspace without a project.",
    "projects.empty": "No projects in this workspace yet. New projects show up here.",
    "projects.failed": "The change did not go through; nothing changed.",
    "projects.goal_linked": "Linked to a goal.",
    "projects.group_count": "{count, number}",
    "projects.group_create": "Create",
    "projects.group_created_toast": "Group “{name}” created",
    "projects.group_delete": "Delete",
    "projects.group_delete_message": "{count, plural, one {# project stays without a group; it is not deleted.} other {# projects stay without a group; they are not deleted.}}",
    "projects.group_delete_ok": "Delete",
    "projects.group_delete_title": "Delete “{name}”?",
    "projects.group_deleted_toast": "“{name}” deleted",
    "projects.group_more": "Actions for “{name}”",
    "projects.group_move_down": "Move down",
    "projects.group_move_up": "Move up",
    "projects.group_moved_toast": "“{name}” moved",
    "projects.group_name": "Group name",
    "projects.group_name_required": "A name is needed.",
    "projects.group_new": "New group",
    "projects.group_of": "Group of “{project}”",
    "projects.group_rename": "Rename",
    "projects.group_rename_title": "Rename “{name}”",
    "projects.group_renamed_toast": "Renamed to “{name}”",
    "projects.group_save": "Save",
    "projects.group_undo_partial": "{count, plural, one {# project did not go back into the group: it was deleted or moved to another workspace.} other {# projects did not go back into the group: they were deleted or moved to another workspace.}}",
    "projects.groups_empty": "No groups yet.",
    "projects.groups_intro": "Groups arrange the projects of a workspace. Deleting a group leaves its projects without a group; it never deletes them.",
    "projects.groups_loading": "Loading groups…",
    "projects.groups_manage": "Manage groups",
    "projects.groups_no_projects": "No projects in this workspace yet.",
    "projects.groups_projects": "The group of each project",
    "projects.hide_archived": "Hide archived",
    "projects.items_closed": "Closed",
    "projects.items_empty": "Nothing in this project yet.",
    "projects.items_open": "Open",
    "projects.loading": "Loading projects…",
    "projects.move_count": "{count, plural, one {# item will move} other {# items will move}}",
    "projects.move_ok": "Move",
    "projects.move_title": "Move “{project}” to “{workspace}”",
    "projects.no_goal": "Not linked to a goal yet.",
    "projects.no_group": "No group",
    "projects.no_progress": "No tasks yet",
    "projects.progress": "{done, number} of {total, number}",
    "projects.progress_label": "Progress",
    "projects.regrouped_toast": "“{project}” moved to “{group}”",
    "projects.show_archived": "Show archived ({count, number})",
    "projects.status_active": "Active",
    "projects.status_archived": "Archived",
    "projects.status_done": "Done",
    "projects.status_paused": "Paused",
    "projects.subtasks": "{done, number}/{total, number} subtasks",
    "projects.title": "Projects",
    "projects.undo": "Undo",
    "projects.undo_failed": "The undo did not go through.",
    "projects.undone": "Change undone",
    "projects.why": "Why?",
    "quick_capture.external": "Someone else's words",
    "quick_capture.mode": "How to save it",
    "quick_capture.mode_ai": "Understand it",
    "quick_capture.mode_plain": "Just a note",
    "quick_capture.open": "Quick capture",
    "quick_capture.placeholder": "What's on your mind… #tag @person !1",
    "quick_capture.priority": "Priority {priority, number}",
    "quick_capture.save": "Save",
    "quick_capture.save_empty": "Nothing to save yet.",
    "quick_capture.save_failed": "Not saved. Your text is still here; try again.",
    "quick_capture.save_keys": "{keys} to save",
    "quick_capture.save_no_workspace": "Your workspaces haven't arrived yet. Save again in a moment.",
    "quick_capture.saved": "Saved ✓",
    "quick_capture.saved_note": "Note saved ✓",
    "quick_capture.saved_offline": "Saved ✓ — it gets understood once you're back online",
    "quick_capture.text": "Your thought",
    "quick_capture.title": "Quick capture",
    "quick_capture.undo": "Undo",
    "quick_capture.undo_failed": "Couldn't undo. The note is still there.",
    "quick_capture.undone_note": "Note removed",
    "quick_capture.workspace": "Goes to",
    "quick_capture.workspace_auto": "Dawwen decides",
    "quick_capture.workspace_choose": "Choose a workspace",
    "quick_capture.workspace_none_found": "No workspace by that name",
    "quick_capture.workspace_search": "Find a workspace",
    "report.details": "What went wrong?",
    "report.details_hint": "For example “wrong transcript” or “filed in the wrong place”. Don’t quote the recording: the issue is public.",
    "report.ids_title": "What the draft carries",
    "report.nothing_sent": "Nothing is sent from the app. The issue is only sent from GitHub, once you confirm it there.",
    "report.open": "Open the draft on GitHub",
    "report.private_note_later": "A private note in Dawwen, with the transcript if you want it, comes with the capture screen.",
    "report.public_notice": "The problem opens as an issue on GitHub, which is public. The draft has ids only, nothing that was said or written in Dawwen.",
    "report.title": "Report a problem",
    "settings.a11y_contrast": "High contrast",
    "settings.a11y_contrast_hint": "Stronger colours for text and controls.",
    "settings.a11y_device_note": "These choices apply to this device only, except spoken confirmation, which applies to all your devices.",
    "settings.a11y_earcons": "Recording sounds",
    "settings.a11y_earcons_hint": "A sound when recording starts, stops and is saved.",
    "settings.a11y_haptics": "Haptics",
    "settings.a11y_haptics_hint": "A light vibration when recording starts and locks.",
    "settings.a11y_motion": "Reduce motion",
    "settings.a11y_motion_hint": "Animations and transitions appear at once.",
    "settings.a11y_off": "Off",
    "settings.a11y_on": "On",
    "settings.a11y_spoken": "Spoken confirmation",
    "settings.a11y_spoken_hint": "Says “Done, saved” after each capture, also outside car mode.",
    "settings.a11y_spoken_waiting": "Available once your settings have synced to this device.",
    "settings.a11y_text": "Text size",
    "settings.a11y_text_default": "Default",
    "settings.a11y_text_hint": "On top of the text size of the device.",
    "settings.a11y_text_large": "Large",
    "settings.a11y_text_larger": "Larger",
    "settings.a11y_text_largest": "Largest",
    "settings.about_licence": "Licence",
    "settings.about_source": "Source code",
    "settings.about_version": "Version",
    "settings.about_version_unknown": "Unknown",
    "settings.address_form": "Form of address",
    "settings.address_form_enta": "Informal (“enta”)",
    "settings.address_form_hadretak": "Formal (“hadretak”)",
    "settings.address_form_hint": "How Dawwen speaks to you in its replies, briefs and nudges.",
    "settings.address_gender": "Grammatical gender",
    "settings.address_gender_female": "Feminine",
    "settings.address_gender_hint": "Sets the Arabic wording of the app and of Dawwen's replies. Without a choice, the wording stays neutral.",
    "settings.address_gender_male": "Masculine",
    "settings.address_gender_unset": "Not set (neutral wording)",
    "settings.agent_waiting": "Available once your settings have synced to this device.",
    "settings.app_lock": "App lock",
    "settings.bare_hour": "An hour without AM or PM",
    "settings.bare_hour_ask": "Always ask",
    "settings.bare_hour_hint_ask": "“At 5” is 5 PM. From 7 to 11, Dawwen always asks: morning or evening?",
    "settings.bare_hour_hint_waking": "“At 5” is 5 PM. From 7 to 11 it takes the nearer of the two between 7 AM and 11 PM, and asks when both are close.",
    "settings.bare_hour_waking": "By waking hours",
    "settings.day_rollover": "When “tomorrow” begins",
    "settings.day_rollover_fajr": "At Fajr",
    "settings.day_rollover_hint": "With Fajr, the hours after midnight still belong to the night before: said then, “tomorrow” is the day that is about to start.",
    "settings.day_rollover_midnight": "At midnight",
    "settings.language": "Language",
    "settings.language_ar": "العربية",
    "settings.language_en": "English",
    "settings.month_end": "“End of the month”",
    "settings.month_end_value": "The last day of the month",
    "settings.nothing_chosen": "Each section opens here.",
    "settings.numerals": "Numerals",
    "settings.numerals_arab": "Arabic-Indic (١٢٣)",
    "settings.numerals_latn": "Western (123)",
    "settings.open_linked": "Open {name}",
    "settings.region_waiting": "Available once your settings have synced to this device.",
    "settings.reply_voice": "Spoken replies",
    "settings.reply_voice_always": "Always",
    "settings.reply_voice_auto": "Automatic",
    "settings.reply_voice_hint": "Automatic speaks its replies to voice messages, in car mode and for the morning brief. Replies always show as text too.",
    "settings.reply_voice_never": "Never",
    "settings.reply_voice_waiting": "Available once your settings have synced to this device.",
    "settings.search": "Search settings",
    "settings.search_count": "{count, plural, one {# result} other {# results}}",
    "settings.search_none": "No setting matches “{query}”.",
    "settings.section_about": "About Dawwen",
    "settings.section_about_keywords": "version, update, beta, AGPL, GitHub, report",
    "settings.section_about_summary": "Version, licence and source code",
    "settings.section_accessibility": "Accessibility & feedback",
    "settings.section_accessibility_keywords": "font, contrast, vibration, sound, motion",
    "settings.section_accessibility_summary": "Text size, motion, haptics and sounds",
    "settings.section_account": "Account & devices",
    "settings.section_account_keywords": "sign out, passkey, biometrics, lock, security",
    "settings.section_account_summary": "Passkeys, devices and app lock",
    "settings.section_agent": "Assistant",
    "settings.section_agent_keywords": "form of address, voice, speed, gender",
    "settings.section_agent_summary": "How Dawwen addresses you, and its voice",
    "settings.section_ai_models": "AI models",
    "settings.section_ai_models_keywords": "model, provider, key, try, OpenRouter, ElevenLabs",
    "settings.section_ai_models_summary": "The model for each task, and speech providers",
    "settings.section_capture": "Capture",
    "settings.section_capture_keywords": "voice, microphone, car, watch, email, hotkey",
    "settings.section_capture_summary": "Recording, widgets, shortcuts and email-in",
    "settings.section_language": "Language & region",
    "settings.section_language_keywords": "Arabic, English, dark, light, week start, Saturday, timezone",
    "settings.section_language_summary": "Language, numerals, theme and time zone",
    "settings.section_notifications": "Notifications",
    "settings.section_notifications_keywords": "reminder, quiet, do not disturb, email, WhatsApp",
    "settings.section_notifications_summary": "Alerts, quiet hours and what pushes show",
    "settings.section_prayer": "Prayer & seasons",
    "settings.section_prayer_keywords": "adhan, fajr, dhuhr, asr, maghrib, isha, Friday, buffer, prayer times",
    "settings.section_prayer_summary": "Today's times, the time kept for each prayer, the Jumu'ah block and the quiet after the adhan",
    "settings.section_privacy": "Privacy & data",
    "settings.section_privacy_keywords": "delete account, export, retention, sensitive facts, history",
    "settings.section_privacy_summary": "AI data policy, retention, export and deletion",
    "settings.section_time": "Time & prayer",
    "settings.section_time_keywords": "fajr, Ramadan, Friday, adhan, holiday, morning brief, weekly review",
    "settings.section_time_summary": "City, prayer times, holidays and religious features",
    "settings.section_usage": "AI usage & budget",
    "settings.section_usage_keywords": "cost, dollars, cap, spend",
    "settings.section_usage_summary": "This month’s cost and the spending cap",
    "settings.section_workday": "Workday & energy",
    "settings.section_workday_keywords": "hours, schedule, week, focus, energy, tired, morning, night",
    "settings.section_workday_summary": "Work days, work hours and energy",
    "settings.section_workspaces": "Workspaces",
    "settings.section_workspaces_keywords": "business, company, colour",
    "settings.section_workspaces_summary": "Add and arrange workspaces",
    "settings.sections": "Settings sections",
    "settings.theme": "Theme",
    "settings.theme_dark": "Dark",
    "settings.theme_light": "Light",
    "settings.theme_system": "Like the device",
    "settings.time_zone": "Time zone",
    "settings.time_zone_change": "Change time zone",
    "settings.time_zone_hint": "Reminders, plans and prayer times follow this zone. When the device is in another one, Dawwen asks first.",
    "settings.time_zone_none": "No time zone matches “{query}”.",
    "settings.time_zone_search": "Search time zones",
    "settings.time_zone_use_device": "Use this device’s zone ({city})",
    "settings.time_zone_value": "{city} · {offset}",
    "settings.travel_keep": "Keep {city}",
    "settings.travel_message": "This device is on {device} time, and Dawwen uses {current}. Reminders and plans follow Dawwen’s zone.",
    "settings.travel_switch": "Switch to {city}",
    "settings.travel_title": "Travelling? Change the time zone?",
    "settings.tts_speed": "Speaking speed",
    "settings.tts_speed_hint": "On all devices; it can also be changed while listening.",
    "settings.tts_speed_other": "The speed now is {speed}, which is not one of these.",
    "settings.tts_speed_value": "{speed}×",
    "settings.tts_voice": "Voice",
    "settings.tts_voice_default": "Dawwen's voice",
    "settings.tts_voice_hint": "More voices will come once we have picked the best Egyptian ones.",
    "settings.update_available": "Version {version} is available.",
    "settings.update_channel": "Update channel",
    "settings.update_channel_beta": "Beta",
    "settings.update_channel_hint": "Beta gets each new version about a week before stable.",
    "settings.update_channel_stable": "Stable",
    "settings.update_check": "Check for updates",
    "settings.update_checking": "Checking for updates…",
    "settings.update_current": "This is the newest version.",
    "settings.update_download": "Open the release page",
    "settings.update_downloading": "Downloading version {version}…",
    "settings.update_heading": "Updates",
    "settings.update_install": "Install and restart",
    "settings.update_installing": "Installing version {version}…",
    "settings.update_later": "Later",
    "settings.update_offline": "This device is offline and some edits are not uploaded yet. The update installs once they are.",
    "settings.update_problem_manual": "This copy cannot update itself. The new version is on the release page.",
    "settings.update_problem_off": "This build cannot update itself: it has no update key.",
    "settings.update_problem_refused": "The update was refused: its signature is not valid.",
    "settings.update_problem_unavailable": "Could not check for updates. Try again later.",
    "settings.update_starting": "Waiting for sync to count the edits that are not uploaded yet…",
    "settings.update_uploading": "Uploading your edits first…",
    "settings.week_end": "“End of the week”",
    "settings.week_end_value": "The last workday of the week: {weekday}",
    "settings.week_monday": "Monday",
    "settings.week_saturday": "Saturday",
    "settings.week_start": "Week starts on",
    "settings.week_sunday": "Sunday",
    "shell.add_person": "Add a person",
    "shell.add_workspace": "Add a workspace",
    "shell.all_people": "All people",
    "shell.back": "Back",
    "shell.frame_failed": "The app could not load. Check the connection and try again.",
    "shell.frame_retry": "Try again",
    "shell.group_plan": "Plan",
    "shell.group_reflect": "Reflect",
    "shell.group_system": "System",
    "shell.inbox": "Inbox",
    "shell.inbox_empty": "Your Inbox is empty. Anything that needs you shows up here.",
    "shell.item": "Details",
    "shell.item_missing": "This item is not here.",
    "shell.me": "Me",
    "shell.me_empty": "Nothing here yet.",
    "shell.navigation": "Navigation",
    "shell.not_yet": "That place is not here yet",
    "shell.people": "People",
    "shell.people_empty": "No people here yet — add the first person you work with.",
    "shell.person": "Person",
    "shell.person_edit": "Edit person",
    "shell.person_merge": "Merge two people",
    "shell.person_missing": "This person is not here.",
    "shell.person_names": "Names and nicknames",
    "shell.portfolio": "All businesses",
    "shell.project": "Project",
    "shell.project_groups": "Project groups",
    "shell.project_missing": "This project is not here.",
    "shell.record_first": "Record your first idea",
    "shell.search": "Search",
    "shell.search_empty": "Search across notes, tasks and people is coming soon.",
    "shell.settings": "Settings",
    "shell.settings_empty": "More settings are coming here soon.",
    "shell.settings_section_soon": "This section is coming soon.",
    "shell.tags": "Tags",
    "shell.tags_empty": "No tags yet.",
    "shell.today": "Today",
    "shell.today_empty": "Nothing for today yet. What you record shows up here.",
    "shell.workspace": "Workspace",
    "shell.workspace_missing": "This workspace is not here.",
    "shell.workspaces": "Workspaces",
    "shell.workspaces_empty": "Only “Personal” so far. Every workspace you add shows up here.",
    "shell.write_it": "Write a note",
    "sign_in.again": "Please sign in again. Your files on this device are saved.",
    "sign_in.code": "6-digit code",
    "sign_in.code_hint": "The link in the email works on this device too.",
    "sign_in.code_invalid": "The code has 6 digits.",
    "sign_in.code_wrong": "This code is wrong or no longer works. Check it, or ask for a new one.",
    "sign_in.email": "Email",
    "sign_in.email_invalid": "Write a full email address, such as name@example.com.",
    "sign_in.intro": "Write your email address. We will send a sign-in link and a 6-digit code.",
    "sign_in.link_body": "The link works once. Signing in starts only after pressing the button.",
    "sign_in.link_missing": "This link is incomplete. Ask for a new one on the sign-in page.",
    "sign_in.link_title": "Sign in on this device",
    "sign_in.link_used": "This link was used already or has expired. Ask for a new one on the sign-in page.",
    "sign_in.other_email": "Use another email",
    "sign_in.passkey": "Sign in with a passkey",
    "sign_in.passkey_cancelled": "Signing in with a passkey was cancelled.",
    "sign_in.passkey_failed": "That passkey did not work. Try again, or sign in with the emailed code.",
    "sign_in.passkeys": "Passkeys",
    "sign_in.removed": "This device was removed from the account.",
    "sign_in.resend": "Send again",
    "sign_in.resent": "A new link and code are on their way. The old ones no longer work.",
    "sign_in.send": "Send link",
    "sign_in.sent_body": "A link and a code went to {email}. They work once, for 15 minutes.",
    "sign_in.sent_title": "Check your email",
    "sign_in.sign_out": "Sign out",
    "sign_in.submit": "Sign in",
    "sign_in.title": "Sign in",
    "sign_in.to_sign_in": "Go to sign-in",
    "speech.cost_rule": "Voice cost rule: the voice used everywhere stays within the monthly budget. A premium voice for the morning brief only when a named saving pays for it, and never silently above the $50 cap.",
    "speech.heading": "Speech providers",
    "speech.intro": "Dawwen can also send speech straight to these providers, with your own key. A key is stored encrypted on the server and never shown again, not even on this device.",
    "speech.key_cancel": "Cancel",
    "speech.key_hint": "Paste it once. It is never shown again.",
    "speech.key_invalid": "Paste the whole key, without spaces.",
    "speech.key_label": "API key",
    "speech.key_none": "No key yet",
    "speech.key_remove": "Delete key",
    "speech.key_removed": "Key deleted",
    "speech.key_replace": "Replace key",
    "speech.key_save": "Save key",
    "speech.key_saved": "Key saved",
    "speech.key_set": "Key saved {time}",
    "speech.name_azure": "Azure Speech",
    "speech.name_elevenlabs": "ElevenLabs",
    "speech.name_google": "Google Cloud speech",
    "speech.name_soniox": "Soniox",
    "speech.no_master_key": "This server cannot store keys yet. Whoever runs it has to set its master key first.",
    "speech.off": "Off",
    "speech.on": "On",
    "speech.region_hint": "As in the Azure portal, such as westeurope.",
    "speech.region_invalid": "Lowercase letters and digits only, such as westeurope.",
    "speech.region_label": "Region",
    "speech.region_save": "Save region",
    "speech.state_needs_key": "Needs a key",
    "speech.state_needs_region": "Needs a region",
    "speech.state_off": "Off",
    "speech.state_ready": "Ready",
    "speech.switch_label": "Use {provider}",
    "speech.test": "Test connection",
    "speech.test_about": "The test reads a 3-second Arabic sentence aloud with this provider and transcribes it back. It costs the provider's price for those 3 seconds.",
    "speech.test_empty_transcript": "The provider answered but heard nothing.",
    "speech.test_key_rejected": "The provider refused the key.",
    "speech.test_key_unreadable": "The stored key can't be read. Enter it again.",
    "speech.test_ok": "Works. It heard: «{heard}» ({seconds} s)",
    "speech.test_provider_error": "The provider had a problem. Try again later.",
    "speech.test_rate_limited": "Too many requests to the provider. Try again later.",
    "speech.test_request_rejected": "The provider refused the request. Check the region.",
    "speech.test_timeout": "The provider took too long to answer.",
    "speech.test_unreachable": "The provider could not be reached.",
    "switcher.failed": "The switch was not saved. The business is the same as before.",
    "switcher.manage": "Manage businesses",
    "switcher.no_match": "No business is called “{query}”",
    "switcher.search": "Search businesses",
    "switcher.shortcut": "Shortcut: {keys}",
    "switcher.title": "Switch business",
    "switcher.unavailable": "The list did not load. It shows up once you are online again.",
    "sync.count": "{count, number}",
    "sync.details": "Details",
    "sync.error": "Sync problem",
    "sync.last_synced": "Last sync",
    "sync.lost_edits": "Edits made on this device before {date} that had not synced yet could not be recovered. Everything that had synced is back.",
    "sync.never_synced": "Not yet",
    "sync.offline": "Offline",
    "sync.offline_pending": "{count, plural, one {Offline · # change waiting} other {Offline · # changes waiting}}",
    "sync.pending": "Changes waiting to upload",
    "sync.rejected_notice": "{count, plural, one {# change is waiting for an app update. It is kept on this device.} other {# changes are waiting for an app update. They are kept on this device.}}",
    "sync.status": "Status",
    "sync.sync_now": "Sync now",
    "sync.synced": "Synced",
    "sync.syncing": "Syncing…",
    "sync.title": "Sync",
    "sync.update_required": "Update the app to keep syncing. Your recordings and edits are kept on this device.",
    "sync.waiting_for_update": "{count, plural, one {# change waiting for an update} other {# changes waiting for an update}}",
    "sync.waiting_for_update_hint": "They are kept on this device and go out by themselves after the app updates.",
    "tags.all_workspaces": "All workspaces",
    "tags.cancel": "Cancel",
    "tags.delete": "Delete",
    "tags.delete_message": "{count, plural, one {It comes off # item.} other {It comes off # items.}}",
    "tags.delete_ok": "Delete",
    "tags.delete_title": "Delete “{name}”?",
    "tags.deleted_toast": "“{name}” deleted",
    "tags.empty": "No tags yet. Any #tag written in an item shows up here.",
    "tags.failed": "The change did not go through; nothing changed.",
    "tags.intro": "Tags gather items from any workspace. Here a tag can be renamed, merged into another or deleted.",
    "tags.items": "{count, plural, one {# item} other {# items}}",
    "tags.loading": "Loading tags…",
    "tags.merge": "Merge into another tag",
    "tags.merge_already": "{count, plural, one {# of them has both tags and keeps one.} other {# of them have both tags and keep one each.}}",
    "tags.merge_choose": "Merge “{name}” into…",
    "tags.merge_gone": "“{from}” is deleted; undo puts it back on its items.",
    "tags.merge_instead": "Merge into “{name}”",
    "tags.merge_moving": "{count, plural, one {# item will get “{into}”.} other {# items will get “{into}”.}}",
    "tags.merge_ok": "Merge",
    "tags.merge_ok_bulk": "{count, plural, one {Merge # item} other {Merge # items}}",
    "tags.merge_targets": "Tags it can be merged into",
    "tags.merge_title": "Merge “{from}” into “{into}”",
    "tags.merge_total": "{count, plural, one {Afterwards “{into}” is on # item.} other {Afterwards “{into}” is on # items.}}",
    "tags.merged_toast": "“{from}” merged into “{into}”",
    "tags.more": "Actions for “{name}”",
    "tags.name": "Name",
    "tags.name_required": "A name is needed.",
    "tags.name_taken": "Another tag has this name: “{name}”.",
    "tags.rename": "Rename",
    "tags.rename_title": "Rename “{name}”",
    "tags.renamed_toast": "Renamed to “{name}”",
    "tags.save": "Save",
    "tags.undo": "Undo",
    "tags.undo_failed": "The undo did not go through.",
    "tags.undone": "Change undone",
    "time_settings.asr": "Asr",
    "time_settings.asr_method": "Asr time",
    "time_settings.asr_shafi": "Standard (Shafi'i)",
    "time_settings.brief_time": "Morning brief",
    "time_settings.close_day_time": "Close the day",
    "time_settings.day_period": "Morning or evening",
    "time_settings.days_off_heading": "Days off",
    "time_settings.days_off_hint": "Every other day is a workday. With no day off, every day is a workday.",
    "time_settings.days_off_last": "At least one day stays a workday.",
    "time_settings.days_off_none": "No days off",
    "time_settings.dhuhr": "Dhuhr",
    "time_settings.fajr": "Fajr",
    "time_settings.holiday_may_move": "May move by a day with the moon sighting",
    "time_settings.holiday_range": "{start} – {end}",
    "time_settings.holidays_heading": "Egyptian holidays",
    "time_settings.holidays_hint": "Built in. Ramadan, the Eids and the other Islamic holidays come from the Hijri calendar.",
    "time_settings.hour": "Hour",
    "time_settings.isha": "Isha",
    "time_settings.jumuah": "Jumu'ah",
    "time_settings.maghrib": "Maghrib",
    "time_settings.method": "Calculation method",
    "time_settings.method_egyptian": "Egyptian General Authority of Survey",
    "time_settings.minute": "Minutes",
    "time_settings.next": "Next",
    "time_settings.prayer_heading": "Prayer times",
    "time_settings.prayer_hidden": "Prayer times are hidden: the religious features are off.",
    "time_settings.quiet_hours_heading": "Quiet hours",
    "time_settings.quiet_hours_hint": "Quiet hours are set in Notifications.",
    "time_settings.review_after": "{weekday}, {duration} after {prayer}",
    "time_settings.review_at": "{weekday} at {time}",
    "time_settings.review_before": "{weekday}, {duration} before {prayer}",
    "time_settings.review_heading": "Weekly review",
    "time_settings.rituals_heading": "Morning brief and closing the day",
    "time_settings.save": "Save {name} at {time}",
    "time_settings.saved": "Saved",
    "time_settings.today_in": "Today in {city}",
    "time_settings.waiting": "Your city, days off and ritual times can be changed once your settings have synced to this device.",
    "tools.items.set_status": "{count, plural, one {Set an item to “{status}”} other {Set # items to “{status}”}}",
    "tools.people.create": "Add “{name}” to people",
    "tools.people.get": "Read a person’s details",
    "tools.people.merge": "{count, plural, one {Merge a person into another} other {Merge # people into one}}",
    "tools.people.search": "Search people for “{query}”",
    "tools.people.update": "{count, plural, one {Edit a field of a person} other {Edit # fields of a person}}",
    "tools.projects.create": "Start the project “{name}”",
    "tools.projects.list": "List projects",
    "tools.projects.move": "Move a project and its items to another business",
    "tools.projects.set_status": "Set a project to “{status}”",
    "tools.projects.update": "{count, plural, one {Edit a field of a project} other {Edit # fields of a project}}",
    "tools.projects.update_and_set_status": "{count, plural, one {Edit a field of a project and set it to “{status}”} other {Edit # fields of a project and set it to “{status}”}}",
    "tools.tags.apply": "{count, plural, one {Tag an item “{tag}”} other {Tag # items “{tag}”}}",
    "tools.tags.remove": "{count, plural, one {Take the tag “{tag}” off an item} other {Take the tag “{tag}” off # items}}",
    "vocabulary_kinds.brand": "Brand",
    "vocabulary_kinds.jargon": "Jargon",
    "vocabulary_kinds.place": "Place",
    "vocabulary_kinds.product": "Product",
    "when.explain": "Date: “{phrase}” = {date}",
    "when.explain_before": "Date: “{phrase}” = by the end of {date}",
    "when.explain_by": "Date: “{phrase}” = {date} at the latest",
    "when.explain_calendar_unconfirmed": "By the calendar — {event, select, eid {the Eid date} other {the start of Ramadan}} still needs confirming",
    "when.explain_dst": "{time}, {shift, select, skipped {because the clocks went forward that day} other {the first one, because the clocks went back that day}}",
    "when.explain_fuzzy": "Date: “{phrase}” = no set date",
    "when.explain_holiday_unconfirmed": "By the holiday list — a decree may move it",
    "when.explain_not_workday": "Date: “{phrase}” = {date}, a {weekday}, which is not a workday",
    "when.explain_rollover_today": "Date: “{phrase}” = until Fajr ({date}), because the day has not started yet",
    "when.explain_rollover_tomorrow": "Date: “{phrase}” = {date}, because it is still before Fajr",
    "when.explain_week_end": "Date: “{phrase}” = {date}, the last workday of the week",
    "when.explain_week_start": "Date: “{phrase}” = {date}, the first workday of the week",
    "when.explain_window": "Date: “{phrase}” = {time}, between {from} and {to}",
    "when.option": "{which, select, nearer {{date}, the nearer one} later {{date}, the one after} other {{date}}}",
    "when.question": "Do you mean {first} or {second}?",
    "work_week.apply_all": "Same hours for every workday",
    "work_week.change_hours": "Change {weekday} hours",
    "work_week.day_off": "Day off",
    "work_week.days_label": "Workdays",
    "work_week.different": "Different hours",
    "work_week.discard": "Discard changes",
    "work_week.done": "Done",
    "work_week.end": "End",
    "work_week.follows_mine": "My hours",
    "work_week.follows_saved": "“{name}” follows your usual hours again.",
    "work_week.hours_label": "Working hours",
    "work_week.hours_of": "{weekday} hours",
    "work_week.hours_value": "{start} – {end}",
    "work_week.hours_value_next_day": "{start} – {end} (next day)",
    "work_week.mine_heading": "Work week",
    "work_week.mine_hint": "“End of the day”, “end of the week” and planning follow it. An end before the start means work ends after midnight.",
    "work_week.own": "Its own hours",
    "work_week.problem_no_workday": "At least one day stays a workday.",
    "work_week.problem_same_time": "The start and the end must differ.",
    "work_week.save": "Save work week",
    "work_week.saved": "Work week saved",
    "work_week.start": "Start",
    "work_week.waiting": "Available once your settings have synced to this device.",
    "work_week.workspace_hours": "{name} hours",
    "work_week.workspaces_heading": "Workspace hours",
    "work_week.workspaces_hint": "A workspace can have its own days and hours, such as a restaurant's opening hours. Its items follow them.",
    "work_week.workspaces_none": "No businesses yet.",
    "workspace_colors.amber": "Amber",
    "workspace_colors.blue": "Blue",
    "workspace_colors.green": "Green",
    "workspace_colors.lime": "Lime",
    "workspace_colors.orange": "Orange",
    "workspace_colors.pink": "Pink",
    "workspace_colors.purple": "Purple",
    "workspace_colors.red": "Red",
    "workspace_colors.sky": "Sky blue",
    "workspace_colors.slate": "Slate",
    "workspace_colors.teal": "Teal",
    "workspace_colors.violet": "Violet",
    "workspace_icons.briefcase": "Briefcase",
    "workspace_icons.building_2": "Office building",
    "workspace_icons.camera": "Camera",
    "workspace_icons.car": "Car",
    "workspace_icons.code": "Code",
    "workspace_icons.coffee": "Coffee",
    "workspace_icons.factory": "Factory",
    "workspace_icons.graduation_cap": "Education",
    "workspace_icons.hammer": "Hammer",
    "workspace_icons.heart": "Heart",
    "workspace_icons.house": "Home",
    "workspace_icons.megaphone": "Megaphone",
    "workspace_icons.palette": "Palette",
    "workspace_icons.plane": "Travel",
    "workspace_icons.scale": "Law",
    "workspace_icons.scissors": "Scissors",
    "workspace_icons.shirt": "Clothes",
    "workspace_icons.shopping_cart": "Shopping cart",
    "workspace_icons.sprout": "Farm",
    "workspace_icons.stethoscope": "Clinic",
    "workspace_icons.store": "Shop",
    "workspace_icons.truck": "Truck",
    "workspace_icons.user": "Person",
    "workspace_icons.utensils": "Restaurant",
    "workspace_icons.wallet": "Money",
    "workspaces.archive": "Archive",
    "workspaces.archived_badge": "Archived",
    "workspaces.archived_hint": "Archived businesses keep all their history and stay searchable. Restore one to bring it back to the switcher.",
    "workspaces.archived_title": "Archived",
    "workspaces.archived_toast": "“{name}” archived",
    "workspaces.color": "Colour",
    "workspaces.create": "Create",
    "workspaces.created_toast": "“{name}” created",
    "workspaces.delete_message": "Permanent deletion of a business is not available yet. When it is, it will wait 7 days before anything is deleted. Until then, archiving keeps the business out of the way, and it can be restored at any time.",
    "workspaces.delete_ok": "OK",
    "workspaces.delete_permanently": "Delete permanently",
    "workspaces.delete_title": "Delete “{name}” permanently?",
    "workspaces.edit": "Edit",
    "workspaces.empty_message": "New workspaces show up here.",
    "workspaces.empty_title": "No workspaces yet",
    "workspaces.icon": "Icon",
    "workspaces.loading": "Loading workspaces…",
    "workspaces.more": "More about {name}",
    "workspaces.move_down": "Move down",
    "workspaces.move_up": "Move up",
    "workspaces.name": "Name",
    "workspaces.name_alt": "Name in the other language",
    "workspaces.name_alt_hint": "Optional, for example “Zayed Kitchen” for «مطبخ زايد».",
    "workspaces.name_hint": "Up to 60 letters.",
    "workspaces.name_required": "A name is required.",
    "workspaces.name_taken": "Another workspace already has this name.",
    "workspaces.new": "New workspace",
    "workspaces.order_failed": "The order could not be changed. Please try again.",
    "workspaces.personal": "Personal",
    "workspaces.restore": "Restore",
    "workspaces.restored_toast": "“{name}” is back",
    "workspaces.save": "Save",
    "workspaces.saved_toast": "Saved",
    "workspaces.sheet_edit": "Edit workspace",
    "workspaces.sheet_new": "New workspace",
    "workspaces.term": "Word",
    "workspaces.term_add": "Add word",
    "workspaces.term_kind": "Kind of word",
    "workspaces.term_remove": "Remove “{term}”",
    "workspaces.term_required": "The word is required.",
    "workspaces.term_taken": "This word is already in the list.",
    "workspaces.term_too_many_variants": "Up to {max, number} spellings per word.",
    "workspaces.term_variant_too_long": "Each spelling can be up to {max, number} letters.",
    "workspaces.term_variants": "Other spellings",
    "workspaces.term_variants_hint": "Optional. Separate them with commas, for example “Maadi, el ma3adi”.",
    "workspaces.title": "Workspaces",
    "workspaces.vocabulary": "Vocabulary",
    "workspaces.vocabulary_count": "{count, number} of {max, number} words",
    "workspaces.vocabulary_empty": "No words yet.",
    "workspaces.vocabulary_full": "The list is full: {max, number} words at most.",
    "workspaces.vocabulary_hint": "Words of this business that transcription and filing should recognise: branches, products, suppliers’ nicknames.",
  },
};
