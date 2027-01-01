// SPDX-License-Identifier: AGPL-3.0-only
// The shared control of the work week (F2.4, T2.4-10; D-097): which days are workdays and the hours of each, in the
// order of the user's week. It keeps a draft and saves it in one write, so a few taps are one command; the caller
// decides where it goes (`settings.update` for the user, `workspace.update` for a workspace override, the onboarding
// step of F4.7 later). Settings → Workday & energy uses it for both.
import { Badge, Button, Chip, SPACING, Text, TimePicker, useToast } from '@dawwen/ui';
import type { WallTime } from '@dawwen/i18n';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { useReaderFormat } from '../notifications/unread';
import { dayOfWeekday } from './content/time-model';
import {
  type DayHours,
  dayHoursOf,
  differentDays,
  endsNextDay,
  sameWorkWeek,
  workWeekOf,
  workWeekProblem,
  type WorkWeekValue,
} from './work-week-model';

export interface WorkWeekEditorProps {
  value: WorkWeekValue;
  /** `time_prefs.week_start`: the order of the days. */
  weekStart: number;
  /** Resolves true once written; false leaves the draft as it is (the caller said why). */
  onSave: (value: WorkWeekValue) => Promise<boolean>;
  testID: string;
}

export function WorkWeekEditor({ value, weekStart, onSave, testID }: WorkWeekEditorProps) {
  const { t } = useI18n();
  const { format } = useReaderFormat();
  const toast = useToast();
  const [draft, setDraft] = useState<DayHours[]>();
  const [open, setOpen] = useState<number>();
  const [isBusy, setBusy] = useState(false);
  const lines = draft ?? dayHoursOf(value, weekStart);
  const next = workWeekOf(lines);
  const isChanged = draft !== undefined && !(next && sameWorkWeek(next, value, weekStart));
  const problem = workWeekProblem(lines);
  const different = differentDays(lines);
  const weekday = (day: number) => format.weekday(dayOfWeekday(day));
  const hoursText = (line: DayHours) =>
    t(endsNextDay(line) ? 'work_week.hours_value_next_day' : 'work_week.hours_value', {
      start: format.wallTime(line.start as WallTime),
      end: format.wallTime(line.end as WallTime),
    });

  const change = (day: number, patch: Partial<DayHours>) => {
    setDraft(lines.map((line) => (line.day === day ? { ...line, ...patch } : line)));
  };
  const toggle = (line: DayHours) => {
    if (line.works && lines.filter(({ works }) => works).length === 1) {
      toast.show({ message: t('work_week.problem_no_workday'), tone: 'neutral' });
      return;
    }
    change(line.day, { works: !line.works });
    if (line.works && open === line.day) setOpen(undefined);
  };
  const applyToAll = ({ start, end }: DayHours) => {
    setDraft(lines.map((line) => (line.works ? { ...line, start, end } : line)));
  };
  const discard = () => {
    setDraft(undefined);
    setOpen(undefined);
  };
  const save = async () => {
    if (!next || problem) return;
    setBusy(true);
    const isSaved = await onSave(next);
    setBusy(false);
    if (!isSaved) return;
    discard();
    toast.show({ message: t('work_week.saved'), tone: 'success' });
  };
  const timeLabels = {
    hour: t('time_settings.hour'),
    minute: t('time_settings.minute'),
    dayPeriod: t('time_settings.day_period'),
  };

  return (
    <View style={styles.editor} testID={testID}>
      <View style={styles.group}>
        <Text variant="label">{t('work_week.days_label')}</Text>
        <View style={styles.chips}>
          {lines.map((line) => (
            <Chip
              key={line.day}
              label={weekday(line.day)}
              isSelected={line.works}
              onPress={() => toggle(line)}
              testID={`${testID}-day-${String(line.day)}`}
            />
          ))}
        </View>
      </View>
      <View style={styles.group}>
        <Text variant="label">{t('work_week.hours_label')}</Text>
        <View role="list">
          {lines.map((line) => (
            <View
              role="listitem"
              key={line.day}
              style={styles.day}
              testID={`${testID}-hours-${String(line.day)}`}
            >
              <View style={styles.line}>
                <View style={styles.texts}>
                  <Text>{weekday(line.day)}</Text>
                  <Text color="muted" testID={`${testID}-hours-${String(line.day)}-value`}>
                    {line.works ? hoursText(line) : t('work_week.day_off')}
                  </Text>
                </View>
                <View style={styles.trailing}>
                  {different.has(line.day) && (
                    <Badge tone="accent" label={t('work_week.different')} />
                  )}
                  {line.works && (
                    <Button
                      kind="quiet"
                      label={
                        open === line.day
                          ? t('work_week.done')
                          : t('work_week.change_hours', { weekday: weekday(line.day) })
                      }
                      onPress={() => setOpen(open === line.day ? undefined : line.day)}
                      testID={`${testID}-change-${String(line.day)}`}
                    />
                  )}
                </View>
              </View>
              {line.works && open === line.day && (
                <View
                  style={styles.times}
                  role="group"
                  aria-label={t('work_week.hours_of', { weekday: weekday(line.day) })}
                >
                  <View style={styles.time}>
                    <Text variant="caption" color="muted">
                      {t('work_week.start')}
                    </Text>
                    <TimePicker
                      format={format}
                      time={line.start as WallTime}
                      onChangeTime={(start) => change(line.day, { start })}
                      timeLabels={timeLabels}
                      testID={`${testID}-start-${String(line.day)}`}
                    />
                  </View>
                  <View style={styles.time}>
                    <Text variant="caption" color="muted">
                      {t('work_week.end')}
                    </Text>
                    <TimePicker
                      format={format}
                      time={line.end as WallTime}
                      onChangeTime={(end) => change(line.day, { end })}
                      timeLabels={timeLabels}
                      testID={`${testID}-end-${String(line.day)}`}
                    />
                  </View>
                  <Button
                    kind="secondary"
                    label={t('work_week.apply_all')}
                    onPress={() => applyToAll(line)}
                    testID={`${testID}-apply-all`}
                  />
                </View>
              )}
            </View>
          ))}
        </View>
      </View>
      {problem === 'same_time' && (
        <Text color="danger" testID={`${testID}-problem`}>
          {t('work_week.problem_same_time')}
        </Text>
      )}
      {isChanged && (
        <View style={styles.buttons}>
          <Button
            label={t('work_week.save')}
            isBusy={isBusy}
            isDisabled={problem !== undefined}
            onPress={() => void save()}
            testID={`${testID}-save`}
          />
          <Button
            kind="quiet"
            label={t('work_week.discard')}
            onPress={discard}
            testID={`${testID}-discard`}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { alignSelf: 'stretch', gap: SPACING.lg },
  group: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  day: { gap: SPACING.sm, paddingVertical: SPACING.xs },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  texts: { flexShrink: 1, gap: 2 },
  trailing: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm },
  times: { gap: SPACING.md, alignItems: 'flex-start', paddingStart: SPACING.md },
  time: { gap: SPACING.xs },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
