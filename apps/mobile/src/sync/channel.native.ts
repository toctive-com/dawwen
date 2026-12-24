// SPDX-License-Identifier: AGPL-3.0-only
import type { ClientChannel } from '@dawwen/core';
import { Platform } from 'react-native';

export const channelOf = (): ClientChannel => (Platform.OS === 'ios' ? 'ios' : 'android');
