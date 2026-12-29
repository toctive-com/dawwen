// SPDX-License-Identifier: AGPL-3.0-only
// What the person editor saves (T4.4-06), without rendering: the checks, the Egyptian phone rules and the commands.
import { createPerson, linkPersonWorkspace, updatePerson } from '@dawwen/core';
import {
  businessChoices,
  EMPTY_FORM,
  formOf,
  type PersonForm,
  phonePreview,
  planSave,
  problemsOf,
} from '../src/people/person-form';

const ID = '01900000-0000-7000-8000-0000000000a1';
const SHOP = '01900000-0000-7000-8000-0000000000b1';
const KITCHEN = '01900000-0000-7000-8000-0000000000b2';

const HASSAN = {
  id: ID,
  display_name: 'حسن المخزن',
  name_alt: 'Hassan',
  phone_e164: '+201012345678',
  email: null,
  relationship: 'staff',
  notes: 'بيستلم البضاعة الصبح.',
};

const form = (more: Partial<PersonForm> = {}): PersonForm => ({
  ...EMPTY_FORM,
  display_name: 'كريم',
  ...more,
});

describe('phonePreview and the phone of a save [F4.4-AC2]', () => {
  test.each([
    ['01012345678', '+201012345678'],
    ['010 1234 5678', '+201012345678'],
    ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
    ['+20 10 1234 5678', '+201012345678'],
    ['00201012345678', '+201012345678'],
    ['02 2345 6789', '+20223456789'],
    ['+44 20 7946 0958', '+442079460958'],
  ])('"%s" is saved as %s', (typed, e164) => {
    expect(phonePreview(typed)).toEqual({ e164 });
    const plan = planSave(ID, null, form({ phone: typed }));
    expect(plan.writes[0]).toEqual({
      command: 'create',
      args: expect.objectContaining({ phone_e164: e164 }) as unknown,
    });
    expect(plan.isPhoneInvalid).toBe(false);
  });

  test.each(['12345', '0101234567', '01612345678', 'abc'])(
    '"%s" is no number: the person is still saved, the text kept in the notes',
    (typed) => {
      expect(phonePreview(typed)).toBe('invalid');
      const plan = planSave(ID, null, form({ phone: typed, notes: 'مورد' }));
      expect(plan.isPhoneInvalid).toBe(true);
      expect(plan.writes).toEqual([
        {
          command: 'create',
          args: { id: ID, display_name: 'كريم', relationship: 'other', notes: `مورد\n${typed}` },
        },
      ]);
      // The field keeps what was typed, so the owner can correct it.
      expect(plan.saved.phone).toBe(typed);
    },
  );

  test('saving again with the same wrong number neither adds it twice nor sends it as a phone', () => {
    const first = planSave(ID, null, form({ phone: '12345' }));
    const second = planSave(ID, first.saved, { ...first.saved, name_alt: 'Karim' });
    expect(second.isPhoneInvalid).toBe(true);
    expect(second.writes).toEqual([
      { command: 'update', args: { id: ID, patch: { name_alt: 'Karim' } } },
    ]);
  });

  test('correcting the number stores it, and an empty field clears it', () => {
    const first = planSave(ID, null, form({ phone: '12345' }));
    const fixed = planSave(ID, first.saved, { ...first.saved, phone: '01012345678' });
    expect(fixed.writes).toEqual([
      { command: 'update', args: { id: ID, patch: { phone_e164: '+201012345678' } } },
    ]);
    const cleared = planSave(ID, fixed.saved, { ...fixed.saved, phone: '' });
    expect(cleared.writes).toEqual([
      { command: 'update', args: { id: ID, patch: { phone_e164: null } } },
    ]);
  });

  test('an empty field is no number and no warning', () => {
    expect(phonePreview('  ')).toBeNull();
    expect(planSave(ID, null, form()).isPhoneInvalid).toBe(false);
  });
});

