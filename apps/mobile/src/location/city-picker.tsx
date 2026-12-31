// SPDX-License-Identifier: AGPL-3.0-only
// The city setting (E5 F5.6 Behavior 2, D-042): an offline picker of the bundled cities with Arabic and English search,
// and an optional "use my location" that only proposes a city. Settings → Time & prayer (E0 T0.9-03) and onboarding
// step 4 mount `CitySetting`; the list is its own module, so it loads with them and not with the first page.
import { updateSettings } from '@dawwen/core/settings';
import { type City, cityLabel, cityLocation, DEFAULT_CITY_ID } from '@dawwen/i18n/places';
import { useQuery, useSyncClient } from '@dawwen/sync/client';
import {
  Button,
  Icon,
  ListItem,
  RADII,
  SPACING,
  Text,
  TextField,
  useTheme,
  useToast,
} from '@dawwen/ui';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { refusalText } from '../settings/refusal';
import { type LocateResult, locateCity } from './device-location';
import { searchCities } from './search';

export interface CityPickerProps {
  /** `user_settings.location_city`; null while the user has not chosen, and Cairo is used (F5.6 Behavior 2). */
  selectedId: string | null;
  onSelect: (city: City) => void;
  /** How "use my location" finds a city. Tests give their own. */
  locate?: (currentId: string | null) => Promise<LocateResult>;
}

type Locating = { status: 'idle' } | { status: 'busy' } | LocateResult;

export function CityPicker({ selectedId, onSelect, locate = locateCity }: CityPickerProps) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [locating, setLocating] = useState<Locating>({ status: 'idle' });
  const cities = useMemo(() => searchCities(query, locale), [query, locale]);
  const shown = selectedId ?? DEFAULT_CITY_ID;

  const findNearest = async () => {
    setLocating({ status: 'busy' });
    setLocating(await locate(selectedId));
  };
  const choose = (city: City) => {
    setLocating({ status: 'idle' });
    onSelect(city);
  };

  const egypt = cities.filter(({ kind }) => kind !== 'world');
  const abroad = cities.filter(({ kind }) => kind === 'world');
  return (
    <View style={styles.picker} testID="city-picker">
      <Text variant="heading" isHeading>
        {t('location.title')}
      </Text>
      <Text color="muted">{t('location.hint')}</Text>
      <Button
        kind="secondary"
        label={locating.status === 'busy' ? t('location.locating') : t('location.use_location')}
        isBusy={locating.status === 'busy'}
        onPress={() => void findNearest()}
        testID="city-use-location"
      />
      <Text variant="caption" color="muted">
        {t('location.privacy')}
      </Text>
      <LocateMessage
        locating={locating}
        onChoose={choose}
        onKeep={() => setLocating({ status: 'idle' })}
      />
      <TextField
        label={t('location.search')}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        returnKeyType="search"
        testID="city-search"
      />
      <View testID="city-list">
        {cities.length === 0 && (
          <Text color="muted" testID="city-search-empty">
            {t('location.no_results')}
          </Text>
        )}
        <Group title={t('location.egypt')} cities={egypt} selectedId={shown} onSelect={choose} />
        <Group title={t('location.abroad')} cities={abroad} selectedId={shown} onSelect={choose} />
      </View>
    </View>
  );
}

function LocateMessage({
  locating,
  onChoose,
  onKeep,
}: {
  locating: Locating;
  onChoose: (city: City) => void;
  onKeep: () => void;
}) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  switch (locating.status) {
    case 'idle':
    case 'busy':
      return null;
    case 'suggest': {
      const { city } = locating;
      return (
        <View
          role="alert"
          style={[styles.suggestion, { borderColor: colors.border }]}
          testID="city-suggestion"
        >
          <Text>{t('location.suggest', { city: cityLabel(city, locale) })}</Text>
          <View style={styles.actions}>
            <Button
              label={t('location.change')}
              onPress={() => onChoose(city)}
              testID="city-suggestion-change"
            />
            <Button
              kind="quiet"
              label={t('location.keep')}
              onPress={onKeep}
              testID="city-suggestion-keep"
            />
          </View>
        </View>
      );
    }
    case 'same':
    case 'denied':
    case 'far':
    case 'unavailable': {
      const message = {
        same: t('location.same'),
        denied: t('location.denied'),
        far: t('location.far'),
        unavailable: t('location.unavailable'),
      }[locating.status];
      return (
        <View role="alert" testID={`city-locate-${locating.status}`}>
          <Text color="muted">{message}</Text>
        </View>
      );
    }
  }
}

function Group({
  title,
  cities,
  selectedId,
  onSelect,
}: {
  title: string;
  cities: readonly City[];
  selectedId: string;
  onSelect: (city: City) => void;
}) {
  if (cities.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text variant="caption" color="muted" isHeading>
        {title}
      </Text>
      {/* One list per group, so each row sits right inside its list. */}
      <View role="list" aria-label={title}>
        {cities.map((city) => (
          <CityRow
            key={city.id}
            city={city}
            isSelected={city.id === selectedId}
            onPress={() => onSelect(city)}
          />
        ))}
      </View>
    </View>
  );
}

/** The chosen city has a check and says so to a screen reader, in the line under its name. */
function CityRow({
  city,
  isSelected,
  onPress,
}: {
  city: City;
  isSelected: boolean;
  onPress: () => void;
}) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const region = city.region[locale];
  return (
    <View role="listitem">
      <ListItem
        title={city.name[locale]}
        subtitle={isSelected ? `${region} · ${t('location.selected')}` : region}
        onPress={onPress}
        {...(isSelected && { trailing: <Icon name="check" size={20} color={colors.accent} /> })}
        testID={`city-${city.id}`}
      />
    </View>
  );
}

/** `user_settings.location_city` of the user, as this device has it. */
export const CITY_QUERY = 'SELECT location_city FROM user_settings LIMIT 1';

/**
 * The picker on the synced setting: a choice writes `settings.update` with the city's id and its own coordinates
 * and zone (`cityLocation`), offline like every other setting. Nothing of the device's position is in it (F5.6 AC 8).
 */
export function CitySetting({ locate }: Pick<CityPickerProps, 'locate'>) {
  const client = useSyncClient();
  const { data } = useQuery<{ location_city: string | null }>(CITY_QUERY);
  const toast = useToast();
  const i18n = useI18n();
  const select = async (city: City) => {
    if (!client) return;
    try {
      await client.write(updateSettings, { group: 'general', patch: cityLocation(city) });
    } catch (failure) {
      // The command's own reason, such as a settings row that has not synced yet (E_NOT_FOUND).
      toast.show({ message: refusalText(i18n, failure), tone: 'danger' });
    }
  };
  return (
    <CityPicker
      selectedId={data[0]?.location_city ?? null}
      onSelect={(city) => void select(city)}
      {...(locate && { locate })}
    />
  );
}

const styles = StyleSheet.create({
  picker: { alignSelf: 'stretch', gap: SPACING.md },
  suggestion: {
    gap: SPACING.sm,
    padding: SPACING.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  group: { gap: SPACING.xs },
});
