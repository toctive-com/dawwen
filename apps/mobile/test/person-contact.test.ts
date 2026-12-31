// SPDX-License-Identifier: AGPL-3.0-only
// Call and WhatsApp from the person page (F4.4 Behavior 5, T4.4-06): OS intents only, and a device without the app.
import { callUrl, openContact, whatsappUrl } from '../src/people/contact';
import { namesOf, newAliasProblem } from '../src/people/names';

describe('contact links', () => {
  test('a call is tel: with the E.164 number', () => {
    expect(callUrl({ phone_e164: '+201012345678' })).toBe('tel:+201012345678');
    expect(callUrl({ phone_e164: null })).toBeNull();
    // Only a number reaches a link: no other text from a row.
    expect(callUrl({ phone_e164: '+2010 1234' })).toBeNull();
  });

  test('WhatsApp is wa.me with the digits, its own id first', () => {
    expect(whatsappUrl({ phone_e164: '+201012345678', wa_id: null })).toBe(
      'https://wa.me/201012345678',
    );
    expect(whatsappUrl({ phone_e164: '+201012345678', wa_id: '201198765432' })).toBe(
      'https://wa.me/201198765432',
    );
    expect(whatsappUrl({ phone_e164: null, wa_id: null })).toBeNull();
  });

  test('a link no app handles answers false instead of throwing', async () => {
    const opened: string[] = [];
    await expect(
      openContact('tel:+201012345678', {
        openURL: (url) => {
          opened.push(url);
          return Promise.resolve();
        },
      }),
    ).resolves.toBe(true);
    expect(opened).toEqual(['tel:+201012345678']);
    await expect(
      openContact('tel:+201012345678', {
        openURL: () => Promise.reject(new Error('No Activity found to handle Intent')),
      }),
    ).resolves.toBe(false);
  });
});

describe('the names of a person', () => {
  const PERSON = { id: 'p1', display_name: 'أبو علي حسن', name_alt: 'Hassan' };
  const NOW = Date.parse('2026-12-29T10:00:00Z');
  const alias = (
    text: string,
    norm: string,
    expires_at: string | null = null,
    entity_id = 'p1',
  ) => ({
    entity_id,
    alias: text,
    alias_norm: norm,
    source: 'owner',
    expires_at,
  });

  test('splits the names of the person from the other names, and leaves out ended and foreign ones', () => {
    const names = namesOf(
      PERSON,
      [
        alias('أبو علي حسن', 'ابو علي حسن'),
        alias('Hassan', 'hasan'),
        alias('7assan', 'حasan'),
        alias('الواد حسن', 'حسن'),
        alias('حسونة', 'حسونه', '2027-02-01T00:00:00Z'),
        alias('حسن القديم', 'حسن القديم', '2026-12-01T00:00:00Z'),
        alias('كريم', 'كريم', null, 'p2'),
      ],
      NOW,
      'ar-EG',
    );
    expect(names.own).toEqual(['أبو علي حسن', 'أبو علي', 'Hassan']);
    expect(names.others).toEqual([
      { alias: '7assan', norm: 'حasan', isOld: false },
      { alias: 'الواد حسن', norm: 'حسن', isOld: false },
      { alias: 'حسونة', norm: 'حسونه', isOld: true },
    ]);
  });

  test('a new name is checked: empty, too long, or a name the person has in another spelling', () => {
    const names = namesOf(PERSON, [alias('الواد حسن', 'حسن')], NOW, 'en-US');
    expect(newAliasProblem(' ', names)).toBe('required');
    expect(newAliasProblem('ح'.repeat(101), names)).toBe('too_long');
    expect(newAliasProblem('حَسَن', names)).toBe('exists');
    expect(newAliasProblem('hassan', names)).toBe('exists');
    expect(newAliasProblem('7assan', names)).toBeNull();
  });
});
