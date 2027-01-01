// SPDX-License-Identifier: AGPL-3.0-only
// What Hermes runs for the F2.4 table (T2.4-08, F2.4 AC1): the app's own Intl set-up first (FormatJS for every part
// of `Intl` the engine lacks, as on a phone), then every case of `@dawwen/core/time-table`. The report is one JSON
// line: Hermes prints it with `print`, Node (the same bundle, `hermes-table.ts`) with `console.log`.
import '../src/intl-polyfills.native';
import { runTable, TABLE_CASES } from '@dawwen/core/time-table';

declare const print: ((text: string) => void) | undefined;

const line = JSON.stringify(runTable(TABLE_CASES));
if (typeof print === 'function') print(line);
else console.log(line);
