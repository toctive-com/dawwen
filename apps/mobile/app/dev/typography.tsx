// SPDX-License-Identifier: AGPL-3.0-only
// Shows the typeface with difficult text. Open /dev/typography in a development build; see docs/design-system.md.
import { FONT_WEIGHTS, fontStyle, type FontWeight, scriptOf } from '@dawwen/ui';
import { Redirect } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text } from 'react-native';

const SAMPLES = [
  'كلّم المورد بكرة الصبح عشان الطلبية اللي اتأخرت',
  'عندي meeting مع الـ supplier الساعة 3:30 في Zayed',
  'لَا إِلٰهَ إِلَّا ٱللَّٰهُ، أَلَّا يُؤَجِّلُوا ٱلْمُهِمَّاتِ، كُلٌّ بِحِسَابِهِ',
  '0123456789 · ٠١٢٣٤٥٦٧٨٩ · 1,500 ج.م · ١٬٥٠٠ ج.م · 15٪',
  'پچڤگ ؟ ، ؛ « » … — ✓',
  'Call the supplier about invoice 1500. Ağğ Çşñé “quotes” €',
  'ÅÉjgpqy 3ayez a3mel meeting el sa3a 5',
];
const SIZES = [12, 15, 17, 28];

export default function TypographyScreen() {
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <ScrollView contentContainerStyle={styles.screen} testID="typography">
      {SIZES.map((size) =>
        SAMPLES.map((text) => <Sample key={`${size}${text}`} text={text} size={size} />),
      )}
      {(Object.keys(FONT_WEIGHTS) as FontWeight[]).map((weight) => (
        <Sample
          key={weight}
          text={`وزن الخط ${FONT_WEIGHTS[weight]} Weight`}
          size={22}
          weight={weight}
        />
      ))}
    </ScrollView>
  );
}

function Sample({ text, ...font }: { text: string; size: number; weight?: FontWeight }) {
  const script = scriptOf(text, 'latin');
  const style = fontStyle({ ...font, script, web: Platform.OS === 'web' });
  const direction = script === 'arabic' ? styles.arabic : styles.latin;
  return <Text style={[styles.sample, direction, style]}>{text}</Text>;
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 8, backgroundColor: '#ffffff' },
  // The colour shows the height of the line: a mark outside it would touch the next line.
  sample: { backgroundColor: '#e0e7ff', color: '#111827' },
  arabic: { writingDirection: 'rtl' },
  latin: { writingDirection: 'ltr' },
});
