// SPDX-License-Identifier: AGPL-3.0-only
// expo-file-system in memory: the files of the app's documents directory by their path in it (`name` at the top,
// `captures/<name>` in a folder), and the folders that were created.
export const DOCUMENT_URI = 'file:///data/user/0/com.toctive.dawwen.dev/files/';

export const files = new Map<string, string | Uint8Array>();
export const directories = new Set<string>();

const bytesOf = (content: string | Uint8Array) =>
  typeof content === 'string' ? new TextEncoder().encode(content) : content;

export class Directory {
  readonly uri: string;

  constructor(parent: Directory, name: string) {
    this.uri = `${parent.uri}${name}/`;
  }

  /** The folder's path in the documents directory, ending with `/`; empty for the documents directory. */
  get path(): string {
    if (!this.uri.startsWith(DOCUMENT_URI)) throw new Error(`unexpected directory ${this.uri}`);
    return this.uri.slice(DOCUMENT_URI.length);
  }

  get exists(): boolean {
    return this.path === '' || directories.has(this.path);
  }

  create(): void {
    directories.add(this.path);
  }

  list(): (File | Directory)[] {
    const inside = [...files.keys()].filter(
      (path) => path.startsWith(this.path) && !path.slice(this.path.length).includes('/'),
    );
    const folders = [...directories].filter(
      (path) => path.startsWith(this.path) && /^[^/]+\/$/.test(path.slice(this.path.length)),
    );
    return [
      ...inside.map((path) => new File(this, path.slice(this.path.length))),
      ...folders.map((path) => new Directory(this, path.slice(this.path.length, -1))),
    ];
  }
}

export const FileMode = { ReadOnly: 'r', ReadWrite: 'rw', WriteOnly: 'w' } as const;

export class File {
  readonly name: string;
  readonly path: string;

  constructor(directory: Directory, name: string) {
    if (!directory.exists) throw new Error(`no directory ${directory.uri}`);
    this.name = name;
    this.path = directory.path + name;
  }

  get exists(): boolean {
    return files.has(this.path);
  }

  get size(): number {
    return bytesOf(this.content()).length;
  }

  create(): void {
    if (this.exists) throw new Error(`file ${this.path} exists`);
    files.set(this.path, new Uint8Array(0));
  }

  textSync(): string {
    const content = this.content();
    return typeof content === 'string' ? content : new TextDecoder().decode(content);
  }

  writeSync(content: string | Uint8Array): void {
    files.set(this.path, typeof content === 'string' ? content : content.slice());
  }

  write(content: string | Uint8Array, options?: { append?: boolean }): Promise<void> {
    if (!options?.append || !this.exists) this.writeSync(content);
    else {
      const before = bytesOf(this.content());
      const added = bytesOf(content);
      const joined = new Uint8Array(before.length + added.length);
      joined.set(before);
      joined.set(added, before.length);
      files.set(this.path, joined);
    }
    return Promise.resolve();
  }

  open(mode: string) {
    if (mode !== FileMode.ReadOnly) throw new Error(`mode ${mode} is not faked`);
    const bytes = bytesOf(this.content());
    let open = true;
    return {
      offset: 0 as number | null,
      size: bytes.length,
      readBytes(length: number): Promise<Uint8Array> {
        if (!open) throw new Error('closed');
        const at = this.offset ?? 0;
        this.offset = at + Math.min(length, bytes.length - at);
        return Promise.resolve(bytes.slice(at, at + length));
      },
      close() {
        open = false;
      },
    };
  }

  rename(name: string): void {
    const content = this.content();
    const to = this.path.slice(0, this.path.length - this.name.length) + name;
    if (files.has(to)) throw new Error(`file ${to} exists`);
    files.delete(this.path);
    files.set(to, content);
  }

  moveSync(destination: File, options?: { overwrite?: boolean }): void {
    const content = this.content();
    if (files.has(destination.path) && !options?.overwrite)
      throw new Error(`file ${destination.path} exists`);
    files.delete(this.path);
    files.set(destination.path, content);
  }

  delete(): void {
    if (!files.delete(this.path)) throw new Error(`no file ${this.path}`);
  }

  private content(): string | Uint8Array {
    const content = files.get(this.path);
    if (content === undefined) throw new Error(`no file ${this.path}`);
    return content;
  }
}

const documents = Object.create(Directory.prototype) as Directory;
Object.defineProperty(documents, 'uri', { value: DOCUMENT_URI });
export const Paths = { document: documents };
