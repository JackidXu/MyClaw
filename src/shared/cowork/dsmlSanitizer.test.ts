import { describe, expect, test } from 'vitest';
import { hasLeakedDsmlToolCall, stripLeakedDsml } from './dsmlSanitizer';

describe('dsmlSanitizer', () => {
  test('strips spaced double-bar DSML calls block', () => {
    const input = [
      '准备读取文件',
      '< | | DSML | | calls>',
      '< | | DSML | | invoke name="exec">',
      '< | | DSML | | parameter name="command" string="true">Get-Content foo.md</ | | DSML | | parameter>',
      '</ | | DSML | | invoke>',
      '</ | | DSML | | calls>',
    ].join('\n');

    expect(hasLeakedDsmlToolCall(input)).toBe(true);
    expect(stripLeakedDsml(input)).toBe('准备读取文件');
  });

  test('strips fullwidth-bar DSML calls block', () => {
    const input = '正在查询<｜DSML｜ calls> <｜DSML｜ invoke name="exec">...</｜DSML｜ invoke></｜DSML｜ calls>';
    expect(hasLeakedDsmlToolCall(input)).toBe(true);
    expect(stripLeakedDsml(input)).toBe('正在查询');
  });

  test('strips standard DSML function_calls block', () => {
    const input = 'before <|DSML|function_calls>body</|DSML|function_calls> after';
    expect(hasLeakedDsmlToolCall(input)).toBe(true);
    expect(stripLeakedDsml(input)).toBe('before  after');
  });

  test('strips trailing partial DSML prefix during streaming', () => {
    expect(stripLeakedDsml('正常输出< | | DSML')).toBe('正常输出');
    expect(stripLeakedDsml('正常输出<｜DSML｜')).toBe('正常输出');
    expect(stripLeakedDsml('正常输出<|')).toBe('正常输出');
  });

  test('preserves normal markdown and code containing pipes or angle brackets', () => {
    const normal = '使用 `a || b` 或 `x < y` 判断，详见表格：\n| col1 | col2 |\n| --- | --- |';
    expect(hasLeakedDsmlToolCall(normal)).toBe(false);
    expect(stripLeakedDsml(normal)).toBe(normal);
  });
});
