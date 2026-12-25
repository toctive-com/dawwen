// SPDX-License-Identifier: AGPL-3.0-only
// expo-file-system in memory: the files of the app's documents directory, by name.
export const DOCUMENT_URI = 'file:///data/user/0/com.toctive.dawwen.dev/files/';

export const files = new Map<string, string>();

class Directory {
  constructor(readonly uri: string) {}
}

export class File {
  readonly name: string;

  constructor(directory: Directory, name: string) {
    if (directory.uri !== DOCUMENT_URI) throw new Error(`unexpected directory ${directory.uri}`);
    this.name = name;
  }

  get exists(): boolean {
    return files.has(this.name);
  }

  textSync(): string {
    const text = files.get(this.name);
    if (text === undefined) throw new Error(`no file ${this.name}`);
    return text;
  }

  writeSync(text: string): void {
    files.set(this.name, text);
  }

  delete(): void {
    if (!files.delete(this.name)) throw new Error(`no file ${this.name}`);
  }
}

export const Paths = { document: new Directory(DOCUMENT_URI) };
