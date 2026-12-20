// SPDX-License-Identifier: AGPL-3.0-only

/** The `data` of every event of a stream, until `[DONE]`. Comments, which only keep the connection open, are skipped. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = '';
  // Leaving the loop cancels the stream, and so closes the connection.
  for await (const chunk of body) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      const data = dataOf(line);
      if (data === '[DONE]') return;
      if (data) yield data;
    }
  }
  // The last line may come without an end.
  const data = dataOf(rest + decoder.decode());
  if (data && data !== '[DONE]') yield data;
}

const dataOf = (line: string) => /^data: ?(.*?)\r?$/.exec(line)?.[1];
