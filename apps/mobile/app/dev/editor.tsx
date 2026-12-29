// SPDX-License-Identifier: AGPL-3.0-only
// The trial of T4.2-15 (docs/spikes/bidi-editor.md): a title and a body edited in place, each paragraph in its own
// direction, checklist lines as rows. Not the editor of the app; that is T4.2-17 and T4.2-18.
import {
  bodyLines,
  bodySegments,
  type BodyLine,
  type BodySegment,
  type ChecklistMark,
  replaceChecklistLabel,
  replaceSegment,
  toggleChecklistText,
} from '@dawwen/core';
import { directionOfText, lineDirections } from '@dawwen/i18n';
import {
  contentStyle,
  Icon,
  RADII,
  SPACING,
  Text,
  textStyle,
  useDirection,
  useTheme,
} from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

/** A page for developers only: its words stay out of the catalogs. */
const LABELS = { heading: 'Title', body: 'Body' };
const TITLE = 'اطلب offer من المورد';
const BODY = [
  'Send the invoice to Hassan by 3:30',
  'الدفعة 1500 جنيه، رقم الفاتورة INV-2026-07',
  '',
  '- [ ] لبن 2 كيلو',
  '- [ ] Bread',
  '- [x] جبنة رومي',
].join('\n');

export default function EditorScreen() {
  if (!__DEV__) return <Redirect href="/today" />;
  return <Editor />;
}

function Editor() {
  const direction = useDirection();
  const { colors } = useTheme();
  const [title, setTitle] = useState(TITLE);
  const [body, setBody] = useState(BODY);
  /** The checklist line that gets the focus after Enter made it. */
  const [focusLine, setFocusLine] = useState<number>();
  const input = [textStyle('body', 'arabic', Platform.OS === 'web'), { color: colors.text }];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <TextInput
        testID="title"
        aria-label={LABELS.heading}
        value={title}
        onChangeText={setTitle}
        // One paragraph: its first letter decides, also for the placeholder on iOS (docs/spikes/RTL.md rule 4).
        style={[...input, styles.title, contentStyle(title, direction)]}
      />
      {bodySegments(body).map((segment) =>
        segment.kind === 'prose' ? (
          <ProseInput
            key={`prose-${String(segment.lines[0]?.index)}`}
            testID={`prose-${String(segment.lines[0]?.index)}`}
            value={body.slice(segment.start, segment.end)}
            inputStyle={input}
            onChangeText={(text) => {
              setBody(replaceSegment(body, segment, text));
            }}
          />
        ) : (
          <ChecklistRow
            key={`row-${String(segment.line.index)}`}
            line={segment.line}
            hasFocus={focusLine === segment.line.index}
            inputStyle={input}
            onToggle={() => {
              setBody(toggleChecklistText(body, segment.line.index));
            }}
            onLabel={(label) => {
              setBody(replaceChecklistLabel(body, segment.line, label));
            }}
            onEnter={() => {
              setBody(insertRowAfter(body, segment));
              setFocusLine(segment.line.index + 1);
            }}
            onLeave={() => {
              setBody(replaceSegment(body, segment, ''));
            }}
          />
        ),
      )}
      <Text variant="caption" color="muted" testID="directions">
        {lineDirections(bodyLines(body), 'ltr').join(' ')}
      </Text>
    </ScrollView>
  );
}

/**
 * A run of paragraphs in one input, so the system keeps the caret, the selection and the direction of each paragraph.
 * No direction and no alignment here: on the web react-native-web gives the textarea `dir="auto"`, which Chrome lays
 * out as `unicode-bidi: plaintext`. It grows with its text; a textarea of the web does not do that by itself.
 */
function ProseInput(props: {
  testID: string;
  value: string;
  inputStyle: object[];
  onChangeText: (text: string) => void;
}) {
  const [height, setHeight] = useState<number>();
  return (
    <TextInput
      testID={props.testID}
      aria-label={LABELS.body}
      multiline
      scrollEnabled={false}
      value={props.value}
      onChangeText={props.onChangeText}
      onContentSizeChange={(event) => {
        setHeight(event.nativeEvent.contentSize.height);
      }}
      style={[...props.inputStyle, styles.prose, height !== undefined && { height }]}
    />
  );
}

function ChecklistRow(props: {
  line: BodyLine & { checklist: ChecklistMark };
  hasFocus: boolean;
  inputStyle: object[];
  onToggle: () => void;
  onLabel: (label: string) => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const { colors } = useTheme();
  const direction = useDirection();
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const { checked, labelStart } = props.line.checklist;
  const label = props.line.text.slice(labelStart);
  const own = directionOfText(label, direction);
  useEffect(() => {
    if (props.hasFocus) ref.current?.focus();
  }, [props.hasFocus]);
  return (
    // The box stands where the label starts, also when the label has another direction than the interface: a row
    // of Arabic in English has its box on the right, as the `- [ ]` of the same line in a textarea.
    <View
      testID={`row-${String(props.line.index)}`}
      style={[styles.row, own !== direction && styles.reversed]}
    >
      <Pressable
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        testID={`check-${String(props.line.index)}`}
        hitSlop={SPACING.sm}
        onPress={props.onToggle}
        style={[styles.box, { borderColor: colors.control }]}
      >
        {checked && <Icon name="circle-check" size={18} color={colors.success} />}
      </Pressable>
      <TextInput
        ref={ref}
        testID={`label-${String(props.line.index)}`}
        aria-label={label}
        value={label}
        submitBehavior="submit"
        onChangeText={props.onLabel}
        onSubmitEditing={props.onEnter}
        onKeyPress={(event) => {
          // Backspace on an empty row leaves the list (F4.2 Behavior 8).
          if (event.nativeEvent.key === 'Backspace' && label === '') props.onLeave();
        }}
        style={[...props.inputStyle, styles.label, contentStyle(label, direction)]}
      />
    </View>
  );
}

/** Enter at the end of a row starts the next one with the same mark, unticked. */
function insertRowAfter(body: string, segment: BodySegment & { kind: 'checklist' }): string {
  const { line } = segment;
  const mark = line.text.slice(0, line.checklist.labelStart).replace(/\[[xX]\]/u, '[ ]');
  const at = line.end;
  return `${body.slice(0, at)}\n${mark}${body.slice(at)}`;
}

const styles = StyleSheet.create({
  page: { padding: SPACING.lg, gap: SPACING.sm, maxWidth: 720 },
  title: { fontSize: 22, fontWeight: '600', paddingVertical: SPACING.xs },
  prose: { minHeight: 24, paddingVertical: SPACING.xs, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  reversed: { flexDirection: 'row-reverse' },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { flex: 1, paddingVertical: SPACING.xs },
});
