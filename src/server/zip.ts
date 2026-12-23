import { Zip, ZipDeflate, ZipPassThrough } from "fflate";

type File = { name: string; bytes: Uint8Array };

/** A ZIP written file by file as it downloads, so only a few are ever in memory; a JPEG goes as it is, already compressed. */
export function zipStream(files: AsyncIterable<File>) {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });
  const next = files[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(out) {
      const { value, done } = await next.next();
      if (done) zip.end();
      else {
        const entry = value.name.endsWith(".jpg")
          ? new ZipPassThrough(value.name)
          : new ZipDeflate(value.name);
        zip.add(entry);
        entry.push(value.bytes, true);
      }
      for (const c of chunks.splice(0)) out.enqueue(c);
      if (done) out.close();
    },
    async cancel() {
      await next.return?.();
    },
  });
}
