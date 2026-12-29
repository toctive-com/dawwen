// SPDX-License-Identifier: AGPL-3.0-only
import {
  Avatar,
  Chip,
  EmptyState,
  HorizontalList,
  IconButton,
  ListDetail,
  ListItem,
  Pane,
  Text,
} from '../src/index.js';
import { View } from 'react-native';
import { Column } from './layout.js';
import { NOTES, nothing, useTexts } from './texts.js';

export default { title: 'Lists' };

const useWords = () =>
  useTexts({
    ar: { late: 'متأخر', more: 'تفاصيل أكتر', done: 'خلصت', choose: 'اختار ملاحظة' },
    en: { late: 'Late', more: 'More details', done: 'Done', choose: 'Choose a note' },
  });

export function List() {
  const texts = useWords();
  return (
    <View>
      {NOTES.map((note) => (
        <ListItem
          key={note}
          title={note}
          subtitle={texts.late}
          leading={<Avatar name={note} />}
          trailing={<IconButton icon="ellipsis" label={texts.more} onPress={nothing} />}
          onPress={nothing}
          startAction={{ label: texts.done, icon: 'check', tone: 'success', onAction: nothing }}
        />
      ))}
    </View>
  );
}

export function SideBySide() {
  const texts = useWords();
  return (
    <HorizontalList>
      {[texts.late, texts.done, ...NOTES].map((label) => (
        <Chip key={label} label={label} isContent isSelected={false} onPress={nothing} />
      ))}
    </HorizontalList>
  );
}

/** `chosen` is the index of the note open beside the list: its row is marked (`isSelected`). */
const notesWith = (chosen?: number) =>
  NOTES.map((note, index) => (
    <ListItem key={note} title={note} onPress={nothing} isSelected={index === chosen} />
  ));

/** Change the size of the window in the toolbar. */
export const ListWithDetail = () => (
  <ListDetail
    isChosen
    list={<View>{notesWith(2)}</View>}
    detail={
      <Pane>
        <Column>
          <Text variant="title" isHeading isContent>
            {NOTES[2]}
          </Text>
          <Text isContent>{NOTES[0]}</Text>
        </Column>
      </Pane>
    }
  />
);
ListWithDetail.tags = ['all-widths'];

export function ListWithoutChoice() {
  const { choose } = useWords();
  return (
    <ListDetail
      isChosen={false}
      list={<View>{notesWith()}</View>}
      detail={<EmptyState icon="inbox" title={choose} />}
    />
  );
}
ListWithoutChoice.tags = ['all-widths'];
