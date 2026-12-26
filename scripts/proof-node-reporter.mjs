/** @param {AsyncIterable<{ type: string, data: any }>} source */
export default async function* report(source) {
  const names = [];
  for await (const { type, data } of source) {
    if (type === 'test:start') {
      names.length = data.nesting;
      names.push(data.name);
      continue;
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.details?.type === 'suite' || data.skip !== undefined) continue;
    const error = data.details?.error;
    yield `${JSON.stringify({
      file: data.file,
      title: [...names.slice(0, data.nesting), data.name].join(' '),
      passed: type === 'test:pass',
      error: type === 'test:fail' ? String(error?.cause?.message ?? error?.message ?? '') : '',
    })}\n`;
  }
}