describe('problemsOf', () => {
  test('a name is required and has a limit; an email and a role are checked', () => {
    expect(problemsOf(form({ display_name: '  ' }))).toEqual({ display_name: 'required' });
    expect(problemsOf(form({ display_name: 'ح'.repeat(101) }))).toEqual({
      display_name: 'too_long',
    });
    expect(problemsOf(form({ email: 'karim at example' }))).toEqual({ email: 'email' });
    expect(problemsOf(form({ email: 'كريم@مثال' }))).toEqual({});
    expect(problemsOf(form({ workspaces: { [SHOP]: 'م'.repeat(61) } }))).toEqual({
      [`role:${SHOP}`]: 'too_long',
    });
    expect(problemsOf(form({ phone: '12345' }))).toEqual({});
  });
});

describe('planSave', () => {
  test('a new person is one people.create with trimmed fields and the businesses, which the command accepts', () => {
    const plan = planSave(
      ID,
      null,
      form({
        display_name: ' حسن المخزن ',
        name_alt: 'Hassan ',
        relationship: 'staff',
        workspaces: { [SHOP]: ' أمين المخزن ', [KITCHEN]: '' },
      }),
    );
    expect(plan.writes).toEqual([
      {
        command: 'create',
        args: {
          id: ID,
          display_name: 'حسن المخزن',
          name_alt: 'Hassan',
          relationship: 'staff',
          workspaces: [
            { workspace_id: SHOP, role_title: 'أمين المخزن' },
            { workspace_id: KITCHEN },
          ],
        },
      },
    ]);
    const [write] = plan.writes;
    expect(createPerson.args.safeParse(write?.args).success).toBe(true);
  });

  test('an edit sends only the changed fields and links', () => {
    const before = formOf(HASSAN, [{ workspace_id: SHOP, role_title: 'أمين المخزن' }]);
    expect(planSave(ID, before, before).writes).toEqual([]);
    const plan = planSave(ID, before, {
      ...before,
      relationship: 'partner',
      notes: '',
      workspaces: { [KITCHEN]: 'شريك' },
    });
    expect(plan.writes).toEqual([
      { command: 'update', args: { id: ID, patch: { relationship: 'partner', notes: null } } },
      { command: 'unlink', args: { person_id: ID, workspace_id: SHOP } },
      { command: 'link', args: { person_id: ID, workspace_id: KITCHEN, role_title: 'شريك' } },
    ]);
    expect(updatePerson.args.safeParse(plan.writes[0]?.args).success).toBe(true);
  });

  test('a changed role re-links with the role, and a cleared one sends null', () => {
    const before = formOf(HASSAN, [{ workspace_id: SHOP, role_title: 'أمين المخزن' }]);
    const plan = planSave(ID, before, { ...before, workspaces: { [SHOP]: ' ' } });
    expect(plan.writes).toEqual([
      { command: 'link', args: { person_id: ID, workspace_id: SHOP, role_title: null } },
    ]);
    expect(linkPersonWorkspace.args.safeParse(plan.writes[0]?.args).success).toBe(true);
  });

  test('formOf reads a row with an unknown relationship as other', () => {
    expect(formOf({ ...HASSAN, relationship: 'cousin', phone_e164: null }, []).relationship).toBe(
      'other',
    );
  });
});

describe('businessChoices', () => {
  const rows = [
    { id: 'p', name: 'شخصي', kind: 'personal', color: null, icon: null, archived_at: null },
    { id: SHOP, name: 'المحل', kind: 'business', color: null, icon: null, archived_at: null },
    {
      id: KITCHEN,
      name: 'المطبخ القديم',
      kind: 'business',
      color: null,
      icon: null,
      archived_at: '2026-12-01T00:00:00Z',
    },
  ];

  test('offers live businesses, and an archived one only while the person is linked to it', () => {
    expect(businessChoices(rows, {}).map((row) => row.id)).toEqual([SHOP]);
    expect(businessChoices(rows, { [KITCHEN]: '' }).map((row) => row.id)).toEqual([SHOP, KITCHEN]);
  });
});
