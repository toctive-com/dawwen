// SPDX-License-Identifier: AGPL-3.0-only
// The origin private file system in memory, as much of it as src/capture/opfs.ts uses. A writable stream writes a
// copy that replaces the file only when it closes, like the browsers' swap files. `withMove: false` is Safari, whose
// file handles have no `move`.
const notFound = (name: string) => new DOMException(`${name} was not found`, 'NotFoundError');

export class FakeFileHandle {
  readonly kind = 'file';
  move?: (name: string) => Promise<void>;

  constructor(
    readonly name: string,
    private readonly directory: FakeDirectoryHandle,
    withMove: boolean,
  ) {
    if (withMove)
      this.move = (to: string) => {
        const bytes = directory.files.get(this.name);
        if (!bytes) return Promise.reject(notFound(this.name));
        directory.files.delete(this.name);
        directory.files.set(to, bytes);
        return Promise.resolve();
      };
  }

  getFile(): Promise<File> {
    const bytes = this.directory.files.get(this.name);
    if (!bytes) return Promise.reject(notFound(this.name));
    return Promise.resolve(new File([bytes.slice()], this.name));
  }

  createWritable({ keepExistingData = false } = {}) {
    const files = this.directory.files;
    let copy: Uint8Array = keepExistingData
      ? (files.get(this.name) ?? new Uint8Array(0)).slice()
      : new Uint8Array(0);
    const put = (data: Uint8Array, position: number) => {
      const next = new Uint8Array(Math.max(copy.length, position + data.length));
      next.set(copy);
      next.set(data, position);
      copy = next;
    };
    return Promise.resolve({
      write: async (
        chunk: Blob | Uint8Array | { type: 'write'; position: number; data: Uint8Array },
      ) => {
        if (this.directory.failWrites)
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        if (chunk instanceof Blob) put(new Uint8Array(await chunk.arrayBuffer()), copy.length);
        else if (chunk instanceof Uint8Array) put(chunk, copy.length);
        else put(chunk.data, chunk.position);
      },
      close: () => {
        files.set(this.name, copy);
        return Promise.resolve();
      },
      abort: () => Promise.resolve(),
    });
  }
}

export class FakeDirectoryHandle {
  readonly kind = 'directory';
  readonly files = new Map<string, Uint8Array>();
  readonly directories = new Map<string, FakeDirectoryHandle>();
  failWrites = false;

  constructor(private readonly withMove: boolean) {}

  getDirectoryHandle(name: string, { create = false } = {}): Promise<FakeDirectoryHandle> {
    let found = this.directories.get(name);
    if (!found && create) {
      found = new FakeDirectoryHandle(this.withMove);
      this.directories.set(name, found);
    }
    return found ? Promise.resolve(found) : Promise.reject(notFound(name));
  }

  getFileHandle(name: string, { create = false } = {}): Promise<FakeFileHandle> {
    if (!this.files.has(name)) {
      if (!create) return Promise.reject(notFound(name));
      this.files.set(name, new Uint8Array(0));
    }
    return Promise.resolve(new FakeFileHandle(name, this, this.withMove));
  }

  removeEntry(name: string): Promise<void> {
    return this.files.delete(name) || this.directories.delete(name)
      ? Promise.resolve()
      : Promise.reject(notFound(name));
  }

  async *entries(): AsyncGenerator<[string, { kind: string }]> {
    const entries: [string, { kind: string }][] = [
      ...[...this.files.keys()].map((name): [string, { kind: string }] => [name, { kind: 'file' }]),
      ...this.directories,
    ];
    for (const entry of entries) yield await Promise.resolve(entry);
  }
}

/** Puts a fake OPFS into `navigator.storage`, or none (`null`); returns a function that restores the globals. */
export function installOpfs(root: FakeDirectoryHandle | null, { refuse = false } = {}): () => void {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const handle = Object.getOwnPropertyDescriptor(globalThis, 'FileSystemFileHandle');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: {
        getDirectory: () =>
          refuse || !root
            ? Promise.reject(new DOMException('Not allowed', 'SecurityError'))
            : Promise.resolve(root),
      },
    },
  });
  Object.defineProperty(globalThis, 'FileSystemFileHandle', {
    configurable: true,
    value: root ? FakeFileHandle : undefined,
  });
  return () => {
    for (const [name, descriptor] of [
      ['navigator', navigator],
      ['FileSystemFileHandle', handle],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  };
}
