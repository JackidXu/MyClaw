/**
 * 识别并剥离 DeepSeek 等模型在异常格式退化时泄漏到正文中的 DSML 工具调用标记。
 * 兼容单竖线 `|`、全角竖线 `｜`、双竖线 `||` / `| |` 以及 `calls` / `tool_calls` / `tool_call` / `function_calls` 等变体。
 */

const DSML_BAR_PATTERN = String.raw`(?:\|\s*\||｜\s*｜|\||｜)`;
const DSML_KIND_PATTERN = String.raw`(?:calls|tool_calls|tool_call|function_calls)`;

// 匹配完整的 DSML 工具调用块（含未闭合到文本末尾的情况）
const DSML_BLOCK_REGEX = new RegExp(
  String.raw`<\s*${DSML_BAR_PATTERN}\s*DSML\s*${DSML_BAR_PATTERN}\s*${DSML_KIND_PATTERN}\b[^>]*>[\s\S]*?(?:<\/\s*${DSML_BAR_PATTERN}\s*DSML\s*${DSML_BAR_PATTERN}(?:\s*${DSML_KIND_PATTERN})?\s*>|$)`,
  'gi',
);

// 匹配流式输出末尾尚未闭合的 DSML 起始前缀，防止流式闪烁
const DSML_TRAILING_PARTIAL_REGEX = new RegExp(
  String.raw`<\s*(?:${DSML_BAR_PATTERN}(?:\s*D(?:S(?:M(?:L(?:\s*${DSML_BAR_PATTERN}[\s\S]*)?)?)?)?)?)?$`,
  'i',
);

/**
 * 检测文本中是否包含泄漏的 DSML 工具调用标记。
 */
export function hasLeakedDsmlToolCall(text: string): boolean {
  if (!text) return false;
  DSML_BLOCK_REGEX.lastIndex = 0;
  return DSML_BLOCK_REGEX.test(text);
}

/**
 * 剥离文本中泄漏的 DSML 工具调用块；仅在流式阶段可选剥离末尾未闭合的流式前缀。
 * 未命中任何剥离规则时原样返回，避免误裁正常输出末尾空白。
 */
export function stripLeakedDsml(
  text: string,
  options?: { stripTrailingPartial?: boolean },
): string {
  if (!text) return text;
  const stripTrailingPartial = options?.stripTrailingPartial ?? true;
  DSML_BLOCK_REGEX.lastIndex = 0;
  const withoutBlocks = text.replace(DSML_BLOCK_REGEX, '');
  const result = stripTrailingPartial
    ? withoutBlocks.replace(DSML_TRAILING_PARTIAL_REGEX, '')
    : withoutBlocks;
  return result === text ? text : result.trimEnd();
}
