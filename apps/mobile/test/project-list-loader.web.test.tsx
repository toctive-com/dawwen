// SPDX-License-Identifier: AGPL-3.0-only
// The project list in a browser loads after the layout of a workspace (src/projects/project-list-loader.tsx), so the
// first route stays small. It shows once loaded, with the props of the layout; a chunk that fails reaches the error
// boundary of the route, and the next try loads it again.
import { render, screen } from '@testing-library/react-native';
import { Component, type ReactNode } from 'react';
import type * as ReactNative from 'react-native';
import { ProjectList } from '../src/projects/project-list-loader.tsx';

const mockList = { failing: true, loads: 0 };

jest.mock('../src/projects/project-list', () => {
  mockList.loads += 1;
  if (mockList.failing) throw new Error('The chunk did not load');
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  return {
    ProjectList: ({ workspaceId }: { workspaceId: string | undefined }) => (
      <Text>{`list of ${workspaceId}`}</Text>
    ),
  };
});

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    const { Text } = jest.requireActual<typeof ReactNative>('react-native');
    return this.state.error ? <Text>{this.state.error.message}</Text> : this.props.children;
  }
}

test('a failed load reaches the error boundary; the next one shows the list', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await render(
    <Boundary>
      <ProjectList workspaceId="w-1" chosenProjectId={undefined} />
    </Boundary>,
  );
  expect(await screen.findByText('The chunk did not load')).toBeOnTheScreen();

  mockList.failing = false;
  await render(<ProjectList workspaceId="w-1" chosenProjectId={undefined} />);
  expect(await screen.findByText('list of w-1')).toBeOnTheScreen();
  expect(mockList.loads).toBe(2);
});
