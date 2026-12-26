/** @param {AsyncIterable<{ type: string, data: any }>} source */
export default async function* report(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.details?.type === 'suite' || data.skip !== undefined) continue;
    const error = data.details?.error;
    yield `${JSON.stringify({
      file: data.file,
      title: data.name,
      line: data.line,
      passed: type === 'test:pass',
      error: type === 'test:fail' ? String(error?.cause?.message ?? error?.message ?? '') : '',
    })}\n`;
  }
}
